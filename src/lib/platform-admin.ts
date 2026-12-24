/**
 * Platform admin team rules: which admin areas each role opens, View-As session rules.
 * Mirrors the database (`has_platform_permission`, `view_as_start`). Tests: src/test/platform-admin.test.ts.
 */
export const PLATFORM_PERMISSIONS = [
  { group: "Businesses & customers", key: "businesses.view", label: "See the business directory", hint: "Businesses, owners, plans and statuses (read-only)", read: true },
  { group: "Businesses & customers", key: "businesses.manage", label: "Change business status", hint: "Suspend or reactivate business accounts", read: false },
  { group: "Security & audit", key: "activity.view", label: "See the activity log", hint: "Platform activity and View-As history (read-only)", read: true },
  { group: "Payments & subscriptions", key: "payments.view", label: "See payments & bills", hint: "Plan payments, bills, renewals and outstanding amounts", read: true },
  { group: "Payments & subscriptions", key: "payments.manage", label: "Change bills", hint: "Add or edit bills and payment records", read: false },
  { group: "Security & audit", key: "support.view", label: "See support history", hint: "View-As sessions and support activity", read: true },
  { group: "Platform configuration", key: "security.manage", label: "Security & jobs", hint: "Platform health, scheduled jobs and security settings", read: false },
  { group: "Platform configuration", key: "templates.manage", label: "Manage checklist templates", hint: "Setup checklist items for each business type", read: false },
  { group: "Platform configuration", key: "redirects.view", label: "View URL redirects", hint: "See platform URL redirects, authorized domains and analytics (read-only)", read: true },
  { group: "Platform configuration", key: "redirects.manage", label: "Manage URL redirects", hint: "Create, edit, import, export, delete redirects, authorized domains and global limits", read: false },
  { group: "AI management", key: "ai.manage", label: "Manage AI providers", hint: "AI providers, keys, models, routing and usage", read: false },
  { group: "Smart Connect", key: "smart_connect.manage", label: "Smart Connect — full access", hint: "Every Smart Connect action, including NFC chips, products, stock and orders (legacy all-in-one permission)", read: false },
  { group: "Support & View-As", key: "viewas.start", label: "Open View-As (read-only)", hint: "See a business's real dashboard with a reason and time limit; nothing can be changed", read: false },
  { group: "Support & View-As", key: "viewas.assist", label: "Support Assistance", hint: "Unlock named actions inside a View-As session, each confirmed and logged", read: false },
  { group: "Security & audit", key: "access.manage", label: "Access Control", hint: "Turn features on, off or restrict them for businesses, organizations and people", read: false },
  { group: "Growth & promotions", key: "growth.manage", label: "Growth & Revenue", hint: "Coupons, campaigns, referrals, wallet credits, affiliates and payouts", read: false },
  { group: "Businesses & customers", key: "accounts.manage", label: "Manage accounts", hint: "Activate, suspend, block or restore logins and put businesses into agencies/enterprises", read: false },
  { group: "Businesses & customers", key: "accounts.access", label: "Admin Account Access", hint: "Open any business, agency or enterprise dashboard in a logged, time-limited management session", read: false },
  { group: "AI management", key: "ai_logs.view", label: "View AI logs", hint: "AI request history, errors, tokens and costs across all providers (read-only)", read: true },
  { group: "AI management", key: "ai_logs.delete", label: "Delete eligible AI logs", hint: "Clear AI logs now; this month's billable requests, usage totals and the security log are always kept", read: false },
  { group: "Growth & promotions", key: "promotions.view", label: "View vouchers & coupons", hint: "See all platform and business vouchers, coupons and redemption history", read: true },
  { group: "Growth & promotions", key: "promotions.manage", label: "Manage vouchers & coupons", hint: "Create, bulk-generate, pause, revoke and assign vouchers and coupons", read: false },
  { group: "Growth & promotions", key: "promotions.approve", label: "Approve promotions", hint: "Approve or activate scheduled promotional campaigns", read: false },
  { group: "Growth & promotions", key: "promotions.export", label: "Export promotion reports", hint: "Export voucher, coupon and redemption analytics as CSV", read: true },
  { group: "Smart Connect", key: "smart.view", label: "View Smart Connect", hint: "QR inventory, batches, overview and history (read-only)", read: true },
  { group: "Smart Connect", key: "smart.qr.generate", label: "Generate QR codes", hint: "Create new Smart Connect QR batches", read: false },
  { group: "Smart Connect", key: "smart.qr.edit", label: "Edit & assign QR codes", hint: "Labels, business/branch/staff assignment, destinations, schedules, mark as printed", read: false },
  { group: "Smart Connect", key: "smart.qr.status", label: "Switch QR codes on or off", hint: "Activate, pause or resume codes", read: false },
  { group: "Smart Connect", key: "smart.qr.revoke", label: "Revoke QR codes", hint: "Revoke codes or a whole batch (a reason is required)", read: false },
  { group: "Smart Connect", key: "smart.qr.delete", label: "Archive, delete or retire QR codes", hint: "Move eligible codes to Archived or Deleted, restore them, or retire them", read: false },
  { group: "Smart Connect", key: "smart.qr.export", label: "Export QR inventory", hint: "Download QR lists and print sheets", read: false },
  { group: "Smart Connect", key: "smart.batch.manage", label: "Edit batches", hint: "Rename batches and edit batch notes", read: false },
  { group: "Smart Connect", key: "smart.batch.pause", label: "Pause or resume batches", hint: "Switch a batch's live codes off and back on", read: false },
  { group: "Smart Connect", key: "smart.batch.archive", label: "Archive or restore batches", hint: "Hide batches from the active list and bring them back", read: false },
  { group: "Smart Connect", key: "smart.batch.delete", label: "Delete batches", hint: "Delete eligible batches (activated or assigned codes are protected)", read: false },
  { group: "Bulk QR Distribution", key: "bulk.view", label: "View Bulk QR Distribution", hint: "Overview, distributions, campaigns, batches, queue and history (read-only)", read: true },
  { group: "Bulk QR Distribution", key: "bulk.generate", label: "Generate bulk QR codes", hint: "Create campaigns with new QR batches", read: false },
  { group: "Bulk QR Distribution", key: "bulk.campaigns.manage", label: "Edit campaigns", hint: "Edit, pause, resume, archive and restore campaigns", read: false },
  { group: "Bulk QR Distribution", key: "bulk.campaigns.delete", label: "Delete eligible campaigns", hint: "Only campaigns with no remaining QR codes", read: false },
  { group: "Bulk QR Distribution", key: "bulk.batches.manage", label: "Edit batches", hint: "Edit, archive and restore batches", read: false },
  { group: "Bulk QR Distribution", key: "bulk.batches.delete", label: "Delete eligible batches", hint: "Delete unclaimed codes and empty batches; activated codes are protected", read: false },
  { group: "Bulk QR Distribution", key: "bulk.recipients.manage", label: "Manage recipients", hint: "Assign, import, export and edit recipients, notes, salesperson and campaign", read: false },
  { group: "Bulk QR Distribution", key: "bulk.distribute", label: "Distribute invitations", hint: "Share, resend, copy links and download QR codes", read: false },
  { group: "Bulk QR Distribution", key: "bulk.pause", label: "Pause or resume distribution", hint: "Stop and restart future distribution", read: false },
  { group: "Bulk QR Distribution", key: "bulk.recall", label: "Recall or reinstate invitations", hint: "Withdraw an unclaimed invitation and bring it back", read: false },
  { group: "Bulk QR Distribution", key: "bulk.revoke", label: "Revoke invitations", hint: "Invalidate unclaimed activation links, a batch or a campaign (a reason is required)", read: false },
  { group: "Bulk QR Distribution", key: "bulk.archive", label: "Archive or restore records", hint: "Archive distribution records and restore them", read: false },
  { group: "Bulk QR Distribution", key: "bulk.delete", label: "Delete distribution records", hint: "Delete distribution records or unclaimed QR codes; activated codes are protected", read: false },
  { group: "Bulk QR Distribution", key: "bulk.activated.override", label: "Override activated-business protection", hint: "Unlink, reassign or restore QR codes linked to an activated business after a warning (permanent delete stays Master Admin only)", read: false },
  { group: "Bulk QR Distribution", key: "bulk.settings.manage", label: "Manage templates & settings", hint: "Message templates, branding, trial days and link validity", read: false },
  { group: "Bulk QR Distribution", key: "bulk.reports.view", label: "View distribution reports", hint: "Analytics, scan, registration and conversion statistics", read: true },
  { group: "Bulk QR Distribution", key: "bulk.export", label: "Export distribution reports", hint: "CSV/Excel exports, ZIP and PDF QR downloads", read: false },
  { group: "Bulk QR Distribution", key: "bulk.requests.manage", label: "Handle NFC & custom plan requests", hint: "Update add-on request status", read: false },
  { group: "Bulk QR Distribution", key: "bulk.notifications.view", label: "View admin notifications", hint: "Notification center and bell", read: true },
  { group: "Bulk QR Distribution", key: "bulk.audit.view", label: "View distribution audit history", hint: "Who did what, when and why", read: true },
  { group: "Leads", key: "bulk.leads.view", label: "View leads", hint: "Business leads from QR registrations and enquiries", read: true },
  { group: "Leads", key: "bulk.leads.manage", label: "Manage leads", hint: "Edit leads, assign salespeople, update follow-up status and notes", read: false },
  { group: "Leads", key: "bulk.leads.export", label: "Export leads", hint: "Download lead lists", read: false },
  { group: "Revoked & retired records", key: "revoked.view", label: "View revoked records", hint: "Revoked QR codes, invitations, batches and campaigns", read: true },
  { group: "Revoked & retired records", key: "revoked.history", label: "View revocation history", hint: "Every revoke and restore with admin, reason and date", read: true },
  { group: "Revoked & retired records", key: "revoked.restore", label: "Restore revoked records", hint: "Restore eligible records (new secure links are issued)", read: false },
  { group: "Revoked & retired records", key: "revoked.delete", label: "Delete eligible revoked records", hint: "Move eligible revoked QR codes to Deleted (IDs are never reused)", read: false },
  { group: "Revoked & retired records", key: "revoked.export", label: "Export revoked records", hint: "Download revoked record lists", read: false },
  { group: "Revoked & retired records", key: "revoked.policy.manage", label: "Manage revocation policies", hint: "Reserved for retention and revocation rules", read: false },
  { group: "Businesses & customers", key: "wallets.view", label: "View customer wallets", hint: "Search stamp cards, visit packs, vouchers and balance cards across businesses and open history (each open is logged)", read: true },
  { group: "Businesses & customers", key: "wallets.manage", label: "Manage customer wallets", hint: "Add, edit, hold or activate, unlink and delete stamp cards, visit packs, vouchers and balance cards (reason required, logged)", read: false },
  { group: "Admin team", key: "admins.manage", label: "Manage the admin team", hint: "Super Admin only: add, change and remove non-Super delegated admins", read: false },
] as const;

