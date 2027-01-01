"""Net worth snapshot engine with contribution vs. market movement attribution.

All monetary calculations use :class:`decimal.Decimal` quantized to 2 decimal places.
"""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from sqlalchemy.orm import Session

from app.models.finance import Account, Asset, Liability, NetWorthSnapshot, Transaction
from app.services.cash_flow_rules import VOID_STATUSES
from app.services.portfolio_aggregation_service import (
    CASH_ACCOUNT_TYPES,
    in_reporting_currency,
    is_cash_savings_asset_class,
)

ZERO = Decimal("0.00")
HUNDRED = Decimal("100")
QUANT = Decimal("0.01")

REAL_ESTATE_KEYWORDS = (
    "real estate",
    "property",
    "land",
    "house",
    "flat",
    "apartment",
    "plot",
    "residential",
    "commercial",
)

EXCLUDED_TRANSFER_NATURES = frozenset(
    {
        "INTERNAL_TRANSFER",
        "CREDIT_CARD_PAYMENT",
    }
)

INVESTMENT_NATURES = frozenset(
    {
        "INVESTMENT_TRANSFER",
        "INVESTMENT_TRANSACTION",
    }
)


def _to_decimal(value: Any) -> Decimal:
    if value is None:
        return ZERO
    if isinstance(value, Decimal):
        return value.quantize(QUANT, rounding=ROUND_HALF_UP)
    return Decimal(str(value)).quantize(QUANT, rounding=ROUND_HALF_UP)


def _is_real_estate_asset_class(asset_class: str | None) -> bool:
    normalized = (asset_class or "").strip().lower()
    if not normalized or "reit" in normalized:
        return False
    return any(keyword in normalized for keyword in REAL_ESTATE_KEYWORDS)


def _is_last_day_of_month(d: date) -> bool:
    return (d + timedelta(days=1)).month != d.month


def _build_allocation_json(
    cash_bank: Decimal,
    investments: Decimal,
    real_estate: Decimal,
    class_totals: dict[str, Decimal],
) -> str:
    total_assets = cash_bank + investments + real_estate
    buckets: dict[str, float] = {}
    by_asset_class: dict[str, float] = {}

    if total_assets > ZERO:
        for key, value in (
            ("cash_bank", cash_bank),
            ("investments", investments),
            ("real_estate", real_estate),
        ):
            pct = (value * HUNDRED / total_assets).quantize(QUANT, rounding=ROUND_HALF_UP)
            buckets[key] = float(pct)

        for label, value in sorted(class_totals.items()):
            if value > ZERO:
                pct = (value * HUNDRED / total_assets).quantize(QUANT, rounding=ROUND_HALF_UP)
                by_asset_class[label] = float(pct)
    else:
        buckets = {"cash_bank": 0.0, "investments": 0.0, "real_estate": 0.0}

    return json.dumps(
        {
            "buckets": buckets,
            "by_asset_class": by_asset_class,
        },
        sort_keys=True,
    )


