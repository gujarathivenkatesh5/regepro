# ReviewGeniePro — Complete Migration & Dependency Audit Inventory

Generated from repository commit `91f0739` (`https://github.com/umrudrayya-spec/rudraads.git`) on 2026-12-20.

## 1. Application Scale

| Metric | Count | Notes |
|---|---:|---|
| Route files (`src/routes/`) | 113 | Marketing, SEO/India directory, Auth, Public Review/QR/Card/Landing, Loyalty/Wallet, Bookings/Queue/Shop/Stay, Owner Dashboard, Staff Workplace, Organizations, Master Admin, API/Webhooks/Cron/PassKit/Storage |
| Lib files (`src/lib/`) | 325+ | Business logic, server functions, AI hub, wallets, CRM, loyalty, affiliates, SEO, i18n |
| SQL migrations (`drizzle/migrations/`) | 248 | `0000_foundation_roles_businesses_feedback.sql` → `0247_security_fix_batch_dec20.sql` |
| Public tables (`types.ts`) | 312 | 307 recorded in Dec 19 live catalog snapshot; drift from migrations `0243–0247` |
| Public views | 2 | `customer_points`, `stock_levels` |
| Public RPC signatures | 434 | 433 unique function names (`loyalty_source_action` overloaded) |
| Public enums | 3 | `app_role`, `smart_code_status`, `subscription_status` |
| RLS policies (Dec 19 snapshot) | 1,087 | Preserved 100% natively in self-hosted PostgreSQL 16 + PostgREST |
| Non-internal triggers (Dec 19 snapshot) | 428 | Preserved 100% natively (incl. 3 `auth.users` triggers) |
| Files using `@supabase/supabase-js` or `@/integrations/supabase/*` | 258 | Preserved cleanly via self-hosted PostgreSQL + PostgREST + GoTrue + VPS `/storage/v1` |
| `.realtime` / `.channel(` / `.functions.invoke` usages | 0 | No Supabase Realtime or Edge Functions used anywhere |

## 2. Lovable Cloud Dependency Replacement Map

| Existing Lovable/Cloud Dependency | Previous Location | Self-Hosted VPS Replacement | Status |
|---|---|---|---|
| `@lovable.dev/vite-tanstack-config` (Cloudflare Worker target) | `vite.config.ts` | `vite.config.vps.ts` (pure TanStack Start + Nitro `node-server` preset) | Replaced for VPS builds (`npm run build:vps`) |
| `@lovable.dev/ai-gateway` (built-in AI fallback) | `src/lib/ai.server.ts`, `scripts/translate-site.ts` | `src/lib/ai-builtin.server.ts` (direct OpenAI, Gemini, Anthropic, or OpenAI-compatible HTTP + SSE streaming) | Replaced |
| `@lovable.dev/cloud-auth-js` (OAuth broker) | `src/integrations/lovable/index.ts`, `src/routes/auth.tsx`, `src/routes/wallet.tsx` | `src/lib/oauth.ts` (direct GoTrue Google OAuth with own Google Cloud credentials) | Replaced |
| `@lovable.dev/email-js` (managed email webhook) | `src/routes/lovable/email/auth/webhook.ts` | `src/lib/email.server.ts` (SMTP via `nodemailer` or optional Resend API, reusing all 6 React Email templates) | Replaced |
| `@lovable.dev/webhooks-js` | `package.json` only (0 imports) | Removed from `package.json` | Removed |
| `connector-gateway.lovable.dev/razorpay` | `src/lib/razorpay.server.ts` | Direct `https://api.razorpay.com/v1` HTTP Basic Auth (`RAZORPAY_KEY_ID` + `RAZORPAY_KEY_SECRET`) | Replaced |
| `LOVABLE_CRON_SECRET` | `src/integrations/supabase/cron-auth.ts`, 4 job routes | `src/lib/cron-auth.server.ts` (`CRON_SECRET` / `CRON_SECRET_PREVIOUS`, legacy fallback preserved) | Replaced |
| Managed Supabase Database | Cloud Postgres | Self-hosted PostgreSQL 16 + `infra/vps/postgres/00-init-supabase-compat.sql` | Ready for VPS |
| Managed Supabase Auth | Cloud GoTrue | Self-hosted `supabase/gotrue:v2.167.0` with SMTP & Google OAuth | Ready for VPS |
| Managed PostgREST | Cloud REST API | Self-hosted `postgrest/postgrest:v12.2.3` enforcing all 1,087 RLS policies | Ready for VPS |
| Managed Supabase Storage (`hr-documents`, `finance-receipts`, `design-assets`) | Cloud Storage | `src/routes/storage/v1/$.ts` (VPS persistent disk `/var/lib/reviewgeniepro/storage` + PostgreSQL `storage.objects` RLS) | Implemented |
| Managed `pg_cron` / scheduled HTTP triggers | Cloud schedules | `src/worker/index.ts` (BullMQ repeatable scheduler + async workers backed by Redis 7) | Implemented |

## 3. PostgreSQL Extensions & Special Dependencies

- **Created/required extensions:** `pgcrypto` (in `extensions` schema: `gen_random_bytes`, `hmac`), `pg_trgm` (in `extensions` schema: `similarity`).
- **Built-in Postgres 16:** `gen_random_uuid()` (237 occurrences).
- **Zero dependency on:** `realtime`, `pg_net`, `vault`, `pgsodium`, `vector`, `citext`, `postgis`, `graphql`, `uuid-ossp`, `hstore`.
- **`auth.users` application triggers (MUST be preserved on migration):**
  - `link_owner_memberships`
  - `link_staff_on_confirm`
  - `grant_main_admin`
