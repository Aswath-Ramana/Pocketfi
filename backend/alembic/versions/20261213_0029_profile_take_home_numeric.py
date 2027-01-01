"""Store profiles.monthly_take_home as NUMERIC(18,2) instead of FLOAT.

Revision ID: 20261213_0029
Revises: 20261027_0028
Create Date: 2026-12-13
"""

from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "20261213_0029"
down_revision: Union[str, None] = "20261027_0028"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.alter_column(
        "profiles",
        "monthly_take_home",
        existing_type=sa.Float(),
        type_=sa.Numeric(18, 2),
        existing_nullable=True,
        postgresql_using="round(monthly_take_home::numeric, 2)",
    )


def downgrade() -> None:
    op.alter_column(
        "profiles",
        "monthly_take_home",
        existing_type=sa.Numeric(18, 2),
        type_=sa.Float(),
        existing_nullable=True,
        postgresql_using="monthly_take_home::double precision",
    )
