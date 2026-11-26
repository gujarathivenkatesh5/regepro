# AI infrastructure reliability audit

## Goal
Repair verified failures in the existing AI system without replacing its router, changing saved provider/model selections, or weakening BYOK and tenant controls. The reported `use-mobile.tsx` diagnostic is stale: the file imports its hooks and contains no `React` namespace reference.

## Current configuration
The live configuration has one active provider (Google Gemini) and three active platform keys. The legacy default/studio routes point to `gemini-2.5-flash`, but the current key/model test table has no successful test for that pair; built-in fallback is enabled. I will not alter those saved settings or inspect key values.

## Work
1. **Provider transport:** require an explicit successful stream terminator; detect token-limit truncation; correctly parse chunk-split CRLF; filter Gemini thought parts in both modes; redact the exact saved key from streamed errors; include DNS lookup in timeouts and cancellation.
2. **Verification and isolation:** invalidate key/model certifications after request-affecting provider changes; let generation-only endpoints save keys with discovery marked unsupported and offer manual model entry/testing; retain certification after transient failures; keep key-local authentication, quota, and rate failures from opening a provider-wide circuit.
3. **Duplicate and quota safety:** make supplied request keys an atomic, non-replayable claim using the existing unique idempotency row; never reclaim an unknown running request; check completion-write failures; use stable idempotency keys for retried automation jobs; reserve per-key daily/monthly quota atomically before provider calls through a narrowly granted backend function.
4. **Output integrity:** validate structured AI responses with feature-specific schemas, reject blank/duplicate/incomplete option sets, preserve complete text instead of silently slicing it, and retain Unicode combining marks in review-similarity checks. Do not strip scripts, transliterate, or claim semantic/language correctness that cannot be verified safely.
5. **Verification:** add focused regression tests for each repaired behavior and run the related AI suites. Keep provider calls out of automated tests; a real provider test will run only if authorized. Leave stored routes, keys, business permissions, and existing data unchanged.

## Technical approach
Use existing `ai.server.ts`, `ai-providers.server.ts`, `ai-sse.ts`, AI owner/admin functions, and feature-specific validators; add only the narrow database function needed for atomic key-quota reservations via Lovable Cloud tooling. Do not edit generated clients or repository migration files directly. The audit will report unresolved runtime-only checks separately.
