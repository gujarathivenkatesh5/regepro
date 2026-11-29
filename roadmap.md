# Roadmap

## Vouchers, discounts, marketing and Smart QR management
Current request: audit and repair the uploaded master brief using existing records, with strict deleted-QR separation and no destructive customer-data changes.
- [x] Inspect existing modules, live table structure, permissions and QR lifecycle functions; run existing QR/promotion tests.
- [ ] Prepare and review the detailed repair plan before database and application implementation.
- [ ] Repair QR operational filtering, lifecycle permissions, owner controls and the separate Deleted QR Codes section.
- [ ] Preserve required history and permanently reserved QR identifiers; permanent deletion waits on the user's retention requirements.
- [ ] Complete voucher issuance, sharing, validation, atomic redemption and audited reversal workflows.
- [ ] Integrate centralized admin and business-owner discounts, plans, deals, credit ledgers and campaigns without duplicate modules.
- [ ] Complete QR destinations, assignments, basic registration/upgrades and evidence-based analytics/incentives.
- [ ] Verify all requested workflows with authorized disposable fixtures and document remaining external-service limitations.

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
