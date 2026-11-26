# Business Growth OS — full plan

Your document describes about 30 large products (HR, payroll, CRM, ERP, SEO, listings, ads and more). Building it all in one go would give fake, half-working screens, which the document itself forbids. So the plan is: keep today's review app working, turn it into Business Growth OS step by step, and finish and test each stage before starting the next. After you approve, I start Stage 1 straight away.

The full document is saved in the project (docs/business-growth-os-spec.md) so nothing is lost.

## Stage 1 — Foundation (built first, right after approval)

1. **Unique Business ID (BID)** — every business gets a permanent code like `BIZ-7K9P2X8M`, created automatically, never changed or reused. Existing businesses get one too.
   - New short links: `/b/BIZ-…` (business page) and `/review/BIZ-…` (review page).
   - Old links like `/r/123456` keep working, so printed QR posters stay valid.
2. **Public Links & QR Codes** in the owner dashboard: shows BID, review link and QR code with Copy link, Copy BID, Download PNG, Download SVG, Print and Share. QR can carry logo, brand colour and a short message; changing the design never changes the link. Scans are counted (no personal data).
3. **One login, many businesses** — a person can belong to several businesses. Today's owner email links are moved over automatically, so nobody loses access.
4. **Business portfolio page** — after sign-in, a list of all your businesses with real numbers (reviews, average rating, drafts, feedback, open leads) and a switcher between them.
5. **Branches** — each business can have several branches (name, address, phone, map link, opening hours, active or not).
6. **Departments** — each branch can have departments (e.g. Kitchen, Billing, Front desk).
7. **Plan limits** — each plan has limits (number of businesses, branches, staff, AI drafts per month), enforced by the server, not just hidden buttons. Payments come later.
8. **Activity log** for these changes, readable by the admin and the business owner.

## Stage 2 — Roles, staff logins and attendance
- Ready-made roles (Owner, Manager, Branch manager, Accountant, HR, Sales, Receptionist, Staff) plus a custom role builder with tick-box permissions.
- Roles can be limited to one branch or department; the same person can have different roles in different businesses.
- Staff invites by email or mobile, with revoke; each employee gets their own login and their own simple workspace.
- Employee profiles and directory.
- Attendance: check-in/out with location check against the branch area (geofence), optional selfie, unusual entries flagged for a manager to review (never auto-punished), correction requests.
- Leave requests and approvals (approved leave updates attendance), shift planning.

## Stage 3 — CRM and sales
Customers, leads (building on today's leads), sales pipeline, follow-up reminders, deals, quotations, customer 360 view, sales reports, AI CRM helper that only sees what the user is allowed to see.

## Stage 4 — Industry templates
Pick an industry (restaurant, hotel, hospital, clinic, salon, retail, jewellery/gold, studio, real estate, auto, education, gym, travel, manufacturing, construction, consultancy, agency, IT, e-commerce…) and get suggested departments, job titles, roles, workflows and a matching dashboard — all editable.

## Stage 5 — HR and finance
Timesheets, payroll with India settings (PF, ESI, professional tax, TDS) using fixed, auditable calculations from approved attendance, expenses and reimbursements, and a general approval system.

## Stage 6 — Reputation (extends today's review tools)
Directory of review platforms with an honest status for each (connected / link only / not supported), unified review inbox, AI reply drafts that need approval before posting, QR campaigns, review analytics.

## Stage 7 — Growth
Website and landing page builder (extends today's pages), SEO check of your own website, marketing content, social media planner, AI content studio, WhatsApp and email messages, customer support tickets.

## Stage 8 — Operations (ERP)
Products and services, inventory and stock, purchasing, appointments and bookings, queue tokens, billing and GST invoices, projects and tasks, loyalty points and referrals.

## Stage 9 — Enterprise
Agency mode (manage client businesses), franchise regions, white-label branding, API access, automation rules, group-level reports.

## Stage 10 — Local SEO and online presence (second part of your document)
Listings manager across Google, Bing, Apple, Justdial, IndiaMART, Zomato, Swiggy, Practo and others; Google Business Profile management; keyword and map rank tracking with geo-grid; competitor tracking; full website audit; AI "fix it" centre where risky fixes need approval; scheduled monitoring and white-label PDF reports.

## Things that need something from you (asked when we reach them)
- **Payments (Razorpay)** — your Razorpay keys, entered in a secure form.
- **Google Business Profile posting/replies** — Google must approve API access for your account.
- **Ranking data** (Stage 10) — a paid ranking-data service; real rankings cannot be produced without one.
- **WhatsApp messages** — a WhatsApp Business provider account.
- **Face matching for attendance** — not planned by default for privacy; selfie photo only, if you want it.

Until connected, these show clearly as "not connected" — never as fake data.

## How each stage is checked
Every stage ends with automatic tests for its rules (who can see what, limits, calculations) and a real walk-through in the browser before I call it done, then I update the to-do list.

## Technical details
- BID: `businesses.bid text unique not null`, format `^BIZ-[A-HJ-NP-Z2-9]{8}$`, set by a before-insert trigger with retry on collision, an update trigger blocks changes; backfill existing rows. `businesses.id` (6-digit) stays the internal key, so no existing table or link changes. Routes `b.$bid.tsx` and `review.$bid.tsx` resolve BID → id through a public server function.
- QR: `qrcode` package for PNG/SVG in the browser; scan counting via existing `track_event` whitelist (`qr_scan`) with `?src=qr`.
- Memberships: new `business_members (business_id, user_id, role, status, branch_id null)`; `can_manage_business()` extended to accept active owner/manager memberships while keeping the email-match path and `account_status` blocks. Backfill from confirmed `business_owners` emails.
- New tables `branches`, `departments`, `plans`, `business_plan_limits`; limits enforced by insert triggers. RLS + grants on all; audit triggers write to `audit_logs`.
- Stage 2 permission engine: `permissions` catalogue, `business_roles`, `role_permissions`, `member_roles (scope branch/department)`, checked by a security-definer `has_business_permission(business, permission, branch)` used in RLS — built before any HR/CRM module, as the document requires.
- Pure rules in `src/lib/` with Vitest tests next to existing ones; AI stays on the existing gateway helper.
