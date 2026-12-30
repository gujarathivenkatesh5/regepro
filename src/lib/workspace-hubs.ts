import { getCategorySpecialisation } from "./business-category-specialisation";
import { customerWordForContext, usesFoodDietaryCategory } from "./feature-registry";

export interface WorkspaceDisplayContext {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
  services?: readonly { name?: string | null; service_category?: string | null }[] | null | undefined;
  capabilityOverrides?: Record<string, boolean> | null | undefined;
}

export interface HubSubTab {
  id: string;
  label: string;
  keywords?: string;
}

export interface WorkspaceHubDef {
  /** Primary tab/view id used as the sidebar anchor & default target */
  id: string;
  label: string;
  group: string;
  description: string;
  subTabs: readonly HubSubTab[];
}

/**
 * Consolidated 7-group / 22-hub Owner & Business Sidebar.
 * Groups all ~95 dashboard & Growth OS modules into cohesive workspaces so no feature is lost
 * while keeping the sidebar short, clear, and effortless to scan.
 */
export const OWNER_WORKSPACE_HUBS: readonly WorkspaceHubDef[] = [
  // 1. OVERVIEW & REPUTATION
  {
    id: "overview",
    label: "Dashboard & Calendar",
    group: "Overview & Reputation",
    description: "Business summary, role task calendar, and review readiness checklist.",
    subTabs: [
      { id: "overview", label: "Overview", keywords: "home summary stats metrics" },
      { id: "calendars", label: "Calendars & Tasks", keywords: "schedule upcoming planner" },
      { id: "checklist", label: "Review Checklist", keywords: "onboarding setup tasks" },
    ],
  },
  {
    id: "responses",
    label: "Reviews & Feedback",
    group: "Overview & Reputation",
    description: "AI reply studio, Google reviews, platform links, customer drafts & feedback.",
    subTabs: [
      { id: "responses", label: "Reply Studio", keywords: "ai reply generator reviews" },
      { id: "platforms", label: "Review Platforms", keywords: "google tripadvisor zomato links" },
      { id: "google_profile", label: "Google Profile", keywords: "gbp sync locations" },
      { id: "feedback", label: "Private Feedback", keywords: "complaints suggestions ratings" },
      { id: "drafts", label: "Customer Drafts", keywords: "ai writer drafts history" },
      { id: "insights", label: "Review Insights", keywords: "sentiment analytics charts" },
    ],
  },
  {
    id: "qr",
    label: "QR, Links & Invites",
    group: "Overview & Reputation",
    description: "QR standees, bulk print studio cards, staff invite QR codes & share links.",
    subTabs: [
      { id: "qr", label: "QR & Design Studio", keywords: "standee poster table qr" },
      { id: "print_cards", label: "Templates & Cards", keywords: "bulk print badges" },
      { id: "invite", label: "Staff QR & Invites", keywords: "whatsapp sms review invite" },
      { id: "links", label: "Public Links", keywords: "short url ordering booking" },
    ],
  },

  // 2. SALES, CRM & ENGAGEMENT
  {
    id: "crm",
    label: "CRM, Leads & Quotes",
    group: "Sales, CRM & Loyalty",
    description: "Pipeline board, AI outreach assistant, customers directory, quotations & sales reports.",
    subTabs: [
      { id: "crm", label: "Sales Dashboard", keywords: "crm revenue funnel" },
      { id: "leads", label: "Pipeline & Leads", keywords: "ai assistant whatsapp call script" },
      { id: "customers", label: "Customers", keywords: "contacts directory history" },
      { id: "quotes", label: "Quotations", keywords: "proposals estimates pdf" },
      { id: "sales_reports", label: "Sales Reports", keywords: "pipeline conversion team metrics" },
    ],
  },
  {
    id: "loyalty",
    label: "Loyalty, Offers & Shop",
    group: "Sales, CRM & Loyalty",
    description: "Stamp cards, points, wallet, referral links, promo vouchers & public store.",
    subTabs: [
      { id: "loyalty", label: "Loyalty & Referrals", keywords: "stamps points rewards wallet" },
      { id: "promotions", label: "Vouchers & Coupons", keywords: "discounts promo codes" },
      { id: "shop", label: "Online Shop", keywords: "ecommerce storefront catalog" },
    ],
  },
  {
    id: "tickets",
    label: "Support & Client Portal",
    group: "Sales, CRM & Loyalty",
    description: "Customer support tickets, unified inbox, portal documents & recurring plans.",
    subTabs: [
      { id: "tickets", label: "Support Tickets", keywords: "helpdesk complaints sla" },
      { id: "worldwide_hub", label: "Inbox, Portal & Plans", keywords: "shared portal docs subscriptions" },
    ],
  },

  // 3. GROWTH & SEO
  {
    id: "growth",
    label: "Growth & Brand Studio",
    group: "Growth & SEO",
    description: "Landing pages, promotional campaigns, social calendar, media library & client approvals.",
    subTabs: [
      { id: "growth", label: "Growth Dashboard", keywords: "funnel leads conversion" },
      { id: "growth_brand_hub", label: "Brand Studio", keywords: "brand kit messaging" },
      { id: "landing", label: "Landing Pages", keywords: "microsite builder funnel" },
      { id: "campaigns", label: "Campaigns", keywords: "whatsapp email broadcasts" },
      { id: "content_calendar", label: "Content Calendar", keywords: "social planner schedule" },
      { id: "media", label: "Media Library", keywords: "assets photos creatives" },
      { id: "client_approvals", label: "Client Approvals", keywords: "signoff deliverables" },
    ],
  },
  {
    id: "seo_audit",
    label: "SEO & Listings",
    group: "Growth & SEO",
    description: "Website SEO audits, technical fixes, local directory listings, keywords & competitors.",
    subTabs: [
      { id: "seo_audit", label: "Website SEO Audit", keywords: "core web vitals check" },
      { id: "repairs", label: "Repair Centre", keywords: "meta schema broken links" },
      { id: "listings", label: "Listings Manager", keywords: "nap citations directories" },
      { id: "keywords", label: "Keywords & Ranks", keywords: "search ranking serps" },
      { id: "competitors", label: "Competitors", keywords: "benchmarking spy" },
    ],
  },

  // 4. OPERATIONS & SERVICE
  {
    id: "appointments",
    label: "Bookings & Queue",
    group: "Operations",
    description: "Appointments schedule, public booking page, holidays/blockouts & token queue.",
    subTabs: [
      { id: "appointments", label: "Appointments", keywords: "bookings slots calendar" },
      { id: "booking_page", label: "Booking Page & Hours", keywords: "opening hours public bookings" },
      { id: "booking_rules", label: "Blocked Times & Days", keywords: "closures special hours holidays" },
      { id: "queue", label: "Queue Tokens", keywords: "waitlist counter token display" },
    ],
  },
  {
    id: "pos_floor",
    label: "POS, Floor, Menu & Orders",
    group: "Operations",
    description: "Floor tables & QR codes, counter POS billing, online/table orders, menu items & reservations.",
    subTabs: [
      { id: "pos_floor", label: "Floor & Tables", keywords: "dining map qr seat guests" },
      { id: "pos_billing", label: "POS Billing", keywords: "cash drawer receipt split pay" },
      { id: "orders", label: "Orders Board", keywords: "table online delivery orders print" },
      { id: "menu", label: "Menu & Catalogue", keywords: "dishes catalog pricing" },
      { id: "reservations", label: "Reservations & Waitlist", keywords: "table booking waitlist" },
    ],
  },
  {
    id: "kds_kot",
    label: "Kitchen, Bar & Dispatch",
    group: "Operations",
    description: "Live KOT/BOT displays, waiter/runner pass, delivery dispatch & recipes/GST/58mm printers.",
    subTabs: [
      { id: "kds_kot", label: "Kitchen Display (KOT)", keywords: "kitchen ticket cook pocket print" },
      { id: "kds_bot", label: "Bar Display (BOT)", keywords: "drinks beverage tickets" },
      { id: "runner_pass", label: "Waiter Pass & Calls", keywords: "ready pickup table calls" },
      { id: "dispatch_board", label: "Delivery & Pickup", keywords: "takeaway rider whatsapp status" },
      { id: "recipes_reports", label: "Recipes, GST & Printers", keywords: "58mm pocket thermal printer bom" },
    ],
  },
  {
    id: "industry_tools",
    label: "Verticals, Jobs & Assets",
    group: "Operations",
    description: "Rooms & stays, photo shoots, housekeeping, field service jobs, projects & universal kits.",
    subTabs: [
      { id: "industry_tools", label: "Industry Tools Hub", keywords: "category tools vertical" },
      { id: "universal_workspace", label: "Assets & Kits", keywords: "equipment allocations blueprints" },
      { id: "service_jobs", label: "Service Jobs", keywords: "work orders repair dispatch" },
      { id: "housekeeping", label: "Housekeeping", keywords: "room turnovers cleaning" },
      { id: "rooms", label: "Rooms & Stays", keywords: "hotel suites checkin checkout" },
      { id: "shoots", label: "Photo Shoots", keywords: "studio galleries client selection" },
      { id: "projects", label: "Projects & Multi-Day Schedules", keywords: "milestones deliverables multi day sessions events crew" },
    ],
  },

  // 5. INVENTORY & FINANCE
  {
    id: "products",
    label: "Inventory & Purchasing",
    group: "Inventory & Finance",
    description: "Products & SKUs, stock ledger, warehouses, suppliers & purchase orders.",
    subTabs: [
      { id: "products", label: "Products & Services", keywords: "items catalog sku barcode" },
      { id: "stock", label: "Stock & Ledger", keywords: "adjustments low stock movements" },
      { id: "warehouses", label: "Warehouses", keywords: "godowns storage locations" },
      { id: "suppliers", label: "Suppliers", keywords: "vendors contacts" },
      { id: "purchase_orders", label: "Purchase Orders", keywords: "po grn restock" },
    ],
  },
  {
    id: "finance",
    label: "Finance, Invoices & Reports",
    group: "Inventory & Finance",
    description: "Cashflow overview, GST invoices & payments, expenses, budgets, advances & reports.",
    subTabs: [
      { id: "finance", label: "Finance Dashboard", keywords: "revenue profit cashflow" },
      { id: "invoices", label: "Invoices & Payments", keywords: "bills tax gst receipts" },
      { id: "expenses", label: "Expenses", keywords: "bills petty cash payouts" },
      { id: "budgets", label: "Budgets", keywords: "targets limits spend" },
      { id: "advances", label: "Staff Advances", keywords: "loans deductions" },
      { id: "reports", label: "Report Builder", keywords: "analytics csv export" },
    ],
  },

  // 6. TEAM & ORGANISATION
  {
    id: "staff",
    label: "Team, Roles & Tasks",
    group: "Team & Organisation",
    description: "Staff profiles, RBAC roles, invitations, tasks, performance, announcements & exits.",
    subTabs: [
      { id: "staff", label: "Staff Directory", keywords: "employees team members" },
      { id: "roles", label: "Roles & Permissions", keywords: "rbac access control" },
      { id: "invitations", label: "Staff Invitations", keywords: "onboarding invite codes" },
      { id: "tasks", label: "Tasks", keywords: "assignments checklist" },
      { id: "performance", label: "Performance", keywords: "reviews kpis appraisals" },
      { id: "announcements", label: "Announcements", keywords: "notices team updates" },
      { id: "exits", label: "Exits & Handover", keywords: "offboarding resignation" },
    ],
  },
  {
    id: "attendance",
    label: "Attendance, Leave & Payroll",
    group: "Team & Organisation",
    description: "Daily check-ins, attendance insights, leave requests, shifts, salary payroll & HR docs.",
    subTabs: [
      { id: "attendance", label: "Attendance", keywords: "checkin checkout qr geofence" },
      { id: "attendance_insights", label: "Attendance Insights", keywords: "late flags overtime trends" },
      { id: "leave", label: "Leave Requests", keywords: "time off holidays approval" },
      { id: "shifts", label: "Shifts & Time Zone", keywords: "rosters schedule timings" },
      { id: "payroll", label: "Payroll & Payslips", keywords: "salary payouts deductions" },
      { id: "hr_documents", label: "HR Documents", keywords: "contracts id letters" },
    ],
  },
  {
    id: "appreciation",
    label: "Appreciation & Awards",
    group: "Team & Organisation",
    description: "Employee appreciation feed, staff recognition QR badges & printable award certificates.",
    subTabs: [
      { id: "appreciation", label: "Appreciation Feed", keywords: "kudos customer praise" },
      { id: "appreciation_qr", label: "Employee QR Codes", keywords: "staff tip review qr" },
      { id: "awards", label: "Recognition & Awards", keywords: "certificates employee of month" },
    ],
  },
  {
    id: "organisation",
    label: "Branches & Workflows",
    group: "Team & Organisation",
    description: "Branches, departments, regions, approval chains, automations & agency hierarchy.",
    subTabs: [
      { id: "organisation", label: "Branches & Departments", keywords: "multi branch teams" },
      { id: "org_units", label: "Regions & Zones", keywords: "territories hierarchy" },
      { id: "approvals", label: "Approvals", keywords: "signoff rules requests" },
      { id: "workflows", label: "Workflows", keywords: "process templates" },
      { id: "agency", label: "Agency & Franchise", keywords: "multi location partners" },
      { id: "marketplace", label: "Professional Services", keywords: "experts addons" },
    ],
  },

  // 7. AI & BUSINESS SETTINGS
  {
    id: "aiconfig",
    label: "AI Studio & Integrations",
    group: "AI & Settings",
    description: "BYOK/managed API keys, AI Studio, AI Chat, Content Studio, automations & webhooks.",
    subTabs: [
      { id: "aiconfig", label: "AI & API Keys", keywords: "providers models quota test" },
      { id: "content", label: "Content Studio", keywords: "social posts captions copy" },
      { id: "ai_studio", label: "AI Studio", keywords: "prompts marketing generators" },
      { id: "ai_chat", label: "AI Chat", keywords: "copilot business assistant" },
      { id: "automations", label: "Automations", keywords: "triggers webhooks actions" },
      { id: "integrations", label: "Integrations & Social", keywords: "meta whatsapp connectors" },
    ],
  },
  {
    id: "setup",
    label: "Business Setup & Profile",
    group: "AI & Settings",
    description: "Onboarding profile, team & services, address/areas, industry modules & custom fields.",
    subTabs: [
      { id: "setup", label: "Business Setup", keywords: "services phones description" },
      { id: "profile", label: "Business Profile", keywords: "logo theme hours name" },
      { id: "locations", label: "Locations & Areas", keywords: "branches service radius" },
      { id: "industry_setup", label: "Industry & Modules", keywords: "capabilities switches category" },
      { id: "customisation_engine", label: "Feature Customisation & Schedules", keywords: "toggles sidebar labels multi day wedding event sessions crew" },
      { id: "templates", label: "Industry Templates", keywords: "presets packs" },
      { id: "custom_fields", label: "Custom Fields", keywords: "metadata schema attributes" },
    ],
  },
  {
    id: "page_design",
    label: "Review Page & AI Rules",
    group: "AI & Settings",
    description: "Customer review page appearance, star-based journey & AI writing instructions.",
    subTabs: [
      { id: "page_design", label: "Review Page Design", keywords: "theme colors layout" },
      { id: "journey", label: "Customer Journey", keywords: "star routing feedback rules" },
      { id: "ai", label: "AI Review Settings", keywords: "tone languages writer instructions" },
    ],
  },
  {
    id: "access",
    label: "Access, Activity & Billing",
    group: "AI & Settings",
    description: "Owner logins, audit logs, subscription plans, billing invoices & privacy requests.",
    subTabs: [
      { id: "access", label: "Access & Permissions", keywords: "owners security" },
      { id: "activity", label: "Activity Log", keywords: "audit history changes" },
      { id: "plan", label: "Plan & Upgrade", keywords: "subscription purchase checkout" },
      { id: "billing", label: "Billing & Invoices", keywords: "receipts renewals" },
      { id: "data_requests", label: "Data & Privacy", keywords: "gdpr export deletion" },
    ],
  },
] as const;

