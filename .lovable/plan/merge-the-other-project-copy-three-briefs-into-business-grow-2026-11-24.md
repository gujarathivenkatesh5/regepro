# Merge the other project copy + three briefs into Business Growth OS

## What was compared
- Your other copy (ReviewGeniePro "migration studio") against this app, file by file.
- The three briefs: Platform Admin Roles & View-As, Universal AI Provider Hub, and the Ultimate Master Prompt (most of which was built in the last plan).

Most shared screens differ only in small details (brand name, labels). The real gaps are six feature areas that exist only in the other copy, plus brief items that neither copy has.

## Ground rules
- This app stays the main copy. Its name (Business Growth OS), data and newer modules (finance, inventory, shop, queue, approvals, automations, etc.) are kept.
- The other copy's database changes are **not** copied as-is. Three of its tables clash by name with this app (booking settings, AI providers, AI models). Each feature gets a new, add-only database change that reuses this app's tables when they already do the job.
- One role system: platform roles sit on top of the existing admin/owner/manager/staff permissions and never replace them.

## Wave 1 — Platform admin team & secure View-As (admin brief)
- Platform roles: Super Admin, Finance Admin, Support Admin, Auditor, plus custom roles built from a permission checklist. Only the main admin or a Super Admin can grant Super Admin. Nobody can change their own role.
- Permission keys cover businesses, billing/payments, support, audit logs, security settings, AI hub, Smart Connect, templates and View-As. Checked in the database, not just hidden in the menu.
- Admin dashboard regrouped by role: overview, businesses, finance, support, audit, security, settings. Each admin sees only their sections.
- Business directory with plan, branch/staff counts, last activity, search, filters and paging.
- View-As: pick a business, give a reason and a duration (up to 60 min), then open that business's real dashboard **read-only**. A sticky warning banner shows on every page with the time left, a Return button and an End button. HR documents, payroll and secrets stay hidden. Every write is blocked in the database while the session is active.
- Support Assistance (optional per session): an admin with that permission can unlock named actions. Each action needs its own confirmation and is logged with before/after values.
- Session history: active, ended, expired and revoked sessions. The main admin can revoke any session; others can end their own. Start, end, revoke and each assisted action go to the activity log with IP and browser.

## Wave 2 — Delete & recover businesses
- Deleting a business moves it to "Deleted items" (soft delete) instead of erasing it. Restore is one click.
- Permanent removal only works from Deleted items, and only after typing the business ID. The ID is retired forever so printed QR codes never point at a new owner.

## Wave 3 — Plan payments with Razorpay
- Owners pay for or renew their plan by Razorpay checkout. Payments are recorded against this app's existing plans and bills, and "paid until" is extended automatically.
- Razorpay sends a confirmation to the app, which is checked against Razorpay's signature before the plan is updated.
- Finance Admin gets payment history, failures, renewals due, outstanding amounts and CSV export.
- Needs your Razorpay keys. I'll ask for them through the secure form when testing is ready. Until then the page shows "Payments not connected yet".

## Wave 4 — AI Provider Hub (AI brief), merged into the existing AI providers screen
- Keep the current providers, keys and routes; add the missing pieces to them.
- Provider catalogue: the brief's full list is loaded as **catalogue entries**, each labelled "not yet verified" until a key is added and tested. Categories include text, coding, image, video, voice and embeddings, plus custom gateways.
- Keys: several per provider, with priority, monthly/daily request limits, allowed models, rotation and a platform or business scope. Owners can bring their own key if the admin allows it.
- Models: automatic discovery from each provider's model list, kept fresh by a once-a-day sync (1 run per day). Each model records type, capabilities, context size and prices when known. New models stay "discovered" until approved.
- Per-business AI access: on/off, allowed features, own key / custom gateway permission, default and fallback model, monthly quota and per-minute limit. The existing Studio limits and plan credits stay.
- One central router for every AI call: business check → quota → task route → approved model → key → retry/fallback. Every attempt is logged with tokens, estimated cost, business and feature.
- Testing centre (live test prompt with reply time) and a usage dashboard by provider, model, business and feature.
- Safety: provider addresses must be public HTTPS, private networks and redirects are refused, and keys are never shown again after saving.

