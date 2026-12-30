import {
  evaluateFeatureApplicability,
  isContextualModuleAllowed,
  type BusinessFeatureContext,
} from "./feature-registry";
import { resolveOwnerHubDisplay, resolveOwnerSubTabDisplay } from "./workspace-hubs";

// One searchable home for every important setting. Each entry says where it lives, who controls it,
// and whether it is a plan entitlement (what was bought) or a permission (who may do it).
export type SettingScope = "business" | "admin" | "global";
export type SettingKind = "setting" | "permission" | "entitlement";
export type SettingEntry = {
  id: string; title: string; section: string; scope: SettingScope; kind: SettingKind;
  /** business scope: manage-page tab; admin scope: admin tab; global: absolute in-app path. */
  target: string; keywords: string; who: string; help: string;
};

export const SETTINGS: SettingEntry[] = [
  // Business growth
  { id: "overview", title: "Business dashboard", section: "Business Growth", scope: "business", kind: "setting", target: "overview", keywords: "overview home kpi growth summary", who: "Owner & managers", help: "Reviews, leads and growth at a glance." },
  { id: "businesses", title: "My businesses", section: "Business Growth", scope: "global", kind: "setting", target: "/dashboard", keywords: "add business register switch businesses list", who: "Owner", help: "Add or open a business." },
  { id: "landing", title: "Websites & landing pages", section: "Business Growth", scope: "business", kind: "setting", target: "landing", keywords: "website builder landing page create website branding edit websites", who: "Owner & managers with Landing pages", help: "Build and publish pages for your business." },
  { id: "reviews", title: "Reputation & review replies", section: "Business Growth", scope: "business", kind: "setting", target: "responses", keywords: "reviews google reputation reply manage reviews respond", who: "Owner & managers with Review replies", help: "Reply to reviews with AI help; nothing is auto-posted." },
  { id: "invite", title: "Review invitations & campaigns", section: "Business Growth", scope: "business", kind: "setting", target: "invite", keywords: "review campaign invitation request reviews qr", who: "Owner & managers", help: "Send review invitations to customers who agreed." },
  { id: "growth", title: "Marketing & growth tools", section: "Business Growth", scope: "business", kind: "setting", target: "growth", keywords: "marketing campaign create marketing campaign social seo growth automation", who: "Owner & managers with Marketing tools", help: "Campaigns, social posts and growth tools." },
  { id: "crm", title: "CRM & leads", section: "Business Growth", scope: "business", kind: "setting", target: "leads", keywords: "crm leads pipeline customers sales follow up assignment", who: "Owner & staff with CRM access", help: "Lead pipeline, assignment and follow-ups." },
  { id: "quotations", title: "Quotations & Multi-Day Estimator", section: "Sales & Quotes", scope: "business", kind: "setting", target: "quotes", keywords: "quotation quote proposal estimate multi day session wedding event cost margin deliverables invoice convert sync schedule", who: "Owner & staff with CRM view/manage/own", help: "Create standard or multi-day multi-session quotations, assign team roles, share customer links and sync to projects & calendar." },
  { id: "projects", title: "Projects & Multi-Day Schedules", section: "Operations", scope: "business", kind: "setting", target: "projects", keywords: "projects multi day events phases sessions deliverables crew assignment budget burn timesheets client review", who: "Owner & staff with Projects view/manage", help: "Manage multi-day events, project phases, session schedules, crew allocation, budgets and post-delivery review links." },
  { id: "custom-engine", title: "Feature Customisation & Session Engine", section: "Operations", scope: "business", kind: "setting", target: "customisation_engine", keywords: "feature customisation multi day planner wedding event blueprints workflow stages categories operational models widgets", who: "Owner & managers", help: "Enable operational models, customise workflow stages and plan multi-day multi-session schedules for any industry." },
  { id: "shoots", title: "Shoots, Packages & Galleries", section: "Operations", scope: "business", kind: "setting", target: "shoots", keywords: "photo video wedding shoot event traditional candid cinematic drone crew package gallery copy services review link", who: "Owner & staff with Shoots / Projects permission", help: "Manage shoots, packages, category-wise crew roles, payments, private galleries and shoot review links." },
  { id: "calendars", title: "Role Calendar & Upcoming Tasks", section: "Operations", scope: "business", kind: "setting", target: "calendars", keywords: "calendar upcoming schedule tasks assigned leads sessions shoots quotes appointments shifts", who: "Everyone (scoped to assigned leads/sessions & role permissions)", help: "Live cross-module schedule synced across leads, quotations, sessions, shoots, bookings, orders and shifts." },
  { id: "bookings", title: "Bookings, Queue & Stays", section: "Operations", scope: "business", kind: "setting", target: "appointments", keywords: "appointments booking page opening hours blocked times special days queue tokens rooms stays housekeeping", who: "Owner & staff with Bookings / Queue / Rooms", help: "Configure booking hours, blockouts, queue counters, rooms and housekeeping." },
  { id: "pos-orders", title: "POS Billing, Tables, Menu & Orders", section: "Operations", scope: "business", kind: "setting", target: "pos_floor", keywords: "pos floor tables menu copy from business setup dishes online orders delivery thermal printer review link", who: "Owner & staff with POS / Tables / Orders", help: "Manage floor QR tables, POS checkout, menu import from setup, thermal receipts and order review links." },
  { id: "kot-bot", title: "Kitchen (KOT), Bar (BOT) & Dispatch", section: "Operations", scope: "business", kind: "setting", target: "kds_kot", keywords: "kot bot kitchen display bar drinks cafe waiter pass delivery dispatch", who: "Owner & kitchen/bar/waiter/delivery roles", help: "Live KOT and BOT ticket boards, ready pass, delivery tracking and thermal ticket printing." },
  { id: "service-jobs", title: "Service Jobs & Work Orders", section: "Operations", scope: "business", kind: "setting", target: "service_jobs", keywords: "service jobs repair work orders field staff technician dispatch", who: "Owner & staff with Service jobs", help: "Track repairs, field dispatch and service job cards by stage and technician." },
  { id: "online-shop", title: "Online Shop & Shop Orders", section: "Business Growth", scope: "business", kind: "setting", target: "shop", keywords: "online shop ecommerce catalog checkout shop orders guest tracking review link", who: "Owner & staff with Shop permission", help: "Manage storefront products, order fulfilment statuses, WhatsApp updates and shop order review links." },
  { id: "inventory", title: "Inventory, Stock & Purchasing", section: "Operations", scope: "business", kind: "setting", target: "products", keywords: "inventory stock warehouses suppliers purchase orders sku product price list", who: "Owner & staff with Inventory / Purchasing", help: "Track products, stock ledger movements, warehouses, suppliers and purchase orders." },
  { id: "finance", title: "Finance, Invoices & Expenses", section: "Finance", scope: "business", kind: "setting", target: "invoices", keywords: "finance invoices payments gst credit note expenses budgets advances customer review link", who: "Owner & staff with Finance permissions", help: "Issue GST invoices, record payments, track expenses and copy invoice review links." },
  { id: "loyalty-promos", title: "Loyalty Cards, Referrals & Coupons", section: "Business Growth", scope: "business", kind: "setting", target: "loyalty", keywords: "loyalty stamp cards rewards referrals coupons vouchers promotions discounts", who: "Owner & staff with Loyalty / Promotions", help: "Run stamp cards, prepaid packs, friend referrals and promotional vouchers." },
  { id: "support-portal", title: "Support Tickets & Client Portal", section: "Customers", scope: "business", kind: "setting", target: "tickets", keywords: "support tickets helpdesk portal documents e-signature approvals", who: "Owner & staff with Support view/manage", help: "Resolve customer support tickets, CSAT ratings and signed client portal documents." },
  { id: "ai-chat", title: "AI Studio & AI Chat Advisors", section: "AI & Integrations", scope: "business", kind: "setting", target: "ai_chat", keywords: "ai chat studio assistant sales coach business advisor analytics questions insights", who: "Owner & staff with Use AI Studio (ai.use)", help: "Chat with AI advisors backed by your live business records across every module." },
  { id: "insights", title: "Analytics & review insights", section: "Business Growth", scope: "business", kind: "setting", target: "insights", keywords: "analytics reports insights performance view analytics", who: "Owner & managers with Analytics", help: "Ratings, trends and performance." },
  // AI & integrations
  { id: "ai-keys", title: "AI providers & API keys", section: "AI & Integrations", scope: "business", kind: "setting", target: "aiconfig", keywords: "api key ai key openai claude anthropic gemini groq add ai integration manage api keys byok own key rotate", who: "Owner, if the administrator allowed own keys", help: "Add, test and rotate your own AI keys." },
  { id: "ai-keys-perm", title: "Permission: add your own AI API keys", section: "Access Control", scope: "business", kind: "permission", target: "access", keywords: "manage api key permissions why can't i add an api key administrator permission required own keys request access", who: "Platform administrator approves", help: "Request it from Access & permissions; the administrator approves it in the Permissions Center." },
  { id: "ai-usage", title: "AI usage & limits", section: "AI & Integrations", scope: "business", kind: "entitlement", target: "aiconfig", keywords: "ai usage tokens cost limit increase ai usage quota budget", who: "Plan sets the allowance; owner can set lower caps", help: "AI allowance comes from your plan; you can add your own daily cap." },
  { id: "ai-review", title: "AI review writing settings", section: "AI & Integrations", scope: "business", kind: "setting", target: "ai", keywords: "ai review tone writer instructions model", who: "Owner & managers", help: "How the AI helps customers write reviews." },
  { id: "integrations", title: "API & Integrations Center", section: "AI & Integrations", scope: "global", kind: "setting", target: "/api-center", keywords: "integrations webhooks api credentials place id health connect", who: "Owner & admins with integration permissions", help: "Credentials, webhooks, Place IDs and health." },
  // Organization
  { id: "profile", title: "Business profile", section: "Organization", scope: "business", kind: "setting", target: "profile", keywords: "profile name logo address hours contact settings", who: "Owner & managers", help: "Your public business details." },
  { id: "team", title: "Staff & team members", section: "Organization", scope: "business", kind: "setting", target: "staff", keywords: "team members invite team staff employees add member", who: "Owner & managers with Staff management", help: "Invite and manage staff logins." },
  { id: "roles", title: "Staff roles & permissions", section: "Access Control", scope: "business", kind: "permission", target: "roles", keywords: "roles permissions who can edit websites employee access custom role staff permissions why can't my employee access", who: "Owner", help: "Custom roles decide what each staff member can do." },
  { id: "branches", title: "Branches & departments", section: "Organization", scope: "business", kind: "setting", target: "organisation", keywords: "branches departments locations workspaces", who: "Owner", help: "Branches and departments of this business." },
  { id: "locations", title: "Locations & Service Areas", section: "Organization", scope: "business", kind: "setting", target: "locations", keywords: "locations service areas branches review links customer location coverage", who: "Owner", help: "Places you work from, areas you serve, and each location's own review links." },
  { id: "orgs", title: "Agencies & enterprises", section: "Agency Management", scope: "global", kind: "setting", target: "/organizations", keywords: "agency clients client workspace add client workspace enterprise departments subsidiaries", who: "Organization owners & admins", help: "Manage client businesses and departments." },
  { id: "activity", title: "Business activity log", section: "Access Control", scope: "business", kind: "setting", target: "activity", keywords: "audit log activity history changes", who: "Owner", help: "Who changed what in this business." },
  // Access control
  { id: "access", title: "Access & permissions (this business)", section: "Access Control", scope: "business", kind: "permission", target: "access", keywords: "permissions access request access blocked why can't missing permission features included subscription seo access", who: "Owner sees and requests; administrator approves", help: "See every feature, why it's on or off, and request access." },
  // Plans & billing
  { id: "plan", title: "Subscription & plan payments", section: "Plans & Billing", scope: "business", kind: "entitlement", target: "plan", keywords: "subscription plan upgrade renew billing payment customize subscription which features included", who: "Owner", help: "Your plan, renewals, upgrades and scheduled downgrades." },
  // System
  { id: "account", title: "My login & security", section: "System Settings", scope: "global", kind: "setting", target: "/account", keywords: "password security login theme appearance notifications account", who: "You", help: "Password, appearance and your own preferences." },
  // Master admin
  { id: "a-access", title: "Permissions Center (Access Control)", section: "Access Control", scope: "admin", kind: "permission", target: "access", keywords: "permissions center access control business permissions organization permissions restrict enable feature", who: "Admins with Access Control", help: "Turn features on, off or restrict them for any business, organization or person." },
  { id: "a-requests", title: "Access requests", section: "Access Control", scope: "admin", kind: "permission", target: "requests", keywords: "access requests approve permission requests pending temporary access", who: "Admins with Access Control", help: "Approve or deny what owners asked for, with optional time limits." },
  { id: "a-team", title: "Admin team & roles", section: "Access Control", scope: "admin", kind: "permission", target: "team", keywords: "who has administrator access admin roles custom roles admin team", who: "Super Admin", help: "Delegated admin roles and their permissions." },
  { id: "a-activity", title: "Platform audit log", section: "Access Control", scope: "admin", kind: "setting", target: "activity", keywords: "audit logs activity history permission changes", who: "Admins with Activity log", help: "Every platform change." },
  { id: "a-plans", title: "Plan Builder & entitlements", section: "Plans & Billing", scope: "admin", kind: "entitlement", target: "plans", keywords: "plan builder features entitlements limits user limits ai usage limit increase ai usage storage pricing trial add-ons", who: "Admins", help: "Plan prices, limits and included features; per-business limit overrides." },
  { id: "a-commercial", title: "Growth & Revenue", section: "Plans & Billing", scope: "admin", kind: "setting", target: "growth", keywords: "voucher coupon discount custom deal marketing plan gift credit legacy pricing revenue", who: "Admins with Growth, Payments or promotion access", help: "Gift credits, vouchers, discounts, campaigns and custom deals." },
  { id: "a-billing", title: "Bills & add-ons", section: "Plans & Billing", scope: "admin", kind: "setting", target: "billing", keywords: "bills add-ons extra credits invoices", who: "Admins with Payments", help: "Bills and add-ons." },
  { id: "a-ai", title: "AI Provider Hub", section: "AI & Integrations", scope: "admin", kind: "setting", target: "ai", keywords: "ai providers models routing api key rotation token cost own keys byok allow business ai access", who: "Admins with AI providers", help: "Platform providers, models, routes and each business's AI access." },
  { id: "a-accounts", title: "Manage all accounts", section: "Organization", scope: "admin", kind: "setting", target: "accounts", keywords: "accounts approve signups suspend block assign agency", who: "Admins with Accounts", help: "Logins, statuses and sign-up approvals." },
  { id: "a-orgs", title: "Agencies & enterprises (admin)", section: "Agency Management", scope: "admin", kind: "setting", target: "orgs", keywords: "agencies enterprises organizations clients", who: "Admins", help: "Every agency and enterprise." },
  { id: "a-health", title: "Security, jobs & health", section: "System Settings", scope: "admin", kind: "setting", target: "health", keywords: "security jobs health developer settings", who: "Admins with Security", help: "Scheduled jobs and platform health." },
];

