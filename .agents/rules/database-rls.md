---
trigger: model_decision
description: "Apply whenever creating or modifying database tables, SQL migrations, or Supabase RLS policies."
---

# Database & Supabase RLS Rules

## Tenant Isolation Template
Every tenant-owned table MUST define:

```sql
user_id uuid not null default auth.uid() references auth.users(id) on delete cascade
```

Enable Row-Level Security immediately in the same migration:

```sql
alter table public.<table_name> enable row level security;

create policy "<table_name>_select_own"
  on public.<table_name> for select
  using ((select auth.uid()) = user_id);

create policy "<table_name>_insert_own"
  on public.<table_name> for insert
  with check ((select auth.uid()) = user_id);

create policy "<table_name>_update_own"
  on public.<table_name> for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "<table_name>_delete_own"
  on public.<table_name> for delete
  using ((select auth.uid()) = user_id);
```

Wrap `auth.uid()` in `(select auth.uid())` so PostgreSQL evaluates it once per statement instead of once per row.

## Indexing
- Always index tenant-scoped time-series tables on `(user_id, <date_col> desc)` (e.g., `(user_id, transaction_date desc)` or `(user_id, log_date desc)`).
- Add supporting composite indexes for frequent filter columns (e.g., `(user_id, account_id)`, `(user_id, pillar)`).

## Financial Precision & Types
- Use `numeric(14, 2)` (or higher scale where rates/units require it, e.g., `numeric(10, 4)` for interest rates/drift weights) for INR amounts and financial calculations. Never use `real` or `double precision`.
- Store timestamps as `timestamptz` defaulting to `now()`.
- Never store raw PAN, Aadhaar, passport, or card numbers (excluded from V1).
