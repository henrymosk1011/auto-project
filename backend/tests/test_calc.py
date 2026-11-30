import pytest

from app.calc.finance import PurchaseInput, amortized_payment, calculate_cash, calculate_finance
from app.calc.lease import LeaseInput, apr_to_mf, calculate_lease, mf_to_apr, solve_cash_down_for_das


def base_lease(**kw) -> LeaseInput:
    params = dict(msrp=40000, selling_price=38000, term=36, money_factor=0.00125, residual_pct=60)
    params.update(kw)
    return LeaseInput(**params)


def test_textbook_lease_no_tax():
    r = calculate_lease(base_lease())
    assert r.residual_value == 24000
    assert r.depreciation == pytest.approx(388.89, abs=0.01)
    assert r.rent_charge == pytest.approx(77.50, abs=0.01)
    assert r.base_payment == pytest.approx(466.39, abs=0.01)
    assert r.apr_equivalent == 3.0


def test_monthly_tax_and_signing():
    r = calculate_lease(base_lease(tax_rate=10, cash_down=1000, acquisition_fee=650, doc_fee=85))
    # 1000 cash down reduces the cap; acquisition fee capitalized by default; doc fee paid upfront
    assert r.adjusted_cap_cost == pytest.approx(37650, abs=0.01)
    assert r.monthly_tax == pytest.approx(r.base_payment * 0.10, abs=0.01)
    expected_das = r.monthly_payment + 1000 + 100 + 85  # first payment, cash, tax on cash, doc fee
    assert r.due_at_signing == pytest.approx(expected_das, abs=0.02)


def test_rebate_tax_flag():
    taxed = calculate_lease(base_lease(tax_rate=10, rebates=1000, tax_rebates=True))
    untaxed = calculate_lease(base_lease(tax_rate=10, rebates=1000, tax_rebates=False))
    assert taxed.due_at_signing - untaxed.due_at_signing == pytest.approx(100, abs=0.01)
    assert taxed.monthly_payment == untaxed.monthly_payment


def test_upfront_payments_tax_capitalized_converges():
    r = calculate_lease(base_lease(tax_rate=8, tax_method="upfront_payments", capitalize_taxes=True))
    assert r.monthly_tax == 0
    assert r.upfront_tax == pytest.approx(r.base_payment * 36 * 0.08, abs=0.05)
    assert r.breakdown["upfront_tax"] == 0


def test_upfront_price_tax():
    r = calculate_lease(base_lease(tax_rate=6.25, tax_method="upfront_price"))
    assert r.upfront_tax == pytest.approx(38000 * 0.0625, abs=0.01)
    assert r.due_at_signing == pytest.approx(r.monthly_payment + r.upfront_tax, abs=0.01)


def test_negative_equity_raises_cap():
    r = calculate_lease(base_lease(trade_equity=-2000))
    assert r.adjusted_cap_cost == 40000


def test_solve_zero_drive_off():
    solved = solve_cash_down_for_das(base_lease(tax_rate=9.5, acquisition_fee=695, doc_fee=85), 0.0)
    r = calculate_lease(solved)
    assert solved.cash_down < 0
    assert r.due_at_signing == pytest.approx(0.0, abs=0.02)


def test_solve_target_das():
    solved = solve_cash_down_for_das(base_lease(tax_rate=9.5), 3000.0)
    assert calculate_lease(solved).due_at_signing == pytest.approx(3000.0, abs=0.02)


def test_mf_apr_conversion():
    assert mf_to_apr(0.00125) == 3.0
    assert apr_to_mf(3.0) == 0.00125


def test_invalid_inputs():
    with pytest.raises(ValueError):
        calculate_lease(base_lease(term=0))
    with pytest.raises(ValueError):
        calculate_lease(base_lease(tax_method="bogus"))


def test_amortization():
    assert amortized_payment(30000, 0, 60) == 500
    assert amortized_payment(30000, 6, 60) == pytest.approx(579.98, abs=0.01)


def test_finance_quote():
    r = calculate_finance(PurchaseInput(selling_price=30000, term=60, apr=6, cash_down=3000, tax_rate=10, doc_fee=85))
    assert r.sales_tax == 3000
    assert r.out_the_door == 33085
    assert r.amount_financed == 30085
    assert r.monthly_payment == pytest.approx(amortized_payment(30085, 6, 60), abs=0.01)


def test_trade_tax_credit_and_cash():
    r = calculate_cash(PurchaseInput(selling_price=30000, tax_rate=10, trade_allowance=10000, trade_payoff=4000, trade_tax_credit=True))
    assert r.sales_tax == 2000
    assert r.due_at_signing == 32000 - 6000
