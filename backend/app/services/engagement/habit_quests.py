"""Actionable habit quests tied to real financial state, unusual-spend detection, and weekly digest."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.finance import Asset, Liability, Transaction
from app.services.cash_flow_rules import cash_flow_criteria, classify_cash_flow


_UNCATEGORIZED_NAMES = {"", "general", "uncategorized", "other"}


def generate_actionable_habit_quests(
    db: Session,
    user_id: str,
    *,
    as_of: date | None = None,
    stale_asset_days: int = 7,
) -> list[dict[str, Any]]:
    """Generate prioritized daily quests anchored to real pending financial actions."""
    today = as_of or date.today()
    quests: list[dict[str, Any]] = []

    # 1. Pending or uncategorized transactions
    txs = db.query(Transaction).filter(Transaction.user_id == user_id).all()
    uncategorized = [
        tx
        for tx in txs
        if (tx.status or "").lower() == "pending"
        or (tx.category or "").strip().lower() in _UNCATEGORIZED_NAMES
    ]
    if uncategorized:
        count = len(uncategorized)
        quests.append(
            {
                "quest_type": "categorize_transactions",
                "title": f"Categorize {count} pending transaction{'s' if count != 1 else ''}",
                "description": "Review uncategorized or pending entries so your budget stays accurate.",
                "action_route": "/ledger",
                "xp_reward": 25,
                "priority": 1,
                "action_count": count,
            }
        )

    # 2. Stale or unpriced asset valuations
    cutoff = datetime.now(timezone.utc) - timedelta(days=stale_asset_days)
    assets = db.query(Asset).filter(Asset.user_id == user_id).all()
    stale_assets = []
    for asset in assets:
        priced_at = asset.priced_at
        if priced_at is None:
            stale_assets.append(asset)
        else:
            comparable = priced_at if priced_at.tzinfo else priced_at.replace(tzinfo=timezone.utc)
            if comparable < cutoff:
                stale_assets.append(asset)
    if stale_assets:
        count = len(stale_assets)
        quests.append(
            {
                "quest_type": "check_asset_valuation",
                "title": f"Refresh valuation for {count} asset{'s' if count != 1 else ''}",
                "description": "Keep net worth accurate by checking stale or manual asset prices.",
                "action_route": "/app/assets",
                "xp_reward": 20,
                "priority": 2,
                "action_count": count,
            }
        )

    # 3. Active loan balance updates
    liabilities = (
        db.query(Liability)
        .filter(Liability.user_id == user_id, Liability.outstanding_amount > 0)
        .all()
    )
    if liabilities:
        count = len(liabilities)
        quests.append(
            {
                "quest_type": "update_loan_balance",
                "title": f"Verify {count} active loan balance{'s' if count != 1 else ''}",
                "description": "Update outstanding principal after recent EMIs to track debt payoff.",
                "action_route": "/app/liabilities",
                "xp_reward": 20,
                "priority": 3,
                "action_count": count,
            }
        )

    # 4. Monthly financial review (always available as closing habit / end-of-month prompt)
    is_month_end = today.day >= 25 or today.day <= 3
    quests.append(
        {
            "quest_type": "complete_monthly_review",
            "title": "Complete your monthly review" if is_month_end else "Check monthly progress",
            "description": "Compare savings rate, goals, and insurance cover for the month.",
            "action_route": "/app/overview",
            "xp_reward": 35 if is_month_end else 20,
            "priority": 2 if is_month_end else 4,
            "action_count": 1,
        }
    )

    quests.sort(key=lambda q: q["priority"])
    return quests


def detect_unusual_spend_alerts(
    db: Session,
    user_id: str,
    *,
    as_of: date | None = None,
    lookback_days: int = 7,
    baseline_days: int = 90,
    spike_multiplier: float = 2.0,
    min_alert_amount: float = 1000.0,
) -> list[dict[str, Any]]:
    """Flag recent expense transactions that spike far above category baseline."""
    today = as_of or date.today()
    recent_start = today - timedelta(days=lookback_days)
    baseline_start = today - timedelta(days=baseline_days)

    txs = (
        db.query(Transaction)
        .filter(
            Transaction.user_id == user_id,
            Transaction.transaction_date >= baseline_start,
            Transaction.transaction_date <= today,
        )
        .all()
    )

    expenses = [
        tx
        for tx in txs
        if classify_cash_flow(tx_type=tx.type, nature=tx.transaction_nature, status=tx.status) == "expense"
    ]

    baseline_by_cat: dict[str, list[float]] = defaultdict(list)
    recent_expenses: list[Transaction] = []
    for tx in expenses:
        cat = (tx.category or "General").strip() or "General"
        amount = float(tx.amount or 0.0)
        if tx.transaction_date and tx.transaction_date >= recent_start:
            recent_expenses.append(tx)
        else:
            baseline_by_cat[cat.lower()].append(amount)

    alerts: list[dict[str, Any]] = []
    for tx in recent_expenses:
        cat = (tx.category or "General").strip() or "General"
        amount = float(tx.amount or 0.0)
        if amount < min_alert_amount:
            continue
        hist = baseline_by_cat.get(cat.lower(), [])
        if not hist:
            continue
        avg = sum(hist) / len(hist)
        if avg <= 0:
            continue
        ratio = amount / avg
        if ratio >= spike_multiplier:
            alerts.append(
                {
                    "transaction_id": str(tx.id),
                    "category": cat,
                    "merchant": tx.merchant,
                    "amount": round(amount, 2),
                    "category_average": round(avg, 2),
                    "multiplier": round(ratio, 2),
                    "transaction_date": tx.transaction_date.isoformat() if tx.transaction_date else None,
                    "severity": "high" if ratio >= 3.0 else "medium",
                    "message": (
                        f"Spent ₹{amount:,.0f} on {cat} ({ratio:.1f}x your usual ₹{avg:,.0f} average)."
                    ),
                }
            )

    alerts.sort(key=lambda a: a["multiplier"], reverse=True)
    return alerts


def build_weekly_digest(
    db: Session,
    user_id: str,
    *,
    as_of: date | None = None,
) -> dict[str, Any]:
    """Build a structured weekly financial digest with cash flow, quests, and spend alerts."""
    today = as_of or date.today()
    week_start = today - timedelta(days=7)

    income_total = float(
        db.query(func.coalesce(func.sum(Transaction.amount), 0.0))
        .filter(
            Transaction.user_id == user_id,
            cash_flow_criteria("income"),
            Transaction.transaction_date >= week_start,
            Transaction.transaction_date <= today,
        )
        .scalar()
        or 0.0
    )
    expense_total = float(
        db.query(func.coalesce(func.sum(Transaction.amount), 0.0))
        .filter(
            Transaction.user_id == user_id,
            cash_flow_criteria("expense"),
            Transaction.transaction_date >= week_start,
            Transaction.transaction_date <= today,
        )
        .scalar()
        or 0.0
    )
    net_savings = round(income_total - expense_total, 2)
    savings_rate_pct = round((net_savings / income_total) * 100.0, 1) if income_total > 0 else 0.0

    actionable_quests = generate_actionable_habit_quests(db, user_id, as_of=today)
    alerts = detect_unusual_spend_alerts(db, user_id, as_of=today)

    highlights = [
        f"Saved ₹{net_savings:,.0f} ({savings_rate_pct:.1f}% savings rate) over the last 7 days.",
    ]
    if alerts:
        highlights.append(f"{len(alerts)} unusual spend alert{'s' if len(alerts) != 1 else ''} detected.")
    if actionable_quests:
        highlights.append(f"Top action: {actionable_quests[0]['title']}.")

    return {
        "period_start": week_start.isoformat(),
        "period_end": today.isoformat(),
        "income_total": round(income_total, 2),
        "expense_total": round(expense_total, 2),
        "net_savings": net_savings,
        "savings_rate_pct": savings_rate_pct,
        "unusual_spend_alerts": alerts,
        "actionable_quests": actionable_quests,
        "highlights": highlights,
    }
