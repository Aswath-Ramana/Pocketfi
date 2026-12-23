---
trigger: model_decision
description: "Apply whenever handling auth, JWTs, secrets, .env files, CORS, or user-input validation."
---

# Security & Environment Rules

## Secrets & Environment Files
- Never hardcode API keys, database URLs, JWT secrets, or OAuth client secrets in source code, tests, docs, or configs.
- Commit only `.env.example` templates with placeholder values. Ensure `.gitignore` ignores `.env`, `.env.local`, and `.env.*.local`.
- Frontend apps must use only `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, and `VITE_API_BASE_URL`. Never expose `DATABASE_URL` or any service-role/secret key in `apps/*`.

## Logging & Data Protection
- Never log `Authorization` headers, raw JWTs, passwords, database connection strings, or PII.
- Return sanitized error messages to clients; keep diagnostic detail server-side without leaking secrets or stack traces.
- Enforce strict V1 exclusion: reject/avoid collecting FIDOK vault fields (PAN, Aadhaar, passport, card numbers).

## CORS & Input Validation
- Configure FastAPI `CORSMiddleware` from the explicit `CORS_ORIGINS` allowlist (`http://localhost:5173,http://localhost:5174` locally). Never combine `allow_origins=["*"]` with `allow_credentials=True`.
- Validate all incoming payloads with Pydantic v2 constraints (enums, min/max bounds, decimal precision, date ranges).
- Validate JWTs exclusively with asymmetric JWKS (`PyJWKClient`, cached ~300s, `algorithms=["ES256", "RS256"]`, `audience="authenticated"`, `issuer="${SUPABASE_URL}/auth/v1"`).
