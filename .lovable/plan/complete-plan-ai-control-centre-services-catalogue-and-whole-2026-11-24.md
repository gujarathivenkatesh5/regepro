# Complete plan — AI control centre, services catalogue and whole-app repair (file-30)

Everything in your latest document, in the order it will be built. Each step ends with real checks (signed-in browser tests, permission tests, automatic tests) before the next one starts. Nothing is faked: features that need a key, a paid service or hardware are built fully and clearly labelled "needs credentials" or "needs hardware".

## Step 1 — Fix and merge the whole app (your first choice)
- Open every public page, every dashboard, every business section and every staff screen signed in as admin, owner and staff; fix every error, dead button, broken form and wrong redirect found.
- Find duplicate systems and merge them into one: the old postal locality table (no longer used) is retired; duplicate customer lists, QR tools, review screens and settings are pointed at one source each, keeping all existing records.
- One permission engine: add the missing platform roles (Platform, Operations, Finance, Support, AI/API, QR/NFC admin, Auditor) and business roles (Branch, Sales, Marketing, HR manager) on top of the existing role system, checked by the database, not just by hiding menus.
- Category engine: admin can edit which tools each business category gets (today this is fixed in code).
- Tenant-isolation test: a second owner and a staff member try to read/change another business's data; every attempt must fail.
- Report at the end: pages checked, issues found and fixed, what still needs a key or hardware.

## Step 2 — AI provider control centre (admin only)
- Provider directory with the full catalogue from your document (about 150 entries), grouped by type (text, image, video, audio, speech, search, embeddings, Indian-language, self-hosted…). Every entry starts as "Not verified" — no free tier, capability or price is assumed.
- Add your own provider or custom gateway: name, address, protocol (OpenAI-style, Anthropic, Gemini, custom), sign-in type, headers, timeout, retries, notes.
- Unlimited API keys per provider: label, purpose, priority, on/off, daily/monthly limits, optional assignment to a business or task. Keys are encrypted on the server and never shown again after saving (only the last 4 characters).
- Test each key, and fetch the real model list where the provider offers one. New models arrive as "Discovered / not enabled"; admin tests and enables them. A failed sync never deletes known models. Manual model entry where no list exists.
- Router: choose a provider + model per task (review writing, replies, content, translation…) with a backup key, backup model and automatic fallback to the built-in AI. Retries are limited; every call is logged (provider, model, success/failure, time) for a health and usage dashboard.
- Business allocation: turn AI on/off per business, allowed providers/models, monthly limits, and optional business-owned keys that are never used for another business.
- The built-in AI (already included, billed to your workspace credits) stays the default, so nothing breaks while no keys are added.

## Step 3 — Real services catalogue
- Replace the sample products with the complete service list from your document (identity, websites, SEO/AEO/GEO, Google profile, reviews, QR, NFC, CRM, messaging, social, AI content, automation, bookings, e-commerce, payments, HRMS, tasks, inventory/POS, loyalty, analytics, support, security, industry packs, digital products, managed and consulting services, partner programme).
- Each service marked honestly: "Available now" (already in the app) or "Coming soon".
- Admin catalogue editor (add, edit, hide, reorder, category visibility) instead of editing code.
- Owner marketplace: businesses see only services relevant to their category and can send an enquiry/order request, tracked by admin through simple statuses.
- Public service pages, India location pages and all 14 languages regenerated from the new list; sitemap updated.

## Not possible without you
- Real payments (needs your Razorpay/Stripe account), SMS/WhatsApp sending (needs a provider), NFC encoding verification (needs a physical NFC device), and paid AI providers (need your keys). These are built and labelled, not faked.

## Technical details
- New tables: ai_providers, ai_provider_keys (AES-GCM ciphertext, server-only, no client grants), ai_models, ai_routes, ai_sync_logs, ai_call_logs, business_ai_settings; service_catalogue, service_orders; category_modules. All admin-only via has_role checks, service-role client loaded inside handlers.
- Encryption key generated as a project secret; adapters per protocol in one `src/lib/ai.server.ts` router so every AI feature keeps one entry point; review prompt wording untouched.
- Roles extended through app_role enum + permission table; RLS helpers reused (can_manage_business etc.).
- Retired tables get DEPRECATED comments, never dropped.
