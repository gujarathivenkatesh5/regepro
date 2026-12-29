// The one Modules & Features registry for Master Admin. Every owner-dashboard section and every Growth OS module
// must have an entry here (src/test/module-catalog.test.ts fails otherwise), so a new feature can't stay outside Master Admin.
// Access itself is decided by the existing engine (`has_feature_for` + `access_permissions` + `feature_flags` + plans + overrides);
// entries that aren't planned are copied into `access_permissions` automatically when Master Admin opens Modules & Features.
import { FEATURE_KEYS, type FeatureKey } from "./entitlements";

export const MODULE_AREAS = [
  "Business Management",
  "Reviews & Reputation",
  "QR Management",
  "Website & Marketing",
  "Online Store",
  "CRM & Leads",
  "Customer Engagement",
  "People & Staff",
  "Operations",
  "Inventory & Purchasing",
  "Finance",
  "AI & Integrations",
  "Sales & Recruitment",
  "Subscription & Billing",
  "Analytics",
] as const;
export type ModuleArea = (typeof MODULE_AREAS)[number];

/** live = built and working; partial = works but some parts need an outside approval or are missing; planned = not built (never shown as active). */
export type ModuleStatus = "live" | "partial" | "planned";

export type CatalogModule = {
  key: string;
  label: string;
  area: ModuleArea;
  status: ModuleStatus;
  /** Plan feature that includes it (plans.features). null = not tied to a plan feature yet. */
  parent: FeatureKey | null;
  /** Always on for every business (sign-in, setup, billing…); cannot be switched off. */
  core?: boolean;
  /** Usage limits that apply (keys of LIMIT_KEYS). */
  limits?: string[];
  /** What is still missing, shown to Master Admin instead of fake controls. */
  missing?: string;
};

const m = (
  key: string,
  label: string,
  area: ModuleArea,
  parent: FeatureKey | null,
  extra: Partial<CatalogModule> = {},
): CatalogModule => ({ key, label, area, parent, status: "live", ...extra });

