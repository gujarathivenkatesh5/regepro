# ReviewGeniePro — Local Business Growth OS

A full-stack reputation, customer acquisition, and operations platform for local businesses and multi-location enterprises.

---

## Core Capabilities & Modules

### 1. AI Review & Reputation Engine
- **Customer Review Experience (`/r/<id>` & `/review/<BID>`)**: Star rating flow with zero review-gating (Google destination is always accessible). Customers select services, optionally recognize staff, select tone/language, and generate tailored review drafts without storing or auto-submitting unverified claims.
- **Location & Place-Name Protection**: Automatic verification and script-preserving protection for Indian localities, mandals, districts, and landmarks across all AI writing.
- **Private Feedback Capture**: Directly collects constructive feedback for low ratings, keeping owner communications organized without public exposure.
- **Owner-Owned Google Business Profile Integration**: Direct OAuth 2.0 per business owner; automated 30-minute review synchronization and owner-approved review response drafting.

### 2. QR Codes & Hardware Distribution
- **Free Basic & Smart AI QR**: Self-activation flows (`/qr-activate`) requiring no initial sign-in.
- **Bulk QR Distribution**: Inventory management, campaign batches, contact imports, lead capture on scan, and conversion funnels.
- **QR Lifecycle & 90-Day Retention**: Strict retention with owner recovery within 90 days and irreversible cryptographic retirement preventing code reuse.

### 3. Smart Connect & Universal Design Studio
- **Dynamic NFC & Smart QR Routing**: Real-time target switching (Review, Business Card, Menu, Landing Page, Custom URL) with scheduling and time-of-day logic.
- **Vector Design Studio**: Browser-based design studio supporting vector SVG, CMYK-compliant PDF exports, tokenized placeholders, and multi-tenant template libraries.

### 4. WhatsApp CRM & Sales Quotations
- **Lead Pipeline**: Automatic lead ingestion from scans, landing pages, and inbound queries with standardized E.164 phone and WhatsApp formatting.
- **Quotations & Invoicing**: Structured quote builder with itemized taxes, discounts, client approval tokens, and status tracking.

### 5. Staff Operations, Attendance & Appreciation
- **Appreciation QR Codes**: Unique QR codes per team member; customer tips and reviews routed to staff scorecards with anti-bot honeypots.
- **Time & Attendance**: Geolocation and server-clock verified check-in/out without automated penalties.
- **Payroll Preparation**: Itemized payroll run staging based on active pay profiles and confirmed attendance logs.

### 6. Digital Presence, Micro-Shop & Bookings
- **Digital Business Card (`/card/<BID>`)**: Contact card with direct vCard downloads, WhatsApp links, and service overviews.
- **Digital Micro-Shop (`/shop/<BID>`)**: Digital and physical product catalog with multi-image previews and instant checkout paths.
- **Custom Landing Pages (`/p/<businessId>/<slug>`)**: Block-based promotional pages with public visibility independent of onboarding status.
- **Appointment Scheduling**: Working hours, capacity controls, and blackout dates.

### 7. Local SEO & Location Search
- **Keyword Planner**: Automated service × location keyword generation with PIN code targeting and "near me" combinations.
- **Geocoding Engine**: Primary Geoapify lookup with resilient, throttled OpenStreetMap/Nominatim fallback.

### 8. Affiliate & Partner Program
- **Affiliate Portal (`/affiliate`)**: Dedicated affiliate dashboard with unique links (`?ref=`), downloadable QR codes, real-time visit analytics, lead registration, and payout requests.
- **Attribution & Commission Engine**: Master Admin configurable attribution strategies (referral link vs coupon priority, first/last touch, session windows), tiered commission rules per plan, and holding periods before payout approval.
- **Public Program (`/affiliate-program`, `/affiliate/join`)**: Dedicated landing and application flow.

### 9. Vouchers & Promotional Discounts
- **Segregated Vouchers & Coupons**: Independent management screens for multi-use promotional coupons versus single-use or corporate vouchers.
- **Discount Rules**: Percentage discounts, fixed amount reductions, and trial day extensions with customer scope and plan restrictions.

---

## Technical Architecture

- **Frontend & Routing**: TanStack Start v1 (React 19, TypeScript, Vite 7) utilizing file-based routing and type-safe server functions (`createServerFn`).
- **Styling & Theming**: Tailwind CSS v4 with semantic CSS tokens (`src/styles.css`) and tenant-specific theme overrides (`useBusinessPageTheme`).
- **Backend & Database**: Lovable Cloud (PostgreSQL) with strict Row Level Security (RLS) on all public tables, security-definer RPCs for customer interactions, and immutable audit logs (`audit_logs`, `admin_action_audit`).
- **AI Infrastructure**: `@lovable.dev/ai-gateway` with deterministic safety guards, quota reservations, and temperature controls.
- **Tenant Isolation**: Strict separation between platform Master Admin credentials and customer-owned OAuth grants (Google, Meta).

---

## Development

```bash
# Install dependencies
bun install

# Start local dev server (port 8080)
bun run dev

# Run business-rule and regression test suites
bunx vitest run
