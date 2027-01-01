"""Add asset pricing metadata columns and global asset_price_cache table.

Revision ID: 20270102_0033
Revises: 20270101_0032
Create Date: 2027-01-02
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20270102_0033"
down_revision = "20270101_0032"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    insp = sa.inspect(conn)
    asset_cols = {c["name"] for c in insp.get_columns("assets")}
    if "price_source" not in asset_cols:
        op.add_column("assets", sa.Column("price_source", sa.String(), nullable=True))
    if "priced_at" not in asset_cols:
        op.add_column("assets", sa.Column("priced_at", sa.DateTime(timezone=True), nullable=True))
    if "price_status" not in asset_cols:
        op.add_column(
            "assets",
            sa.Column("price_status", sa.String(), nullable=False, server_default="manual"),
        )
    if "last_valid_price" not in asset_cols:
        op.add_column("assets", sa.Column("last_valid_price", sa.Numeric(15, 4), nullable=True))

    if not insp.has_table("asset_price_cache"):
        op.create_table(
            "asset_price_cache",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
            sa.Column("instrument_key", sa.String(), nullable=False),
            sa.Column("asset_class", sa.String(), nullable=True),
            sa.Column("price", sa.Numeric(15, 4), nullable=False),
            sa.Column("currency", sa.String(), nullable=False, server_default="INR"),
            sa.Column("source", sa.String(), nullable=False),
            sa.Column("priced_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("status", sa.String(), nullable=False, server_default="fresh"),
            sa.Column("metadata_json", sa.Text(), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        )
    existing_idx = {i["name"] for i in insp.get_indexes("asset_price_cache")} if insp.has_table("asset_price_cache") else set()
    if "ix_asset_price_cache_instrument_key" not in existing_idx:
        op.create_index(
            "ix_asset_price_cache_instrument_key",
            "asset_price_cache",
            ["instrument_key"],
            unique=True,
        )


def downgrade() -> None:
    op.drop_index("ix_asset_price_cache_instrument_key", table_name="asset_price_cache")
    op.drop_table("asset_price_cache")

    op.drop_column("assets", "last_valid_price")
    op.drop_column("assets", "price_status")
    op.drop_column("assets", "priced_at")
    op.drop_column("assets", "price_source")
