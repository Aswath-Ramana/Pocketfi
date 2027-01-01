"""Unit tests for the read-only remote MCP server and API key management."""

from __future__ import annotations

import uuid
from datetime import date, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.mcp import router as mcp_router
from app.api.mcp.keys import hash_api_key, mcp_rate_limiter
from app.api.v1.integrations import router as integrations_router
from app.core.database import Base, get_db
from app.core.security import get_current_user
from app.models.finance import Account, Asset, Goal, Liability, Transaction
from app.models.mcp import McpAccessLog, McpApiKey
from app.models.user import Profile


@compiles(PG_UUID, "sqlite")
def _compile_pg_uuid_sqlite(type_, compiler, **kw):
    return "CHAR(36)"


@pytest.fixture
def mcp_env():
    """Isolated FastAPI app + in-memory SQLite DB with MCP and Integrations routers."""
    mcp_rate_limiter.reset()
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    tables = [
        Profile.__table__,
        Account.__table__,
        Asset.__table__,
        Liability.__table__,
        Transaction.__table__,
        Goal.__table__,
        McpApiKey.__table__,
        McpAccessLog.__table__,
    ]
    Base.metadata.create_all(bind=engine, tables=tables)
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = TestingSessionLocal()

    user_a = Profile(
        id=uuid.uuid4(),
        user_id="user_mcp_a",
        email="a@pocketfi.test",
        name="Alice",
        currency="INR",
        dob="1994-06-15",
        planned_retirement_age=55.0,
        monthly_take_home=200000,
    )
    user_b = Profile(
        id=uuid.uuid4(),
        user_id="user_mcp_b",
        email="b@pocketfi.test",
        name="Bob",
        currency="INR",
    )
    db.add_all([user_a, user_b])

    bank_a = Account(
        id=uuid.uuid4(),
        user_id=user_a.user_id,
        name="HDFC Savings",
        type="bank",
        balance=250000,
    )
    asset_a = Asset(
        id=uuid.uuid4(),
        user_id=user_a.user_id,
        name="Nifty 50 Index Fund",
        asset_class="Mutual Fund",
        current_value=1200000,
        invested_value=900000,
        units=5000,
    )
    liab_a = Liability(
        id=uuid.uuid4(),
        user_id=user_a.user_id,
        name="Home Loan",
        liability_type="home_loan",
        outstanding_amount=300000,
        original_amount=500000,
        interest_rate=8.5,
        emi_amount=25000,
    )
    tx_inc = Transaction(
        id=uuid.uuid4(),
        user_id=user_a.user_id,
        account_id=bank_a.id,
        amount=180000,
        type="income",
        category="Salary",
        transaction_date=date.today() - timedelta(days=5),
    )
    tx_exp = Transaction(
        id=uuid.uuid4(),
        user_id=user_a.user_id,
        account_id=bank_a.id,
        amount=60000,
        type="expense",
        category="Housing",
        transaction_date=date.today() - timedelta(days=3),
    )
    tx_xfer = Transaction(
        id=uuid.uuid4(),
        user_id=user_a.user_id,
        account_id=bank_a.id,
        amount=50000,
        type="transfer",
        category="Transfer",
        transaction_date=date.today() - timedelta(days=2),
    )
    goal_a = Goal(
        id=uuid.uuid4(),
        user_id=user_a.user_id,
        title="Emergency Fund",
        target_amount=600000,
        current_amount=300000,
        target_year=2028,
        inflation_rate=6.0,
        monthly_sip=25000,
    )
    # Seed data for user_b to ensure tenant isolation
    asset_b = Asset(
        id=uuid.uuid4(),
        user_id=user_b.user_id,
        name="Bob Secret Asset",
        asset_class="Stocks",
        current_value=9999999,
        invested_value=5000000,
    )
    db.add_all([bank_a, asset_a, liab_a, tx_inc, tx_exp, tx_xfer, goal_a, asset_b])
    db.commit()

    current_user_box = {"user_id": user_a.user_id, "email": user_a.email, "is_admin": False}

    app = FastAPI()
    app.include_router(mcp_router)
    app.include_router(integrations_router, prefix="/api/v1")

    def _override_db():
        try:
            yield db
        finally:
            pass

    def _override_user():
        return current_user_box

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_current_user] = _override_user

    with TestClient(app) as client:
        yield client, db, current_user_box

    db.close()
    engine.dispose()
    mcp_rate_limiter.reset()


