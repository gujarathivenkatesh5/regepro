# ReviewGeniePro — Universal Business Growth OS

A full-stack, multi-tenant **Business Growth OS** for local businesses, multi-branch brands, agencies/resellers, and enterprises — ready for **self-hosted production deployment on a Hostinger KVM 4 VPS** (Ubuntu 24.04 LTS).

---

## Core Modules & Capabilities

### 1. AI Review & Reputation Engine
- **Customer Review Flow (`/r/<id>` & `/review/<BID>`)**: Zero review-gating — Google and all enabled review destinations remain accessible for every rating. Supports service selection, optional staff recognition, tone/language controls, and server-side prompt generation.
- **Place-Name Protection & Private Feedback**: Preserves local place names across AI drafts while capturing low-rating constructive feedback privately for owners.
- **Owner-Owned Google Business Profile (GBP / Google My Business)**: Direct OAuth 2.0 per business owner for review sync, profile updates, and owner-approved replies. Unconfigured providers stay hidden from business owners until **Master Admin** enables and approves them in `/api-center?tab=oauth`.

### 2. Smart Connect (QR & NFC) & Bulk QR Distribution
- **Smart Connect (`/admin/smart-connect`)**: Redesigned dashboard with print-ready QR batch studio, live activation centre, NFC chip encoding status, product & stock alerts, order fulfilment, and revoked/retired record tracking.
- **Bulk QR Distribution (`/admin/bulk-qr`)**: Redesigned acquisition hub with hero KPIs, 5-stage conversion funnel, batch generator (up to 5,000 codes), search/filter inventory with print color controls, CSV/ZIP/A4 PDF exports, campaign/batch progress tracking, contact imports, leads, notifications, and platform branding.
- **QR Lifecycle & Retention**: Strict 90-day recovery window and cryptographic retirement preventing code reuse.

### 3. Complete Loyalty, Retention & Footfall Growth Engine
- **Wallet-Independent Web Loyalty**: Works directly via mobile web & QR without requiring Apple or Google Wallet credentials (wallets remain optional delivery channels).
- **Program Builder (StampPass Suite)**: Stamp cards, points programs, visit-based rewards, prepaid visit packs, prepaid wallet, memberships & VIP tiers, cashback, referrals, gift cards, and vouchers.
- **Multi-Location & Proximity Marketing**: Branch-level geofences, proximity marketing radius rules, festival/occasion campaigns, customer segments, and footfall analytics.

### 4. Universal Business Operations & Industry Capabilities
- **Database-Driven Capability Engine**: Adapts navigation, setup wizards, dashboards, and modules per industry (e.g., Restaurants get POS, tables, QR ordering, KOT/BOT & KDS; Photography Studios get multi-day shoots, crew allocation, equipment kits & contracts — never restaurant KOT).
- **Operations Suite**: Restaurant floor & table management, POS billing, KOT/BOT kitchen & bar display, inventory & suppliers, recipes, reservations/queues, universal equipment/asset checkout, quotations, and contracts.
- **Worldwide Business OS (`/portal/<token>`)**: Multi-currency, global tax readiness calculator, client portal with SHA-256 signed document approvals, and Universal Business Feature Customisation Engine.

### 5. CRM, Attendance, Workforce & Appreciation
- **CRM & Sales Pipeline**: Customer profiles, lead ingestion, follow-ups, quotations, invoices, and sales reports.
- **Smart NFC Attendance**: Combined registered NFC tag + server-side Haversine GPS geofence verification, challenge/nonce anti-replay protection, shifts, leaves, HR documents, and payroll staging.
- **Staff Appreciation**: Per-staff QR codes routing recognition and feedback directly to team scorecards.

### 6. Digital Presence, Media Library & Enterprise Theming
- **Public Surfaces**: Digital Business Card (`/card/<BID>`), Micro-Shop / Online Ordering (`/shop/<BID>`, `/order/<BID>`), Hospitality Booking (`/stay/<BID>`), and block-based Landing Pages (`/p/<businessId>/<slug>`).
- **Centralized Media Library**: Persistent VPS filesystem storage outside the release directory (`/var/www/reviewgeniepro-data/uploads`) with image optimization, thumbnails, business-level isolation, and S3/R2/MinIO provider abstraction.
- **Global Theme & White-Label Engine**: Multi-collection built-in themes (Professional, SaaS, Luxury, Dark, Light, Colorful, Industry), Master Admin appearance controls, and Business Owner custom theme/branding studio.

### 7. API Management Control Tower & 10 Direct OAuth Connectors
- **Unified `/api-center`**:
  - **Master Admin (Platform-wide)** scope separated from individual business scopes — manages global/provider/business API keys, quotas, rate limits, timeout/retry policies, and Developer Applications.
  - **Business Manager** scope strictly isolated to own-business credentials, diagnostics, and health checks.
  - **15-Category Error Monitoring**, automatic secret redaction, real historical health probe logs, and idempotent retry/dead-letter queue.