export const MANAGE_HUB_GROUPS: { group: string; items: { id: string; label: string }[] }[] = (() => {
  const map = new Map<string, { id: string; label: string }[]>();
  for (const hub of OWNER_WORKSPACE_HUBS) {
    const arr = map.get(hub.group) ?? [];
    arr.push({ id: hub.id, label: hub.label });
    map.set(hub.group, arr);
  }
  return Array.from(map.entries()).map(([group, items]) => ({ group, items }));
})();

const TAB_TO_OWNER_HUB = new Map<string, WorkspaceHubDef>();
for (const hub of OWNER_WORKSPACE_HUBS) {
  TAB_TO_OWNER_HUB.set(hub.id, hub);
  for (const sub of hub.subTabs) {
    TAB_TO_OWNER_HUB.set(sub.id, hub);
  }
}

export function resolveManageHubForTab(tabOrShortcutId: string): WorkspaceHubDef {
  const baseId = tabOrShortcutId.split("#")[0] || "overview";
  return TAB_TO_OWNER_HUB.get(baseId) ?? OWNER_WORKSPACE_HUBS[0]!;
}

export function firstAllowedTabInHub(
  hub: WorkspaceHubDef,
  isAllowed: (id: string) => boolean,
): string {
  if (isAllowed(hub.id)) return hub.id;
  const hit = hub.subTabs.find((s) => isAllowed(s.id));
  return hit?.id ?? hub.id;
}

