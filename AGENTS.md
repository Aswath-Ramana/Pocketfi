# Pocketfi — Agent Engineering Charter

Pocketfi is a commercial, multi-tenant SaaS `pnpm` monorepo containing two focused web apps sharing one FastAPI backend, one Supabase PostgreSQL database, and one design system.

## Monorepo Layout

- `apps/finance-planner` — Wealth & Cashflow Planner (React + Vite + TS + Tailwind + shadcn/ui + Recharts + TanStack Table/Query + PWA)
- `apps/routine-os` — Daily Routine & Life OS (same frontend stack + PWA; read-only finance summary strip from `finance-planner` API)
- `packages/ui` — Shared shadcn/ui components, design tokens, light/dark theme, tabular numerals
- `packages/types` — Shared TypeScript interfaces generated/synced from the FastAPI OpenAPI schema
- `services/api` — FastAPI (Python 3.12) + SQLModel/SQLAlchemy + Alembic + PostgreSQL (Supabase)

## Permanent Workflow

Follow this sequence for every change:

`Understand -> Inspect -> Clarify -> Propose -> Approve -> Implement -> Test -> Document`

1. **Understand** the user goal and constraints.
2. **Inspect** relevant files, git status, and docs before editing.
3. **Clarify** ambiguities instead of guessing.
4. **Propose** a minimal, well-scoped plan with risks and verification steps.
5. **Approve** — wait for explicit user approval before editing code on non-trivial or multi-phase tasks.
6. **Implement** strictly within the approved phase/scope.
7. **Test** all relevant automated checks and document exact commands and results.
8. **Document** status changes in `current-status.md`, architectural decisions in `DECISION_LOG.md`, and known defects in `known-issues.md`.

## Scope Boundaries

- Work strictly phase by phase. Do not start the next phase without explicit approval.
- Do not perform silent refactors, opportunistic renames, or unrelated formatting changes.
- Do not duplicate finance expense tables inside `apps/routine-os`; consume the read-only finance summary endpoint instead.
- **V1 Exclusion**: Never store, model, or accept sensitive FIDOK vault data (raw PAN, Aadhaar, passport, or card numbers) in V1.

## Security Non-Negotiables

- **Auth**: Supabase Auth (Google OAuth) with asymmetric **JWKS** verification (`PyJWKClient` against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`, ~300s cache, `algorithms=["ES256", "RS256"]`, `audience="authenticated"`, `issuer="${SUPABASE_URL}/auth/v1"`). Extract `sub` as `user_id`.
- **Database Isolation**: Every tenant table MUST include `user_id uuid not null default auth.uid() references auth.users(id) on delete cascade` with PostgreSQL Row-Level Security (RLS) enabled using `(select auth.uid()) = user_id` for `SELECT`, `INSERT`, `UPDATE`, and `DELETE`.
- **Secrets & Env**: Never hardcode secrets, never commit `.env`/`.env.local`/`.env.*.local`, never log JWTs or PII.
- **Git Hygiene**: Never create commits or push to remotes without explicit user approval.

## Rule Files

Scoped guidance lives in `.agents/rules/`:
- `backend-api.md` — `services/api/**`
- `frontend-ui.md` — `apps/**, packages/ui/**`
- `database-rls.md` — database tables, SQL migrations, Supabase RLS
- `security-env.md` — auth, JWTs, secrets, `.env`, CORS, input validation
