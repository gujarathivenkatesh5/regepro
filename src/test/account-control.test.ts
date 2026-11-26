import { describe, expect, it } from "vitest";
import { accountsToCsv, adminAccessPath, adminAccessTarget, banDurationFor, bulkModeAllowed, canChangePersonStatus, type AccountRow } from "@/lib/account-control";
import { canOpenTab, cleanPermissions, type PlatformAccess } from "@/lib/platform-admin";

const base = { actorId: "a", targetId: "b", actorCanManageAccounts: true, actorCanManageAdmins: false, targetIsMainAdmin: false, targetIsPlatformAdmin: false };

describe("account status changes", () => {
  it("lets an account manager suspend an ordinary account", () => {
    expect(canChangePersonStatus(base).ok).toBe(true);
  });
  it("never lets anyone change their own status", () => {
    expect(canChangePersonStatus({ ...base, targetId: "a" }).ok).toBe(false);
  });
  it("never blocks the main admin", () => {
    expect(canChangePersonStatus({ ...base, targetIsMainAdmin: true, actorCanManageAdmins: true }).ok).toBe(false);
  });
  it("only a Super Admin changes another platform admin", () => {
    expect(canChangePersonStatus({ ...base, targetIsPlatformAdmin: true }).ok).toBe(false);
    expect(canChangePersonStatus({ ...base, targetIsPlatformAdmin: true, actorCanManageAdmins: true }).ok).toBe(true);
  });
  it("refuses admins without the manage-accounts permission", () => {
    expect(canChangePersonStatus({ ...base, actorCanManageAccounts: false }).ok).toBe(false);
  });
  it("blocks sign-in for every status except active", () => {
    expect(banDurationFor("active")).toBe("none");
    for (const s of ["deactivated", "suspended", "blocked"] as const) expect(banDurationFor(s)).not.toBe("none");
  });
});

describe("Admin Access targets", () => {
  it("opens business and organization dashboards only", () => {
    expect(adminAccessTarget({ kind: "business", ref: "123456" })).toEqual({ type: "business", id: "123456" });
    const org = "0b6f6c1e-2f43-4b8e-9d55-7f0e3b6f2a10";
    expect(adminAccessPath(adminAccessTarget({ kind: "organization", ref: org })!)).toBe(`/organizations/${org}`);
    expect(adminAccessTarget({ kind: "person", ref: org })).toBeNull();
    expect(adminAccessTarget({ kind: "business", ref: "12345" })).toBeNull();
  });
});

describe("admin tab + permissions", () => {
  const staff = (permissions: string[]): PlatformAccess => ({ master: false, role: "x", roleKey: "x", permissions });
  it("shows Manage All Accounts to the main admin and to admins with an account permission", () => {
    expect(canOpenTab({ master: true, role: null, roleKey: null, permissions: [] }, "accounts")).toBe(true);
    expect(canOpenTab(staff(["accounts.access"]), "accounts")).toBe(true);
    expect(canOpenTab(staff(["growth.manage"]), "accounts")).toBe(false);
  });
  it("knows the two new permissions", () => {
    expect(cleanPermissions(["accounts.manage", "accounts.access", "nope"])).toEqual(["accounts.access", "accounts.manage"]);
  });
});

describe("bulk control and export", () => {
  it("only allows restrict/clear for branches, departments and teams", () => {
    expect(bulkModeAllowed("branch", "enable")).toBe(false);
    expect(bulkModeAllowed("team", "restrict")).toBe(true);
    expect(bulkModeAllowed("all_agencies", "enable")).toBe(true);
  });
  it("exports CSV safely", () => {
    const row: AccountRow = { kind: "person", account_type: "business_owner", ref: "x", account_id: "USR7K92M8X", name: "=cmd", email: "a@b.c", phone: "", status: "active", registered_at: null, last_login: null, plan: "", businesses: 2, parent: "Acme, Ltd" };
    const csv = accountsToCsv([row]);
    expect(csv).toContain("'=cmd");
    expect(csv).toContain('"Acme, Ltd"');
    expect(csv.split("\n")[1]).toContain("Business owner");
  });
});