/** Order of permission groups in the role editor. */
export const PERMISSION_GROUPS = ["Businesses & customers", "Payments & subscriptions", "Smart Connect", "Bulk QR Distribution", "Leads", "Revoked & retired records", "Growth & promotions", "AI management", "Support & View-As", "Security & audit", "Platform configuration", "Admin team"] as const;

export type PlatformPermission = (typeof PLATFORM_PERMISSIONS)[number]["key"];

export type PlatformAccess = { master: boolean; role: string | null; roleKey: string | null; permissions: string[] };

export type AdminTab =
  | "overview" | "businesses" | "directory" | "finance" | "viewas" | "activity" | "templates"
  | "team" | "deleted" | "brand" | "marketplace" | "billing" | "ai" | "smart" | "bulk" | "health" | "plans" | "access" | "growth" | "commercial" | "promotions" | "orgs" | "svg" | "accounts" | "requests" | "categories" | "qr_templates" | "modules" | "loyalty" | "loyalty_limits" | "referral_settings" | "wallets" | "digital_wallets" | "redirects" | "ads";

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
  smart: ["smart.view", "smart_connect.manage", "revoked.view"],
  bulk: ["bulk.view"],
  health: ["security.manage"],
  access: ["access.manage"],
  modules: ["access.manage"],
  loyalty: ["businesses.view", "growth.manage"],
  loyalty_limits: ["businesses.view", "growth.manage"],
  referral_settings: ["businesses.view", "growth.manage"],
  wallets: ["wallets.view", "wallets.manage"],
  digital_wallets: ["wallets.view", "wallets.manage"],
  redirects: ["redirects.view", "redirects.manage"],
  requests: ["access.manage"],
  growth: ["growth.manage", "payments.manage", "promotions.view", "promotions.manage", "promotions.approve", "promotions.export"],
  commercial: ["growth.manage", "payments.manage"],
  promotions: ["promotions.view", "promotions.manage", "promotions.approve", "promotions.export", "growth.manage", "payments.manage"],
  orgs: ["businesses.view"],
  svg: "master",
  accounts: ["businesses.view", "accounts.manage", "accounts.access"],
  categories: "master",
  qr_templates: "master",
  ads: "master",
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
  { id: "loyalty", label: "Loyalty Centre", section: "Finance & Commercial" },
  { id: "loyalty_limits", label: "Loyalty Defaults & Limits", section: "Finance & Commercial" },
  { id: "referral_settings", label: "Referral Settings", section: "Finance & Commercial" },
  { id: "wallets", label: "Customer Wallet Management", section: "Finance & Commercial" },
  { id: "digital_wallets", label: "Apple & Google Wallet", section: "Finance & Commercial" },
  { id: "modules", label: "Modules & Features", section: "Platform & AI" },
  { id: "redirects", label: "URL Redirects", section: "Platform & AI" },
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
  { id: "svg", label: "Icons & Integrations", section: "Platform & AI" },
  { id: "qr_templates", label: "QR Template Management", section: "Platform & AI" },
  { id: "templates", label: "Checklist Templates", section: "Platform & AI" },
  { id: "brand", label: "Brand Contact & Marketing", section: "Platform & AI" },
  { id: "ads", label: "Ad Pixels & Tracking", section: "Platform & AI" },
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

