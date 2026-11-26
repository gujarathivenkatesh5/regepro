# Business Growth OS — plan for every missing part

I read all three documents (the third is the same as the first). Your app already covers a lot: many businesses per login, BIDs and QR codes, branches and departments, roles and permissions, staff logins, attendance, leave, shifts, tasks, announcements, payroll preparation, HR documents, CRM and quotations, reviews from all platforms with Google sync and replies, landing pages, the public website and India pages.

Everything below is what is still missing. I will build it **in one continuous run, in the order shown, with no stop for approval between waves**. Your second document (Part 29) asks for exactly this: build in order, no fake placeholder screens. Each wave is finished, tested and checked in the browser before the next one starts. The run may need several messages from me because of its size. I keep going until the list is done or something only you can supply blocks a step.

## Wave 1 — One app shell and navigation
- The 15-section sidebar from your document (Dashboard, My Businesses, Operations, HR, Finance, Growth, AI Studio, Automation, Communication, Reports, Integrations, Services Marketplace, Agency, Account, Master Admin). Every existing screen moves into it. Items show only when the person's role, business type and plan allow them.
- Business and branch switcher, global search, notification bell, breadcrumbs, mobile menu.
- Product name changed to **Business Growth OS** everywhere (from ReviewGeniePro).
- In-app notification centre with per-person settings (tasks, leaves, approvals, reviews, leads, low stock, overdue invoices).

## Wave 2 — Organisation, permissions and approvals
- Regions, zones and teams on top of branches and departments; designations and reporting managers.
- New permissions for every new module (view, create, edit, delete, approve, export), checked by the database.
- Temporary access with an expiry date, plus spending and approval limits per role.
- One approval system used everywhere: expenses, refunds, discounts, purchase orders, salary changes, payroll, role changes, review replies, campaigns, website publishing.
- Staff invitations by link (accept, then create a login), revoke, ownership transfer, partner invites.
- Employee exit workflow: request, approval, handover of pending tasks and assets, final payroll, access removed, logged.

## Wave 3 — Industry templates and workflows
- Templates for about 20 industries (restaurant, hotel, clinic/hospital, salon, retail, jewellery/gold, studio, real estate, automobile, education, gym, travel, manufacturing, construction, consultancy, agency, IT, e-commerce and more). Each template sets up departments, job titles, roles, services, custom fields, KPIs and workflows. Everything stays editable.
- Workflow designer: stages, who handles each stage, approval gates, deadlines, and reports on each stage.
- Templates suggested at sign-up and re-runnable later. Existing data is never overwritten.

## Wave 4 — Finance and ERP
- Products and services catalogue: variants, units, GST/tax rates, packages, prices per branch.
- Inventory: warehouses, stock movements, transfers, batches and expiry, low-stock alerts, stock count adjustments.
- Suppliers, purchase requests, purchase orders, goods received, supplier bills.
- Invoices with GST (CGST/SGST/IGST), credit notes, payments received, partial payments, money owed to you and money you owe, PDF/print.
- Expenses and reimbursements with receipt upload and approval; budgets; cash-flow and profit & loss reports.
- Payroll upgrade: India rules (PF, ESI, professional tax, TDS) on an effective date, advances and loans, timesheets from attendance. Still preparation only: no money is sent.

## Wave 5 — Bookings, queues, projects and service delivery
- Appointments: staff and room calendars, availability, a public booking page per business, deposits recorded, waitlist, reminders in the app.
- Queue tokens: counters, a live token screen, walk-in tokens by QR.
- Projects: milestones, dependencies, timeline view, time tracking, billable hours sent to invoices.
- Receptionist-only access to appointments (a test in your document).

## Wave 6 — Customers: support, loyalty, shop
- Support tickets: assignment, priorities, SLA timers, escalation, customer portal link, knowledge base, satisfaction survey, AI reply drafts.
- Loyalty: points ledger, tiers, memberships, referrals, vouchers and redemption.
- Simple online shop on the business page: catalogue, cart, orders, order statuses and stock deduction. Paid checkout is turned on once payment keys are added.

