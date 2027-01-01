"""Asset pricing status and manual refresh API endpoints."""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.security import get_current_user
from app.models.finance import Asset
from app.services.pricing.pricing_service import refresh_user_asset_prices

router = APIRouter(prefix="/pricing", tags=["Asset Pricing"])


def _fmt_decimal(value: Decimal | None) -> str | None:
    if value is None:
        return None
    return str(value)


@router.get("/assets")
def list_asset_pricing_statuses(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    user_id = current_user["user_id"]
    assets = db.query(Asset).filter(Asset.user_id == user_id).all()
    return [
        {
            "id": str(asset.id),
            "name": asset.name,
            "asset_class": asset.asset_class,
            "symbol": asset.symbol,
            "scheme_code": asset.scheme_code,
            "isin": asset.isin,
            "units": _fmt_decimal(asset.units),
            "weight_grams": _fmt_decimal(asset.weight_grams),
            "purity": asset.purity,
            "currency": asset.currency,
            "current_value": _fmt_decimal(asset.current_value),
            "last_valid_price": _fmt_decimal(asset.last_valid_price),
            "price_source": asset.price_source,
            "priced_at": asset.priced_at.isoformat() if asset.priced_at else None,
            "price_status": asset.price_status or "manual",
        }
        for asset in assets
    ]


@router.post("/refresh")
async def refresh_asset_prices(
    current_user: dict = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    user_id = current_user["user_id"]
    result = await refresh_user_asset_prices(db, user_id)
    return result.to_dict()