export interface HubSearchMatch {
  id: string;
  label: string;
  hubLabel: string;
  group: string;
}

const COMMERCE_TYPES = new Set([
  "retail_ecommerce",
  "jewelry_accessories",
  "fashion_lifestyle",
  "building_materials_hardware",
  "publishing_stationery",
  "chemical_pharma_distribution",
  "manufacturing_industrial",
  "farming_rural_agritech",
  "pets_agriculture_nature",
]);

function isFoodWorkspace(ctx?: WorkspaceDisplayContext): boolean {
  if (!ctx) return true;
  if (usesFoodDietaryCategory(ctx)) return true;
  const ov = ctx.capabilityOverrides;
  return Boolean(ov && (ov["food_kot"] || ov["food_bot"] || ov["food_tables"]));
}

function isCommerceWorkspace(ctx?: WorkspaceDisplayContext): boolean {
  if (!ctx) return false;
  if (isFoodWorkspace(ctx)) return false;
  return Boolean(
    (ctx.businessType && COMMERCE_TYPES.has(ctx.businessType)) ||
      ctx.industryCategory === "electronics_technology_retail" ||
      ctx.industryCategory === "e_commerce_online_businesses" ||
      ctx.industryCategory === "wholesale_distribution_supply" ||
      ctx.industryCategory === "art_crafts_handmade_businesses",
  );
}

