from fastapi import APIRouter, Depends, File, Query, UploadFile
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..crud import crud_router
from ..db import get_db
from ..deps import current_user, get_owned
from ..models import Dealership, Listing, User
from ..schemas import DealershipIn, DealershipOut, DealershipUpdate, ListingIn, ListingOut, ListingUpdate
from ..services.csv_io import read_csv, to_float, to_int
from ..services.inventory_feeds import FEEDS

extras = APIRouter(prefix="/inventory", tags=["inventory"])

LISTING_CSV_FIELDS = [
    "vin", "stock_number", "condition", "model_year", "make", "model", "trim", "exterior_color",
    "interior_color", "miles", "msrp", "price", "photo_url", "dealer",
]


@extras.get("/search")
def search_listings(
    make: str | None = None,
    model: str | None = None,
    trim: str | None = None,
    model_year: int | None = None,
    condition: str | None = None,
    dealership_id: int | None = None,
    max_price: float | None = None,
    q: str | None = None,
    limit: int = Query(50, le=200),
    offset: int = 0,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Listing).where(Listing.org_id == user.org_id, Listing.status == "active")
    if make:
        stmt = stmt.where(func.lower(Listing.make) == make.lower())
    if model:
        stmt = stmt.where(func.lower(Listing.model) == model.lower())
    if trim:
        stmt = stmt.where(func.lower(Listing.trim).like(f"%{trim.lower()}%"))
    if model_year:
        stmt = stmt.where(Listing.model_year == model_year)
    if condition:
        stmt = stmt.where(Listing.condition == condition)
    if dealership_id:
        stmt = stmt.where(Listing.dealership_id == dealership_id)
    if max_price:
        stmt = stmt.where(Listing.price <= max_price)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(or_(func.lower(Listing.vin).like(like), func.lower(Listing.stock_number).like(like), func.lower(Listing.model).like(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = list(db.scalars(stmt.order_by(Listing.price.asc().nulls_last()).limit(limit).offset(offset)))
    items = []
    for r in rows:
        item = ListingOut.model_validate(r).model_dump(mode="json")
        item["dealership_name"] = r.dealership.name if r.dealership else ""
        items.append(item)
    return {"items": items, "total": total}


@extras.post("/upload")
async def upload_inventory(
    file: UploadFile = File(...),
    dealership_id: int | None = None,
    mark_missing_removed: bool = Query(False, description="Mark this dealer's listings that are not in the file as removed"),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """Upsert listings by VIN. A dealer column creates dealerships by name when no dealership_id is given."""
    if dealership_id:
        get_owned(db, Dealership, dealership_id, user.org_id)
    rows = read_csv(await file.read())
    dealers: dict[str, Dealership] = {}
    created = updated = 0
    errors = []
    seen_vins: set[str] = set()
    for n, row in enumerate(rows, start=2):
        try:
            vin = row["vin"].upper()
            d_id = dealership_id
            if not d_id and row.get("dealer"):
                key = row["dealer"].lower()
                if key not in dealers:
                    d = db.scalar(select(Dealership).where(Dealership.org_id == user.org_id, func.lower(Dealership.name) == key))
                    if not d:
                        d = Dealership(org_id=user.org_id, name=row["dealer"])
                        db.add(d)
                        db.flush()
                    dealers[key] = d
                d_id = dealers[key].id
            values = dict(
                dealership_id=d_id,
                stock_number=row.get("stock_number", ""),
                condition=(row.get("condition") or "new").lower(),
                model_year=to_int(row["model_year"]),
                make=row["make"],
                model=row["model"],
                trim=row.get("trim", ""),
                exterior_color=row.get("exterior_color", ""),
                interior_color=row.get("interior_color", ""),
                miles=to_int(row.get("miles"), 0),
                msrp=to_float(row.get("msrp")),
                price=to_float(row.get("price")),
                photo_url=row.get("photo_url", ""),
                status="active",
                source="csv",
            )
            existing = db.scalar(select(Listing).where(Listing.org_id == user.org_id, Listing.vin == vin))
            if existing:
                for k, v in values.items():
                    setattr(existing, k, v)
                updated += 1
            else:
                db.add(Listing(org_id=user.org_id, vin=vin, **values))
                created += 1
            seen_vins.add(vin)
        except (KeyError, ValueError, TypeError) as e:
            errors.append({"line": n, "error": f"{type(e).__name__}: {e}"})
    if errors:
        db.rollback()
        return {"created": 0, "updated": 0, "removed": 0, "errors": errors[:100]}
    removed = 0
    if mark_missing_removed and dealership_id:
        for stale in db.scalars(select(Listing).where(Listing.org_id == user.org_id, Listing.dealership_id == dealership_id, Listing.status == "active")):
            if stale.vin not in seen_vins:
                stale.status = "removed"
                removed += 1
    db.commit()
    return {"created": created, "updated": updated, "removed": removed, "errors": []}


@extras.get("/feeds")
def list_feeds(user: User = Depends(current_user)):
    """Inventory feed adapters available to plug in. None are live until configured."""
    return [{"name": f.name, "configured": f.is_configured()} for f in FEEDS.values()]


dealerships = crud_router(
    model=Dealership, create_schema=DealershipIn, update_schema=DealershipUpdate, out_schema=DealershipOut,
    prefix="/inventory/dealerships", tag="inventory", search_fields=("name", "city", "zipcode"), order_by=(Dealership.name,),
)
listings = crud_router(
    model=Listing, create_schema=ListingIn, update_schema=ListingUpdate, out_schema=ListingOut, prefix="/inventory/listings",
    tag="inventory", search_fields=("vin", "make", "model", "stock_number"), filter_fields=("make", "model", "condition", "status", "dealership_id"),
    fk_models={"dealership_id": Dealership},
)

routers = [extras, dealerships, listings]
