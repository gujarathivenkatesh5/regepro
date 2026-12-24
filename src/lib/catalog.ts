// Public products & services catalogue for the marketing site.
// Only "live" entries describe features that exist in the app today; "coming_soon" entries must say so.
// Covered by src/test/catalog.test.ts.

export type CatalogStatus = "live" | "coming_soon";
export type CatalogKind = "product" | "service";

export interface CatalogItem {
  slug: string;
  name: string;
  kind: CatalogKind;
  category: string;
  status: CatalogStatus;
  tagline: string;
  description: string;
  features: string[];
  benefits: string[];
  howItWorks: string[];
  industries: string[]; // industry slugs from /industries, empty = all
  faqs: { q: string; a: string }[];
  related: string[];
}

export const CATALOG: CatalogItem[] = [
  {
    slug: "business-growth-os", name: "ReviewGeniePro", kind: "product", category: "Platform", status: "live",
    tagline: "Reviews, customers, staff and marketing in one app",
    description: "One login for reputation, CRM, staff management and QR marketing, with separate data for every business and branch.",
    features: ["Multiple businesses and branches under one login", "Tools chosen to suit your business category", "Owner, manager and staff logins with permissions", "Unique business ID for every business"],
    benefits: ["Stop juggling spreadsheets and separate apps", "Every team member sees only what they need", "Grow from one shop to many branches without switching software"],
    howItWorks: ["Create an account and register your business", "Pick your category — the right tools switch on", "Add your team, print your QR codes and start"],
    industries: [], related: ["ai-review-writer", "crm-software", "hrms-software"],
    faqs: [
      { q: "Can I manage several businesses?", a: "Yes. One login can manage many businesses, each with its own branches, staff and data." },
      { q: "Do I need to install anything?", a: "No. It works in the browser on phone, tablet and computer." },
    ],
  },
  {
    slug: "ai-review-writer", name: "AI Review Writer", kind: "product", category: "Reputation", status: "live",
    tagline: "Help happy customers write genuine Google reviews",
    description: "Customers scan your QR code, choose a rating and what they liked, and get a natural draft they can edit and post on Google themselves.",
    features: ["Drafts in English, Hindi, Telugu, Tamil and 10+ more languages", "Only the services the customer picked are mentioned", "Staff named only when the customer confirms", "Every rating can reach your Google review page"],
    benefits: ["More reviews without pressuring customers", "Reviews that sound like real people, not templates", "No invented details — customers edit every word"],
    howItWorks: ["Customer scans your counter or table QR", "They rate the visit and tick what they liked", "They edit the draft and post it on Google"],
    industries: [], related: ["review-reply-studio", "qr-review-marketing", "staff-appreciation"],
    faqs: [
      { q: "Does it post reviews for customers?", a: "No. The customer copies the draft and posts it on Google themselves." },
      { q: "Does it hide low ratings?", a: "No. Every customer can reach your Google review page whatever rating they give." },
    ],
  },
  {
    slug: "review-reply-studio", name: "Review Reply Studio", kind: "product", category: "Reputation", status: "live",
    tagline: "Polite, on-brand replies to every review",
    description: "Paste a review, get a reply drafted for its rating, edit and approve it, and keep a full history of every reply.",
    features: ["Reply guidance by star rating", "Edit, approve and mark as posted", "Full reply history", "Private feedback inbox alongside"],
    benefits: ["Reply to every review in minutes", "Calm, professional answers to unhappy customers", "One record of what was said and when"],
    howItWorks: ["Google reviews sync once Google OAuth is configured and connected (or paste a review from any site)", "Choose tone and get a draft", "Edit, approve and publish (or mark as posted)"],
    industries: [], related: ["ai-review-writer", "google-business-profile-management"],
    faqs: [{ q: "Are replies published automatically?", a: "No. You approve every reply. When Google OAuth is configured and your business connects its own location, you can publish synced Google replies with one click; for other sites you post it yourself and mark it as posted." }],
  },
  {
    slug: "qr-review-marketing", name: "QR Codes & Posters", kind: "product", category: "Marketing", status: "live",
    tagline: "Permanent QR codes for counters, tables and staff",
    description: "Business, staff and campaign QR codes with printable posters in six sizes and scan tracking.",
    features: ["Permanent business links", "Personal QR for each staff member", "Campaign codes with source tracking", "Posters in six print sizes"],
    benefits: ["See which counter or campaign brings reviews", "Print once — the link never changes", "Reward staff who earn appreciation"],
    howItWorks: ["Open QR codes in your dashboard", "Pick a size and print", "Watch scans and reviews come in"],
    industries: [], related: ["ai-review-writer", "digital-business-card"],
    faqs: [{ q: "Will my QR change if I edit my business?", a: "No. Your business link stays the same." }],
  },
  {
    slug: "staff-appreciation", name: "Staff Appreciation", kind: "product", category: "Reputation", status: "live",
    tagline: "Let customers thank the people who served them",
    description: "Each employee gets a personal appreciation QR. Customers rate and thank staff, and owners see who is earning praise.",
    features: ["Personal QR per employee", "Ratings and customers' own words", "Optional AI polish of the customer's text", "Staff performance rankings"],
    benefits: ["Recognise your best people with real customer words", "Motivate the team fairly", "Spot training needs early"],
    howItWorks: ["Print each person's QR", "Customers scan and appreciate", "Review rankings by week or month"],
    industries: [], related: ["hrms-software", "ai-review-writer"],
    faqs: [{ q: "Is appreciation posted publicly?", a: "No. It stays inside your business unless you choose to share it." }],
  },
  {
    slug: "crm-software", name: "CRM & Lead Management", kind: "product", category: "Sales", status: "live",
    tagline: "Follow up every enquiry until it becomes a sale",
    description: "Lead pipeline, customer records, follow-ups and quotations, with enquiry forms on your landing pages feeding straight in.",
    features: ["Eight-stage lead pipeline with scores", "Duplicate warnings and CSV import", "Round-robin assignment to staff", "Customer codes, tags and history"],
    benefits: ["No enquiry forgotten", "Know which source brings paying customers", "Share work fairly across the team"],
    howItWorks: ["Enquiries arrive from forms, QR and manual entry", "Assign, follow up and move through stages", "Win, record the reason, and repeat"],
    industries: [], related: ["landing-page-builder", "business-growth-os"],
    faqs: [{ q: "Can I import my existing customers?", a: "Yes, from a CSV file, with duplicate checks." }],
  },
  {
    slug: "hrms-software", name: "HRMS & Staff Management", kind: "product", category: "Team", status: "live",
    tagline: "Attendance, leave, tasks and payroll preparation",
    description: "Staff logins with attendance, leave, shifts, tasks, announcements and monthly payroll preparation from attendance.",
    features: ["Staff logins with role permissions", "Attendance and leave requests", "Tasks with checklists and approvals", "Announcements with read receipts", "Monthly payroll preparation and payslips"],
    benefits: ["Know who is in and what is done", "Payslips worked out from real attendance", "Clear instructions reach every branch"],
    howItWorks: ["Add staff and give them logins", "They mark attendance and update tasks", "Prepare and approve payroll each month"],
    industries: [], related: ["staff-appreciation", "business-growth-os"],
    faqs: [{ q: "Does the app pay salaries?", a: "No. It prepares payroll and payslips; you pay staff the way you do today." }],
  },
  {
    slug: "landing-page-builder", name: "Landing Page Builder", kind: "product", category: "Marketing", status: "live",
    tagline: "Fast pages for offers, services and enquiries",
    description: "Build public pages from templates with an AI writer and enquiry forms, with search-friendly titles.",
    features: ["Ready templates by industry", "AI section writer using your real details", "Enquiry forms with consent", "Search titles and descriptions"],
    benefits: ["A page for every offer in minutes", "Enquiries land in your CRM", "No web developer needed"],
    howItWorks: ["Pick a template", "Edit sections or let AI draft them", "Publish and share the link"],
    industries: [], related: ["crm-software", "ai-content-studio"],
    faqs: [{ q: "Can I use my own domain?", a: "Pages are served on the platform address today." }],
  },
  {
    slug: "ai-content-studio", name: "AI Content Studio", kind: "product", category: "Marketing", status: "live",
    tagline: "Posts, offers and messages from your real details",
    description: "Write social posts, offers and customer messages based on your actual business, services and tone.",
    features: ["Social posts and offers", "Customer messages and invitations", "Uses only your business facts", "Edit before you use"],
    benefits: ["Post regularly without a copywriter", "Consistent tone across channels", "No made-up claims"],
    howItWorks: ["Choose what you need", "Get a draft from your details", "Edit and copy it to your channel"],
    industries: [], related: ["landing-page-builder", "qr-review-marketing"],
    faqs: [{ q: "Does it post to social media for me?", a: "No. You copy the text to the platform you use." }],
  },
  {
    slug: "digital-business-card", name: "Digital Business Card", kind: "product", category: "Marketing", status: "live",
    tagline: "A shareable card with call, directions and save contact",
    description: "A public card for your business with one-tap call, WhatsApp, directions and save-contact.",
    features: ["One-tap call and WhatsApp", "Directions link", "Save contact to phone", "Share by link or QR"],
    benefits: ["Customers save your number in one tap", "Looks professional on every phone"],
    howItWorks: ["Fill in your business details", "Share your card link", "Customers tap to call or save"],
    industries: [], related: ["qr-review-marketing"],
    faqs: [{ q: "Is it included?", a: "Yes, every business gets a card." }],
  },
  {
    slug: "setup-onboarding", name: "Setup & Onboarding Support", kind: "service", category: "Services", status: "live",
    tagline: "Our team helps you get started",
    description: "Call or WhatsApp our team for a free consultation; we help you register, set up services and staff, and print your QR codes.",
    features: ["Free consultation by phone or WhatsApp", "Help setting up services and staff", "Guidance on QR placement"],
    benefits: ["Start the same day", "Avoid setup mistakes"],
    howItWorks: ["Request a consultation", "We walk through setup with you", "You start collecting reviews"],
    industries: [], related: ["business-growth-os"],
    faqs: [{ q: "Is support delivered in person?", a: "Support is by phone, WhatsApp and online. We do not claim local offices outside our registered address." }],
  },
  {
    slug: "google-business-profile-management", name: "Google Business Profile Management", kind: "product", category: "Local SEO", status: "live",
    tagline: "Sync Google reviews and publish approved replies from one place",
    description: "Connect your own Google Business Profile via OAuth (once the platform Google app is approved and configured) to sync reviews and publish owner-approved replies from your dashboard. Posts, offers and scheduling are not built yet.",
    features: ["Owner-authorized Google OAuth review sync (requires approved platform app)", "Imported review inbox", "One-click publishing for owner-approved replies to synced Google reviews"],
    benefits: ["Fewer tabs to manage", "Faster replies to customers", "Consistent reply workflow across locations"],
    howItWorks: ["Connect your Google Business Profile via OAuth and pick your location (once platform OAuth is configured)", "Reviews sync into your inbox", "Draft, approve and publish replies"],
    industries: [], related: ["review-reply-studio"],
    faqs: [{ q: "Are replies posted automatically?", a: "No. Every reply is reviewed and approved by the business owner before publishing, and publishing requires an approved platform Google OAuth app plus the owner's connected Google location." }],
  },
  {
    slug: "local-seo-rank-tracking", name: "Local SEO & Rank Tracking", kind: "product", category: "Local SEO", status: "coming_soon",
    tagline: "See where you appear on Google Maps",
    description: "Planned: keyword and map ranking tracking for your area. Not available yet.",
    features: ["Keyword tracking (planned)", "Map pack position (planned)"],
    benefits: ["Know if more reviews lift your ranking"],
    howItWorks: ["Coming soon — call us to be notified"],
    industries: [], related: ["google-business-profile-management"],
    faqs: [{ q: "Is it available now?", a: "No. It is planned and not yet built." }],
  },
  {
    slug: "website-seo-audit", name: "Website SEO Audit", kind: "product", category: "Local SEO", status: "live",
    tagline: "Find and fix what holds your website back",
    description: "Run technical and on-page checks on your website with plain-language recommendations to improve search visibility.",
    features: ["Technical, metadata and on-page checks", "Plain-language priority fixes and summary"],
    benefits: ["Clear list of what to fix first", "Spot missing titles, descriptions and tags fast"],
    howItWorks: ["Enter your website URL", "Review the audit checks and score", "Apply the prioritized fixes"],
    industries: [], related: ["local-seo-rank-tracking"],
    faqs: [{ q: "Do I need technical skills to use the audit?", a: "No. Each finding includes a plain-language explanation of what to check and fix." }],
  },
  {
    slug: "erp-inventory-finance", name: "ERP, Inventory & Finance", kind: "product", category: "Operations", status: "live",
    tagline: "Stock, purchases, invoices and finance records",
    description: "Manage products, stock levels, suppliers, purchase orders, invoices, quotations and expense records inside your business dashboard.",
    features: ["Inventory & stock movement tracking", "Suppliers and purchase orders", "GST-ready invoices, quotes and expenses"],
    benefits: ["Fewer separate tools and spreadsheets", "Real-time visibility into stock and receivables"],
    howItWorks: ["Add your items and suppliers", "Record purchases, sales and invoices", "Track stock and finance summaries in one place"],
    industries: [], related: ["business-growth-os"],
    faqs: [{ q: "Does it work alongside billing and orders?", a: "Yes. Inventory and finance records live in the same workspace as your orders, bookings and CRM." }],
  },
  {
    slug: "email-sms-whatsapp-marketing", name: "Email, SMS & WhatsApp Marketing", kind: "product", category: "Marketing", status: "live",
    tagline: "Consented invitations, reminders, QR shares, and voucher outreach across three channels",
    description: "Reach customers with direct email invitations and offer cards (SMTP/Resend), one-tap consented SMS and WhatsApp handoffs in five languages, Universal QR codes, digital shop enquiries, and optional SMS gateway / Meta WhatsApp Cloud API integration.",
    features: ["Direct review invitation & gift card emails with SPF/DMARC checks (requires SMTP or Resend)", "Consented one-tap WhatsApp & SMS handoffs with opt-out and CRM consent checks", "WhatsApp & SMS QR codes, digital card CTAs, and referral/voucher PNG share cards", "Optional HTTPS SMS gateway (DLT-ready) and Meta WhatsApp Cloud API hooks"],
    benefits: ["Connect offline QR visits to friendly follow-ups", "Respect customer consent and regional language preferences", "Keep honest separation between instant share flows and API-based automation"],
    howItWorks: ["Add your WhatsApp, phone, and email details in Business Setup", "Prepare consented invitations or share vouchers/cards in one tap", "Optionally connect SMTP/Resend, SMS/DLT gateway, or Meta Cloud API for automated alerts"],
    industries: [], related: ["qr-review-marketing", "ai-content-studio", "digital-business-card"],
    faqs: [
      { q: "Do I need API keys to use WhatsApp and SMS invitations?", a: "No. One-tap consented wa.me and sms: handoffs plus QR codes work right away. Automated server-sent alerts require your own SMS/DLT gateway or Meta WhatsApp Cloud API credentials." },
      { q: "Is a drag-and-drop bulk newsletter builder included?", a: "Not yet. Email today powers review invitations, gift cards/vouchers, account/onboarding mail, white-label agency senders, and domain testing." },
    ],
  },
  {
    slug: "student-ambassadors", name: "Student Ambassadors & Field Sales", kind: "service", category: "Partners", status: "coming_soon",
    tagline: "Dedicated campus applications, field territories and leaderboards (planned)",
    description: "Planned: a dedicated in-app Student Ambassador management module for campus applications, assigned local leads, and field-sales milestones. Not built yet — today students and field reps join the live Affiliate Programme.",
    features: ["Campus applications & territories (planned)", "Field-sales milestones & leaderboards (planned)", "Live alternative today: personal link, QR code & commission via Affiliate Programme"],
    benefits: ["Learn practical digital marketing with local businesses", "Transparent tracking on real paid plans via the live Affiliate Programme"],
    howItWorks: ["Read the Marketing Guide to prepare your local demo", "Apply via /affiliate-program to start today", "Dedicated ambassador workflows launch in a future update"],
    industries: [], related: ["email-sms-whatsapp-marketing", "qr-review-marketing"],
    faqs: [{ q: "Can students participate right now?", a: "Yes — through the live Affiliate Programme (/affiliate-program). Only the dedicated campus management module is planned." }],
  },
];

export function catalogBySlug(slug: string): CatalogItem | undefined {
  return CATALOG.find((c) => c.slug === slug);
}
export function liveCatalog(): CatalogItem[] {
  return CATALOG.filter((c) => c.status === "live");
}
export function relatedItems(item: CatalogItem): CatalogItem[] {
  return item.related.map(catalogBySlug).filter((c): c is CatalogItem => !!c);
}
/** Location pages are generated only for products that exist today. */
export function locationEligible(item: CatalogItem): boolean {
  return item.status === "live" && item.kind === "product";
}
