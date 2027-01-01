"""Enforce unique case-insensitive profiles.email (AUD-002).

Revision ID: 20261231_0030
Revises: 20261213_0029
Create Date: 2026-12-31
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20261231_0030"
down_revision = "20261213_0029"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    dups = conn.execute(
        sa.text(
            "SELECT lower(email) AS em, COUNT(*) AS cnt "
            "FROM profiles GROUP BY lower(email) HAVING COUNT(*) > 1"
        )
    ).fetchall()
    if dups:
        sample = ", ".join(f"{row[0]} ({row[1]})" for row in dups[:5])
        raise RuntimeError(
            f"Cannot create unique index on lower(profiles.email): duplicate emails found: {sample}"
        )

    op.execute(
        sa.text(
            "CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_email_lower "
            "ON profiles (lower(email))"
        )
    )


def downgrade() -> None:
    op.execute(sa.text("DROP INDEX IF EXISTS uq_profiles_email_lower"))
