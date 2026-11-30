"""Retail finance and cash purchase math. Pure functions."""

from dataclasses import asdict, dataclass, field

from .lease import r2


@dataclass
class PurchaseInput:
    selling_price: float
    term: int = 60
    apr: float = 0.0
    cash_down: float = 0.0
    trade_allowance: float = 0.0  # what the trade is worth
    trade_payoff: float = 0.0  # what is owed on the trade
    rebates: float = 0.0
    doc_fee: float = 0.0
    registration_fee: float = 0.0
    other_fees: float = 0.0
    addons: float = 0.0
    tax_rate: float = 0.0  # percent
    tax_rebates: bool = True  # tax the price before rebates
    trade_tax_credit: bool = False  # state taxes price minus trade allowance
    finance_fees_and_tax: bool = True


@dataclass
class PurchaseResult:
    monthly_payment: float
    amount_financed: float
    sales_tax: float
    total_interest: float
    total_of_payments: float
    due_at_signing: float
    out_the_door: float
    breakdown: dict = field(default_factory=dict)

    def to_dict(self) -> dict:
        return asdict(self)


def amortized_payment(principal: float, apr: float, term: int) -> float:
    if term <= 0:
        raise ValueError("term must be positive")
    if principal <= 0:
        return 0.0
    r = apr / 1200.0
    if r == 0:
        return principal / term
    return r * principal / (1 - (1 + r) ** -term)


def _taxes_and_fees(i: PurchaseInput) -> tuple[float, float, float]:
    taxable = i.selling_price + i.addons
    if not i.tax_rebates:
        taxable -= i.rebates
    if i.trade_tax_credit:
        taxable -= i.trade_allowance
    tax = max(taxable, 0.0) * i.tax_rate / 100.0
    fees = i.doc_fee + i.registration_fee + i.other_fees
    trade_equity = i.trade_allowance - i.trade_payoff
    return tax, fees, trade_equity


def calculate_finance(i: PurchaseInput) -> PurchaseResult:
    tax, fees, trade_equity = _taxes_and_fees(i)
    otd = i.selling_price + i.addons + tax + fees - i.rebates
    upfront = 0.0 if i.finance_fees_and_tax else tax + fees
    financed = otd - i.cash_down - trade_equity - upfront
    financed = max(financed, 0.0)
    pay = amortized_payment(financed, i.apr, i.term)
    total = pay * i.term
    return PurchaseResult(
        monthly_payment=r2(pay),
        amount_financed=r2(financed),
        sales_tax=r2(tax),
        total_interest=r2(total - financed),
        total_of_payments=r2(total),
        due_at_signing=r2(i.cash_down + upfront),
        out_the_door=r2(otd),
        breakdown={"fees": r2(fees), "trade_equity": r2(trade_equity), "rebates": r2(i.rebates)},
    )


def calculate_cash(i: PurchaseInput) -> PurchaseResult:
    tax, fees, trade_equity = _taxes_and_fees(i)
    otd = i.selling_price + i.addons + tax + fees - i.rebates
    due = otd - trade_equity
    return PurchaseResult(
        monthly_payment=0.0,
        amount_financed=0.0,
        sales_tax=r2(tax),
        total_interest=0.0,
        total_of_payments=0.0,
        due_at_signing=r2(due),
        out_the_door=r2(otd),
        breakdown={"fees": r2(fees), "trade_equity": r2(trade_equity), "rebates": r2(i.rebates)},
    )
