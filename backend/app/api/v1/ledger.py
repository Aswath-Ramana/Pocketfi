from datetime import date
from typing import Any, Dict, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.schemas.finance import TransactionCreate, TransactionResponse
from app.services.ledger_audit_service import get_audit_trail, reconcile_user_balances
from app.services.ledger_balance_service import (
    _TxBalanceSnapshot,
    _apply_balance_delta,
    _require_owned_account,
    _resolve_ledger_range,
    _snapshot_tx_balance,
    _stored_raw_sms,
    create_ledger_transaction,
    delete_ledger_transaction,
    query_paginated_transactions_with_summary,
    update_ledger_transaction,
)
from app.services.proposal_service import (
    apply_ledger_proposal,
    create_ledger_proposal,
    get_ledger_proposal,
    serialize_proposal,
)

router = APIRouter(prefix="/ledger", tags=["Transactions Ledger"])

_today = date.today()


class LedgerProposalCreate(BaseModel):
    proposal_type: str = "transaction_recategorize"
    transaction_id: str
    changes: Dict[str, Any] = Field(default_factory=dict)
    reason: str = ""
    source: str = "arthur"


class LedgerProposalApply(BaseModel):
    idempotency_key: str | None = None


@router.get("/transactions")
def list_transactions(
    category: Optional[str] = None,
    subcategory: Optional[str] = None,
    account_id: Optional[str] = None,
    trans_type: Optional[str] = None,
    month: int = Query(_today.month, ge=1, le=12),
    year: int = Query(_today.year, ge=2000, le=2100),
    period: Optional[str] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    sort: str = Query("date_desc"),
    page: int = Query(1, ge=1),
    limit: int = Query(10, ge=1, le=1000),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return query_paginated_transactions_with_summary(
        db,
        current_user["user_id"],
        category=category,
        subcategory=subcategory,
        account_id=account_id,
        trans_type=trans_type,
        month=month,
        year=year,
        period=period,
        start_date=start_date,
        end_date=end_date,
        sort=sort,
        page=page,
        limit=limit,
    )


@router.post("/transactions", response_model=TransactionResponse)
def create_transaction(
    payload: TransactionCreate,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return create_ledger_transaction(db, current_user["user_id"], payload)


@router.put("/transactions/{id}")
def update_transaction(
    id: str,
    payload: Dict[str, Any] = Body(...),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    update_ledger_transaction(db, current_user["user_id"], id, payload)
    return {"message": "Transaction updated successfully", "status": "success"}


@router.delete("/transactions/{id}")
def delete_transaction(
    id: str,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    delete_ledger_transaction(db, current_user["user_id"], id)
    return {"message": "Transaction deleted", "status": "success"}


@router.post("/reconcile")
def run_ledger_reconciliation(
    payload: Dict[str, Any] = Body(default={}),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Reconcile user balances against the underlying transactions.
    Optionally pass {"account_id": "...", "auto_fix": true/false}.
    """
    return reconcile_user_balances(
        db=db,
        user_id=current_user["user_id"],
        account_id=payload.get("account_id"),
        auto_fix=bool(payload.get("auto_fix", False)),
        actor="user",
        source="reconciliation_endpoint",
    )


@router.post("/proposals")
def create_proposal(
    payload: LedgerProposalCreate,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create a PROPOSED ledger mutation — no write until user confirms via /apply."""
    op = create_ledger_proposal(
        db,
        user_id=current_user["user_id"],
        proposal_type=payload.proposal_type,
        transaction_id=payload.transaction_id,
        changes=payload.changes,
        reason=payload.reason,
        source=payload.source,
    )
    db.commit()
    db.refresh(op)
    return serialize_proposal(op)


@router.get("/proposals/{proposal_id}")
def get_proposal(
    proposal_id: str,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    op = get_ledger_proposal(db, current_user["user_id"], proposal_id)
    if not op:
        raise HTTPException(status_code=404, detail="Proposal not found.")
    return serialize_proposal(op)


@router.post("/proposals/{proposal_id}/apply")
def apply_proposal(
    proposal_id: str,
    payload: LedgerProposalApply = Body(default=LedgerProposalApply()),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Authenticated command — applies proposal through ledger service with audit trail."""
    return apply_ledger_proposal(
        db,
        user_id=current_user["user_id"],
        proposal_id=proposal_id,
        idempotency_key=payload.idempotency_key,
    )


@router.get("/audit-trail")
def list_audit_trail(
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List paginated audit events for the authenticated user."""
    return get_audit_trail(
        db=db,
        user_id=current_user["user_id"],
        entity_type=entity_type,
        entity_id=entity_id,
        limit=limit,
        offset=offset,
    )
