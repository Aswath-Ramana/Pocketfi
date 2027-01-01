"""Build reproducible Monte Carlo FIRE inputs from real PocketFi user data."""

from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from sqlalchemy.orm import Session

from app.models.finance import Asset, Goal, Liability
from app.schemas.finance import MonteCarloLoanInput
from app.services.user_financial_metrics import load_user_financial_inputs

MODEL_VERSION = "fire-live-v1.0"
TWO_DP = Decimal("0.01")
ZERO = Decimal("0.00")
HUNDRED = Decimal("100.00")


def _q2(val: Decimal) -> Decimal:
    return val.quantize(TWO_DP, rounding=ROUND_HALF_UP)


def build_live_fire_inputs(db: Session, user_id: str) -> dict[str, Any]:
    """Read real PocketFi investments, monthly contributions, liabilities, and allocation."""
    metrics = load_user_financial_inputs(db, user_id)
    assets = db.query(Asset).filter(Asset.user_id == user_id).all()
    liabilities = db.query(Liability).filter(Liability.user_id == user_id).all()
    goals = db.query(Goal).filter(Goal.user_id == user_id).all()

    total_investments = ZERO
    allocation_by_class: dict[str, Decimal] = {}
    for asset in assets:
        val = _q2(max(ZERO, Decimal(str(asset.current_value or 0))))
        if val <= ZERO:
            continue
        cls = (asset.asset_class or "other").strip().lower()
        allocation_by_class[cls] = allocation_by_class.get(cls, ZERO) + val
        total_investments += val

    allocation_pct: dict[str, float] = {}
    if total_investments > ZERO:
        for cls, val in sorted(allocation_by_class.items()):
            allocation_pct[cls] = float(_q2(val * HUNDRED / total_investments))

    goal_sips = sum(
        (_q2(max(ZERO, Decimal(str(g.monthly_sip or 0)))) for g in goals),
        ZERO,
    )
    monthly_surplus = _q2(max(ZERO, Decimal(str(metrics.get("monthly_surplus", 0) or 0))))
    monthly_investment = goal_sips if goal_sips > ZERO else monthly_surplus

    monthly_outflows = _q2(max(ZERO, Decimal(str(metrics.get("monthly_outflows", 0) or 0))))
    monthly_inflows = _q2(max(ZERO, Decimal(str(metrics.get("monthly_inflows", 0) or 0))))
    liquid_assets = _q2(max(ZERO, Decimal(str(metrics.get("liquid_assets", 0) or 0))))

    loan_inputs: list[MonteCarloLoanInput] = []
    total_monthly_emi = ZERO
    total_liability_balance = ZERO
    for liab in liabilities:
        outstanding = _q2(max(ZERO, Decimal(str(liab.outstanding_amount or 0))))
        emi = _q2(max(ZERO, Decimal(str(liab.emi_amount or 0))))
        rate = _q2(max(ZERO, Decimal(str(liab.interest_rate or 0))))
        if outstanding <= ZERO:
            continue
        total_liability_balance += outstanding
        total_monthly_emi += emi
        loan_inputs.append(
            MonteCarloLoanInput(
                name=liab.name or liab.liability_type or "Loan",
                outstanding_amount=float(outstanding),
                interest_rate=float(rate),
                emi_amount=float(emi),
                months_remaining=int(liab.tenure_months or 0),
            )
        )

    current_portfolio = _q2(total_investments + liquid_assets)
    annual_expense = _q2((monthly_outflows + total_monthly_emi) * Decimal("12"))
    current_age = int(metrics.get("current_age", 30))
    target_retirement_age = max(current_age + 1, int(metrics.get("retire_age", 60)))

    return {
        "model_version": MODEL_VERSION,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "current_age": current_age,
        "target_retirement_age": target_retirement_age,
        "current_portfolio_value": float(current_portfolio),
        "total_investments": float(_q2(total_investments)),
        "liquid_assets": float(liquid_assets),
        "total_liabilities": float(_q2(total_liability_balance)),
        "monthly_investment": float(_q2(monthly_investment)),
        "monthly_income": float(monthly_inflows),
        "monthly_living_ex_emi": float(monthly_outflows),
        "monthly_emi_total": float(_q2(total_monthly_emi)),
        "current_annual_expense": float(annual_expense),
        "allocation_pct": allocation_pct,
        "loans": [loan.model_dump() for loan in loan_inputs],
    }
