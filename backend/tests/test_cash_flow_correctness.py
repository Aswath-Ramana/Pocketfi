"""Cash-flow correctness: expected values below are hand-computed, not derived from the code.

Fixture ledger for one user (all amounts INR, stored positive):

  2024-01-31  income   50,000.00                      -> January income
  2024-02-01  income   60,000.00                      -> February income (month start boundary)
  2024-02-10  expense     800.00  Food
  2024-02-15  expense   3,000.00  Transport
  2024-02-29  expense   1,200.50  Food                -> leap-day boundary, February
  2024-02-20  income   10,000.00  INTERNAL_TRANSFER   -> in-leg of own-account transfer: EXCLUDED
  2024-02-20  transfer 10,000.00                      -> out-leg: EXCLUDED
  2024-02-22  income      500.00  REFUND              -> refund: not income, reported separately
  2024-02-25  expense   7,000.00  CREDIT_CARD_PAYMENT -> card bill payment: EXCLUDED
  2024-02-26  expense     999.00  status=void         -> reversed: EXCLUDED
  2024-03-01  expense     100.00                      -> March (year/month boundary)

Range 2024-01-01 .. 2024-03-31:
  income   = 50,000 + 60,000                    = 110,000.00
  expenses = 800 + 3,000 + 1,200.50 + 100       =   5,100.50
  refunds  =                                        500.00
  net      = 110,000 - 5,100.50                 = 104,899.50
  savings  = 104,899.50 / 110,000 * 100         = 95.4 %
  Jan: 50,000 / 0 ; Feb: 60,000 / 5,000.50 ; Mar: 0 / 100
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

import pytest

from app.models.finance import Transaction
from app.services import dashboard_service
from app.services.cash_flow_rules import classify_cash_flow
from app.services.dashboard_service import build_dashboard_summary, iter_month_starts
from tests.conftest import create_test_profile

RANGE = (date(2024, 1, 1), date(2024, 3, 31))


def _tx(user_id, d, amount, tx_type, *, category="General", nature=None, status="posted"):
    return Transaction(
        user_id=user_id,
        amount=Decimal(str(amount)),
        type=tx_type,
        category=category,
        transaction_date=d,
        transaction_nature=nature,
        status=status,
        source="manual",
        idempotency_key=f"cf_{uuid.uuid4().hex}",
    )


def _seed(db, user_id):
    rows = [
        _tx(user_id, date(2024, 1, 31), "50000.00", "income", category="Salary", nature="INCOME"),
        _tx(user_id, date(2024, 2, 1), "60000.00", "income", category="Salary", nature="INCOME"),
        _tx(user_id, date(2024, 2, 10), "800.00", "expense", category="Food"),
        _tx(user_id, date(2024, 2, 15), "3000.00", "expense", category="Transport"),
        _tx(user_id, date(2024, 2, 29), "1200.50", "expense", category="Food"),
        _tx(user_id, date(2024, 2, 20), "10000.00", "income", category="Transfer", nature="INTERNAL_TRANSFER"),
        _tx(user_id, date(2024, 2, 20), "10000.00", "transfer", category="Transfer", nature="INTERNAL_TRANSFER"),
        _tx(user_id, date(2024, 2, 22), "500.00", "income", category="Refund", nature="REFUND"),
        _tx(user_id, date(2024, 2, 25), "7000.00", "expense", category="Bills", nature="CREDIT_CARD_PAYMENT"),
        _tx(user_id, date(2024, 2, 26), "999.00", "expense", category="Shopping", status="void"),
        _tx(user_id, date(2024, 3, 1), "100.00", "expense", category="Food"),
    ]
    db.add_all(rows)
    db.commit()


@pytest.fixture
def pinned_range(monkeypatch):
    monkeypatch.setattr(dashboard_service, "resolve_date_range", lambda _key: RANGE)


def test_classifier_rules():
    assert classify_cash_flow(tx_type="income", nature=None) == "income"
    assert classify_cash_flow(tx_type="expense", nature="LOAN_PAYMENT") == "expense"  # EMI is a real expense
    assert classify_cash_flow(tx_type="income", nature="INTERNAL_TRANSFER") == "excluded"
    assert classify_cash_flow(tx_type="transfer") == "excluded"
    assert classify_cash_flow(tx_type="expense", nature="CREDIT_CARD_PAYMENT") == "excluded"
    assert classify_cash_flow(tx_type="expense", nature="INVESTMENT_TRANSFER") == "excluded"
    assert classify_cash_flow(tx_type="income", nature="REFUND") == "refund"
    assert classify_cash_flow(tx_type="expense", status="VOID") == "excluded"


def test_month_iteration_crosses_year_and_leap_boundaries():
    months = [m.isoformat() for m in iter_month_starts(date(2023, 12, 31), date(2024, 3, 1))]
    assert months == ["2023-12-01", "2024-01-01", "2024-02-01", "2024-03-01"]


def test_dashboard_totals_match_hand_computed_ledger(db, pinned_range):
    profile = create_test_profile(db)
    _seed(db, profile.user_id)
    s = build_dashboard_summary(db, profile.user_id, "custom")

    assert s["total_income"] == 110000.00
    assert s["total_expenses"] == 5100.50
    assert s["total_refunds"] == 500.00
    assert s["net_cash_flow"] == 104899.50
    assert s["savings_rate_pct"] == 95.4
    assert s["transaction_count"] == 6  # 2 income + 4 expense cash-flow rows

    months = {m["month"]: m for m in s["monthly_trend"]}
    assert list(months) == ["Jan 24", "Feb 24", "Mar 24"]
    assert (months["Jan 24"]["income"], months["Jan 24"]["expenses"]) == (50000.00, 0.0)
    assert (months["Feb 24"]["income"], months["Feb 24"]["expenses"]) == (60000.00, 5000.50)
    assert (months["Mar 24"]["income"], months["Mar 24"]["expenses"]) == (0.0, 100.00)


def test_chart_series_reconcile_with_headline_totals(db, pinned_range):
    profile = create_test_profile(db)
    _seed(db, profile.user_id)
    s = build_dashboard_summary(db, profile.user_id, "custom")

    assert round(sum(r["income"] for r in s["monthly_trend"]), 2) == s["total_income"]
    assert round(sum(r["expenses"] for r in s["monthly_trend"]), 2) == s["total_expenses"]
    assert round(sum(c["value"] for c in s["expense_by_category"]), 2) == s["total_expenses"]
    assert round(sum(c["value"] for c in s["income_by_category"]), 2) == s["total_income"]
    for row in s["monthly_trend"]:
        assert round(sum(row["categories"].values()), 2) == row["expenses"]


def test_missing_months_are_contiguous_and_flagged(db, pinned_range):
    profile = create_test_profile(db)
    db.add_all(
        [
            _tx(profile.user_id, date(2024, 1, 15), "100.00", "expense"),
            _tx(profile.user_id, date(2024, 3, 15), "300.00", "expense"),
        ]
    )
    db.commit()
    s = build_dashboard_summary(db, profile.user_id, "custom")
    assert [(m["month"], m["has_data"]) for m in s["monthly_trend"]] == [
        ("Jan 24", True),
        ("Feb 24", False),
        ("Mar 24", True),
    ]


def test_empty_ledger_has_undefined_rate_and_no_invented_take_home(db, pinned_range):
    profile = create_test_profile(db)
    s = build_dashboard_summary(db, profile.user_id, "custom")
    assert s["total_income"] == 0 and s["total_expenses"] == 0
    assert s["savings_rate_pct"] is None  # zero denominator is undefined, not 0 %
    assert s["monthly_take_home"] is None  # never a fabricated 350000
    assert s["monthly_trend"] == []


def test_other_users_rows_never_leak_into_totals(db, pinned_range):
    a = create_test_profile(db)
    b = create_test_profile(db)
    _seed(db, a.user_id)
    db.add(_tx(b.user_id, date(2024, 2, 2), "123456.00", "income", nature="INCOME"))
    db.commit()
    assert build_dashboard_summary(db, a.user_id, "custom")["total_income"] == 110000.00
    assert build_dashboard_summary(db, b.user_id, "custom")["total_income"] == 123456.00


def test_monthly_review_uses_the_same_cash_flow_rules(db, monkeypatch):
    monkeypatch.setattr("app.services.monthly_review_service.has_feature", lambda *_a, **_k: True)
    from app.services.monthly_review_service import build_monthly_review

    profile = create_test_profile(db)
    _seed(db, profile.user_id)
    review = build_monthly_review(db, profile.user_id, 2024, 2)
    assert review["income"] == 60000.00
    assert review["expenses"] == 5000.50
    assert review["savings"] == 54999.50
    assert review["savings_rate_pct"] == 91.7


def test_net_worth_does_not_add_foreign_currency_balances():
    from types import SimpleNamespace

    from app.services.portfolio_aggregation_service import compute_portfolio_totals

    inr = SimpleNamespace(id="a", type="bank", name="HDFC", balance=1000, currency="INR")
    usd = SimpleNamespace(id="b", type="bank", name="Chase", balance=5000, currency="USD")
    totals = compute_portfolio_totals([inr, usd], [], [])
    assert totals["total_assets"] == 1000.00
    assert totals["net_worth"] == 1000.00
    assert totals["other_currency_records"] == 1.0
