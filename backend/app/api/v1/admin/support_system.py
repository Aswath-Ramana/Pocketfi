"""Unified Support Inbox, System Health, Audit Logs, and Global Feature Flags."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.admin_auth import record_admin_audit, require_admin
from app.core.config import settings
from app.core.database import get_db
from app.models.admin_ops import AdminAuditLog, SystemFeatureFlag, TicketReply
from app.models.billing import AIUsageLog
from app.models.mcp import McpApiKey
from app.models.pricing import AssetPriceCache
from app.models.user import SupportTicket
from app.services.email import EmailDeliveryError, enqueue_email, smtp_configured

router = APIRouter()

DEFAULT_FLAGS = [
    ("maintenance_banner", "Maintenance Banner", "Display a site-wide maintenance notice banner to users.", False),
    ("arthur_ai_enabled", "Arthur AI Enabled", "Master kill-switch for Arthur AI chat requests.", True),
    ("signups_enabled", "New User Signups", "Allow new user registrations and OTP signups.", True),
]


def _ensure_default_flags(db: Session) -> list[SystemFeatureFlag]:
    existing = {f.key: f for f in db.query(SystemFeatureFlag).all()}
    changed = False
    for key, label, desc, default_val in DEFAULT_FLAGS:
        if key not in existing:
            row = SystemFeatureFlag(key=key, label=label, description=desc, enabled=default_val)
            db.add(row)
            existing[key] = row
            changed = True
    if changed:
        db.commit()
    return sorted(existing.values(), key=lambda x: x.key)


class SupportUpdateRequest(BaseModel):
    status: Optional[str] = None
    priority: Optional[str] = None
    assigned_to: Optional[str] = None


class SupportReplyCreate(BaseModel):
    body: str
    status: Optional[str] = "waiting"


class FeatureFlagPatchRequest(BaseModel):
    enabled: bool
    value_text: Optional[str] = None


@router.get("/support")
def list_support_inbox(
    status: Optional[str] = Query(default=None),
    priority: Optional[str] = Query(default=None),
    ticket_type: Optional[str] = Query(default=None),
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    q = db.query(SupportTicket)
    if status and status != "all":
        q = q.filter(SupportTicket.status == status)
    if priority and priority != "all":
        q = q.filter(SupportTicket.priority == priority.upper())
    if ticket_type and ticket_type != "all":
        q = q.filter(SupportTicket.ticket_type == ticket_type)

    tickets = q.order_by(SupportTicket.created_at.desc()).limit(200).all()
    replies_by_ticket: dict[str, list[dict]] = {}
    if tickets:
        tids = [t.id for t in tickets]
        for rep in (
            db.query(TicketReply)
            .filter(TicketReply.ticket_id.in_(tids))
            .order_by(TicketReply.created_at.asc())
            .all()
        ):
            key = str(rep.ticket_id)
            replies_by_ticket.setdefault(key, []).append(
                {
                    "id": str(rep.id),
                    "sender_role": rep.sender_role,
                    "sender_email": rep.sender_email,
                    "body": rep.body,
                    "email_enqueued": bool(rep.email_enqueued),
                    "created_at": rep.created_at.isoformat() if rep.created_at else None,
                }
            )

    return {
        "tickets": [
            {
                "id": str(t.id),
                "user_id": t.user_id,
                "user_name": t.user_name,
                "user_email": t.user_email,
                "category": t.category,
                "ticket_type": t.ticket_type or "support",
                "priority": t.priority or "P2",
                "status": t.status or "open",
                "subject": t.subject,
                "message": t.message,
                "admin_response": t.admin_response,
                "assigned_to": t.assigned_to,
                "sla_due_at": t.sla_due_at.isoformat() if t.sla_due_at else None,
                "created_at": t.created_at.isoformat() if t.created_at else None,
                "replies": replies_by_ticket.get(str(t.id), []),
            }
            for t in tickets
        ]
    }


@router.patch("/support/{ticket_id}")
def update_support_ticket(
    ticket_id: str,
    payload: SupportUpdateRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    ticket = db.query(SupportTicket).filter(SupportTicket.id == ticket_id).first()
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    changes = {}
    if payload.status:
        if payload.status not in ("open", "in_progress", "waiting", "replied", "resolved"):
            raise HTTPException(status_code=400, detail="Invalid ticket status")
        changes["status"] = {"from": ticket.status, "to": payload.status}
        ticket.status = payload.status
    if payload.priority:
        p = payload.priority.upper()
        if p not in ("P0", "P1", "P2", "P3"):
            raise HTTPException(status_code=400, detail="Priority must be P0-P3")
        changes["priority"] = {"from": ticket.priority, "to": p}
        ticket.priority = p
    if payload.assigned_to is not None:
        ticket.assigned_to = payload.assigned_to
        changes["assigned_to"] = payload.assigned_to

    record_admin_audit(
        db,
        admin_user=current_user,
        action="SUPPORT_TICKET_UPDATE",
        target_type="support_ticket",
        target_id=str(ticket.id),
        diff_note=changes,
    )
    db.commit()
    return {"status": "ok", "ticket_id": str(ticket.id)}


@router.post("/support/{ticket_id}/reply")
def reply_support_ticket(
    ticket_id: str,
    payload: SupportReplyCreate,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    body = (payload.body or "").strip()
    if not body:
        raise HTTPException(status_code=400, detail="Reply body cannot be empty")
    ticket = db.query(SupportTicket).filter(SupportTicket.id == ticket_id).first()
    if not ticket:
        raise HTTPException(status_code=404, detail="Ticket not found")

    email_enqueued = False
    if smtp_configured():
        try:
            enqueue_email(
                db,
                to_email=ticket.user_email,
                subject=f"Re: [#{str(ticket.id)[:8]}] {ticket.subject}",
                body_text=(
                    f"Hi {ticket.user_name},\n\n"
                    f"PocketFi Support replied to your request:\n\n{body}\n\n"
                    f"— PocketFi Support\nsupport@pocketfi.in"
                ),
            )
            email_enqueued = True
        except EmailDeliveryError:
            email_enqueued = False

    reply = TicketReply(
        ticket_id=ticket.id,
        sender_role="admin",
        sender_id=current_user["user_id"],
        sender_email=current_user.get("email"),
        body=body,
        email_enqueued=email_enqueued,
    )
    db.add(reply)
    ticket.admin_response = body
    if payload.status in ("open", "in_progress", "waiting", "replied", "resolved"):
        ticket.status = payload.status
    else:
        ticket.status = "waiting"

    record_admin_audit(
        db,
        admin_user=current_user,
        action="SUPPORT_TICKET_REPLY",
        target_type="support_ticket",
        target_id=str(ticket.id),
        diff_note={"email_enqueued": email_enqueued, "status": ticket.status},
    )
    db.commit()
    db.refresh(reply)
    return {
        "status": "ok",
        "reply": {
            "id": str(reply.id),
            "body": reply.body,
            "email_enqueued": email_enqueued,
            "created_at": reply.created_at.isoformat() if reply.created_at else None,
        },
    }


@router.get("/system-health")
def get_detailed_system_health(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    try:
        db.execute(text("SELECT 1"))
        db_status = "healthy"
        db_detail = "PostgreSQL responding"
    except Exception as exc:
        db_status = "degraded"
        db_detail = exc.__class__.__name__

    last_price = db.query(AssetPriceCache).order_by(AssetPriceCache.updated_at.desc()).first()
    last_ai = db.query(AIUsageLog).order_by(AIUsageLog.created_at.desc()).first()
    mcp_keys_active = db.query(McpApiKey).filter(McpApiKey.revoked_at.is_(None)).count()

    cards = [
        {"key": "database", "label": "PostgreSQL DB", "status": db_status, "detail": db_detail},
        {
            "key": "llm",
            "label": "Arthur AI LLM",
            "status": "healthy" if (settings.GROQ_API_KEY or settings.GEMINI_API_KEY) else "warning",
            "detail": f"Last call: {last_ai.created_at.strftime('%Y-%m-%d %H:%M')}" if last_ai and last_ai.created_at else "Ready (no calls yet)",
        },
        {
            "key": "pricing_cron",
            "label": "Pricing Cron",
            "status": "healthy" if last_price else "warning",
            "detail": f"Last sync: {last_price.updated_at.strftime('%Y-%m-%d %H:%M')}" if last_price and last_price.updated_at else "No price cache yet",
        },
        {
            "key": "backups",
            "label": "SMTP / Outbox",
            "status": "healthy" if smtp_configured() else "warning",
            "detail": "SMTP configured" if smtp_configured() else "SMTP not configured",
        },
        {
            "key": "mcp",
            "label": "MCP Server",
            "status": "healthy",
            "detail": f"{mcp_keys_active} active API keys",
        },
    ]
    return {"checked_at": now.isoformat(), "services": cards}


@router.get("/audit-logs")
def list_audit_logs(
    q: Optional[str] = Query(default=None),
    action: Optional[str] = Query(default=None),
    limit: int = Query(100, ge=1, le=500),
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(AdminAuditLog)
    if action and action != "all":
        query = query.filter(AdminAuditLog.action == action)
    if q and q.strip():
        like = f"%{q.strip()}%"
        query = query.filter(
            (AdminAuditLog.action.ilike(like))
            | (AdminAuditLog.admin_email.ilike(like))
            | (AdminAuditLog.target_type.ilike(like))
            | (AdminAuditLog.target_id.ilike(like))
            | (AdminAuditLog.diff_note.ilike(like))
        )
    rows = query.order_by(AdminAuditLog.created_at.desc()).limit(limit).all()
    return {
        "logs": [
            {
                "id": str(r.id),
                "admin_id": r.admin_id,
                "admin_email": r.admin_email,
                "action": r.action,
                "target_type": r.target_type,
                "target_id": r.target_id,
                "diff_note": r.diff_note,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in rows
        ]
    }


@router.get("/feature-flags")
def list_feature_flags(
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    flags = _ensure_default_flags(db)
    return {
        "flags": [
            {
                "key": f.key,
                "label": f.label,
                "description": f.description,
                "enabled": bool(f.enabled),
                "value_text": f.value_text,
                "updated_by": f.updated_by,
                "updated_at": f.updated_at.isoformat() if f.updated_at else None,
            }
            for f in flags
        ]
    }


@router.patch("/feature-flags/{flag_key}")
def toggle_feature_flag(
    flag_key: str,
    payload: FeatureFlagPatchRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db),
):
    _ensure_default_flags(db)
    flag = db.query(SystemFeatureFlag).filter(SystemFeatureFlag.key == flag_key).first()
    if not flag:
        raise HTTPException(status_code=404, detail="Feature flag not found")

    prev = bool(flag.enabled)
    flag.enabled = payload.enabled
    if payload.value_text is not None:
        flag.value_text = payload.value_text
    flag.updated_by = current_user.get("email") or current_user["user_id"]

    record_admin_audit(
        db,
        admin_user=current_user,
        action="FEATURE_FLAG_TOGGLE",
        target_type="feature_flag",
        target_id=flag_key,
        diff_note={"from": prev, "to": payload.enabled, "value_text": flag.value_text},
    )
    db.commit()
    return {"status": "ok", "key": flag.key, "enabled": bool(flag.enabled), "value_text": flag.value_text}
