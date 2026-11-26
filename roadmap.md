# Roadmap — AI platform rebuild
Done: central provider registry + directory seed, Gemini connection repair, address/protocol checks on every save, new two-area AI hub, connection health diagnostics.
Open (waiting on user testing with a real key / go-ahead):
- Retire the legacy `ai_routes` table once `ai_feature_routes` covers every task.
- Merge business-side hub (BusinessAiHub) onto the same registry directory.
- Adapters for directory-only providers that need signing (Bedrock, Vertex, Azure per-resource).