- **`cron` compatibility:** `infra/vps/postgres/00-init-supabase-compat.sql` provides a `cron` schema shim so historical migrations calling `cron.schedule`/`cron.unschedule` execute cleanly without requiring the `pg_cron` C extension; actual execution is driven by the BullMQ worker.

## 4. Background Jobs (Exact UTC Schedules Preserved)

| Job Name | Type | UTC Schedule | Execution Path |
|---|---|---|---|
| `approve-held-affiliate-commissions` | DB Maintenance | `23 2 * * *` | BullMQ worker → `SELECT public.approve_held_commissions()` |
| `review-qr-purge-expired` | DB Maintenance | `27 2 * * *` | BullMQ worker → `SELECT public.review_qr_purge_expired()` |
| `affiliate-coupon-expiry-reminders` | DB Maintenance | `29 2 * * *` | BullMQ worker → `SELECT public.coupon_expiry_reminders()` |
| `purge-expired-ai-logs` | DB Maintenance | `30 2 * * *` | BullMQ worker → `SELECT public.purge_expired_ai_logs()` |
| `wallet-sync` | App Job | `33 2 * * *` | BullMQ worker → `runBackgroundJob("wallet-sync", "schedule")` |
| `automations` | App Job | `34 2,8,14,20 * * *` | BullMQ worker → `runBackgroundJob("automations", "schedule")` |
| `google-review-sync` | App Job | `36 2 * * *` | BullMQ worker → `runBackgroundJob("google-review-sync", "schedule")` |
| `ai-model-sync` | App Job | `39 2 * * 0` | BullMQ worker → `runBackgroundJob("ai-model-sync", "schedule")` |

## 5. Preserved Modules & External Integrations

- **Business Growth OS:** Reviews, AI review generation, AI replies, SEO optimization, multilingual support (`site-i18n`), QR/NFC, Smart Connect, staff-wise QR appreciation, negative feedback, Google review monitoring.
- **CRM & Operations:** Customers, leads, quotations, invoices, purchase orders, inventory, digital shop, bookings, queue board, hotels/stays, studios, support tickets, approvals, tasks, announcements, attendance kiosk, payroll preparation.
- **Loyalty & Customer Wallet:** Stamp cards, visit packs, points, memberships, VIP/accounts, cashback/balances, personal vouchers, coupons, referrals, web wallet (`/wallet`), admin wallet controls.
- **Apple & Google Wallet:** `.pkpass` signing (`node-forge` + `jszip`), PassKit endpoints (`/api/public/passkit/$`), Google Wallet REST + sync queue. Credentials remain server-private under Master Admin env control.
- **Affiliates & Revenue:** Registration, referral links, QR tracking, leads, commission rules/holds, payouts, coupon attribution, Razorpay checkout + HMAC webhook + refunds + immutable `finance_ledger`.
- **Master Admin Control Tower:** Businesses, users, account controls, subscriptions/plans, permissions center, View-As/Admin Access Mode, AI Provider Hub (BYOK + platform + hybrid), Wallet status, Smart Connect, Audit logs, Jobs & Health.
- **WhatsApp & SMS Note:** Existing app generates `wa.me:` / `sms:` / `mailto:` handoff links only (no live Cloud API provider was implemented). The BullMQ notifications worker provides pluggable Meta WhatsApp Cloud API and SMS webhook adapters that fail cleanly when credentials are not configured — never faking delivery.

## 6. Environment Variables Inventory

All production variables are documented with zero secrets in `infra/vps/.env.production.example`:
- Domain & runtime: `NODE_ENV`, `HOST`, `PORT`, `APP_ORIGIN`, `STORAGE_ROOT`
- PostgreSQL: `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `AUTHENTICATOR_PASSWORD`, `DATABASE_URL`, `PG_POOL_MAX`
- Auth & PostgREST JWTs: `JWT_SECRET`, `SUPABASE_URL`, `VITE_SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- Redis & BullMQ: `REDIS_PASSWORD`, `REDIS_URL`, `REDIS_KEY_PREFIX`
- Security & internal secrets: `CRON_SECRET`, `CRON_SECRET_PREVIOUS`, `INTERNAL_EMAIL_SECRET`, `AI_KEYS_SECRET`
- Built-in AI: `BUILTIN_AI_PROVIDER`, `BUILTIN_AI_MODEL`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `BUILTIN_AI_BASE_URL`, `BUILTIN_AI_API_KEY`
- Razorpay: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- Email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `SMTP_FROM_NAME`, `RESEND_API_KEY`
- Google OAuth & Maps: `GOTRUE_EXTERNAL_GOOGLE_ENABLED`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GOTRUE_URI_ALLOW_LIST`, `GOOGLE_BUSINESS_PROFILE_API_KEY`, `GEOAPIFY_API_KEY`
- Optional WhatsApp/SMS: `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `SMS_PROVIDER_WEBHOOK_URL`, `SMS_PROVIDER_API_KEY`
- Wallets: `APPLE_WALLET_PASS_TYPE_ID`, `APPLE_WALLET_TEAM_ID`, `APPLE_WALLET_P12_BASE64`, `APPLE_WALLET_P12_PASSWORD`, `APPLE_WALLET_WWDR_PEM`, `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_SERVICE_ACCOUNT`
- Backups: `BACKUP_RCLONE_REMOTE`, `BACKUP_ALERT_WEBHOOK_URL`, `BACKUP_RETENTION_DAYS`