function hasFoodSubTabs(subIds?: readonly string[]): boolean {
  if (!subIds) return false;
  return subIds.some((id) =>
    ["kds_kot", "kds_bot", "runner_pass", "recipes_reports", "pos_floor", "reservations"].includes(id),
  );
}

const INDUSTRY_TOOLS_HUB_LABELS: Record<string, { label: string; subLabel: string; description: string }> = {
  photography_videography: {
    label: "Shoots, Gear & Multi-Day Events",
    subLabel: "Studio Operations",
    description: "Photo/video shoots, multi-day events, camera gear allocations & studio schedules.",
  },
  media_printing_advertising: {
    label: "Productions, Assets & Projects",
    subLabel: "Production Operations",
    description: "Creative shoots, campaign productions, studio equipment & client schedules.",
  },
  food_beverage: {
    label: "Kitchen Ops, Gear & Catering",
    subLabel: "Dining & Catering Ops",
    description: "Catering projects, kitchen equipment allocations, maintenance & custom ops.",
  },
  beauty_personal_care: {
    label: "Salon Ops & Jobs",
    subLabel: "Salon & Spa Records",
    description: "Packages, stylist jobs, bridal events, tools & client care.",
  },
  healthcare_wellness: {
    label: "Clinical Ops, Care Plans & Assets",
    subLabel: "Clinic & Care Hub",
    description: "Care plans, multi-day visits, diagnostic equipment & medical facility schedules.",
  },
  automotive: {
    label: "Workshop, Job Cards & Bays",
    subLabel: "Auto Workshop Hub",
    description: "Vehicle job cards, service bays, fleet equipment & multi-stage repairs.",
  },
  education_coaching: {
    label: "Courses, Batches & Resources",
    subLabel: "Academy Hub",
    description: "Cohort schedules, lab kits, student tasks & academic batch operations.",
  },
  travel_tourism: {
    label: "Stays, Housekeeping & Tours",
    subLabel: "Hospitality Desk",
    description: "Rooms & stays, housekeeping turnovers, tour schedules & guest resources.",
  },
  real_estate_construction: {
    label: "Sites, Phases & Equipment",
    subLabel: "Site Operations",
    description: "Site visits, construction phases, machinery allocations & handover milestones.",
  },
  events_entertainment: {
    label: "Events, Staging & Schedules",
    subLabel: "Event Production Hub",
    description: "Multi-day event schedules, AV/decor gear allocation, crew tasks & coverage.",
  },
  jewelry_accessories: {
    label: "Custom Orders, Repairs & Vault",
    subLabel: "Jewellery Workshop",
    description: "Custom pieces, repairs, appraisal records & high-value deliverables.",
  },
  retail_ecommerce: {
    label: "Store Ops, Exchanges & Assets",
    subLabel: "Store Operations",
    description: "Returns/exchanges, credit ledgers, store counters & multi-day rollouts.",
  },
  home_services_repairs: {
    label: "Field Jobs, Dispatch & Tools",
    subLabel: "Field Service Hub",
    description: "Field work orders, technician assignments, tools & multi-day installations.",
  },
  rentals_leasing: {
    label: "Fleet, Rentals & Allocations",
    subLabel: "Rental Operations",
    description: "Equipment & vehicle allocations, return inspections & leasing contracts.",
  },
  legal_notary_compliance: {
    label: "Matters, Cases & Filings",
    subLabel: "Legal Practice Hub",
    description: "Client matters, filing milestones, compliance deadlines & document vaults.",
  },
  finance_banking: {
    label: "Engagements, Audits & Docs",
    subLabel: "Advisory & Audit Hub",
    description: "Audit cycles, compliance milestones, client filings & engagement schedules.",
  },
  business_professional_services: {
    label: "Engagements, Milestones & Docs",
    subLabel: "Consulting Operations",
    description: "Client retainers, deliverables, contracts & multi-phase advisory schedules.",
  },
  technology_communication: {
    label: "Projects, Sprints & Assets",
    subLabel: "Tech Delivery Hub",
    description: "Implementation sprints, device/IT assets, rollouts & client milestones.",
  },
  manufacturing_industrial: {
    label: "Production, BOM & Plant Ops",
    subLabel: "Manufacturing Hub",
    description: "Production batches, shop-floor equipment, quality checks & dispatch schedules.",
  },
  building_materials_hardware: {
    label: "Site Supply, Quotes & Fleet",
    subLabel: "Hardware & Supply Hub",
    description: "Contractor estimates, phased material dispatches, fleet loads & site schedules.",
  },
  publishing_stationery: {
    label: "Print Runs, Editions & Orders",
    subLabel: "Publishing & Print Hub",
    description: "Print production stages, press machines, bulk orders & distribution.",
  },
  fashion_lifestyle: {
    label: "Custom Tailoring & Lookbooks",
    subLabel: "Atelier & Boutique Hub",
    description: "Bespoke fittings, alteration schedules, designer orders & boutique stock.",
  },
  pets_agriculture_nature: {
    label: "Vet Care, Grooming & Nursery",
    subLabel: "Vet & Pet Care Hub",
    description: "Pet care plans, grooming slots, vet equipment & farm/garden supply jobs.",
  },
  farming_rural_agritech: {
    label: "Crop Advisory, Inputs & Fleet",
    subLabel: "Agri-Tech Operations",
    description: "Field visits, crop programs, farm equipment allocations & rural supply schedules.",
  },
  chemical_pharma_distribution: {
    label: "Batches, Cold-Chain & Supply",
    subLabel: "Pharma & Chemical Hub",
    description: "Batch compliance, cold-chain allocations, stockists & B2B schedules.",
  },
  government_public_services: {
    label: "Citizen Cases, Permits & Field",
    subLabel: "Public Service Desk",
    description: "Application queues, permit approvals, field inspections & public programs.",
  },
  religious_astrological_spiritual: {
    label: "Ceremonies, Consults & Events",
    subLabel: "Temple & Advisory Hub",
    description: "Ceremony bookings, priest schedules, festival preparations & hall bookings.",
  },
  custom: {
    label: "Service Ops, Jobs & Schedules",
    subLabel: "Business Operations Hub",
    description: "Custom workflows, multi-day client schedules, equipment & deliverables.",
  },
};

