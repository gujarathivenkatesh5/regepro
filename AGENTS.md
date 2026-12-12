<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules (ReviewGeniePro)

- Data lives in Lovable Cloud tables `businesses`, `business_team`, `business_services`, `feedback`, `business_owners`, `user_roles`; write access is decided by RLS via `can_manage_business()` (admin role, or confirmed email matching `business_owners.email`) — never by client-side checks.
- The admin role is granted by the `grant_main_admin` trigger for the configured admin email once confirmed; roles live only in `user_roles`.
- Customer-facing reads/writes (review page, AI review, private feedback) go through public server functions in `src/lib/public.functions.ts` using the publishable-key client — keeps owner emails and feedback unreadable to visitors.
- Public profile reads use `public-review.functions.ts` and server-only surface-specific helpers; anon sees only selected columns for completed, undeleted businesses outside suspended/archived/inactive status.
- Public review destinations use narrow public functions; visitor AI receives only task availability and technical limits, while owner-authored task instructions are loaded in authenticated handlers — prevents business-only settings from leaking.
- The AI review prompt is built server-side from database data (`src/lib/review-prompt.ts`), never from client-supplied text — prevents prompt abuse; its wording is copied from the original app and should not be reworded without the user asking.
- All model calls go through `src/lib/ai.server.ts` with `@lovable.dev/ai-gateway` — one place for model choice and error handling.
- Business AI key imports use authenticated server-side chunks; raw keys are never persisted in job records, and imported keys stay inactive until tested to reduce credential exposure and accidental use.
- Business setup saves profile, team, services, and completion through one authenticated database transaction so a partial save cannot strand onboarding.
- Supporting reads must succeed before replacement forms render; complete-read pagination advances by actual API response size so reports and exports never silently stop at a row ceiling.
- Rating/demo/staff/service rules are pure functions in `src/lib/review-rules.ts`, covered by `src/test/review-rules.test.ts` — change both together.
- Logos are stored as resized data URLs (or https links) in `businesses.logo_url` because public storage buckets are blocked in this workspace.
- AI drafts go to `review_drafts` (never to `feedback`); customers mark their own draft approved/opened only via `mark_review_draft` with the private token returned at creation — keeps real feedback, drafts and link opens separate.
- Public AI drafting is rate-limited per visitor (hashed IP+UA+business) through `allow_ai_request`; `ai_requests` is intentionally unreadable from the app.
- No review gating: every rating must show the Google review destination (`reviewDestination`); staff is mentioned only when the customer confirms it, and only the services/items the customer picked reach the prompt.
- Owner logins are created, reset and changed only by admin server functions in `src/lib/admin.functions.ts` (role checked with the caller's session, then the service-role client); passwords are returned once to the admin and never stored or logged — `owner_accounts` holds only login metadata and the "must change password" flag.
- Sign-in by email or mobile goes through `signInWithIdentifier` (rate-limited via `allow_login_attempt`, refuses expired temporary passwords); mobile-only owners get an internal `@mobile.reviewgeniepro.invalid` login email so `can_manage_business` keeps working by email.
- `businesses.account_status` (admin-only, enforced by trigger) gates both the public review page (`businessAvailability`) and owner management (`can_manage_business` blocks suspended/archived).
- Per-business AI settings (`business_review_settings`) are private; the public page reads them server-side through `src/lib/review-settings.server.ts` and never sends custom instructions to the browser; the server re-applies them with `resolveWriterChoice`.
- Review variety comes from `src/lib/review-diversity.ts` plans plus the `draft_similarity` database function (returns numbers only, same business, last 90 days) with one rewrite when too similar — never from inventing facts.
- Public-readable tables need a separate `to anon` policy that does not call `can_manage_business` (its execute right is revoked from anon); child tables gate it with `business_publicly_listed`.
- Platform activity is written to `audit_logs` (triggers on businesses + admin/account server functions); only the admin can read it.
- Growth suite pure rules live in `src/lib/growth-rules.ts` (reply guidance by rating, staff-mention check, CTAs, invitations, analytics maths, industry tool order) and `src/lib/landing.ts` (section model + templates), covered by `src/test/growth-rules.test.ts` — change both together.
- Growth AI prompts are built server-side in `src/lib/growth-prompts.ts`; user text is passed only as quoted data and every prompt repeats the no-invented-facts rules. The customer "polish my review" rewrite (`refineReviewDraft`) shares the `allow_ai_request` rate limit.
- Owner growth AI: `src/lib/growth.functions.ts` (auth + `can_manage_business`); visitor side: `src/lib/growth-public.functions.ts` (publishable client).
- Visitors never write `leads` or `growth_events` directly: they go through the security-definer `submit_lead` (consent, duplicate + flood checks) and `track_event` (event whitelist) functions — keeps both tables private to the business.
- Review replies are never auto-published: Google publishing is not connected, so "posted" is recorded as marked by the owner; every generate/edit/approve/post is kept in `review_response_history`.
- Landing pages are stored as validated JSON sections in `landing_pages.sections` and served at `/p/<businessId>/<slug>`; only published pages of non-suspended businesses are readable by visitors.
- Published landing pages skip the Setup-complete gate via `landing_business_open`/`landing_page_business` so owner-published pages never 404.
- `?src=<code>` on review links is sanitised by `cleanSource` and used for attribution only — never to pre-select staff.
- Per-star customer journey lives in `review_journeys.config` (JSON, manager-only), parsed by `parseJourney` in `src/lib/review-journey.ts` (tested in `src/test/review-journey.test.ts`); the server re-checks it on every feedback/AI request. It has no setting to hide Google.

## Growth OS foundation
- Shared scoped AI imports encrypt before staging; confirmed SQL-only jobs lease bounded chunks, recheck permissions and unschedule after drain/cancel, so closing the page cannot strand work.
- Provider generation with an unknown outcome stops without retry or fallback, because a timeout does not prove the request was unbilled.
- Model verification uses `ai-model-runs*` with durable per-item reservations and exact key-version/scope results; key rotation invalidates tests, and complete successful runs atomically save permitted task pools without changing fallback policy, preventing cross-tenant certification and ambiguous request replay.
- Automatic discovery is centralized in `ai-discovery.server.ts`, refreshes each saved key scope, and never verifies generation; organization AI links use authorized member-business scopes so keys cannot cross tenants. Platform approval metadata is checked server-side, and access decisions plus alerts are atomic database operations to avoid partial grants.
- AI provider edits invalidate scoped tests via `ai-discovery.server.ts`; key quotas reserve atomically through a service-role function before calls.
- Business ID parsing is centralized in `business-id.ts` and mirrored by database generators/constraints; preserve accepted legacy IDs so saved links remain valid.
- Stage 1–3 rules (BIDs, plan limits, staff roles, attendance, CRM) live in `src/lib/AGENTS.md`.
- Appearance: pure rules in `src/lib/theme.ts` (tests `src/test/theme.test.ts`), CSS tokens in `src/styles.css` (light `:root`, `.dark`, `data-palette|density|radius|sidebar|motion` on `<html>`), applied by `ThemeProvider` and painted before hydration by `THEME_BOOT_SCRIPT`; saved in localStorage and `user_preferences` (own row only) — components must use tokens, never fixed colours.

## Booking time-off guide
- "Close tonight" / one-off closure: add a row in Operations → "Blocked times & special days" (Blocked times). Existing bookings are kept.
- "Closed every Monday": untick that weekday in Online booking page → Opening hours. Holiday hours or a bigger capacity on one date: add a Special day.

- AI provider activation is test-gated (auto-test on save: `discoverSavedKey` success activates a never-tested key); generation routes accept only enabled, live-tested text/reasoning/code models. `review_reply` has its own route while inheriting legacy `growth` task settings, and filtered usage aggregates run only through authenticated server functions because this preserves compatibility and tenant privacy.
- Plan purchase eligibility lives in `src/lib/subscription-eligibility.ts` (tests `src/test/subscription-eligibility.test.ts`), applied by `startPlanPayment` and mirrored by the `subscription_purchase_guard` trigger; change all three together — the browser is never the enforcement point.
- Promotions use action-specific server permissions plus SQL tenant checks; manual redemption is separate from paid checkout so an entered sale cannot change settled payments. Permission-client calls retain their receiver, and promotion reports use complete-read pagination so failures or API ceilings never appear as valid zero totals.
- Public promotion availability and business names use narrow definer functions, not public business-table grants; this preserves private fields while allowing lifecycle checks in offer policies.
- Smart Connect reads use complete-read pagination and supporting-read gates; printing reserves its window before async work; bulk changes report only confirmed rows.
- Smart Connect assignment references use a permission-checked server function with narrow projections so delegated QR/NFC administrators can assign targets without gaining general business-data access.
- AI providers: registry `src/lib/ai/provider-registry.ts`; `endpointProblem` guards saves/tests (avoids silent 401s).
- Platform referral limits live in `loyalty_platform_settings` and are applied through `loyalty_limits_for`: owner saves are refused above them, counter bonuses and customer-facing offers are capped with `least()` at runtime (mirrored by `referralOffer` in `src/lib/loyalty-limits.ts`) — so lowering a limit takes effect without editing programmes.
