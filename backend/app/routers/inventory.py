from fastapi import APIRouter, Depends, File, Query, UploadFile
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import Session

from ..crud import crud_router
from ..db import get_db
from ..deps import current_user, get_owned
from ..models import Dealership, Listing, User
from ..schemas import DealershipIn, DealershipOut, DealershipUpdate, ListingIn, ListingOut, ListingUpdate
from ..services.csv_io import read_csv, to_float, to_int
from ..services.geo import miles_between, zip_place, zip_point
from ..services.inventory_feeds import FEEDS

extras = APIRouter(prefix="/inventory", tags=["inventory"])

LISTING_CSV_FIELDS = [
    "vin", "stock_number", "condition", "model_year", "make", "model", "trim", "exterior_color",
    "interior_color", "drivetrain", "seats", "availability", "miles", "msrp", "price", "photo_url", "dealer", "dealer_zip",
]
AVAILABILITY = {"on lot": "on_lot", "on_lot": "on_lot", "in transit": "in_transit", "in_transit": "in_transit", "build": "build", "in build": "build"}


def locate_dealership(db: Session, dealer: Dealership, user: User) -> None:
    """Keep a dealership's map position in step with its ZIP code."""
    point = zip_point(dealer.zipcode)
    dealer.latitude, dealer.longitude = point if point else (None, None)


FACETS = ("availability", "condition", "model_year", "seats", "trim", "drivetrain", "exterior_color", "interior_color")
SORTS = {
    "recent": lambda r: (-r["_ts"],),
    "price_asc": lambda r: (r["price"] is None, r["price"] or 0),
    "price_desc": lambda r: (r["price"] is None, -(r["price"] or 0)),
    "year_desc": lambda r: (-r["model_year"], r["price"] or 0),
    "distance": lambda r: (r["distance_miles"] is None, r["distance_miles"] or 0),
}


def _facet_value(row: dict, facet: str) -> str:
    v = row.get(facet)
    return "" if v is None else str(v)


