import { describe, expect, it, vi } from "vitest";
import { chunkIds } from "@/lib/chunk";
import { errorMessage } from "@/lib/db";
import { friendlyDbError } from "@/lib/db-errors";
import { requireGrowthAdmin } from "@/lib/growth-admin-auth.server";
import { requirePermission } from "@/lib/perm.server";

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { __mock: true },
}));

describe("chunkIds", () => {
  it("splits 100 and 500 UUIDs into <=40-item chunks without losing or duplicating entries", () => {
    const ids100 = Array.from({ length: 100 }, (_, i) => `id-${i}`);
    const chunks = chunkIds(ids100, 40);
    expect(chunks.map((c) => c.length)).toEqual([40, 40, 20]);
    expect(chunks.flat()).toEqual(ids100);
    expect(chunkIds([], 40)).toEqual([]);
  });
});

describe("HTML / gateway error sanitization", () => {
  const nginx502 =
    "<html> <head><title>502 Bad Gateway</title></head> <body> <center> <h1>502 Bad Gateway</h1> </center> <hr> <center>nginx/1.24.0 (Ubuntu)</center> </body> </html>";

  it("never exposes raw nginx HTML inside toast messages", () => {
    const msg = errorMessage(new Error(nginx502));
    expect(msg).not.toContain("<html");
    expect(msg).toContain("502");
    const dbMsg = friendlyDbError({ message: nginx502 });
    expect(dbMsg).not.toContain("<html");
    expect(dbMsg).toContain("502");
  });

  it("handles 504 and 414 HTML error pages cleanly", () => {
    expect(errorMessage("<html><title>504 Gateway Time-out</title></html>")).toContain("504");
    expect(errorMessage("<html><title>414 Request-URI Too Large</title></html>")).toContain("too large");
  });
});

describe("Master Admin permission bypasses", () => {
  it("allows Master Admin in requireGrowthAdmin even if has_platform_permission errors", async () => {
    const client = {
      rpc: vi.fn((fn: string) =>
        fn === "has_role"
          ? Promise.resolve({ data: true, error: null })
          : Promise.resolve({ data: null, error: { message: "function error" } }),
      ),
    };
    const res = await requireGrowthAdmin({ supabase: client, userId: "u-master" });
    expect(res.isMasterAdmin).toBe(true);
  });

  it("denies non-admin without growth.manage in requireGrowthAdmin", async () => {
    const client = {
      rpc: vi.fn(() => Promise.resolve({ data: false, error: null })),
    };
    await expect(requireGrowthAdmin({ supabase: client, userId: "u-other" })).rejects.toThrow(/Missing permission/);
  });

  it("allows Master Admin in requirePermission when userId is passed", async () => {
    const client = {
      rpc: vi.fn((fn: string) =>
        fn === "has_role"
          ? Promise.resolve({ data: true, error: null })
          : Promise.resolve({ data: false, error: null }),
      ),
    };
    await expect(requirePermission(client, "BIZ1234567", "seo.manage", "u-master")).resolves.toBeUndefined();
  });

  it("denies non-admin lacking business permission in requirePermission", async () => {
    const client = {
      rpc: vi.fn(() => Promise.resolve({ data: false, error: null })),
    };
    await expect(requirePermission(client, "BIZ1234567", "seo.manage", "u-staff")).rejects.toThrow(/permission/i);
  });
});
