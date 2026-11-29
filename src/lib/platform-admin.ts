/**
 * Platform admin team rules: which admin areas each role opens, View-As session rules.
 * Mirrors the database (`has_platform_permission`, `view_as_start`). Tests: src/test/platform-admin.test.ts.
 */
export const PLATFORM_PERMISSIONS = [
  { key: "businesses.view", label: "See the business directory", hint: "Businesses, owners, plans and statuses (read-only)", read: true },
  { key: "businesses.manage", label: "Change business status", hint: "Suspend or reactivate business accounts", read: false },
  { key: "activity.view", label: "See the activity log", hint: "Platform activity and View-As history (read-only)", read: true },
  { key: "payments.view", label: "See payments & bills", hint: "Plan payments, bills, renewals and outstanding amounts", read: true },
  { key: "payments.manage", label: "Change bills", hint: "Add or edit bills and payment records", read: false },
  { key: "support.view", label: "See support history", hint: "View-As sessions and support activity", read: true },
  { key: "security.manage", label: "Security & jobs", hint: "Platform health, scheduled jobs and security settings", read: false },
  { key: "templates.manage", label: "Manage checklist templates", hint: "Setup checklist items for each business type", read: false },
  { key: "ai.manage", label: "Manage AI providers", hint: "AI providers, keys, models, routing and usage", read: false },
  { key: "smart_connect.manage", label: "Run Smart Connect", hint: "QR batches, NFC chips, physical stock and orders", read: false },
  { key: "viewas.start", label: "Open View-As (read-only)", hint: "See a business's real dashboard with a reason and time limit; nothing can be changed", read: false },
  { key: "viewas.assist", label: "Support Assistance", hint: "Unlock named actions inside a View-As session, each confirmed and logged", read: false },
  { key: "access.manage", label: "Access Control", hint: "Turn features on, off or restrict them for businesses, organizations and people", read: false },
  { key: "growth.manage", label: "Growth & Revenue", hint: "Coupons, campaigns, referrals, wallet credits, affiliates and payouts", read: false },
  { key: "accounts.manage", label: "Manage accounts", hint: "Activate, suspend, block or restore logins and put businesses into agencies/enterprises", read: false },
  { key: "accounts.access", label: "Admin Account Access", hint: "Open any business, agency or enterprise dashboard in a logged, time-limited management session", read: false },
  { key: "ai_logs.view", label: "View AI logs", hint: "AI request history, errors, tokens and costs across all providers (read-only)", read: true },
  { key: "ai_logs.delete", label: "Delete eligible AI logs", hint: "Clear AI logs now; this month's billable requests, usage totals and the security log are always kept", read: false },
  { key: "promotions.view", label: "View vouchers & coupons", hint: "See all platform and business vouchers, coupons and redemption history", read: true },
  { key: "promotions.manage", label: "Manage vouchers & coupons", hint: "Create, bulk-generate, pause, revoke and assign vouchers and coupons", read: false },
  { key: "promotions.approve", label: "Approve promotions", hint: "Approve or activate scheduled promotional campaigns", read: false },
  { key: "promotions.export", label: "Export promotion reports", hint: "Export voucher, coupon and redemption analytics as CSV", read: true },
  { key: "admins.manage", label: "Manage the admin team", hint: "Super Admin only: add, change and remove admins", read: false },
] as const;
export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number]["key"];

export type PlatformAccess = { master: boolean; role: string | null; roleKey: string | null; permissions: string[] };

export type AdminTab =
  | "overview" | "businesses" | "directory" | "finance" | "viewas" | "activity" | "templates"
  | "team" | "deleted" | "brand" | "marketplace" | "billing" | "ai" | "smart" | "bulk" | "health" | "plans" | "access" | "growth" | "commercial" | "promotions" | "orgs" | "svg" | "accounts" | "requests" | "categories";

