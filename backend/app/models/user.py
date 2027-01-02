import sqlalchemy as sa
from sqlalchemy import Column, String, Boolean, DateTime, Float, Numeric, func, Text, Integer, Index
from sqlalchemy.dialects.postgresql import UUID
import uuid
from app.core.database import Base

class Profile(Base):
    __tablename__ = "profiles"
    __table_args__ = (
        Index("uq_profiles_email_lower", func.lower(sa.column("email")), unique=True),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(String, nullable=False, unique=True, index=True)
    email = Column(String, nullable=False)
    name = Column(String, nullable=False)
    type = Column(String, nullable=False, default="personal")
    currency = Column(String, nullable=False, default="INR")
    is_admin = Column(Boolean, default=False)
    
    dob = Column(String, nullable=True)
    place = Column(String, nullable=True)
    occupation = Column(String, nullable=True)
    organisation = Column(String, nullable=True)
    monthly_take_home = Column(Numeric(18, 2), nullable=True)
    planned_retirement_age = Column(Float, nullable=True, default=60.0)
    status = Column(String, nullable=False, default="active") # active, suspended
    onboarding_completed = Column(Boolean, default=False)
    password_hash = Column(String, nullable=True)
    plan_tier = Column(String, nullable=False, default="free")
    founder_member = Column(Boolean, default=False)
    onboarding_completed_at = Column(DateTime(timezone=True), nullable=True)
    onboarding_state = Column(Text, nullable=True)
    notification_preferences = Column(Text, nullable=True)
    privacy_preferences = Column(Text, nullable=True)
    token_version = Column(Integer, nullable=False, default=1, server_default="1")
    app_pin_hash = Column(String, nullable=True)
    app_pin_enabled = Column(Boolean, nullable=False, default=False, server_default="false")
    term_cover_amount = Column(Numeric(15, 2), nullable=True)
    health_cover_amount = Column(Numeric(15, 2), nullable=True)
    beta_flags = Column(Text, nullable=True)
    last_active_at = Column(DateTime(timezone=True), nullable=True)

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

class SupportTicket(Base):
    __tablename__ = "support_tickets"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(String, nullable=False, index=True)
    user_name = Column(String, nullable=False)
    user_email = Column(String, nullable=False)
    category = Column(String, nullable=False, default="General")
    subject = Column(String, nullable=False)
    message = Column(Text, nullable=False)
    admin_response = Column(Text, nullable=True)
    status = Column(String, nullable=False, default="open") # open, in_progress, waiting, replied, resolved
    ticket_type = Column(String, nullable=False, default="support", server_default="support") # support, feedback, dpdp_grievance
    priority = Column(String, nullable=False, default="P2", server_default="P2") # P0, P1, P2, P3
    sla_due_at = Column(DateTime(timezone=True), nullable=True)
    assigned_to = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

class OTPVerification(Base):
    __tablename__ = "otp_verifications"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String, nullable=False, index=True)
    username = Column(String, nullable=False)
    password_hash = Column(String, nullable=False)
    otp_code = Column(String, nullable=False)
    is_verified = Column(Boolean, default=False)
    otp_used_at = Column(DateTime(timezone=True), nullable=True)
    verify_fail_count = Column(Integer, nullable=False, default=0, server_default="0")
    last_sent_at = Column(DateTime(timezone=True), nullable=True)
    otp_purpose = Column(String, nullable=False, default="signup", server_default="signup")
    privacy_policy_accepted = Column(Boolean, nullable=False, default=False, server_default="false")
    data_sharing_accepted = Column(Boolean, nullable=False, default=False, server_default="false")
    created_at = Column(DateTime(timezone=True), server_default=func.now())

class AuthLoginLockout(Base):
    __tablename__ = "auth_login_lockouts"

    email = Column(String, primary_key=True)
    failed_attempts = Column(Integer, nullable=False, default=0, server_default="0")
    locked_until = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())

class DeletedEmail(Base):
    __tablename__ = "deleted_emails"

    email = Column(String, primary_key=True)
    deleted_at = Column(DateTime(timezone=True), server_default=func.now())


class SystemLog(Base):
    __tablename__ = "system_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(String, nullable=True)
    action = Column(String, nullable=False)
    details = Column(Text, nullable=True)
    ip_address = Column(String, nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class UserSubscription(Base):
    __tablename__ = "user_subscriptions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(String, nullable=False, unique=True, index=True)
    plan_tier = Column(String, nullable=False, default="free")
    billing_cycle = Column(String, nullable=True)
    status = Column(String, nullable=False, default="active")
    provider = Column(String, nullable=True, default="manual")
    razorpay_subscription_id = Column(String, nullable=True)
    razorpay_customer_id = Column(String, nullable=True)
    provider_subscription_id = Column(String, nullable=True)
    cancel_at_period_end = Column(Boolean, default=False)
    current_period_start = Column(DateTime(timezone=True), nullable=True)
    current_period_end = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class UserNotificationPreference(Base):
    __tablename__ = "user_notification_preferences"

    user_id = Column(String, primary_key=True, index=True)
    remind_bills_due = Column(Boolean, nullable=False, default=True, server_default="true")
    remind_budget_alerts = Column(Boolean, nullable=False, default=True, server_default="true")
    remind_deposit_maturity = Column(Boolean, nullable=False, default=True, server_default="true")
    email_reminders = Column(Boolean, nullable=False, default=True, server_default="true")
    email_weekly_summary = Column(Boolean, nullable=False, default=False, server_default="false")
    email_product_updates = Column(Boolean, nullable=False, default=True, server_default="true")
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
