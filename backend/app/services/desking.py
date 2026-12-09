"""Desking: match rate sheet programs and rebates to a vehicle, then price every option."""

from datetime import date

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..calc.finance import PurchaseInput, calculate_cash, calculate_finance
from ..calc.lease import LeaseInput, calculate_lease, mileage_adjusted_residual, solve_cash_down_for_das
from ..models import FinanceProgram, LeaseProgram, Lender, Organization, Rebate, TaxLocation
from ..schemas import DeskRequest


def _norm(s: str | None) -> str:
    return (s or "").strip().lower()


def _matches(row_value: str | int | None, wanted: str | int | None) -> bool:
    """A null on the rate sheet matches anything. Otherwise compare case insensitively."""
    if row_value in (None, ""):
        return True
    if isinstance(row_value, int):
        return wanted is None or row_value == wanted
    return _norm(row_value) == _norm(str(wanted or ""))


def _specificity(row) -> int:
    return (4 if row.trim else 0) + (2 if row.model else 0) + (1 if row.model_year else 0)


def _valid_on(stmt, model, today: date):
    return stmt.where(or_(model.valid_from.is_(None), model.valid_from <= today)).where(
        or_(model.valid_to.is_(None), model.valid_to >= today)
    )


def match_lease_programs(db: Session, org_id: int, req: DeskRequest, terms: list[int], miles: int, today: date) -> list[dict]:
    stmt = (
        select(LeaseProgram)
        .join(Lender)
        .where(LeaseProgram.org_id == org_id, Lender.active.is_(True))
        .where(func.lower(LeaseProgram.make) == _norm(req.make))
        .where(LeaseProgram.term_months.in_(terms))
    )
    if req.lender_ids:
        stmt = stmt.where(LeaseProgram.lender_id.in_(req.lender_ids))
    rows = [
        r
        for r in db.scalars(_valid_on(stmt, LeaseProgram, today))
        if _matches(r.model, req.model) and _matches(r.trim, req.trim) and _matches(r.model_year, req.model_year)
    ]
    # Best program per lender and term: exact mileage tier first, then the most specific row
    best: dict[tuple[int, int], tuple] = {}
    for r in rows:
        exact = r.annual_miles == miles
        score = (1 if exact else 0, _specificity(r), -abs(r.annual_miles - miles))
        key = (r.lender_id, r.term_months)
        if key not in best or score > best[key][0]:
            best[key] = (score, r)
    out = []
    for (score, r) in best.values():
        exact = score[0] == 1
        residual = r.residual_pct if exact else mileage_adjusted_residual(r.residual_pct, r.annual_miles, miles)
        out.append({"program": r, "residual_pct": residual, "residual_estimated": not exact})
    return out


def match_finance_programs(db: Session, org_id: int, req: DeskRequest, terms: list[int], today: date) -> list[FinanceProgram]:
    stmt = (
        select(FinanceProgram)
        .join(Lender)
        .where(FinanceProgram.org_id == org_id, Lender.active.is_(True))
        .where(func.lower(FinanceProgram.make) == _norm(req.make))
        .where(FinanceProgram.term_months.in_(terms))
        .where(FinanceProgram.is_used.is_(req.is_used))
    )
    if req.lender_ids:
        stmt = stmt.where(FinanceProgram.lender_id.in_(req.lender_ids))
    rows = [
        r
        for r in db.scalars(_valid_on(stmt, FinanceProgram, today))
        if _matches(r.model, req.model) and _matches(r.trim, req.trim) and _matches(r.model_year, req.model_year)
    ]
    best: dict[tuple[int, int], FinanceProgram] = {}
    for r in rows:
        key = (r.lender_id, r.term_months)
        if key not in best or _specificity(r) > _specificity(best[key]):
            best[key] = r
    return list(best.values())


def candidate_rebates(db: Session, org_id: int, req: DeskRequest, today: date) -> list[Rebate]:
    stmt = select(Rebate).where(Rebate.org_id == org_id, Rebate.active.is_(True), func.lower(Rebate.make) == _norm(req.make))
    return [
        r
        for r in db.scalars(_valid_on(stmt, Rebate, today))
        if _matches(r.model, req.model) and _matches(r.trim, req.trim) and _matches(r.model_year, req.model_year)
    ]


