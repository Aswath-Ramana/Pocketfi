"""Enable Postgres Row-Level Security on tenant-scoped tables (AUD-001).

Revision ID: 20261231_0031
Revises: 20261231_0030
Create Date: 2026-12-31
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20261231_0031"
down_revision = "20261231_0030"
branch_labels = None
depends_on = None

TENANT_TABLES = (
    "aa_consent_handles",
    "aa_data_sessions",
    "aa_transaction_provenances",
    "accounts",
    "assets",
    "budget_rules",
    "budgets",
    "custom_categories",
    "daily_quests",
    "daily_reminder_deliveries",
    "goals",
    "import_categorization_rules",
    "import_format_templates",
    "import_merchant_rules",
    "ledger_audit_events",
    "liabilities",
    "net_worth_snapshots",
    "notifications",
    "payments",
    "portfolio_import_commits",
    "profiles",
    "recurring_entries",
    "reversible_operations",
    "support_tickets",
    "taxonomy_overrides",
    "transactions",
    "transfer_groups",
    "usage_counters",
    "user_engagement_states",
    "user_entitlements",
    "user_learning_progress",
    "user_pricing_overrides",
    "user_subscriptions",
    "weekly_recaps",
    "xp_ledger_entries",
)


def upgrade() -> None:
    conn = op.get_bind()
    if conn.dialect.name != "postgresql":
        return

    for table in TENANT_TABLES:
        policy_name = f"tenant_isolation_{table}"
        op.execute(sa.text(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY'))
        op.execute(sa.text(f'DROP POLICY IF EXISTS "{policy_name}" ON "{table}"'))
        op.execute(
            sa.text(
                f'CREATE POLICY "{policy_name}" ON "{table}" '
                "USING (user_id = current_setting('app.current_user_id', true)) "
                "WITH CHECK (user_id = current_setting('app.current_user_id', true))"
            )
        )


def downgrade() -> None:
    conn = op.get_bind()
    if conn.dialect.name != "postgresql":
        return

    for table in TENANT_TABLES:
        policy_name = f"tenant_isolation_{table}"
        op.execute(sa.text(f'DROP POLICY IF EXISTS "{policy_name}" ON "{table}"'))
        op.execute(sa.text(f'ALTER TABLE "{table}" DISABLE ROW LEVEL SECURITY'))
