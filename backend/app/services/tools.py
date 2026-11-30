"""One tool layer for the in app AI assistant and the MCP server.

Every tool takes (db, user, **args), stays inside the user's org, and returns JSON friendly data.
"""

from datetime import datetime, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..models import Activity, Listing, Opportunity, Organization, Person, PipelineStage, Quote, TaxLocation, User, VehiclePricing
from ..schemas import DeskRequest
from .desking import desk


def _person(p: Person) -> dict:
    return {"id": p.id, "name": f"{p.first_name} {p.last_name}".strip(), "email": p.email, "phone": p.phone, "source": p.source, "tags": p.tags}


def search_people(db: Session, user: User, query: str, limit: int = 10) -> dict:
    like = f"%{query.lower()}%"
    rows = db.scalars(
        select(Person)
        .where(Person.org_id == user.org_id)
        .where(or_(func.lower(Person.first_name).like(like), func.lower(Person.last_name).like(like), func.lower(Person.email).like(like), Person.phone.like(like)))
        .limit(min(limit, 50))
    )
    return {"people": [_person(p) for p in rows]}


def get_person(db: Session, user: User, person_id: int) -> dict:
    p = db.get(Person, person_id)
    if not p or p.org_id != user.org_id:
        return {"error": "person not found"}
    acts = db.scalars(select(Activity).where(Activity.person_id == p.id).order_by(Activity.created_at.desc()).limit(10))
    quotes = db.scalars(select(Quote).where(Quote.person_id == p.id).order_by(Quote.updated_at.desc()).limit(5))
    return {
        **_person(p),
        "notes": p.notes,
        "vehicles": [{"year": v.model_year, "make": v.make, "model": v.model, "status": v.status, "lease_end": v.lease_end_date.isoformat() if v.lease_end_date else None} for v in p.vehicles],
        "recent_activity": [{"kind": a.kind, "body": a.body[:300], "at": a.created_at.isoformat()} for a in acts],
        "quotes": [{"id": q.id, "title": q.title, "payment": (q.selected or {}).get("monthly_payment")} for q in quotes],
    }


def list_opportunities(db: Session, user: User, stage: str | None = None, mine: bool = False, query: str | None = None, limit: int = 25) -> dict:
    stmt = select(Opportunity).join(PipelineStage).join(Person).where(Opportunity.org_id == user.org_id)
    if stage:
        stmt = stmt.where(func.lower(PipelineStage.name) == stage.lower())
    else:
        stmt = stmt.where(PipelineStage.kind == "open")
    if mine:
        stmt = stmt.where(Opportunity.assigned_user_id == user.id)
    if query:
        like = f"%{query.lower()}%"
        stmt = stmt.where(or_(func.lower(Person.first_name).like(like), func.lower(Person.last_name).like(like), func.lower(Opportunity.title).like(like)))
    rows = db.scalars(stmt.order_by(Opportunity.updated_at.desc()).limit(min(limit, 100)))
    return {
        "opportunities": [
            {"id": o.id, "person_id": o.person_id, "person": f"{o.person.first_name} {o.person.last_name}".strip(), "stage": o.stage.name, "title": o.title, "updated": o.updated_at.isoformat()}
            for o in rows
        ]
    }


def pipeline_summary(db: Session, user: User) -> dict:
    rows = db.execute(
        select(PipelineStage.name, func.count(Opportunity.id))
        .outerjoin(Opportunity, Opportunity.stage_id == PipelineStage.id)
        .where(PipelineStage.org_id == user.org_id)
        .group_by(PipelineStage.id)
        .order_by(PipelineStage.position)
    ).all()
    return {"stages": [{"stage": n, "count": c} for n, c in rows]}


def list_quotes(db: Session, user: User, query: str | None = None, limit: int = 10) -> dict:
    stmt = select(Quote).where(Quote.org_id == user.org_id)
    if query:
        like = f"%{query.lower()}%"
        stmt = stmt.where(or_(func.lower(Quote.title).like(like), func.lower(Quote.make).like(like), func.lower(Quote.model).like(like)))
    rows = db.scalars(stmt.order_by(Quote.updated_at.desc()).limit(min(limit, 50)))
    out = []
    for q in rows:
        s = q.selected or {}
        out.append({"id": q.id, "title": q.title, "person_id": q.person_id, "deal_type": s.get("deal_type"), "payment": s.get("monthly_payment"), "term": s.get("term"), "created": q.created_at.isoformat()})
    return {"quotes": out}


def quote_vehicle(
    db: Session,
    user: User,
    make: str,
    model: str,
    model_year: int | None = None,
    trim: str = "",
    msrp: float | None = None,
    selling_price: float | None = None,
    deal_type: str = "lease",
    term: int | None = None,
    annual_miles: int | None = None,
    cash_down: float = 0,
    zipcode: str | None = None,
) -> dict:
    """Price a vehicle against the rate sheet. Fills MSRP and price from the pricing index when missing."""
    if msrp is None or selling_price is None:
        stmt = select(VehiclePricing).where(
            VehiclePricing.org_id == user.org_id, func.lower(VehiclePricing.make) == make.lower(), func.lower(VehiclePricing.model) == model.lower()
        )
        if model_year:
            stmt = stmt.where(VehiclePricing.model_year == model_year)
        if trim:
            stmt = stmt.where(func.lower(VehiclePricing.trim) == trim.lower())
        p = db.scalars(stmt.order_by(VehiclePricing.model_year.desc())).first()
        if not p and msrp is None:
            return {"error": "No pricing on file for that vehicle. Provide msrp and selling_price."}
        if p:
            msrp = msrp or p.msrp
            selling_price = selling_price or p.target_price or p.msrp
            model_year = model_year or p.model_year
            trim = trim or p.trim
    tax_location_id = None
    if zipcode:
        loc = db.scalar(select(TaxLocation).where(TaxLocation.org_id == user.org_id, TaxLocation.zipcode == zipcode))
        tax_location_id = loc.id if loc else None
    req = DeskRequest(
        model_year=model_year,
        make=make,
        model=model,
        trim=trim or "",
        msrp=msrp,
        selling_price=selling_price,
        deal_types=[deal_type],
        lease_terms=[term] if term and deal_type == "lease" else None,
        finance_terms=[term] if term and deal_type == "finance" else None,
        annual_miles=annual_miles,
        cash_down=cash_down,
        tax_location_id=tax_location_id,
    )
    org = db.get(Organization, user.org_id)
    result = desk(db, org, req)
    slim = [
        {k: o.get(k) for k in ("deal_type", "lender_name", "term", "annual_miles", "monthly_payment", "due_at_signing", "money_factor", "apr", "residual_pct", "rebate_total")}
        for o in result["options"][:12]
    ]
    return {"vehicle": f"{model_year or ''} {make} {model} {trim}".strip(), "msrp": msrp, "selling_price": selling_price, "tax": result["tax"]["name"], "options": slim, "warnings": result["warnings"]}


