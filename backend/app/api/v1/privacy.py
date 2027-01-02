"""Privacy & Data Portability endpoints: ZIP CSV export & Reset Financial Data."""

from __future__ import annotations

import csv
import io
import zipfile
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.password import verify_password
from app.core.security import get_current_user
from app.models.finance import Account, Asset, Budget, Goal, Liability, Transaction
from app.models.user import Profile

router = APIRouter(prefix="/privacy", tags=["Privacy & Data"])

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def sanitize_csv_cell(value: Any) -> str:
    """Neutralize leading spreadsheet formula characters (CSV injection guard)."""
    if value is None:
        return ""
    s = str(value)
    if s and s[0] in _FORMULA_PREFIXES:
        return f"'{s}"
    return s


def _make_csv_bytes(headers: list[str], rows: list[list[Any]]) -> bytes:
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    for row in rows:
        writer.writerow([sanitize_csv_cell(c) for c in row])
    return buf.getvalue().encode("utf-8")


@router.get("/export-csv")
def export_csv_zip(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Stream a ZIP containing sanitized CSVs scoped strictly to current_user."""
    user_id = current_user["user_id"]

    accounts = db.query(Account).filter(Account.user_id == user_id).all()
    txns = (
        db.query(Transaction)
        .filter(Transaction.user_id == user_id)
        .order_by(Transaction.transaction_date.desc())
        .all()
    )
    assets = db.query(Asset).filter(Asset.user_id == user_id).all()
    liabilities = db.query(Liability).filter(Liability.user_id == user_id).all()
    budgets = db.query(Budget).filter(Budget.user_id == user_id).all()
    goals = db.query(Goal).filter(Goal.user_id == user_id).all()

    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(
            "accounts.csv",
            _make_csv_bytes(
                ["id", "name", "type", "balance", "currency"],
                [[a.id, a.name, a.type, float(a.balance or 0), a.currency] for a in accounts],
            ),
        )
        zf.writestr(
            "transactions.csv",
            _make_csv_bytes(
                ["id", "date", "type", "amount", "category", "subcategory", "merchant"],
                [
                    [
                        t.id,
                        t.transaction_date.isoformat() if t.transaction_date else "",
                        t.type,
                        float(t.amount or 0),
                        t.category,
                        t.subcategory,
                        t.merchant,
                    ]
                    for t in txns
                ],
            ),
        )
        zf.writestr(
            "assets.csv",
            _make_csv_bytes(
                ["id", "name", "asset_class", "current_value"],
                [[a.id, a.name, a.asset_class, float(a.current_value or 0)] for a in assets],
            ),
        )
        zf.writestr(
            "liabilities.csv",
            _make_csv_bytes(
                ["id", "name", "liability_type", "outstanding_amount"],
                [[l.id, l.name, l.liability_type, float(l.outstanding_amount or 0)] for l in liabilities],
            ),
        )
        zf.writestr(
            "budgets.csv",
            _make_csv_bytes(
                ["id", "category", "allocated_amount"],
                [[b.id, b.category, float(b.allocated_amount or 0)] for b in budgets],
            ),
        )
        zf.writestr(
            "goals.csv",
            _make_csv_bytes(
                ["id", "title", "target_amount", "current_amount", "target_year"],
                [[g.id, g.title, float(g.target_amount or 0), float(g.current_amount or 0), g.target_year] for g in goals],
            ),
        )

    zip_buf.seek(0)
    return StreamingResponse(
        iter([zip_buf.getvalue()]),
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="pocketfi-csv-export.zip"'},
    )


class ResetFinancialDataRequest(BaseModel):
    confirmation: str
    password: str | None = None
    pin: str | None = None


_FINANCIAL_RESET_ORDER: tuple[str, ...] = (
    "transfer_groups",
    "transactions",
    "recurring_entries",
    "budget_rules",
    "custom_categories",
    "taxonomy_overrides",
    "budgets",
    "goal_asset_allocations",
    "allocation_targets",
    "assets",
    "liabilities",
    "goals",
    "import_batches",
    "import_format_templates",
    "import_categorization_rules",
    "import_merchant_rules",
    "portfolio_import_commits",
    "accounts",
    "ledger_audit_events",
    "net_worth_snapshots",
    "notifications",
)


@router.post("/reset-data")
def reset_financial_data(
    payload: ResetFinancialDataRequest,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Wipe all financial records strictly for current_user while preserving account/billing/prefs."""
    if (payload.confirmation or "").strip() != "RESET":
        raise HTTPException(status_code=400, detail="Please type RESET to confirm.")

    user_id = current_user["user_id"]
    profile = db.query(Profile).filter(Profile.user_id == user_id).first()
    if not profile:
        raise HTTPException(status_code=404, detail="User profile not found.")

    # Require password or PIN verification when configured
    verified = False
    if payload.pin and profile.app_pin_enabled and profile.app_pin_hash:
        from app.api.v1.pin_lock import assert_pin_not_locked, record_pin_failure, reset_pin_lockout, verify_pin

        assert_pin_not_locked(db, user_id)
        if verify_pin(payload.pin, profile.app_pin_hash):
            reset_pin_lockout(db, user_id)
            verified = True
        else:
            record_pin_failure(db, user_id)
            raise HTTPException(status_code=403, detail="Incorrect PIN.")
    elif payload.password and profile.password_hash:
        if verify_password(payload.password, profile.password_hash):
            verified = True
        else:
            raise HTTPException(status_code=403, detail="Incorrect password.")
    elif not profile.password_hash and not profile.app_pin_enabled:
        # SSO-only account with no PIN set — RESET typed confirmation is sufficient
        verified = True

    if not verified:
        raise HTTPException(status_code=400, detail="Enter your current password or 4-digit PIN to confirm.")

    deleted: dict[str, int] = {}
    for table_name in _FINANCIAL_RESET_ORDER:
        res = db.execute(
            text(f"DELETE FROM {table_name} WHERE user_id = :uid"),
            {"uid": user_id},
        )
        deleted[table_name] = int(res.rowcount or 0)

    db.commit()
    return {
        "status": "reset",
        "message": "All financial data has been cleared. Your account, subscription, and preferences are preserved.",
        "deleted": deleted,
    }
