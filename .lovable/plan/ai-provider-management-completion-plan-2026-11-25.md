# AI Provider Management Completion Plan

## Confirmed state

- The reported `use-mobile.tsx` TypeScript error is not reproducible: the hook imports React hooks directly and the current typecheck exits cleanly.
- The broader React audit found no unimported runtime calls; several screens and routes still refer to React types through the global namespace, so those will be made explicit.
- The app already has a centralized AI router, encrypted keys, per-business permissions, owner/admin screens, model discovery, and usage records.
- The provider catalogue has 254 entries; 229 remain catalogue-only. The working generation adapters are text-based OpenAI-compatible, Anthropic, and Gemini. Unsupported media/search integrations must remain clearly unconnected.
- Current gaps include platform keys being enabled before testing, manual model approval bypassing a successful generation test, no separate review-reply assignment, unexposed model metadata, and incomplete analytics filtering.

## Build

1. Replace remaining unimported `React.*` type references with explicit type imports; leave the already-correct mobile hook unchanged.
2. Require successful connection tests before enabling provider keys; replacement keys stay off until retested. Require a successful model test before approval or assignment, and reject non-text models in text-generation routes.
3. Add owner-selectable Platform AI, BYOK, and Hybrid preferences, strictly intersected with administrator-granted access. Give review replies their own route while preserving existing prompts and reply approval.
4. Expose the existing model type, capabilities, context/output limits, and price fields with server-side validation. Keep unimplemented modalities visibly unsupported.
5. Add date, provider, model, business, feature, and result filters with pagination for admin and business request history; add complete response-time, failure, fallback, and rate-limit metrics. Return no prompts or credentials, and keep owner queries business-scoped.
6. Add regression coverage, apply only necessary additive database changes, run the full test suite and typecheck, and verify preview behavior. Do not claim a real provider or signed-in admin flow unless it can be exercised with available credentials.

## Technical details

- Extend existing `business_ai_access` preferences and the existing `ai_call_logs` path rather than creating duplicate AI systems.
- Use an additive database function for complete filtered aggregation, callable only by the server-side service role after the existing admin or business permission check.
- Preserve the existing safety rule: ambiguous, rate-limited, timed-out, or server-error generations are not retried or failed over because they may already have been billed.