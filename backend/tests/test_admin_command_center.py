"""Tests for Admin Operations Command Center RBAC, promo validation, and audit logging."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.core.security import create_access_token
from app.models.admin_ops import AdminAuditLog, OrgExpense, PromoCode
from app.models.user import Profile
from app.services.promo_service import validate_and_calculate_promo


def _make_user(db, *, is_admin: bool = False) -> tuple[str, dict]:
    uid = f"usr_admtest_{uuid.uuid4().hex[:10]}"
    email = f"{uid}@pocketfi.test"
    prof = Profile(
        user_id=uid,
        email=email,
        name="Test Admin" if is_admin else "Regular User",
        is_admin=is_admin,
        plan_tier="free",
        token_version=1,
    )
    db.add(prof)
    db.commit()
    token = create_access_token({"sub": uid, "email": email, "tv": 1})
    return uid, {"Authorization": f"Bearer {token}"}


@pytest.mark.parametrize(
    "method,path",
    [
        ("GET", "/api/v1/admin/executive-summary"),
        ("GET", "/api/v1/admin/users"),
        ("GET", "/api/v1/admin/users/fake_id/activity"),
        ("PATCH", "/api/v1/admin/users/fake_id/flags"),
        ("POST", "/api/v1/admin/users/fake_id/reset-ai-quota"),
        ("PATCH", "/api/v1/admin/users/fake_id/status"),
        ("GET", "/api/v1/admin/ai-usage"),
        ("POST", "/api/v1/admin/ai/test-provider"),
        ("GET", "/api/v1/admin/spendings"),
        ("POST", "/api/v1/admin/spendings"),
        ("GET", "/api/v1/admin/spendings/gcp-status"),
        ("POST", "/api/v1/admin/spendings/sync-gcp"),
        ("GET", "/api/v1/admin/promos"),
        ("POST", "/api/v1/admin/promos"),
        ("GET", "/api/v1/admin/payments/export.csv"),
        ("GET", "/api/v1/admin/support"),
        ("GET", "/api/v1/admin/system-health"),
        ("GET", "/api/v1/admin/audit-logs"),
        ("GET", "/api/v1/admin/feature-flags"),
        ("PATCH", "/api/v1/admin/feature-flags/maintenance_banner"),
        ("GET", "/api/v1/admin/billing/overview"),
        ("GET", "/api/v1/admin/billing/payments"),
        ("GET", "/api/v1/admin/billing/users"),
        ("GET", "/api/v1/admin/billing/pricing"),
    ],
)
def test_non_admin_blocked_on_all_admin_routes(api_client, db, method, path):
    _, headers = _make_user(db, is_admin=False)
    resp = api_client.request(method, path, headers=headers, json={} if method in ("POST", "PATCH", "PUT") else None)
    assert resp.status_code == 403, f"Expected 403 for {method} {path}, got {resp.status_code}"


def test_promo_validation_percent_flat_and_guards(db):
    now = datetime.now(timezone.utc)
    code_pct = f"PCT{uuid.uuid4().hex[:6].upper()}"
    code_flat = f"FLAT{uuid.uuid4().hex[:6].upper()}"
    code_exp = f"EXP{uuid.uuid4().hex[:6].upper()}"

    db.add_all([
        PromoCode(
            code=code_pct,
            discount_type="percent",
            discount_value=20,
            max_redemptions=10,
            redeemed_count=0,
            applicable_plans='["pro_annual"]',
            creator_tag="creator_a",
            is_active=True,
        ),
        PromoCode(
            code=code_flat,
            discount_type="flat",
            discount_value=200,
            max_redemptions=1,
            redeemed_count=0,
            is_active=True,
        ),
        PromoCode(
            code=code_exp,
            discount_type="percent",
            discount_value=50,
            expires_at=now - timedelta(days=1),
            is_active=True,
        ),
    ])
    db.commit()

    # Percent off on matching plan
    res = validate_and_calculate_promo(db, code=code_pct, plan_id="pro_annual", list_price_inr=499)
    assert res["discount_inr"] == 99.8
    assert res["final_amount_inr"] == 399.2

    # Wrong plan rejected
    with pytest.raises(ValueError, match="does not apply"):
        validate_and_calculate_promo(db, code=code_pct, plan_id="pro_monthly", list_price_inr=49)

    # Flat off capped at list price
    res_flat = validate_and_calculate_promo(db, code=code_flat, plan_id="pro_monthly", list_price_inr=49)
    assert res_flat["discount_inr"] == 49.0
    assert res_flat["final_amount_inr"] == 0.0

    # Expired rejected
    with pytest.raises(ValueError, match="expired"):
        validate_and_calculate_promo(db, code=code_exp, plan_id="pro_annual", list_price_inr=499)


def test_admin_mutations_write_audit_logs(api_client, db):
    admin_id, headers = _make_user(db, is_admin=True)
    target_id, _ = _make_user(db, is_admin=False)

    # Executive summary & system health work for admin
    r_exec = api_client.get("/api/v1/admin/executive-summary", headers=headers)
    assert r_exec.status_code == 200
    assert "kpis" in r_exec.json()

    r_health = api_client.get("/api/v1/admin/system-health", headers=headers)
    assert r_health.status_code == 200
    assert "services" in r_health.json()

    r_ai = api_client.get("/api/v1/admin/ai-usage", headers=headers)
    assert r_ai.status_code == 200

    r_sup = api_client.get("/api/v1/admin/support", headers=headers)
    assert r_sup.status_code == 200

    # User activity returns counts only
    r_act = api_client.get(f"/api/v1/admin/users/{target_id}/activity", headers=headers)
    assert r_act.status_code == 200
    body = r_act.json()
    assert "counts" in body
    assert "transactions" in body["counts"]
    assert "raw_transactions" not in body

    # Create spending -> audit log
    r_sp = api_client.post(
        "/api/v1/admin/spendings",
        headers=headers,
        json={"month_key": "2027-01", "category": "GCP", "vendor": "Cloud Run", "amount_inr": 1500},
    )
    assert r_sp.status_code == 200
    expense_id = r_sp.json()["expense"]["id"]

    # Create promo -> audit log
    code = f"LAUNCH{uuid.uuid4().hex[:4].upper()}"
    r_pr = api_client.post(
        "/api/v1/admin/promos",
        headers=headers,
        json={"code": code, "discount_type": "percent", "discount_value": 25, "creator_tag": "yt_test"},
    )
    assert r_pr.status_code == 200
    promo_id = r_pr.json()["promo"]["id"]

    # Toggle feature flag -> audit log
    r_ff = api_client.patch(
        "/api/v1/admin/feature-flags/maintenance_banner",
        headers=headers,
        json={"enabled": True, "value_text": "Scheduled update at 2am IST"},
    )
    assert r_ff.status_code == 200

    # Audit log viewer includes all 3 mutations
    r_logs = api_client.get("/api/v1/admin/audit-logs", headers=headers)
    assert r_logs.status_code == 200
    actions = {row["action"] for row in r_logs.json()["logs"] if row["admin_id"] == admin_id}
    assert {"SPENDING_CREATE", "PROMO_CREATE", "FEATURE_FLAG_TOGGLE"}.issubset(actions)

    # Cleanup
    db.query(PromoCode).filter(PromoCode.id == promo_id).delete()
    db.query(OrgExpense).filter(OrgExpense.id == expense_id).delete()
    db.query(AdminAuditLog).filter(AdminAuditLog.admin_id == admin_id).delete()
    db.commit()


def test_groq_rate_limit_header_capture():
    from app.services.llm.groq_provider import get_latest_groq_rate_limits, record_groq_rate_limits
    from app.services.admin_billing_service import estimate_token_cost_inr

    snap = record_groq_rate_limits(
        {
            "x-ratelimit-limit-requests": "1000",
            "x-ratelimit-remaining-requests": "997",
            "x-ratelimit-reset-requests": "2m5s",
            "x-ratelimit-limit-tokens": "200000",
            "x-ratelimit-remaining-tokens": "195400",
            "x-ratelimit-reset-tokens": "10s",
        },
        model="openai/gpt-oss-120b",
    )
    assert snap["remaining_requests"] == 997
    assert snap["limit_tokens"] == 200000
    assert get_latest_groq_rate_limits()["reset_requests"] == "2m5s"

    # Per-model pricing (1M prompt + 0 completion for gpt-oss-120b = ₹12.6)
    assert estimate_token_cost_inr(1_000_000, model="openai/gpt-oss-120b", prompt_tokens=1_000_000, completion_tokens=0) == 12.6
