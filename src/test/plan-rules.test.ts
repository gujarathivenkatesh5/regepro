import { describe, expect, it } from "vitest";
import { deleteBlockers, EMPTY_USAGE, findDuplicateGroups, nameTaken, nextCopyName, normalizePlanName, planErrorMessage } from "@/lib/plan-rules";

const row = (id: string, name: string, extra: Partial<{ status: string; currency: string; plan_category: string; custom_business_id: string | null }> = {}) =>
  ({ id, name, status: "active", currency: "INR", plan_category: "business", custom_business_id: null, ...extra });

describe("duplicate plan names", () => {
  it("ignores case and extra spaces", () => {
    expect(normalizePlanName("  Growth   Plus ")).toBe(normalizePlanName("growth plus"));
  });
  it("blocks a second active plan with the same name", () => {
    expect(nameTaken([row("a", "Growth")], row("b", " growth "))).toBe(true);
  });
  it("lets an edit keep its own name", () => {
    expect(nameTaken([row("a", "Growth")], row("a", "Growth"))).toBe(false);
  });
  it("does not count archived plans", () => {
    expect(nameTaken([row("a", "Growth", { status: "archived" })], row("b", "Growth"))).toBe(false);
  });
  it("allows the same name in another currency, plan type or business", () => {
    const rows = [row("a", "Growth")];
    expect(nameTaken(rows, row("b", "Growth", { currency: "USD" }))).toBe(false);
    expect(nameTaken(rows, row("c", "Growth", { plan_category: "agency" }))).toBe(false);
    expect(nameTaken(rows, row("d", "Growth", { custom_business_id: "abc123" }))).toBe(false);
  });
});

describe("copy names never collide", () => {
  it("numbers further copies", () => {
    const rows = [row("a", "Pro"), row("b", "Pro (copy)", { status: "archived" })];
    expect(nextCopyName(rows[0]!, rows)).toBe("Pro (copy 2)");
  });
  it("copying a copy does not stack markers", () => {
    expect(nextCopyName(row("b", "Pro (copy)"), [row("a", "Pro"), row("b", "Pro (copy)")])).toBe("Pro (copy 2)");
  });
});

describe("existing duplicates are found for review", () => {
  it("groups a plan with its copies", () => {
    const g = findDuplicateGroups([row("a", "Free Basic"), row("b", "Free Basic (copy)", { status: "archived" }), row("c", "Pro")]);
    expect(g).toHaveLength(1);
    expect(g[0]!.map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("permanent delete is blocked by any dependency", () => {
  it("an unused plan can be deleted", () => {
    expect(deleteBlockers("plan_x", EMPTY_USAGE)).toEqual([]);
  });
  it("active subscribers block it", () => {
    expect(deleteBlockers("pro", { ...EMPTY_USAGE, businesses: 21, active_subscriptions: 21 })).toHaveLength(1);
  });
  it("payment history blocks it", () => {
    expect(deleteBlockers("old", { ...EMPTY_USAGE, payments: 1 })).toEqual(["1 payment record"]);
  });
  it("the trial plan can never be deleted", () => {
    expect(deleteBlockers("trial", EMPTY_USAGE)).toHaveLength(1);
  });
  it("database duplicate errors become a readable message", () => {
    expect(planErrorMessage('duplicate key value violates unique constraint "plans_active_name_uniq"')).toMatch(/already exists/);
  });
});
