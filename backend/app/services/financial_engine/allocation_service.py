"""Target allocation persistence, drift analysis, concentration warnings, and rebalancing."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from typing import Any, Sequence

from sqlalchemy.orm import Session

from app.models.finance import Asset
from app.models.planning import AllocationTarget

TWO_DP = Decimal("0.01")
ZERO = Decimal("0.00")
HUNDRED = Decimal("100.00")
CONCENTRATION_THRESHOLD_PCT = Decimal("35.00")


def _q2(value: Decimal) -> Decimal:
    return value.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def _to_decimal(value: Any, field: str = "value") -> Decimal:
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise ValueError(f"Invalid decimal for {field}: {value}") from exc


def _normalize_class(asset_class: str) -> str:
    return (asset_class or "other").strip().lower()


def upsert_allocation_targets(
    db: Session,
    user_id: str,
    targets: Sequence[dict[str, Any]],
) -> list[AllocationTarget]:
    """Persist target allocations per asset_class for a user.

    Rejects negative percentages, percentages > 100, duplicate asset classes,
    and target sums > 100%.
    """
    normalized: dict[str, Decimal] = {}
    total = ZERO
    for raw in targets:
        cls = _normalize_class(str(raw.get("asset_class", "")))
        if not cls:
            raise ValueError("asset_class is required")
        if cls in normalized:
            raise ValueError(f"Duplicate asset_class in targets: {cls}")
        pct = _q2(_to_decimal(raw.get("target_pct"), "target_pct"))
        if pct < ZERO or pct > HUNDRED:
            raise ValueError(f"target_pct for '{cls}' must be between 0 and 100, got {pct}")
        normalized[cls] = pct
        total += pct

    if _q2(total) > HUNDRED:
        raise ValueError(f"Total target allocation cannot exceed 100%, got {_q2(total)}%")

    existing = (
        db.query(AllocationTarget)
        .filter(AllocationTarget.user_id == user_id)
        .all()
    )
    by_class = {_normalize_class(row.asset_class): row for row in existing}

    for cls, row in by_class.items():
        if cls not in normalized:
            db.delete(row)

    for cls, pct in normalized.items():
        if cls in by_class:
            by_class[cls].target_pct = pct
        else:
            db.add(
                AllocationTarget(
                    user_id=user_id,
                    asset_class=cls,
                    target_pct=pct,
                )
            )

    db.commit()
    return (
        db.query(AllocationTarget)
        .filter(AllocationTarget.user_id == user_id)
        .order_by(AllocationTarget.asset_class.asc())
        .all()
    )


def compute_allocation_drift(
    assets: Sequence[Asset],
    targets: Sequence[AllocationTarget],
    *,
    concentration_threshold_pct: Decimal = CONCENTRATION_THRESHOLD_PCT,
) -> dict[str, Any]:
    """Compute current vs target drift (percentage points), concentration warnings, and scenarios."""
    total_value = ZERO
    class_values: dict[str, Decimal] = {}
    holding_values: list[tuple[str, str, Decimal]] = []

    for asset in assets:
        val = _q2(max(ZERO, _to_decimal(asset.current_value or ZERO, "current_value")))
        if val <= ZERO:
            continue
        cls = _normalize_class(asset.asset_class)
        class_values[cls] = class_values.get(cls, ZERO) + val
        holding_values.append((str(asset.id), asset.name, val))
        total_value += val

    total_value = _q2(total_value)
    target_map = {_normalize_class(t.asset_class): _q2(_to_decimal(t.target_pct, "target_pct")) for t in targets}
    all_classes = sorted(set(class_values.keys()) | set(target_map.keys()))

    rows: list[dict[str, Any]] = []
    warnings: list[dict[str, Any]] = []
    rebalancing_scenarios: list[dict[str, Any]] = []
    total_target_pct = ZERO

    for cls in all_classes:
        current_val = _q2(class_values.get(cls, ZERO))
        current_pct = _q2((current_val / total_value) * HUNDRED) if total_value > ZERO else ZERO
        target_pct = target_map.get(cls, ZERO)
        total_target_pct += target_pct
        drift_pct = _q2(current_pct - target_pct)
        target_val = _q2(total_value * target_pct / HUNDRED) if total_value > ZERO else ZERO
        delta_amount = _q2(target_val - current_val)

        rows.append(
            {
                "asset_class": cls,
                "current_value": current_val,
                "current_pct": current_pct,
                "target_pct": target_pct,
                "drift_pct": drift_pct,
                "target_value": target_val,
                "rebalance_amount": delta_amount,
            }
        )

        if current_pct > concentration_threshold_pct:
            warnings.append(
                {
                    "scope": "asset_class",
                    "name": cls,
                    "pct": current_pct,
                    "threshold_pct": _q2(concentration_threshold_pct),
                    "message": (
                        f"Asset class '{cls}' represents {current_pct}% of portfolio "
                        f"(above {concentration_threshold_pct}% threshold)."
                    ),
                }
            )

        if target_pct > ZERO or current_pct > ZERO:
            if delta_amount > ZERO:
                action = "increase"
                note = (
                    f"Educational scenario: directing {delta_amount} toward '{cls}' "
                    f"moves it from {current_pct}% toward {target_pct}%."
                )
            elif delta_amount < ZERO:
                action = "trim"
                note = (
                    f"Educational scenario: shifting {abs(delta_amount)} out of '{cls}' "
                    f"(or pausing new contributions) moves it from {current_pct}% toward {target_pct}%."
                )
            else:
                action = "hold"
                note = f"'{cls}' is aligned with its target of {target_pct}%."
            rebalancing_scenarios.append(
                {
                    "asset_class": cls,
                    "action": action,
                    "amount": abs(delta_amount),
                    "drift_pct": drift_pct,
                    "note": note,
                }
            )

    if total_value > ZERO:
        for asset_id, name, val in holding_values:
            holding_pct = _q2((val / total_value) * HUNDRED)
            if holding_pct > concentration_threshold_pct:
                warnings.append(
                    {
                        "scope": "holding",
                        "asset_id": asset_id,
                        "name": name,
                        "pct": holding_pct,
                        "threshold_pct": _q2(concentration_threshold_pct),
                        "message": (
                            f"Holding '{name}' represents {holding_pct}% of portfolio "
                            f"(above {concentration_threshold_pct}% threshold)."
                        ),
                    }
                )

    return {
        "total_portfolio_value": total_value,
        "total_target_pct": _q2(total_target_pct),
        "concentration_threshold_pct": _q2(concentration_threshold_pct),
        "rows": rows,
        "concentration_warnings": warnings,
        "rebalancing_scenarios": rebalancing_scenarios,
        "disclaimer": (
            "Educational rebalancing scenario only — not personalized investment advice."
        ),
    }


def get_allocation_drift_report(db: Session, user_id: str) -> dict[str, Any]:
    assets = db.query(Asset).filter(Asset.user_id == user_id).all()
    targets = (
        db.query(AllocationTarget)
        .filter(AllocationTarget.user_id == user_id)
        .order_by(AllocationTarget.asset_class.asc())
        .all()
    )
    return compute_allocation_drift(assets, targets)