## Wave 7 — Growth and online presence
- Google Business Profile management for linked businesses: edit description, hours, special hours, categories, phone and website (checked before saving, applied only after you confirm); profile completeness score; posts; performance numbers; the search words people used to find the profile. These are shown as Google's own numbers, never as "rankings".
- Website SEO audit: fetch any site, check titles, descriptions, headings, schema, images, links, mobile tags, robots/sitemap and speed basics. Results saved with an AI explanation. Everything stays inside safe limits.
- AI Repair Centre: every problem found becomes an item. Fixes for your own landing pages and Google profile can be applied after approval and checked afterwards. Fixes for outside websites become step-by-step tasks.
- Listings manager: master business details compared with each listing URL you add (name, address, phone mismatches), duplicate warnings.
- Keyword ideas and competitor notes with AI. A rank tracker and geo-grid screen are built, but they show "needs ranking data provider" until one is connected.
- Website builder upgrade: multi-page sites from the landing builder, FAQ/AEO blocks, schema.
- Social and marketing planner: content calendar, campaigns, AI captions, media library; posts are marked "ready to post" until social accounts are connected.

## Wave 8 — AI Studio, automation, reports
- AI Studio home with all assistants in one place (business, sales, support, workforce, marketing, SEO, Rank Doctor, BI). Each one sees only data the person is allowed to see; usage is counted against plan credits.
- AI attendance insights: duplicate check-ins, impossible travel, repeated late arrivals, missing check-outs. Flagged for a person to review, never punished automatically.
- Automation builder: triggers (new lead, new review, low stock, invoice overdue, leave requested…), conditions, delays, actions (create task, notify, assign, update record, AI draft), run history, retries.
- Reports: cross-business and per-branch dashboards, a custom report builder, CSV/XLSX/PDF export that respects permissions, scheduled reports in the app.

## Wave 9 — Marketplace, agency, billing, admin
- Professional services marketplace: service packages, order request, requirements and files, milestones, revisions, delivery approval, rating. Admin manages providers.
- Agency mode: client businesses, client approval links, white-label branding on reports and pages. Franchise regions with central brand rules.
- Subscriptions: full plan list, add-ons, AI credits, usage meters, plan limits for every new module, billing history. Payment is collected once you add keys.
- Master Admin centre: users, businesses, plans, revenue, feature switches, AI providers (several keys, encrypted, with test and fallback), integration health, background jobs, audit logs.
- Integrations page: an honest status for each provider (connected / needs keys / not supported), API keys for businesses, outgoing webhooks with logs.

## Final check
- The 30 acceptance tests from your document, as automatic tests where possible (who can see what, branch limits, payroll privacy, data cannot cross between businesses, plan limits).
- A browser run as admin, owner, manager, receptionist and staff on desktop and mobile. Every menu item and main button is clicked.
- Roadmap updated with anything still waiting on you.

## Needs something from you (built and clearly labelled until connected)
- **Payments**: Razorpay or Stripe account.
- **WhatsApp, SMS, email to customers**: a messaging provider.
- **Real rankings and geo-grid**: a paid ranking-data service.
- **Search Console and Analytics**: a Google connection with those permissions.
- **Social posting and ads**: Facebook/Instagram/LinkedIn/Google Ads connections.
- **Biometric, NFC, face matching**: hardware. Face matching stays off by default for privacy.
- **Custom domains for business websites**: domain setup per business.

## Technical details
- Each wave = one or more additive migrations (new tables with grants, RLS through `can_manage_business` / `has_business_permission`, audit triggers), pure rule files in `src/lib/*-rules.ts` with Vitest tests, and server functions split into owner (`*.functions.ts` + auth) and visitor (`*-public.functions.ts`, publishable client) sides, following the existing AGENTS.md rules.
- Money and tax maths (invoices, GST, payroll statutory, stock valuation) run in database functions and are mirrored in tested TS helpers, like quotations and payroll today.
- Approvals: generic `approval_requests` + `approval_rules` tables with a definer function each module calls. Notifications: a `notifications` table written by triggers.
- Automations: `automations`, `automation_runs`, an idempotency key, and a managed schedule hitting `/api/public/jobs/automations`.
- Website audit: server fetch with private-IP blocking, size and time limits, robots respected, max 25 pages per run.
- GBP edits go through the existing gateway connection: `validateOnly` first, then a real PATCH after confirmation.
- AI provider keys: AES-GCM with a generated project secret, server-only tables, routing through `src/lib/ai.server.ts`. Review prompt wording stays unchanged.
- Nothing is dropped; retired items get DEPRECATED comments.
