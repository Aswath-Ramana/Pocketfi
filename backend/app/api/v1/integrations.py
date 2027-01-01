"""API key management routes for read-only MCP integrations."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.mcp.keys import generate_api_key, mcp_rate_limiter
from app.core.database import get_db
from app.core.security import get_current_user
from app.models.mcp import McpApiKey

router = APIRouter(prefix="/integrations", tags=["Integrations"])


class CreateApiKeyRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    rate_limit_per_min: int = Field(default=60, ge=1, le=600)


class ApiKeySummary(BaseModel):
    id: str
    name: str
    key_prefix: str
    scopes: str
    rate_limit_per_min: int
    revoked_at: Optional[str] = None
    last_used_at: Optional[str] = None
    created_at: Optional[str] = None


class CreateApiKeyResponse(ApiKeySummary):
    api_key: str  # Returned ONCE on creation; never stored or returned again.


def _serialize_key(row: McpApiKey) -> dict:
    return {
        "id": str(row.id),
        "name": row.name,
        "key_prefix": row.key_prefix,
        "scopes": row.scopes,
        "rate_limit_per_min": row.rate_limit_per_min,
        "revoked_at": row.revoked_at.isoformat() if row.revoked_at else None,
        "last_used_at": row.last_used_at.isoformat() if row.last_used_at else None,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


@router.get("/api-keys", response_model=list[ApiKeySummary])
def list_api_keys(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List the current user's MCP API keys (never returns key_hash or plaintext key)."""
    rows = (
        db.query(McpApiKey)
        .filter(McpApiKey.user_id == current_user["user_id"])
        .order_by(McpApiKey.created_at.desc())
        .all()
    )
    return [_serialize_key(r) for r in rows]


@router.post("/api-keys", response_model=CreateApiKeyResponse, status_code=status.HTTP_201_CREATED)
def create_api_key(
    payload: CreateApiKeyRequest,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Create a read-only MCP API key and return its plaintext value ONCE."""
    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="API key name cannot be blank.")

    plaintext_key, key_prefix, key_hash = generate_api_key()
    row = McpApiKey(
        user_id=current_user["user_id"],
        name=clean_name,
        key_prefix=key_prefix,
        key_hash=key_hash,
        scopes="read",
        rate_limit_per_min=payload.rate_limit_per_min,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    out = _serialize_key(row)
    out["api_key"] = plaintext_key
    return out


@router.delete("/api-keys/{key_id}")
def revoke_api_key(
    key_id: str,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Revoke an MCP API key owned by the current user by setting `revoked_at`."""
    try:
        parsed_id = uuid.UUID(key_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="API key not found.") from exc

    row = (
        db.query(McpApiKey)
        .filter(McpApiKey.id == parsed_id, McpApiKey.user_id == current_user["user_id"])
        .first()
    )
    if row is None:
        raise HTTPException(status_code=404, detail="API key not found.")

    if row.revoked_at is None:
        row.revoked_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(row)
    mcp_rate_limiter.reset(str(row.id))

    return {"status": "revoked", "id": str(row.id), "revoked_at": row.revoked_at.isoformat()}
