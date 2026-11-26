import { BUSINESS_ID_RE } from "@/lib/business-id";
// Master Admin account control: account types, statuses, who may change whom, Admin Access targets, CSV export.
// Mirrors admin_people / admin_accounts / account_controls (migration 0053). Tests: src/test/account-control.test.ts.

export const ACCOUNT_TYPES = [
  { id: "business_owner", label: "Business owner" },
  { id: "agency", label: "Agency" },
  { id: "enterprise", label: "Enterprise" },
  { id: "business", label: "Business" },
  { id: "staff", label: "Staff / employee" },
  { id: "team_member", label: "Team member" },
  { id: "individual", label: "Individual" },
  { id: "platform_admin", label: "Platform admin" },
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number]["id"];
export function accountTypeLabel(t: string): string {
  return ACCOUNT_TYPES.find((x) => x.id === t)?.label ?? t;
}

/** Login statuses for people. Everything except "active" blocks sign-in on the server. */
export const PERSON_STATUSES = ["active", "deactivated", "suspended", "blocked"] as const;
export type PersonStatus = (typeof PERSON_STATUSES)[number];
export const PERSON_STATUS_LABELS: Record<PersonStatus, string> = {
  active: "Active", deactivated: "Deactivated", suspended: "Suspended", blocked: "Blocked",
};
export function isPersonStatus(s: string): s is PersonStatus {
  return (PERSON_STATUSES as readonly string[]).includes(s);
}
/** Sign-in ban sent to the auth server: "none" lifts it; other statuses ban until restored (100 years). */
export function banDurationFor(status: PersonStatus): string {
  return status === "active" ? "none" : "876000h";
}

/**
 * Who may change a person's login status:
 * nobody changes their own; the main admin login can't be blocked; other platform admins only by someone who manages the admin team.
 */
export function canChangePersonStatus(input: {
  actorId: string; targetId: string; actorCanManageAccounts: boolean; actorCanManageAdmins: boolean;
  targetIsMainAdmin: boolean; targetIsPlatformAdmin: boolean;
}): { ok: true } | { ok: false; reason: string } {
  if (!input.actorCanManageAccounts) return { ok: false, reason: "Your admin role can't change accounts." };
  if (input.actorId === input.targetId) return { ok: false, reason: "You can't change your own account status." };
  if (input.targetIsMainAdmin) return { ok: false, reason: "The main admin account can't be blocked." };
  if (input.targetIsPlatformAdmin && !input.actorCanManageAdmins) return { ok: false, reason: "Only a Super Admin can change another admin's account." };
  return { ok: true };
}

export type AccountRow = {
  kind: "person" | "organization" | "business"; account_type: string; ref: string; account_id: string | null; name: string;
  email: string; phone: string; status: string; registered_at: string | null; last_login: string | null; plan: string;
  businesses: number; parent: string;
};

/** Where "Access Account Dashboard" goes. People have no dashboard of their own; their businesses/organizations do. */
export function adminAccessTarget(row: Pick<AccountRow, "kind" | "ref">): { type: "business" | "organization"; id: string } | null {
  if (row.kind === "business" && BUSINESS_ID_RE.test(row.ref)) return { type: "business", id: row.ref };
  if (row.kind === "organization" && /^[0-9a-f-]{36}$/i.test(row.ref)) return { type: "organization", id: row.ref };
  return null;
}
export function adminAccessPath(t: { type: "business" | "organization"; id: string }): string {
  return t.type === "business" ? `/manage/${t.id}` : `/organizations/${t.id}`;
}

export const ADMIN_ACCESS_MINUTES = [15, 30, 60, 120, 240] as const;

const cell = (v: unknown) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function accountsToCsv(rows: AccountRow[]): string {
  const head = ["Account ID", "Type", "Name", "Email", "Mobile", "Status", "Registered", "Last login", "Plan", "Businesses", "Organization"];
  const lines = rows.map((r) => [r.account_id ?? "", accountTypeLabel(r.account_type), r.name, r.email, r.phone, r.status,
    r.registered_at ?? "", r.last_login ?? "", r.plan, r.businesses, r.parent].map(cell).join(","));
  return [head.join(","), ...lines].join("\n");
}

export const BULK_SCOPES = [
  { id: "all_businesses", label: "All businesses", modes: ["enable", "disable", "restrict", "inherit"], needsBusiness: false },
  { id: "all_agencies", label: "All agencies", modes: ["enable", "disable", "restrict", "inherit"], needsBusiness: false },
  { id: "all_enterprises", label: "All enterprises", modes: ["enable", "disable", "restrict", "inherit"], needsBusiness: false },
  { id: "branch", label: "One branch", modes: ["restrict", "inherit"], needsBusiness: true },
  { id: "department", label: "One department", modes: ["restrict", "inherit"], needsBusiness: true },
  { id: "team", label: "One team", modes: ["restrict", "inherit"], needsBusiness: true },
] as const;
export type BulkScope = (typeof BULK_SCOPES)[number]["id"];
export function bulkModeAllowed(scope: BulkScope, mode: string): boolean {
  return (BULK_SCOPES.find((s) => s.id === scope)?.modes as readonly string[] | undefined)?.includes(mode) ?? false;
}
