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
type Result = { verified: boolean; hrAndReceiptCleanupVerified: boolean; filesRemoved: number; filesLeft: number };
type Handler = (args: { data: { businessId: string; confirm: string; reason: string }; context: { userId: string; supabase: { rpc: typeof mocks.rpc } } }) => Promise<Result>;
const args = () => ({ data: { businessId: "TEST", confirm: "TEST", reason: "Requested closure" }, context: { userId: "admin", supabase: { rpc: mocks.rpc } } });
function response(value: unknown) {
  const chain: Record<string, unknown> = {};
  for (const key of ["select", "eq"]) chain[key] = () => chain;
  chain["then"] = (resolve: (v: unknown) => unknown) => Promise.resolve(value).then(resolve);
  return chain;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.from.mockImplementation((table: string) => response(table === "staff_documents" ? { data: [{ file_path: "TEST/staff/file" }], error: null, count: 1 } : { data: [], error: null, count: 0 }));
  mocks.rpc.mockImplementation((name: string) => Promise.resolve({ data: name === "has_role" ? true : { reference: "REF" }, error: null }));
  mocks.remove.mockResolvedValue({ data: [], error: null });
  mocks.list.mockResolvedValue({ data: [], error: null });
  mocks.storageFrom.mockReturnValue({ list: mocks.list, remove: mocks.remove });
});
describe.each([["force", forcePurgeBusiness], ["recovery", purgeBusiness]])("%s deletion reporting", (_name, fn) => {
  const run = fn as unknown as Handler;
  it("refuses deletion when the file inventory is incomplete", async () => {
    mocks.from.mockReturnValue(response({ data: [{ file_path: "TEST/one" }], count: 2, error: null }));
    await expect(run(args())).rejects.toThrow("Nothing was removed");
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("does not verify an unsuccessful database count", async () => {
    mocks.from.mockImplementation((table: string) => response(table === "staff_documents" ? { data: [], count: 0, error: null } : { data: [], count: null, error: { message: "Unavailable" } }));
    expect((await run(args())).verified).toBe(false);
  });
  it("reports failed receipt removals as files left, not files removed", async () => {
    mocks.list.mockResolvedValue({ data: [{ name: "receipt" }], error: null });
    mocks.remove.mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({ data: null, error: { message: "Failed" } });
    const result = await run(args());
    expect(result.filesRemoved).toBe(1);
    expect(result.filesLeft).toBe(1);
    expect(result.hrAndReceiptCleanupVerified).toBe(false);
  });
  it("does not certify storage when its listing failed", async () => {
    mocks.list.mockResolvedValue({ data: null, error: { message: "Unavailable" } });
    expect((await run(args())).hrAndReceiptCleanupVerified).toBe(false);
  });
});