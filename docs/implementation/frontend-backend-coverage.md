# Frontend ↔ Backend Coverage Matrix

| Domain | Frontend File(s) | Backend Endpoint(s) | Status |
|---|---|---|---|
| **HTTP Client & Auth Refresh** | `src/services/api/client.ts`, `src/services/session.ts` | `/api/v1/auth/session/refresh`, `/api/v1/auth/me`, `/api/v1/auth/logout` | Wired |
| **Email/Password + OTP + Reset** | `src/services/api/authApi.ts`, `src/pages/StandalonePages.tsx` | `/api/v1/auth/login`, `/signup`, `/verify-otp`, `/resend-otp`, `/forgot-password`, `/reset-password` | Wired |
| **Google SSO (Clerk)** | `src/services/clerkSso.ts`, `src/components/ClerkWrapper.tsx`, `src/pages/StandalonePages.tsx` | `/api/v1/auth/sso-login` | Wired (Google-only) |
| **Onboarding & Profile** | `src/pages/StandalonePages.tsx`, `src/pages/SettingsPage.tsx` | `/api/v1/auth/onboarding-state`, `/api/v1/auth/profile` | Wired |
| **DPDP Privacy & Account Deletion** | `src/pages/SettingsPage.tsx`, `src/services/api/authApi.ts` | `/api/v1/auth/privacy`, `/api/v1/account/export`, `/api/v1/auth/delete-account` | Wired |
| **Billing & Razorpay** | `src/services/billing.ts`, `src/utils/razorpayCheckout.ts`, `src/components/BillingWidgets.tsx`, `src/pages/BillingResultPage.tsx` | `/api/v1/billing/plans`, `/entitlements`, `/status`, `/manage`, `/checkout`, `/verify`, `/payment-status/{txnid}`, `/promo/redeem`, `/cancel`, `/reactivate` | Wired |
| **Admin Console & Pro Pricing** | `src/pages/AdminPage.tsx`, `backend/app/api/v1/admin.py`, `backend/app/services/billing_pricing_service.py` | `/api/v1/admin/health`, `/admin/users`, `/admin/users/{id}/reset-data`, `/admin/billing/overview`, `/payments`, `/users`, `/users/{id}/plan`, `/pricing`, `/users/{id}/pricing` | Wired (`pro_monthly_inr`, `pro_annual_inr`, `pro_lifetime_inr`) |
| **Accounts & Ledger** | `src/services/api/ledgerAccountsApi.ts`, `src/store/PocketFiContext.tsx` | `/api/v1/accounts*`, `/api/v1/ledger/*`, `/api/v1/parser/sms` | Wired |
| **Portfolio, Goals, Budget & FIRE** | `src/services/api/portfolioGoalsApi.ts`, `src/store/PocketFiContext.tsx` | `/api/v1/portfolio/*`, `/api/v1/goals*`, `/api/v1/budget*`, `/api/v1/fire/*` | Wired |
| **Arthur AI & Proposals** | `src/services/api/billingEngagementApi.ts`, `src/store/PocketFiContext.tsx` | `/api/v1/ai/arthur-chat`, `/api/v1/ai/proposals` | Wired |
| **Public Site, Feedback & Learn** | `src/services/api/publicApi.ts`, `src/pages/public/HomeLandingPage.tsx` | `/api/v1/feedback`, `/api/v1/analytics/event`, `/api/v1/public/learn/lessons`, `/api/v1/public/calculators/{id}` | Wired |
