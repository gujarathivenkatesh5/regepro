# Roadmap — Existing Project Audit and Repairs

- [x] File-82: false "AI is not set up" fixed — the message now appears only when no key is saved; untested keys, keys without a tested model, and admin switches each get their own message; "Platform AI" mode falls back to the own key while platform AI isn't approved; saving, replacing or testing a key now runs one real model check so the key can be used straight away. All AI features share one request path, so the fix covers every module.
- [x] File-82: every permanent-delete ID box uses a full text keyboard with exact, case-sensitive matching (shared `ConfirmIdInput`); the database already re-checks the typed ID.
- [ ] File-82: demo business ID change (currently 123456, referenced by 170+ tables and printed QR codes) — waiting on the user's choice.
- [ ] File-82: live key/model tests and a real generation not run here (provider charges); needs the owner to press Test on their key.

- [x] File-81: fixed AI model discovery so live/realtime and agent-style provider entries use catalogue-supported model types; model-save errors now report safe constraint diagnostics. Confirmed the AI Hub already exposes protected log cleanup; no live provider calls or non-AI module changes.
- [x] File-80: audited AI provider/model flows, strict structured outputs, Unicode, streaming completion, error isolation, idempotency, quota reservations, public rate gates, and automation retries; focused tests passed 109/109 and the build passed. Applied Cloud migrations for atomic key reservations/idempotency claims, normalized similarity, and rejecting overlong review text. No live provider requests were made.
- [ ] File-80: live provider generation/streaming verification waits for explicit authorization because requests may incur provider charges.
- [ ] File-80: custom-gateway DNS-rebinding risk remains; address validation rejects private DNS answers, but the server runtime cannot pin DNS for fetch.

- [x] File-79: compared the full brief with existing setup, CRM, booking, public-page, and AI systems; retained existing workflows instead of rebuilding them.
- [x] File-79: checked React namespace references; `use-mobile.tsx` imports its hooks directly and missing `ReactNode` imports elsewhere are explicit.
- [x] File-79: corrected phone inquiries to the accepted contact method and added a regression test.
- [x] File-79: connected public review drafting to SSE, cancellation, and partial-text handling; no live provider call was made because it may incur usage charges.
- [x] File-79: split review/card public reads into surface-specific queries; both mobile pages returned HTTP 200, with no production timing claim from dev preview.
- [x] File-79: applied free-first ordering to live route pools after rotation and added routing tests.
- [x] File-79: documented remaining scope: email delivery needs a provider credential; category authoring, calendar views, and durable web-vitals monitoring remain unbuilt; local AI needs a public HTTPS tunnel.
- [x] Restored narrow anonymous profile reads and restricted them to completed, undeleted businesses outside suspended/archived/inactive status; booking availability uses the public booking function.

- [x] File-76: added `business_custom_links` table + Custom Links manager in Business Setup → Contact & Social, integrated public active links on Public Customer Portal (`/card/$businessId`) and Landing Pages (`/p/$businessId/$slug`).
- [x] File-76: fixed category/subcategory display on public review and profile pages, added loading/error/retry and hidden-category preservation in `IndustryPicker`.
- [x] File-76: upgraded AI Review Draft with staged status, cancel support, Edited badge, Clear button, word count, punctuation pauses, request locking, and parallelized backend prerequisite checks.
- [x] File-76: upgraded QR generators (`QrTab`, `PublicLinksTab`, `InviteTab`) with native image/link Share, WhatsApp share, Copy image, JPG export, and immediate inline QR preview for Staff/Attribution QRs.
- [ ] File-76: live email delivery for new lead notifications requires connecting an email provider API key (in-app owner notifications are active).
- [x] File-77: added free-first model ordering (`isFreeModel`, `sortPoolFreeFirst`) in `ai-features.ts` for automatic task allotment; centralized multi-provider Custom AI API Hub, discovery, testing, failover, quotas, and own-key-first isolation are already active across all roles/plans.
- [ ] File-77: local AI endpoints require a public HTTPS tunnel (private/localhost addresses remain blocked server-side for SSRF security).