/** "master" = only the main admin; a list = any one of these permissions. */
const TAB_NEEDS: Record<AdminTab, PlatformPermission[] | "master"> = {
  overview: ["businesses.view", "payments.view", "activity.view"],
  businesses: "master",
  directory: ["businesses.view"],
  finance: ["payments.view"],
  viewas: ["viewas.start", "activity.view", "support.view"],
  activity: ["activity.view"],
  templates: ["templates.manage"],
  team: ["admins.manage"],
  deleted: "master",
  brand: "master",
  marketplace: "master",
  billing: ["payments.manage"],
  plans: ["businesses.view"],
  ai: ["ai.manage", "ai_logs.view", "ai_logs.delete"],
  smart: ["smart_connect.manage"],
  bulk: "master",
  health: ["security.manage"],
  access: ["access.manage"],
  requests: ["access.manage"],
  growth: ["growth.manage"],
  commercial: ["growth.manage", "payments.manage"],
  promotions: ["promotions.view", "promotions.manage", "promotions.approve", "promotions.export", "growth.manage", "payments.manage"],
  orgs: ["businesses.view"],
  svg: "master",
  accounts: ["businesses.view", "accounts.manage", "accounts.access"],
  categories: "master",
};
export const ADMIN_TABS: { id: AdminTab; label: string; section: string }[] = [
  { id: "overview", label: "Overview", section: "Overview & Accounts" },
  { id: "accounts", label: "Manage All Accounts", section: "Overview & Accounts" },
  { id: "businesses", label: "Businesses", section: "Businesses & Organizations" },
  { id: "directory", label: "Directory & View-As", section: "Businesses & Organizations" },
  { id: "orgs", label: "Agencies & Enterprises", section: "Businesses & Organizations" },
  { id: "deleted", label: "Data Management & Deletion", section: "Businesses & Organizations" },
  { id: "finance", label: "Payments & Renewals", section: "Finance & Commercial" },
  { id: "plans", label: "Subscription Plans", section: "Finance & Commercial" },
  { id: "billing", label: "Bills & Add-ons", section: "Finance & Commercial" },
  { id: "growth", label: "Growth & Revenue", section: "Finance & Commercial" },
  { id: "commercial", label: "Legacy Gift Credits & Pricing", section: "Finance & Commercial" },
  { id: "promotions", label: "Vouchers, Discounts & Marketing", section: "Finance & Commercial" },
  { id: "access", label: "Access Control", section: "Security & Audit" },
  { id: "requests", label: "Access Requests", section: "Security & Audit" },
  { id: "team", label: "Admin Team & Roles", section: "Security & Audit" },
  { id: "activity", label: "Activity Log", section: "Security & Audit" },
  { id: "viewas", label: "View-As Sessions", section: "Security & Audit" },
  { id: "health", label: "Jobs & Health", section: "Security & Audit" },
  { id: "ai", label: "AI Provider Hub", section: "Platform & AI" },
  { id: "categories", label: "Business Categories", section: "Platform & AI" },
  { id: "smart", label: "Smart Connect (QR & NFC)", section: "Platform & AI" },
  { id: "bulk", label: "Bulk QR Distribution", section: "Platform & AI" },
  { id: "svg", label: "SVG & Integrations", section: "Platform & AI" },
  { id: "templates", label: "Checklist Templates", section: "Platform & AI" },
  { id: "brand", label: "Brand Contact & Marketing", section: "Platform & AI" },
  { id: "marketplace", label: "Services Marketplace", section: "Platform & AI" },
];

export function parseAccess(raw: unknown): PlatformAccess {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const listed = Array.isArray(o["permissions"]) ? (o["permissions"] as unknown[]).filter((p): p is string => typeof p === "string") : [];
  const master = o["master"] === true;
  // The main admin holds every permission, including ones added after the database list was written.
  const perms = master ? [...new Set([...listed, ...PLATFORM_PERMISSIONS.map((p) => p.key)])] : listed;
  return {
    master,
    role: typeof o["role"] === "string" ? (o["role"] as string) : null,
    roleKey: typeof o["role_key"] === "string" ? (o["role_key"] as string) : null,
    permissions: perms,
  };
}

export function hasPerm(access: PlatformAccess, perm: PlatformPermission): boolean {
  return access.master || access.permissions.includes(perm);
}

export function canOpenTab(access: PlatformAccess, tab: AdminTab): boolean {
  const need = TAB_NEEDS[tab];
  if (access.master) return true;
  if (need === "master") return false;
  return need.some((p) => access.permissions.includes(p));
}

export function visibleAdminTabs(access: PlatformAccess): AdminTab[] {
  return ADMIN_TABS.map((t) => t.id).filter((t) => canOpenTab(access, t));
}

export function hasAnyAdminAccess(access: PlatformAccess): boolean {
  return visibleAdminTabs(access).length > 0;
}

/** View-As needs both the permission and the business list to pick from. */
export function canStartViewAs(access: PlatformAccess): boolean {
  return hasPerm(access, "viewas.start") && hasPerm(access, "businesses.view");
}

/**
 * Who may grant a role: only a Super Admin (admins.manage) manages admins, and only the main admin
 * may hand out a role that itself manages admins. Nobody changes their own access.
 */
export function canGrantRole(actor: PlatformAccess, roleHasAdminsManage: boolean, targetIsSelf: boolean): boolean {
  if (targetIsSelf) return false;
  if (!hasPerm(actor, "admins.manage")) return false;
  return roleHasAdminsManage ? actor.master : true;
}

