# ReviewGeniePro implementation and portability checkpoint

Verified on 19 December 2026. This is a checkpoint, not whole-platform production certification.

## Protection boundary

The owner confirmed **no recoverable backup yet**. No database schema, policy, data, storage permission, job cadence, credentials, connections or production infrastructure were changed in this phase. Production structural changes are blocked by the owner's backup prerequisite. Existing settled records and files remain untouched. No publishing is authorized.

For a production data export, use Lovable **More → Database → Manage → Settings → Export data**. An export alone does not prove recovery: securely retain it, verify coverage for identities and files separately, and exercise recovery in an isolated environment before authorizing structural changes. Do not reset this production project to test recovery.

## Verified improvements

- Setup logos, QR activation logos, staff photos and Design Studio upload paths share bounded browser-side encoding. Logos and square staff photos are at most 50 KiB; design images at most 250 KiB. Dimensions are at most 512, 256 and 1600 pixels respectively. Unsupported, empty, oversized and unreadable files are rejected without overwriting saved values. Existing URLs/data URLs and private asset references still work.
- The public Queue Board refreshes only its own query, not the entire route. Active counters retain five-second updates; idle/failed reads use thirty seconds. Hidden-tab background polling is disabled, requests share a query key, manual refresh does not cancel/restart an existing request, and stale numbers carry an error notice.
- Owner Overview and Customer Review Drafts no longer scan all their matching records every five seconds: refresh is thirty seconds while visible, with manual refresh. Failed reads no longer present a valid empty export; exports are disabled when either drafts or tracking events are unavailable. Complete-read reporting remains for now; moving aggregates to SQL requires the blocked structural work.
- Owner Overview and its shared statistic/section cards use solid theme-token surfaces rather than glass. Existing controls, themes and data sources stay intact. Signed-in browser checks confirmed the requesting account but were denied access to the selected business; its dashboard listed no accessible businesses. Permissions were not widened. Owner Overview, Setup UI and staff/QR activation upload flows therefore remain unverified as authorized business users; the common encoding logic was exercised in a browser.
- Existing branded icons and manifest are reused. The manifest now supports standalone installation. Customer Wallet and owner Overview offer the real browser prompt only when supplied, otherwise instructions. The generated offline worker is registered only outside dev/preview/iframes, supports `?sw=off`, caches hashed code as used, never stores dynamic HTML (including the home page, which can vary by sign-in), and never caches private account/customer HTML or requests to application APIs. Offline pages show a connection-required notice and the official platform support contact; they never claim a queued stamp/payment. Existing installed users may need reinstalling to pick up changed manifest fields.

## Evidence, not savings claims

Browser encoding exercised a 3,608,818-byte synthetic PNG: logo 37,508 bytes, design 235,706 bytes, square avatar 23,966 bytes. These are test-image measurements, not production traffic/credit savings. Browser checks exercised signed-out Queue Board and manual refresh, invalid-image rejection, installation instructions, manifest/icons and absence of preview service-worker registration. Full regression suite: 159 files / 1,421 tests passed. The initial full run found the PWA virtual-module test configuration missing; the test configuration was corrected and the complete suite rerun successfully. A temporary production build generated `dist/client/sw.js` with no `client/`-prefixed precache URLs. An isolated browser test installed the actual generated worker, fetched synthetic private HTML online, confirmed it never entered Cache Storage, and confirmed offline navigation showed the safe fallback without private text. Actual installation on physical phones, published offline behavior and measured Cloud-credit reduction remain unverified.

## Current database inventory (read-only)

Live catalog query: 307 public tables, 2 public views, 1,087 policies, 602 public `pg_proc` entries (includes trigger functions and different signatures), and 428 noninternal public-table triggers. Do not equate all `pg_proc` entries with user-facing RPC endpoints. Earlier audit routine/trigger counts used different definitions; inventory the exact target definitions before migration.

All 24 businesses currently have empty logo fields. Historical base64-logo migration is therefore not applicable to current business rows; no old image cleanup was attempted. Existing Design Studio objects must not be deleted without reference and recovery checks.

Slow-query statistics still identify portfolio totals, global review-draft counts/date filters, ordered services/team and workplace lookups. Statistics are cumulative and do not measure CPU or credit savings. Current indexes cover `(business_id)` for services/team and `(business_id, created_at DESC)` for drafts, not the global date filter or combined service/team sort. Candidate indexes require representative plans, backup confirmation and controlled migration. RLS wrapping is not blindly applied; current service/team policies already delegate to scoped functions.

## Background jobs (cadence preserved)

| Job | Verified UTC schedule |
|---|---|
| Affiliate held commission approval | 02:23 daily |
| Review QR expiry cleanup | 02:27 daily |
| Affiliate coupon reminders | 02:29 daily |
| AI log cleanup | 02:30 daily |
| Wallet synchronization | 02:33 daily |
| Automations | 02:34, 08:34, 14:34, 20:34 daily |
| Google review synchronization | 02:36 daily |
| AI model synchronization | Sunday 02:39 |

A configured start is not proof of successful useful work or an extra billable compute hour. Keep financial hold, expiry, refund and pass consistency rules. No frequency reduction is claimed or applied.

## External infrastructure readiness package

This is documentation only. No independent project has been provisioned or tested.

Use existing `drizzle/migrations` as the authoritative ordered schema history, including SQL functions, policies, triggers, indexes, extensions and seed/configuration dependencies. Do not copy repository metadata, reset migration history or hand-edit generated types. Validate a fresh isolated target against current catalog definitions because deployed changes and historical files can differ. Keep credentials out of any package.

