import logging
from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel
from typing import Optional, List
from sqlalchemy import func
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.core.security import get_current_user
from datetime import datetime, timezone
from app.core.admin_auth import add_business_days, check_admin, record_admin_audit, require_admin
from app.models.user import SupportTicket, Profile
from app.services.email import send_email

router = APIRouter(tags=["Feedback & Support Tickets"])

class PublicContactRequest(BaseModel):
    name: str
    email: str
    category: str
    subject: str
    message: str


@router.post("/public/contact")
def public_contact(payload: PublicContactRequest, db: Session = Depends(get_db)):
    """Public website contact form — no authentication required."""
    name = (payload.name or "").strip()
    email = (payload.email or "").strip().lower()
    subject = (payload.subject or "").strip()
    message = (payload.message or "").strip()
    category = (payload.category or "Other").strip()

    if not name or not email or not subject or not message:
        raise HTTPException(status_code=400, detail="Name, email, subject, and message are required.")
    if "@" not in email or len(email) > 320:
        raise HTTPException(status_code=400, detail="Please provide a valid email address.")

    ticket = SupportTicket(
        user_id=f"public:{email}",
        user_name=name,
        user_email=email,
        category=category,
        subject=subject,
        message=message,
        status="open",
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)

    ticket_ref = str(ticket.id)[:8]
    receipt_body = (
        f"Hi {name},\n\n"
        f"Thanks for contacting PocketFi. We received your message and will respond as soon as we can.\n\n"
        f"Reference: #{ticket_ref}\n"
        f"Category: {category}\n"
        f"Subject: {subject}\n\n"
        f"Your message:\n\"{message}\"\n\n"
        f"— PocketFi Support\nsupport@pocketfi.in"
    )
    try:
        send_email(to_email=email, subject=f"PocketFi — we received your message [#{ticket_ref}]", body_text=receipt_body)
    except Exception as exc:
        logging.getLogger("pocketfi.feedback").warning("Public contact receipt email failed (#%s): %s", ticket_ref, exc)

    try:
        send_email(
            to_email="support@pocketfi.in",
            subject=f"[Public Contact] [{category}] {subject} — #{ticket_ref}",
            body_text=f"From: {name} <{email}>\nCategory: {category}\n\n{message}",
        )
    except Exception as exc:
        logging.getLogger("pocketfi.feedback").warning("Public contact support email failed (#%s): %s", ticket_ref, exc)

    return {
        "status": "success",
        "message": "Thanks. Your message has been received.",
        "reference": ticket_ref,
    }


class TicketCreateRequest(BaseModel):
    subject: str
    category: Optional[str] = "General"
    message: str
    ticket_type: Optional[str] = None
    priority: Optional[str] = None

class AdminReplyRequest(BaseModel):
    reply_message: str

