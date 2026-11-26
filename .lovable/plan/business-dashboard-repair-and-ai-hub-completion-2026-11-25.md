# Business dashboard repair and AI Hub completion

## Scope and audit findings

Complete file-20 in the imported repository, preserving existing providers, models, encrypted keys, integrations, branding, review links, and working behavior. Deliver one continuous implementation pass, not separate releases.

The current mobile hook imports `useEffect` and `useState` directly from React. Its cited line does not reproduce the reported UMD-global error. No build-error log is currently available; do not label a new build as verified from that absence.

Three completed source reviews establish the findings below. These are source-established defects or specification gaps, not reproduced production incidents. Full live permissions, branch isolation, provider connectivity, and persistence still require verification.

**Existing implementations to retain:** shared AI provider registry/adapters, model discovery/testing, encrypted multiple keys, task routing and bounded failover, business capability checks, usage logs, owner chunked import, transactional setup saving, industry screens, review destinations and invitations.

**Confirmed dashboard defects:**
- Four implemented industry screens are absent from both desktop and mobile navigation.
- Failed team/services reads become empty setup inputs; saving can replace real records with empty lists.
- Feedback failures appear as an empty inbox; organisation failures remain on a loading skeleton.
- Feedback, generic record search/export/reference lists, finance totals, and Smart Connect metrics use capped client-side datasets without completeness guarantees.
- Notification reads/writes and some supporting queries ignore errors.
- Several clipboard actions announce success before copying succeeds.
- AI/reply settings refreshes can replace unsaved drafts.

**Confirmed AI gaps:** no Master Admin importer; owner import lacks mixed-provider editable previews and autonomous processing; owner gateway controls are narrower than admin; independent business strategies, random/weighted selection, backoff/cooldowns, and existing-key label editing are missing. Branch configuration, key groups, granular inheritance, and complete feature routing need extension and verification rather than assumptions of parity.

**Maintainability findings:** dynamic database access discards generated types; duplicate error helpers and an unused compatibility export exist. Large modules are a regression risk, not automatically a defect. No independent security scan was part of these reviews.

## Dashboard fixes and verification

| Page/module | Cause and implementation | Database/permission impact | Verification |
|---|---|---|---|
| Owner navigation | Include Industry tools in the merged section model; retain category visibility and accepted tabs | Preserve existing tool permissions | Each eligible tool selectable on desktop/mobile and after refresh |
| Setup | Reject failed business/team/service reads; prohibit saving unavailable supporting data | Retain authenticated atomic save and ownership checks | Failed read cannot cause replacement; successful save reloads unchanged team/services |
| Feedback | Explicit failure/retry; server search/filter/pagination and complete summaries | Tenant-scoped reads/aggregates | Failure is not empty; records beyond 1,000 searchable; totals match fixtures |
| Organisation | Separate loading/error/empty states and retry | Existing branch/department access | Failed query exits skeleton; retry and create/edit reload work |
| Finance/Smart Connect | Date-filtered database aggregates, complete counts and paged detail reads | Owner financial access; admin-only global metrics | Records beyond previous caps included; failed query cannot show valid zero totals |
| Generic records | Server filtering/paging, searchable reference selection, complete export in chunks | Preserve module/tenant access; validate dynamic inputs | Later-page records searchable/exportable; no silent truncation |
| Notifications | Check every read/mutation; show failure and retry; success only after persistence | Own-user policies retained | Rejected writes never appear successful; saved state reloads |
| Clipboard/settings | Reuse copy helper; protect dirty drafts from background refresh | No schema change | Clipboard rejection shown honestly; refetch does not overwrite edits |

Audit remaining owner menus/actions against the brief during implementation and fix concrete sibling defects using the same patterns. Split only affected responsibilities where necessary; do not redesign functioning pages or perform unrelated cleanup.

## AI Hub parity checklist

Reuse shared provider/model/key forms, validation, adapters, and configuration services, with a scope-aware permission layer.

| Capability | Current admin / owner | Required completion |
|---|---|---|
| Provider catalog | Shared registry / active authorized subset | Same supported catalog subject to grants; preserve IDs and explicit support status |
| Provider configuration | Advanced headers/auth/timeouts/retries / basic gateways | Authorized owner equivalents without global-provider edits |
| Models | Discovery/testing / discovery/testing | Shared search, capabilities, default/task/backup selection, supported parameters |
| Multiple encrypted keys | Both implemented | No artificial count caps; add label editing, groups, metadata and independent tests |
| Strategies | Global priority/round-robin/least-used / uses global strategy | Business/branch strategy with priority, round-robin, least-used, random, weighted |
| Routing | Primary/backup task routing exists | Explicit eligible key/group selection, branch inheritance, actual feature-call routing |
| Failover | Bounded retry/failover exists | Bounded exponential backoff, persisted cooldown and safe rate/quota handling |
| Usage/logs | Implemented | Scoped health, test history, tokens, request errors; costs only with known pricing |
| Import | Individual admin keys / single-provider browser loop | Shared secure mixed-provider workflow with admin global scope |