export const MODULE_CATALOG: CatalogModule[] = [
  // Business management (core sections)
  m("overview", "Dashboard", "Business Management", null, { core: true }),
  m("profile", "Business profile", "Business Management", null, { core: true }),
  m("setup", "Business setup", "Business Management", null, { core: true }),
  m("links", "Public links & QR codes", "Business Management", null, { core: true }),
  m("access", "Access & permissions", "Business Management", null, { core: true }),
  m("activity", "Activity log", "Business Management", null, { core: true }),
  m("locations", "Locations & Service Areas", "Business Management", null, { core: true }),
  m("organisation", "Branches & departments", "Business Management", null, {
    limits: ["branches", "departments"],
  }),
  m("org_units", "Regions, zones & teams", "Business Management", null),
  m("approvals", "Approvals", "Business Management", null),
  m("workflows", "Workflows", "Business Management", null),
  m("templates", "Industry templates", "Business Management", null),
  m("custom_fields", "Custom fields", "Business Management", null),
  m("marketplace", "Professional services", "Business Management", null),
  m("agency", "Agency & franchise", "Business Management", null),
  // Reviews & reputation
  m("responses", "Review reply studio", "Reviews & Reputation", "reviews"),
  m("platforms", "Review platforms", "Reviews & Reputation", "reviews"),
  m("drafts", "Customer review drafts", "Reviews & Reputation", "reviews", {
    limits: ["ai_drafts_month"],
  }),
  m("feedback", "Customer feedback", "Reviews & Reputation", "reviews"),
  m("journey", "Customer journey", "Reviews & Reputation", "reviews"),
  m("page_design", "Review page design", "Reviews & Reputation", "reviews"),
  m("checklist", "Review checklist", "Reviews & Reputation", "reviews"),
  m("ai", "AI review settings", "Reviews & Reputation", null),
  m("google_profile", "Google Business Profile", "Reviews & Reputation", "marketing", {
    status: "partial",
    missing:
      "Review sync and owner-approved reply publishing work once Master Admin configures an approved Google OAuth app and each business connects its own location; posts, offers and scheduling are not built yet.",
  }),
  // QR management
  m("qr", "QR & Design Studio", "QR Management", "reviews"),
  m("invite", "Staff QR & invitations", "QR Management", "reviews"),
  m("print_cards", "Design Studio templates & bulk cards", "QR Management", "marketing"),
  m("appreciation_qr", "Employee QR codes", "QR Management", "staff"),
  // Website & marketing
  m("growth", "Growth dashboard", "Website & Marketing", "marketing"),
  m("landing", "Landing pages", "Website & Marketing", null),
  m("seo_audit", "Website check (SEO)", "Website & Marketing", "marketing"),
  m("repairs", "Repair Centre", "Website & Marketing", "marketing"),
  m("listings", "Listings manager", "Website & Marketing", "marketing"),
  m("keywords", "Keywords & rank tracking", "Website & Marketing", "marketing", {
    status: "partial",
    missing: "Real rank and search-volume numbers need a paid data provider.",
  }),
  m("competitors", "Competitors", "Website & Marketing", "marketing"),
  m("campaigns", "Campaigns", "Website & Marketing", "marketing"),
  m("content_calendar", "Content calendar", "Website & Marketing", "marketing"),
  m("media", "Media library", "Website & Marketing", "marketing"),
  m("client_approvals", "Client approvals", "Website & Marketing", "marketing"),
  // Online store
  m("shop", "Online shop", "Online Store", "inventory"),
  m("menu", "Menu & catalogue", "Online Store", null),
  m("orders", "Table & online orders", "Online Store", null),
  // CRM & leads
  m("crm", "Sales dashboard", "CRM & Leads", null),
  m("leads", "Pipeline & leads", "CRM & Leads", "crm"),
  m("customers", "Customers", "CRM & Leads", "crm"),
  m("quotes", "Quotations", "CRM & Leads", null, { limits: ["quotations_month"] }),
  m("sales_reports", "Sales reports", "CRM & Leads", "crm"),
  // Customer engagement
  m("promotions", "Vouchers & coupons", "Customer Engagement", "marketing"),
  m("loyalty", "Loyalty & referrals", "Customer Engagement", "marketing"),
  m("tickets", "Support tickets", "Customer Engagement", null),
  // People & staff
  m("staff", "Staff", "People & Staff", null, { limits: ["staff"] }),
  m("roles", "Roles & permissions", "People & Staff", "staff"),
  m("performance", "Staff performance", "People & Staff", "staff"),
  m("tasks", "Tasks", "People & Staff", "staff"),
  m("announcements", "Announcements", "People & Staff", "staff"),
  m("attendance", "Attendance", "People & Staff", "staff"),
  m("leave", "Leave requests", "People & Staff", "staff"),
  m("shifts", "Shifts & time zone", "People & Staff", "staff"),
  m("payroll", "Payroll", "People & Staff", "staff"),
  m("hr_documents", "HR documents", "People & Staff", "staff"),
  m("appreciation", "Appreciation dashboard", "People & Staff", "staff"),
  m("awards", "Recognition & awards", "People & Staff", "staff"),
  m("invitations", "Staff invitations", "People & Staff", "staff"),
  m("exits", "Exits & handover", "People & Staff", "staff"),
  m("attendance_insights", "Attendance insights", "People & Staff", "staff"),
  // Operations
  m("appointments", "Appointments", "Operations", "bookings", { limits: ["bookings_month"] }),
  m("pos_floor", "Floor & tables", "Operations", "bookings"),
  m("pos_billing", "POS billing", "Operations", "finance"),
  m("kds_kot", "Kitchen display (KOT)", "Operations", "bookings"),
  m("kds_bot", "Bar display (BOT)", "Operations", "bookings"),
  m("runner_pass", "Waiter pass & calls", "Operations", "bookings"),
  m("dispatch_board", "Delivery & pickup dispatch", "Operations", "bookings"),
  m("housekeeping", "Housekeeping & turnovers", "Operations", "bookings"),
  m("service_jobs", "Service jobs & work orders", "Operations", "bookings"),
  m("reservations", "Reservations & waitlist", "Operations", "bookings"),
  m("recipes_reports", "Recipes, GST & printers", "Operations", "inventory"),
  m("industry_tools", "Industry tools hub", "Operations", null),
  m("universal_workspace", "Assets, kits & blueprints", "Operations", null),
  m("industry_setup", "Industry & module setup", "Business Management", null),
  m("growth_brand_hub", "Growth & Brand Studio", "Website & Marketing", null),
  m("calendars", "Calendars & upcoming tasks", "Operations", null, { core: true }),
  m("booking_page", "Online booking page", "Operations", "bookings"),
  m("booking_rules", "Blocked times & special days", "Operations", "bookings"),
  m("queue", "Queue tokens", "Operations", "bookings"),
  m("projects", "Projects", "Operations", null),
  m("rooms", "Rooms & stays", "Operations", "bookings"),
  m("shoots", "Photo shoots & galleries", "Operations", "bookings"),
  // Inventory & purchasing
  m("products", "Products & services", "Inventory & Purchasing", "inventory"),
  m("stock", "Stock & ledger", "Inventory & Purchasing", "inventory"),
  m("warehouses", "Warehouses", "Inventory & Purchasing", "inventory"),
  m("suppliers", "Suppliers", "Inventory & Purchasing", "inventory"),
  m("purchase_orders", "Purchase orders", "Inventory & Purchasing", "inventory"),
  // Finance
  m("finance", "Finance dashboard", "Finance", null),
  m("invoices", "Invoices & payments", "Finance", "finance"),
  m("expenses", "Expenses", "Finance", "finance"),
  m("budgets", "Budgets", "Finance", "finance"),
  m("advances", "Staff advances & loans", "Finance", "finance"),
  // AI & integrations
  m("content", "Content studio", "AI & Integrations", "ai", { limits: ["ai_requests_month"] }),
  m("ai_studio", "AI Studio", "AI & Integrations", "ai", { limits: ["ai_requests_month"] }),
  m("ai_chat", "AI Chat", "AI & Integrations", "ai", { limits: ["ai_requests_month"] }),
  m("aiconfig", "AI & API configuration", "AI & Integrations", "ai"),
  m("automations", "Automations", "AI & Integrations", "integrations"),
  m("integrations", "Integrations & Social Media", "AI & Integrations", null, {
    status: "partial",
    missing:
      "Social accounts need each provider's developer app and approval; posting and scheduling are not built yet.",
  }),
  // Sales & recruitment
  m("ambassadors", "Student ambassadors & field sales", "Sales & Recruitment", null, {
    status: "planned",
    missing: "Not built yet: applications, sales leads and commissions.",
  }),
  // Subscription & billing
  m("plan", "Plan payments", "Subscription & Billing", null, { core: true }),
  m("billing", "Plan & billing", "Subscription & Billing", null, { core: true }),
  m("data_requests", "Data & deletion requests", "Subscription & Billing", null, { core: true }),
  // Analytics
  m("insights", "Review insights", "Analytics", "reviews"),
  m("reports", "Report builder", "Analytics", null),
  m("worldwide_hub", "Inbox, portal & billing", "Customer Engagement", null, { core: true }),
  m("customisation_engine", "Feature customisation", "Business Management", null, { core: true }),
];