@router.post("/support/tickets")
def create_support_ticket(
    payload: TicketCreateRequest,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    user_id = current_user["user_id"]
    prof = db.query(Profile).filter(Profile.user_id == user_id).first()

    user_name = prof.name if prof else current_user.get("name", "Valued User")
    user_email = prof.email if prof else current_user.get("email", "user@pocketfi.local")
    cat = (payload.category or "General").strip()
    inferred_type = (payload.ticket_type or "").strip().lower()
    if inferred_type not in ("support", "feedback", "dpdp_grievance"):
        if "dpdp" in cat.lower() or "privacy" in cat.lower() or "grievance" in cat.lower() or "erasure" in cat.lower():
            inferred_type = "dpdp_grievance"
        elif "feedback" in cat.lower() or "feature" in cat.lower() or "suggestion" in cat.lower():
            inferred_type = "feedback"
        else:
            inferred_type = "support"
    priority = (payload.priority or ("P0" if inferred_type == "dpdp_grievance" else "P2")).upper()
    if priority not in ("P0", "P1", "P2", "P3"):
        priority = "P2"
    sla_days = 7 if inferred_type == "dpdp_grievance" else (2 if inferred_type == "support" else 5)
    sla_due = add_business_days(datetime.now(timezone.utc), sla_days)

    ticket = SupportTicket(
        user_id=user_id,
        user_name=user_name,
        user_email=user_email,
        category=cat,
        subject=payload.subject,
        message=payload.message,
        status="open",
        ticket_type=inferred_type,
        priority=priority,
        sla_due_at=sla_due,
    )
    db.add(ticket)
    db.commit()
    db.refresh(ticket)

    # Send receipt email to user from support@pocketfi.in
    receipt_subject = f"Support Ticket Received - [#{str(ticket.id)[:8]}] {payload.subject}"
    receipt_body = (
        f"Hi {user_name},\n\n"
        f"We have received your support request / feedback.\n\n"
        f"Ticket ID: #{str(ticket.id)[:8]}\n"
        f"Category: {payload.category}\n"
        f"Subject: {payload.subject}\n\n"
        f"Your Message:\n"
        f"\"{payload.message}\"\n\n"
        f"Our support team will review it and reply shortly.\n\n"
        f"Best regards,\n"
        f"Quantum PocketFi Support Team\n"
        f"support@pocketfi.in"
    )
    send_email(to_email=user_email, subject=receipt_subject, body_text=receipt_body)

    return {
        "status": "success",
        "message": "Feedback / Support Ticket created successfully!",
        "ticket": ticket
    }

@router.get("/support/tickets")
def list_user_tickets(
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db)
):
    user_id = current_user["user_id"]
    tickets = (
        db.query(SupportTicket)
        .filter(SupportTicket.user_id == user_id)
        .order_by(SupportTicket.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )
    return tickets

@router.get("/admin/support/tickets")
def admin_list_all_tickets(
    limit: int = Query(200, ge=1, le=500),
    offset: int = Query(0, ge=0),
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db)
):
    total_tickets = int(db.query(func.count(SupportTicket.id)).scalar() or 0)
    open_tickets = int(
        db.query(func.count(SupportTicket.id)).filter(SupportTicket.status == "open").scalar() or 0
    )
    replied_tickets = int(
        db.query(func.count(SupportTicket.id)).filter(SupportTicket.status == "replied").scalar() or 0
    )
    tickets = (
        db.query(SupportTicket)
        .order_by(SupportTicket.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

    return {
        "total_tickets": total_tickets,
        "open_tickets": open_tickets,
        "replied_tickets": replied_tickets,
        "tickets": tickets
    }

@router.post("/admin/support/tickets/{ticket_id}/reply")
def admin_reply_ticket(
    ticket_id: str,
    payload: AdminReplyRequest,
    current_user: dict = Depends(require_admin),
    db: Session = Depends(get_db)
):
    ticket = db.query(SupportTicket).filter(SupportTicket.id == ticket_id).first()
    if not ticket:
        raise HTTPException(status_code=404, detail="Support Ticket not found")

    ticket.admin_response = payload.reply_message
    ticket.status = "replied"
    record_admin_audit(
        db,
        admin_user=current_user,
        action="SUPPORT_TICKET_REPLY",
        target_type="support_ticket",
        target_id=str(ticket.id),
        diff_note={"reply_length": len(payload.reply_message or "")},
    )
    db.commit()
    db.refresh(ticket)

    # Send response email directly to user's email from support@pocketfi.in
    reply_subject = f"Re: [Ticket #{str(ticket.id)[:8]}] {ticket.subject}"
    reply_body = (
        f"Hi {ticket.user_name},\n\n"
        f"PocketFi Support has responded to your ticket #{str(ticket.id)[:8]} ({ticket.subject}):\n\n"
        f"---------------------------------------------------\n"
        f"RESPONSE FROM SUPPORT TEAM:\n"
        f"\"{payload.reply_message}\"\n"
        f"---------------------------------------------------\n\n"
        f"Your Original Query:\n"
        f"\"{ticket.message}\"\n\n"
        f"If you have further questions, reply directly to this email.\n\n"
        f"Best regards,\n"
        f"Quantum PocketFi Admin & Support Team\n"
        f"support@pocketfi.in"
    )
    send_email(to_email=ticket.user_email, subject=reply_subject, body_text=reply_body)

    return {
        "status": "success",
        "message": f"Reply sent successfully to {ticket.user_email} from support@pocketfi.in!",
        "ticket": ticket
    }