## Wave 5 — Smart Connect: QR codes, NFC chips & physical products (admin-run)
- Print batches of permanent QR codes, then later activate them and point each at a business review page, card, landing page, appreciation page or a web link.
- Statuses: inactive / active / disabled / lost / damaged / replaced, with archive, soft delete, restore, retire and purge. Purged codes can never be reused.
- NFC chip register: write, verify and lock flow, with a log for each step.
- Physical product stock and fulfilment orders for selling cards and stands to businesses. This is separate from each business's own inventory.
- Public scan link `/s/<code>` redirects or shows a clear "not active yet" or "expired" message. Scans are counted (with a flood cap) and tagged as review sources.
- The existing `/go/<code>` brand links and review QR posters stay as they are.

## Wave 6 — Industry modules missing here
- Restaurant: menu/catalogue, dining tables with QR codes, dine-in/takeaway ordering page `/order/<BID>`, kitchen order board and order status.
- Hotel/stay: room types, night-based availability, stay enquiry page `/stay/<BID>`, reservations from enquiry through check-out.
- Photo studio: packages, shoot pipeline, payments against each shoot, and a private client gallery link `/gallery/<token>`.
- Bookings: keep this app's appointments and booking page. Add the other copy's improvements: capacity per time slot, minimum notice, multiple opening windows per day and slot alignment.
- These tools appear by default only for matching business categories (restaurant, hotel, studio).
- Quotations suggest prices already entered in the menu, services and packages.

## Wave 7 — Hardening & small carry-overs
- Block direct calls to internal database helper functions.
- Tag every AI call with its feature name so it shows up in usage.

## Wave 8 — Checks
- Tests for: role permissions and Super Admin protection, View-As expiry and read-only blocking, deletion/retire rules, Razorpay signature check and plan-extension maths, AI routing/quota/fallback, Smart Code lifecycle and URLs, booking capacity/notice, room availability, order totals.
- Full code check and all tests. Browser walk-through as a Support Admin (View-As read-only), a Finance Admin, an owner (restaurant order, stay enquiry, gallery link) and a visitor (QR scan). Remove test data afterwards. Update the roadmap and project notes.

## Known limits (reported, not faked)
- Razorpay live payments need your keys.
- NFC writing needs a real phone and chip. The flow is built, but hardware testing must be done by you.
- AI providers in the catalogue only work once a key is added. The catalogue does not claim they are tested.
- Indian payroll statutory rules, map-rank tracking, WhatsApp/SMS sending and social publishing are still outside this plan, as reported before.

## Technical details
- New migrations named `growth_os_merge_*`. Reuse `touch_updated_at`, `has_role` and `can_manage_business`; extend `can_manage_business` so View-As sessions are read-only and soft-deleted businesses are excluded.
- New tables: platform_admin_roles, platform_admins, view_as_sessions, view_as_actions, retired_business_ids, subscription_payments, ai_key_scopes / business_ai_access / ai_platform_settings / ai_model_sync_runs (UUID foreign keys onto the existing ai_* tables, add-only columns on ai_providers / ai_models / ai_provider_keys / ai_call_logs), smart_* / nfc_* / physical_* tables, dining_tables, customer_orders, room_types, room_reservations, studio_packages, studio_shoots, studio_payments. The restaurant menu reuses `products` with a menu flag and category. Booking capacity, notice and windows are added as new columns on the existing booking_settings.
- Every new table gets grants, RLS and policies in the same migration. Visitor actions go through security-definer functions or public server functions only.
- Razorpay webhook at `/api/public/razorpay-webhook` with HMAC verification. Daily AI model sync at `/api/public/jobs/ai-model-sync` with the cron secret.
- Ported code is adapted from `/tmp` copies of the other project, never copied over this app's newer files.
