"""Billing entitlements, plan upgrades, proration quotes, and webhook signature safety tests."""

from __future__ import annotations

import hashlib
import hmac
import json
import uuid
from datetime import datetime, timedelta

import pytest
from fastapi import HTTPException

from app.core.config import settings
from app.core.entitlements import (
    check_numeric_limit,
    consume_usage_quota,
    get_plan_tier,
    has_feature,
    require_feature,
)
from app.models.user import UserSubscription
from app.services.billing_service import (
    PRICING_PLANS,
    WEALTH_PLANS,
    activate_subscription_from_plan,
    create_pending_payment,
    quote_plan_change,
)
from tests.conftest import create_test_profile


def test_free_tier_limits_and_feature_gates(db):
    """Free users must be blocked from Pro features and capped at Free numeric/usage limits."""
    profile = create_test_profile(db)
    assert get_plan_tier(db, profile.user_id) == "free"
    assert not has_feature(db, profile.user_id, "monte_carlo_fire")
    assert not has_feature(db, profile.user_id, "arthur_pro_scenarios")

    with pytest.raises(HTTPException) as exc_info:
        require_feature(db, profile.user_id, "monte_carlo_fire")
    assert exc_info.value.status_code == 402

    # Free goal cap is 2
    check_numeric_limit(db, profile.user_id, "goals", 1)
    with pytest.raises(HTTPException) as cap_exc:
        check_numeric_limit(db, profile.user_id, "goals", 2)
    assert cap_exc.value.status_code == 402

    # Free data export cap is 1/month
    consume_usage_quota(db, profile.user_id, "data_exports_per_month")
    with pytest.raises(HTTPException) as quota_exc:
        consume_usage_quota(db, profile.user_id, "data_exports_per_month")
    assert quota_exc.value.status_code == 402


def test_pro_activation_unlocks_features_and_lifts_caps(db):
    """Activating a Pro plan must sync entitlements, unlock features, and remove numeric caps."""
    profile = create_test_profile(db)
    pro_annual = next(p for p in PRICING_PLANS if p["id"] == "pro_annual")

    sub = activate_subscription_from_plan(
        db,
        profile.user_id,
        pro_annual,
        provider="razorpay",
        provider_payment_id="pay_test_pro_123",
    )
    assert sub.plan_tier == "pro"
    assert sub.status == "active"
    assert get_plan_tier(db, profile.user_id) == "pro"
    assert has_feature(db, profile.user_id, "monte_carlo_fire")
    assert has_feature(db, profile.user_id, "arthur_pro_scenarios")

    # Unlimited goals and exports on Pro
    check_numeric_limit(db, profile.user_id, "goals", 50)
    for _ in range(5):
        consume_usage_quota(db, profile.user_id, "data_exports_per_month")


def test_plan_change_proration_quote():
    """Upgrading mid-cycle from wealth_monthly to pro_annual must credit remaining days."""
    now = datetime(2026, 10, 1, 12, 0, 0)
    sub = UserSubscription(
        user_id="quote_user",
        plan_tier="wealth",
        billing_cycle="monthly",
        status="active",
        current_period_start=now - timedelta(days=15),
        current_period_end=now + timedelta(days=15),
    )
    target = next(p for p in PRICING_PLANS if p["id"] == "pro_annual")
    quote = quote_plan_change(sub, target, now=now)

    assert quote["plan_id"] == "pro_annual"
    assert quote["remaining_days"] == 15
    # wealth_monthly is 99 INR over 30 days -> 49.50 INR credit
    assert quote["credit_inr"] == 49.5
    assert quote["amount_due_inr"] == round(target["price_inr"] - 49.5, 2)


def test_webhook_rejects_bad_signature_and_mismatched_amount(db, api_client):
    """Webhook must reject tampered signatures (400) and mismatched paise amounts (400)."""
    settings.RAZORPAY_WEBHOOK_SECRET = "unit-test-webhook-secret"
    profile = create_test_profile(db)
    order_id = f"order_{uuid.uuid4().hex[:12]}"
    payment = create_pending_payment(db, profile.user_id, "pro_monthly", 49, 0)
    payment.razorpay_order_id = order_id
    payment.provider_payment_id = order_id
    db.commit()

    payload_wrong_amount = json.dumps(
        {
            "event": "payment.captured",
            "event_id": f"evt_{uuid.uuid4().hex[:10]}",
            "payload": {
                "payment": {
                    "entity": {
                        "id": f"pay_{uuid.uuid4().hex[:10]}",
                        "order_id": order_id,
                        "amount": 100,  # 1 INR instead of 69 INR (6900 paise)
                        "currency": "INR",
                        "method": "upi",
                    }
                }
            },
        }
    ).encode("utf-8")

    # 1. Invalid signature -> 400
    bad_sig_res = api_client.post(
        "/api/v1/billing/webhook/razorpay",
        content=payload_wrong_amount,
        headers={"content-type": "application/json", "X-Razorpay-Signature": "deadbeef"},
    )
    assert bad_sig_res.status_code == 400

    # 2. Valid signature, wrong amount -> 400 and plan stays free
    good_sig = hmac.new(
        settings.RAZORPAY_WEBHOOK_SECRET.encode("utf-8"),
        payload_wrong_amount,
        hashlib.sha256,
    ).hexdigest()
    mismatch_res = api_client.post(
        "/api/v1/billing/webhook/razorpay",
        content=payload_wrong_amount,
        headers={"content-type": "application/json", "X-Razorpay-Signature": good_sig},
    )
    assert mismatch_res.status_code == 400
    assert get_plan_tier(db, profile.user_id) == "free"


def test_pricing_plans_catalog():
    """PRICING_PLANS must expose free (0), pro_monthly (49), pro_annual (499), pro_lifetime (999)."""
    prices = {p["id"]: p["price_inr"] for p in PRICING_PLANS}
    assert prices == {
        "free": 0,
        "pro_monthly": 49,
        "pro_annual": 499,
        "pro_lifetime": 999,
    }


def test_admin_pro_pricing_config_and_user_override(db):
    """Admin pricing updates must support pro_monthly_inr, pro_annual_inr, and pro_lifetime_inr."""
    from app.services.billing_pricing_service import (
        get_effective_plan_price,
        pricing_config_payload,
        update_pricing_config,
        update_user_pricing_override,
        user_pricing_payload,
    )

    cfg = update_pricing_config(
        db,
        admin_user_id="admin_test",
        wealth_monthly_inr=59,
        wealth_annual_inr=549,
        founder_lifetime_inr=1199,
    )
    payload = pricing_config_payload(cfg)
    assert payload["pro_monthly_inr"] == 59
    assert payload["pro_annual_inr"] == 549
    assert payload["pro_lifetime_inr"] == 1199

    profile = create_test_profile(db)
    override = update_user_pricing_override(
        db,
        target_user_id=profile.user_id,
        admin_user_id="admin_test",
        wealth_monthly_inr=39,
        wealth_annual_inr=399,
        founder_lifetime_inr=799,
        note="VIP test",
    )
    user_payload = user_pricing_payload(override)
    assert user_payload["pro_monthly_inr"] == 39
    assert user_payload["pro_annual_inr"] == 399
    assert user_payload["pro_lifetime_inr"] == 799

    assert get_effective_plan_price(db, profile.user_id, "pro_monthly") == 39
    assert get_effective_plan_price(db, profile.user_id, "pro_annual") == 399
    assert get_effective_plan_price(db, profile.user_id, "pro_lifetime") == 799
