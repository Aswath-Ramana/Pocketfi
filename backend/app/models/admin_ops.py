"""Admin Operations Command Center ORM models.

Includes PromoCode, PromoRedemption, TicketReply, OrgExpense,
AdminAuditLog (immutable), and SystemFeatureFlag.
"""

from __future__ import annotations

import uuid

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import UUID

from app.core.database import Base


class PromoCode(Base):
    __tablename__ = "promo_codes"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    code = Column(String, nullable=False, unique=True, index=True)
    discount_type = Column(String, nullable=False, default="percent")  # percent, flat, trial_days
    discount_value = Column(Numeric(12, 2), nullable=False, default=0)
    max_redemptions = Column(Integer, nullable=True)
    redeemed_count = Column(Integer, nullable=False, default=0, server_default="0")
    expires_at = Column(DateTime(timezone=True), nullable=True)
    applicable_plans = Column(Text, nullable=True)  # JSON array of plan IDs
    creator_tag = Column(String, nullable=True, index=True)
    is_active = Column(Boolean, nullable=False, default=True, server_default="true")
    note = Column(Text, nullable=True)
    created_by = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class PromoRedemption(Base):
    __tablename__ = "promo_redemptions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    promo_code_id = Column(
        UUID(as_uuid=True),
        ForeignKey("promo_codes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    code = Column(String, nullable=False, index=True)
    user_id = Column(String, nullable=False, index=True)
    plan_id = Column(String, nullable=True)
    payment_id = Column(String, nullable=True)
    discount_inr = Column(Numeric(12, 2), nullable=False, default=0, server_default="0")
    creator_tag = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class TicketReply(Base):
    __tablename__ = "ticket_replies"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    ticket_id = Column(
        UUID(as_uuid=True),
        ForeignKey("support_tickets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sender_role = Column(String, nullable=False, default="admin")  # admin, user
    sender_id = Column(String, nullable=True)
    sender_email = Column(String, nullable=True)
    body = Column(Text, nullable=False)
    email_enqueued = Column(Boolean, nullable=False, default=False, server_default="false")
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class OrgExpense(Base):
    __tablename__ = "org_expenses"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    month_key = Column(String, nullable=False, index=True)  # YYYY-MM
    category = Column(String, nullable=False, default="Other")  # GCP, Domain, Email, Marketing, SaaS, Legal, Other
    vendor = Column(String, nullable=False)
    amount_inr = Column(Numeric(12, 2), nullable=False, default=0)
    is_recurring = Column(Boolean, nullable=False, default=False, server_default="false")
    note = Column(Text, nullable=True)
    created_by = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class AdminAuditLog(Base):
    __tablename__ = "admin_audit_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    admin_id = Column(String, nullable=False, index=True)
    admin_email = Column(String, nullable=True)
    action = Column(String, nullable=False, index=True)
    target_type = Column(String, nullable=False, index=True)
    target_id = Column(String, nullable=True, index=True)
    diff_note = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), index=True)


class SystemFeatureFlag(Base):
    __tablename__ = "system_feature_flags"

    key = Column(String, primary_key=True)
    enabled = Column(Boolean, nullable=False, default=False, server_default="false")
    label = Column(String, nullable=False)
    description = Column(Text, nullable=True)
    value_text = Column(Text, nullable=True)
    updated_by = Column(String, nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