@extras.get("/search")
def search_listings(
    q: str | None = None,
    make: str | None = None,
    model: str | None = None,
    availability: list[str] = Query(default=[]),
    condition: list[str] = Query(default=[]),
    model_year: list[str] = Query(default=[]),
    seats: list[str] = Query(default=[]),
    trim: list[str] = Query(default=[]),
    drivetrain: list[str] = Query(default=[]),
    exterior_color: list[str] = Query(default=[]),
    interior_color: list[str] = Query(default=[]),
    dealers: str = Query("all", pattern="^(all|saved)$"),
    dealership_id: int | None = None,
    zip: str | None = Query(None, max_length=10),
    radius: int | None = Query(None, ge=1, le=3000),
    max_price: float | None = None,
    sort: str = Query("recent", pattern="^(recent|price_asc|price_desc|year_desc|distance)$"),
    limit: int = Query(48, le=200),
    offset: int = 0,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """Faceted inventory search. Each facet count ignores that facet's own filter, so counts show what a click would add."""
    stmt = select(Listing).where(Listing.org_id == user.org_id, Listing.status == "active")
    if make:
        stmt = stmt.where(func.lower(Listing.make) == make.lower())
    if model:
        stmt = stmt.where(func.lower(Listing.model) == model.lower())
    if max_price:
        stmt = stmt.where(Listing.price <= max_price)
    if dealership_id:
        stmt = stmt.where(Listing.dealership_id == dealership_id)
    if dealers == "saved":
        stmt = stmt.where(Listing.dealership.has(Dealership.is_saved.is_(True)))
    for token in (q or "").lower().split()[:8]:
        like = f"%{token}%"
        stmt = stmt.where(or_(
            func.lower(Listing.make).like(like), func.lower(Listing.model).like(like), func.lower(Listing.trim).like(like),
            func.lower(Listing.vin).like(like), func.lower(Listing.stock_number).like(like), cast(Listing.model_year, String).like(like),
        ))

    origin = zip_point(zip) if zip else None
    rows: list[dict] = []
    unlocated = 0
    for r in db.scalars(stmt):
        d = r.dealership
        distance = None
        if origin and d and d.latitude is not None and d.longitude is not None:
            distance = round(miles_between(origin, (d.latitude, d.longitude)), 1)
        if origin and radius:
            if distance is None:
                unlocated += 1
                continue
            if distance > radius:
                continue
        item = ListingOut.model_validate(r).model_dump(mode="json")
        item.update(
            dealership_name=d.name if d else "",
            dealer_city=d.city if d else "",
            dealer_state=d.state if d else "",
            dealer_saved=bool(d and d.is_saved),
            distance_miles=distance,
            _ts=(r.created_at.timestamp() if r.created_at else 0),
        )
        rows.append(item)

    picked = {
        "availability": availability, "condition": condition, "model_year": model_year, "seats": seats, "trim": trim,
        "drivetrain": drivetrain, "exterior_color": exterior_color, "interior_color": interior_color,
    }
    selected = {f: set(picked[f]) for f in FACETS}

    def matches(row: dict, skip: str | None = None) -> bool:
        return all(not vals or _facet_value(row, f) in vals for f, vals in selected.items() if f != skip)

    facets = {}
    for f in FACETS:
        counts: dict[str, int] = {}
        for row in rows:
            if matches(row, skip=f):
                v = _facet_value(row, f)
                if v:
                    counts[v] = counts.get(v, 0) + 1
        ordered = sorted(counts.items(), key=(lambda kv: -int(kv[0])) if f == "model_year" else (lambda kv: (-kv[1], kv[0])))
        facets[f] = [{"value": v, "count": n} for v, n in ordered]

    results = [row for row in rows if matches(row)]
    results.sort(key=SORTS[sort if (sort != "distance" or origin) else "recent"])
    for row in results:
        row.pop("_ts", None)

    saved = db.scalars(select(Dealership).where(Dealership.org_id == user.org_id, Dealership.is_saved.is_(True)).order_by(Dealership.name))
    return {
        "items": results[offset : offset + limit],
        "total": len(results),
        "facets": facets,
        "saved_dealers": [{"id": d.id, "name": d.name, "city": d.city, "state": d.state} for d in saved],
        "area": zip_place(zip) if origin else None,
        "unlocated": unlocated,
    }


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
                        d = Dealership(org_id=user.org_id, name=row["dealer"], zipcode=(row.get("dealer_zip") or "")[:10])
                        locate_dealership(db, d, user)
                        db.add(d)
                        db.flush()
                    dealers[key] = d
                d_id = dealers[key].id
            values = dict(
                dealership_id=d_id,
                stock_number=row.get("stock_number", ""),
                condition={"cpo": "certified", "certified pre-owned": "certified"}.get((row.get("condition") or "new").strip().lower(), (row.get("condition") or "new").strip().lower()),
                model_year=to_int(row["model_year"]),
                make=row["make"],
                model=row["model"],
                trim=row.get("trim", ""),
                exterior_color=row.get("exterior_color", ""),
                interior_color=row.get("interior_color", ""),
                drivetrain=(row.get("drivetrain") or "").upper()[:10],
                seats=to_int(row.get("seats")) if row.get("seats") else None,
                availability=AVAILABILITY.get((row.get("availability") or "on lot").strip().lower(), "on_lot"),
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
    after_write=locate_dealership,
)
listings = crud_router(
    model=Listing, create_schema=ListingIn, update_schema=ListingUpdate, out_schema=ListingOut, prefix="/inventory/listings",
    tag="inventory", search_fields=("vin", "make", "model", "stock_number"), filter_fields=("make", "model", "condition", "status", "dealership_id"),
    fk_models={"dealership_id": Dealership},
)

routers = [extras, dealerships, listings]
