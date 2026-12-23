---
trigger: glob
globs: "services/api/**"
description: "FastAPI, Pydantic v2, JWKS auth dependency, parameterized queries, Alembic expand-and-contract migrations, and pytest conventions for services/api."
---

# Backend API Rules (`services/api/**`)

## Stack & Structure
- **Runtime**: Python 3.12, FastAPI, Pydantic v2, SQLModel / SQLAlchemy 2.x, Alembic, PostgreSQL (Supabase).
- **Routers**: Organize under `/api/v1/health`, `/api/v1/finance/*`, and `/api/v1/routine/*`.
- **OpenAPI Sync**: Every request/response model must use explicit Pydantic v2 schemas so `packages/types` stays accurately generated from `/openapi.json`.

## Authentication & Authorization
- Verify Bearer tokens with asymmetric **JWKS** validation via `PyJWKClient` against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` (cache ~300s).
- Enforce `algorithms=["ES256", "RS256"]`, `audience="authenticated"`, and `issuer="${SUPABASE_URL}/auth/v1"`.
- Extract `sub` as the authenticated `user_id` (`uuid.UUID`) via a reusable FastAPI dependency.
- Return `401 Unauthorized` on missing, expired, malformed, or invalid-signature tokens without leaking verification internals.

## Data Access & Financial Precision
- Always use parameterized SQLAlchemy/SQLModel queries; never interpolate user input into raw SQL strings.
- Scope all tenant reads and writes by the authenticated `user_id` in addition to PostgreSQL RLS.
- Use `Decimal` / PostgreSQL `NUMERIC` for monetary values (INR). Never use binary `float` for ledger balances or budgets.
- Never model or persist FIDOK vault data (raw PAN, Aadhaar, passport, or card numbers) in V1.

## Migrations (Alembic)
- Follow **expand-and-contract** migrations for zero-downtime evolution: add nullable columns/new tables first, backfill, then enforce constraints and drop legacy columns in a later migration.
- Every tenant table migration must enable RLS and create explicit policies (see `database-rls.md`).

## Testing (`pytest`)
- Put tests under `services/api/tests/`.
- Cover auth dependency rejection paths (missing token, wrong issuer, wrong audience, unsupported alg, expired token), tenant isolation, and core calculation accuracy (e.g., transfer exclusion, FD vs. loan prepayment math, BMR/TDEE).
- Mock JWKS / external Supabase HTTP calls in unit tests; never require live secrets for CI unit tests.
