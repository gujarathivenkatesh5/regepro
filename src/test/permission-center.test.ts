import { describe, expect, it } from "vitest";
import { approvalExpiry, explainAiKeys, explainBlock, isValidRequestKey } from "@/lib/permission-requests";
import { isAccessQuestion, searchSettings, settingHref, SETTINGS } from "@/lib/settings-registry";

describe("blocked-action explanations", () => {
  it("plan-blocked features point to plans and allow a request", () => {
    const e = explainBlock({ allowed: false, source: "plan" }, false);
    expect(e.cause).toBe("plan");
    expect(e.fix?.tab).toBe("plan");
    expect(e.canRequest).toBe(true);
  });
  it("suspended accounts cannot request", () => {
    expect(explainBlock({ allowed: false, source: "suspended" }, true).canRequest).toBe(false);
  });
  it("platform-wide switch cannot be requested per business", () => {
    expect(explainBlock({ allowed: false, source: "platform_switch" }, true).canRequest).toBe(false);
  });
  it("own AI keys need both own-keys and key management", () => {
    expect(explainAiKeys({ allow_byok: true, hub_permissions: ["keys"] }).cause).toBe("none");
    expect(explainAiKeys({ allow_byok: false, hub_permissions: ["keys"] }).title).toContain("Missing permission");
    expect(explainAiKeys({ allow_byok: true, hub_permissions: ["view"] }).canRequest).toBe(true);
  });
});

describe("request rules", () => {
  it("temporary access lasts the requested days, clamped to 1..365", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    expect(approvalExpiry(7, now)).toBe("2026-01-08T00:00:00.000Z");
    expect(approvalExpiry(0, now)).toBe("2026-01-02T00:00:00.000Z");
    expect(approvalExpiry(9999, now)).toBe(new Date(now.getTime() + 365 * 86_400_000).toISOString());
    expect(approvalExpiry(null, now)).toBeNull();
  });
  it("only catalogue keys or own AI keys can be requested", () => {
    expect(isValidRequestKey("seo", ["seo"])).toBe(true);
    expect(isValidRequestKey("ai.own_keys", [])).toBe(true);
    expect(isValidRequestKey("ai.platform_usage", [])).toBe(true);
    expect(isValidRequestKey("admin", ["seo"])).toBe(false);
    expect(isValidRequestKey("DROP;", ["seo"])).toBe(false);
  });
});

describe("settings search", () => {
  it("'Manage API key permissions' finds the API key permission", () => {
    expect(searchSettings("Manage API key permissions", { isAdmin: false })[0]?.id).toBe("ai-keys-perm");
  });
  it("'Increase AI usage' finds the plan entitlement for admins", () => {
    const ids = searchSettings("Increase AI usage", { isAdmin: true }).map((s) => s.id);
    expect(ids).toContain("a-plans");
  });
  it("'Who can edit websites?' shows roles", () => {
    expect(searchSettings("Who can edit websites?", { isAdmin: false }).map((s) => s.id)).toContain("roles");
  });
  it("'Why can't my team member access SEO?' is an access question that shows permissions first", () => {
    expect(isAccessQuestion("Why can't my team member access SEO?")).toBe(true);
    expect(searchSettings("Why can't my team member access SEO?", { isAdmin: false })[0]?.kind).toBe("permission");
  });
  it("hides admin settings from non-admins", () => {
    expect(searchSettings("plan builder", { isAdmin: false }).some((s) => s.scope === "admin")).toBe(false);
  });
  it("every entry has a working link", () => {
    for (const s of SETTINGS) expect(settingHref(s, "123456")).toMatch(/^\//);
  });
});