def pick_rebates(rebates: list[Rebate], deal_type: str, lender_id: int | None, req: DeskRequest) -> list[Rebate]:
    """Apply eligibility, exclusive groups and stacking rules. Returns the rebates that apply."""
    eligible = [
        r
        for r in rebates
        if r.applies_to in (deal_type, "all")
        and (r.lender_id is None or r.lender_id == lender_id)
        and r.id not in req.excluded_rebate_ids
        and (r.auto_apply or r.id in req.extra_rebate_ids)
    ]
    # One rebate per exclusive group: keep the largest
    grouped: dict[str, Rebate] = {}
    loose: list[Rebate] = []
    for r in eligible:
        if r.exclusive_group:
            g = r.exclusive_group.lower()
            if g not in grouped or r.amount > grouped[g].amount:
                grouped[g] = r
        else:
            loose.append(r)
    eligible = loose + list(grouped.values())
    stackable = [r for r in eligible if r.stackable]
    solo = [r for r in eligible if not r.stackable]
    best_solo = max(solo, key=lambda r: r.amount, default=None)
    if best_solo and best_solo.amount > sum(r.amount for r in stackable):
        return [best_solo]
    return stackable


def resolve_tax(db: Session, org_id: int, req: DeskRequest) -> dict:
    loc = None
    if req.tax_location_id:
        loc = db.get(TaxLocation, req.tax_location_id)
        if not loc or loc.org_id != org_id:
            raise ValueError("tax location not found")
    elif req.tax_rate is None:
        loc = db.scalar(select(TaxLocation).where(TaxLocation.org_id == org_id, TaxLocation.is_default.is_(True)))
    if loc:
        return {
            "location_id": loc.id,
            "name": loc.name,
            "rate": loc.tax_rate,
            "method": req.lease_tax_method or loc.lease_tax_method,
            "tax_rebates": loc.tax_rebates,
            "trade_tax_credit": loc.trade_tax_credit,
            "doc_fee": loc.doc_fee,
            "registration_fee": loc.registration_fee,
            "other_fees": loc.other_fees,
        }
    return {
        "location_id": None,
        "name": "Custom",
        "rate": req.tax_rate or 0.0,
        "method": req.lease_tax_method or "monthly",
        "tax_rebates": True,
        "trade_tax_credit": False,
        "doc_fee": None,
        "registration_fee": 0.0,
        "other_fees": 0.0,
    }


def _rebate_list(rs: list[Rebate], custom: float) -> tuple[list[dict], float]:
    items = [{"id": r.id, "name": r.name, "amount": r.amount, "requires_proof": r.requires_proof} for r in rs]
    if custom:
        items.append({"id": None, "name": "Custom rebate", "amount": custom, "requires_proof": ""})
    return items, sum(i["amount"] for i in items)


