"""Rate sheets, rebates, pricing index and tax locations."""

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import PlainTextResponse
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from ..crud import crud_router
from ..db import get_db
from ..deps import current_user, require_role
from ..models import FinanceProgram, LeaseProgram, Lender, Listing, Rebate, TaxLocation, User, VehiclePricing
from ..schemas import (
    FinanceProgramIn,
    FinanceProgramOut,
    FinanceProgramUpdate,
    LeaseProgramIn,
    LeaseProgramOut,
    LeaseProgramUpdate,
    LenderIn,
    LenderOut,
    LenderUpdate,
    PricingIn,
    PricingOut,
    PricingUpdate,
    RebateIn,
    RebateOut,
    RebateUpdate,
    TaxLocationIn,
    TaxLocationOut,
    TaxLocationUpdate,
)
from ..services.csv_io import read_csv, to_bool, to_date, to_float, to_int, write_csv
from ..services.vin import VinLookupError, decode_nhtsa, normalize_vin


def _one_default_tax_location(db: Session, obj: TaxLocation, user: User) -> None:
    if obj.is_default:
        for other in db.scalars(select(TaxLocation).where(TaxLocation.org_id == user.org_id, TaxLocation.id != obj.id)):
            other.is_default = False


lenders = crud_router(
    model=Lender, create_schema=LenderIn, update_schema=LenderUpdate, out_schema=LenderOut,
    prefix="/rates/lenders", tag="rates", write_role="manager", search_fields=("name",), filter_fields=("active",),
    order_by=(Lender.name,),
)
lease_programs = crud_router(
    model=LeaseProgram, create_schema=LeaseProgramIn, update_schema=LeaseProgramUpdate, out_schema=LeaseProgramOut,
    prefix="/rates/lease-programs", tag="rates", write_role="manager", search_fields=("make", "model", "trim", "program_code"),
    filter_fields=("lender_id", "make", "term_months", "annual_miles", "model_year"),
    order_by=(LeaseProgram.make, LeaseProgram.model, LeaseProgram.term_months, LeaseProgram.annual_miles), fk_models={"lender_id": Lender},
)
finance_programs = crud_router(
    model=FinanceProgram, create_schema=FinanceProgramIn, update_schema=FinanceProgramUpdate, out_schema=FinanceProgramOut,
    prefix="/rates/finance-programs", tag="rates", write_role="manager", search_fields=("make", "model", "program_code"),
    filter_fields=("lender_id", "make", "term_months", "is_used"),
    order_by=(FinanceProgram.make, FinanceProgram.model, FinanceProgram.term_months), fk_models={"lender_id": Lender},
)
rebates = crud_router(
    model=Rebate, create_schema=RebateIn, update_schema=RebateUpdate, out_schema=RebateOut,
    prefix="/rates/rebates", tag="rates", write_role="manager", search_fields=("name", "make", "model"),
    filter_fields=("make", "applies_to", "active"), order_by=(Rebate.make, Rebate.name), fk_models={"lender_id": Lender},
)
pricing = crud_router(
    model=VehiclePricing, create_schema=PricingIn, update_schema=PricingUpdate, out_schema=PricingOut,
    prefix="/pricing", tag="pricing", write_role="member", search_fields=("make", "model", "trim"),
    filter_fields=("make", "model", "model_year"),
    order_by=(VehiclePricing.make, VehiclePricing.model, VehiclePricing.model_year.desc(), VehiclePricing.trim),
    after_write=lambda db, obj, user: setattr(obj, "updated_by_id", user.id),
)
tax_locations = crud_router(
    model=TaxLocation, create_schema=TaxLocationIn, update_schema=TaxLocationUpdate, out_schema=TaxLocationOut,
    prefix="/tax-locations", tag="tax", write_role="member", search_fields=("name", "zipcode"), filter_fields=("zipcode", "state"),
    order_by=(TaxLocation.name,), after_write=_one_default_tax_location,
)

extras = APIRouter(tags=["rates"])

LEASE_CSV_FIELDS = [
    "lender", "make", "model", "trim", "model_year", "term_months", "annual_miles", "residual_pct",
    "money_factor", "max_mf_markup", "acquisition_fee", "program_code", "valid_from", "valid_to",
]
FINANCE_CSV_FIELDS = ["lender", "make", "model", "trim", "model_year", "is_used", "term_months", "apr", "max_rate_markup", "program_code", "valid_from", "valid_to"]
PRICING_CSV_FIELDS = ["model_year", "make", "model", "trim", "msrp", "invoice", "target_price", "broker_fee", "notes"]


