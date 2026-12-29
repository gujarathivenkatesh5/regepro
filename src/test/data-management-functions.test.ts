import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), storageFrom: vi.fn(), rpc: vi.fn(), remove: vi.fn(), list: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ createServerFn: () => {
  const chain = { middleware: () => chain, inputValidator: () => chain, handler: (fn: unknown) => fn };
  return chain;
} }));
vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: { from: mocks.from, storage: { from: mocks.storageFrom } } }));
import { forcePurgeBusiness } from "@/lib/data-management.functions";
import { purgeBusiness } from "@/lib/admin.functions";
type Result = { verified: boolean; hrAndReceiptCleanupVerified: boolean; designAssetsCleanupVerified: boolean; designAssetsRemoved: number; designAssetsLeft: number; filesRemoved: number; filesLeft: number };
type Handler = (args: { data: { businessId: string; confirm: string; reason: string }; context: { userId: string; supabase: { rpc: typeof mocks.rpc } } }) => Promise<Result>;
const args = () => ({ data: { businessId: "TEST01", confirm: "TEST01", reason: "Requested closure" }, context: { userId: "admin", supabase: { rpc: mocks.rpc } } });
function response(value: unknown) {
  let sliceRange: [number, number] | null = null;
  const chain: Record<string, unknown> = {};
  for (const key of ["select", "eq", "order"]) chain[key] = () => chain;
  chain["range"] = (from: number, to: number) => {
    sliceRange = [from, to];
    return chain;
  };
  chain["then"] = (resolve: (v: unknown) => unknown) => {
    if (sliceRange && value && typeof value === "object" && "data" in value && Array.isArray((value as { data: unknown }).data)) {
      const v = value as { data: unknown[]; error: unknown; count?: number };
      return Promise.resolve({ ...v, data: v.data.slice(sliceRange[0], sliceRange[1] + 1) }).then(resolve);
    }
    return Promise.resolve(value).then(resolve);
  };
  return chain;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.from.mockImplementation((table: string) => response(table === "staff_documents" ? { data: [{ file_path: "TEST01/staff/file" }], error: null, count: 1 } : { data: [], error: null, count: 0 }));
  mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "has_role" ? true : { reference: "REF" }, error: null }));
  mocks.remove.mockResolvedValue({ data: [], error: null });
  mocks.list.mockResolvedValue({ data: [], error: null });
  mocks.storageFrom.mockReturnValue({ list: mocks.list, remove: mocks.remove });
});
describe.each([["force", forcePurgeBusiness], ["recovery", purgeBusiness]])("%s deletion reporting", (_name, fn) => {
  const run = fn as unknown as Handler;
  it("refuses deletion when the file inventory is incomplete", async () => {
    mocks.from.mockReturnValue(response({ data: [{ file_path: "TEST01/one" }], count: 2, error: null }));
    await expect(run(args())).rejects.toThrow("Nothing was removed");
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("does not verify an unsuccessful database count", async () => {
    mocks.from.mockImplementation((table: string) => response(table === "staff_documents" ? { data: [], count: 0, error: null } : { data: [], count: null, error: { message: "Unavailable" } }));
    expect((await run(args())).verified).toBe(false);
  });
  it("reports failed receipt removals as files left, not files removed", async () => {
    mocks.storageFrom.mockImplementation((bucket: string) =>
      bucket === "finance-receipts"
        ? { list: async () => ({ data: [{ name: "receipt", id: "r1" }], error: null }), remove: async () => ({ data: null, error: { message: "Failed" } }) }
        : { list: mocks.list, remove: mocks.remove },
    );
    const result = await run(args());
    expect(result.filesRemoved).toBe(1);
    expect(result.filesLeft).toBe(1);
    expect(result.hrAndReceiptCleanupVerified).toBe(false);
    expect(result.designAssetsCleanupVerified).toBe(true);
  });
  it("removes and verifies design-assets files, reporting failures accurately", async () => {
    const designRemove = vi.fn().mockResolvedValue({ data: [], error: null });
    mocks.storageFrom.mockImplementation((bucket: string) =>
      bucket === "design-assets"
        ? { list: async () => ({ data: [{ name: "poster.webp", id: "d1" }], error: null }), remove: designRemove }
        : { list: mocks.list, remove: mocks.remove },
    );
    const ok = await run(args());
    expect(designRemove).toHaveBeenCalledWith(["TEST01/poster.webp"]);
    expect(ok.designAssetsRemoved).toBe(1);
    expect(ok.designAssetsLeft).toBe(0);
    expect(ok.designAssetsCleanupVerified).toBe(true);

    mocks.storageFrom.mockImplementation((bucket: string) =>
      bucket === "design-assets"
        ? { list: async () => ({ data: null, error: { message: "Unavailable" } }), remove: mocks.remove }
        : { list: mocks.list, remove: mocks.remove },
    );
    expect((await run(args())).designAssetsCleanupVerified).toBe(false);
  });
  it("does not certify storage when its listing failed", async () => {
    mocks.list.mockResolvedValue({ data: null, error: { message: "Unavailable" } });
    const res = await run(args());
    expect(res.hrAndReceiptCleanupVerified).toBe(false);
    expect(res.designAssetsCleanupVerified).toBe(false);
  });
});