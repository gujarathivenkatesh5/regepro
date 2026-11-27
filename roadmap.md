# Roadmap — AI platform rebuild
Current request: repair the attached AI ecosystem requirements without deleting production settings or claiming untested connections.
- [x] Reproduce and repair AI credential saving and rotation; keep saved keys separate from tested connections.
- [x] Repair verified authentication, discovery, response validation, diagnostic privacy, model-test permissions and stale-test recovery defects.
- [x] Run AI regression tests and signed-in save/readback checks.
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