const STOP = new Set(["the", "a", "an", "to", "my", "i", "can", "can't", "cant", "how", "do", "what", "is", "of", "for", "who", "why", "does", "not", "me", "our", "in", "on", "and", "or"]);
const words = (s: string) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w));

/** "Why can't …" / "missing permission" style questions — the UI offers the access explanation first. */
export function isAccessQuestion(q: string): boolean {
  return /\b(why|can'?t|cannot|unable|blocked|denied|missing permission|not allowed|no access|permission required)\b/i.test(q);
}

const ENTRY_TAB_MAP: Record<string, string> = {
  "kot-bot": "dispatch_board",
  shoots: "shoots",
  "pos-orders": "orders",
  "service-jobs": "service_jobs",
  quotations: "quotes",
};

/** Ranked settings search. Admin entries are shown only to admins; business entries adapt to the active industry when `ctx` is supplied. */
export function searchSettings(
  q: string,
  opts: { isAdmin: boolean; limit?: number; ctx?: BusinessFeatureContext | undefined },
): SettingEntry[] {
  const terms = words(q);
  const ctx = opts.ctx;
  const pool = SETTINGS.filter((s) => opts.isAdmin || s.scope !== "admin")
    .filter((s) => {
      if (!ctx || s.scope !== "business") return true;
      if (s.id === "shoots") return isContextualModuleAllowed("shoots", ctx);
      if (s.id === "kot-bot") {
        return (
          isContextualModuleAllowed("kds_kot", ctx) ||
          isContextualModuleAllowed("dispatch_board", ctx)
        );
      }
      if (s.id === "pos-orders") {
        return (
          evaluateFeatureApplicability("orders", ctx).visibleInMenu ||
          evaluateFeatureApplicability("pos_billing", ctx).visibleInMenu ||
          isContextualModuleAllowed("pos_floor", ctx)
        );
      }
      const mapped = ENTRY_TAB_MAP[s.id];
      return mapped ? isContextualModuleAllowed(mapped, ctx) : true;
    })
    .map((s) => {
      if (!ctx || s.scope !== "business") return s;
      if (s.id === "kot-bot") {
        const food = isContextualModuleAllowed("kds_kot", ctx);
        const hub = resolveOwnerHubDisplay("kds_kot", ctx);
        if (!food) {
          return {
            ...s,
            title: hub.label,
            target: "dispatch_board",
            keywords: "delivery pickup dispatch courier tracking status",
            help: hub.description,
          };
        }
      }
      if (s.id === "pos-orders") {
        const hub = resolveOwnerHubDisplay("pos_floor", ctx);
        const food = isContextualModuleAllowed("pos_floor", ctx);
        if (!food) {
          return {
            ...s,
            title: hub.label,
            target: "orders",
            keywords: "pos billing catalogue online orders pickup delivery thermal printer invoice",
            help: hub.description,
          };
        }
      }
      if (s.id === "bookings") {
        const hub = resolveOwnerHubDisplay("appointments", ctx);
        const hasRooms = isContextualModuleAllowed("rooms", ctx);
        return {
          ...s,
          title: hasRooms ? hub.label : hub.label,
          keywords: hasRooms
            ? s.keywords
            : "appointments booking page opening hours blocked times special days queue tokens",
          help: hub.description,
        };
      }
      if (s.id === "service-jobs") {
        const sub = resolveOwnerSubTabDisplay("service_jobs", ctx);
        return { ...s, title: sub.label, keywords: sub.keywords };
      }
      if (s.id === "projects") {
        const sub = resolveOwnerSubTabDisplay("projects", ctx);
        return { ...s, title: sub.label, keywords: `${s.keywords} ${sub.keywords}` };
      }
      return s;
    });
  if (terms.length === 0) return [];
  const access = isAccessQuestion(q);
  const scored = pool.map((s) => {
    const title = s.title.toLowerCase(); const kw = s.keywords.toLowerCase(); const sec = s.section.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (title.includes(t)) score += 3;
      if (kw.includes(t)) score += 2;
      if (sec.includes(t)) score += 1;
    }
    if (kw.includes(q.toLowerCase().trim())) score += 4;
    if (access && s.kind === "permission") score += 2;
    return { s, score };
  }).filter((x) => x.score >= 2);
  scored.sort((a, b) => b.score - a.score || a.s.title.localeCompare(b.s.title));
  return scored.slice(0, opts.limit ?? 8).map((x) => x.s);
}

/** In-app link for an entry; business entries need a business. */
export function settingHref(s: SettingEntry, businessId: string | null): string | null {
  if (s.scope === "global") return s.target;
  if (s.scope === "admin") return `/admin?tab=${s.target}`;
  return businessId ? `/manage/${businessId}?tab=${s.target}` : null;
}