def _compute_breakdown(
    db: Session,
    user_id: str,
) -> dict[str, Any]:
    accounts = [
        acc
        for acc in db.query(Account).filter(Account.user_id == user_id).all()
        if acc.is_active is not False and in_reporting_currency(acc)
    ]
    assets = [
        asset
        for asset in db.query(Asset).filter(Asset.user_id == user_id).all()
        if in_reporting_currency(asset)
    ]
    liabilities = [
        row
        for row in db.query(Liability).filter(Liability.user_id == user_id).all()
        if in_reporting_currency(row)
    ]

    cash_bank = ZERO
    investments = ZERO
    real_estate = ZERO
    loan_balances = ZERO
    class_totals: dict[str, Decimal] = defaultdict(lambda: ZERO)

    for acc in accounts:
        bal = _to_decimal(acc.balance)
        acc_type = (acc.type or "").strip().lower()
        if acc_type == "credit_card":
            loan_balances += abs(bal)
        elif acc_type == "broker":
            if bal >= ZERO:
                investments += bal
                class_totals["Broker Cash"] += bal
            else:
                loan_balances += abs(bal)
        elif acc_type in CASH_ACCOUNT_TYPES:
            if bal >= ZERO:
                cash_bank += bal
                class_totals["Cash & Bank"] += bal
            else:
                loan_balances += abs(bal)
        else:
            if bal >= ZERO:
                cash_bank += bal
                class_totals["Other Cash"] += bal
            else:
                loan_balances += abs(bal)

    for asset in assets:
        val = _to_decimal(asset.current_value)
        raw_class = (asset.asset_class or "Other").strip() or "Other"
        if is_cash_savings_asset_class(raw_class):
            cash_bank += val
            class_totals["Cash & Bank"] += val
        elif _is_real_estate_asset_class(raw_class):
            real_estate += val
            class_totals[raw_class] += val
        else:
            investments += val
            class_totals[raw_class] += val

    for liability in liabilities:
        loan_balances += _to_decimal(liability.outstanding_amount)

    cash_bank = cash_bank.quantize(QUANT, rounding=ROUND_HALF_UP)
    investments = investments.quantize(QUANT, rounding=ROUND_HALF_UP)
    real_estate = real_estate.quantize(QUANT, rounding=ROUND_HALF_UP)
    loan_balances = loan_balances.quantize(QUANT, rounding=ROUND_HALF_UP)

    total_assets = (cash_bank + investments + real_estate).quantize(QUANT, rounding=ROUND_HALF_UP)
    total_liabilities = loan_balances
    net_worth = (total_assets - total_liabilities).quantize(QUANT, rounding=ROUND_HALF_UP)
    allocation_json = _build_allocation_json(cash_bank, investments, real_estate, class_totals)

    return {
        "cash_bank": cash_bank,
        "investments": investments,
        "real_estate": real_estate,
        "loan_balances": loan_balances,
        "total_assets": total_assets,
        "total_liabilities": total_liabilities,
        "net_worth": net_worth,
        "allocation_json": allocation_json,
    }


def _compute_net_contributions(
    db: Session,
    user_id: str,
    start_after: date,
    end_inclusive: date,
) -> Decimal:
    """Compute net new external contributions in ``(start_after, end_inclusive]``.

    Excludes voided/reversed rows, internal transfers, and credit card payments so
    internal account moves never inflate net contributions or market returns.
    """
    txs = (
        db.query(Transaction)
        .filter(
            Transaction.user_id == user_id,
            Transaction.transaction_date > start_after,
            Transaction.transaction_date <= end_inclusive,
        )
        .all()
    )

    net = ZERO
    for tx in txs:
        status = (tx.status or "posted").strip().lower()
        if status in VOID_STATUSES:
            continue

        tx_type = (tx.type or "").strip().lower()
        nature = (tx.transaction_nature or "").strip().upper()
        amount = abs(_to_decimal(tx.amount))

        if tx_type == "transfer" or nature in EXCLUDED_TRANSFER_NATURES:
            continue

        if nature in INVESTMENT_NATURES:
            if tx_type in {"income", "deposit"}:
                net += amount
            # Investment transfers recorded as bank debits without a matching credit
            # leg represent an asset reallocation (cash -> holdings), not an outflow.
            continue

        if tx_type in {"income", "deposit"}:
            net += amount
        elif tx_type == "expense":
            net -= amount

    return net.quantize(QUANT, rounding=ROUND_HALF_UP)


