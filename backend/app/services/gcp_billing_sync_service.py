"""GCP Cloud Billing BigQuery Export sync into org_expenses.

Requires one-time setup in GCP Console:
1. Enable Cloud Billing Export to BigQuery (Standard usage cost).
2. Grant the VM service account (or JSON key) roles/bigquery.dataViewer + roles/bigquery.jobUser.
3. Configure GCP_BILLING_BIGQUERY_PROJECT, GCP_BILLING_BIGQUERY_DATASET, GCP_BILLING_BIGQUERY_TABLE.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.admin_ops import OrgExpense

SYNC_NOTE_PREFIX = "auto-synced from GCP BigQuery billing export"


def gcp_billing_status() -> dict[str, Any]:
    project = (settings.GCP_BILLING_BIGQUERY_PROJECT or "").strip()
    dataset = (settings.GCP_BILLING_BIGQUERY_DATASET or "").strip()
    table = (settings.GCP_BILLING_BIGQUERY_TABLE or "").strip()
    configured = bool(project and dataset and table)

    sdk_installed = False
    try:
        import google.cloud.bigquery  # noqa: F401
        sdk_installed = True
    except ImportError:
        sdk_installed = False

    return {
        "configured": configured,
        "sdk_installed": sdk_installed,
        "project": project or None,
        "dataset": dataset or None,
        "table": table or None,
        "fx_usd_to_inr": float(settings.GCP_BILLING_CURRENCY_TO_INR or 84.0),
    }


def _build_bigquery_client():
    from google.cloud import bigquery

    sa_raw = (settings.GCP_BILLING_SERVICE_ACCOUNT_JSON or "").strip()
    project = (settings.GCP_BILLING_BIGQUERY_PROJECT or "").strip()
    if sa_raw:
        if os.path.isfile(sa_raw):
            return bigquery.Client.from_service_account_json(sa_raw, project=project or None)
        info = json.loads(sa_raw)
        from google.oauth2 import service_account

        creds = service_account.Credentials.from_service_account_info(info)
        return bigquery.Client(credentials=creds, project=project or info.get("project_id"))
    return bigquery.Client(project=project or None)


def sync_gcp_billing_to_expenses(
    db: Session,
    *,
    month_key: str | None = None,
    admin_user_id: str,
) -> dict[str, Any]:
    """Pull month-to-date GCP service costs from BigQuery export and upsert into org_expenses."""
    status = gcp_billing_status()
    if not status["configured"]:
        raise ValueError(
            "GCP BigQuery billing export is not configured. Set "
            "GCP_BILLING_BIGQUERY_PROJECT, GCP_BILLING_BIGQUERY_DATASET, and GCP_BILLING_BIGQUERY_TABLE."
        )
    if not status["sdk_installed"]:
        raise RuntimeError(
            "Optional dependency missing: install `google-cloud-bigquery` in the backend venv to sync GCP billing."
        )

    mk = month_key or datetime.now(timezone.utc).strftime("%Y-%m")
    invoice_month = mk.replace("-", "")
    fq_table = f"`{status['project']}.{status['dataset']}.{status['table']}`"

    from google.cloud import bigquery

    client = _build_bigquery_client()
    query = f"""
        SELECT
            service.description AS service_name,
            currency,
            SUM(cost) + SUM(IFNULL((SELECT SUM(c.amount) FROM UNNEST(credits) c), 0)) AS net_cost
        FROM {fq_table}
        WHERE invoice.month = @invoice_month
        GROUP BY service_name, currency
        HAVING net_cost != 0
        ORDER BY net_cost DESC
    """
    job_config = bigquery.QueryJobConfig(
        query_parameters=[bigquery.ScalarQueryParameter("invoice_month", "STRING", invoice_month)]
    )
    rows = list(client.query(query, job_config=job_config).result())

    synced_count = 0
    total_inr = 0.0
    fx = float(settings.GCP_BILLING_CURRENCY_TO_INR or 84.0)

    for r in rows:
        service_name = (r["service_name"] or "GCP Other").strip()
        currency = (r["currency"] or "USD").upper()
        net_cost = float(r["net_cost"] or 0.0)
        amount_inr = round(net_cost if currency == "INR" else net_cost * fx, 2)
        if amount_inr <= 0:
            continue

        vendor_label = f"GCP · {service_name}"
        existing = (
            db.query(OrgExpense)
            .filter(
                OrgExpense.month_key == mk,
                OrgExpense.category == "GCP",
                OrgExpense.vendor == vendor_label,
            )
            .first()
        )
        note_text = f"{SYNC_NOTE_PREFIX} ({currency} {net_cost:.2f})"
        if existing:
            existing.amount_inr = Decimal(str(amount_inr))
            existing.note = note_text
        else:
            db.add(
                OrgExpense(
                    month_key=mk,
                    category="GCP",
                    vendor=vendor_label,
                    amount_inr=Decimal(str(amount_inr)),
                    is_recurring=True,
                    note=note_text,
                    created_by=admin_user_id,
                )
            )
        synced_count += 1
        total_inr = round(total_inr + amount_inr, 2)

    db.flush()
    return {
        "month_key": mk,
        "synced_rows": synced_count,
        "total_inr": total_inr,
    }
