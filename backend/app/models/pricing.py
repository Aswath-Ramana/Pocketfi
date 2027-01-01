"""Global asset price cache model."""

from __future__ import annotations

import uuid

from sqlalchemy import Column, DateTime, Numeric, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.sql import func

from app.core.database import Base


class AssetPriceCache(Base):
    __tablename__ = "asset_price_cache"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    instrument_key = Column(String, nullable=False, unique=True, index=True)
    asset_class = Column(String, nullable=True)
    price = Column(Numeric(15, 4), nullable=False)
    currency = Column(String, nullable=False, default="INR", server_default="INR")
    source = Column(String, nullable=False)
    priced_at = Column(DateTime(timezone=True), nullable=False)
    status = Column(String, nullable=False, default="fresh", server_default="fresh")
    metadata_json = Column(Text, nullable=True)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
