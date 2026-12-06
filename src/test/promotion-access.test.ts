import { describe, expect, it } from "vitest";
import { businessPromotionAccess, platformPromotionAccess, promotionStatusAllowed, requirePromotionWrite, type PermissionClient } from "@/lib/promotion-access";

function clientWith(permissions: string[]): PermissionClient {
  const client = {
    permissions,
    async rpc(name: string, args: Record<string, unknown>) {
      if (this !== client) throw new Error("Lost client receiver");
      if (name === "has_role") return { data: false, error: null };
      const requested = args["_permissions"];
      return { data: Array.isArray(requested) ? requested.some((permission) => this.permissions.includes(String(permission))) : this.permissions.includes(String(args["_perm"])), error: null };
    },
  };
  return client;
}

describe("Promotion action authorization", () => {
  it("preserves the Cloud client receiver during permission checks", async () => {
    expect(await platformPromotionAccess(clientWith(["promotions.manage"]), "actor")).toEqual({ canWrite: true, canApprove: true, canExport: true });
  });
  it("view-only platform access cannot change promotions", async () => {
    const access = await platformPromotionAccess(clientWith(["promotions.view"]), "actor");
    expect(() => requirePromotionWrite(access.canWrite)).toThrow("Read-only");
    expect(access.canApprove).toBe(false);
    expect(access.canExport).toBe(false);
  });
  it("create-only staff cannot manage or redeem existing offers", async () => {
    const access = await businessPromotionAccess(clientWith(["promotions.create"]), "123456");
    expect(access.canCreate).toBe(true);
    expect(() => requirePromotionWrite(access.canManage)).toThrow("Read-only");
    expect(access.canRedeem).toBe(false);
  });
  it("redeem-only staff have no creation, management or report access", async () => {
    expect(await businessPromotionAccess(clientWith(["promotions.redeem"]), "123456")).toEqual({ canCreate: false, canManage: false, canRedeem: true, canExport: false, canApprove: false });
  });
  it("approval-only staff can approve without creation, editing or redemption access", async () => {
    expect(await businessPromotionAccess(clientWith(["promotions.approve"]), "123456")).toEqual({ canCreate: false, canManage: false, canRedeem: false, canExport: false, canApprove: true });
  });
  it("approval permission only activates pending or paused promotions", () => {
    expect(promotionStatusAllowed(false, true, "active", false, "paused", false)).toBe(true);
    for (const current of ["revoked", "expired", "archived"]) expect(promotionStatusAllowed(false, true, "active", false, current, false)).toBe(false);
    expect(promotionStatusAllowed(false, true, "active", true, "paused", false)).toBe(false);
    expect(promotionStatusAllowed(false, true, "paused", false, "active", false)).toBe(false);
    expect(promotionStatusAllowed(false, true, "active", false, "paused", true)).toBe(false);
  });
  it("unrelated users cannot open another business's promotions", async () => {
    await expect(businessPromotionAccess(clientWith([]), "123456")).rejects.toThrow("Not authorized");
  });
  it("permission-read failures fail closed rather than showing an empty catalogue", async () => {
    const client: PermissionClient = { rpc: async () => ({ data: false, error: { message: "Permission service unavailable" } }) };
    await expect(platformPromotionAccess(client, "actor")).rejects.toThrow("Permission service unavailable");
  });
});