def capture_user_snapshot(
    db: Session,
    user_id: str,
    snapshot_type: str = "manual",
    as_of: date | None = None,
) -> NetWorthSnapshot:
    """Capture or idempotently update a user's net worth snapshot for ``as_of``."""
    target_date = as_of or date.today()
    breakdown = _compute_breakdown(db, user_id)

    prev = (
        db.query(NetWorthSnapshot)
        .filter(
            NetWorthSnapshot.user_id == user_id,
            NetWorthSnapshot.snapshot_date < target_date,
        )
        .order_by(NetWorthSnapshot.snapshot_date.desc(), NetWorthSnapshot.created_at.desc())
        .first()
    )

    if prev is not None:
        prev_net_worth = _to_decimal(prev.net_worth)
        net_contributions = _compute_net_contributions(
            db,
            user_id,
            start_after=prev.snapshot_date,
            end_inclusive=target_date,
        )
        market_movement = (breakdown["net_worth"] - prev_net_worth - net_contributions).quantize(
            QUANT, rounding=ROUND_HALF_UP
        )
    else:
        net_contributions = ZERO
        market_movement = ZERO

    existing = (
        db.query(NetWorthSnapshot)
        .filter(
            NetWorthSnapshot.user_id == user_id,
            NetWorthSnapshot.snapshot_date == target_date,
            NetWorthSnapshot.snapshot_type == snapshot_type,
        )
        .first()
    )

    if existing is not None:
        existing.cash_bank = breakdown["cash_bank"]
        existing.investments = breakdown["investments"]
        existing.real_estate = breakdown["real_estate"]
        existing.loan_balances = breakdown["loan_balances"]
        existing.total_assets = breakdown["total_assets"]
        existing.total_liabilities = breakdown["total_liabilities"]
        existing.net_worth = breakdown["net_worth"]
        existing.net_contributions = net_contributions
        existing.market_movement = market_movement
        existing.allocation_json = breakdown["allocation_json"]
        db.commit()
        db.refresh(existing)
        return existing

    snapshot = NetWorthSnapshot(
        user_id=user_id,
        snapshot_date=target_date,
        snapshot_type=snapshot_type,
        cash_bank=breakdown["cash_bank"],
        investments=breakdown["investments"],
        real_estate=breakdown["real_estate"],
        loan_balances=breakdown["loan_balances"],
        total_assets=breakdown["total_assets"],
        total_liabilities=breakdown["total_liabilities"],
        net_worth=breakdown["net_worth"],
        net_contributions=net_contributions,
        market_movement=market_movement,
        allocation_json=breakdown["allocation_json"],
    )
    db.add(snapshot)
    db.commit()
    db.refresh(snapshot)
    return snapshot


def capture_scheduled_snapshots(
    db: Session,
    as_of: date | None = None,
) -> dict[str, Any]:
    """Worker entrypoint: capture ``month_end`` on month close or ``daily`` otherwise.

    Idempotent per ``(user_id, snapshot_date, snapshot_type)``.
    """
    target_date = as_of or date.today()
    snapshot_type = "month_end" if _is_last_day_of_month(target_date) else "daily"

    user_ids: set[str] = set()
    for model in (Account, Asset, Liability):
        for (uid,) in db.query(model.user_id).distinct().all():
            if uid:
                user_ids.add(uid)

    captured = 0
    for uid in sorted(user_ids):
        capture_user_snapshot(db, uid, snapshot_type=snapshot_type, as_of=target_date)
        captured += 1

    return {
        "snapshot_date": target_date.isoformat(),
        "snapshot_type": snapshot_type,
        "users_captured": captured,
    }


def _serialize_snapshot(row: NetWorthSnapshot) -> dict[str, Any]:
    allocation: dict[str, Any] = {}
    if row.allocation_json:
        try:
            allocation = json.loads(row.allocation_json)
        except (TypeError, ValueError):
            allocation = {}

    return {
        "id": str(row.id) if row.id else None,
        "snapshot_date": row.snapshot_date.isoformat(),
        "snapshot_type": row.snapshot_type or "manual",
        "cash_bank": float(_to_decimal(row.cash_bank)),
        "investments": float(_to_decimal(row.investments)),
        "real_estate": float(_to_decimal(row.real_estate)),
        "loan_balances": float(_to_decimal(row.loan_balances)),
        "total_assets": float(_to_decimal(row.total_assets)),
        "total_liabilities": float(_to_decimal(row.total_liabilities)),
        "net_worth": float(_to_decimal(row.net_worth)),
        "net_contributions": float(_to_decimal(row.net_contributions)),
        "market_movement": float(_to_decimal(row.market_movement)),
        "allocation": allocation,
    }