Catalog coverage: OpenAI, Gemini, Anthropic, DeepSeek, Groq, Mistral, xAI, Cohere, Perplexity, OpenRouter, Together, Fireworks, Hugging Face, Azure, Bedrock, Vertex, Ollama and custom compatible endpoints. Use a real supported adapter/auth method for each; do not claim an OpenAI-compatible adapter supports a provider's different protocol. Unsupported operations stay explicitly unavailable pending implementation or genuine configuration. Local/private endpoints must not bypass gateway host protections.

Trace every existing AI call site, including review/reply/analysis, marketing/SEO/social, catalogue/menu/service/business copy, support/FAQ, and messaging content. Each must apply permitted task, business/branch scope, selected model and eligible credential. Preserve server-authored review prompts and no-review-gating.

## Master Admin and owner bulk import

Add Master Admin → AI Hub → API Key Management → Bulk Import, using shared owner/admin import UI and secure server services.

- Paste, TXT, CSV, JSON and environment formats; provider-specific formats only where supported. Automatically chunk large input with infrastructure byte limits, not stored-key or total-batch caps.
- Explicit provider mapping plus detection only when unambiguous. Editable labels/provider assignments, removable rows, masked credentials, validation, duplicate, connection and import statuses.
- Secure ingestion: encrypt credentials before durable staging; never persist raw uploads, credentials in job metadata, or secret-bearing error text. Clear browser/raw temporary buffers after ingestion.
- Scope-aware keyed fingerprints; skip duplicates by default, safe duplicate metadata, explicit confirmation for replacement, never silent overwrite.
- Individual/selected/all connection tests using real provider operations. Untested imports remain inactive; failed tests do not become connected.
- Durable queue with leased/idempotent chunk processing, retry/backoff, progress, cancellation and resumable failed records. Work continues after the page closes; preserve existing import history. Choose the supported Cloud worker/scheduler mechanism after its runtime guidance is loaded.
- Safe per-record results, job history and audit events; no raw credentials returned after ingestion. Expire encrypted temporary payloads after completion/cancellation according to documented retention.

## Branch configuration and permission control

Extend existing AI tables additively for branch overrides, key/group assignments and test history. Business defaults apply unless an authorized branch override exists; show inherited versus overridden settings and allow reverting an override.

Enforce branch membership/access before configuration reads, writes, tests and generation. A key may be business-wide or assigned to selected branches; unauthorized branches must not receive its configuration or use it.

Extend the existing ten capabilities rather than create a second permission system: provider catalog/configuration, models, key create/edit/delete/test/group/priority, strategies/failover, tasks/prompts, bulk import, usage/cost/logs and branch settings. Resolve global and plan defaults, business overrides, role grants and user permissions server-side; explicit revocations take precedence and grants never create key-count caps. Admin edits require existing platform permission checks. Owner controls cannot alter global settings or other tenants.

## Technical implementation and security

- Read existing architecture rules and runtime/server-function/schema/role guides before affected backend changes. Keep internal operations in authenticated TanStack server functions and external callbacks in verified public handlers.
- Inspect live schema/migration history before additive migrations. Reuse provider IDs, encrypted-key formats, existing access tables, audit infrastructure and import jobs; avoid duplicate systems.
- Add indexed scoped aggregate functions, branch/group references, strategy/cooldown fields, import records/leases and test histories only where needed. Validate ownership and assignments; enable RLS and explicit grants on every new public object.
- Privileged credential access only after caller authorization; never use client-side permissions as enforcement. Preserve safe host/DNS checks, secret encryption and fail-closed webhook validation.
- Gradually replace untyped access on changed paths with typed repositories or validated dynamic schemas. No broad adapter rewrite solely for style.
- Record structural decisions in AGENTS.md and track completion in roadmap.md. Keep existing unrelated/external tasks accurately marked rather than declaring the entire historical roadmap finished.

## Testing and final acceptance

1. Add focused regression tests for every changed business rule: scope/grants/inheritance, no key-count caps, weighted/random eligibility, cooldown/backoff, import duplicates/retries, aggregate boundaries and setup failed-read protection.
2. Test format parsing, mixed-provider edits, masking, malformed inputs, denied direct calls, cross-business/branch access, explicit duplicate replacement and secret-free errors/audits.
3. Run changed tests, then the full existing suite; inspect actual preview build/runtime signals. Do not run a manual project build/typecheck outside the harness.
4. Walk real signed-in owner/admin flows: navigation, setup, feedback, branches, notifications, report/search/export, key management, import continuation after page close, permissions, routing and read-back after saving. Check desktop/mobile and light/dark without redesign.
5. Test actual provider generation/model discovery with available authorized credentials; no simulated success. Check public review/QR/invitation flows without hiding Google at any rating. Run security checks and resolve actionable findings in scope.
6. Report executed test counts, observed persistence and denied access, migration results and any unverified acceptance items. Commit the completed implementation without publishing automatically.

**External verification dependencies:** real admin/owner/branch sessions, genuine provider credentials and provider-specific account setup. Request only missing access/configuration through secure tools. Never fabricate authorization, provider support, delivery, or a passed end-to-end check. Existing live payment/refund actions remain outside this request and will not be triggered.