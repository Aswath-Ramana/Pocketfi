"""Create mcp_api_keys and mcp_access_logs tables with PostgreSQL RLS.

Revision ID: 20270103_0037
Revises: 20270103_0036
Create Date: 2027-01-03
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20270103_0037"
down_revision = "20270103_0036"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    insp = sa.inspect(conn)
    if not insp.has_table("mcp_api_keys"):
        op.create_table(
            "mcp_api_keys",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
            sa.Column("user_id", sa.String(), nullable=False),
            sa.Column("name", sa.String(), nullable=False),
            sa.Column("key_prefix", sa.String(), nullable=False),
            sa.Column("key_hash", sa.String(), nullable=False),
            sa.Column("scopes", sa.String(), nullable=False, server_default="read"),
            sa.Column("rate_limit_per_min", sa.Integer(), nullable=False, server_default="60"),
            sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
    keys_idx = {i["name"] for i in insp.get_indexes("mcp_api_keys")} if insp.has_table("mcp_api_keys") else set()
    if "ix_mcp_api_keys_user_id" not in keys_idx:
        op.create_index("ix_mcp_api_keys_user_id", "mcp_api_keys", ["user_id"])
    if "ix_mcp_api_keys_key_hash" not in keys_idx:
        op.create_index("ix_mcp_api_keys_key_hash", "mcp_api_keys", ["key_hash"], unique=True)

    if not insp.has_table("mcp_access_logs"):
        op.create_table(
            "mcp_access_logs",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
            sa.Column("user_id", sa.String(), nullable=False),
            sa.Column(
                "key_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("mcp_api_keys.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("tool_name", sa.String(), nullable=False),
            sa.Column("status_code", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        )
    logs_idx = {i["name"] for i in insp.get_indexes("mcp_access_logs")} if insp.has_table("mcp_access_logs") else set()
    if "ix_mcp_access_logs_user_id" not in logs_idx:
        op.create_index("ix_mcp_access_logs_user_id", "mcp_access_logs", ["user_id"])
    if "ix_mcp_access_logs_key_id" not in logs_idx:
        op.create_index("ix_mcp_access_logs_key_id", "mcp_access_logs", ["key_id"])

    if conn.dialect.name == "postgresql":
        for table in ("mcp_api_keys", "mcp_access_logs"):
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
    if conn.dialect.name == "postgresql":
        for table in ("mcp_access_logs", "mcp_api_keys"):
            policy_name = f"tenant_isolation_{table}"
            op.execute(sa.text(f'DROP POLICY IF EXISTS "{policy_name}" ON "{table}"'))
            op.execute(sa.text(f'ALTER TABLE "{table}" DISABLE ROW LEVEL SECURITY'))

    op.drop_index("ix_mcp_access_logs_key_id", table_name="mcp_access_logs")
    op.drop_index("ix_mcp_access_logs_user_id", table_name="mcp_access_logs")
    op.drop_table("mcp_access_logs")

    op.drop_index("ix_mcp_api_keys_key_hash", table_name="mcp_api_keys")
    op.drop_index("ix_mcp_api_keys_user_id", table_name="mcp_api_keys")
    op.drop_table("mcp_api_keys")
