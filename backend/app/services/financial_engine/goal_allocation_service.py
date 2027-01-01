"""Goal-to-asset allocation service with transactional row locking (GUARDRAIL #4).

Enforces SUM(allocation_pct) <= 100 per asset_id across all of a user's goals by
acquiring SELECT ... FOR UPDATE locks on affected Asset rows in deterministic
ascending asset_id order to prevent deadlocks.
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Sequence

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.finance import Asset, Goal
from app.models.planning import GoalAssetAllocation

TWO_DP = Decimal("0.01")
ZERO = Decimal("0.00")
HUNDRED = Decimal("100.00")
DEFAULT_ANNUAL_RETURN_PCT = Decimal("10.00")


class AllocationValidationError(ValueError):
    """Raised when an allocation request violates ownership or percentage bounds."""


class AllocationLimitExceededError(ValueError):
    """Raised when SUM(allocation_pct) across goals for an asset would exceed 100%."""


def _q2(value: Decimal) -> Decimal:
    return value.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _to_decimal(value: Any, field: str = "value") -> Decimal:
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise AllocationValidationError(f"Invalid decimal for {field}: {value}") from exc


def _to_uuid(value: Any, field: str) -> uuid.UUID:
    if isinstance(value, uuid.UUID):
        return value
    try:
        return uuid.UUID(str(value))
    except (TypeError, ValueError, AttributeError) as exc:
        raise AllocationValidationError(f"Invalid UUID for {field}: {value}") from exc


def compute_required_monthly_sip(
    shortfall: Decimal,
    months_remaining: int,
    annual_return_pct: Decimal = DEFAULT_ANNUAL_RETURN_PCT,
) -> Decimal:
    """Compute required monthly SIP (ordinary annuity) to close `shortfall` in Decimal."""
    shortfall = _q2(max(ZERO, shortfall))
    if shortfall <= ZERO:
        return ZERO
    n = max(1, int(months_remaining))
    if annual_return_pct <= ZERO:
        return _q2(shortfall / Decimal(n))

    r = (annual_return_pct / Decimal("100")) / Decimal("12")
    # Use high-precision Decimal power via exp/ln fallback only if needed;
    # exact integer exponentiation `(1 + r) ** n` is exact and safe in Decimal.
    factor = (Decimal("1") + r) ** n - Decimal("1")
    if factor <= ZERO:
        return _q2(shortfall / Decimal(n))
    return _q2(shortfall * r / factor)


def _months_until_target_year(target_year: int, today: date | None = None) -> int:
    ref = today or date.today()
    years = max(0, int(target_year) - ref.year)
    months = years * 12 + max(0, 12 - ref.month)
    return max(1, months)


def _compute_goal_summary(
    goal: Goal,
    allocations_with_assets: Sequence[tuple[GoalAssetAllocation, Asset]],
    *,
    expected_annual_return_pct: Decimal = DEFAULT_ANNUAL_RETURN_PCT,
    today: date | None = None,
) -> dict[str, Any]:
    ref = today or date.today()
    years = max(1, int(goal.target_year) - ref.year)
    base_target = _to_decimal(goal.target_amount or ZERO, "target_amount")
    inflation = _to_decimal(goal.inflation_rate or ZERO, "inflation_rate")
    adjusted_target = _q2(base_target * ((Decimal("1") + inflation / Decimal("100")) ** years))

    allocated_items: list[dict[str, Any]] = []
    allocated_value = ZERO
    for alloc, asset in allocations_with_assets:
        pct = _q2(_to_decimal(alloc.allocation_pct, "allocation_pct"))
        asset_value = _q2(_to_decimal(asset.current_value or ZERO, "current_value"))
        contribution = _q2(asset_value * pct / HUNDRED)
        allocated_value += contribution
        allocated_items.append(
            {
                "id": str(alloc.id),
                "goal_id": str(alloc.goal_id),
                "asset_id": str(alloc.asset_id),
                "asset_name": asset.name,
                "asset_class": asset.asset_class,
                "asset_current_value": asset_value,
                "allocation_pct": pct,
                "allocated_value": contribution,
            }
        )

    allocated_value = _q2(allocated_value)
    # Fall back to goal.current_amount only if no assets are linked; if linked, use allocated_value.
    effective_funded = allocated_value if allocated_items else _q2(_to_decimal(goal.current_amount or ZERO, "current_amount"))
    if adjusted_target > ZERO:
        funding_progress_pct = _q2(min(HUNDRED, (effective_funded / adjusted_target) * HUNDRED))
    else:
        funding_progress_pct = HUNDRED

    shortfall = _q2(max(ZERO, adjusted_target - effective_funded))
    months_remaining = _months_until_target_year(int(goal.target_year), today=ref)
    required_monthly_sip = compute_required_monthly_sip(
        shortfall,
        months_remaining,
        annual_return_pct=expected_annual_return_pct,
    )

    return {
        "goal_id": str(goal.id),
        "goal_title": goal.title,
        "target_amount": _q2(base_target),
        "adjusted_target_amount": adjusted_target,
        "allocated_value": allocated_value,
        "funding_progress_pct": funding_progress_pct,
        "shortfall": shortfall,
        "months_remaining": months_remaining,
        "required_monthly_sip": required_monthly_sip,
        "allocations": allocated_items,
    }


def get_goal_allocations(
    db: Session,
    user_id: str,
    goal_id: uuid.UUID | str,
    *,
    expected_annual_return_pct: Decimal = DEFAULT_ANNUAL_RETURN_PCT,
    today: date | None = None,
) -> dict[str, Any]:
    gid = _to_uuid(goal_id, "goal_id")
    goal = db.query(Goal).filter(Goal.id == gid, Goal.user_id == user_id).first()
    if not goal:
        raise LookupError("Goal not found")

    rows = (
        db.query(GoalAssetAllocation, Asset)
        .join(Asset, Asset.id == GoalAssetAllocation.asset_id)
        .filter(
            GoalAssetAllocation.user_id == user_id,
            GoalAssetAllocation.goal_id == gid,
        )
        .order_by(GoalAssetAllocation.asset_id.asc())
        .all()
    )
    return _compute_goal_summary(
        goal,
        rows,
        expected_annual_return_pct=expected_annual_return_pct,
        today=today,
    )


def set_goal_allocations(
    db: Session,
    user_id: str,
    goal_id: uuid.UUID | str,
    items: Sequence[dict[str, Any]],
    *,
    expected_annual_return_pct: Decimal = DEFAULT_ANNUAL_RETURN_PCT,
    today: date | None = None,
) -> dict[str, Any]:
    """Replace allocations for `goal_id` atomically with FOR UPDATE locking on affected assets.

    Each item must have `asset_id` and `allocation_pct` (> 0 and <= 100).
    Duplicate `asset_id` entries in `items` are rejected.
    """
    gid = _to_uuid(goal_id, "goal_id")
    goal = db.query(Goal).filter(Goal.id == gid, Goal.user_id == user_id).first()
    if not goal:
        raise LookupError("Goal not found")

    normalized: dict[uuid.UUID, Decimal] = {}
    for raw in items:
        aid = _to_uuid(raw.get("asset_id"), "asset_id")
        if aid in normalized:
            raise AllocationValidationError(f"Duplicate asset_id in request: {aid}")
        pct = _q2(_to_decimal(raw.get("allocation_pct"), "allocation_pct"))
        if pct <= ZERO or pct > HUNDRED:
            raise AllocationValidationError(
                f"allocation_pct must be > 0 and <= 100 for asset {aid}, got {pct}"
            )
        normalized[aid] = pct

    existing_rows = (
        db.query(GoalAssetAllocation)
        .filter(
            GoalAssetAllocation.user_id == user_id,
            GoalAssetAllocation.goal_id == gid,
        )
        .all()
    )
    affected_asset_ids = sorted({row.asset_id for row in existing_rows} | set(normalized.keys()))

    # GUARDRAIL #4: Acquire transactional SELECT ... FOR UPDATE locks on every
    # affected Asset row in deterministic ascending UUID order to avoid deadlocks.
    locked_assets: dict[uuid.UUID, Asset] = {}
    if affected_asset_ids:
        asset_rows = (
            db.query(Asset)
            .filter(Asset.id.in_(affected_asset_ids), Asset.user_id == user_id)
            .order_by(Asset.id.asc())
            .with_for_update()
            .all()
        )
        locked_assets = {a.id: a for a in asset_rows}

    missing_assets = [str(aid) for aid in normalized if aid not in locked_assets]
    if missing_assets:
        raise AllocationValidationError(
            f"Asset(s) not found or not owned by user: {', '.join(missing_assets)}"
        )

    # Validate SUM(allocation_pct) across all OTHER goals + new pct <= 100 per asset.
    for aid in sorted(normalized.keys()):
        new_pct = normalized[aid]
        other_sum_raw = (
            db.query(func.coalesce(func.sum(GoalAssetAllocation.allocation_pct), ZERO))
            .filter(
                GoalAssetAllocation.user_id == user_id,
                GoalAssetAllocation.asset_id == aid,
                GoalAssetAllocation.goal_id != gid,
            )
            .scalar()
        )
        other_sum = _q2(_to_decimal(other_sum_raw, "other_sum"))
        total_pct = _q2(other_sum + new_pct)
        if total_pct > HUNDRED:
            asset_name = locked_assets[aid].name
            raise AllocationLimitExceededError(
                f"Asset '{asset_name}' ({aid}) would be over-allocated: "
                f"{other_sum}% already assigned to other goals + {new_pct}% = {total_pct}% (max 100%)."
            )

    # Replace allocations for this goal inside the same transaction.
    for row in existing_rows:
        if row.asset_id not in normalized:
            db.delete(row)

    existing_by_asset = {row.asset_id: row for row in existing_rows}
    for aid, pct in normalized.items():
        if aid in existing_by_asset:
            existing_by_asset[aid].allocation_pct = pct
        else:
            db.add(
                GoalAssetAllocation(
                    user_id=user_id,
                    goal_id=gid,
                    asset_id=aid,
                    allocation_pct=pct,
                )
            )

    db.commit()

    refreshed_rows = (
        db.query(GoalAssetAllocation, Asset)
        .join(Asset, Asset.id == GoalAssetAllocation.asset_id)
        .filter(
            GoalAssetAllocation.user_id == user_id,
            GoalAssetAllocation.goal_id == gid,
        )
        .order_by(GoalAssetAllocation.asset_id.asc())
        .all()
    )
    return _compute_goal_summary(
        goal,
        refreshed_rows,
        expected_annual_return_pct=expected_annual_return_pct,
        today=today,
    )
