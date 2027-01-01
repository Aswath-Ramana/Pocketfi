from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.entitlements import (
    earned_access_snapshot,
    has_feature,
    require_feature,
    try_consume_earned_monte_carlo,
)
from app.core.security import get_current_user
from app.schemas.finance import MonteCarloFireRequest, MonteCarloFireResponse, MonteCarloLoanInput
from app.services.financial_engine.live_fire_service import MODEL_VERSION, build_live_fire_inputs
from app.services.monte_carlo_fire_service import run_monte_carlo_fire

router = APIRouter(prefix="/fire", tags=["FIRE Simulator"])


class MonteCarloFireRequestV2(MonteCarloFireRequest):
    use_live_data: bool = False


class MonteCarloFireResponseV2(MonteCarloFireResponse):
    model_version: str = MODEL_VERSION
    used_live_data: bool = False
    live_inputs: Optional[dict[str, Any]] = None


@router.post("/monte-carlo", response_model=MonteCarloFireResponseV2)
def simulate_monte_carlo_fire(
    payload: MonteCarloFireRequestV2,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    if not has_feature(db, user_id, "monte_carlo_fire"):
        if not try_consume_earned_monte_carlo(db, user_id):
            earned = earned_access_snapshot(db, user_id)
            if earned["monte_carlo_weekly"]["unlocked"]:
                require_feature(
                    db,
                    user_id,
                    "monte_carlo_fire",
                    message=(
                        "This week's earned FIRE simulation is used. "
                        "A new one opens next week. Pro runs it on every visit to Goals."
                    ),
                )
            require_feature(db, user_id, "monte_carlo_fire")

    live_inputs: Optional[dict[str, Any]] = None
    effective_payload: MonteCarloFireRequest = payload
    if payload.use_live_data:
        live_inputs = build_live_fire_inputs(db, user_id)
        effective_payload = payload.model_copy(
            update={
                "current_age": live_inputs["current_age"],
                "target_retirement_age": live_inputs["target_retirement_age"],
                "current_annual_expense": live_inputs["current_annual_expense"],
                "current_portfolio_value": live_inputs["current_portfolio_value"],
                "monthly_investment": live_inputs["monthly_investment"],
                "monthly_income": live_inputs["monthly_income"],
                "monthly_living_ex_emi": live_inputs["monthly_living_ex_emi"],
                "loans": [MonteCarloLoanInput(**loan) for loan in live_inputs["loans"]],
            }
        )

    try:
        result = run_monte_carlo_fire(effective_payload)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return MonteCarloFireResponseV2(
        **result.model_dump(),
        model_version=MODEL_VERSION,
        used_live_data=bool(payload.use_live_data),
        live_inputs=live_inputs,
    )