def search_inventory(db: Session, user: User, make: str | None = None, model: str | None = None, max_price: float | None = None, limit: int = 10) -> dict:
    stmt = select(Listing).where(Listing.org_id == user.org_id, Listing.status == "active")
    if make:
        stmt = stmt.where(func.lower(Listing.make) == make.lower())
    if model:
        stmt = stmt.where(func.lower(Listing.model) == model.lower())
    if max_price:
        stmt = stmt.where(Listing.price <= max_price)
    rows = db.scalars(stmt.order_by(Listing.price.asc().nulls_last()).limit(min(limit, 50)))
    return {
        "listings": [
            {"id": r.id, "vin": r.vin, "year": r.model_year, "make": r.make, "model": r.model, "trim": r.trim, "msrp": r.msrp, "price": r.price, "dealer": r.dealership.name if r.dealership else ""}
            for r in rows
        ]
    }


def add_note(db: Session, user: User, person_id: int, body: str) -> dict:
    p = db.get(Person, person_id)
    if not p or p.org_id != user.org_id:
        return {"error": "person not found"}
    a = Activity(org_id=user.org_id, user_id=user.id, person_id=p.id, kind="note", body=body[:5000], created_at=datetime.now(timezone.utc))
    db.add(a)
    db.commit()
    return {"ok": True, "activity_id": a.id}


TOOLS = {
    "search_people": {
        "fn": search_people,
        "description": "Search CRM people by name, email or phone.",
        "schema": {"type": "object", "properties": {"query": {"type": "string"}, "limit": {"type": "integer"}}, "required": ["query"]},
        "writes": False,
    },
    "get_person": {
        "fn": get_person,
        "description": "Get one person with vehicles, recent activity and quotes.",
        "schema": {"type": "object", "properties": {"person_id": {"type": "integer"}}, "required": ["person_id"]},
        "writes": False,
    },
    "list_opportunities": {
        "fn": list_opportunities,
        "description": "List pipeline opportunities. Defaults to open stages. Filter by stage name, mine, or a text query.",
        "schema": {"type": "object", "properties": {"stage": {"type": "string"}, "mine": {"type": "boolean"}, "query": {"type": "string"}, "limit": {"type": "integer"}}},
        "writes": False,
    },
    "pipeline_summary": {
        "fn": pipeline_summary,
        "description": "Count of opportunities in each pipeline stage.",
        "schema": {"type": "object", "properties": {}},
        "writes": False,
    },
    "list_quotes": {
        "fn": list_quotes,
        "description": "List recent saved quotes, optionally filtered by text such as a model name.",
        "schema": {"type": "object", "properties": {"query": {"type": "string"}, "limit": {"type": "integer"}}},
        "writes": False,
    },
    "quote_vehicle": {
        "fn": quote_vehicle,
        "description": "Run a live lease, finance or cash quote against the rate sheet. MSRP and price come from the pricing index when omitted.",
        "schema": {
            "type": "object",
            "properties": {
                "make": {"type": "string"},
                "model": {"type": "string"},
                "model_year": {"type": "integer"},
                "trim": {"type": "string"},
                "msrp": {"type": "number"},
                "selling_price": {"type": "number"},
                "deal_type": {"type": "string", "enum": ["lease", "finance", "cash"]},
                "term": {"type": "integer"},
                "annual_miles": {"type": "integer"},
                "cash_down": {"type": "number"},
                "zipcode": {"type": "string"},
            },
            "required": ["make", "model"],
        },
        "writes": False,
    },
    "search_inventory": {
        "fn": search_inventory,
        "description": "Search active dealer inventory by make, model and max price.",
        "schema": {"type": "object", "properties": {"make": {"type": "string"}, "model": {"type": "string"}, "max_price": {"type": "number"}, "limit": {"type": "integer"}}},
        "writes": False,
    },
    "add_note": {
        "fn": add_note,
        "description": "Add a note to a person's CRM timeline.",
        "schema": {"type": "object", "properties": {"person_id": {"type": "integer"}, "body": {"type": "string"}}, "required": ["person_id", "body"]},
        "writes": True,
    },
}


def run_tool(db: Session, user: User, name: str, args: dict) -> dict:
    spec = TOOLS.get(name)
    if not spec:
        return {"error": f"unknown tool {name}"}
    allowed = set(spec["schema"].get("properties", {}))
    clean = {k: v for k, v in (args or {}).items() if k in allowed}
    try:
        return spec["fn"](db, user, **clean)
    except (TypeError, ValueError) as e:
        return {"error": str(e)}