export function resolveOwnerHubDisplay(
  hubId: string,
  ctx?: WorkspaceDisplayContext,
  activeSubIds?: readonly string[],
): { label: string; description: string } {
  const baseHub = OWNER_WORKSPACE_HUBS.find((h) => h.id === hubId) ?? OWNER_WORKSPACE_HUBS[0]!;
  if (!ctx || (!ctx.businessType && !ctx.industryCategory)) {
    return { label: baseHub.label, description: baseHub.description };
  }
  const food = isFoodWorkspace(ctx) || hasFoodSubTabs(activeSubIds);
  const commerce = isCommerceWorkspace(ctx);
  const spec = getCategorySpecialisation(ctx.businessType, ctx.industryCategory);

  if (hubId === "appointments") {
    if (ctx.industryCategory === "sports_fitness_wellness") {
      return {
        label: "Classes, Trainers & Queue",
        description: "Class schedules, trainer bookings, check-in queue & holiday hours.",
      };
    }
    if (ctx.businessType === "healthcare_wellness") {
      return {
        label: "Appointments & OPD Queue",
        description: "Patient appointments, clinic hours, blockouts & OPD queue tokens.",
      };
    }
    if (ctx.businessType === "beauty_personal_care") {
      return {
        label: "Appointments & Walk-ins",
        description: "Salon appointments, stylist booking page, off days & walk-in queue.",
      };
    }
    if (ctx.businessType === "automotive") {
      return {
        label: "Bay Bookings & Queue",
        description: "Vehicle drop-off slots, workshop hours & service token queue.",
      };
    }
    return { label: baseHub.label, description: baseHub.description };
  }

  if (hubId === "pos_floor") {
    if (food) return { label: baseHub.label, description: baseHub.description };
    if (commerce) {
      return {
        label: "POS, Catalogue & Orders",
        description: "Counter POS billing, product catalogue, online & pickup orders.",
      };
    }
    return {
      label: "POS, Services & Orders",
      description: "Counter checkout, service catalogue & customer order tracking.",
    };
  }

  if (hubId === "kds_kot") {
    if (food) return { label: baseHub.label, description: baseHub.description };
    return {
      label: "Delivery & Dispatch",
      description: "Pickup, takeaway & delivery handoffs with live customer notifications.",
    };
  }

  if (hubId === "industry_tools") {
    if (ctx.industryCategory === "sports_fitness_wellness") {
      return {
        label: "Fitness Ops, Plans & Assets",
        description: "Member check-ins, PT sessions, training plans & gym equipment.",
      };
    }
    if (ctx.industryCategory === "transport_logistics_delivery") {
      return {
        label: "Fleet, Trips & Dispatch",
        description: "Vehicle allocations, trip jobs, delivery schedules & client contracts.",
      };
    }
    if (ctx.industryCategory === "construction_building_infrastructure") {
      return INDUSTRY_TOOLS_HUB_LABELS["real_estate_construction"]!;
    }
    if (ctx.industryCategory === "marine_shipping_aviation") {
      return {
        label: "Fleet, Cargo & Schedules",
        description: "Voyage/cargo schedules, equipment allocations & compliance docs.",
      };
    }
    const mapped = ctx.businessType ? INDUSTRY_TOOLS_HUB_LABELS[ctx.businessType] : undefined;
    if (mapped) return { label: mapped.label, description: mapped.description };
    return {
      label: `Jobs, Assets & ${spec.projectNoun.split("/")[0]?.trim() || "Schedules"}s`,
      description: spec.summary,
    };
  }

  return { label: baseHub.label, description: baseHub.description };
}

