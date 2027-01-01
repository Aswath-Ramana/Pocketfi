"""Read-only deterministic intelligence tools for Arthur AI (Decimal arithmetic)."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Callable

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.finance import (
    Account,
    Asset,
    Budget,
    Goal,
    Liability,
    Notification,
    Transaction,
)
from app.models.user import Profile
from app.schemas.finance import FIRESimulationRequest
from app.services.cash_flow_rules import cash_flow_criteria
from app.services.financial_health_service import calculate_financial_health_score
from app.services.fire_service import calculate_fire_metrics
from app.services.user_financial_metrics import load_user_financial_inputs

TWO_DP = Decimal("0.01")
ZERO = Decimal("0.00")


def _d(value: Any) -> Decimal:
    """Safely convert numeric values to Decimal."""
    if value is None:
        return ZERO
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return ZERO


def _q2(value: Decimal | Any) -> Decimal:
    return _d(value).quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _f2(value: Decimal | Any) -> float:
    return float(_q2(value))


def _pct(numerator: Decimal, denominator: Decimal) -> Decimal:
    if denominator <= 0:
        return ZERO
    return _q2((numerator / denominator) * Decimal("100"))


def overview_summary(db: Session, user_id: str) -> dict[str, Any]:
    """High-level financial snapshot backed by deterministic user metrics."""
    prof = db.query(Profile).filter(Profile.user_id == user_id).first()
    inputs = load_user_financial_inputs(db, user_id)
    health = calculate_financial_health_score(db, user_id)

    total_assets = _q2(inputs.get("total_assets"))
    total_liabilities = _q2(inputs.get("total_liabilities"))
    net_worth = _q2(total_assets - total_liabilities)
    liquid_assets = _q2(inputs.get("liquid_assets"))
    monthly_inflows = _q2(inputs.get("monthly_inflows"))
    monthly_outflows = _q2(inputs.get("monthly_outflows"))
    monthly_surplus = _q2(max(ZERO, monthly_inflows - monthly_outflows))
    savings_rate_pct = _pct(monthly_surplus, monthly_inflows) if monthly_inflows > 0 else ZERO

    return {
        "tool": "overview_summary",
        "currency": getattr(prof, "currency", None) or "INR",
        "net_worth": _f2(net_worth),
        "total_assets": _f2(total_assets),
        "total_liabilities": _f2(total_liabilities),
        "liquid_assets": _f2(liquid_assets),
        "monthly_inflows": _f2(monthly_inflows),
        "monthly_outflows": _f2(monthly_outflows),
        "monthly_surplus": _f2(monthly_surplus),
        "savings_rate_pct": _f2(savings_rate_pct),
        "health_score": int(health.get("score") or 0),
        "emergency_fund_months": _f2((health.get("inputs") or {}).get("emergency_fund_months")),
    }


def spending_analysis(db: Session, user_id: str, *, days: int = 30) -> dict[str, Any]:
    """Analyze expense transactions and budget utilization over the last N days."""
    window_days = max(1, min(int(days), 365))
    today = date.today()
    start_date = today - timedelta(days=window_days - 1)

    rows = (
        db.query(Transaction.category, Transaction.amount)
        .filter(
            Transaction.user_id == user_id,
            cash_flow_criteria("expense"),
            Transaction.transaction_date >= start_date,
            Transaction.transaction_date <= today,
        )
        .all()
    )

    by_category: dict[str, Decimal] = {}
    total_spent = ZERO
    for cat, amt in rows:
        amount = _d(amt)
        key = (cat or "Uncategorized").strip() or "Uncategorized"
        by_category[key] = by_category.get(key, ZERO) + amount
        total_spent += amount

    budgets = db.query(Budget).filter(Budget.user_id == user_id).all()
    budget_map: dict[str, Decimal] = {}
    total_budgeted = ZERO
    for b in budgets:
        alloc = _d(b.allocated_amount)
        key = (b.category or "General").strip()
        budget_map[key] = budget_map.get(key, ZERO) + alloc
        total_budgeted += alloc

    top_categories = []
    for cat, spent in sorted(by_category.items(), key=lambda kv: kv[1], reverse=True)[:8]:
        allocated = budget_map.get(cat, ZERO)
        top_categories.append(
            {
                "category": cat,
                "spent": _f2(spent),
                "share_pct": _f2(_pct(spent, total_spent)) if total_spent > 0 else 0.0,
                "budget_allocated": _f2(allocated),
                "budget_utilization_pct": _f2(_pct(spent, allocated)) if allocated > 0 else None,
            }
        )

    daily_avg = _q2(total_spent / Decimal(window_days))

    return {
        "tool": "spending_analysis",
        "window_days": window_days,
        "window_start": start_date.isoformat(),
        "window_end": today.isoformat(),
        "transaction_count": len(rows),
        "total_expenses": _f2(total_spent),
        "daily_average_spend": _f2(daily_avg),
        "total_budgeted": _f2(total_budgeted),
        "budget_utilization_pct": _f2(_pct(total_spent, total_budgeted)) if total_budgeted > 0 else None,
        "top_categories": top_categories,
    }


def portfolio_summary(db: Session, user_id: str) -> dict[str, Any]:
    """Deterministic holdings, allocation weights, and unrealized P&L."""
    assets = db.query(Asset).filter(Asset.user_id == user_id).all()
    accounts = (
        db.query(Account)
        .filter(Account.user_id == user_id, Account.is_active.is_(True))
        .all()
    )

    total_invested = ZERO
    total_current = ZERO
    stale_count = 0
    manual_count = 0
    by_class: dict[str, Decimal] = {}

    for a in assets:
        cur = _d(a.current_value)
        inv = _d(a.invested_value)
        total_current += cur
        total_invested += inv
        cls_key = (a.asset_class or "other").strip().lower()
        by_class[cls_key] = by_class.get(cls_key, ZERO) + cur
        status = (getattr(a, "price_status", None) or "manual").lower()
        if status == "stale":
            stale_count += 1
        elif status == "manual":
            manual_count += 1

    cash_balance = sum((_d(acc.balance) for acc in accounts if acc.type in {"bank", "cash", "wallet"}), ZERO)
    if cash_balance > 0:
        by_class["cash_bank"] = by_class.get("cash_bank", ZERO) + cash_balance

    total_portfolio_with_cash = total_current + max(ZERO, cash_balance)
    unrealized_gain = total_current - total_invested
    return_pct = _pct(unrealized_gain, total_invested) if total_invested > 0 else ZERO

    allocation = [
        {
            "asset_class": cls_name,
            "value": _f2(val),
            "weight_pct": _f2(_pct(val, total_portfolio_with_cash)) if total_portfolio_with_cash > 0 else 0.0,
        }
        for cls_name, val in sorted(by_class.items(), key=lambda kv: kv[1], reverse=True)
    ]

    return {
        "tool": "portfolio_summary",
        "holdings_count": len(assets),
        "total_invested": _f2(total_invested),
        "total_current_value": _f2(total_current),
        "cash_bank_balance": _f2(cash_balance),
        "total_portfolio_with_cash": _f2(total_portfolio_with_cash),
        "unrealized_gain_loss": _f2(unrealized_gain),
        "return_pct": _f2(return_pct),
        "stale_price_count": stale_count,
        "manual_price_count": manual_count,
        "allocation": allocation,
    }


def debt_summary(db: Session, user_id: str) -> dict[str, Any]:
    """Deterministic debt, EMI, weighted interest rate, and debt-to-asset summary."""
    liabilities = db.query(Liability).filter(Liability.user_id == user_id).all()
    inputs = load_user_financial_inputs(db, user_id)
    total_assets = _d(inputs.get("total_assets"))

    total_outstanding = ZERO
    total_original = ZERO
    total_emi = ZERO
    weighted_rate_num = ZERO
    items = []

    for l in liabilities:
        outstanding = _d(l.outstanding_amount)
        original = _d(l.original_amount)
        rate = _d(l.interest_rate)
        emi = _d(l.emi_amount)
        total_outstanding += outstanding
        total_original += original
        total_emi += emi
        weighted_rate_num += outstanding * rate
        items.append(
            {
                "name": l.name,
                "liability_type": l.liability_type,
                "outstanding_amount": _f2(outstanding),
                "interest_rate_pct": _f2(rate),
                "emi_amount": _f2(emi),
            }
        )

    weighted_avg_rate = _q2(weighted_rate_num / total_outstanding) if total_outstanding > 0 else ZERO
    debt_to_asset_pct = _pct(total_outstanding, total_assets) if total_assets > 0 else ZERO
    paid_off = max(ZERO, total_original - total_outstanding)
    repayment_progress_pct = _pct(paid_off, total_original) if total_original > 0 else ZERO

    return {
        "tool": "debt_summary",
        "liability_count": len(liabilities),
        "total_outstanding": _f2(total_outstanding),
        "total_original": _f2(total_original),
        "total_monthly_emi": _f2(total_emi),
        "weighted_avg_interest_rate_pct": _f2(weighted_avg_rate),
        "debt_to_asset_pct": _f2(debt_to_asset_pct),
        "repayment_progress_pct": _f2(repayment_progress_pct),
        "liabilities": items,
    }


def fire_summary(db: Session, user_id: str) -> dict[str, Any]:
    """Deterministic FIRE projection backed by fire_service.calculate_fire_metrics."""
    inputs = load_user_financial_inputs(db, user_id)
    current_age = int(inputs.get("current_age") or 30)
    target_age = max(current_age + 1, int(inputs.get("retire_age") or 60))
    annual_expense = max(0.0, float(_d(inputs.get("monthly_outflows")) * Decimal("12")))
    portfolio_value = max(0.0, float(_d(inputs.get("net_worth"))))
    monthly_investment = max(0.0, float(_d(inputs.get("monthly_surplus"))))

    req = FIRESimulationRequest(
        current_age=current_age,
        target_retirement_age=target_age,
        current_annual_expense=annual_expense,
        current_portfolio_value=portfolio_value,
        monthly_investment=monthly_investment,
        expected_return_rate=10.0,
        inflation_rate=6.0,
        swr_rate=4.0,
    )
    res = calculate_fire_metrics(req)

    return {
        "tool": "fire_summary",
        "current_age": current_age,
        "target_retirement_age": target_age,
        "annual_expense": _f2(annual_expense),
        "current_portfolio_value": _f2(portfolio_value),
        "monthly_investment": _f2(monthly_investment),
        "fire_number": _f2(res.fire_number),
        "lean_fire_number": _f2(res.lean_fire_number),
        "fat_fire_number": _f2(res.fat_fire_number),
        "coast_fire_number": _f2(res.coast_fire_number),
        "projected_corpus_at_retirement": _f2(res.projected_corpus_at_retirement),
        "years_to_fire": _f2(res.years_to_fire),
        "monthly_investment_needed": _f2(res.monthly_investment_needed),
        "is_fire_achievable": bool(res.is_fire_achievable),
    }


def goal_summary(db: Session, user_id: str) -> dict[str, Any]:
    """Deterministic progress summary across all user goals."""
    goals = (
        db.query(Goal)
        .filter(Goal.user_id == user_id)
        .order_by(Goal.target_year.asc())
        .all()
    )

    total_target = ZERO
    total_saved = ZERO
    total_sip = ZERO
    items = []

    for g in goals:
        target = _d(g.target_amount)
        saved = _d(g.current_amount)
        sip = _d(g.monthly_sip)
        remaining = max(ZERO, target - saved)
        progress = _pct(saved, target) if target > 0 else ZERO
        total_target += target
        total_saved += saved
        total_sip += sip
        items.append(
            {
                "title": g.title,
                "target_amount": _f2(target),
                "current_amount": _f2(saved),
                "remaining_amount": _f2(remaining),
                "progress_pct": _f2(progress),
                "target_year": int(g.target_year or 0),
                "monthly_sip": _f2(sip),
            }
        )

    return {
        "tool": "goal_summary",
        "goal_count": len(goals),
        "total_target_amount": _f2(total_target),
        "total_saved_amount": _f2(total_saved),
        "total_remaining_amount": _f2(max(ZERO, total_target - total_saved)),
        "total_monthly_sip": _f2(total_sip),
        "overall_progress_pct": _f2(_pct(total_saved, total_target)) if total_target > 0 else 0.0,
        "goals": items,
    }


def cashflow_summary(db: Session, user_id: str, *, days: int = 30) -> dict[str, Any]:
    """Deterministic income, expense, net cash flow, and savings rate summary."""
    window_days = max(1, min(int(days), 365))
    today = date.today()
    start_date = today - timedelta(days=window_days - 1)

    income_rows = (
        db.query(Transaction.amount)
        .filter(
            Transaction.user_id == user_id,
            cash_flow_criteria("income"),
            Transaction.transaction_date >= start_date,
            Transaction.transaction_date <= today,
        )
        .all()
    )
    expense_rows = (
        db.query(Transaction.amount)
        .filter(
            Transaction.user_id == user_id,
            cash_flow_criteria("expense"),
            Transaction.transaction_date >= start_date,
            Transaction.transaction_date <= today,
        )
        .all()
    )

    total_income = sum((_d(r[0]) for r in income_rows), ZERO)
    total_expenses = sum((_d(r[0]) for r in expense_rows), ZERO)
    net_cash_flow = total_income - total_expenses
    savings_rate_pct = _pct(net_cash_flow, total_income) if total_income > 0 else ZERO

    return {
        "tool": "cashflow_summary",
        "window_days": window_days,
        "window_start": start_date.isoformat(),
        "window_end": today.isoformat(),
        "total_income": _f2(total_income),
        "total_expenses": _f2(total_expenses),
        "net_cash_flow": _f2(net_cash_flow),
        "savings_rate_pct": _f2(savings_rate_pct),
        "income_transaction_count": len(income_rows),
        "expense_transaction_count": len(expense_rows),
    }


def alerts_summary(db: Session, user_id: str) -> dict[str, Any]:
    """Deterministic actionable data-quality & financial risk alerts."""
    alerts: list[dict[str, Any]] = []

    uncategorized_count = int(
        db.query(func.count(Transaction.id))
        .filter(
            Transaction.user_id == user_id,
            func.lower(func.coalesce(Transaction.category, "")).in_(["", "uncategorized", "general"]),
        )
        .scalar()
        or 0
    )
    if uncategorized_count > 0:
        alerts.append(
            {
                "kind": "uncategorized_transactions",
                "severity": "medium",
                "count": uncategorized_count,
                "message": f"{uncategorized_count} transactions need category review.",
            }
        )

    pending_notifications = int(
        db.query(func.count(Notification.id))
        .filter(Notification.user_id == user_id, Notification.status == "pending")
        .scalar()
        or 0
    )
    if pending_notifications > 0:
        alerts.append(
            {
                "kind": "pending_notifications",
                "severity": "low",
                "count": pending_notifications,
                "message": f"{pending_notifications} pending review notifications.",
            }
        )

    stale_assets = int(
        db.query(func.count(Asset.id))
        .filter(Asset.user_id == user_id, Asset.price_status == "stale")
        .scalar()
        or 0
    )
    if stale_assets > 0:
        alerts.append(
            {
                "kind": "stale_asset_prices",
                "severity": "medium",
                "count": stale_assets,
                "message": f"{stale_assets} holdings have stale valuations.",
            }
        )

    inputs = load_user_financial_inputs(db, user_id)
    monthly_inflows = _d(inputs.get("monthly_inflows"))
    monthly_outflows = _d(inputs.get("monthly_outflows"))
    liquid_assets = _d(inputs.get("liquid_assets"))

    if monthly_inflows > 0 and monthly_outflows > monthly_inflows:
        alerts.append(
            {
                "kind": "negative_cash_flow",
                "severity": "high",
                "count": 1,
                "message": "Monthly outflows exceed monthly inflows.",
            }
        )

    emergency_months = _q2(liquid_assets / monthly_outflows) if monthly_outflows > 0 else ZERO
    if monthly_outflows > 0 and emergency_months < Decimal("3.00"):
        alerts.append(
            {
                "kind": "low_emergency_fund",
                "severity": "high",
                "count": 1,
                "message": f"Liquid reserves cover {_f2(emergency_months)} months of expenses (target 6 months).",
            }
        )

    return {
        "tool": "alerts_summary",
        "total_alerts": len(alerts),
        "uncategorized_count": uncategorized_count,
        "pending_notifications": pending_notifications,
        "stale_asset_count": stale_assets,
        "emergency_fund_months": _f2(emergency_months),
        "alerts": alerts,
    }


ToolFunc = Callable[[Session, str], dict[str, Any]]

TOOL_REGISTRY: dict[str, ToolFunc] = {
    "overview_summary": overview_summary,
    "spending_analysis": spending_analysis,
    "portfolio_summary": portfolio_summary,
    "debt_summary": debt_summary,
    "fire_summary": fire_summary,
    "goal_summary": goal_summary,
    "cashflow_summary": cashflow_summary,
    "alerts_summary": alerts_summary,
}


def execute_tools(
    db: Session,
    user_id: str,
    tool_names: list[str] | None = None,
) -> dict[str, dict[str, Any]]:
    """Run requested read-only deterministic tools and return keyed fact outputs."""
    selected = tool_names if tool_names else ["overview_summary", "cashflow_summary"]
    results: dict[str, dict[str, Any]] = {}
    for name in selected:
        fn = TOOL_REGISTRY.get(name)
        if fn is None:
            continue
        results[name] = fn(db, user_id)
    return results
