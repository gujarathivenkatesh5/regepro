# AI Hub Completion Plan

## Current State Summary

ReviewGeniePro already has a working text-only AI Hub with centralized routing, multi-key BYOK, Platform/BYOK/Hybrid modes, business AI permissions, model approval and live text testing, filtered usage analytics, key rotation, and AES-GCM key encryption.

The audit against your new AI Hub brief confirmed six genuine gap areas. This plan closes those gaps in one pass without replacing or breaking existing controls.

## What Will Be Built

### 1. Security & Secret Redaction
- Mask secret-bearing custom headers (such as `Authorization`, `x-api-key`, `api-key`, and token headers) in admin responses and UI projections so raw header secrets are never returned after save.
- Add a shared error-redaction helper so caught provider or network errors strip tokens, keys, and sensitive headers before being saved to logs or returned to the UI.
- Tighten custom provider URL validation and keep strict HTTPS, private-address, and redirect-refusal checks.

### 2. Connection Metadata, Custom Endpoints & Operations
- Add optional per-connection fields: organization/project ID, region, API version, and configurable chat and model-discovery endpoint paths.
- Add a "Duplicate configuration" action that copies provider settings without copying any secret keys or secret headers.
- Standardize provider/key health statuses (healthy, degraded, failing, disabled, untested, discovery unsupported) and add a provider circuit breaker that temporarily pauses repeatedly failing providers before falling back.
- Add repeated-failure and budget-threshold notifications visible to admins and business owners.

### 3. Model Discovery & List Scale
- Paginate provider `/models` responses instead of truncating at 500 models.
- Add model aliases and an explicit "discovery unsupported" state for providers that do not expose a `/models` list.
- Allow scheduled/manual model sync to run for enabled BYOK connections in addition to platform keys.
- Add search and pagination to admin and owner configuration and key lists.

### 4. Governance & Owner Controls
- Add per-business provider and model allowlists and capability-level grants in Admin -> AI Hub.
- Allow business owners (with permission) to choose their default model per task directly from the Owner AI Hub.

### 5. Missing Router-Backed AI Tools
- Add dedicated, router-backed text and document tools to the Business Studio / AI Hub:
  - Business profile optimizer
  - SMS writer
  - Competitor research helper (based on user-supplied facts, never invented data)
  - Standalone translator
  - Document summarizer
  - Document data extractor (structured key-value extraction from pasted text)

### 6. Honest Scope for Multimodal & External Services
- Image, video, voice generation, and speech-to-text require live vendor media keys and binary media pipelines; we will wire their capability metadata and clear "requires configured media provider" states rather than simulating media generation.
- Scheduled background cron registration and live third-party provider key testing remain external deployment steps.

## Technical Details

- **Database migration**: add nullable connection metadata columns (`org_id`, `project_id`, `region`, `api_version`, `chat_path`, `models_path`, `discovery_status`, `circuit_open_until`, `consecutive_failures`), `ai_models.alias`, per-business `allowed_provider_ids` / `allowed_model_ids` / `allowed_capabilities`, and failure-alert records in `notifications`.
- **Server modules**:
  - `src/lib/ai-providers.server.ts`: custom endpoint paths, API version/org/project headers, paginated model discovery, and error redaction.
  - `src/lib/ai.server.ts`: circuit breaker checks, allowlist enforcement, explicit timeout on built-in AI calls, and repeated-failure alert emission.
  - `src/lib/ai-admin.functions.ts` and `src/lib/ai-owner.functions.ts`: masked custom-header projections, duplicate-without-secrets action, paginated configuration/key reads, allowlist mutations, and owner default-model updates.
  - `src/lib/studio-prompts.ts` and `src/lib/studio.functions.ts`: prompts and authenticated server functions for the six new text/document tools.
- **UI updates**:
  - `src/components/admin/AiHubPanels.tsx`: connection metadata fields, duplicate action, allowlist controls, unified health badges, and list search/pagination.
  - `src/components/manage/BusinessAiHub.tsx`: owner default-model selector, BYOK discovery trigger, and paginated key/provider lists.
  - Studio / Growth UI: tabs/forms for the six new AI tools.
- **Tests**: add unit tests in `src/test/` covering header/error redaction, circuit-breaker transitions, allowlist enforcement, discovery pagination, and the new studio prompt rules.