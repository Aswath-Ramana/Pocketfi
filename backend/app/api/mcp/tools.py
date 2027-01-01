"""Read-only v1 MCP tools for PocketFi.

STRICT POLICY: Only the 6 explicitly registered read-only tools are exposed.
No write, mutation, delete, transfer, or arbitrary query tools are permitted.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from typing import Any, Callable

from sqlalchemy.orm import Session

from app.models.finance import Account, Asset, Goal, Liability, Transaction
from app.models.user import Profile
from app.schemas.finance import FIRESimulationRequest
from app.services.fire_service import calculate_fire_metrics
from app.services.portfolio_aggregation_service import (
    category_for_asset_class,
    compute_portfolio_totals,
    in_reporting_currency,
    owed_balance,
)


class ToolNotAllowedError(Exception):
    """Raised when a caller requests an unknown or disallowed (e.g. write) tool."""


def _user_currency(db: Session, user_id: str) -> str:
    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    return (profile.currency if profile and profile.currency else "INR").upper()


def _safe_float(value: Any, default: float = 0.0) -> float:
    try:
        return round(float(value if value is not None else default), 2)
    except (TypeError, ValueError):
        return default


def tool_get_net_worth(db: Session, user_id: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """Return a deterministic net worth snapshot across assets, bank/cash accounts, and liabilities."""
    del arguments
    assets = db.query(Asset).filter(Asset.user_id == user_id).all()
    liabilities = db.query(Liability).filter(Liability.user_id == user_id).all()
    accounts = db.query(Account).filter(Account.user_id == user_id).all()

    totals = compute_portfolio_totals(assets=assets, liabilities=liabilities, accounts=accounts)
    total_assets = round(float(totals.get("total_assets", 0.0)), 2)
    total_liabilities = round(float(totals.get("total_liabilities", 0.0)), 2)
    net_worth = round(float(totals.get("net_worth", total_assets - total_liabilities)), 2)

    return {
        "net_worth": net_worth,
        "total_assets": total_assets,
        "total_liabilities": total_liabilities,
        "cash_and_bank": round(float(totals.get("bank_and_cash", totals.get("cash_bank", 0.0))), 2),
        "investments": round(float(totals.get("investments", totals.get("asset_value", 0.0))), 2),
        "currency": _user_currency(db, user_id),
        "as_of": date.today().isoformat(),
    }


def tool_get_portfolio_summary(db: Session, user_id: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """Return portfolio allocation, unrealized gain/loss, and holding summaries."""
    del arguments
    assets = db.query(Asset).filter(Asset.user_id == user_id).all()

    total_value = 0.0
    total_invested = 0.0
    allocation_map: dict[str, float] = defaultdict(float)
    holdings: list[dict[str, Any]] = []

    for asset in assets:
        if not in_reporting_currency(asset):
            continue
        cur = _safe_float(asset.current_value)
        inv = _safe_float(asset.invested_value)
        total_value += cur
        total_invested += inv
        bucket = category_for_asset_class(asset.asset_class)
        allocation_map[bucket] += cur
        holdings.append(
            {
                "id": str(asset.id),
                "name": asset.name,
                "asset_class": asset.asset_class,
                "category": bucket,
                "current_value": cur,
                "invested_value": inv,
                "gain": round(cur - inv, 2),
                "units": _safe_float(asset.units) if asset.units is not None else None,
            }
        )

    holdings.sort(key=lambda item: (-item["current_value"], item["name"].lower()))
    allocation = [
        {
            "category": cat,
            "value": round(val, 2),
            "share_pct": round((val / total_value) * 100.0, 2) if total_value > 0 else 0.0,
        }
        for cat, val in sorted(allocation_map.items(), key=lambda kv: (-kv[1], kv[0]))
    ]

    unrealized_gain = round(total_value - total_invested, 2)
    return {
        "total_value": round(total_value, 2),
        "total_invested": round(total_invested, 2),
        "unrealized_gain": unrealized_gain,
        "unrealized_gain_pct": round((unrealized_gain / total_invested) * 100.0, 2) if total_invested > 0 else 0.0,
        "holdings_count": len(holdings),
        "allocation": allocation,
        "holdings": holdings[:100],
        "currency": _user_currency(db, user_id),
    }


def tool_get_liabilities(db: Session, user_id: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """Return active liabilities and credit card balances owed."""
    del arguments
    liabilities = db.query(Liability).filter(Liability.user_id == user_id).all()
    accounts = db.query(Account).filter(Account.user_id == user_id, Account.type == "credit_card").all()

    items: list[dict[str, Any]] = []
    seen_names: set[str] = set()
    total_outstanding = 0.0
    total_monthly_emi = 0.0

    for liab in liabilities:
        outstanding = _safe_float(liab.outstanding_amount)
        emi = _safe_float(liab.emi_amount)
        total_outstanding += outstanding
        total_monthly_emi += emi
        seen_names.add(liab.name.strip().lower())
        items.append(
            {
                "id": str(liab.id),
                "name": liab.name,
                "liability_type": liab.liability_type,
                "outstanding_amount": outstanding,
                "original_amount": _safe_float(liab.original_amount),
                "interest_rate": _safe_float(liab.interest_rate),
                "emi_amount": emi,
                "lender_bank": liab.lender_bank,
                "due_date": liab.due_date.isoformat() if liab.due_date else None,
            }
        )

    for acc in accounts:
        if acc.name.strip().lower() in seen_names:
            continue
        due = round(owed_balance(acc), 2)
        if due <= 0:
            continue
        total_outstanding += due
        items.append(
            {
                "id": str(acc.id),
                "name": acc.name,
                "liability_type": "credit_card",
                "outstanding_amount": due,
                "original_amount": due,
                "interest_rate": 0.0,
                "emi_amount": 0.0,
                "lender_bank": None,
                "due_date": None,
            }
        )

    items.sort(key=lambda item: (-item["outstanding_amount"], item["name"].lower()))
    return {
        "total_outstanding": round(total_outstanding, 2),
        "total_monthly_emi": round(total_monthly_emi, 2),
        "count": len(items),
        "items": items,
        "currency": _user_currency(db, user_id),
    }


def tool_get_cashflow_summary(db: Session, user_id: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """Return income, expense, net savings, and top expense categories for the requested window."""
    raw_days = arguments.get("days", 30)
    try:
        days = max(1, min(365, int(raw_days)))
    except (TypeError, ValueError):
        days = 30

    period_end = date.today()
    period_start = period_end - timedelta(days=days - 1)

    txs = (
        db.query(Transaction)
        .filter(
            Transaction.user_id == user_id,
            Transaction.transaction_date >= period_start,
            Transaction.transaction_date <= period_end,
        )
        .all()
    )

    total_income = 0.0
    total_expense = 0.0
    category_spend: dict[str, float] = defaultdict(float)

    for tx in txs:
        tx_type = (tx.type or "").strip().lower()
        nature = (tx.transaction_nature or "").strip().upper()
        if tx_type == "transfer" or nature in {"INTERNAL_TRANSFER", "SELF_TRANSFER"}:
            continue
        amt = abs(_safe_float(tx.amount))
        if tx_type == "income" or nature == "INCOME":
            total_income += amt
        elif tx_type == "expense" or nature == "EXPENSE":
            total_expense += amt
            cat = (tx.category or "General").strip() or "General"
            category_spend[cat] += amt

    net_savings = round(total_income - total_expense, 2)
    savings_rate_pct = round((net_savings / total_income) * 100.0, 2) if total_income > 0 else 0.0
    top_categories = [
        {"category": cat, "amount": round(amt, 2)}
        for cat, amt in sorted(category_spend.items(), key=lambda kv: (-kv[1], kv[0]))[:10]
    ]

    return {
        "period_start": period_start.isoformat(),
        "period_end": period_end.isoformat(),
        "days": days,
        "total_income": round(total_income, 2),
        "total_expense": round(total_expense, 2),
        "net_savings": net_savings,
        "savings_rate_pct": savings_rate_pct,
        "transaction_count": len(txs),
        "top_expense_categories": top_categories,
        "currency": _user_currency(db, user_id),
    }


def tool_get_goal_progress(db: Session, user_id: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """Return progress across all user financial goals."""
    del arguments
    goals = db.query(Goal).filter(Goal.user_id == user_id).all()

    total_target = 0.0
    total_saved = 0.0
    items: list[dict[str, Any]] = []

    for g in goals:
        target = _safe_float(g.target_amount)
        saved = _safe_float(g.current_amount)
        total_target += target
        total_saved += saved
        pct = round(min(100.0, (saved / target) * 100.0), 2) if target > 0 else 0.0
        items.append(
            {
                "id": str(g.id),
                "title": g.title,
                "target_amount": target,
                "current_amount": saved,
                "remaining_amount": round(max(0.0, target - saved), 2),
                "progress_pct": pct,
                "target_year": int(g.target_year) if g.target_year is not None else None,
                "monthly_sip": _safe_float(g.monthly_sip),
                "inflation_rate": _safe_float(g.inflation_rate, 6.0),
            }
        )

    items.sort(key=lambda item: (item["target_year"] or 9999, item["title"].lower()))
    return {
        "count": len(items),
        "total_target": round(total_target, 2),
        "total_saved": round(total_saved, 2),
        "overall_progress_pct": round(min(100.0, (total_saved / total_target) * 100.0), 2)
        if total_target > 0
        else 0.0,
        "goals": items,
        "currency": _user_currency(db, user_id),
    }


def tool_get_fire_projection(db: Session, user_id: str, arguments: dict[str, Any]) -> dict[str, Any]:
    """Return a deterministic FIRE corpus projection grounded in the user's live portfolio."""
    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    assets = db.query(Asset).filter(Asset.user_id == user_id).all()
    liabilities = db.query(Liability).filter(Liability.user_id == user_id).all()
    accounts = db.query(Account).filter(Account.user_id == user_id).all()

    totals = compute_portfolio_totals(assets=assets, liabilities=liabilities, accounts=accounts)
    current_portfolio = max(0.0, round(float(totals.get("total_assets", 0.0)), 2))

    # Infer current age from DOB when available, else default 30
    inferred_age = 30
    if profile and profile.dob:
        try:
            birth_year = int(str(profile.dob)[:4])
            inferred_age = max(18, min(80, date.today().year - birth_year))
        except ValueError:
            inferred_age = 30

    target_retire = int(profile.planned_retirement_age) if profile and profile.planned_retirement_age else 55
    if target_retire <= inferred_age:
        target_retire = inferred_age + 10

    current_age = int(arguments.get("current_age", inferred_age))
    target_retirement_age = int(arguments.get("target_retirement_age", target_retire))
    if target_retirement_age <= current_age:
        target_retirement_age = current_age + 1

    # Infer annual expense from trailing 90 days when available, else monthly_take_home * 6 or 600000
    cashflow_90 = tool_get_cashflow_summary(db, user_id, {"days": 90})
    inferred_annual_expense = (
        round((cashflow_90["total_expense"] / 90.0) * 365.0, 2)
        if cashflow_90["total_expense"] > 0
        else (
            round(float(profile.monthly_take_home) * 12.0 * 0.6, 2)
            if profile and profile.monthly_take_home
            else 600000.0
        )
    )
    annual_expense = float(arguments.get("current_annual_expense", inferred_annual_expense))
    monthly_investment = float(
        arguments.get(
            "monthly_investment",
            max(0.0, round((cashflow_90["net_savings"] / 90.0) * 30.0, 2)),
        )
    )
    expected_return_rate = float(arguments.get("expected_return_rate", 12.0))
    inflation_rate = float(arguments.get("inflation_rate", 6.0))
    swr_rate = float(arguments.get("swr_rate", 4.0))

    req = FIRESimulationRequest(
        current_age=current_age,
        target_retirement_age=target_retirement_age,
        current_annual_expense=max(1.0, annual_expense),
        current_portfolio_value=current_portfolio,
        monthly_investment=max(0.0, monthly_investment),
        expected_return_rate=expected_return_rate,
        inflation_rate=inflation_rate,
        swr_rate=max(0.5, swr_rate),
    )
    res = calculate_fire_metrics(req)

    return {
        "fire_number": res.fire_number,
        "coast_fire_number": res.coast_fire_number,
        "lean_fire_number": res.lean_fire_number,
        "fat_fire_number": res.fat_fire_number,
        "projected_corpus_at_retirement": res.projected_corpus_at_retirement,
        "years_to_fire": res.years_to_fire,
        "monthly_investment_needed": res.monthly_investment_needed,
        "is_fire_achievable": res.is_fire_achievable,
        "current_portfolio_value": current_portfolio,
        "assumptions": {
            "current_age": req.current_age,
            "target_retirement_age": req.target_retirement_age,
            "current_annual_expense": req.current_annual_expense,
            "monthly_investment": req.monthly_investment,
            "expected_return_rate": req.expected_return_rate,
            "inflation_rate": req.inflation_rate,
            "swr_rate": req.swr_rate,
        },
        "currency": _user_currency(db, user_id),
    }


