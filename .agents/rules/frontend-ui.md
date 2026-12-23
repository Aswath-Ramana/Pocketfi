---
trigger: glob
globs: "apps/**, packages/ui/**"
description: "React, TypeScript strict mode, shadcn/ui + Tailwind tokens, responsive design, UI states, accessibility, and tabular numerals for apps and shared UI."
---

# Frontend & UI Rules (`apps/**, packages/ui/**`)

## Stack & Type Safety
- React + Vite + TypeScript with `strict: true` (no untyped `any` without explicit justification).
- Share UI primitives, theme tokens, and light/dark mode through `packages/ui`.
- Import API request/response interfaces from `packages/types` (generated from FastAPI OpenAPI). Never hand-duplicate backend DTOs.
- Use `VITE_SUPABASE_PUBLISHABLE_KEY` (never legacy anon or service-role keys) and `VITE_SUPABASE_URL` / `VITE_API_BASE_URL` from `import.meta.env`.

## Styling & Design Tokens
- Use Tailwind CSS and `shadcn/ui` components styled via semantic design tokens (support both light and dark themes).
- Always apply `tabular-nums` to currency amounts, percentages, balances, counts, macro figures, and numeric table columns.
- Prefer Recharts for data visualizations and TanStack Table + TanStack Query for structured data and server state.

## Responsiveness & States
- Design mobile-first and verify clean layouts across mobile, tablet, and desktop viewports.
- Every data-fetching view must explicitly handle all four states:
  1. **Loading** (skeletons or subtle indicators)
  2. **Empty** (clear guidance and primary CTA)
  3. **Error** (actionable retry message without raw stack traces)
  4. **Success** (formatted data with appropriate feedback on mutations)

## Accessibility & App Boundaries
- Provide accessible labels (`aria-label` or visible `<label>`) for icon-only buttons, inputs, dialogs, and charts.
- Maintain keyboard navigability and sufficient color contrast in both light and dark themes.
- `apps/routine-os` displays only a read-only finance summary strip fetched from the `finance-planner` API; do not duplicate expense/ledger tables there.