def _lender_by_name(db: Session, org_id: int, name: str, cache: dict) -> Lender:
    key = name.strip().lower()
    if key not in cache:
        row = db.scalar(select(Lender).where(Lender.org_id == org_id, func.lower(Lender.name) == key))
        if not row:
            row = Lender(org_id=org_id, name=name.strip())
            db.add(row)
            db.flush()
        cache[key] = row
    return cache[key]


@extras.get("/rates/templates/{kind}.csv", response_class=PlainTextResponse)
def csv_template(kind: str, user: User = Depends(current_user)):
    fields = {"lease": LEASE_CSV_FIELDS, "finance": FINANCE_CSV_FIELDS, "pricing": PRICING_CSV_FIELDS}.get(kind)
    if not fields:
        raise HTTPException(404, detail="Unknown template")
    return PlainTextResponse(",".join(fields) + "\n", media_type="text/csv")


@extras.post("/rates/lease-programs/upload")
async def upload_lease_sheet(
    file: UploadFile = File(...),
    replace_existing: bool = Query(False, description="Delete existing programs for each lender and make in the file first"),
    user: User = Depends(require_role("manager")),
    db: Session = Depends(get_db),
):
    rows = read_csv(await file.read())
    cache: dict = {}
    created, errors = 0, []
    parsed = []
    for n, row in enumerate(rows, start=2):
        try:
            lender = _lender_by_name(db, user.org_id, row["lender"], cache)
            parsed.append(
                LeaseProgram(
                    org_id=user.org_id,
                    lender_id=lender.id,
                    make=row["make"],
                    model=row.get("model") or None,
                    trim=row.get("trim") or None,
                    model_year=to_int(row.get("model_year")),
                    term_months=to_int(row["term_months"]),
                    annual_miles=to_int(row["annual_miles"]),
                    residual_pct=to_float(row["residual_pct"]),
                    money_factor=to_float(row["money_factor"]),
                    max_mf_markup=to_float(row.get("max_mf_markup"), 0.0004),
                    acquisition_fee=to_float(row.get("acquisition_fee")),
                    program_code=row.get("program_code", ""),
                    valid_from=to_date(row.get("valid_from")),
                    valid_to=to_date(row.get("valid_to")),
                )
            )
        except (KeyError, ValueError, TypeError) as e:
            errors.append({"line": n, "error": f"{type(e).__name__}: {e}"})
    if errors:
        db.rollback()
        return {"created": 0, "errors": errors[:100]}
    if replace_existing:
        for lender_id, make in {(p.lender_id, p.make.lower()) for p in parsed}:
            db.execute(
                delete(LeaseProgram).where(LeaseProgram.org_id == user.org_id, LeaseProgram.lender_id == lender_id, func.lower(LeaseProgram.make) == make)
            )
    db.add_all(parsed)
    created = len(parsed)
    db.commit()
    return {"created": created, "errors": []}


@extras.post("/rates/finance-programs/upload")
async def upload_finance_sheet(
    file: UploadFile = File(...),
    replace_existing: bool = False,
    user: User = Depends(require_role("manager")),
    db: Session = Depends(get_db),
):
    rows = read_csv(await file.read())
    cache: dict = {}
    errors, parsed = [], []
    for n, row in enumerate(rows, start=2):
        try:
            lender = _lender_by_name(db, user.org_id, row["lender"], cache)
            parsed.append(
                FinanceProgram(
                    org_id=user.org_id,
                    lender_id=lender.id,
                    make=row["make"],
                    model=row.get("model") or None,
                    trim=row.get("trim") or None,
                    model_year=to_int(row.get("model_year")),
                    is_used=to_bool(row.get("is_used")),
                    term_months=to_int(row["term_months"]),
                    apr=to_float(row["apr"]),
                    max_rate_markup=to_float(row.get("max_rate_markup"), 2.0),
                    program_code=row.get("program_code", ""),
                    valid_from=to_date(row.get("valid_from")),
                    valid_to=to_date(row.get("valid_to")),
                )
            )
        except (KeyError, ValueError, TypeError) as e:
            errors.append({"line": n, "error": f"{type(e).__name__}: {e}"})
    if errors:
        db.rollback()
        return {"created": 0, "errors": errors[:100]}
    if replace_existing:
        for lender_id, make in {(p.lender_id, p.make.lower()) for p in parsed}:
            db.execute(
                delete(FinanceProgram).where(FinanceProgram.org_id == user.org_id, FinanceProgram.lender_id == lender_id, func.lower(FinanceProgram.make) == make)
            )
    db.add_all(parsed)
    db.commit()
    return {"created": len(parsed), "errors": []}