export type BuiltinRoleKey = "auditor" | "finance_admin" | "support_admin" | "super_admin";

export type BuiltinRoleDefault = {
  key: BuiltinRoleKey;
  name: string;
  description: string;
  readOnly: boolean;
  permissions: PlatformPermission[];
};

/**
 * Safe least-privilege defaults for the 4 built-in platform roles (mirrors the seeded DB roles).
 * Admins can temporarily widen a role (even to full access) and restore its default in one click.
 */
export const BUILTIN_ROLE_DEFAULTS: Record<BuiltinRoleKey, BuiltinRoleDefault> = {
  auditor: {
    key: "auditor",
    name: "Auditor",
    description: "Read-only: businesses, activity, payments and session history. Cannot change anything or open View-As",
    readOnly: true,
    permissions: cleanPermissions(["activity.view", "businesses.view", "payments.view", "support.view"]),
  },
  finance_admin: {
    key: "finance_admin",
    name: "Finance Admin",
    description: "Plans, payments, bills and renewals. No HR files, staff documents or security settings",
    readOnly: false,
    permissions: cleanPermissions(["businesses.view", "payments.manage", "payments.view"]),
  },
  support_admin: {
    key: "support_admin",
    name: "Support Admin",
    description: "Helps business owners: directory, read-only View-As and support history",
    readOnly: false,
    permissions: cleanPermissions(["businesses.view", "support.view", "viewas.start"]),
  },
  super_admin: {
    key: "super_admin",
    name: "Super Admin",
    description: "Day-to-day platform operations and managing non-Super admins (43 least-privilege permissions). Destructive, financial, AI key, override, and security controls stay off until Master Admin grants them temporarily",
    readOnly: false,
    permissions: cleanPermissions([
      // Businesses & customers (read-only wallets; no direct account login/access override)
      "businesses.view",
      "businesses.manage",
      "accounts.manage",
      "wallets.view",
      // Payments (read-only; Master Admin grants payments.manage when needed)
      "payments.view",
      // Smart Connect (day-to-day ops; no wildcard, revoke, or delete)
      "smart.view",
      "smart.qr.generate",
      "smart.qr.edit",
      "smart.qr.status",
      "smart.qr.export",
      "smart.batch.manage",
      "smart.batch.pause",
      "smart.batch.archive",
      // Bulk QR Distribution (day-to-day ops; no revoke, delete, or activated override)
      "bulk.view",
      "bulk.generate",
      "bulk.campaigns.manage",
      "bulk.batches.manage",
      "bulk.recipients.manage",
      "bulk.distribute",
      "bulk.pause",
      "bulk.recall",
      "bulk.archive",
      "bulk.settings.manage",
      "bulk.reports.view",
      "bulk.export",
      "bulk.requests.manage",
      "bulk.notifications.view",
      "bulk.audit.view",
      // Leads
      "bulk.leads.view",
      "bulk.leads.manage",
      "bulk.leads.export",
      // Revoked & retired records (read/export only; no restore, delete, or policy edit)
      "revoked.view",
      "revoked.history",
      "revoked.export",
      // Growth & promotions (read/export only; no coupon writes, credits, or payouts)
      "promotions.view",
      "promotions.export",
      // AI management (logs read-only; no provider keys, routing, or log deletion)
      "ai_logs.view",
      // Support & View-As (read-only View-As; no assist actions)
      "viewas.start",
      // Security & audit (logs read-only; no access/feature overrides)
      "activity.view",
      "support.view",
      // Platform configuration (checklist templates & redirect read-only; no security/jobs or redirect writes)
      "templates.manage",
      "redirects.view",
      // Admin team (non-Super delegated admins only; Master Admin enforced server-side)
      "admins.manage",
    ]),
  },
};

export function builtinRoleDefault(key: string | null | undefined): BuiltinRoleDefault | null {
  if (!key) return null;
  return Object.prototype.hasOwnProperty.call(BUILTIN_ROLE_DEFAULTS, key)
    ? BUILTIN_ROLE_DEFAULTS[key as BuiltinRoleKey]
    : null;
}

export function rolePermissionDiff(
  current: string[],
  defaults: string[],
): { added: PlatformPermission[]; removed: PlatformPermission[]; isDefault: boolean } {
  const cur = cleanPermissions(current);
  const def = cleanPermissions(defaults);
  const curSet = new Set(cur);
  const defSet = new Set(def);
  const added = cur.filter((p) => !defSet.has(p));
  const removed = def.filter((p) => !curSet.has(p));
  return { added, removed, isDefault: added.length === 0 && removed.length === 0 };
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

/** Smart Connect: the legacy full-access permission counts as every Smart Connect permission (mirrors `smart_can` in the database). */
export function smartCan(access: PlatformAccess, perm: PlatformPermission): boolean {
  return hasPerm(access, "smart_connect.manage") || hasPerm(access, perm);
}