def get_snapshot_series(
    db: Session,
    user_id: str,
    limit: int = 90,
) -> list[dict[str, Any]]:
    """Return the most recent ``limit`` snapshots in chronological order."""
    safe_limit = max(1, min(int(limit or 90), 3650))
    rows = (
        db.query(NetWorthSnapshot)
        .filter(NetWorthSnapshot.user_id == user_id)
        .order_by(NetWorthSnapshot.snapshot_date.desc(), NetWorthSnapshot.created_at.desc())
        .limit(safe_limit)
        .all()
    )
    return [_serialize_snapshot(row) for row in reversed(rows)]


def _compute_period_delta(
    rows_asc: list[NetWorthSnapshot],
    latest: NetWorthSnapshot,
    lookback_days: int,
) -> dict[str, Any]:
    target_baseline_date = latest.snapshot_date - timedelta(days=lookback_days)
    candidates = [r for r in rows_asc if r.snapshot_date <= target_baseline_date]
    if not candidates:
        return {
            "baseline_date": None,
            "latest_date": latest.snapshot_date.isoformat(),
            "net_worth_delta": None,
            "net_contributions": None,
            "market_movement": None,
            "delta_pct": None,
        }

    baseline = candidates[-1]
    latest_nw = _to_decimal(latest.net_worth)
    baseline_nw = _to_decimal(baseline.net_worth)
    net_worth_delta = (latest_nw - baseline_nw).quantize(QUANT, rounding=ROUND_HALF_UP)

    # Deduplicate by snapshot_date keeping the latest entry per day when summing attribution.
    by_date: dict[date, NetWorthSnapshot] = {}
    for row in rows_asc:
        if baseline.snapshot_date < row.snapshot_date <= latest.snapshot_date:
            by_date[row.snapshot_date] = row

    net_contributions = sum(
        (_to_decimal(row.net_contributions) for row in by_date.values()),
        ZERO,
    ).quantize(QUANT, rounding=ROUND_HALF_UP)
    market_movement = (net_worth_delta - net_contributions).quantize(
        QUANT, rounding=ROUND_HALF_UP
    )

    delta_pct: float | None = None
    if baseline_nw != ZERO:
        pct = (net_worth_delta * HUNDRED / abs(baseline_nw)).quantize(QUANT, rounding=ROUND_HALF_UP)
        delta_pct = float(pct)

    return {
        "baseline_date": baseline.snapshot_date.isoformat(),
        "latest_date": latest.snapshot_date.isoformat(),
        "net_worth_delta": float(net_worth_delta),
        "net_contributions": float(net_contributions),
        "market_movement": float(market_movement),
        "delta_pct": delta_pct,
    }


def compute_snapshot_deltas(db: Session, user_id: str) -> dict[str, Any]:
    """Compute MoM (~30 day) and YoY (~365 day) net worth deltas and attribution."""
    rows_asc = (
        db.query(NetWorthSnapshot)
        .filter(NetWorthSnapshot.user_id == user_id)
        .order_by(NetWorthSnapshot.snapshot_date.asc(), NetWorthSnapshot.created_at.asc())
        .all()
    )

    if not rows_asc:
        empty = {
            "baseline_date": None,
            "latest_date": None,
            "net_worth_delta": None,
            "net_contributions": None,
            "market_movement": None,
            "delta_pct": None,
        }
        return {
            "latest_net_worth": None,
            "latest_date": None,
            "mom": dict(empty),
            "yoy": dict(empty),
        }

    latest = rows_asc[-1]
    return {
        "latest_net_worth": float(_to_decimal(latest.net_worth)),
        "latest_date": latest.snapshot_date.isoformat(),
        "mom": _compute_period_delta(rows_asc, latest, lookback_days=30),
        "yoy": _compute_period_delta(rows_asc, latest, lookback_days=365),
    }
