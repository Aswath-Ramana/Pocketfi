"""Add Founder Lifetime seat cap and monthly AI credit allowance columns.

Revision ID: 20270101_0032
Revises: 20261231_0031
Create Date: 2027-01-01
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20270101_0032"
down_revision = "20261231_0031"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    existing = {c["name"] for c in sa.inspect(conn).get_columns("billing_pricing_config")}
    if "founder_seat_cap" not in existing:
        op.add_column(
            "billing_pricing_config",
            sa.Column("founder_seat_cap", sa.Integer(), nullable=False, server_default="500"),
        )
    if "founder_seats_claimed" not in existing:
        op.add_column(
            "billing_pricing_config",
            sa.Column("founder_seats_claimed", sa.Integer(), nullable=False, server_default="0"),
        )
    if "founder_monthly_ai_credits" not in existing:
        op.add_column(
            "billing_pricing_config",
            sa.Column("founder_monthly_ai_credits", sa.Integer(), nullable=False, server_default="250"),
        )


def downgrade() -> None:
    op.drop_column("billing_pricing_config", "founder_monthly_ai_credits")
    op.drop_column("billing_pricing_config", "founder_seats_claimed")
    op.drop_column("billing_pricing_config", "founder_seat_cap")
