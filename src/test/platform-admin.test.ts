import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_ROLE_DEFAULTS,
  builtinRoleDefault,
  canGrantRole,
  canOpenTab,
  canStartViewAs,
  cleanPermissions,
  hiddenInViewAs,
  lastSignInFromClaims,
  minutesLeft,
  ADMIN_TABS,
  parseAccess,
  PLATFORM_PERMISSIONS,
  readOnlyRoleAllows,
  rolePermissionDiff,
  signedInRecently,
  viewAsStatus,
  visibleAdminTabs,
  type PlatformAccess,
} from "@/lib/platform-admin";

const acc = (perms: string[], master = false): PlatformAccess => ({ master, role: "x", roleKey: null, permissions: perms });

describe("platform admin roles", () => {
  it("main admin opens every tab", () => {
    expect(visibleAdminTabs(acc([], true))).toContain("deleted");
    expect(visibleAdminTabs(acc([], true))).toContain("team");
  });
  it("allows revoked-record viewers to reach Smart Connect without gaining other permissions", () => {
    expect(canOpenTab(acc(["revoked.view"]), "smart")).toBe(true);
    expect(canOpenTab(acc(["revoked.view"]), "businesses")).toBe(false);
  });
  it("finance admin sees payments and bills but not HR-adjacent or security areas", () => {
    const f = acc(BUILTIN_ROLE_DEFAULTS.finance_admin.permissions);
    expect(canOpenTab(f, "finance")).toBe(true);
    expect(canOpenTab(f, "billing")).toBe(true);
    expect(canOpenTab(f, "plans")).toBe(true);
    expect(canOpenTab(f, "team")).toBe(false);
    expect(canOpenTab(f, "health")).toBe(false);
    expect(canOpenTab(f, "businesses")).toBe(false);
    expect(canOpenTab(f, "access")).toBe(false);
    expect(canOpenTab(f, "ai")).toBe(false);
  });
  it("Loyalty Centre opens for directory or growth admins only", () => {
    expect(canOpenTab(acc(["growth.manage"]), "loyalty")).toBe(true);
    expect(canOpenTab(acc(["businesses.view"]), "loyalty")).toBe(true);
    expect(canOpenTab(acc(["ai.manage"]), "loyalty")).toBe(false);
  });
  it("every Master Admin tab has a screen, so no menu item opens nothing", () => {
    const src = readFileSync(resolve(process.cwd(), "src/routes/_authenticated/admin.tsx"), "utf8");
    const missing = ADMIN_TABS.map((t) => t.id).filter((id) => !src.includes(`<TabsContent value="${id}"`));
    expect(missing).toEqual([]);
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
  it("defines valid least-privilege defaults for all 4 built-in roles and diffs modifications", () => {
    expect(Object.keys(BUILTIN_ROLE_DEFAULTS).sort()).toEqual([
      "auditor",
      "finance_admin",
      "super_admin",
      "support_admin",
    ]);
    expect(readOnlyRoleAllows(BUILTIN_ROLE_DEFAULTS.auditor.permissions)).toBe(true);
    expect(BUILTIN_ROLE_DEFAULTS.finance_admin.permissions).toEqual(["businesses.view", "payments.manage", "payments.view"]);
    expect(BUILTIN_ROLE_DEFAULTS.support_admin.permissions).toEqual(["businesses.view", "support.view", "viewas.start"]);
    expect(BUILTIN_ROLE_DEFAULTS.super_admin.permissions.length).toBe(43);
    // Super Admin default excludes high-risk destructive, override, credential, and financial-write permissions.
    for (const excluded of [
      "accounts.access",
      "access.manage",
      "ai.manage",
      "ai_logs.delete",
      "bulk.activated.override",
      "bulk.batches.delete",
      "bulk.campaigns.delete",
      "bulk.delete",
      "bulk.revoke",
      "growth.manage",
      "payments.manage",
      "promotions.approve",
      "promotions.manage",
      "redirects.manage",
      "revoked.delete",
      "revoked.policy.manage",
      "revoked.restore",
      "security.manage",
      "smart.batch.delete",
      "smart.qr.delete",
      "smart.qr.revoke",
      "smart_connect.manage",
      "viewas.assist",
      "wallets.manage",
    ]) {
      expect(BUILTIN_ROLE_DEFAULTS.super_admin.permissions).not.toContain(excluded);
    }
    expect(BUILTIN_ROLE_DEFAULTS.super_admin.permissions).toContain("admins.manage");
    expect(builtinRoleDefault("custom_role")).toBeNull();

    const fullAccessDiff = rolePermissionDiff(
      PLATFORM_PERMISSIONS.map((p) => p.key),
      BUILTIN_ROLE_DEFAULTS.finance_admin.permissions,
    );
    expect(fullAccessDiff.isDefault).toBe(false);
    expect(fullAccessDiff.added.length).toBe(PLATFORM_PERMISSIONS.length - 3);
    expect(fullAccessDiff.removed).toEqual([]);

    const exactDiff = rolePermissionDiff(
      [...BUILTIN_ROLE_DEFAULTS.support_admin.permissions].reverse(),
      BUILTIN_ROLE_DEFAULTS.support_admin.permissions,
    );
    expect(exactDiff.isDefault).toBe(true);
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
