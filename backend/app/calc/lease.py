"""Lease payment math. Pure functions, no database access, fully unit tested.

Tax methods
  monthly           tax each payment, plus tax on cash cap reduction at signing (CA style)
  upfront_payments  tax the sum of all payments once (paid at signing or capitalized)
  upfront_price     tax the selling price once (paid at signing or capitalized)
"""

from dataclasses import asdict, dataclass, field

TAX_METHODS = ("monthly", "upfront_payments", "upfront_price")


def r2(x: float) -> float:
    return round(x + 0.0, 2)


@dataclass
class LeaseInput:
    msrp: float
    selling_price: float
    term: int
    money_factor: float
    residual_pct: float  # 58 means 58% of MSRP
    cash_down: float = 0.0  # negative means roll that amount into the cap cost
    trade_equity: float = 0.0  # negative equity raises the cap cost
    rebates: float = 0.0  # lease cash applied as cap reduction
    acquisition_fee: float = 0.0
    capitalize_acq_fee: bool = True
    doc_fee: float = 0.0
    registration_fee: float = 0.0
    other_fees: float = 0.0
    capitalize_fees: bool = False  # doc, registration and other fees
    addons: float = 0.0  # products added to the cap cost
    tax_rate: float = 0.0  # percent
    tax_method: str = "monthly"
    tax_rebates: bool = True
    capitalize_taxes: bool = False  # only used by upfront tax methods
    security_deposit: float = 0.0


@dataclass
class LeaseResult:
    monthly_payment: float
    base_payment: float
    monthly_tax: float
    due_at_signing: float
    gross_cap_cost: float
    cap_reduction: float
    adjusted_cap_cost: float
    residual_value: float
    depreciation: float
    rent_charge: float
    apr_equivalent: float
    upfront_tax: float
    total_of_payments: float
    total_lease_cost: float
    breakdown: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return asdict(self)


