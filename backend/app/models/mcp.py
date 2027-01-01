"""SQLAlchemy models for read-only MCP API keys and access logs."""

from __future__ import annotations

import uuid

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from app.core.database import Base


class McpApiKey(Base):
    """Per-user hashed API key granting read-only access to the remote MCP server."""

    __tablename__ = "mcp_api_keys"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(String, nullable=False, index=True)
    name = Column(String, nullable=False)
    key_prefix = Column(String, nullable=False)
    key_hash = Column(String, nullable=False, unique=True, index=True)
    scopes = Column(String, nullable=False, default="read", server_default="read")
    rate_limit_per_min = Column(Integer, nullable=False, default=60, server_default="60")
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    last_used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class McpAccessLog(Base):
    """Audit log row persisted for every authenticated MCP request/tool call."""

    __tablename__ = "mcp_access_logs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(String, nullable=False, index=True)
    key_id = Column(
        UUID(as_uuid=True),
        ForeignKey("mcp_api_keys.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    tool_name = Column(String, nullable=False)
    status_code = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
