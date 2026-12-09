from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.orm import Session

from ..crud import check_foreign_keys, crud_router
from ..db import get_db
from ..deps import current_user, get_owned, require_role
from ..models import (
    Activity,
    CustomerVehicle,
    Household,
    Notification,
    Opportunity,
    Organization,
    Person,
    PipelineStage,
    Quote,
    User,
)
from ..schemas import (
    ActivityIn,
    ActivityOut,
    ActivityUpdate,
    CustomerVehicleIn,
    CustomerVehicleOut,
    CustomerVehicleUpdate,
    HouseholdIn,
    HouseholdOut,
    HouseholdUpdate,
    MoveIn,
    OpportunityIn,
    OpportunityOut,
    OpportunityUpdate,
    PersonIn,
    PersonOut,
    PersonUpdate,
    QuoteOut,
    SaleIn,
    StageIn,
    StageOut,
    StageUpdate,
)
from ..services.csv_io import read_csv, write_csv

extras = APIRouter(prefix="/crm", tags=["crm"])

PERSON_FIELDS = ["first_name", "last_name", "email", "phone", "address", "city", "state", "zipcode", "source", "notes"]


class IdsIn(BaseModel):
    ids: list[int]


class MembersIn(BaseModel):
    person_ids: list[int]


class ReorderIn(BaseModel):
    stage_ids: list[int]


def _log(db: Session, user: User, body: str, person_id=None, opportunity_id=None) -> None:
    db.add(Activity(org_id=user.org_id, user_id=user.id, person_id=person_id, opportunity_id=opportunity_id, kind="system", body=body))


# People


@extras.get("/people/export.csv", response_class=PlainTextResponse)
def export_people(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Person).where(Person.org_id == user.org_id).order_by(Person.last_name))
    data = [{f: getattr(p, f) for f in PERSON_FIELDS} for p in rows]
    return PlainTextResponse(write_csv(data, PERSON_FIELDS), media_type="text/csv")


@extras.post("/imports/preview")
async def import_preview(file: UploadFile = File(...), user: User = Depends(current_user)):
    rows = read_csv(await file.read())
    columns = sorted({k for r in rows for k in r})
    return {"rows": len(rows), "columns": columns, "known_columns": [c for c in columns if c in PERSON_FIELDS], "sample": rows[:10]}