const FEATURE_KEY_SET = new Set<string>(FEATURE_KEYS.map((f) => f.key));
export const isPlanFeatureKey = (k: string) => FEATURE_KEY_SET.has(k);

/** Row for `access_permissions`. A key that is itself a plan feature keeps being plan-checked (as before); others start not plan-gated so no business loses access until Master Admin ties it to plans. */
export function catalogueRow(e: CatalogModule, position: number) {
  const category =
    e.area === "AI & Integrations"
      ? e.key === "integrations" || e.key === "automations"
        ? "integration"
        : "ai"
      : e.area === "Subscription & Billing"
        ? "subscription"
        : "feature";
  return {
    key: e.key,
    label: e.label.slice(0, 120),
    description: (e.missing ?? "").slice(0, 300),
    category,
    parent_feature: isPlanFeatureKey(e.key) ? null : e.parent,
    plan_gated: isPlanFeatureKey(e.key),
    enforcement: e.status === "partial" && e.missing ? "setup" : "menu",
    position,
    area: e.area,
    status: e.status,
  };
}

export const registeredModules = () => MODULE_CATALOG.filter((e) => e.status !== "planned");

/** Which plans include a module (plan features null = everything). Only meaningful when the module is plan-controlled. */
export function plansIncluding(
  e: { key: string; parent: string | null },
  plans: { id: string; features: string[] | null }[],
): string[] {
  const feature = isPlanFeatureKey(e.key) ? e.key : e.parent;
  if (!feature) return [];
  return plans.filter((p) => p.features === null || p.features.includes(feature)).map((p) => p.id);
}

export type ModuleWarning =
  "planned" | "partial" | "not_in_database" | "no_plan_feature" | "on_no_plan" | "switched_off";
export const WARNING_LABELS: Record<ModuleWarning, string> = {
  planned: "Planned — not built yet",
  partial: "Partly working — see what's missing",
  not_in_database: "Not registered yet (opens on next refresh)",
  no_plan_feature: "Not tied to a plan feature, so plans can't include or exclude it",
  on_no_plan: "Plan-controlled but no active plan includes it",
  switched_off: "Switched off for the whole platform",
};

/** Warnings Master Admin should see for one module. */
export function moduleWarnings(
  e: CatalogModule,
  s: {
    inDatabase: boolean;
    planGated: boolean;
    switchOn: boolean;
    parentOn: boolean;
    activePlans: { id: string; features: string[] | null }[];
  },
): ModuleWarning[] {
  const w: ModuleWarning[] = [];
  if (e.status === "planned") return ["planned"];
  if (e.status === "partial") w.push("partial");
  if (!s.inDatabase) w.push("not_in_database");
  if (!e.core && !e.parent && !isPlanFeatureKey(e.key)) w.push("no_plan_feature");
  if (s.planGated && plansIncluding(e, s.activePlans).length === 0) w.push("on_no_plan");
  if (!s.switchOn || !s.parentOn) w.push("switched_off");
  return w;
}

/** Owner menu: hide a section only when the server said it is off; core sections and unknown keys always stay. */
export function sectionHidden(key: string, access: Record<string, boolean> | undefined): boolean {
  if (!access) return false;
  const e = MODULE_CATALOG.find((x) => x.key === key);
  if (!e || e.core) return false;
  return access[key] === false;
}
