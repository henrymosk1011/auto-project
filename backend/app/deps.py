from datetime import datetime, timezone

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from .db import get_db
from .models import ApiToken, User
from .security import TOKEN_PREFIX, decode_token, hash_api_token

bearer = HTTPBearer(auto_error=False)

ROLE_RANK = {"member": 1, "manager": 2, "owner": 3}


def _unauthorized(detail: str = "Not authenticated") -> HTTPException:
    return HTTPException(status.HTTP_401_UNAUTHORIZED, detail=detail, headers={"WWW-Authenticate": "Bearer"})


def user_from_bearer(token: str, db: Session) -> User:
    """Accept either a short lived JWT access token or a personal access token."""
    if token.startswith(TOKEN_PREFIX):
        row = db.scalar(select(ApiToken).where(ApiToken.token_hash == hash_api_token(token), ApiToken.revoked.is_(False)))
        if not row or not row.user.is_active:
            raise _unauthorized("Invalid API token")
        row.last_used_at = datetime.now(timezone.utc)
        db.commit()
        return row.user
    try:
        data = decode_token(token, "access")
    except jwt.ExpiredSignatureError:
        raise _unauthorized("Token expired")
    except jwt.InvalidTokenError:
        raise _unauthorized("Invalid token")
    user = db.get(User, int(data["sub"]))
    if not user or not user.is_active:
        raise _unauthorized()
    return user


def current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    if not creds:
        raise _unauthorized()
    return user_from_bearer(creds.credentials, db)


def require_role(minimum: str):
    def checker(user: User = Depends(current_user)) -> User:
        if ROLE_RANK.get(user.role, 0) < ROLE_RANK[minimum]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, detail=f"Requires {minimum} role")
        return user

    return checker


def get_owned(db: Session, model, obj_id: int, org_id: int):
    """Fetch a row by id that belongs to the org, or 404. Never leak other orgs' rows."""
    obj = db.get(model, obj_id)
    if not obj or getattr(obj, "org_id", None) != org_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail=f"{model.__name__} not found")
    return obj
