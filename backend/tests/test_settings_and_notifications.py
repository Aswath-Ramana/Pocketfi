"""Tests for Step 1 (Settings Quick Wins) & Step 2 (Notifications Preferences)."""

from __future__ import annotations

import io
import uuid
import zipfile
from decimal import Decimal

from app.core.password import hash_password, verify_password
from app.core.security import create_access_token
from app.models.finance import Account, Transaction
from app.models.user import Profile, UserNotificationPreference
from app.services.erasure_service import REGISTERED_ERASURE_TABLES, erase_user_data
from app.services.reminder_digest_service import make_dedupe_key


def _make_user_with_password(db, password: str = "OldPass123!") -> tuple[Profile, dict]:
    uid = f"usr_set_{uuid.uuid4().hex[:10]}"
    email = f"{uid}@pocketfi.test"
    prof = Profile(
        user_id=uid,
        email=email,
        name="Settings Test User",
        password_hash=hash_password(password),
        plan_tier="pro",
        token_version=1,
    )
    db.add(prof)
    db.commit()
    db.refresh(prof)
    token = create_access_token({"sub": uid, "email": email, "tv": 1})
    return prof, {"Authorization": f"Bearer {token}"}


def test_change_password_and_logout_all(api_client, db):
    prof, old_headers = _make_user_with_password(db, "OldPass123!")

    # Reject wrong current password
    r_bad = api_client.post(
        "/api/v1/auth/change-password",
        headers=old_headers,
        json={"current_password": "Wrong!", "new_password": "NewPassword99!", "confirm_password": "NewPassword99!"},
    )
    assert r_bad.status_code == 400

    # Succeed with valid current password
    r_ok = api_client.post(
        "/api/v1/auth/change-password",
        headers=old_headers,
        json={"current_password": "OldPass123!", "new_password": "NewPassword99!", "confirm_password": "NewPassword99!"},
    )
    assert r_ok.status_code == 200
    body = r_ok.json()
    assert body["token_version"] == 2
    new_token = body["access_token"]

    db.refresh(prof)
    assert verify_password("NewPassword99!", prof.password_hash)
    assert prof.password_hash.startswith("pbkdf2_sha256$600000$")

    # Old JWT is invalidated by token_version bump
    r_old = api_client.get("/api/v1/settings/notifications", headers=old_headers)
    assert r_old.status_code == 401

    # New JWT works
    new_headers = {"Authorization": f"Bearer {new_token}"}
    r_new = api_client.get("/api/v1/settings/notifications", headers=new_headers)
    assert r_new.status_code == 200

    # Logout all devices invalidates the new JWT too (include Origin for CSRF cookie check)
    r_all = api_client.post("/api/v1/auth/logout-all", headers={**new_headers, "Origin": "http://localhost:3000"})
    assert r_all.status_code == 200
    r_after = api_client.get("/api/v1/settings/notifications", headers=new_headers)
    assert r_after.status_code == 401


def test_export_csv_zip_sanitizes_formulas_and_isolates_tenant(api_client, db):
    u1, h1 = _make_user_with_password(db)
    u2, _ = _make_user_with_password(db)

    acc1 = Account(user_id=u1.user_id, name="=SUM(A1:A2)", type="bank", balance=Decimal("1000"))
    acc2 = Account(user_id=u2.user_id, name="Secret Other User Account", type="bank", balance=Decimal("9999"))
    db.add_all([acc1, acc2])
    db.flush()

    tx1 = Transaction(
        user_id=u1.user_id,
        account_id=acc1.id,
        amount=Decimal("250"),
        type="expense",
        category="Food",
        merchant="=cmd|'/C calc'!A0",
    )
    db.add(tx1)
    db.commit()

    resp = api_client.get("/api/v1/privacy/export-csv", headers=h1)
    assert resp.status_code == 200
    assert resp.headers["content-type"] == "application/zip"

    with zipfile.ZipFile(io.BytesIO(resp.content)) as zf:
        names = set(zf.namelist())
        assert {"accounts.csv", "transactions.csv", "assets.csv", "liabilities.csv", "budgets.csv", "goals.csv"}.issubset(names)
        acc_csv = zf.read("accounts.csv").decode("utf-8")
        tx_csv = zf.read("transactions.csv").decode("utf-8")
        assert "'=SUM(A1:A2)" in acc_csv
        assert "Secret Other User Account" not in acc_csv
        assert "'=cmd|" in tx_csv


def test_reset_financial_data_preserves_profile_and_isolates_users(api_client, db):
    u1, h1 = _make_user_with_password(db, "ResetMe123!")
    u2, _ = _make_user_with_password(db, "KeepMe123!")

    acc1 = Account(user_id=u1.user_id, name="U1 Bank", type="bank", balance=Decimal("500"))
    acc2 = Account(user_id=u2.user_id, name="U2 Bank", type="bank", balance=Decimal("800"))
    db.add_all([acc1, acc2])
    db.commit()

    # Wrong confirmation word
    r_bad_word = api_client.post("/api/v1/privacy/reset-data", headers=h1, json={"confirmation": "NOPE", "password": "ResetMe123!"})
    assert r_bad_word.status_code == 400

    # Wrong password
    r_bad_pw = api_client.post("/api/v1/privacy/reset-data", headers=h1, json={"confirmation": "RESET", "password": "wrong"})
    assert r_bad_pw.status_code == 403

    # Valid reset
    r_ok = api_client.post("/api/v1/privacy/reset-data", headers=h1, json={"confirmation": "RESET", "password": "ResetMe123!"})
    assert r_ok.status_code == 200
    assert r_ok.json()["status"] == "reset"

    # U1 accounts wiped, U1 profile & plan_tier preserved, U2 accounts untouched
    assert db.query(Account).filter(Account.user_id == u1.user_id).count() == 0
    assert db.query(Account).filter(Account.user_id == u2.user_id).count() == 1
    db.refresh(u1)
    assert u1.plan_tier == "pro"


def test_notifications_preferences_defaults_patch_and_dpdp_erasure(api_client, db):
    assert "user_notification_preferences" in REGISTERED_ERASURE_TABLES
    u1, h1 = _make_user_with_password(db)

    # Defaults returned when no row exists
    r_get = api_client.get("/api/v1/settings/notifications", headers=h1)
    assert r_get.status_code == 200
    defaults = r_get.json()
    assert defaults["remind_bills_due"] is True
    assert defaults["email_weekly_summary"] is False

    # Partial update persists
    r_patch = api_client.patch(
        "/api/v1/settings/notifications",
        headers=h1,
        json={"email_weekly_summary": True, "remind_bills_due": False},
    )
    assert r_patch.status_code == 200
    updated = r_patch.json()
    assert updated["email_weekly_summary"] is True
    assert updated["remind_bills_due"] is False
    assert updated["remind_budget_alerts"] is True

    # Dedupe key format
    assert make_dedupe_key("u1", "bills_due", "2027-01-02") == "u1:bills_due:2027-01-02"

    # DPDP erasure deletes user_notification_preferences row
    uid, uemail = u1.user_id, u1.email
    counts = erase_user_data(db, uid, uemail)
    db.commit()
    assert counts["user_notification_preferences"] == 1
    assert db.query(UserNotificationPreference).filter(UserNotificationPreference.user_id == uid).count() == 0