### Auth

Existing app accounts use the current Auth integration; preserve user UUIDs and relationships. Inventory email/password, identifier login, customer email link, Google/Lovable OAuth, reset, verification and sessions. Existing active `auth.users` application triggers call `link_owner_memberships`, `link_staff_on_confirm`, and `grant_main_admin`. Recreating these requires target privileges; they do not authorize changing the managed schema here. Preserve `user_roles` and business authorization. Never match/merge customers solely by unverified mobile text. Mobile OTP recovery remains dependent on a verified provider workflow.

### Configuration and provider adapters

- Browser connection values are generated `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Do not alter them in the live app. Server credentials must never become VITE variables.
- AI calls currently use `src/lib/ai.server.ts` and `@lovable.dev/ai-gateway`; encrypted provider keys depend on `AI_KEYS_SECRET`. Preserve routing, certification, quotas and unknown-outcome no-replay handling. Independent provider adapters must be verified on a target before replacing any live provider.
- OAuth helper: `src/integrations/lovable/index.ts` and `@lovable.dev/cloud-auth-js`. Target redirect/consent configuration must preserve identity mapping, not create replacement business accounts.
- Auth email webhook: `src/routes/lovable/email/auth/webhook.ts`, `@lovable.dev/email-js`. Preserve templates, verification and delivery-event semantics; external email provider setup is not connected by this document.
- Payments: `src/lib/razorpay.server.ts` uses the current Lovable connector gateway. Direct-provider portability must preserve request signing, payment verification, webhook authentication, reconciliation and idempotency; do not replace the functioning transport prematurely.
- Wallet credentials stay server-private. Apple pass certificates and Google issuer/service account require target setup plus physical device tests. Wallet passes mirror the authoritative ledger, never replace it.
- Every business authorizes its own third-party account. Master Admin configures platform applications and centralized Wallet credentials, never proxies a customer's Google/social account.

### Storage and schedules

Inventory private `design-assets`, `hr-documents` and `finance-receipts` references against actual buckets and policies. Source references do not establish bucket existence. Preserve paths, ownership, permissions and file content; verify readback before switching a reference. HR and receipts must never become public. Bucket configuration is separate from SQL migration history. Map managed job targets under `src/routes/api/public/jobs/` and rotate scheduler/webhook credentials on the isolated target without touching production.

### Migration ordering and rollback checklist

1. Verify recoverable production backup, identities/files coverage and isolated recovery.
2. Inventory extensions, tables/types/sequences, functions, views, policies/grants and triggers; preserve internal IDs, BIDs and all histories.
3. Apply authoritative migration order to an isolated target; confirm external privileged-schema prerequisites independently.
4. Import authorized data only after explicit migration approval; never operate on settled source records to simplify the move.
5. Recreate bucket policies, provider configuration, verified OAuth callbacks and authenticated schedules in that target.
6. Test signed-out, customer, owner, staff, organization and Master Admin paths plus cross-tenant denials.
7. Compare counts, identifiers, ledger totals, file checks and integration outcomes. Unknown provider/payment outcomes must not be replayed.
8. Record the cutover/rollback procedure and explicit approval. Current connection remains unchanged until a separately approved migration is tested.

## Remaining full-brief prerequisites

- Backup-gated: new referral campaign model, granular loyalty permissions, customer verified-mobile recovery/merge, expanded reward/sponsor ledgers, notification preference categories/channels/business mutes, consolidated correction records, SQL aggregates/index/RLS changes and missing storage configuration.
- Provider/device-gated: SMS, WhatsApp, web push delivery, independent OAuth/provider accounts, physical Apple/Google Wallet and install tests. No delivery/compliance claims are made.
- Not certified by this phase: every action across the entire module registry, all role combinations, live AI quality, payment/provider publication, full account deletion/recovery and legal compliance. These require their actual workflow tests, not a compile-only claim.

## Rule coverage checked in this phase

The rule is: future images must stay small without replacing saved records, live refresh must not repeatedly reload unrelated information, and offline installation must never expose private data or pretend a business action was saved.

- Setup upload handler and `saveBusinessSetup` validation: read; compressed data URLs remain within the existing server contract. URL-only logos remain unchanged.
- Bulk QR ActivationWizard and registration schema: read; shared logo compressor replaces the unbounded local encoder; no new login requirement.
- StaffTab photo handler: read; preserves square crop and 256px display, adds byte/input limits; records and staff permissions unchanged.
- Design Studio CardEditor upload paths and `uploadDesignImage`: read; every element/background upload uses the same compressed private-asset path. Existing images resolve through `assetUrl` unchanged.
- Print image resolution/export: read; WebP and existing data URLs are rasterized for PNG/PDF as before. Legacy `fileToDataUrl` has no call sites in `src`; it is not an active upload path. Generated QR/artwork PNGs are exports, not stored upload input, and were not recompressed.
- Public Queue Board and `getQueueBoard`: read and signed-out browser exercised; query-scoped refresh, existing narrow public RPC unchanged. Customer queue route contains no interval refresh to fix.
- Owner Overview/Drafts: read; thirty-second visible refresh/manual retry and error-aware export. SQL-side aggregation remains blocked by backup prerequisite.
- Root, manifest, wallet/overview install controls and generated worker: read; dev browser confirms no worker; isolated generated-worker test confirms private HTML exclusion. Physical installation and production publication are not claimed.
- Background job cadence: verified through schedule metadata; unchanged. No database function, role, grant or settled record was modified.
