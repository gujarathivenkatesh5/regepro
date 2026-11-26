import { BUSINESS_ID_RE } from "@/lib/business-id";
// One permission engine: categories, modes and the resolution order.
// Mirrors the database function `has_feature_for` (migration 0045). Tests: src/test/access-control.test.ts.

export const ACCESS_CATEGORIES = [
  { id: "feature", label: "Platform features" },
  { id: "ai", label: "AI" },
  { id: "integration", label: "Integrations" },
  { id: "organization", label: "Organization & team" },
  { id: "subscription", label: "Subscription & usage" },
] as const;
export type AccessCategory = (typeof ACCESS_CATEGORIES)[number]["id"];

export type CatalogueEntry = { key: string; category: AccessCategory; label: string; parent_feature: string | null; plan_gated: boolean; enforcement: "server" | "menu" | "setup"; position: number };
export type OverrideMode = "enable" | "disable" | "restrict";
/** What the admin picks per permission. "inherit" = no override (plan / organization decides). */
export type PickMode = "inherit" | OverrideMode;

export type BusinessOverride = { key: string; mode: OverrideMode | null; enabled: boolean | null; expires_at: string | null };
export type OrgPolicy = { key: string; mode: OverrideMode; expires_at: string | null };
export type UserRestriction = { key: string; expires_at: string | null };

export const ENFORCEMENT_LABELS: Record<CatalogueEntry["enforcement"], string> = {
  server: "Blocked by the server",
  menu: "Hidden from menus; data stays protected by business access",
  setup: "Needs an outside connection before it works",
};

export type Decision = { allowed: boolean; source: "suspended" | "platform_switch" | "restricted" | "org_restricted" | "user_restricted" | "override" | "organization" | "plan" | "default" };

const live = (expires: string | null, now: Date) => !expires || Date.parse(expires) > now.getTime();

/**
 * Resolution order (first match wins):
 * suspension > platform switch > business restriction > organization restriction > user restriction
 * > business override > organization policy (any "off" wins) > plan > default on.
 */
export function resolvePermission(input: {
  key: string;
  accountStatus: string;
  catalogue: CatalogueEntry | null;
  platformSwitches: Record<string, boolean>;
  overrides: BusinessOverride[];
  orgPolicies: OrgPolicy[];
  userRestrictions: UserRestriction[];
  isPlatformAdminUser?: boolean;
  planFeatures: string[] | null;
  now?: Date;
}): Decision {
  const now = input.now ?? new Date();
  if (input.accountStatus === "suspended" || input.accountStatus === "archived") return { allowed: false, source: "suspended" };
  const parent = input.catalogue?.parent_feature ?? input.key;
  if (input.platformSwitches[parent] === false || input.platformSwitches[input.key] === false) return { allowed: false, source: "platform_switch" };
  const ovs = input.overrides.filter((o) => o.key === input.key && live(o.expires_at, now));
  if (ovs.some((o) => o.mode === "restrict")) return { allowed: false, source: "restricted" };
  const pols = input.orgPolicies.filter((p) => p.key === input.key && live(p.expires_at, now));
  if (pols.some((p) => p.mode === "restrict")) return { allowed: false, source: "org_restricted" };
  if (!input.isPlatformAdminUser && input.userRestrictions.some((u) => u.key === input.key && live(u.expires_at, now))) return { allowed: false, source: "user_restricted" };
  const o = ovs[0];
  if (o && (o.mode === "enable" || o.mode === "disable")) return { allowed: o.mode === "enable", source: "override" };
  if (o && o.mode === null && o.enabled !== null) return { allowed: o.enabled, source: "override" };
  if (pols.some((p) => p.mode === "disable")) return { allowed: false, source: "organization" };
  if (pols.some((p) => p.mode === "enable")) return { allowed: true, source: "organization" };
  if (input.catalogue && !input.catalogue.plan_gated) return { allowed: true, source: "default" };
  const f = input.planFeatures;
  return { allowed: f === null || f.includes(parent), source: "plan" };
}

/** What the plan alone would give (for "compare with plan defaults"). */
export function planDefault(entry: CatalogueEntry | null, key: string, planFeatures: string[] | null): boolean {
  if (entry && !entry.plan_gated) return true;
  const parent = entry?.parent_feature ?? key;
  return planFeatures === null || planFeatures.includes(parent);
}

/**
 * Category switch: which keys get a new override. Keys that already carry a custom override
 * are left alone unless `includeCustom` is set, so a category change never silently wipes them.
 */
export function categoryChanges(entries: CatalogueEntry[], category: AccessCategory, overrides: BusinessOverride[], includeCustom = false): string[] {
  const custom = new Set(overrides.map((o) => o.key));
  return entries.filter((e) => e.category === category && (includeCustom || !custom.has(e.key))).map((e) => e.key);
}

export function pickModeOf(o: BusinessOverride | undefined): PickMode {
  if (!o) return "inherit";
  if (o.mode) return o.mode;
  if (o.enabled === null) return "inherit";
  return o.enabled ? "enable" : "disable";
}

export const DECISION_LABELS: Record<Decision["source"], string> = {
  suspended: "Account suspended",
  platform_switch: "Switched off for the whole platform",
  restricted: "Restricted by admin",
  org_restricted: "Restricted for the organization",
  user_restricted: "Restricted for this person",
  override: "Custom setting",
  organization: "Organization policy",
  plan: "From the plan",
  default: "On by default",
};

/** Organization roles and what each may do (mirrors org_invite_member / org_remove_member). */
export const ORG_ROLES = ["owner", "admin", "manager", "staff"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];
export function canInviteRole(me: OrgRole | null, role: OrgRole): boolean {
  if (role === "owner") return false;
  if (me === "owner") return true;
  if (me === "admin") return role === "manager" || role === "staff";
  return false;
}

export const ORG_ID_RE = /^(AGY|ENT|GRP)-[A-HJ-NP-Z2-9]{8}$/;
export const BID_RE = /^BIZ-[A-HJ-NP-Z2-9]{8}$/;
export function orgPrefix(kind: string): "AGY" | "ENT" | "GRP" {
  return kind === "agency" ? "AGY" : kind === "enterprise" ? "ENT" : "GRP";
}
/** Classify what the admin typed into the universal search box. */
export function classifySearch(q: string): "bid" | "org_id" | "business_number" | "email" | "phone" | "text" {
  const t = q.trim();
  if (BID_RE.test(t.toUpperCase())) return "bid";
  if (ORG_ID_RE.test(t.toUpperCase())) return "org_id";
  if (BUSINESS_ID_RE.test(t)) return "business_number";
  if (/^[^@\s]+@[^@\s]+$/.test(t)) return "email";
  if (/^\+?[\d\s-]{7,15}$/.test(t)) return "phone";
  return "text";
}
