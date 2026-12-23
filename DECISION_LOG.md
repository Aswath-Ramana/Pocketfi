# Pocketfi — Architecture Decision Log

## ADR-001: Split `pnpm` Monorepo for Two Focused Apps
- **Status**: Accepted (2026-12-23)
- **Context**: Pocketfi serves two distinct daily workflows (Wealth & Cashflow Planning and Daily Routine & Life OS) that share authentication, backend APIs, types, and design tokens.
- **Decision**: Use a single `pnpm` monorepo with `apps/finance-planner`, `apps/routine-os`, `packages/ui`, `packages/types`, and `services/api`.
- **Consequences**: Independent app UX and PWA installability without duplicating UI primitives, API schemas, or backend infrastructure.

## ADR-002: Supabase Auth (Google OAuth) + Asymmetric JWKS Verification over Clerk for V1
- **Status**: Accepted (2026-12-23)
- **Context**: V1 needs low-cost, commercial-ready Google OAuth with tight PostgreSQL RLS integration and minimal third-party lock-in.
- **Decision**: Standardize on **Supabase Auth (Google OAuth)** using `VITE_SUPABASE_PUBLISHABLE_KEY` on the frontends and asymmetric **JWKS** validation (`PyJWKClient`, ~300s cache, `ES256`/`RS256`, `audience="authenticated"`, `issuer="${SUPABASE_URL}/auth/v1"`) in FastAPI.
- **Consequences**: Zero shared HMAC secret rotation burden in FastAPI, native `auth.uid()` support in PostgreSQL RLS, and reduced vendor sprawl compared to Clerk for V1.

## ADR-003: Supabase PostgreSQL with Row-Level Security (RLS)
- **Status**: Accepted (2026-12-23)
- **Context**: Pocketfi is a multi-tenant SaaS handling sensitive financial and personal health data.
- **Decision**: Store all tenant data in Supabase PostgreSQL with `user_id uuid not null default auth.uid() references auth.users(id) on delete cascade` and enforce RLS on every tenant table using `(select auth.uid()) = user_id` for `SELECT`/`INSERT`/`UPDATE`/`DELETE`.
- **Consequences**: Defense-in-depth isolation at the database layer alongside FastAPI `user_id` scoping.
