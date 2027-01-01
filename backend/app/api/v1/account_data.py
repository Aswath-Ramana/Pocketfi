import json
from datetime import datetime

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.core.entitlements import consume_usage_quota
from app.models.finance import (
    Account,
    Asset,
    Budget,
    BudgetRule,
    CustomCategory,
    Goal,
    Liability,
    Notification,
    RecurringEntry,
    TaxonomyOverride,
    Transaction,
    NetWorthSnapshot,
    UsageCounter,
)
from app.models.user import Profile, SupportTicket, UserSubscription

router = APIRouter(prefix="/account", tags=["Account Data"])


@router.get("/export")
def export_account_data(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    consume_usage_quota(db, user_id, "data_exports_per_month")

    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    exported_at = datetime.utcnow().isoformat() + "Z"
    profile_obj = {
        "user_id": profile.user_id if profile else user_id,
        "email": profile.email if profile else None,
        "name": profile.name if profile else None,
        "monthly_take_home": float(profile.monthly_take_home) if (profile and profile.monthly_take_home is not None) else None,
        "planned_retirement_age": profile.planned_retirement_age if profile else None,
    }
    accounts_list = [
        {
            "id": str(a.id),
            "name": a.name,
            "type": a.type,
            "balance": float(a.balance or 0),
            "currency": a.currency,
        }
        for a in db.query(Account).filter(Account.user_id == user_id).all()
    ]
    assets_list = [
        {
            "id": str(a.id),
            "name": a.name,
            "asset_class": a.asset_class,
            "current_value": float(a.current_value or 0),
        }
        for a in db.query(Asset).filter(Asset.user_id == user_id).all()
    ]
    liabilities_list = [
        {
            "id": str(l.id),
            "name": l.name,
            "liability_type": l.liability_type,
            "outstanding_amount": float(l.outstanding_amount or 0),
        }
        for l in db.query(Liability).filter(Liability.user_id == user_id).all()
    ]
    goals_list = [
        {
            "id": str(g.id),
            "title": g.title,
            "target_amount": float(g.target_amount or 0),
            "current_amount": float(g.current_amount or 0),
            "target_year": int(g.target_year),
        }
        for g in db.query(Goal).filter(Goal.user_id == user_id).all()
    ]
    budgets_list = [
        {
            "id": str(b.id),
            "category": b.category,
            "allocated_amount": float(b.allocated_amount or 0),
        }
        for b in db.query(Budget).filter(Budget.user_id == user_id).all()
    ]

    def _stream_export():
        yield "{\n"
        yield f'  "exported_at": {json.dumps(exported_at)},\n'
        yield f'  "profile": {json.dumps(profile_obj)},\n'
        yield f'  "accounts": {json.dumps(accounts_list)},\n'
        yield '  "transactions": ['
        first = True
        tx_query = (
            db.query(Transaction)
            .filter(Transaction.user_id == user_id)
            .order_by(Transaction.transaction_date.desc())
            .yield_per(500)
        )
        for t in tx_query:
            item = {
                "id": str(t.id),
                "amount": float(t.amount or 0),
                "type": t.type,
                "category": t.category,
                "subcategory": t.subcategory,
                "merchant": t.merchant,
                "transaction_date": t.transaction_date.isoformat() if t.transaction_date else None,
            }
            prefix = "\n    " if first else ",\n    "
            first = False
            yield prefix + json.dumps(item)
        yield ("\n  ],\n" if not first else "],\n")
        yield f'  "assets": {json.dumps(assets_list)},\n'
        yield f'  "liabilities": {json.dumps(liabilities_list)},\n'
        yield f'  "goals": {json.dumps(goals_list)},\n'
        yield f'  "budgets": {json.dumps(budgets_list)}\n'
        yield "}\n"

    return StreamingResponse(
        _stream_export(),
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="pocketfi-export.json"'},
    )
