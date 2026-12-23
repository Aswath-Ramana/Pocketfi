# Pocketfi — Development Workflow

## 1. Phase-by-Phase Delivery
Pocketfi is built strictly phase by phase. After each phase:
1. Automated verification is executed and reported.
2. User fills in any required local `.env` keys and verifies locally.
3. User explicitly approves moving to the next phase.

## 2. Change Lifecycle
`Understand -> Inspect -> Clarify -> Propose -> Approve -> Implement -> Test -> Document`

## 3. Environment Setup (Local)
Copy each `.env.example` to `.env` (or `.env.local` for Vite frontends) and populate values locally. Never commit real `.env` files.
- `services/api/.env` (from `services/api/.env.example`)
- `apps/finance-planner/.env.local` (from `apps/finance-planner/.env.example`)
- `apps/routine-os/.env.local` (from `apps/routine-os/.env.example`)

Standard frontend Supabase env var name: `VITE_SUPABASE_PUBLISHABLE_KEY`.

## 4. Branching & Commits
- Keep changes scoped to the approved phase.
- Do not commit or push without explicit user approval.
- Update `current-status.md` after every phase and `known-issues.md` whenever defects are discovered or resolved.
