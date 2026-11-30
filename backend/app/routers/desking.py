from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import PlainTextResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..crud import check_foreign_keys
from ..db import get_db
from ..deps import current_user, get_owned
from ..models import Activity, Opportunity, Organization, Person, Quote, User
from ..schemas import DeskRequest, QuoteIn, QuoteOut, QuoteUpdate
from ..services.desking import desk, quote_text
from ..services.pdf import render_quote_pdf

router = APIRouter(tags=["desking"])


def _vehicle(q: Quote) -> str:
    return " ".join(str(x) for x in (q.model_year, q.make, q.model, q.trim) if x)


def _run(db: Session, user: User, req: DeskRequest) -> dict:
    org = db.get(Organization, user.org_id)
    try:
        return desk(db, org, req)
    except ValueError as e:
        raise HTTPException(422, detail=str(e))


@router.post("/desk/calculate")
def calculate(req: DeskRequest, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Price every matching lender program for this vehicle without saving anything."""
    return _run(db, user, req)


@router.get("/quotes")
def list_quotes(
    q: str | None = None,
    person_id: int | None = None,
    opportunity_id: int | None = None,
    mine: bool = False,
    limit: int = 50,
    offset: int = 0,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Quote).where(Quote.org_id == user.org_id)
    if person_id:
        stmt = stmt.where(Quote.person_id == person_id)
    if opportunity_id:
        stmt = stmt.where(Quote.opportunity_id == opportunity_id)
    if mine:
        stmt = stmt.where(Quote.user_id == user.id)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(or_(func.lower(Quote.title).like(like), func.lower(Quote.make).like(like), func.lower(Quote.model).like(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery()))
    rows = db.scalars(stmt.order_by(Quote.updated_at.desc()).limit(min(limit, 200)).offset(offset))
    return {"items": [QuoteOut.model_validate(r).model_dump(mode="json") for r in rows], "total": total}


@router.post("/quotes", response_model=QuoteOut, status_code=201)
def create_quote(payload: QuoteIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    check_foreign_keys(db, payload.model_dump(), {"person_id": Person, "opportunity_id": Opportunity}, user.org_id)
    result = _run(db, user, payload.request)
    options = result["options"]
    selected = None
    if payload.selected_index is not None:
        if not 0 <= payload.selected_index < len(options):
            raise HTTPException(422, detail="selected_index out of range")
        selected = options[payload.selected_index]
    r = payload.request
    quote = Quote(
        org_id=user.org_id,
        user_id=user.id,
        person_id=payload.person_id,
        opportunity_id=payload.opportunity_id,
        title=payload.title or f"{r.model_year or ''} {r.make} {r.model} {r.trim}".strip(),
        model_year=r.model_year,
        make=r.make,
        model=r.model,
        trim=r.trim,
        vin=r.vin,
        msrp=r.msrp,
        selling_price=r.selling_price,
        request=r.model_dump(mode="json"),
        options=options,
        selected=selected,
    )
    db.add(quote)
    db.flush()
    if payload.person_id or payload.opportunity_id:
        db.add(
            Activity(
                org_id=user.org_id,
                person_id=payload.person_id,
                opportunity_id=payload.opportunity_id,
                user_id=user.id,
                kind="system",
                body=f"Quote #{quote.id} saved: {quote.title}",
            )
        )
    db.commit()
    db.refresh(quote)
    return quote


@router.get("/quotes/{quote_id}", response_model=QuoteOut)
def get_quote(quote_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return get_owned(db, Quote, quote_id, user.org_id)


@router.patch("/quotes/{quote_id}", response_model=QuoteOut)
def update_quote(quote_id: int, payload: QuoteUpdate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    quote = get_owned(db, Quote, quote_id, user.org_id)
    data = payload.model_dump(exclude_unset=True)
    check_foreign_keys(db, data, {"person_id": Person, "opportunity_id": Opportunity}, user.org_id)
    idx = data.pop("selected_index", None)
    if idx is not None:
        if not 0 <= idx < len(quote.options):
            raise HTTPException(422, detail="selected_index out of range")
        quote.selected = quote.options[idx]
    for k, v in data.items():
        setattr(quote, k, v)
    db.commit()
    db.refresh(quote)
    return quote


@router.post("/quotes/{quote_id}/recalculate", response_model=QuoteOut)
def recalculate_quote(quote_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Re run the saved request against today's rate sheet."""
    quote = get_owned(db, Quote, quote_id, user.org_id)
    result = _run(db, user, DeskRequest(**quote.request))
    quote.options = result["options"]
    if quote.selected:
        same = [
            o for o in quote.options if o["deal_type"] == quote.selected["deal_type"] and o.get("lender_id") == quote.selected.get("lender_id") and o["term"] == quote.selected["term"]
        ]
        quote.selected = same[0] if same else None
    db.commit()
    db.refresh(quote)
    return quote


@router.delete("/quotes/{quote_id}", status_code=204)
def delete_quote(quote_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(get_owned(db, Quote, quote_id, user.org_id))
    db.commit()
    return Response(status_code=204)


def _selected_or_first(quote: Quote) -> dict:
    option = quote.selected or (quote.options[0] if quote.options else None)
    if not option:
        raise HTTPException(422, detail="Quote has no options")
    return option


@router.get("/quotes/{quote_id}/text", response_class=PlainTextResponse)
def quote_as_text(quote_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    quote = get_owned(db, Quote, quote_id, user.org_id)
    org = db.get(Organization, user.org_id)
    return quote_text(_vehicle(quote), _selected_or_first(quote), (org.settings or {}).get("quote_disclaimer", ""))


@router.get("/quotes/{quote_id}/pdf")
def quote_pdf(quote_id: int, user: User = Depends(current_user), db: Session = Depends(get_db)):
    quote = get_owned(db, Quote, quote_id, user.org_id)
    org = db.get(Organization, user.org_id)
    person = db.get(Person, quote.person_id) if quote.person_id else None
    pdf = render_quote_pdf(
        org_name=org.name,
        vehicle=_vehicle(quote),
        customer=f"{person.first_name} {person.last_name}".strip() if person else "",
        option=_selected_or_first(quote),
        disclaimer=(org.settings or {}).get("quote_disclaimer", ""),
        quote_id=quote.id,
    )
    return Response(pdf, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="quote-{quote.id}.pdf"'})
