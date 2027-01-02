"""Unit tests for fix/final-launch-polish: quota delta=1, review vs overview savings rate."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal
from unittest.mock import AsyncMock, patch

from app.core.entitlements import get_usage_count
from app.core.security import create_access_token
from app.models.finance import Account, Transaction
from app.models.user import Profile
from app.services.arthur.reviews import build_periodic_review
from app.services.dashboard_service import build_dashboard_summary


def _make_pro_user(db) -> tuple[Profile, dict]:
    uid = f"usr_polish_{uuid.uuid4().hex[:10]}"
    email = f"{uid}@pocketfi.test"
    prof = Profile(
        user_id=uid,
        email=email,
        name="Polish Test User",
        plan_tier="pro",
        token_version=1,
    )
    db.add(prof)
    db.commit()
    token = create_access_token({"sub": uid, "email": email, "tv": 1})
    return prof, {"Authorization": f"Bearer {token}"}


def test_arthur_chat_increments_quota_by_exactly_one(api_client, db):
    prof, headers = _make_pro_user(db)
    before = get_usage_count(db, prof.user_id, "arthur_messages_per_month")

    fake_llm = {
        "reply": "You have 0 accounts.",
        "response": "You have 0 accounts.",
        "provider": "groq",
        "model": "openai/gpt-oss-120b",
        "usage": {"prompt_tokens": 50, "completion_tokens": 20, "total_tokens": 70},
        "proposals": [],
        "latency_ms": 120,
    }
    with patch("app.api.v1.ai_advisor.get_arthur_ai_response", new=AsyncMock(return_value=fake_llm)):
        resp = api_client.post(
            "/api/v1/ai/arthur-chat",
            headers=headers,
            json={"prompt": "How many accounts do I have?"},
        )
    assert resp.status_code == 200
    after = get_usage_count(db, prof.user_id, "arthur_messages_per_month")
    assert after - before == 1
    assert resp.json()["usage"]["used"] == after


def test_periodic_review_matches_overview_savings_rate(db):
    prof, _ = _make_pro_user(db)
    acc = Account(user_id=prof.user_id, name="Main Bank", type="bank", balance=Decimal("50000"))
    db.add(acc)
    db.flush()

    today = date.today()
    month_start = today.replace(day=1)

    db.add_all([
        Transaction(
            user_id=prof.user_id,
            account_id=acc.id,
            amount=Decimal("100000"),
            type="income",
            category="Salary",
            transaction_date=month_start,
            transaction_nature="income",
        ),
        Transaction(
            user_id=prof.user_id,
            account_id=acc.id,
            amount=Decimal("40000"),
            type="expense",
            category="Rent",
            transaction_date=month_start,
            transaction_nature="expense",
        ),
        # Internal transfer must be excluded by BOTH Overview and Periodic Review
        Transaction(
            user_id=prof.user_id,
            account_id=acc.id,
            amount=Decimal("25000"),
            type="expense",
            category="Transfer",
            transaction_date=month_start,
            transaction_nature="INTERNAL_TRANSFER",
        ),
    ])
    db.commit()

    review = build_periodic_review(db, prof.user_id, period="monthly", as_of=today)
    overview = build_dashboard_summary(db, prof.user_id, range_key="this_month")

    assert review["metrics"]["savings_rate_pct"] == overview["savings_rate_pct"]
    assert review["metrics"]["savings_rate_pct"] == 60.0
