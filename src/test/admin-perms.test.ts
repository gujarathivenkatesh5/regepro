import { describe, expect, it, vi } from "vitest";
import { hasPlatformPermOrMaster, isMasterAdmin } from "@/lib/admin-perms.server";

function makeClient(handlers: {
  hasRole: () => { data: unknown; error?: { message: string } | null };
  hasPerm: (perm: string) => { data: unknown; error?: { message: string } | null };
}) {
  const rpc = vi.fn(async function (this: unknown, fn: string, args: Record<string, unknown>) {
    if (this !== client) throw new Error("rpc lost receiver binding");
    if (fn === "has_role") return handlers.hasRole();
    if (fn === "has_platform_permission") return handlers.hasPerm(String(args["_perm"] ?? ""));
    throw new Error(`Unexpected rpc: ${fn}`);
  });
  const client = { rpc };
  return client;
}

describe("hasPlatformPermOrMaster", () => {
  it("allows Master Admin even when has_platform_permission returns false or errors", async () => {
    const clientFalse = makeClient({
      hasRole: () => ({ data: true, error: null }),
      hasPerm: () => ({ data: false, error: null }),
    });
    expect(
      await hasPlatformPermOrMaster({ supabase: clientFalse, userId: "u1" }, "ai.manage"),
    ).toBe(true);

    const clientErr = makeClient({
      hasRole: () => ({ data: true, error: null }),
      hasPerm: () => ({ data: null, error: { message: "rpc boom" } }),
    });
    expect(
      await hasPlatformPermOrMaster({ supabase: clientErr, userId: "u1" }, [
        "ai.manage",
        "ai_logs.view",
      ]),
    ).toBe(true);
  });

  it("allows delegated admin holding any requested permission", async () => {
    const client = makeClient({
      hasRole: () => ({ data: false, error: null }),
      hasPerm: (perm) => ({ data: perm === "ai_logs.view", error: null }),
    });
    expect(
      await hasPlatformPermOrMaster({ supabase: client, userId: "u2" }, [
        "ai.manage",
        "ai_logs.view",
      ]),
    ).toBe(true);
  });

  it("denies users who are neither Master Admin nor permitted", async () => {
    const client = makeClient({
      hasRole: () => ({ data: false, error: null }),
      hasPerm: () => ({ data: false, error: null }),
    });
    expect(
      await hasPlatformPermOrMaster({ supabase: client, userId: "u3" }, "payments.manage"),
    ).toBe(false);
  });

  it("throws instead of returning false when permission checks fail for non-master", async () => {
    const client = makeClient({
      hasRole: () => ({ data: null, error: { message: "db down" } }),
      hasPerm: () => ({ data: null, error: { message: "db down" } }),
    });
    await expect(
      hasPlatformPermOrMaster({ supabase: client, userId: "u4" }, "access.manage"),
    ).rejects.toThrow("Could not verify your admin permissions");
  });
});

describe("isMasterAdmin", () => {
  it("preserves receiver binding and returns true only for admin role", async () => {
    const adminClient = makeClient({
      hasRole: () => ({ data: true, error: null }),
      hasPerm: () => ({ data: false, error: null }),
    });
    expect(await isMasterAdmin({ supabase: adminClient, userId: "u-master" })).toBe(true);

    const userClient = makeClient({
      hasRole: () => ({ data: false, error: null }),
      hasPerm: () => ({ data: true, error: null }),
    });
    expect(await isMasterAdmin({ supabase: userClient, userId: "u-user" })).toBe(false);
    expect(await isMasterAdmin({ supabase: userClient })).toBe(false);

    const errClient = makeClient({
      hasRole: () => ({ data: null, error: { message: "rpc error" } }),
      hasPerm: () => ({ data: false, error: null }),
    });
    expect(await isMasterAdmin({ supabase: errClient, userId: "u-err" })).toBe(false);
  });
});
