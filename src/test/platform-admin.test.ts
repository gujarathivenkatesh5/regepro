import { describe, expect, it } from "vitest";
import {
  canGrantRole, canOpenTab, canStartViewAs, cleanPermissions, hiddenInViewAs, lastSignInFromClaims, minutesLeft,
  parseAccess, readOnlyRoleAllows, signedInRecently, viewAsStatus, visibleAdminTabs, type PlatformAccess,
} from "@/lib/platform-admin";

const acc = (perms: string[], master = false): PlatformAccess => ({ master, role: "x", roleKey: null, permissions: perms });

describe("platform admin roles", () => {
  it("main admin opens every tab", () => {
    expect(visibleAdminTabs(acc([], true))).toContain("deleted");
    expect(visibleAdminTabs(acc([], true))).toContain("team");
  });
  it("finance admin sees payments but not HR-adjacent or security areas", () => {
    const f = acc(["businesses.view", "payments.view"]);
    expect(canOpenTab(f, "finance")).toBe(true);
    expect(canOpenTab(f, "team")).toBe(false);
    expect(canOpenTab(f, "health")).toBe(false);
    expect(canOpenTab(f, "businesses")).toBe(false);
  });
  it("Loyalty Centre opens for directory or growth admins only", () => {
    expect(canOpenTab(acc(["growth.manage"]), "loyalty")).toBe(true);
    expect(canOpenTab(acc(["businesses.view"]), "loyalty")).toBe(true);
    expect(canOpenTab(acc(["ai.manage"]), "loyalty")).toBe(false);
  });
  it("support admin can start View-As only with the directory too", () => {
    expect(canStartViewAs(acc(["businesses.view", "viewas.start"]))).toBe(true);
    expect(canStartViewAs(acc(["viewas.start"]))).toBe(false);
  });
  it("auditor (read-only role) cannot hold change permissions", () => {
    expect(readOnlyRoleAllows(["activity.view", "businesses.view", "payments.view"])).toBe(true);
    expect(readOnlyRoleAllows(["activity.view", "viewas.start"])).toBe(false);
  });
  it("only a Super Admin grants roles, only the main admin grants Super Admin, nobody changes themselves", () => {
    const sup = acc(["admins.manage"]);
    expect(canGrantRole(sup, false, false)).toBe(true);
    expect(canGrantRole(sup, true, false)).toBe(false);
    expect(canGrantRole(acc([], true), true, false)).toBe(true);
    expect(canGrantRole(acc([], true), false, true)).toBe(false);
    expect(canGrantRole(acc(["businesses.view"]), false, false)).toBe(false);
  });
  it("cleans unknown and duplicate permissions", () => {
    expect(cleanPermissions(["payments.view", "nope", "payments.view", "activity.view"])).toEqual(["activity.view", "payments.view"]);
  });
  it("parses the database answer", () => {
    expect(parseAccess({ master: false, role: "Auditor", role_key: "auditor", permissions: ["activity.view", 3] })).toEqual({ master: false, role: "Auditor", roleKey: "auditor", permissions: ["activity.view"] });
    expect(parseAccess({ master: true, role: "Main admin", permissions: ["ai.manage"] }).permissions).toEqual(expect.arrayContaining(["promotions.manage", "promotions.export", "smart_connect.manage", "ai.manage"]));
  });
});

describe("View-As", () => {
  const now = new Date("2026-11-24T10:00:00Z");
  it("hides payroll and HR documents", () => {
    expect(hiddenInViewAs("payroll")).toBe(true);
    expect(hiddenInViewAs("hr_documents")).toBe(true);
    expect(hiddenInViewAs("feedback")).toBe(false);
  });
  it("session status: active, ended early, expired, revoked", () => {
    expect(viewAsStatus({ ended_at: null, expires_at: "2026-11-24T10:30:00Z" }, now)).toBe("active");
    expect(viewAsStatus({ ended_at: null, expires_at: "2026-11-24T09:59:00Z" }, now)).toBe("expired");
    expect(viewAsStatus({ ended_at: "2026-11-24T09:10:00Z", expires_at: "2026-11-24T09:30:00Z" }, now)).toBe("ended");
    expect(viewAsStatus({ ended_at: "2026-11-24T09:10:00Z", expires_at: "2026-11-24T09:30:00Z", revoked: true }, now)).toBe("revoked");
  });
  it("counts minutes left", () => {
    expect(minutesLeft("2026-11-24T10:14:30Z", now)).toBe(15);
    expect(minutesLeft("2026-11-24T09:00:00Z", now)).toBe(0);
  });
  it("needs a sign-in within the last 12 hours", () => {
    const ms = now.getTime();
    expect(signedInRecently(ms / 1000 - 11 * 3600, ms)).toBe(true);
    expect(signedInRecently(ms / 1000 - 13 * 3600, ms)).toBe(false);
    expect(signedInRecently(null, ms)).toBe(false);
    expect(lastSignInFromClaims({ amr: [{ method: "password", timestamp: 100 }, { method: "otp", timestamp: 200 }] })).toBe(200);
  });
});