- [x] File-75: repaired complete reads, retry states, QR search/selection/bulk reporting/printing, offer targets, NFC registration/error reporting, stock refresh, orders, and settings/audit; preserved existing permissions and permanent codes.
- [x] File-75: 681 regression tests passed; real UI verified QR CSV/print, inactive/active destination, archive/restore, stock 10, order ₹199/tracking, recorded NFC write/verify/lock/readback, configuration save, mobile and read-failure retry. Delegated Smart Connect-only access and database missing-offer refusal verified; disposable fixtures and grants removed.
- [ ] File-75: physical NFC writing/readback/locking requires a real chip and compatible device; provider generation remains blocked by provider billing/quota, not a Smart Connect code defect.

- [x] Read the attached audit brief, inventory existing modules, run baseline tests and inspect live pages.
- [x] Compare recent promotion frontend/server/database contracts and write the one-pass plan.
- [x] Repair promotion permissions, inactive roles, tenant boundaries, retries and reversal in the database.
- [x] Repair authenticated calls, public reads, validation and complete reporting.
- [x] Connect independent staff/owner Promotions navigation and authorized manual redemption/history.
- [x] Repair unavailable/error states, accessible controls and list navigation.
- [x] Run regression tests and authorized/unauthorized browser/database flows; clean disposable data and access.
- [x] Record verification coverage and external limitations; commit changes.
- [x] Platform audit before reseller work (report in .lovable/reviews/platform-audit-before-reseller.md); fixed payouts, rejected-referral commissions and silent save failures.
- [ ] Full SaaS reseller programme (admin / business / agency / enterprise / reseller) and site-wide database review — waiting on the user to pick which pieces come first
- [x] AI Chat with saved private conversations (brief file-63); gap review in .lovable/reviews/ai-ecosystem-brief-gap-review.md
- [x] All 50 business categories with sub-types, business models and operating structures (picker in setup, admin enable/rename, owner custom sub-type)
- [x] AI-key-first onboarding step (admin decides whether skipping is allowed)
- [x] Regroup business + admin AI Hub into clear sections
- [x] Fix all errors found (typecheck, tests, linter, logs)
- [x] File-73: implement 10-character alphanumeric business IDs throughout the app, preserving existing links and records.
- [x] File-73: repair complete, scoped model testing and task assignment, and diagnose AI denial/unavailable states.
- [x] File-73: regression suite and signed-in owner Model Library flow verified; secure Gemini key lists 65 models but generation is denied by Google's billing requirement. Owner test run pauses on zero quota without assigning failed models.
- [ ] File-73: verify successful live generation and completed task assignment after the user restores Google billing/quota; admin screen remains unverified without admin account access.
- [x] File-74: automatic complete model discovery on key changes and bounded hourly refresh; own-key defaults with recorded admin-funded approval; exact-key responding-model activation; complete request lists, admin/owner alerts, unread counts and read actions.
- [x] File-74: 672 regression tests passed; signed-in disposable business request → admin bell → approval → requester bell and permission readback verified, with no page errors; QA business and temporary admin role removed. Agency/enterprise AI uses existing authorized linked-business scopes, not a new organization-wide key store.
- [ ] File-74: live provider discovery/generation success still depends on valid provider credentials and billing/quota; no new credential or successful paid generation was supplied in this request.
- [x] File-84: one Business ID (`businesses.id`) shown everywhere; QR / link code (BID) and record reference (BUS-…) labelled as aliases; all three verified to open the same business.
- [x] File-84: lost connections / failed address lookups no longer un-verify a working model.
- [ ] File-84: real model test must be pressed on the published site (the build sandbox cannot reach the address checker).
- [ ] File-84: moving the demo business's QR codes/links to the owner's real business waits for the owner to name that business.
