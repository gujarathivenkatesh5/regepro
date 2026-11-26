import { describe, expect, it } from "vitest";
import { canInviteRole, categoryChanges, classifySearch, planDefault, resolvePermission, type CatalogueEntry } from "@/lib/access-control";

const cat = (key: string, o: Partial<CatalogueEntry> = {}): CatalogueEntry => ({ key, category: "feature", label: key, parent_feature: key, plan_gated: true, enforcement: "server", position: 0, ...o });
const base = { accountStatus: "active", platformSwitches: {}, overrides: [], orgPolicies: [], userRestrictions: [], planFeatures: ["reviews"] as string[] | null };

describe("permission resolution order", () => {
  it("suspension beats an admin grant", () => {
    expect(resolvePermission({ ...base, key: "crm", catalogue: cat("crm"), accountStatus: "suspended", overrides: [{ key: "crm", mode: "enable", enabled: true, expires_at: null }] })).toEqual({ allowed: false, source: "suspended" });
  });
  it("a restriction cannot be flipped by an enable override or org grant", () => {
    const d = resolvePermission({ ...base, key: "crm", catalogue: cat("crm"), overrides: [{ key: "crm", mode: "restrict", enabled: false, expires_at: null }], orgPolicies: [{ key: "crm", mode: "enable", expires_at: null }] });
    expect(d).toEqual({ allowed: false, source: "restricted" });
  });
  it("user restriction blocks that person even when the business has the feature", () => {
    expect(resolvePermission({ ...base, key: "reviews", catalogue: cat("reviews"), userRestrictions: [{ key: "reviews", expires_at: null }] }).allowed).toBe(false);
    expect(resolvePermission({ ...base, key: "reviews", catalogue: cat("reviews"), userRestrictions: [{ key: "reviews", expires_at: null }], isPlatformAdminUser: true }).allowed).toBe(true);
  });
  it("business override beats organization policy", () => {
    expect(resolvePermission({ ...base, key: "crm", catalogue: cat("crm"), overrides: [{ key: "crm", mode: "enable", enabled: true, expires_at: null }], orgPolicies: [{ key: "crm", mode: "disable", expires_at: null }] })).toEqual({ allowed: true, source: "override" });
  });
  it("organization 'off' wins over organization 'on', and both beat the plan", () => {
    expect(resolvePermission({ ...base, key: "reviews", catalogue: cat("reviews"), orgPolicies: [{ key: "reviews", mode: "enable", expires_at: null }, { key: "reviews", mode: "disable", expires_at: null }] }).allowed).toBe(false);
    expect(resolvePermission({ ...base, key: "crm", catalogue: cat("crm"), orgPolicies: [{ key: "crm", mode: "enable", expires_at: null }] })).toEqual({ allowed: true, source: "organization" });
  });
  it("expired overrides are ignored", () => {
    expect(resolvePermission({ ...base, key: "crm", catalogue: cat("crm"), overrides: [{ key: "crm", mode: "enable", enabled: true, expires_at: "2000-01-01T00:00:00Z" }] })).toEqual({ allowed: false, source: "plan" });
  });
  it("sub-permissions follow their parent plan feature; ungated ones default on", () => {
    expect(resolvePermission({ ...base, key: "review_replies", catalogue: cat("review_replies", { parent_feature: "reviews" }) }).allowed).toBe(true);
    expect(resolvePermission({ ...base, key: "seo", catalogue: cat("seo", { parent_feature: "marketing" }) }).allowed).toBe(false);
    expect(resolvePermission({ ...base, key: "qr", catalogue: cat("qr", { parent_feature: null, plan_gated: false }) })).toEqual({ allowed: true, source: "default" });
  });
  it("platform switch on the parent blocks children", () => {
    expect(resolvePermission({ ...base, key: "review_replies", catalogue: cat("review_replies", { parent_feature: "reviews" }), platformSwitches: { reviews: false } }).source).toBe("platform_switch");
  });
  it("plan with no feature list allows everything", () => {
    expect(planDefault(cat("crm"), "crm", null)).toBe(true);
    expect(planDefault(cat("crm"), "crm", ["reviews"])).toBe(false);
  });
});

describe("category switches keep custom overrides", () => {
  const entries = [cat("crm"), cat("reviews"), cat("ai", { category: "ai" })];
  it("skips keys that already have a custom setting", () => {
    expect(categoryChanges(entries, "feature", [{ key: "crm", mode: "disable", enabled: false, expires_at: null }])).toEqual(["reviews"]);
  });
  it("can include them when asked", () => {
    expect(categoryChanges(entries, "feature", [{ key: "crm", mode: "disable", enabled: false, expires_at: null }], true)).toEqual(["crm", "reviews"]);
  });
});

describe("organization roles", () => {
  it("only the owner adds admins; nobody adds an owner; staff invite nobody", () => {
    expect(canInviteRole("owner", "admin")).toBe(true);
    expect(canInviteRole("admin", "admin")).toBe(false);
    expect(canInviteRole("admin", "manager")).toBe(true);
    expect(canInviteRole("owner", "owner")).toBe(false);
    expect(canInviteRole("staff", "staff")).toBe(false);
  });
});

describe("universal search", () => {
  it("recognises IDs, emails and phones", () => {
    expect(classifySearch("biz-tfsh4rgk")).toBe("bid");
    expect(classifySearch("AGY-8F3K7P2M")).toBe("org_id");
    expect(classifySearch("ENT-6X9M4T8Q")).toBe("org_id");
    expect(classifySearch("123456")).toBe("business_number");
    expect(classifySearch("a@b.co")).toBe("email");
    expect(classifySearch("+91 98765 43210")).toBe("phone");
    expect(classifySearch("Pista House")).toBe("text");
  });
});
