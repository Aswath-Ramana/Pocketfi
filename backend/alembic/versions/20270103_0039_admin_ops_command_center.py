"""Admin Operations Command Center schema (migration 0039).

Creates promo_codes, promo_redemptions, ticket_replies, org_expenses,
admin_audit_logs, system_feature_flags, and extends ai_usage_logs,
support_tickets, profiles, and payments idempotently.

Revision ID: 20270103_0039
Revises: 20270103_0038
Create Date: 2027-01-03
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "20270103_0039"
down_revision = "20270103_0038"
branch_labels = None
depends_on = None


def _cols(conn, table_name: str) -> set[str]:
    return {c["name"] for c in sa.inspect(conn).get_columns(table_name)}


def _has_table(conn, table_name: str) -> bool:
    return sa.inspect(conn).has_table(table_name)


def upgrade() -> None:
    conn = op.get_bind()

    # 1. Extend ai_usage_logs
    if _has_table(conn, "ai_usage_logs"):
        ai_cols = _cols(conn, "ai_usage_logs")
        if "provider" not in ai_cols:
            op.add_column("ai_usage_logs", sa.Column("provider", sa.String(), nullable=True, server_default="groq"))
        if "latency_ms" not in ai_cols:
            op.add_column("ai_usage_logs", sa.Column("latency_ms", sa.Integer(), nullable=False, server_default="0"))
        if "status" not in ai_cols:
            op.add_column("ai_usage_logs", sa.Column("status", sa.String(), nullable=False, server_default="ok"))
        if "error_code" not in ai_cols:
            op.add_column("ai_usage_logs", sa.Column("error_code", sa.String(), nullable=True))

    # 2. Extend support_tickets
    if _has_table(conn, "support_tickets"):
        st_cols = _cols(conn, "support_tickets")
        if "ticket_type" not in st_cols:
            op.add_column("support_tickets", sa.Column("ticket_type", sa.String(), nullable=False, server_default="support"))
        if "priority" not in st_cols:
            op.add_column("support_tickets", sa.Column("priority", sa.String(), nullable=False, server_default="P2"))
        if "sla_due_at" not in st_cols:
            op.add_column("support_tickets", sa.Column("sla_due_at", sa.DateTime(timezone=True), nullable=True))
        if "assigned_to" not in st_cols:
            op.add_column("support_tickets", sa.Column("assigned_to", sa.String(), nullable=True))

    # 3. Extend profiles
    if _has_table(conn, "profiles"):
        pr_cols = _cols(conn, "profiles")
        if "beta_flags" not in pr_cols:
            op.add_column("profiles", sa.Column("beta_flags", sa.Text(), nullable=True))
        if "last_active_at" not in pr_cols:
            op.add_column("profiles", sa.Column("last_active_at", sa.DateTime(timezone=True), nullable=True))

    # 4. Extend payments
    if _has_table(conn, "payments"):
        pm_cols = _cols(conn, "payments")
        if "promo_code" not in pm_cols:
            op.add_column("payments", sa.Column("promo_code", sa.String(), nullable=True))
        if "discount_inr" not in pm_cols:
            op.add_column("payments", sa.Column("discount_inr", sa.Numeric(12, 2), nullable=False, server_default="0"))

    # 5. promo_codes
    if not _has_table(conn, "promo_codes"):
        op.create_table(
            "promo_codes",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("code", sa.String(), nullable=False, unique=True),
            sa.Column("discount_type", sa.String(), nullable=False, server_default="percent"),
            sa.Column("discount_value", sa.Numeric(12, 2), nullable=False, server_default="0"),
            sa.Column("max_redemptions", sa.Integer(), nullable=True),
            sa.Column("redeemed_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("applicable_plans", sa.Text(), nullable=True),
            sa.Column("creator_tag", sa.String(), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default="true"),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column("created_by", sa.String(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        )
        op.create_index("ix_promo_codes_code", "promo_codes", ["code"])
        op.create_index("ix_promo_codes_creator_tag", "promo_codes", ["creator_tag"])

    # 6. promo_redemptions
    if not _has_table(conn, "promo_redemptions"):
        op.create_table(
            "promo_redemptions",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "promo_code_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("promo_codes.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("code", sa.String(), nullable=False),
            sa.Column("user_id", sa.String(), nullable=False),
            sa.Column("plan_id", sa.String(), nullable=True),
            sa.Column("payment_id", sa.String(), nullable=True),
            sa.Column("discount_inr", sa.Numeric(12, 2), nullable=False, server_default="0"),
            sa.Column("creator_tag", sa.String(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        )
        op.create_index("ix_promo_redemptions_promo_code_id", "promo_redemptions", ["promo_code_id"])
        op.create_index("ix_promo_redemptions_code", "promo_redemptions", ["code"])
        op.create_index("ix_promo_redemptions_user_id", "promo_redemptions", ["user_id"])

    # 7. ticket_replies
    if not _has_table(conn, "ticket_replies"):
        op.create_table(
            "ticket_replies",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column(
                "ticket_id",
                postgresql.UUID(as_uuid=True),
                sa.ForeignKey("support_tickets.id", ondelete="CASCADE"),
                nullable=False,
            ),
            sa.Column("sender_role", sa.String(), nullable=False, server_default="admin"),
            sa.Column("sender_id", sa.String(), nullable=True),
            sa.Column("sender_email", sa.String(), nullable=True),
            sa.Column("body", sa.Text(), nullable=False),
            sa.Column("email_enqueued", sa.Boolean(), nullable=False, server_default="false"),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        )
        op.create_index("ix_ticket_replies_ticket_id", "ticket_replies", ["ticket_id"])

    # 8. org_expenses
    if not _has_table(conn, "org_expenses"):
        op.create_table(
            "org_expenses",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("month_key", sa.String(), nullable=False),
            sa.Column("category", sa.String(), nullable=False, server_default="Other"),
            sa.Column("vendor", sa.String(), nullable=False),
            sa.Column("amount_inr", sa.Numeric(12, 2), nullable=False, server_default="0"),
            sa.Column("is_recurring", sa.Boolean(), nullable=False, server_default="false"),
            sa.Column("note", sa.Text(), nullable=True),
            sa.Column("created_by", sa.String(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        )
        op.create_index("ix_org_expenses_month_key", "org_expenses", ["month_key"])

    # 9. admin_audit_logs
    if not _has_table(conn, "admin_audit_logs"):
        op.create_table(
            "admin_audit_logs",
            sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
            sa.Column("admin_id", sa.String(), nullable=False),
            sa.Column("admin_email", sa.String(), nullable=True),
            sa.Column("action", sa.String(), nullable=False),
            sa.Column("target_type", sa.String(), nullable=False),
            sa.Column("target_id", sa.String(), nullable=True),
            sa.Column("diff_note", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        )
        op.create_index("ix_admin_audit_logs_admin_id", "admin_audit_logs", ["admin_id"])
        op.create_index("ix_admin_audit_logs_action", "admin_audit_logs", ["action"])
        op.create_index("ix_admin_audit_logs_target_type", "admin_audit_logs", ["target_type"])
        op.create_index("ix_admin_audit_logs_target_id", "admin_audit_logs", ["target_id"])
        op.create_index("ix_admin_audit_logs_created_at", "admin_audit_logs", ["created_at"])

    # 10. system_feature_flags
    if not _has_table(conn, "system_feature_flags"):
        op.create_table(
            "system_feature_flags",
            sa.Column("key", sa.String(), primary_key=True),
            sa.Column("enabled", sa.Boolean(), nullable=False, server_default="false"),
            sa.Column("label", sa.String(), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("value_text", sa.Text(), nullable=True),
            sa.Column("updated_by", sa.String(), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now()),
        )


def downgrade() -> None:
    conn = op.get_bind()

    for tbl in (
        "system_feature_flags",
        "admin_audit_logs",
        "org_expenses",
        "ticket_replies",
        "promo_redemptions",
        "promo_codes",
    ):
        if _has_table(conn, tbl):
            op.drop_table(tbl)

    if _has_table(conn, "payments"):
        pm_cols = _cols(conn, "payments")
        for c in ("discount_inr", "promo_code"):
            if c in pm_cols:
                op.drop_column("payments", c)

    if _has_table(conn, "profiles"):
        pr_cols = _cols(conn, "profiles")
        for c in ("last_active_at", "beta_flags"):
            if c in pr_cols:
                op.drop_column("profiles", c)

    if _has_table(conn, "support_tickets"):
        st_cols = _cols(conn, "support_tickets")
        for c in ("assigned_to", "sla_due_at", "priority", "ticket_type"):
            if c in st_cols:
                op.drop_column("support_tickets", c)

    if _has_table(conn, "ai_usage_logs"):
        ai_cols = _cols(conn, "ai_usage_logs")
        for c in ("error_code", "status", "latency_ms", "provider"):
            if c in ai_cols:
                op.drop_column("ai_usage_logs", c)
