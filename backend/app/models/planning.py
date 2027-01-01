import uuid

from sqlalchemy import (
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from app.core.database import Base


class GoalAssetAllocation(Base):
    __tablename__ = "goal_asset_allocations"
    __table_args__ = (
        CheckConstraint(
            "allocation_pct > 0 AND allocation_pct <= 100",
            name="ck_goal_asset_allocations_pct_range",
        ),
        UniqueConstraint(
            "goal_id",
            "asset_id",
            name="uq_goal_asset_allocations_goal_asset",
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(String, nullable=False, index=True)
    goal_id = Column(
        UUID(as_uuid=True),
        ForeignKey("goals.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    asset_id = Column(
        UUID(as_uuid=True),
        ForeignKey("assets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    allocation_pct = Column(Numeric(5, 2), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AllocationTarget(Base):
    __tablename__ = "allocation_targets"
    __table_args__ = (
        CheckConstraint(
            "target_pct >= 0 AND target_pct <= 100",
            name="ck_allocation_targets_pct_range",
        ),
        UniqueConstraint(
            "user_id",
            "asset_class",
            name="uq_allocation_targets_user_class",
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(String, nullable=False, index=True)
    asset_class = Column(String, nullable=False)
    target_pct = Column(Numeric(5, 2), nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