- **10 Direct Owner-Scoped OAuth 2.0 Connectors** (`src/lib/social/providers.ts` & `src/lib/social/transport.server.ts`):
  - Google Business Profile (Google My Business / GBP), YouTube, Facebook Pages & linked Instagram, Instagram Login, Threads, LinkedIn, TikTok, X, Pinterest, and WhatsApp Business.
  - All external providers require live Developer App credentials & provider approval entered in `/api-center?tab=oauth`.

### 8. SaaS Reseller, Plans, Affiliates & Master Admin Control Tower
- **Merged Account Status & Plan Control**: Single control plane for subscription plan, account status, setup state, and owner login management.
- **Affiliates, Vouchers & Coupons**: Referral links (`?ref=`), QR codes, commissions, payout approvals, and segregated coupon vs. voucher management.
- **Transactional Email & Domains**: SMTP / Resend integration with admin email templates, delivery logs, and domain configuration.

---

## Self-Hosted Architecture (Hostinger KVM 4 VPS)

| Layer | Technology |
| --- | --- |
| **Web / SSR / API** | TanStack Start (React 19, TypeScript, Vite) → Nitro `node-server` (`.output/server/index.mjs`) |
| **Database** | Self-hosted PostgreSQL 16 with RLS, triggers, and security-definer RPCs (`infra/vps/postgres/00`–`15`) |
| **API & Auth** | Self-hosted PostgREST + GoTrue (email/password & optional Google OAuth) |
| **Cache & Jobs** | Self-hosted Redis 7 + BullMQ worker (`dist-worker/worker/index.js`) |
| **Media Storage** | Persistent local VPS storage (`/var/www/reviewgeniepro-data/uploads`), optional S3/R2/MinIO |
| **Proxy & TLS** | Nginx reverse proxy + Let's Encrypt Certbot + systemd services + UFW / Fail2ban |
| **Payments & AI** | Direct Razorpay API + provider-independent AI service (OpenAI, Gemini, Anthropic, compatible BYOK) |

See additional guides in [`docs/vps-migration/`](docs/vps-migration/):
- [`DEPLOYMENT.md`](docs/vps-migration/DEPLOYMENT.md)
- [`AUDIT_INVENTORY.md`](docs/vps-migration/AUDIT_INVENTORY.md)
- [`SECURITY_CHECKLIST.md`](docs/vps-migration/SECURITY_CHECKLIST.md)
- [`DISASTER_RECOVERY.md`](docs/vps-migration/DISASTER_RECOVERY.md)

---

## Hostinger KVM 4 VPS — 1-Click Deployment

On a fresh **Ubuntu 24.04 LTS** VPS with your domain DNS A-records pointed to the VPS IP:

```bash
git clone https://github.com/gujarathivenkatesh5/regepro.git /opt/reviewgeniepro/repo
cd /opt/reviewgeniepro/repo

sudo bash infra/vps/scripts/one-click-deploy.sh \
  --repo https://github.com/gujarathivenkatesh5/regepro.git \
  --domain reviewgeniepro.app \
  --email admin@reviewgeniepro.app \
  --admin-email admin@reviewgeniepro.app
```

Flags:
- `--skip-ssl` — deploy by IP before DNS is ready.
- `--admin-password '<password>'` — set initial Master Admin password (otherwise generated once).
- `--ai-keys-secret '<secret>'` — preserve an existing encryption key when migrating DB records.

After deployment, configure commercial credentials in `/etc/reviewgeniepro/.env` (template: [`infra/vps/.env.production.example`](infra/vps/.env.production.example)):
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`
- `SMTP_*` or `RESEND_API_KEY`
- `OPENAI_API_KEY` or `GEMINI_API_KEY` (or BYOK keys in `/api-center`)
- Optional: `APPLE_WALLET_*`, `GOOGLE_WALLET_*`

Then restart and verify:

```bash
sudo systemctl restart reviewgeniepro-web reviewgeniepro-worker
curl https://reviewgeniepro.app/api/health
```

### Updating an Existing VPS Deployment

```bash
cd /opt/reviewgeniepro/repo
sudo bash infra/vps/scripts/deploy.sh
```

---

## Local Development & Verification

```bash
# Install dependencies
npm install

# Run unit & business-rule tests
npx vitest run

# Typecheck web & worker
npx tsc --noEmit && npx tsc -p tsconfig.worker.json --noEmit

# Production builds (VPS Node server + BullMQ worker)
npm run build:vps && npm run build:worker

# Start built server & worker locally
node --env-file=.env.local .output/server/index.mjs
node --env-file=.env.local dist-worker/worker/index.js
```

> **Security Note:** Never commit `.env*` files, private certificates, API keys, or backup dumps to Git. Keep commercial deployment repositories **Private** on GitHub.
