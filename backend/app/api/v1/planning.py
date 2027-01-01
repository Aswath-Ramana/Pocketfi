"""Financial planning API: target allocations, drift analysis, and loan prepayment simulator."""

from __future__ import annotations

from decimal import Decimal
from typing import Any, List, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.services.financial_engine.allocation_service import (
    get_allocation_drift_report,
    upsert_allocation_targets,
)
from app.services.financial_engine.loan_prepayment_service import (
    simulate_loan_prepayment,
)

router = APIRouter(prefix="/planning", tags=["Financial Planning"])


class AllocationTargetItem(BaseModel):
    asset_class: str = Field(..., min_length=1, max_length=64)
    target_pct: Decimal = Field(..., ge=Decimal("0"), le=Decimal("100"))


class AllocationTargetsUpdateRequest(BaseModel):
    targets: List[AllocationTargetItem] = Field(default_factory=list)


class LoanPrepaymentRequest(BaseModel):
    principal: Decimal = Field(..., gt=Decimal("0"))
    annual_rate_pct: Decimal = Field(..., ge=Decimal("0"), le=Decimal("60"))
    tenure_months: int = Field(..., ge=1, le=600)
    one_time_prepayment: Decimal = Field(default=Decimal("0"), ge=Decimal("0"))
    one_time_month: int = Field(default=1, ge=1, le=600)
    extra_monthly_payment: Decimal = Field(default=Decimal("0"), ge=Decimal("0"))
    mode: Literal["reduce_tenure", "reduce_emi"] = "reduce_tenure"
    foreclosure_fee_pct: Decimal = Field(default=Decimal("0"), ge=Decimal("0"), le=Decimal("15"))


def _serialize_decimals(obj: Any) -> Any:
    if isinstance(obj, Decimal):
        return float(obj)
    if isinstance(obj, dict):
        return {k: _serialize_decimals(v) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_serialize_decimals(v) for v in obj]
    return obj


@router.get("/allocation-targets")
def get_allocation_targets(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    report = get_allocation_drift_report(db, current_user["user_id"])
    return _serialize_decimals(report)


@router.put("/allocation-targets")
def update_allocation_targets(
    payload: AllocationTargetsUpdateRequest,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    try:
        upsert_allocation_targets(
            db,
            user_id,
            [item.model_dump() for item in payload.targets],
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    report = get_allocation_drift_report(db, user_id)
    return _serialize_decimals(report)


@router.post("/loan-prepayment")
def run_loan_prepayment_simulation(
    payload: LoanPrepaymentRequest,
    current_user: dict = Depends(get_current_user),
):
    try:
        result = simulate_loan_prepayment(
            principal=payload.principal,
            annual_rate_pct=payload.annual_rate_pct,
            tenure_months=payload.tenure_months,
            one_time_prepayment=payload.one_time_prepayment,
            one_time_month=payload.one_time_month,
            extra_monthly_payment=payload.extra_monthly_payment,
            mode=payload.mode,
            foreclosure_fee_pct=payload.foreclosure_fee_pct,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _serialize_decimals(result)
