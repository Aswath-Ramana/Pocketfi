"""Statement upload size cap (413) and extension allowlist (415) tests."""

from __future__ import annotations

import io

from tests.conftest import auth_headers_for, create_test_profile


def test_upload_rejects_unsupported_extension_with_415(db, api_client):
    profile = create_test_profile(db)
    headers = auth_headers_for(db, profile)

    res = api_client.post(
        "/api/v1/parser/file-preview",
        files={"file": ("malware.exe", io.BytesIO(b"MZ..."), "application/octet-stream")},
        headers=headers,
    )
    assert res.status_code == 415


def test_upload_rejects_oversized_payload_with_413(db, api_client, monkeypatch):
    from app.api.v1 import parser as parser_mod

    monkeypatch.setattr(parser_mod, "MAX_UPLOAD_BYTES", 1024)  # 1 KB cap for fast test
    profile = create_test_profile(db)
    headers = auth_headers_for(db, profile)

    oversized = b"date,amount,description\n" + (b"2026-10-01,100,coffee\n" * 100)
    res = api_client.post(
        "/api/v1/parser/file-preview",
        files={"file": ("statement.csv", io.BytesIO(oversized), "text/csv")},
        headers=headers,
    )
    assert res.status_code == 413