def calculate_lease(i: LeaseInput) -> LeaseResult:
    if i.term <= 0:
        raise ValueError("term must be positive")
    if i.tax_method not in TAX_METHODS:
        raise ValueError(f"unknown tax method {i.tax_method}")

    rate = i.tax_rate / 100.0
    upfront_fees = i.doc_fee + i.registration_fee + i.other_fees
    acq_upfront = 0.0 if i.capitalize_acq_fee else i.acquisition_fee
    fees_upfront = 0.0 if i.capitalize_fees else upfront_fees

    gross_cap = i.selling_price + i.addons
    if i.capitalize_acq_fee:
        gross_cap += i.acquisition_fee
    if i.capitalize_fees:
        gross_cap += upfront_fees
    if i.trade_equity < 0:
        gross_cap += -i.trade_equity

    cash_reduction = max(i.cash_down, 0.0)
    rolled_in = max(-i.cash_down, 0.0)
    gross_cap += rolled_in
    trade_reduction = max(i.trade_equity, 0.0)
    cap_reduction_pre_tax = cash_reduction + i.rebates + trade_reduction

    residual_value = i.msrp * i.residual_pct / 100.0

    def payment_parts(cap_reduction: float, extra_cap: float = 0.0):
        adj = gross_cap + extra_cap - cap_reduction
        dep = (adj - residual_value) / i.term
        rent = (adj + residual_value) * i.money_factor
        return adj, dep, rent, dep + rent

    upfront_tax = 0.0
    tax_on_reduction = 0.0
    monthly_tax_rate = 0.0

    if i.tax_method == "monthly":
        monthly_tax_rate = rate
        taxable_reduction = cash_reduction + (i.rebates if i.tax_rebates else 0.0)
        tax_on_reduction = taxable_reduction * rate
        adj, dep, rent, base = payment_parts(cap_reduction_pre_tax)
    elif i.tax_method == "upfront_payments":
        adj, dep, rent, base = payment_parts(cap_reduction_pre_tax)
        upfront_tax = base * i.term * rate
        if i.capitalize_taxes:
            # Capitalized tax raises the payment, which raises the tax. Iterate to a fixed point.
            for _ in range(50):
                adj, dep, rent, base = payment_parts(cap_reduction_pre_tax, upfront_tax)
                new_tax = base * i.term * rate
                if abs(new_tax - upfront_tax) < 0.005:
                    upfront_tax = new_tax
                    break
                upfront_tax = new_tax
            adj, dep, rent, base = payment_parts(cap_reduction_pre_tax, upfront_tax)
    else:  # upfront_price
        upfront_tax = i.selling_price * rate
        extra = upfront_tax if i.capitalize_taxes else 0.0
        adj, dep, rent, base = payment_parts(cap_reduction_pre_tax, extra)

    monthly_tax = base * monthly_tax_rate
    monthly_payment = base + monthly_tax

    upfront_tax_due = 0.0 if i.capitalize_taxes else upfront_tax
    # Money rolled into the cap cost pays for drive off items, so it comes off what is due today
    due = (
        monthly_payment + cash_reduction + tax_on_reduction + acq_upfront + fees_upfront + upfront_tax_due + i.security_deposit
    ) - rolled_in
    if due < 0:
        raise ValueError("rolled in amount exceeds the amount due at signing")

    total_payments = monthly_payment * i.term
    total_cost = total_payments + cash_reduction + tax_on_reduction + acq_upfront + fees_upfront + upfront_tax_due - rolled_in

    return LeaseResult(
        monthly_payment=r2(monthly_payment),
        base_payment=r2(base),
        monthly_tax=r2(monthly_tax),
        due_at_signing=r2(due),
        gross_cap_cost=r2(adj + cap_reduction_pre_tax),
        cap_reduction=r2(cap_reduction_pre_tax),
        adjusted_cap_cost=r2(adj),
        residual_value=r2(residual_value),
        depreciation=r2(dep),
        rent_charge=r2(rent),
        apr_equivalent=round(i.money_factor * 2400, 2),
        upfront_tax=r2(upfront_tax),
        total_of_payments=r2(total_payments),
        total_lease_cost=r2(total_cost),
        breakdown={
            "first_payment": r2(monthly_payment),
            "cash_down": r2(cash_reduction),
            "tax_on_cap_reduction": r2(tax_on_reduction),
            "acquisition_fee": r2(acq_upfront),
            "fees": r2(fees_upfront),
            "upfront_tax": r2(upfront_tax_due),
            "security_deposit": r2(i.security_deposit),
            "rolled_into_cap": r2(rolled_in),
        },
    )


def solve_cash_down_for_das(i: LeaseInput, target_das: float, low: float = -25000.0) -> LeaseInput:
    """Find the cash down that makes due at signing equal target_das.

    Negative cash down means fees and the first payment are rolled into the cap cost,
    which is how sign and drive deals are structured. Due at signing rises with cash down,
    so bisection converges.
    """
    from dataclasses import replace

    if target_das < 0:
        raise ValueError("target due at signing cannot be negative")
    high = max(i.selling_price, 1.0)
    mid = 0.0
    for _ in range(100):
        mid = (low + high) / 2
        try:
            das = calculate_lease(replace(i, cash_down=mid)).due_at_signing
        except ValueError:
            low = mid  # rolled in too much, move toward more cash
            continue
        if abs(das - target_das) < 0.005:
            break
        if das > target_das:
            high = mid
        else:
            low = mid
    # Round up to the cent so the result never dips below zero due
    solved = replace(i, cash_down=round(mid, 2))
    try:
        calculate_lease(solved)
    except ValueError:
        solved = replace(i, cash_down=round(mid + 0.01, 2))
    return solved


def mf_to_apr(mf: float) -> float:
    return round(mf * 2400, 3)


def apr_to_mf(apr: float) -> float:
    return round(apr / 2400, 6)


def mileage_adjusted_residual(base_residual_pct: float, base_miles: int, target_miles: int, step_pct: float = 1.0) -> float:
    """Common rule of thumb when a sheet only lists one mileage tier: each 2,500 miles changes residual by step_pct.

    Real sheets usually list each tier explicitly; prefer those when present.
    """
    steps = (base_miles - target_miles) / 2500
    return round(base_residual_pct + steps * step_pct, 2)
