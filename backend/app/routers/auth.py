import jwt
from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import get_settings
from ..db import get_db
from ..deps import current_user, get_owned, require_role
from ..models import ApiToken, Organization, PipelineStage, User
from ..schemas import (
    ApiTokenCreate,
    ApiTokenOut,
    LoginIn,
    OrgOut,
    OrgUpdate,
    PasswordChange,
    RegisterIn,
    TokenOut,
    UserCreate,
    UserOut,
    UserUpdate,
)
from ..security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    login_limiter,
    new_api_token,
    verify_password,
)

settings = get_settings()
router = APIRouter(prefix="/auth", tags=["auth"])
REFRESH_COOKIE = "bd_refresh"

DEFAULT_STAGES = [
    ("New lead", "open", "#3b82f6"),
    ("Contacted", "open", "#8b5cf6"),
    ("Quoted", "open", "#f59e0b"),
    ("Negotiating", "open", "#ec4899"),
    ("Sold", "won", "#16a34a"),
    ("Lost", "lost", "#64748b"),
]


def _set_refresh_cookie(response: Response, user: User) -> None:
    response.set_cookie(
        REFRESH_COOKIE,
        create_refresh_token(user.id, user.token_version),
        httponly=True,
        secure=settings.is_production,
        samesite="strict",
        max_age=settings.refresh_token_days * 86400,
        path="/api/auth",
    )


def _token_response(response: Response, user: User) -> TokenOut:
    _set_refresh_cookie(response, user)
    return TokenOut(access_token=create_access_token(user.id, user.org_id), user=UserOut.model_validate(user))


@router.post("/register", response_model=TokenOut, status_code=201)
def register(payload: RegisterIn, response: Response, db: Session = Depends(get_db)):
    first_user = db.scalar(select(func.count(User.id))) == 0
    if not settings.allow_signup and not first_user:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Signup is disabled")
    email = payload.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Email already registered")
    org = Organization(name=payload.org_name)
    db.add(org)
    db.flush()
    user = User(org_id=org.id, email=email, full_name=payload.full_name, password_hash=hash_password(payload.password), role="owner")
    db.add(user)
    for i, (name, kind, color) in enumerate(DEFAULT_STAGES):
        db.add(PipelineStage(org_id=org.id, name=name, kind=kind, color=color, position=i))
    db.commit()
    return _token_response(response, user)


@router.post("/login", response_model=TokenOut)
def login(payload: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    email = payload.email.lower()
    key = f"{request.client.host if request.client else 'x'}:{email}"
    if not login_limiter.hit(key):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, detail="Too many attempts, try again in a few minutes")
    user = db.scalar(select(User).where(User.email == email))
    if not user or not user.is_active or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Wrong email or password")
    login_limiter.reset(key)
    return _token_response(response, user)


@router.post("/refresh", response_model=TokenOut)
def refresh(response: Response, bd_refresh: str | None = Cookie(default=None), db: Session = Depends(get_db)):
    if not bd_refresh:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="No session")
    try:
        data = decode_token(bd_refresh, "refresh")
    except jwt.InvalidTokenError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Session expired")
    user = db.get(User, int(data["sub"]))
    if not user or not user.is_active or data.get("ver") != user.token_version:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail="Session revoked")
    return _token_response(response, user)


@router.post("/logout", status_code=204)
def logout(response: Response):
    response.delete_cookie(REFRESH_COOKIE, path="/api/auth")
    response.status_code = 204
    return response


@router.post("/logout-everywhere", status_code=204)
def logout_everywhere(response: Response, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.token_version += 1
    db.commit()
    response.delete_cookie(REFRESH_COOKIE, path="/api/auth")
    response.status_code = 204
    return response


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)):
    return user


@router.post("/change-password", status_code=204)
def change_password(payload: PasswordChange, user: User = Depends(current_user), db: Session = Depends(get_db)):
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Current password is wrong")
    user.password_hash = hash_password(payload.new_password)
    user.token_version += 1  # sign out other sessions
    db.commit()
    return Response(status_code=204)


# Users, org and API tokens live here because they are account level

account = APIRouter(prefix="/account", tags=["account"])


@account.get("/org", response_model=OrgOut)
def get_org(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return db.get(Organization, user.org_id)


@account.patch("/org", response_model=OrgOut)
def update_org(payload: OrgUpdate, user: User = Depends(require_role("manager")), db: Session = Depends(get_db)):
    org = db.get(Organization, user.org_id)
    data = payload.model_dump(exclude_unset=True)
    if "settings" in data:
        org.settings = {**(org.settings or {}), **data.pop("settings")}
    for k, v in data.items():
        setattr(org, k, v)
    db.commit()
    return org


@account.get("/users", response_model=list[UserOut])
def list_users(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return list(db.scalars(select(User).where(User.org_id == user.org_id).order_by(User.full_name)))


@account.post("/users", response_model=UserOut, status_code=201)
def create_user(payload: UserCreate, user: User = Depends(require_role("manager")), db: Session = Depends(get_db)):
    if payload.role == "owner" and user.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Only an owner can add owners")
    email = payload.email.lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Email already registered")
    new = User(org_id=user.org_id, email=email, full_name=payload.full_name, role=payload.role, password_hash=hash_password(payload.password))
    db.add(new)
    db.commit()
    return new


@account.patch("/users/{user_id}", response_model=UserOut)
def update_user(user_id: int, payload: UserUpdate, user: User = Depends(require_role("manager")), db: Session = Depends(get_db)):
    target = get_owned(db, User, user_id, user.org_id)
    data = payload.model_dump(exclude_unset=True)
    if (target.role == "owner" or data.get("role") == "owner") and user.role != "owner":
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Only an owner can change owners")
    if target.id == user.id and data.get("is_active") is False:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="You cannot deactivate yourself")
    for k, v in data.items():
        setattr(target, k, v)
    if data.get("is_active") is False:
        target.token_version += 1
    db.commit()
    return target


@account.get("/tokens", response_model=list[ApiTokenOut])
def list_tokens(user: User = Depends(current_user), db: Session = Depends(get_db)):
    return list(db.scalars(select(ApiToken).where(ApiToken.user_id == user.id).order_by(ApiToken.id.desc())))


@account.post("/tokens", status_code=201)
def create_token(payload: ApiTokenCreate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    raw, prefix, digest = new_api_token()
    row = ApiToken(user_id=user.id, name=payload.name, prefix=prefix, token_hash=digest)
    db.add(row)
    db.commit()
    # The plaintext token is returned once and never stored
    return {"token": raw, "info": ApiTokenOut.model_validate(row).model_dump(mode="json")}


@account.delete("/tokens/{token_id}", status_code=204)
def revoke_token(token_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    row = db.get(ApiToken, token_id)
    if not row or row.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Token not found")
    row.revoked = True
    db.commit()
    return Response(status_code=204)
