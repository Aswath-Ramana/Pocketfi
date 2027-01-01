"""Add app PIN lock and insurance cover columns to profiles.

Revision ID: 20270103_0038
Revises: 20270103_0037
Create Date: 2027-01-03
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20270103_0038"
down_revision = "20270103_0037"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    existing = {c["name"] for c in sa.inspect(conn).get_columns("profiles")}
    if "app_pin_hash" not in existing:
        op.add_column("profiles", sa.Column("app_pin_hash", sa.String(), nullable=True))
    if "app_pin_enabled" not in existing:
        op.add_column(
            "profiles",
            sa.Column("app_pin_enabled", sa.Boolean(), nullable=False, server_default="false"),
        )
    if "term_cover_amount" not in existing:
        op.add_column(
            "profiles",
            sa.Column("term_cover_amount", sa.Numeric(15, 2), nullable=True),
        )
    if "health_cover_amount" not in existing:
        op.add_column(
            "profiles",
            sa.Column("health_cover_amount", sa.Numeric(15, 2), nullable=True),
        )


def downgrade() -> None:
    op.drop_column("profiles", "health_cover_amount")
    op.drop_column("profiles", "term_cover_amount")
    op.drop_column("profiles", "app_pin_enabled")
    op.drop_column("profiles", "app_pin_hash")
