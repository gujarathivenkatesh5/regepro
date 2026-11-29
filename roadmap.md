# Roadmap

## Vouchers, discounts, marketing and Smart QR management
Current request: audit and repair the uploaded master brief using existing records, with strict deleted-QR separation and no destructive customer-data changes.
- [x] Inspect existing modules, live table structure, permissions and QR lifecycle functions; run existing QR/promotion tests.
- [x] Prepare the audit and staged repair plan.
- [x] Repair operational QR filtering and prior-state restoration; add separate owner/admin deleted-review-QR lists and assigned Smart QR owner controls.
- [ ] Preserve required history and permanently reserved QR identifiers; permanent deletion waits on the user's retention requirements.
- [x] Add bulk voucher settings, visibility/expiry validation, QR downloads, sharing/view events and history; verify claiming does not redeem.
- [x] Consolidate existing discounts, plans, deals, credits and campaigns under the admin promotion suite; add marketing issuance limits and lock wallet deductions.
- [ ] Complete payment-module promotion integration, recipient-specific distribution history and credit transfer/reversal workflows.
- [ ] Complete QR destinations, assignments, basic registration/upgrades and evidence-based analytics/incentives.
- [x] Verify Smart QR delete/disabled-link/restore and admin voucher settings/claim/share/download on desktop and mobile; 78 regression tests pass.
- [ ] Verify owner QR recycling, cross-business isolation and bulk lifecycle end-to-end with authorized business fixtures; the administrator tests do not establish owner coverage.

## AI platform rebuild
Current request: complete the uploaded AI-provider and durable request-lifecycle repair without deleting production settings or claiming untested connections.
- [x] Reproduce and repair AI credential saving and rotation; keep saved keys separate from tested connections.
- [x] Repair verified authentication, discovery, response validation, diagnostic privacy, model-test permissions and stale-test recovery defects.
- [x] Run AI regression tests and signed-in save/readback checks.
- [ ] Audit and repair provider request headers, adapter coverage, modality validation, status distinctions, and model lifecycle gaps.
- [ ] Add durable, idempotent AI request history and safe reconciliation where the existing schema and execution paths allow it.
- [ ] Add focused tests for request lifecycle, duplicate submissions, retry classification, and adapter/header validation.
- [ ] Verify protected request history and AI execution paths end-to-end; document live-provider limitations.
- [ ] Live provider certification: blocked until valid credentials are supplied for each provider; current saved Gemini credentials are rejected.
Done: central provider registry + directory seed, Gemini connection repair, address/protocol checks on every save, new two-area AI hub, connection health diagnostics.
Done: AI access modes — per-account-level switches, admin AI Access Management screen, configurable Hybrid order, billing owner on each request.
Open (waiting on user testing with a real key / go-ahead):
- Retire the legacy `ai_routes` table once `ai_feature_routes` covers every task.
- Merge business-side hub (BusinessAiHub) onto the same registry directory.
- Adapters for directory-only providers that need signing (Bedrock, Vertex, Azure per-resource).
- Agency/enterprise-paid billing and parent-managed keys (needs a decision on how agencies are billed).
- Plan-based AI entitlements screen (requests/tokens/spend per plan) and per-user AI permissions inside a business.
- Provider-specific response adapters review (from the AI pipeline file).
