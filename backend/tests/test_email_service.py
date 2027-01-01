"""Email configuration, outbox, and fail-closed behavior."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy.orm import Session

from app.services.email import (
    EmailDeliveryError,
    OUTBOX_IN_PROGRESS,
    OUTBOX_QUEUED,
    OUTBOX_SENT,
    _claim_email_outbox_rows,
    _reclaim_stale_email_outbox_leases,
    enqueue_email,
    process_email_outbox,
    send_email,
    send_email_sync,
    smtp_configured,
)
from tests.conftest import _postgres_reachable

requires_postgres = pytest.mark.skipif(
    not _postgres_reachable(),
    reason="PostgreSQL not reachable for integration tests",
)


def test_smtp_not_configured_by_default():
    with patch("app.services.email.settings") as mock_settings:
        mock_settings.SMTP_HOST = ""
        mock_settings.SMTP_USER = ""
        mock_settings.SMTP_PASSWORD = ""
        assert smtp_configured() is False


def test_smtp_configured_with_host_only():
    with patch("app.services.email.settings") as mock_settings:
        mock_settings.SMTP_HOST = "127.0.0.1"
        mock_settings.SMTP_USER = ""
        mock_settings.SMTP_PASSWORD = ""
        assert smtp_configured() is True


@patch("app.services.email.smtplib.SMTP")
@patch("app.services.email.settings")
def test_send_email_sync_plain_relay_skips_auth_and_starttls(mock_settings, mock_smtp):
    mock_settings.SMTP_HOST = "127.0.0.1"
    mock_settings.SMTP_PORT = 1025
    mock_settings.SMTP_USER = "local-user"
    mock_settings.SMTP_PASSWORD = "local-pass"
    mock_settings.SMTP_FROM_EMAIL = "support@pocketfi.in"
    mock_settings.SMTP_TIMEOUT_SECONDS = 5.0
    server = mock_smtp.return_value
    server.has_extn.return_value = False

    send_email_sync("a@example.com", "hi", "body")

    server.starttls.assert_not_called()
    server.login.assert_not_called()
    server.sendmail.assert_called_once()


def test_send_email_sync_raises_without_smtp():
    with patch("app.services.email.smtp_configured", return_value=False):
        with pytest.raises(EmailDeliveryError, match="not configured"):
            send_email_sync("a@example.com", "hi", "body")


def test_send_email_returns_false_without_smtp():
    with patch("app.services.email.smtp_configured", return_value=False):
        assert send_email("a@example.com", "hi", "body") is False


@patch("app.services.email.send_email_sync")
@patch("app.services.email.enqueue_email")
@patch("app.services.email.smtp_configured", return_value=True)
@patch("app.core.database.SessionLocal")
def test_send_email_delivers_before_returning(mock_session, _configured, mock_enqueue, mock_sync):
    from app.services.email import OUTBOX_QUEUED

    db = MagicMock()
    mock_session.return_value = db
    row = MagicMock()
    row.status = OUTBOX_QUEUED
    row.attempts = 0
    mock_enqueue.return_value = row

    assert send_email("a@example.com", "hi", "body") is True
    mock_sync.assert_called_once_with("a@example.com", "hi", "body", None)
    assert row.status == OUTBOX_SENT


def test_reclaim_stale_email_outbox_leases_resets_to_queued():
    from app.models.finance import EmailOutbox

    now = datetime.now(timezone.utc)
    row = EmailOutbox(
        to_email="u@example.com",
        subject="S",
        body_text="B",
        status=OUTBOX_IN_PROGRESS,
        leased_until=now - timedelta(minutes=1),
    )
    db = MagicMock()
    db.query.return_value.filter.return_value.all.return_value = [row]
    _reclaim_stale_email_outbox_leases(db, now)
    assert row.status == OUTBOX_QUEUED
    assert row.leased_until is None
    db.commit.assert_called_once()


@patch("app.services.email.settings")
def test_claim_email_outbox_rows_uses_skip_locked(mock_settings):
    mock_settings.EMAIL_OUTBOX_LEASE_SECONDS = 120
    db = MagicMock()
    row = MagicMock()
    row.attempts = 0
    query = db.query.return_value
    query.filter.return_value.order_by.return_value.limit.return_value.with_for_update.return_value.all.return_value = [
        row
    ]
    now = datetime.now(timezone.utc)
    claimed = _claim_email_outbox_rows(db, now=now, limit=5, max_attempts=5)
    assert claimed == [row]
    assert row.status == OUTBOX_IN_PROGRESS
    assert row.leased_until == now + timedelta(seconds=120)
    assert row.attempts == 1
    query.filter.return_value.order_by.return_value.limit.return_value.with_for_update.assert_called_once_with(
        skip_locked=True
    )
    db.commit.assert_called_once()


@patch("app.services.email.send_email_sync")
@patch("app.services.email.smtp_configured", return_value=True)
@requires_postgres
def test_process_email_outbox_marks_sent(mock_configured, mock_sync, db: Session):
    from app.models.finance import EmailOutbox

    db.query(EmailOutbox).filter(EmailOutbox.status.in_([OUTBOX_QUEUED, "failed"])).delete(
        synchronize_session=False
    )
    db.commit()

    row = EmailOutbox(
        to_email="user@example.com",
        subject="Test",
        body_text="Hello",
        status=OUTBOX_QUEUED,
    )
    db.add(row)
    db.commit()

    count = process_email_outbox(db, limit=10)
    assert count == 1
    mock_sync.assert_called_once()
    db.refresh(row)
    assert row.status == OUTBOX_SENT


@patch("app.services.email.smtp_configured", return_value=True)
@requires_postgres
def test_enqueue_email_idempotent_key(mock_configured, db: Session):
    first = enqueue_email(
        db,
        to_email="u@example.com",
        subject="S",
        body_text="B",
        idempotency_key="otp:1",
    )
    second = enqueue_email(
        db,
        to_email="u@example.com",
        subject="S",
        body_text="B",
        idempotency_key="otp:1",
    )
    db.commit()
    assert first is not None
    assert second is not None
    assert first.id == second.id
