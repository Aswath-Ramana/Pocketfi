"""API endpoints for net worth snapshots and contribution/market attribution."""

from __future__ import annotations

from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.services.snapshots import (
    capture_user_snapshot,
    compute_snapshot_deltas,
    get_snapshot_series,
)
from app.services.snapshots.snapshot_engine import _serialize_snapshot

router = APIRouter(prefix="/snapshots", tags=["Snapshots"])


class SnapshotCaptureRequest(BaseModel):
    snapshot_type: str = "manual"
    as_of: Optional[date] = None


@router.get("")
def list_snapshots(
    limit: int = Query(default=90, ge=1, le=3650),
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    items = get_snapshot_series(db, user_id, limit=limit)
    return {"snapshots": items, "count": len(items)}


@router.get("/deltas")
def get_snapshot_deltas(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    return compute_snapshot_deltas(db, user_id)


@router.post("/capture")
def capture_snapshot(
    payload: SnapshotCaptureRequest | None = None,
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_id = current_user["user_id"]
    req = payload or SnapshotCaptureRequest()
    row = capture_user_snapshot(
        db,
        user_id,
        snapshot_type=req.snapshot_type or "manual",
        as_of=req.as_of,
    )
    return _serialize_snapshot(row)
