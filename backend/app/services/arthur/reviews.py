"""Deterministic periodic financial reviews (daily | weekly | monthly) with Decimal math."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from sqlalchemy.orm import Session

from app.models.finance import Transaction
from app.services.cash_flow_rules import cash_flow_criteria
from app.services.financial_health_service import calculate_financial_health_score
from app.services.user_financial_metrics import load_user_financial_inputs

TWO_DP = Decimal("0.01")
ZERO = Decimal("0.00")

VALID_PERIODS = ("daily", "weekly", "monthly")


def _d(val: Any) -> Decimal:
    if val is None:
        return ZERO
    if isinstance(val, Decimal):
        return val
    return Decimal(str(val))


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _pct_change(current: Decimal, previous: Decimal) -> float | None:
    if previous == 0:
        return None
    return float(_q2(((current - previous) / abs(previous)) * Decimal("100")))


def _period_windows(period: str, as_of: date) -> tuple[date, date, date, date, str]:
    p = (period or "").strip().lower()
    if p == "daily":
        cur_start = as_of
        cur_end = as_of
        prev_start = as_of - timedelta(days=1)
        prev_end = prev_start
        label = as_of.strftime("%d %b %Y")
    elif p == "weekly":
        cur_end = as_of
        cur_start = as_of - timedelta(days=6)
        prev_end = cur_start - timedelta(days=1)
        prev_start = prev_end - timedelta(days=6)
        label = f"{cur_start.strftime('%d %b')} – {cur_end.strftime('%d %b %Y')}"
    elif p == "monthly":
        cur_start = as_of.replace(day=1)
        if as_of.month == 12:
            cur_end = date(as_of.year + 1, 1, 1) - timedelta(days=1)
        else:
            cur_end = date(as_of.year, as_of.month + 1, 1) - timedelta(days=1)
        prev_end = cur_start - timedelta(days=1)
        prev_start = prev_end.replace(day=1)
        label = cur_start.strftime("%B %Y")
    else:
        raise ValueError(f"Unsupported review period: {period!r}. Use one of {VALID_PERIODS}.")
    return cur_start, cur_end, prev_start, prev_end, label


def _sum_window(db: Session, user_id: str, start: date, end: date) -> tuple[Decimal, Decimal, int, dict[str, Decimal]]:
    """Aggregate cash flow using the exact same classify_cash_flow + abs() rules as Overview."""
    from app.services.cash_flow_rules import any_cash_flow_criteria, classify_cash_flow

    rows = (
        db.query(Transaction)
        .filter(
            Transaction.user_id == user_id,
            Transaction.transaction_date >= start,
            Transaction.transaction_date <= end,
            any_cash_flow_criteria(),
        )
        .all()
    )

    income = ZERO
    expenses = ZERO
    tx_count = 0
    by_cat: dict[str, Decimal] = {}
    for tx in rows:
        flow = classify_cash_flow(tx_type=tx.type, nature=tx.transaction_nature, status=tx.status)
        if flow not in {"income", "expense"}:
            continue
        amt = abs(_d(tx.amount))
        tx_count += 1
        if flow == "income":
            income += amt
        else:
            expenses += amt
            key = (tx.category or "Uncategorized").strip() or "Uncategorized"
            by_cat[key] = by_cat.get(key, ZERO) + amt

    return _q2(income), _q2(expenses), tx_count, by_cat


def build_periodic_review(
    db: Session,
    user_id: str,
    period: str = "monthly",
    *,
    as_of: date | None = None,
) -> dict[str, Any]:
    """Build a deterministic, zero-LLM periodic review for daily, weekly, or monthly windows."""
    normalized = (period or "monthly").strip().lower()
    today = as_of or date.today()
    cur_start, cur_end, prev_start, prev_end, label = _period_windows(normalized, today)

    cur_income, cur_expenses, cur_tx_count, by_cat = _sum_window(db, user_id, cur_start, cur_end)
    prev_income, prev_expenses, prev_tx_count, _ = _sum_window(db, user_id, prev_start, prev_end)

    cur_net = _q2(cur_income - cur_expenses)
    prev_net = _q2(prev_income - prev_expenses)
    savings_rate_pct = (
        float(_q2((cur_net / cur_income) * Decimal("100")))
        if cur_income > 0
        else None
    )

    inputs = load_user_financial_inputs(db, user_id)
    health = calculate_financial_health_score(db, user_id)
    net_worth = _q2(_d(inputs.get("net_worth")))
    health_score = int(health.get("score") or 0)

    top_categories = [
        {
            "category": cat,
            "amount": float(_q2(amt)),
            "share_pct": float(_q2((amt / cur_expenses) * Decimal("100"))) if cur_expenses > 0 else 0.0,
        }
        for cat, amt in sorted(by_cat.items(), key=lambda kv: kv[1], reverse=True)[:5]
    ]

    income_delta = _q2(cur_income - prev_income)
    expenses_delta = _q2(cur_expenses - prev_expenses)
    net_delta = _q2(cur_net - prev_net)

    highlights: list[str] = []
    if cur_tx_count == 0:
        highlights.append(f"No income or expense transactions recorded for {label}.")
    else:
        highlights.append(
            f"Net cash flow for {label}: ₹{float(cur_net):,.2f} "
            f"(income ₹{float(cur_income):,.2f}, expenses ₹{float(cur_expenses):,.2f})."
        )
    if prev_expenses > 0:
        exp_pct = _pct_change(cur_expenses, prev_expenses)
        if exp_pct is not None:
            direction = "up" if exp_pct > 0 else "down"
            highlights.append(f"Spending is {direction} {abs(exp_pct):.1f}% vs the prior {normalized} window.")
    if top_categories:
        top = top_categories[0]
        highlights.append(
            f"Top spend category: {top['category']} (₹{top['amount']:,.2f}, {top['share_pct']:.1f}% of expenses)."
        )
    highlights.append(f"Current PocketFi health score: {health_score}/100.")

    validated_facts = [
        {"label": "Income", "value": f"₹{float(cur_income):,.2f}", "raw": float(cur_income)},
        {"label": "Expenses", "value": f"₹{float(cur_expenses):,.2f}", "raw": float(cur_expenses)},
        {"label": "Net Cash Flow", "value": f"₹{float(cur_net):,.2f}", "raw": float(cur_net)},
        {"label": "Net Worth", "value": f"₹{float(net_worth):,.2f}", "raw": float(net_worth)},
        {"label": "Health Score", "value": f"{health_score}/100", "raw": health_score},
        {
            "label": "Savings Rate",
            "value": f"{savings_rate_pct:.1f}%" if savings_rate_pct is not None else "—",
            "raw": savings_rate_pct,
        },
    ]

    return {
        "period": normalized,
        "label": label,
        "window_start": cur_start.isoformat(),
        "window_end": cur_end.isoformat(),
        "previous_start": prev_start.isoformat(),
        "previous_end": prev_end.isoformat(),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "deterministic": True,
        "metrics": {
            "income": float(cur_income),
            "expenses": float(cur_expenses),
            "net_cash_flow": float(cur_net),
            "savings_rate_pct": savings_rate_pct,
            "transaction_count": cur_tx_count,
            "previous_transaction_count": prev_tx_count,
            "net_worth": float(net_worth),
            "health_score": health_score,
        },
        "deltas": {
            "income_delta": float(income_delta),
            "income_delta_pct": _pct_change(cur_income, prev_income),
            "expenses_delta": float(expenses_delta),
            "expenses_delta_pct": _pct_change(cur_expenses, prev_expenses),
            "net_cash_flow_delta": float(net_delta),
        },
        "top_categories": top_categories,
        "highlights": highlights,
        "validated_facts": validated_facts,
        "summary": highlights[0],
    }
