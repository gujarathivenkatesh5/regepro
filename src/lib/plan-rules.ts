// Pure rules for the Master Admin plan catalogue: duplicate detection, copy naming and delete blockers.
// The database enforces the same rules (unique active name index + admin_delete_plan); keep both in step.

export type PlanUsage = {
  businesses: number; active_subscriptions: number; payments: number; history: number; plan_changes: number;
  deals: number; groups: number; coupons: number; discounts: number;
};
export const EMPTY_USAGE: PlanUsage = { businesses: 0, active_subscriptions: 0, payments: 0, history: 0, plan_changes: 0, deals: 0, groups: 0, coupons: 0, discounts: 0 };

/** Same comparison the database index uses: trimmed, single-spaced, lower case. */
export function normalizePlanName(name: string): string {
  return name.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Name without trailing "(copy)" / "(copy 2)" markers, used to spot copies of the same plan. */
export function planBaseName(name: string): string {
  let n = normalizePlanName(name);
  for (;;) {
    const next = n.replace(/\s*\(copy(?:\s+\d+)?\)$/, "").trim();
    if (next === n) return n;
    n = next;
  }
}

type ScopeRow = { name: string; plan_category?: string | null; currency?: string | null; custom_business_id?: string | null };
const scopeKey = (r: ScopeRow) => `${r.plan_category ?? "business"}|${r.currency ?? "INR"}|${r.custom_business_id ?? ""}`;

/** True when another non-archived plan in the same scope already uses this name. */
export function nameTaken<T extends ScopeRow & { id: string; status: string }>(rows: T[], candidate: ScopeRow & { id: string }): boolean {
  const n = normalizePlanName(candidate.name);
  const s = scopeKey(candidate);
  return rows.some((r) => r.id !== candidate.id && r.status !== "archived" && scopeKey(r) === s && normalizePlanName(r.name) === n);
}

/** "Pro (copy)", then "Pro (copy 2)", ... — first name not used by any plan in the same scope. */
export function nextCopyName<T extends ScopeRow>(source: ScopeRow, rows: T[]): string {
  const base = source.name.replace(/\s*\(copy(?:\s+\d+)?\)\s*$/i, "").replace(/\s+/g, " ").trim() || "Plan";
  const s = scopeKey(source);
  const used = new Set(rows.filter((r) => scopeKey(r) === s).map((r) => normalizePlanName(r.name)));
  for (let i = 1; i < 1000; i++) {
    const name = i === 1 ? `${base} (copy)` : `${base} (copy ${i})`;
    if (!used.has(normalizePlanName(name))) return name.slice(0, 80);
  }
  return `${base} (copy ${Date.now()})`.slice(0, 80);
}

/** Groups of two or more plans that look like the same plan (same base name and scope), archived ones included. */
export function findDuplicateGroups<T extends ScopeRow & { id: string }>(rows: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const r of rows) {
    const k = `${scopeKey(r)}|${planBaseName(r.name)}`;
    const g = groups.get(k);
    if (g) g.push(r); else groups.set(k, [r]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

const LABELS: { key: keyof PlanUsage; one: string; many: string }[] = [
  { key: "businesses", one: "business is on this plan", many: "businesses are on this plan" },
  { key: "payments", one: "payment record", many: "payment records" },
  { key: "history", one: "subscription history entry", many: "subscription history entries" },
  { key: "plan_changes", one: "plan change record", many: "plan change records" },
  { key: "deals", one: "custom pricing deal", many: "custom pricing deals" },
  { key: "groups", one: "business group uses it", many: "business groups use it" },
  { key: "coupons", one: "coupon is limited to it", many: "coupons are limited to it" },
  { key: "discounts", one: "discount is limited to it", many: "discounts are limited to it" },
];

/** Plain-language reasons a plan cannot be permanently deleted. Empty list means it can be. */
export function deleteBlockers(planId: string, usage: PlanUsage): string[] {
  const out: string[] = [];
  if (planId === "trial") out.push("The free trial plan is the fallback plan for every business.");
  for (const l of LABELS) {
    const n = usage[l.key] ?? 0;
    if (n > 0) out.push(`${n} ${n === 1 ? l.one : l.many}`);
  }
  return out;
}

export function usageSummary(usage: PlanUsage): string {
  const parts: string[] = [];
  if (usage.businesses) parts.push(`${usage.businesses} business${usage.businesses === 1 ? "" : "es"}${usage.active_subscriptions !== usage.businesses ? ` (${usage.active_subscriptions} active)` : ""}`);
  if (usage.payments) parts.push(`${usage.payments} payment${usage.payments === 1 ? "" : "s"}`);
  const other = usage.history + usage.plan_changes + usage.deals + usage.groups + usage.coupons + usage.discounts;
  if (other) parts.push(`${other} other record${other === 1 ? "" : "s"}`);
  return parts.join(" · ") || "Not used";
}

export function parseUsage(raw: unknown): PlanUsage {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n = (k: keyof PlanUsage) => { const v = Number(o[k]); return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0; };
  return { businesses: n("businesses"), active_subscriptions: n("active_subscriptions"), payments: n("payments"), history: n("history"), plan_changes: n("plan_changes"),
    deals: n("deals"), groups: n("groups"), coupons: n("coupons"), discounts: n("discounts") };
}

/** Turns database errors from plan saves/deletes into messages the admin can act on. */
export function planErrorMessage(message: string): string {
  if (/<html[\s>]|<!doctype html|<title>[^<]*(502|503|504|413|414)|<(?:h1|center|body)[^>]*>[^<]*(?:502|503|504|413|414|bad gateway|gateway time-?out)/i.test(message)) {
    return "The server returned a temporary gateway error. Please try again in a moment.";
  }
  if (message.includes("plans_active_name_uniq")) return "Another plan with this name already exists (same plan type and currency). Rename this plan, or archive the other one first.";
  if (message.includes("plans_pkey")) return "This plan was already created. Close the form and refresh the list.";
  if (/violates foreign key constraint/i.test(message) && /plans/.test(message)) return "This plan is linked to subscriptions or payments, so it cannot be deleted. Archive it instead.";
  if (message.includes("still in use")) return "This plan is still in use, so it cannot be deleted. Archive it instead.";
  return message;
}