export function resolveOwnerSubTabDisplay(
  subId: string,
  ctx?: WorkspaceDisplayContext,
): { label: string; keywords: string } {
  const baseHub = resolveManageHubForTab(subId);
  const sub = baseHub.subTabs.find((s) => s.id === subId);
  const baseLabel = sub?.label ?? subId;
  const baseKeywords = sub?.keywords ?? "";
  if (!ctx || (!ctx.businessType && !ctx.industryCategory)) {
    return { label: baseLabel, keywords: baseKeywords };
  }
  const food = isFoodWorkspace(ctx);
  const commerce = isCommerceWorkspace(ctx);
  const spec = getCategorySpecialisation(ctx.businessType, ctx.industryCategory);

  if (subId === "customers") {
    return {
      label: customerWordForContext(ctx).many,
      keywords: `${baseKeywords} ${customerWordForContext(ctx).one.toLowerCase()}`,
    };
  }
  if (subId === "menu") {
    if (food) return { label: "Menu & Catalogue", keywords: baseKeywords };
    if (commerce) return { label: "Product Catalogue", keywords: "items catalogue pricing barcode" };
    return { label: "Service Catalogue", keywords: "services packages pricing catalogue" };
  }
  if (subId === "pos_billing") {
    if (food) return { label: baseLabel, keywords: baseKeywords };
    return { label: "Counter POS & Billing", keywords: "cash drawer billing receipt split pay invoice" };
  }
  if (subId === "orders") {
    if (food) return { label: baseLabel, keywords: baseKeywords };
    return { label: "Orders & Fulfilment", keywords: "online pickup delivery orders invoice print" };
  }
  if (subId === "dispatch_board") {
    if (food) return { label: baseLabel, keywords: baseKeywords };
    return { label: "Delivery & Pickup", keywords: "delivery pickup courier parcel handoff whatsapp" };
  }
  if (subId === "industry_tools") {
    if (ctx.industryCategory === "sports_fitness_wellness") {
      return { label: "Fitness & Gym Hub", keywords: "membership pt trainer workout" };
    }
    const mapped = ctx.businessType ? INDUSTRY_TOOLS_HUB_LABELS[ctx.businessType] : undefined;
    if (mapped) {
      return { label: mapped.subLabel, keywords: `${spec.label.toLowerCase()} operations tools` };
    }
    return { label: `${spec.label.split("&")[0]?.trim() || "Business"} Hub`, keywords: spec.label.toLowerCase() };
  }
  if (subId === "universal_workspace") {
    if (ctx.businessType === "photography_videography" || ctx.businessType === "media_printing_advertising") {
      return { label: "Camera Gear, Kits & Docs", keywords: "camera lens lighting kit contract call sheet" };
    }
    if (ctx.businessType === "automotive" || ctx.businessType === "home_services_repairs") {
      return { label: "Tools, Bays & Documents", keywords: "tools bay equipment contract checklist" };
    }
    if (ctx.businessType === "beauty_personal_care" || ctx.businessType === "healthcare_wellness") {
      return { label: "Kits, Rooms & Documents", keywords: "kits equipment rooms forms agreements" };
    }
    return { label: "Resources, Kits & Docs", keywords: "assets kits resources contracts blueprints" };
  }
  if (subId === "service_jobs") {
    if (ctx.businessType === "automotive") return { label: "Workshop Job Cards", keywords: "job card vehicle repair bay" };
    if (ctx.businessType === "beauty_personal_care") return { label: "Stylist Job Board", keywords: "bridal styling client jobs work order" };
    if (ctx.businessType === "healthcare_wellness") return { label: "Care Tasks & Follow-ups", keywords: "visit intake lab follow up" };
    if (ctx.businessType === "photography_videography") return { label: "Editing & Crew Tasks", keywords: "retouching editing album tasks" };
    return { label: "Service Work Orders", keywords: "work orders tasks dispatch" };
  }
  if (subId === "projects") {
    if (ctx.businessType === "beauty_personal_care") {
      return { label: "Bridal & Event Plans", keywords: `${baseKeywords} bridal makeup packages` };
    }
    return {
      label: `${spec.projectNoun}s & Schedules`,
      keywords: `${baseKeywords} ${spec.projectNoun.toLowerCase()}`,
    };
  }
  if (subId === "queue") {
    if (ctx.businessType === "healthcare_wellness") return { label: "OPD Queue Tokens", keywords: "patient token waiting room" };
    if (ctx.businessType === "beauty_personal_care") return { label: "Walk-in Queue", keywords: "walkin queue waitlist display" };
    if (ctx.industryCategory === "sports_fitness_wellness") return { label: "Class Check-in Queue", keywords: "gym checkin token queue" };
  }
  if (subId === "appointments") {
    if (ctx.businessType === "healthcare_wellness") return { label: "Patient Appointments", keywords: `${baseKeywords} opd doctor slot` };
    if (ctx.businessType === "beauty_personal_care") return { label: "Salon Appointments", keywords: `${baseKeywords} stylist chair bridal` };
    if (ctx.businessType === "automotive") return { label: "Service Bay Bookings", keywords: `${baseKeywords} workshop vehicle slot` };
    if (ctx.industryCategory === "sports_fitness_wellness") return { label: "Class & Trainer Slots", keywords: `${baseKeywords} trainer workout session` };
  }
  if (subId === "quotes") {
    if (ctx.businessType === "healthcare_wellness") return { label: "Care & Treatment Estimates", keywords: `${baseKeywords} treatment package quote` };
    if (ctx.businessType === "automotive") return { label: "Job Estimates & Quotes", keywords: `${baseKeywords} repair service quote` };
    if (ctx.businessType === "building_materials_hardware" || ctx.businessType === "real_estate_construction") {
      return { label: "BOQ & Site Estimates", keywords: `${baseKeywords} boq tender phase estimate` };
    }
    if (ctx.businessType === "manufacturing_industrial") return { label: "RFQ & Bulk Quotes", keywords: `${baseKeywords} rfq batch quote` };
  }
  return { label: baseLabel, keywords: baseKeywords };
}

