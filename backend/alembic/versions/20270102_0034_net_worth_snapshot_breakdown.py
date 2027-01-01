"""Add breakdown, contribution attribution, and type columns to net_worth_snapshots.

Revision ID: 20270102_0034
Revises: 20270102_0033
Create Date: 2027-01-02
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20270102_0034"
down_revision = "20270102_0033"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "net_worth_snapshots",
        sa.Column("cash_bank", sa.Numeric(15, 2), nullable=False, server_default="0"),
    )
    op.add_column(
        "net_worth_snapshots",
        sa.Column("investments", sa.Numeric(15, 2), nullable=False, server_default="0"),
    )
    op.add_column(
        "net_worth_snapshots",
        sa.Column("real_estate", sa.Numeric(15, 2), nullable=False, server_default="0"),
    )
    op.add_column(
        "net_worth_snapshots",
        sa.Column("loan_balances", sa.Numeric(15, 2), nullable=False, server_default="0"),
    )
    op.add_column(
        "net_worth_snapshots",
        sa.Column("net_contributions", sa.Numeric(15, 2), nullable=False, server_default="0"),
    )
    op.add_column(
        "net_worth_snapshots",
        sa.Column("market_movement", sa.Numeric(15, 2), nullable=False, server_default="0"),
    )
    op.add_column(
        "net_worth_snapshots",
        sa.Column("allocation_json", sa.Text(), nullable=True),
    )
    op.add_column(
        "net_worth_snapshots",
        sa.Column("snapshot_type", sa.String(), nullable=False, server_default="manual"),
    )


def downgrade() -> None:
    op.drop_column("net_worth_snapshots", "snapshot_type")
    op.drop_column("net_worth_snapshots", "allocation_json")
    op.drop_column("net_worth_snapshots", "market_movement")
    op.drop_column("net_worth_snapshots", "net_contributions")
    op.drop_column("net_worth_snapshots", "loan_balances")
    op.drop_column("net_worth_snapshots", "real_estate")
    op.drop_column("net_worth_snapshots", "investments")
    op.drop_column("net_worth_snapshots", "cash_bank")