@extras.post("/imports/commit")
async def import_commit(
    file: UploadFile = File(...),
    stage_id: int | None = Query(None, description="Also open an opportunity in this stage for each person"),
    skip_duplicates: bool = True,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    if stage_id:
        get_owned(db, PipelineStage, stage_id, user.org_id)
    rows = read_csv(await file.read())
    created = skipped = 0
    for row in rows:
        first = row.get("first_name") or (row.get("name", "").split(" ")[0] if row.get("name") else "")
        if not first:
            skipped += 1
            continue
        email, phone = row.get("email", "").lower(), row.get("phone", "")
        if skip_duplicates and (email or phone):
            dup = db.scalar(
                select(Person.id).where(Person.org_id == user.org_id, or_(*([Person.email == email] if email else []), *([Person.phone == phone] if phone else [])))
            )
            if dup:
                skipped += 1
                continue
        data = {f: row.get(f, "") for f in PERSON_FIELDS}
        data["first_name"] = first
        if not data["last_name"] and row.get("name") and " " in row["name"]:
            data["last_name"] = row["name"].split(" ", 1)[1]
        data["email"] = email
        p = Person(org_id=user.org_id, owner_id=user.id, **data)
        db.add(p)
        db.flush()
        if stage_id:
            db.add(Opportunity(org_id=user.org_id, person_id=p.id, stage_id=stage_id, assigned_user_id=user.id, source=data["source"], title=f"{p.first_name} {p.last_name}".strip()))
        created += 1
    db.commit()
    return {"created": created, "skipped": skipped}


@extras.post("/people/bulk_delete")
def bulk_delete_people(payload: IdsIn, user: User = Depends(require_role("manager")), db: Session = Depends(get_db)):
    res = db.execute(delete(Person).where(Person.org_id == user.org_id, Person.id.in_(payload.ids)))
    db.commit()
    return {"deleted": res.rowcount}


@extras.post("/people/bulk_mark_dead")
def bulk_mark_dead(payload: IdsIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    res = db.execute(update(Person).where(Person.org_id == user.org_id, Person.id.in_(payload.ids)).values(is_dead=True))
    db.commit()
    return {"updated": res.rowcount}


@extras.get("/people/{person_id}/detail")
def person_detail(person_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    p = get_owned(db, Person, person_id, user.org_id)
    opps = db.scalars(select(Opportunity).where(Opportunity.person_id == p.id).order_by(Opportunity.updated_at.desc()))
    acts = db.scalars(select(Activity).where(Activity.person_id == p.id).order_by(Activity.created_at.desc()).limit(200))
    quotes = db.scalars(select(Quote).where(Quote.person_id == p.id).order_by(Quote.updated_at.desc()))
    household = None
    if p.household_id:
        h = db.get(Household, p.household_id)
        household = {
            "id": h.id,
            "name": h.name,
            "members": [{"id": m.id, "name": f"{m.first_name} {m.last_name}".strip()} for m in h.members if m.id != p.id],
        }
    return {
        "person": PersonOut.model_validate(p).model_dump(mode="json"),
        "vehicles": [CustomerVehicleOut.model_validate(v).model_dump(mode="json") for v in p.vehicles],
        "opportunities": [_opp_out(o) for o in opps],
        "activities": [ActivityOut.model_validate(a).model_dump(mode="json") for a in acts],
        "quotes": [QuoteOut.model_validate(q).model_dump(mode="json") for q in quotes],
        "household": household,
    }


# Households


@extras.post("/households/{household_id}/add_members", response_model=HouseholdOut)
def add_members(household_id: int, payload: MembersIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    h = get_owned(db, Household, household_id, user.org_id)
    for pid in payload.person_ids:
        get_owned(db, Person, pid, user.org_id).household_id = h.id
    db.commit()
    return h


@extras.post("/households/{household_id}/remove_members", response_model=HouseholdOut)
def remove_members(household_id: int, payload: MembersIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    h = get_owned(db, Household, household_id, user.org_id)
    for pid in payload.person_ids:
        p = get_owned(db, Person, pid, user.org_id)
        if p.household_id == h.id:
            p.household_id = None
    db.commit()
    return h


@extras.get("/households/{household_id}/members", response_model=list[PersonOut])
def household_members(household_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return get_owned(db, Household, household_id, user.org_id).members


# Stages


@extras.post("/stages/reorder", response_model=list[StageOut])
def reorder_stages(payload: ReorderIn, user: User = Depends(require_role("manager")), db: Session = Depends(get_db)):
    for i, sid in enumerate(payload.stage_ids):
        get_owned(db, PipelineStage, sid, user.org_id).position = i
    db.commit()
    return list(db.scalars(select(PipelineStage).where(PipelineStage.org_id == user.org_id).order_by(PipelineStage.position)))


# Opportunities


def _opp_out(o: Opportunity) -> dict:
    out = OpportunityOut.model_validate(o).model_dump(mode="json")
    out["person_name"] = f"{o.person.first_name} {o.person.last_name}".strip() if o.person else ""
    return out


@extras.get("/opportunities")
def list_opportunities(
    stage_id: int | None = None,
    person_id: int | None = None,
    assigned_user_id: int | None = None,
    mine: bool = False,
    q: str | None = None,
    include_closed: bool = True,
    limit: int = Query(500, le=2000),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Opportunity).join(Person).join(PipelineStage).where(Opportunity.org_id == user.org_id)
    if stage_id:
        stmt = stmt.where(Opportunity.stage_id == stage_id)
    if person_id:
        stmt = stmt.where(Opportunity.person_id == person_id)
    if assigned_user_id:
        stmt = stmt.where(Opportunity.assigned_user_id == assigned_user_id)
    if mine:
        stmt = stmt.where(Opportunity.assigned_user_id == user.id)
    if not include_closed:
        stmt = stmt.where(PipelineStage.kind == "open")
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(or_(func.lower(Person.first_name).like(like), func.lower(Person.last_name).like(like), func.lower(Opportunity.title).like(like)))
    rows = list(db.scalars(stmt.order_by(Opportunity.stage_id, Opportunity.position, Opportunity.updated_at.desc()).limit(limit)))
    return {"items": _with_card_details(db, user.org_id, rows)}


STALE_AFTER = timedelta(days=7)


def _aware(dt: datetime | None) -> datetime | None:
    # SQLite hands back naive datetimes; everything is stored in UTC
    return dt.replace(tzinfo=timezone.utc) if dt and dt.tzinfo is None else dt


def _with_card_details(db: Session, org_id: int, rows: list[Opportunity]) -> list[dict]:
    """Add what a pipeline card shows: phone, vehicle of interest and a follow up status."""
    ids = [o.id for o in rows]
    if not ids:
        return []
    next_task = dict(db.execute(
        select(Activity.opportunity_id, func.min(Activity.due_at)).where(
            Activity.org_id == org_id, Activity.opportunity_id.in_(ids), Activity.kind == "task",
            Activity.completed_at.is_(None), Activity.due_at.is_not(None),
        ).group_by(Activity.opportunity_id)
    ).all())
    last_touch = dict(db.execute(
        select(Activity.opportunity_id, func.max(Activity.created_at)).where(
            Activity.org_id == org_id, Activity.opportunity_id.in_(ids), Activity.kind != "system",
        ).group_by(Activity.opportunity_id)
    ).all())
    vehicles: dict[int, str] = {}
    for opp_id, title in db.execute(
        select(Quote.opportunity_id, Quote.title).where(Quote.org_id == org_id, Quote.opportunity_id.in_(ids)).order_by(Quote.created_at.desc())
    ):
        vehicles.setdefault(opp_id, title)
    now = datetime.now(timezone.utc)
    out = []
    for o in rows:
        item = _opp_out(o)
        item["person_phone"] = o.person.phone if o.person else ""
        item["vehicle"] = vehicles.get(o.id) or o.title
        due = _aware(next_task.get(o.id))
        touched = max(filter(None, [_aware(last_touch.get(o.id)), _aware(o.updated_at), _aware(o.created_at)]), default=now)
        if o.stage and o.stage.kind != "open":
            status = "closed"
        elif due and due < now:
            status = "overdue"
        elif due and due < now + timedelta(days=1):
            status = "due_soon"
        elif not due and now - touched > STALE_AFTER:
            status = "stale"
        else:
            status = "on_track"
        item["follow_up"] = status
        item["next_task_due"] = due.isoformat() if due else None
        out.append(item)
    return out


@extras.get("/opportunities/counts")
def opportunity_counts(user: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Opportunity.stage_id, func.count(Opportunity.id)).where(Opportunity.org_id == user.org_id).group_by(Opportunity.stage_id)
    ).all()
    return {str(sid): n for sid, n in rows}


@extras.post("/opportunities", status_code=201)
def create_opportunity(payload: OpportunityIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    data = payload.model_dump()
    check_foreign_keys(db, data, {"person_id": Person, "stage_id": PipelineStage, "assigned_user_id": User}, user.org_id)
    if not data["assigned_user_id"]:
        data["assigned_user_id"] = user.id
    o = Opportunity(org_id=user.org_id, **data)
    db.add(o)
    db.flush()
    _log(db, user, "Opportunity opened", person_id=o.person_id, opportunity_id=o.id)
    db.commit()
    db.refresh(o)
    return _opp_out(o)


@extras.get("/opportunities/{opp_id}")
def get_opportunity(opp_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = get_owned(db, Opportunity, opp_id, user.org_id)
    out = _opp_out(o)
    out["quotes"] = [QuoteOut.model_validate(q).model_dump(mode="json") for q in db.scalars(select(Quote).where(Quote.opportunity_id == o.id))]
    out["vehicles"] = [
        CustomerVehicleOut.model_validate(v).model_dump(mode="json") for v in db.scalars(select(CustomerVehicle).where(CustomerVehicle.opportunity_id == o.id))
    ]
    out["activities"] = [
        ActivityOut.model_validate(a).model_dump(mode="json")
        for a in db.scalars(select(Activity).where(Activity.opportunity_id == o.id).order_by(Activity.created_at.desc()))
    ]
    return out


@extras.patch("/opportunities/{opp_id}")
def update_opportunity(opp_id: int, payload: OpportunityUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = get_owned(db, Opportunity, opp_id, user.org_id)
    data = payload.model_dump(exclude_unset=True)
    check_foreign_keys(db, data, {"stage_id": PipelineStage, "assigned_user_id": User}, user.org_id)
    for k, v in data.items():
        setattr(o, k, v)
    db.commit()
    db.refresh(o)
    return _opp_out(o)


@extras.delete("/opportunities/{opp_id}", status_code=204)
def delete_opportunity(opp_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(get_owned(db, Opportunity, opp_id, user.org_id))
    db.commit()
    return Response(status_code=204)


@extras.post("/opportunities/{opp_id}/move")
def move_opportunity(opp_id: int, payload: MoveIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = get_owned(db, Opportunity, opp_id, user.org_id)
    stage = get_owned(db, PipelineStage, payload.stage_id, user.org_id)
    if o.stage_id != stage.id:
        _log(db, user, f"Moved to {stage.name}", person_id=o.person_id, opportunity_id=o.id)
    # Make room at the target position, then place the card
    db.execute(
        update(Opportunity)
        .where(Opportunity.org_id == user.org_id, Opportunity.stage_id == stage.id, Opportunity.position >= payload.position, Opportunity.id != o.id)
        .values(position=Opportunity.position + 1)
    )
    o.stage_id, o.position = stage.id, payload.position
    db.commit()
    db.refresh(o)
    return _opp_out(o)


@extras.post("/opportunities/{opp_id}/attach_quote/{quote_id}")
def attach_quote(opp_id: int, quote_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = get_owned(db, Opportunity, opp_id, user.org_id)
    q = get_owned(db, Quote, quote_id, user.org_id)
    q.opportunity_id, q.person_id = o.id, o.person_id
    _log(db, user, f"Quote #{q.id} attached", person_id=o.person_id, opportunity_id=o.id)
    db.commit()
    return {"ok": True}


@extras.post("/opportunities/{opp_id}/sale")
def record_sale(opp_id: int, payload: SaleIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Close the deal: mark the vehicle purchased, store profit, move to the won stage."""
    o = get_owned(db, Opportunity, opp_id, user.org_id)
    v = payload.model_dump()
    quote_id = v.pop("quote_id")
    if quote_id:
        q = get_owned(db, Quote, quote_id, user.org_id)
        for f in ("model_year", "make", "model", "trim", "vin"):
            v[f] = v[f] or getattr(q, f)
        if q.selected:
            v["lender"] = v["lender"] or q.selected.get("lender_name", "")
            v["term_months"] = v["term_months"] or q.selected.get("term") or None
        q.status = "accepted"
    lease_end = None
    if v["deal_type"] == "lease" and v["term_months"]:
        m = payload.sold_on.month - 1 + v["term_months"]
        lease_end = date(payload.sold_on.year + m // 12, m % 12 + 1, min(payload.sold_on.day, 28))
    vehicle = CustomerVehicle(
        org_id=user.org_id,
        person_id=o.person_id,
        opportunity_id=o.id,
        status="purchased",
        model_year=v["model_year"],
        make=v["make"],
        model=v["model"],
        trim=v["trim"],
        vin=v["vin"],
        deal_type=v["deal_type"],
        lender=v["lender"],
        term_months=v["term_months"],
        purchased_on=payload.sold_on,
        lease_end_date=lease_end,
    )
    db.add(vehicle)
    db.flush()
    o.sold_on, o.sold_vehicle_id, o.deal_type, o.lender = payload.sold_on, vehicle.id, v["deal_type"], v["lender"]
    o.front_profit, o.broker_fee = payload.front_profit, payload.broker_fee
    won = db.scalar(select(PipelineStage).where(PipelineStage.org_id == user.org_id, PipelineStage.kind == "won").order_by(PipelineStage.position))
    if won:
        o.stage_id = won.id
    _log(db, user, f"Sold: {v['model_year'] or ''} {v['make']} {v['model']} ({v['deal_type']})", person_id=o.person_id, opportunity_id=o.id)
    db.commit()
    db.refresh(o)
    return _opp_out(o)


@extras.post("/opportunities/{opp_id}/reverse_sale")
def reverse_sale(opp_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    o = get_owned(db, Opportunity, opp_id, user.org_id)
    if not o.sold_on:
        raise HTTPException(400, detail="Opportunity has no sale")
    if o.sold_vehicle_id:
        veh = db.get(CustomerVehicle, o.sold_vehicle_id)
        o.sold_vehicle_id = None
        if veh:
            db.delete(veh)
    o.sold_on, o.front_profit, o.broker_fee, o.deal_type, o.lender = None, 0, 0, "", ""
    first_open = db.scalar(select(PipelineStage).where(PipelineStage.org_id == user.org_id, PipelineStage.kind == "open").order_by(PipelineStage.position.desc()))
    if first_open:
        o.stage_id = first_open.id
    _log(db, user, "Sale reversed", person_id=o.person_id, opportunity_id=o.id)
    db.commit()
    db.refresh(o)
    return _opp_out(o)


# Activities


@extras.get("/activities")
def list_activities(
    person_id: int | None = None,
    opportunity_id: int | None = None,
    open_tasks: bool = False,
    limit: int = Query(100, le=500),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Activity).where(Activity.org_id == user.org_id)
    if person_id:
        stmt = stmt.where(Activity.person_id == person_id)
    if opportunity_id:
        stmt = stmt.where(Activity.opportunity_id == opportunity_id)
    if open_tasks:
        stmt = stmt.where(Activity.kind == "task", Activity.completed_at.is_(None)).order_by(Activity.due_at)
    else:
        stmt = stmt.order_by(Activity.created_at.desc())
    return {"items": [ActivityOut.model_validate(a).model_dump(mode="json") for a in db.scalars(stmt.limit(limit))]}


@extras.post("/activities", response_model=ActivityOut, status_code=201)
def create_activity(payload: ActivityIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    data = payload.model_dump()
    check_foreign_keys(db, data, {"person_id": Person, "opportunity_id": Opportunity}, user.org_id)
    if not data["person_id"] and not data["opportunity_id"]:
        raise HTTPException(422, detail="person_id or opportunity_id is required")
    if data["opportunity_id"] and not data["person_id"]:
        data["person_id"] = db.get(Opportunity, data["opportunity_id"]).person_id
    a = Activity(org_id=user.org_id, user_id=user.id, **data)
    db.add(a)
    db.commit()
    db.refresh(a)
    return a


@extras.patch("/activities/{activity_id}", response_model=ActivityOut)
def update_activity(activity_id: int, payload: ActivityUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = get_owned(db, Activity, activity_id, user.org_id)
    data = payload.model_dump(exclude_unset=True)
    if "completed" in data:
        a.completed_at = datetime.now(timezone.utc) if data.pop("completed") else None
    for k, v in data.items():
        setattr(a, k, v)
    db.commit()
    db.refresh(a)
    return a


@extras.delete("/activities/{activity_id}", status_code=204)
def delete_activity(activity_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(get_owned(db, Activity, activity_id, user.org_id))
    db.commit()
    return Response(status_code=204)


# Renewals


@extras.post("/renewals/run")
def run_renewals(months: int | None = None, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Open a renewal opportunity for every lease ending inside the window that does not already have one."""
    org = db.get(Organization, user.org_id)
    window = months or (org.settings or {}).get("renewal_window_months", 6)
    cutoff = date.today() + timedelta(days=int(window * 30.5))
    first_stage = db.scalar(select(PipelineStage).where(PipelineStage.org_id == user.org_id, PipelineStage.kind == "open").order_by(PipelineStage.position))
    if not first_stage:
        raise HTTPException(400, detail="Create an open pipeline stage first")
    vehicles = db.scalars(
        select(CustomerVehicle).where(
            CustomerVehicle.org_id == user.org_id, CustomerVehicle.lease_end_date.is_not(None), CustomerVehicle.lease_end_date <= cutoff
        )
    )
    created = []
    for v in vehicles:
        exists = db.scalar(
            select(Opportunity.id)
            .join(PipelineStage)
            .where(Opportunity.person_id == v.person_id, Opportunity.is_renewal.is_(True), PipelineStage.kind == "open")
        )
        if exists:
            continue
        o = Opportunity(
            org_id=user.org_id,
            person_id=v.person_id,
            stage_id=first_stage.id,
            assigned_user_id=user.id,
            is_renewal=True,
            title=f"Renewal: {v.model_year or ''} {v.make} {v.model} ends {v.lease_end_date:%b %Y}",
            source="renewal",
        )
        db.add(o)
        db.flush()
        db.add(Notification(org_id=user.org_id, user_id=user.id, kind="renewal", title=o.title, link=f"/crm/pipeline?opportunity={o.id}"))
        created.append(o.id)
    db.commit()
    return {"created": len(created), "opportunity_ids": created, "window_months": window}


people = crud_router(
    model=Person, create_schema=PersonIn, update_schema=PersonUpdate, out_schema=PersonOut, prefix="/crm/people", tag="crm",
    search_fields=("first_name", "last_name", "email", "phone"), filter_fields=("household_id", "owner_id", "is_dead", "source"),
    order_by=(Person.last_name, Person.first_name), fk_models={"household_id": Household, "owner_id": User},
)
households = crud_router(
    model=Household, create_schema=HouseholdIn, update_schema=HouseholdUpdate, out_schema=HouseholdOut, prefix="/crm/households",
    tag="crm", search_fields=("name",), order_by=(Household.name,),
)
stages = crud_router(
    model=PipelineStage, create_schema=StageIn, update_schema=StageUpdate, out_schema=StageOut, prefix="/crm/stages", tag="crm",
    write_role="manager", order_by=(PipelineStage.position,), filter_fields=("kind",),
)
vehicles = crud_router(
    model=CustomerVehicle, create_schema=CustomerVehicleIn, update_schema=CustomerVehicleUpdate, out_schema=CustomerVehicleOut,
    prefix="/crm/vehicles", tag="crm", search_fields=("make", "model", "vin"), filter_fields=("person_id", "status", "opportunity_id"),
    fk_models={"person_id": Person, "opportunity_id": Opportunity},
)

routers = [extras, people, households, stages, vehicles]
