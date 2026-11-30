"""A small CRUD router factory so every resource gets the same org scoping and FK checks."""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from .db import get_db
from .deps import current_user, get_owned, require_role
from .models import User


def check_foreign_keys(db: Session, data: dict, fk_models: dict[str, Any], org_id: int) -> None:
    """Reject references to rows in another org (or rows that do not exist)."""
    for field, model in fk_models.items():
        value = data.get(field)
        if value is not None:
            obj = db.get(model, value)
            if not obj or getattr(obj, "org_id", None) != org_id:
                raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail=f"{field} is not valid")


def crud_router(
    *,
    model,
    create_schema: type[BaseModel],
    update_schema: type[BaseModel],
    out_schema: type[BaseModel],
    prefix: str,
    tag: str,
    write_role: str = "member",
    search_fields: tuple[str, ...] = (),
    filter_fields: tuple[str, ...] = (),
    order_by: tuple = (),
    fk_models: dict[str, Any] | None = None,
    after_write=None,
) -> APIRouter:
    router = APIRouter(prefix=prefix, tags=[tag])
    fks = fk_models or {}
    writer = require_role(write_role)

    def list_impl(request_params: dict, q, limit, offset, user: User, db: Session):
        stmt = select(model).where(model.org_id == user.org_id)
        for f in filter_fields:
            val = request_params.get(f)
            if val not in (None, ""):
                col = getattr(model, f)
                py_type = col.type.python_type
                if py_type is bool:
                    val = str(val).lower() in ("1", "true", "yes")
                else:
                    try:
                        val = py_type(val)
                    except (TypeError, ValueError):
                        raise HTTPException(422, detail=f"bad value for {f}")
                stmt = stmt.where(col == val)
        if q and search_fields:
            like = f"%{q.lower()}%"
            stmt = stmt.where(or_(*[func.lower(getattr(model, f)).like(like) for f in search_fields]))
        total = db.scalar(select(func.count()).select_from(stmt.subquery()))
        stmt = stmt.order_by(*(order_by or (model.id.desc(),))).limit(limit).offset(offset)
        items = [out_schema.model_validate(r).model_dump(mode="json") for r in db.scalars(stmt)]
        return {"items": items, "total": total, "limit": limit, "offset": offset}

    @router.get("")
    def list_endpoint(
        request: Request,
        q: str | None = None,
        limit: int = Query(50, ge=1, le=500),
        offset: int = Query(0, ge=0),
        user: User = Depends(current_user),
        db: Session = Depends(get_db),
    ):
        return list_impl(dict(request.query_params), q, limit, offset, user, db)

    @router.post("", response_model=out_schema, status_code=201)
    def create_item(payload: create_schema, user: User = Depends(writer), db: Session = Depends(get_db)):  # type: ignore[valid-type]
        data = payload.model_dump()
        check_foreign_keys(db, data, fks, user.org_id)
        obj = model(**data, org_id=user.org_id)
        db.add(obj)
        db.flush()
        if after_write:
            after_write(db, obj, user)
        db.commit()
        db.refresh(obj)
        return obj

    @router.get("/{obj_id}", response_model=out_schema)
    def get_item(obj_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
        return get_owned(db, model, obj_id, user.org_id)

    @router.patch("/{obj_id}", response_model=out_schema)
    def update_item(obj_id: int, payload: update_schema, user: User = Depends(writer), db: Session = Depends(get_db)):  # type: ignore[valid-type]
        obj = get_owned(db, model, obj_id, user.org_id)
        data = payload.model_dump(exclude_unset=True)
        check_foreign_keys(db, data, fks, user.org_id)
        for k, v in data.items():
            setattr(obj, k, v)
        if after_write:
            after_write(db, obj, user)
        db.commit()
        db.refresh(obj)
        return obj

    @router.delete("/{obj_id}", status_code=204)
    def delete_item(obj_id: int, user: User = Depends(writer), db: Session = Depends(get_db)):
        obj = get_owned(db, model, obj_id, user.org_id)
        db.delete(obj)
        db.commit()
        return Response(status_code=204)

    return router
