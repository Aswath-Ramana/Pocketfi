"""Remote read-only MCP server endpoint (`POST /api/mcp`, JSON-RPC 2.0)."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.api.mcp.keys import API_KEY_PREFIX, hash_api_key, mcp_rate_limiter
from app.api.mcp.tools import TOOL_DEFINITIONS, ToolNotAllowedError, execute_read_only_tool
from app.core.database import get_db
from app.core.security import _set_rls_user_context
from app.models.mcp import McpAccessLog, McpApiKey

router = APIRouter(tags=["MCP Server"])

MCP_PROTOCOL_VERSION = "2024-11-05"
MCP_SERVER_INFO = {"name": "pocketfi-mcp", "version": "1.0.0"}


def _jsonrpc_result(req_id: Any, result: dict[str, Any], status_code: int = 200) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"jsonrpc": "2.0", "id": req_id, "result": result},
    )


def _jsonrpc_error(
    req_id: Any,
    code: int,
    message: str,
    status_code: int = 200,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    return JSONResponse(
        status_code=status_code,
        content={"jsonrpc": "2.0", "id": req_id, "error": {"code": code, "message": message}},
        headers=headers,
    )


def _authenticate_mcp_key(request: Request, db: Session) -> McpApiKey:
    auth_header = request.headers.get("authorization") or ""
    if not auth_header.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid Authorization header. Expected 'Bearer pf_...'.",
        )
    plaintext_key = auth_header[7:].strip()
    if not plaintext_key.startswith(API_KEY_PREFIX):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid MCP API key prefix.",
        )
    key_hash = hash_api_key(plaintext_key)
    api_key = db.query(McpApiKey).filter(McpApiKey.key_hash == key_hash).first()
    if api_key is None or api_key.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or revoked MCP API key.",
        )
    _set_rls_user_context(db, api_key.user_id)
    return api_key


def _record_access_log(db: Session, api_key: McpApiKey, tool_name: str, status_code: int) -> None:
    log_entry = McpAccessLog(
        user_id=api_key.user_id,
        key_id=api_key.id,
        tool_name=tool_name,
        status_code=status_code,
    )
    api_key.last_used_at = datetime.now(timezone.utc)
    db.add(log_entry)
    db.commit()


@router.post("/api/mcp")
async def mcp_jsonrpc_endpoint(request: Request, db: Session = Depends(get_db)):
    """Handle JSON-RPC 2.0 MCP requests (`initialize`, `tools/list`, `tools/call`)."""
    api_key = _authenticate_mcp_key(request, db)

    allowed, retry_after = mcp_rate_limiter.allow(str(api_key.id), api_key.rate_limit_per_min)
    if not allowed:
        _record_access_log(db, api_key, "rate_limited", status.HTTP_429_TOO_MANY_REQUESTS)
        return _jsonrpc_error(
            None,
            -32000,
            f"Rate limit exceeded ({api_key.rate_limit_per_min} requests/minute). Retry after {retry_after}s.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            headers={"Retry-After": str(retry_after)},
        )

    try:
        payload = await request.json()
    except Exception:
        _record_access_log(db, api_key, "parse_error", status.HTTP_400_BAD_REQUEST)
        return _jsonrpc_error(None, -32700, "Parse error: invalid JSON body.", status_code=400)

    if not isinstance(payload, dict) or payload.get("jsonrpc") != "2.0" or "method" not in payload:
        _record_access_log(db, api_key, "invalid_request", status.HTTP_400_BAD_REQUEST)
        return _jsonrpc_error(
            payload.get("id") if isinstance(payload, dict) else None,
            -32600,
            "Invalid Request: expected JSON-RPC 2.0 object with 'method'.",
            status_code=400,
        )

    req_id = payload.get("id")
    method = str(payload.get("method"))
    params = payload.get("params") if isinstance(payload.get("params"), dict) else {}

    if method == "initialize":
        _record_access_log(db, api_key, "initialize", 200)
        return _jsonrpc_result(
            req_id,
            {
                "protocolVersion": MCP_PROTOCOL_VERSION,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": MCP_SERVER_INFO,
            },
        )

    if method == "notifications/initialized":
        _record_access_log(db, api_key, "notifications/initialized", 200)
        return _jsonrpc_result(req_id, {})

    if method == "tools/list":
        _record_access_log(db, api_key, "tools/list", 200)
        return _jsonrpc_result(req_id, {"tools": TOOL_DEFINITIONS})

    if method == "tools/call":
        tool_name = str(params.get("name") or "").strip()
        arguments = params.get("arguments")
        if arguments is not None and not isinstance(arguments, dict):
            _record_access_log(db, api_key, tool_name or "tools/call", 400)
            return _jsonrpc_error(req_id, -32602, "Invalid params: 'arguments' must be an object.")

        try:
            data = execute_read_only_tool(db, api_key.user_id, tool_name, arguments)
        except ToolNotAllowedError as exc:
            _record_access_log(db, api_key, tool_name or "unknown", status.HTTP_403_FORBIDDEN)
            return _jsonrpc_error(req_id, -32601, str(exc), status_code=200)

        _record_access_log(db, api_key, tool_name, 200)
        return _jsonrpc_result(
            req_id,
            {
                "content": [{"type": "text", "text": json.dumps(data, default=str)}],
                "structuredContent": data,
                "isError": False,
            },
        )

    _record_access_log(db, api_key, method, status.HTTP_404_NOT_FOUND)
    return _jsonrpc_error(req_id, -32601, f"Method not found: {method}", status_code=200)