def test_api_key_lifecycle_hashed_and_one_time_plaintext(mcp_env):
    client, db, _ = mcp_env

    create_res = client.post(
        "/api/v1/integrations/api-keys",
        json={"name": "Claude Desktop", "rate_limit_per_min": 60},
    )
    assert create_res.status_code == 201
    created = create_res.json()
    plaintext = created["api_key"]
    assert plaintext.startswith("pf_")
    assert len(plaintext) > 20
    assert created["key_prefix"] == plaintext[:11]
    assert created["scopes"] == "read"
    assert "key_hash" not in created

    # DB stores only SHA-256 hash, never plaintext
    row = db.query(McpApiKey).filter(McpApiKey.id == uuid.UUID(created["id"])).first()
    assert row is not None
    assert row.key_hash == hash_api_key(plaintext)
    assert row.key_hash != plaintext
    assert plaintext not in row.key_prefix

    # List endpoint never returns plaintext key or key_hash
    list_res = client.get("/api/v1/integrations/api-keys")
    assert list_res.status_code == 200
    items = list_res.json()
    assert len(items) == 1
    assert "api_key" not in items[0]
    assert "key_hash" not in items[0]
    assert plaintext not in str(items[0])

    # Revoke works
    del_res = client.delete(f"/api/v1/integrations/api-keys/{created['id']}")
    assert del_res.status_code == 200
    assert del_res.json()["status"] == "revoked"

    # Subsequent MCP call with revoked key returns 401
    mcp_res = client.post(
        "/api/mcp",
        headers={"Authorization": f"Bearer {plaintext}"},
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
    )
    assert mcp_res.status_code == 401


def test_mcp_auth_rejections(mcp_env):
    client, _, _ = mcp_env
    payload = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}

    # Missing header
    assert client.post("/api/mcp", json=payload).status_code == 401
    # Wrong auth scheme
    assert client.post("/api/mcp", headers={"Authorization": "Basic abc"}, json=payload).status_code == 401
    # Wrong prefix
    assert client.post("/api/mcp", headers={"Authorization": "Bearer sk_invalid"}, json=payload).status_code == 401
    # Unknown pf_ key
    assert (
        client.post("/api/mcp", headers={"Authorization": "Bearer pf_doesnotexist12345"}, json=payload).status_code
        == 401
    )


def test_mcp_initialize_and_tools_list(mcp_env):
    client, db, _ = mcp_env
    plaintext = client.post("/api/v1/integrations/api-keys", json={"name": "Inspector"}).json()["api_key"]
    headers = {"Authorization": f"Bearer {plaintext}"}

    init_res = client.post("/api/mcp", headers=headers, json={"jsonrpc": "2.0", "id": 1, "method": "initialize"})
    assert init_res.status_code == 200
    assert init_res.json()["result"]["serverInfo"]["name"] == "pocketfi-mcp"

    list_res = client.post("/api/mcp", headers=headers, json={"jsonrpc": "2.0", "id": 2, "method": "tools/list"})
    assert list_res.status_code == 200
    tools = list_res.json()["result"]["tools"]
    names = {t["name"] for t in tools}
    assert names == {
        "get_net_worth",
        "get_portfolio_summary",
        "get_liabilities",
        "get_cashflow_summary",
        "get_goal_progress",
        "get_fire_projection",
    }
    assert all(t["annotations"]["readOnlyHint"] is True for t in tools)

    logs = db.query(McpAccessLog).all()
    assert len(logs) == 2
    assert {l.tool_name for l in logs} == {"initialize", "tools/list"}
    assert all(l.status_code == 200 for l in logs)