/** Read-only roles (Auditor) can only hold view permissions. */
export function readOnlyRoleAllows(perms: string[]): boolean {
  const reads = new Set<string>(PLATFORM_PERMISSIONS.filter((p) => p.read).map((p) => p.key));
  return perms.every((p) => reads.has(p));
}

/** Keeps only known permissions, once each, sorted — same as the database does. */
export function cleanPermissions(perms: string[]): PlatformPermission[] {
  const known = new Set<string>(PLATFORM_PERMISSIONS.map((p) => p.key));
  return [...new Set(perms.filter((p) => known.has(p)))].sort() as PlatformPermission[];
}

// ---------- View-As ----------

/** Business dashboard sections never shown in View-As: private pay/HR files, keys and integrations. */
export const VIEW_AS_HIDDEN_TABS = ["payroll", "hr_documents", "advances", "integrations", "ai_access", "aiconfig"] as const;
export function hiddenInViewAs(tab: string): boolean {
  return (VIEW_AS_HIDDEN_TABS as readonly string[]).includes(tab);
}

export const VIEW_AS_MINUTES = [15, 30, 45, 60] as const;
export const VIEW_AS_MAX_MINUTES = 60;

export const ASSIST_ACTIONS = [
  { key: "profile.update", label: "Edit business contact details", hint: "Name, phone, email, website and address" },
  { key: "setup.complete", label: "Mark setup as finished", hint: "Sets the setup checklist as complete" },
  { key: "qr_message.update", label: "Change the QR poster message", hint: "The short line printed on review QR posters" },
  { key: "owner.reset_password", label: "Reset the owner's password", hint: "Creates a one-time temporary password shown once" },
] as const;
export type AssistAction = (typeof ASSIST_ACTIONS)[number]["key"];
export function isAssistAction(a: string): a is AssistAction {
  return ASSIST_ACTIONS.some((x) => x.key === a);
}

export type ViewAsSession = {
  id: string; business_id: string; business_name: string; owner_email: string; admin_role: string; reason: string;
  mode: "read_only" | "assist"; allowed_actions: string[]; started_at: string; expires_at: string;
};

export function parseViewAs(raw: unknown): ViewAsSession | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o["id"] !== "string" || typeof o["business_id"] !== "string" || typeof o["expires_at"] !== "string") return null;
  return {
    id: o["id"], business_id: o["business_id"], business_name: String(o["business_name"] ?? ""), owner_email: String(o["owner_email"] ?? ""),
    admin_role: String(o["admin_role"] ?? ""), reason: String(o["reason"] ?? ""), mode: o["mode"] === "assist" ? "assist" : "read_only",
    allowed_actions: Array.isArray(o["allowed_actions"]) ? (o["allowed_actions"] as unknown[]).map(String) : [],
    started_at: String(o["started_at"] ?? ""), expires_at: o["expires_at"],
  };
}

export type ViewAsStatus = "active" | "ended" | "expired" | "revoked";
export function viewAsStatus(s: { ended_at: string | null; expires_at: string; revoked?: boolean }, now = new Date()): ViewAsStatus {
  if (s.ended_at) {
    if (s.revoked) return "revoked";
    return new Date(s.ended_at) < new Date(s.expires_at) ? "ended" : "expired";
  }
  return new Date(s.expires_at) > now ? "active" : "expired";
}

/** "12:05 left" style countdown; 0 when expired. */
export function minutesLeft(expiresAt: string, now = new Date()): number {
  return Math.max(0, Math.ceil((new Date(expiresAt).getTime() - now.getTime()) / 60000));
}

/** View-As needs a recent sign-in (within this many hours), checked on the server from the sign-in time in the session. */
export const VIEW_AS_RECENT_SIGNIN_HOURS = 12;
export function signedInRecently(signInSeconds: number | null, nowMs = Date.now(), hours = VIEW_AS_RECENT_SIGNIN_HOURS): boolean {
  if (!signInSeconds || !Number.isFinite(signInSeconds)) return false;
  return nowMs - signInSeconds * 1000 <= hours * 3600_000;
}

/** Latest sign-in time from the session's `amr` claim (seconds), or null. */
export function lastSignInFromClaims(claims: unknown): number | null {
  const amr = (claims as { amr?: unknown } | null)?.amr;
  if (!Array.isArray(amr)) return null;
  const ts = amr.map((x) => Number((x as { timestamp?: unknown })?.timestamp)).filter((n) => Number.isFinite(n) && n > 0);
  return ts.length ? Math.max(...ts) : null;
}
