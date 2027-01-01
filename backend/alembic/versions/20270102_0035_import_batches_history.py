"""Create import_batches table with RLS and import_batch_id links on transactions/assets.

Revision ID: 20270102_0035
Revises: 20270102_0034
Create Date: 2027-01-02
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20270102_0035"
down_revision = "20270102_0034"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "import_batches",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("user_id", sa.String(), nullable=False),
        sa.Column("parser_name", sa.String(), nullable=False),
        sa.Column("filename", sa.String(), nullable=True),
        sa.Column("file_hash", sa.String(), nullable=True),
        sa.Column("period_start", sa.Date(), nullable=True),
        sa.Column("period_end", sa.Date(), nullable=True),
        sa.Column("row_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("duplicate_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("status", sa.String(), nullable=False, server_default="preview"),
        sa.Column("metadata_json", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        sa.Column("committed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("rolled_back_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_index("ix_import_batches_user_id", "import_batches", ["user_id"])
    op.create_index("ix_import_batches_file_hash", "import_batches", ["file_hash"])

    op.add_column(
        "transactions",
        sa.Column("import_batch_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_index(
        "ix_transactions_import_batch_id",
        "transactions",
        ["import_batch_id"],
    )

    op.add_column(
        "assets",
        sa.Column("import_batch_id", postgresql.UUID(as_uuid=True), nullable=True),
    )
    op.create_index(
        "ix_assets_import_batch_id",
        "assets",
        ["import_batch_id"],
    )

    conn = op.get_bind()
    if conn.dialect.name == "postgresql":
        op.execute(sa.text('ALTER TABLE "import_batches" ENABLE ROW LEVEL SECURITY'))
        op.execute(sa.text('DROP POLICY IF EXISTS "tenant_isolation_import_batches" ON "import_batches"'))
        op.execute(
            sa.text(
                'CREATE POLICY "tenant_isolation_import_batches" ON "import_batches" '
                "USING (user_id = current_setting('app.current_user_id', true)) "
                "WITH CHECK (user_id = current_setting('app.current_user_id', true))"
            )
        )


def downgrade() -> None:
    conn = op.get_bind()
    if conn.dialect.name == "postgresql":
        op.execute(sa.text('DROP POLICY IF EXISTS "tenant_isolation_import_batches" ON "import_batches"'))
        op.execute(sa.text('ALTER TABLE "import_batches" DISABLE ROW LEVEL SECURITY'))

    op.drop_index("ix_assets_import_batch_id", table_name="assets")
    op.drop_column("assets", "import_batch_id")

    op.drop_index("ix_transactions_import_batch_id", table_name="transactions")
    op.drop_column("transactions", "import_batch_id")

    op.drop_index("ix_import_batches_file_hash", table_name="import_batches")
    op.drop_index("ix_import_batches_user_id", table_name="import_batches")
    op.drop_table("import_batches")