export function searchManageHubSubTabs(
  query: string,
  isAllowed: (id: string) => boolean,
  ctx?: WorkspaceDisplayContext,
): HubSearchMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const matches: HubSearchMatch[] = [];
  for (const hub of OWNER_WORKSPACE_HUBS) {
    const enabledSubIds = hub.subTabs.filter((s) => isAllowed(s.id)).map((s) => s.id);
    if (enabledSubIds.length === 0) continue;
    const hubDisp = resolveOwnerHubDisplay(hub.id, ctx, enabledSubIds);
    const hubMatch = hubDisp.label.toLowerCase().includes(q);
    for (const sub of hub.subTabs) {
      if (!isAllowed(sub.id)) continue;
      const subDisp = resolveOwnerSubTabDisplay(sub.id, ctx);
      const text = `${subDisp.label} ${sub.id} ${subDisp.keywords}`.toLowerCase();
      if (hubMatch || text.includes(q)) {
        matches.push({
          id: sub.id,
          label: subDisp.label,
          hubLabel: hubDisp.label,
          group: hub.group,
        });
      }
    }
  }
  return matches;
}

/**
 * Staff Workspace Hubs for /work/$staffId: collapses up to ~55 flat staff pills
 * into 6 clean workspaces while dynamically hiding empty hubs & keeping exact permissions.
 */
export interface WorkHubDef {
  id: string;
  label: string;
  viewIds: readonly string[];
}

export const WORK_WORKSPACE_HUBS: readonly WorkHubDef[] = [
  {
    id: "me",
    label: "My Workspace",
    viewIds: [
      "me",
      "calendars",
      "my_tasks",
      "news",
      "payslips",
      "my_documents",
      "performance",
      "appreciation",
    ],
  },
  {
    id: "crm",
    label: "CRM & Sales",
    viewIds: ["crm", "leads", "customers", "quotes", "reports"],
  },
  {
    id: "ops",
    label: "POS, Kitchen & Bookings",
    viewIds: [
      "pos_floor",
      "pos_billing",
      "orders",
      "menu",
      "reservations",
      "kds_kot",
      "kds_bot",
      "runner_pass",
      "dispatch_board",
      "appointments",
      "booking_page",
      "booking_rules",
      "queue",
      "housekeeping",
      "service_jobs",
      "rooms",
      "shoots",
      "projects",
      "recipes_reports",
      "industry_tools",
      "universal_workspace",
    ],
  },
  {
    id: "inv_fin",
    label: "Inventory & Finance",
    viewIds: [
      "products",
      "stock",
      "warehouses",
      "suppliers",
      "purchase_orders",
      "finance",
      "invoices",
      "expenses",
      "budgets",
      "advances",
      "billing",
    ],
  },
  {
    id: "team",
    label: "Team & HR",
    viewIds: [
      "staff",
      "attendance",
      "attendance_insights",
      "leave",
      "shifts",
      "payroll",
      "hr_documents",
      "team_tasks",
      "team_news",
      "team_performance",
      "team_appreciation",
      "employee_qr",
      "awards",
      "roles",
      "invitations",
      "exits",
      "organisation",
      "org_units",
      "approvals",
      "workflows",
      "agency",
    ],
  },
  {
    id: "growth",
    label: "Loyalty, Growth & AI",
    viewIds: [
      "loyalty",
      "promotions",
      "tickets",
      "worldwide_hub",
      "shop",
      "growth",
      "growth_brand_hub",
      "landing",
      "campaigns",
      "content_calendar",
      "media",
      "client_approvals",
      "seo_audit",
      "repairs",
      "listings",
      "keywords",
      "competitors",
      "google_profile",
      "qr",
      "print_cards",
      "invite",
      "content",
      "ai_studio",
      "ai_chat",
      "automations",
      "integrations",
      "marketplace",
      "custom_fields",
      "templates",
      "customisation_engine",
      "industry_setup",
      "data_requests",
    ],
  },
];