READ_ONLY_TOOLS: dict[str, Callable[[Session, str, dict[str, Any]], dict[str, Any]]] = {
    "get_net_worth": tool_get_net_worth,
    "get_portfolio_summary": tool_get_portfolio_summary,
    "get_liabilities": tool_get_liabilities,
    "get_cashflow_summary": tool_get_cashflow_summary,
    "get_goal_progress": tool_get_goal_progress,
    "get_fire_projection": tool_get_fire_projection,
}

TOOL_DEFINITIONS: list[dict[str, Any]] = [
    {
        "name": "get_net_worth",
        "description": "Read-only snapshot of total assets, liabilities, cash & bank, investments, and net worth.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "annotations": {"readOnlyHint": True, "destructiveHint": False},
    },
    {
        "name": "get_portfolio_summary",
        "description": "Read-only summary of investment holdings, category allocation, and unrealized gain/loss.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "annotations": {"readOnlyHint": True, "destructiveHint": False},
    },
    {
        "name": "get_liabilities",
        "description": "Read-only list of loans, credit card balances owed, EMIs, and interest rates.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "annotations": {"readOnlyHint": True, "destructiveHint": False},
    },
    {
        "name": "get_cashflow_summary",
        "description": "Read-only summary of income, expenses, net savings, savings rate, and top spending categories.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "days": {
                    "type": "integer",
                    "description": "Lookback window in days (1 to 365). Defaults to 30.",
                    "minimum": 1,
                    "maximum": 365,
                }
            },
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "destructiveHint": False},
    },
    {
        "name": "get_goal_progress",
        "description": "Read-only progress snapshot across all financial goals.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
        "annotations": {"readOnlyHint": True, "destructiveHint": False},
    },
    {
        "name": "get_fire_projection",
        "description": "Read-only deterministic FIRE corpus projection grounded in the user's current portfolio.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "current_age": {"type": "integer", "minimum": 18, "maximum": 90},
                "target_retirement_age": {"type": "integer", "minimum": 20, "maximum": 100},
                "current_annual_expense": {"type": "number", "minimum": 1},
                "monthly_investment": {"type": "number", "minimum": 0},
                "expected_return_rate": {"type": "number"},
                "inflation_rate": {"type": "number"},
                "swr_rate": {"type": "number", "minimum": 0.5},
            },
            "additionalProperties": False,
        },
        "annotations": {"readOnlyHint": True, "destructiveHint": False},
    },
]


def execute_read_only_tool(
    db: Session,
    user_id: str,
    name: str,
    arguments: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Execute one of the 6 allowed read-only tools or raise ``ToolNotAllowedError``."""
    handler = READ_ONLY_TOOLS.get(name)
    if handler is None:
        raise ToolNotAllowedError(
            f"Tool '{name}' is not available. This MCP server is strictly read-only v1."
        )
    return handler(db, user_id, arguments or {})