@extras.post("/pricing/upload")
async def upload_pricing(file: UploadFile = File(...), user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Upsert by year, make, model, trim."""
    rows = read_csv(await file.read())
    created = updated = 0
    errors = []
    for n, row in enumerate(rows, start=2):
        try:
            key = (to_int(row["model_year"]), row["make"].strip(), row["model"].strip(), row.get("trim", "").strip())
            existing = db.scalar(
                select(VehiclePricing).where(
                    VehiclePricing.org_id == user.org_id,
                    VehiclePricing.model_year == key[0],
                    func.lower(VehiclePricing.make) == key[1].lower(),
                    func.lower(VehiclePricing.model) == key[2].lower(),
                    func.lower(VehiclePricing.trim) == key[3].lower(),
                )
            )
            values = dict(
                msrp=to_float(row["msrp"]),
                invoice=to_float(row.get("invoice")),
                target_price=to_float(row.get("target_price")),
                broker_fee=to_float(row.get("broker_fee")),
                notes=row.get("notes", ""),
                updated_by_id=user.id,
            )
            if existing:
                for k, v in values.items():
                    setattr(existing, k, v)
                updated += 1
            else:
                db.add(VehiclePricing(org_id=user.org_id, model_year=key[0], make=key[1], model=key[2], trim=key[3], **values))
                created += 1
        except (KeyError, ValueError, TypeError) as e:
            errors.append({"line": n, "error": f"{type(e).__name__}: {e}"})
    if errors:
        db.rollback()
        return {"created": 0, "updated": 0, "errors": errors[:100]}
    db.commit()
    return {"created": created, "updated": updated, "errors": []}


@extras.get("/pricing/export.csv", response_class=PlainTextResponse)
def export_pricing(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(VehiclePricing).where(VehiclePricing.org_id == user.org_id))
    data = [{f: getattr(r, f) for f in PRICING_CSV_FIELDS} for r in rows]
    return PlainTextResponse(write_csv(data, PRICING_CSV_FIELDS), media_type="text/csv")


@extras.get("/catalog/vin/{vin}")
def lookup_vin(vin: str, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Year, make, model and trim for a VIN. Your own inventory wins over the public decoder."""
    v = normalize_vin(vin)
    if not v:
        raise HTTPException(422, detail="A VIN is 17 letters and numbers, without I, O or Q")
    listing = db.scalar(select(Listing).where(Listing.org_id == user.org_id, Listing.vin == v))
    if listing:
        return {
            "source": "inventory", "vin": v, "listing_id": listing.id, "model_year": listing.model_year, "make": listing.make,
            "model": listing.model, "trim": listing.trim, "condition": listing.condition, "msrp": listing.msrp, "price": listing.price,
        }
    try:
        out = decode_nhtsa(v)
    except VinLookupError as e:
        raise HTTPException(502, detail=str(e)) from e
    # Use the pricing index spelling of the make when it matches, so lookups line up
    known = db.scalar(select(VehiclePricing.make).where(VehiclePricing.org_id == user.org_id, func.lower(VehiclePricing.make) == out["make"].lower()).limit(1))
    if known:
        out["make"] = known
    return {"source": "nhtsa", "vin": v, **out}


@extras.get("/catalog/makes")
def list_makes(user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Makes, models and trims known to this org, merged from pricing, rate sheets and inventory."""
    tree: dict[str, dict[str, set]] = {}

    def add(make, model, trim=""):
        if not make:
            return
        m = tree.setdefault(make.strip().title() if make.islower() else make.strip(), {})
        if model:
            m.setdefault(model.strip(), set())
            if trim:
                m[model.strip()].add(trim.strip())

    for make, model, trim in db.execute(select(VehiclePricing.make, VehiclePricing.model, VehiclePricing.trim).where(VehiclePricing.org_id == user.org_id)):
        add(make, model, trim)
    for make, model, trim in db.execute(select(LeaseProgram.make, LeaseProgram.model, LeaseProgram.trim).where(LeaseProgram.org_id == user.org_id)):
        add(make, model, trim or "")
    return {make: {model: sorted(trims) for model, trims in sorted(models.items())} for make, models in sorted(tree.items())}


@extras.get("/pricing/lookup")
def pricing_lookup(make: str, model: str, model_year: int | None = None, trim: str = "", user: User = Depends(current_user), db: Session = Depends(get_db)):
    stmt = select(VehiclePricing).where(
        VehiclePricing.org_id == user.org_id, func.lower(VehiclePricing.make) == make.lower(), func.lower(VehiclePricing.model) == model.lower()
    )
    if model_year:
        stmt = stmt.where(VehiclePricing.model_year == model_year)
    if trim:
        stmt = stmt.where(func.lower(VehiclePricing.trim) == trim.lower())
    row = db.scalars(stmt.order_by(VehiclePricing.model_year.desc())).first()
    return PricingOut.model_validate(row).model_dump(mode="json") if row else None


routers = [lenders, lease_programs, finance_programs, rebates, extras, pricing, tax_locations]
