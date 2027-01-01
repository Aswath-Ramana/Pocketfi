"""Create goal_asset_allocations and allocation_targets tables with RLS.

Revision ID: 20270103_0036
Revises: 20270102_0035
Create Date: 2027-01-03
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20270103_0036"
down_revision = "20270102_0035"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    insp = sa.inspect(conn)
    if not insp.has_table("goal_asset_allocations"):
        op.create_table(
            "goal_asset_allocations",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
            sa.Column("user_id", sa.String(), nullable=False),
            sa.Column(
                "goal_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("goals.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column(
                "asset_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("assets.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("allocation_pct", sa.Numeric(5, 2), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
            sa.CheckConstraint(
                "allocation_pct > 0 AND allocation_pct <= 100",
                name="ck_goal_asset_allocations_pct_range",
            ),
            sa.UniqueConstraint("goal_id", "asset_id", name="uq_goal_asset_allocations_goal_asset"),
        )
    gaa_idx = {i["name"] for i in insp.get_indexes("goal_asset_allocations")} if insp.has_table("goal_asset_allocations") else set()
    for name, col in (
        ("ix_goal_asset_allocations_user_id", "user_id"),
        ("ix_goal_asset_allocations_goal_id", "goal_id"),
        ("ix_goal_asset_allocations_asset_id", "asset_id"),
    ):
        if name not in gaa_idx:
            op.create_index(name, "goal_asset_allocations", [col])

    if not insp.has_table("allocation_targets"):
        op.create_table(
            "allocation_targets",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
            sa.Column("user_id", sa.String(), nullable=False),
            sa.Column("asset_class", sa.String(), nullable=False),
            sa.Column("target_pct", sa.Numeric(5, 2), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
            sa.CheckConstraint(
                "target_pct >= 0 AND target_pct <= 100",
                name="ck_allocation_targets_pct_range",
            ),
            sa.UniqueConstraint("user_id", "asset_class", name="uq_allocation_targets_user_class"),
        )
    at_idx = {i["name"] for i in insp.get_indexes("allocation_targets")} if insp.has_table("allocation_targets") else set()
    if "ix_allocation_targets_user_id" not in at_idx:
        op.create_index("ix_allocation_targets_user_id", "allocation_targets", ["user_id"])

    if conn.dialect.name == "postgresql":
        for table in ("goal_asset_allocations", "allocation_targets"):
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
        for table in ("allocation_targets", "goal_asset_allocations"):
            policy_name = f"tenant_isolation_{table}"
            op.execute(sa.text(f'DROP POLICY IF EXISTS "{policy_name}" ON "{table}"'))
            op.execute(sa.text(f'ALTER TABLE "{table}" DISABLE ROW LEVEL SECURITY'))

    op.drop_index("ix_allocation_targets_user_id", table_name="allocation_targets")
    op.drop_table("allocation_targets")

    op.drop_index("ix_goal_asset_allocations_asset_id", table_name="goal_asset_allocations")
    op.drop_index("ix_goal_asset_allocations_goal_id", table_name="goal_asset_allocations")
    op.drop_index("ix_goal_asset_allocations_user_id", table_name="goal_asset_allocations")
    op.drop_table("goal_asset_allocations")
