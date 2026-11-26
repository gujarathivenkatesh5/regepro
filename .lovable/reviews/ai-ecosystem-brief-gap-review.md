# AI ecosystem brief (file-63) — what exists vs what was built

## Built in this update
- **AI Chat** (AI Studio & automation → AI Chat): saved conversations per person and business; new / search / rename / pin / archive / delete / export (Markdown); assistant picker; 9 languages; Markdown answers with tables and copyable code; copy, edit-and-resend, regenerate, continue. A question is kept when no answer can be written, with a Regenerate button.
- Privacy: only the person who started a chat can read it, and only while they have "Use the AI Studio assistants" in that business. Answers use the same central AI router, rate limit (40/hour/person) and plan AI credits as AI Studio.

## Already present (no duplicate built)
- Provider directory/catalogue, business and admin AI hubs, multiple keys per provider (add/test/rename/enable/rotate/delete, masked, encrypted), model discovery/testing/approval, custom gateways, per-feature routing with fallback rules, BYOK/platform/hybrid access modes, admin AI permissions, usage logs/analytics, branch AI settings.
- Role/tenant isolation through RLS and `can_manage_business` / `has_business_permission`.

## Not built yet (large, separate pieces)
- 50-category master directory with sub-types, visual business-model/custom-field builder and template versioning (the app has 28 categories today).
- "AI key first" 10-step onboarding (today: business setup first, AI keys added later in the AI hub).
- AI Hub navigation regrouped into the 11 top sections; AI agents; chat file attachments; streaming "stop generation" in chat.