const VIEW_TO_WORK_HUB = new Map<string, WorkHubDef>();
for (const hub of WORK_WORKSPACE_HUBS) {
  for (const vid of hub.viewIds) {
    if (!VIEW_TO_WORK_HUB.has(vid)) VIEW_TO_WORK_HUB.set(vid, hub);
  }
}

export function resolveWorkHubForView(viewId: string): WorkHubDef {
  return VIEW_TO_WORK_HUB.get(viewId) ?? WORK_WORKSPACE_HUBS[0]!;
}

export interface GroupedWorkHub<T extends { id: string; label: string }> {
  id: string;
  label: string;
  items: T[];
}

export function resolveWorkHubDisplay(
  hubId: string,
  ctx?: WorkspaceDisplayContext,
  visibleTabIds?: readonly string[],
): string {
  const base = WORK_WORKSPACE_HUBS.find((h) => h.id === hubId)?.label ?? "Workspace";
  if (hubId !== "ops" || !ctx || (!ctx.businessType && !ctx.industryCategory)) {
    return base;
  }
  if (isFoodWorkspace(ctx) || hasFoodSubTabs(visibleTabIds)) {
    return base;
  }
  if (ctx.businessType === "beauty_personal_care") return "Salon Desk & Bookings";
  if (ctx.industryCategory === "sports_fitness_wellness") return "Classes, PT & Bookings";
  if (ctx.businessType === "healthcare_wellness") return "Appointments & Care Ops";
  if (ctx.businessType === "photography_videography" || ctx.businessType === "media_printing_advertising") {
    return "Shoots, Gear & Schedules";
  }
  if (ctx.businessType === "travel_tourism" && ctx.industryCategory !== "marine_shipping_aviation") {
    return visibleTabIds?.includes("rooms")
      ? "Front Desk, Stays & Bookings"
      : "Tours, Itineraries & Bookings";
  }
  if (ctx.businessType === "automotive") return "Workshop, Bays & Bookings";
  if (ctx.businessType === "education_coaching") return "Classes, Batches & Bookings";
  if (ctx.businessType === "events_entertainment") return "Events, Gear & Schedules";
  if (ctx.businessType === "real_estate_construction" || ctx.industryCategory === "construction_building_infrastructure") {
    return "Sites, Phases & Supply";
  }
  if (ctx.businessType === "rentals_leasing") {
    return ctx.industryCategory === "transport_logistics_delivery"
      ? "Fleet, Trips & Dispatch"
      : "Rentals, Fleet & Bookings";
  }
  if (ctx.businessType === "manufacturing_industrial" || ctx.businessType === "building_materials_hardware") {
    return "Production, Quotes & Supply";
  }
  if (ctx.businessType === "legal_notary_compliance" || ctx.businessType === "finance_banking" || ctx.businessType === "business_professional_services") {
    return "Consults, Matters & Docs";
  }
  if (ctx.businessType === "home_services_repairs") return "Dispatch, Jobs & Bookings";
  if (ctx.businessType === "fashion_lifestyle" || ctx.businessType === "jewelry_accessories") {
    return "Showroom, Custom Orders & POS";
  }
  if (ctx.businessType === "pets_agriculture_nature" || ctx.businessType === "farming_rural_agritech") {
    return "Care, Field & Catalogue";
  }
  if (isCommerceWorkspace(ctx)) return "POS, Catalogue & Orders";
  return "Bookings, Jobs & Operations";
}

export function groupWorkTabs<T extends { id: string; label: string }>(
  visibleTabs: readonly T[],
  ctx?: WorkspaceDisplayContext,
): GroupedWorkHub<T>[] {
  const visibleIds = visibleTabs.map((t) => t.id);
  const buckets = new Map<string, GroupedWorkHub<T>>();
  for (const hub of WORK_WORKSPACE_HUBS) {
    buckets.set(hub.id, {
      id: hub.id,
      label: resolveWorkHubDisplay(hub.id, ctx, visibleIds),
      items: [],
    });
  }
  const extra: T[] = [];
  for (const tab of visibleTabs) {
    const hub = VIEW_TO_WORK_HUB.get(tab.id);
    if (hub) {
      buckets.get(hub.id)?.items.push(tab);
    } else {
      extra.push(tab);
    }
  }
  const res = Array.from(buckets.values()).filter((b) => b.items.length > 0);
  if (extra.length > 0) {
    res.push({ id: "other", label: "Other Tools", items: extra });
  }
  return res;
}
