"""Create user_notification_preferences table with PostgreSQL RLS.

Revision ID: 20270103_0040
Revises: 20270103_0039
Create Date: 2027-01-03
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20270103_0040"
down_revision = "20270103_0039"
branch_labels = None
depends_on = None

TABLE = "user_notification_preferences"
POLICY = f"tenant_isolation_{TABLE}"


def upgrade() -> None:
    conn = op.get_bind()
    if not sa.inspect(conn).has_table(TABLE):
        op.create_table(
            TABLE,
            sa.Column("user_id", sa.String(), primary_key=True),
            sa.Column("remind_bills_due", sa.Boolean(), nullable=False, server_default="true"),
            sa.Column("remind_budget_alerts", sa.Boolean(), nullable=False, server_default="true"),
            sa.Column("remind_deposit_maturity", sa.Boolean(), nullable=False, server_default="true"),
            sa.Column("email_reminders", sa.Boolean(), nullable=False, server_default="true"),
            sa.Column("email_weekly_summary", sa.Boolean(), nullable=False, server_default="false"),
            sa.Column("email_product_updates", sa.Boolean(), nullable=False, server_default="true"),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        )

    if conn.dialect.name == "postgresql":
        op.execute(sa.text(f'ALTER TABLE "{TABLE}" ENABLE ROW LEVEL SECURITY'))
        op.execute(sa.text(f'DROP POLICY IF EXISTS "{POLICY}" ON "{TABLE}"'))
        op.execute(
            sa.text(
                f'CREATE POLICY "{POLICY}" ON "{TABLE}" '
                "USING (user_id = current_setting('app.current_user_id', true)) "
                "WITH CHECK (user_id = current_setting('app.current_user_id', true))"
            )
        )


def downgrade() -> None:
    conn = op.get_bind()
    if conn.dialect.name == "postgresql" and sa.inspect(conn).has_table(TABLE):
        op.execute(sa.text(f'DROP POLICY IF EXISTS "{POLICY}" ON "{TABLE}"'))
        op.execute(sa.text(f'ALTER TABLE "{TABLE}" DISABLE ROW LEVEL SECURITY'))

    if sa.inspect(conn).has_table(TABLE):
        op.drop_table(TABLE)
