# Independent bulk QR module
- Keep inventory and distribution separate from legacy QR tables; registration creates a new business atomically and never reassigns a claimed QR.
- Store invitation tokens encrypted and compare hashes server-side; Master Admin alone receives share links, while public RPCs return narrow projections.
- Free Basic QR uses a non-AI plan and its public profile ignores subscription expiry; Smart trial activation requires explicit consent and server-side eligibility.
- New branding is centrally loaded only on these new experiences; direct Google QR payloads remain Google URLs rather than platform redirects.
- Activation is login-free (`activateBulkQrPublic` → `bulk_qr_activate_public`); management uses separate secret expiring keys (hash-only in `bulk_qr_manage_links`, sent in the URL fragment of `/qr-manage`), rotatable/revocable, admin-reissuable; a QR ID or invitation token never grants management. Public calls are rate-limited via `bulk_qr_allow`.
- Platform name/phone/CTA/attribution come from `brand_settings` (via `bulk_qr_brand`); `bulk_qr_settings` keeps only logo, trial days and link validity.
- Distribution records are one live `bulk_qr_recipients` row per QR (soft-deleted, never hard-deleted); every admin change goes through `bulk_qr_dist_action` / `bulk_qr_group_action` (one transaction, per-row processed/failed/skipped/protected result) so recall, revoke and delete can never touch an activated business QR.
- "Sending" an invitation only records a manual share (no provider is connected); never show delivery success that a provider did not confirm.
- Leads (`bulk_qr_leads`, one per QR + mobile) are created by DB code only: the `bulk_qr_events` trigger on `activated` (Free Basic and Smart AI alike), and `bulk_qr_capture_lead` after explicit visitor consent; opens/scans are engagement events, never leads. Stage/view/funnel rules live in `distribution.ts` (tests `src/test/bulk-qr-distribution.test.ts`).
- Admin notifications are written only by DB triggers/`bulk_qr_notify` with an idempotent `event_key`; reads, read-marks and mutes are per admin via `distribution.functions.ts`.
- Lead activity and QR events are append-only (trigger), so audit history cannot be edited.
- Revoked records (Smart `removed_mode='revoked'`, bulk `status='revoked'`, revoked batches/campaigns) are filtered out in the database query of every normal loader and appear only via `src/lib/revoked.functions.ts` / `RevokedRecords`; restore goes through `bulk_qr_restore_revoked` (fresh token, blocks business-linked/expired/revoked parents) — keeps revoked data out of active totals while history stays.
- Admin actions map to granular permissions in `permissions.ts` (tests `src/test/revoked-permissions.test.ts`), checked server-side by `requirePerm` (`src/lib/admin-perms.server.ts`) and again in SQL; every sensitive result goes to append-only `admin_action_audit` — default-deny, UI hiding is cosmetic only.

- The bulk QR distribution screens live in `src/components/bulk-qr/distribution/` (never a folder named `dist`, which `.gitignore` excludes and breaks the published build).
