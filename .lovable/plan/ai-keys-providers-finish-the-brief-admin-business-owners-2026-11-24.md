# AI keys & providers — finish the brief (admin + business owners)

The app already has the core: encrypted keys, many providers, model lists from providers, task routes, per-business limits and a basic "own keys" card for owners. This plan fills the gaps from the new brief without creating a second AI system.

## What you will get

**Admin (Admin → AI)**
- Keys: name, Primary / Backup label, priority, on/off, test each key, last tested, last success, last error, masked ending, **replace (rotate) key** without losing its settings, delete. Every add/replace/delete is logged.
- Custom gateways: OpenAI / Anthropic / Gemini-compatible, extra headers, timeout, retry count, "test connection".
- Models: add a model by hand, and new models found from providers wait as **"Pending review"** until you approve or reject them. Only approved models can be used anywhere (also by businesses' own keys).
- Routing per AI feature (review writer, replies, growth, insights, CRM, staff, studio, SEO, support…): preferred provider + model, backup provider + model, and a rule: business own key **optional / preferred / required**.
- Key choice method: priority or take-turns (round-robin).
- Usage: requests, failures, tokens, estimated cost per provider, model, key, business and feature, including the built-in AI; clearly marked "estimated".

**Business owner (Business → Settings → "AI & API configuration", a new menu item; the old card moves here)**
- Several providers and several keys each; test, turn on/off, set priority, replace, remove.
- Own gateways (only if the admin allows it for that business).
- Choose model per feature, with a backup.
- Daily and monthly request limits and a monthly budget, with a warning at 80%.
- Usage and request history for that business only.
- Only owners/managers see this; staff never see keys. Keys are never shown again after saving.

## How requests are routed
1. Business own key for that feature (if set and allowed)
2. Platform key, only if the business's plan/admin allows platform AI
3. Backup provider/model
4. Clear message if nothing is available — never a silent charge.
Bad keys are skipped after an auth error (no endless retries); temporary errors retry up to the set count, then move to the backup.

## Safety
- Gateway addresses are checked again after looking up the address, so they can't point at internal networks.
- Key usage counters updated safely in the database (no double counting).

## Tests
Rules tests for routing order, BYOK policy, approval gate, retry/skip rules, limits and budget warning. Browser check of admin and owner screens with a test login. Real provider calls can only be tested with your real keys — I won't claim those work.

## Technical details
- Migration: `ai_models.status` adds `pending`/`rejected`; keys add `role` (primary/backup), `last_success_at`; new `ai_feature_routes` (feature, business_id nullable, provider/model, backup, byok_policy), business limits columns (daily quota, monthly budget, alert sent); `ai_key_bump` function for atomic counters; built-in calls logged to `ai_call_logs`.
- Shared feature list in `src/lib/ai-features.ts`; router in `ai.server.ts` uses feature routes; DNS check via DNS-over-HTTPS before fetch.
- Owner functions in `ai-owner.functions.ts` (manager check → service client); admin in `ai-admin.functions.ts`.
