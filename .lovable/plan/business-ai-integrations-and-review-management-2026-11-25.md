# Business AI, integrations, and review management

The pasted `use-mobile.tsx` error is not present: its React import is correct, and every runtime `React.*` use checked in the project has an import. The uploaded brief overlaps several working features, so this plan extends them instead of rebuilding them.

## What will be built

- Keep the existing owner AI hub, encrypted BYOK keys, provider/model routing, usage limits, and admin controls. Add saved per-task settings for the existing AI tasks (instructions, tone, language, output style, temperature, token ceiling, and enabled state), and apply them on the server without weakening the existing safety rules.
- Replace the integrations screen's fixed status claims with honest, current status and capability information. Add searchable categories for the requested AI, Google, social, messaging, payment, commerce, review, and automation services. Only integrations with a real configured adapter are shown as connected; other entries explain the account, permission, or API approval they need.
- Extend the existing review-platform records into a link manager with direct review links, display labels, ordering, visibility, and branch-specific destinations. Expand the catalogue to the platforms named in the brief, while clearly marking manual-link/import-only services.
- Add a branded public review-destinations page that lists every enabled link for every rating, plus QR codes for that page or a selected destination. Track scans and destination clicks separately; never describe either as a completed review. Preserve existing review-page and QR links.
- Make invitation consent and opt-out checks happen on the server, and label existing WhatsApp/SMS/email handoffs as prepared/shared rather than delivered. Keep automatic delivery off until an authorized sending provider is actually configured.
- Protect integration secrets and outgoing webhooks: encrypt stored webhook credentials, validate destination hosts against private-network targets before delivery, and preserve signed delivery logs and retries.
- Add focused tests for task-setting enforcement, public link visibility, platform capability labels, QR attribution, consent/opt-outs, and webhook destination checks; then verify the owner and public review flows.

## External setup limits

The project currently has a platform-managed Google Business Profile connection, not independent OAuth connections for every business. Social publishing, automated message delivery, and the other named provider APIs require their own approved app credentials and permissions. The app will not simulate those connections or send messages without consent; their exact setup requirements will be visible in the integrations directory.

## Technical details

- Use the existing `ai_*`, `review_platforms`, `review_qr_codes`, invitation, and webhook systems; add only the schema fields and narrow public-safe database functions needed for branch destinations, QR destinations, task settings, and invitation consent.
- Keep secrets server-only and encrypted with the project's existing credential encryption; return only masked or public-safe fields. The public review page will read a narrow projection of enabled destination links, not owner configuration.
- Reuse the current manager permission checks, plan entitlements, Google connection, webhook signer, QR library, and route metadata conventions. Apply View-As read restrictions to any new business-owned data.