def desk(db: Session, org: Organization, req: DeskRequest, today: date | None = None) -> dict:
    today = today or date.today()
    s = org.settings or {}
    lease_terms = req.lease_terms or s.get("default_terms", [36])
    finance_terms = req.finance_terms or s.get("finance_terms", [60])
    miles = req.annual_miles or s.get("default_mileage", 10000)
    tax = resolve_tax(db, org.id, req)

    doc_fee = req.doc_fee if req.doc_fee is not None else (tax["doc_fee"] if tax["doc_fee"] is not None else s.get("default_doc_fee", 0.0))
    reg_fee = req.registration_fee if req.registration_fee is not None else tax["registration_fee"]
    other = req.other_fees if req.other_fees is not None else tax["other_fees"]
    trade_equity = req.trade_allowance - req.trade_payoff
    front_profit = (req.selling_price - req.invoice) if req.invoice else None
    price_markup = (req.selling_price - req.cost) if req.cost else None

    rebates = candidate_rebates(db, org.id, req, today)
    options: list[dict] = []
    warnings: list[str] = []

    def profit_block(reserve: float = 0.0) -> dict:
        return {
            "front": None if front_profit is None else round(front_profit, 2),
            "markup": None if price_markup is None else round(price_markup, 2),
            "broker_fee": req.broker_fee,
            "reserve_estimate": round(reserve, 2),
        }

    if "lease" in req.deal_types:
        matches = match_lease_programs(db, org.id, req, lease_terms, miles, today)
        if not matches:
            warnings.append(f"No lease programs on the rate sheet for {req.make} {req.model} at {miles} miles")
        for m in matches:
            p: LeaseProgram = m["program"]
            markup = min(max(req.mf_markup, 0.0), p.max_mf_markup)
            mf = req.mf_override if req.mf_override is not None else p.money_factor + markup
            residual = req.residual_override if req.residual_override is not None else m["residual_pct"]
            acq = p.acquisition_fee if p.acquisition_fee is not None else p.lender.acquisition_fee
            applied = pick_rebates(rebates, "lease", p.lender_id, req)
            rebate_items, rebate_total = _rebate_list(applied, req.custom_rebate)
            li = LeaseInput(
                msrp=req.msrp,
                selling_price=req.selling_price,
                term=p.term_months,
                money_factor=mf,
                residual_pct=residual,
                cash_down=req.cash_down,
                trade_equity=trade_equity,
                rebates=rebate_total,
                acquisition_fee=acq,
                capitalize_acq_fee=req.capitalize_acq_fee,
                doc_fee=doc_fee,
                registration_fee=reg_fee,
                other_fees=other,
                capitalize_fees=req.capitalize_fees,
                addons=req.addons,
                tax_rate=tax["rate"],
                tax_method=tax["method"],
                tax_rebates=tax["tax_rebates"],
            )
            if req.target_due_at_signing is not None:
                li = solve_cash_down_for_das(li, req.target_due_at_signing)
            try:
                res = calculate_lease(li)
            except ValueError as e:
                warnings.append(f"{p.lender.name} {p.term_months} mo: {e}")
                continue
            applied_markup = mf - p.money_factor
            reserve = applied_markup * (res.adjusted_cap_cost + res.residual_value) * p.term_months if applied_markup > 0 else 0.0
            options.append(
                {
                    "deal_type": "lease",
                    "lender_id": p.lender_id,
                    "lender_name": p.lender.name,
                    "program_id": p.id,
                    "program_code": p.program_code,
                    "term": p.term_months,
                    "annual_miles": miles,
                    "base_money_factor": p.money_factor,
                    "money_factor": round(mf, 6),
                    "apr": round(mf * 2400, 2),
                    "residual_pct": round(residual, 2),
                    "residual_estimated": m["residual_estimated"],
                    "acquisition_fee": acq,
                    "rebates": rebate_items,
                    "rebate_total": rebate_total,
                    "cash_down": li.cash_down,
                    "monthly_payment": res.monthly_payment,
                    "due_at_signing": res.due_at_signing,
                    "overrides": {
                        "money_factor": req.mf_override is not None,
                        "residual": req.residual_override is not None,
                        "markup_capped": req.mf_markup > p.max_mf_markup,
                    },
                    "profit": profit_block(reserve),
                    "result": res.to_dict(),
                }
            )

    if "finance" in req.deal_types:
        programs = match_finance_programs(db, org.id, req, finance_terms, today)
        if not programs and req.apr_override is None:
            warnings.append(f"No finance programs on the rate sheet for {req.make} {req.model}; set an APR to quote outside financing")
        entries = [(p, p.lender.name, p.term_months) for p in programs]
        if not programs and req.apr_override is not None:
            entries = [(None, "Outside financing", t) for t in finance_terms]
        for p, lender_name, term in entries:
            if p is not None:
                markup = min(max(req.rate_markup, 0.0), p.max_rate_markup)
                apr = req.apr_override if req.apr_override is not None else p.apr + markup
            else:
                markup, apr = 0.0, req.apr_override
            applied = pick_rebates(rebates, "finance", p.lender_id if p else None, req)
            rebate_items, rebate_total = _rebate_list(applied, req.custom_rebate)
            pi = PurchaseInput(
                selling_price=req.selling_price,
                term=term,
                apr=apr,
                cash_down=req.cash_down if req.cash_down > 0 else 0.0,
                trade_allowance=req.trade_allowance,
                trade_payoff=req.trade_payoff,
                rebates=rebate_total,
                doc_fee=doc_fee,
                registration_fee=reg_fee,
                other_fees=other,
                addons=req.addons,
                tax_rate=tax["rate"],
                tax_rebates=tax["tax_rebates"],
                trade_tax_credit=tax["trade_tax_credit"],
            )
            res = calculate_finance(pi)
            options.append(
                {
                    "deal_type": "finance",
                    "lender_id": p.lender_id if p else None,
                    "lender_name": lender_name,
                    "program_id": p.id if p else None,
                    "program_code": p.program_code if p else "",
                    "term": term,
                    "base_apr": p.apr if p else apr,
                    "apr": round(apr, 3),
                    "rebates": rebate_items,
                    "rebate_total": rebate_total,
                    "cash_down": pi.cash_down,
                    "monthly_payment": res.monthly_payment,
                    "due_at_signing": res.due_at_signing,
                    "overrides": {"apr": req.apr_override is not None, "markup_capped": p is not None and req.rate_markup > p.max_rate_markup},
                    "profit": profit_block(),
                    "result": res.to_dict(),
                }
            )

    if "cash" in req.deal_types:
        applied = pick_rebates(rebates, "cash", None, req)
        rebate_items, rebate_total = _rebate_list(applied, req.custom_rebate)
        pi = PurchaseInput(
            selling_price=req.selling_price,
            trade_allowance=req.trade_allowance,
            trade_payoff=req.trade_payoff,
            rebates=rebate_total,
            doc_fee=doc_fee,
            registration_fee=reg_fee,
            other_fees=other,
            addons=req.addons,
            tax_rate=tax["rate"],
            tax_rebates=tax["tax_rebates"],
            trade_tax_credit=tax["trade_tax_credit"],
        )
        res = calculate_cash(pi)
        options.append(
            {
                "deal_type": "cash",
                "lender_id": None,
                "lender_name": "Cash",
                "term": 0,
                "rebates": rebate_items,
                "rebate_total": rebate_total,
                "monthly_payment": 0.0,
                "due_at_signing": res.due_at_signing,
                "profit": profit_block(),
                "result": res.to_dict(),
            }
        )

    order = {"lease": 0, "finance": 1, "cash": 2}
    options.sort(key=lambda o: (order[o["deal_type"]], o["term"], o["monthly_payment"]))
    proof_rebates = [
        {"id": r.id, "name": r.name, "amount": r.amount, "requires_proof": r.requires_proof, "applies_to": r.applies_to}
        for r in rebates
        if not r.auto_apply
    ]
    return {"options": options, "tax": tax, "fees": {"doc_fee": doc_fee, "registration_fee": reg_fee, "other_fees": other}, "optional_rebates": proof_rebates, "warnings": warnings}


def money(x: float | None) -> str:
    return "" if x is None else f"${x:,.2f}"


def quote_text(vehicle: str, option: dict, disclaimer: str = "") -> str:
    """Plain text summary a broker can paste into a text message or email."""
    lines = [vehicle]
    if option["deal_type"] == "lease":
        lines += [
            f"Lease: {money(option['monthly_payment'])}/mo for {option['term']} months, {option['annual_miles']:,} mi/yr",
            f"Due at signing: {money(option['due_at_signing'])}",
            f"Lender: {option['lender_name']}",
        ]
    elif option["deal_type"] == "finance":
        lines += [
            f"Finance: {money(option['monthly_payment'])}/mo for {option['term']} months at {option['apr']}% APR",
            f"Down payment: {money(option['due_at_signing'])}",
            f"Lender: {option['lender_name']}",
        ]
    else:
        lines += [f"Cash: {money(option['result']['out_the_door'])} out the door"]
    if option.get("rebates"):
        lines.append("Includes rebates: " + ", ".join(f"{r['name']} {money(r['amount'])}" for r in option["rebates"]))
    if disclaimer:
        lines.append(disclaimer)
    return "\n".join(lines)