def test_all_six_read_only_tools_and_isolation(mcp_env):
    client, db, _ = mcp_env
    plaintext = client.post("/api/v1/integrations/api-keys", json={"name": "Reader"}).json()["api_key"]
    headers = {"Authorization": f"Bearer {plaintext}"}

    def call_tool(name: str, arguments: dict | None = None):
        res = client.post(
            "/api/mcp",
            headers=headers,
            json={
                "jsonrpc": "2.0",
                "id": name,
                "method": "tools/call",
                "params": {"name": name, "arguments": arguments or {}},
            },
        )
        assert res.status_code == 200
        body = res.json()
        assert "error" not in body
        assert body["result"]["isError"] is False
        return body["result"]["structuredContent"]

    # 1. Net worth (must NOT include user_b's 9,999,999 asset)
    nw = call_tool("get_net_worth")
    assert nw["total_assets"] == 1450000.0
    assert nw["total_liabilities"] == 300000.0
    assert nw["net_worth"] == 1150000.0

    # 2. Portfolio summary
    pf = call_tool("get_portfolio_summary")
    assert pf["total_value"] == 1200000.0
    assert pf["total_invested"] == 900000.0
    assert pf["unrealized_gain"] == 300000.0
    assert pf["holdings_count"] == 1
    assert pf["holdings"][0]["name"] == "Nifty 50 Index Fund"

    # 3. Liabilities
    liabs = call_tool("get_liabilities")
    assert liabs["total_outstanding"] == 300000.0
    assert liabs["total_monthly_emi"] == 25000.0
    assert liabs["count"] == 1

    # 4. Cashflow summary (transfers excluded)
    cf = call_tool("get_cashflow_summary", {"days": 30})
    assert cf["total_income"] == 180000.0
    assert cf["total_expense"] == 60000.0
    assert cf["net_savings"] == 120000.0
    assert cf["savings_rate_pct"] == pytest.approx(66.67, abs=0.01)

    # 5. Goal progress
    gp = call_tool("get_goal_progress")
    assert gp["count"] == 1
    assert gp["total_target"] == 600000.0
    assert gp["total_saved"] == 300000.0
    assert gp["overall_progress_pct"] == 50.0

    # 6. FIRE projection
    fire = call_tool("get_fire_projection", {"current_age": 32, "target_retirement_age": 52})
    assert fire["fire_number"] > 0
    assert fire["projected_corpus_at_retirement"] > 0
    assert fire["current_portfolio_value"] == 1450000.0

    # Verify all 6 tool calls were persisted in mcp_access_logs
    logs = db.query(McpAccessLog).all()
    assert len(logs) == 6
    assert {l.tool_name for l in logs} == {
        "get_net_worth",
        "get_portfolio_summary",
        "get_liabilities",
        "get_cashflow_summary",
        "get_goal_progress",
        "get_fire_projection",
    }
    assert all(l.status_code == 200 and l.user_id == "user_mcp_a" for l in logs)


def test_write_and_unknown_tools_rejected(mcp_env):
    client, db, _ = mcp_env
    plaintext = client.post("/api/v1/integrations/api-keys", json={"name": "ReadOnlyCheck"}).json()["api_key"]
    headers = {"Authorization": f"Bearer {plaintext}"}

    for forbidden in ("create_transaction", "delete_account", "update_budget", "drop_table"):
        res = client.post(
            "/api/mcp",
            headers=headers,
            json={
                "jsonrpc": "2.0",
                "id": 99,
                "method": "tools/call",
                "params": {"name": forbidden, "arguments": {}},
            },
        )
        assert res.status_code == 200
        err = res.json()["error"]
        assert "read-only" in err["message"].lower()

    logs = db.query(McpAccessLog).all()
    assert len(logs) == 4
    assert all(l.status_code == 403 for l in logs)


def test_mcp_rate_limit_enforced_and_logged(mcp_env):
    client, db, _ = mcp_env
    created = client.post(
        "/api/v1/integrations/api-keys",
        json={"name": "TightLimit", "rate_limit_per_min": 2},
    ).json()
    headers = {"Authorization": f"Bearer {created['api_key']}"}
    req = {"jsonrpc": "2.0", "id": 1, "method": "tools/list"}

    assert client.post("/api/mcp", headers=headers, json=req).status_code == 200
    assert client.post("/api/mcp", headers=headers, json=req).status_code == 200
    limited = client.post("/api/mcp", headers=headers, json=req)
    assert limited.status_code == 429
    assert "Retry-After" in limited.headers

    logs = db.query(McpAccessLog).order_by(McpAccessLog.created_at.asc()).all()
    assert any(l.status_code == 429 and l.tool_name == "rate_limited" for l in logs)
