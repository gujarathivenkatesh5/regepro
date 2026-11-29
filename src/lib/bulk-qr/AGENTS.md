# Independent bulk QR module
- Keep inventory and distribution separate from legacy QR tables; registration creates a new business atomically and never reassigns a claimed QR.
- Store invitation tokens encrypted and compare hashes server-side; Master Admin alone receives share links, while public RPCs return narrow projections.
- Free Basic QR uses a non-AI plan and its public profile ignores subscription expiry; Smart trial activation requires explicit consent and server-side eligibility.
- New branding is centrally loaded only on these new experiences; direct Google QR payloads remain Google URLs rather than platform redirects.
- Activation is login-free (`activateBulkQrPublic` → `bulk_qr_activate_public`); management uses separate secret expiring keys (hash-only in `bulk_qr_manage_links`, sent in the URL fragment of `/qr-manage`), rotatable/revocable, admin-reissuable; a QR ID or invitation token never grants management. Public calls are rate-limited via `bulk_qr_allow`.
- Platform name/phone/CTA/attribution come from `brand_settings` (via `bulk_qr_brand`); `bulk_qr_settings` keeps only logo, trial days and link validity.
