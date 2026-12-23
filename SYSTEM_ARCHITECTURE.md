# Pocketfi — System Architecture

## 1. High-Level Topology

```text
apps/finance-planner (React + Vite + TS + PWA :5173)  \
                                                        --> services/api (FastAPI + Python 3.12) --> Supabase PostgreSQL (RLS)
apps/routine-os      (React + Vite + TS + PWA :5174)  /                       |
                                                                               +--> Supabase Auth JWKS (/.well-known/jwks.json)
packages/ui    (shadcn/ui, tokens, light/dark, tabular-nums)
packages/types (TypeScript interfaces synced from FastAPI OpenAPI)
```

## 2. Monorepo Structure
- `apps/finance-planner` — Wealth & Cashflow Planner frontend
- `apps/routine-os` — Daily Routine & Life OS frontend
- `packages/ui` — Shared UI component library & Tailwind design tokens
- `packages/types` — OpenAPI-generated TypeScript contracts
- `services/api` — FastAPI backend, SQLModel/SQLAlchemy models, Alembic migrations, pytest suite

## 3. Authentication & Authorization Flow
1. User signs in via **Supabase Auth (Google OAuth)** in either frontend app using `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
2. Frontend sends `Authorization: Bearer <access_token>` to `services/api`.
3. `services/api` verifies the JWT asymmetrically using `PyJWKClient` against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json` (cached ~300s):
   - Allowed algorithms: `ES256`, `RS256`
   - Required `audience`: `"authenticated"`
   - Required `issuer`: `"${SUPABASE_URL}/auth/v1"`
4. Extracted `sub` claim becomes `user_id` (`uuid.UUID`). All queries filter by `user_id`.

## 4. API Surface
- `GET /api/v1/health` — Public health/readiness check (no PII, no secrets).
- `/api/v1/finance/*` — Authenticated wealth, ledger, budgets, net worth, debt, allocation, goals/FIRE, and read-only summary endpoints.
- `/api/v1/routine/*` — Authenticated today view, habits, health profile, food log, SRS reviews, books, and mindfulness endpoints.

## 5. Database & Multi-Tenancy (Supabase PostgreSQL)
- Every tenant table includes:
  `user_id uuid not null default auth.uid() references auth.users(id) on delete cascade`
- PostgreSQL Row-Level Security (RLS) is enabled on every tenant table using `(select auth.uid()) = user_id` for `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
- Monetary columns use `numeric(14, 2)` (never binary float).
- Schema changes use Alembic expand-and-contract migrations.
