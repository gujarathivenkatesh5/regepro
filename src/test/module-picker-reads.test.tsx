import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useProducts, useStaffNames, useStaffOptions } from "@/components/ops/common";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: { from: mocks.from } }));
afterEach(() => { cleanup(); mocks.from.mockReset(); });

function wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>;
}
function capped(rows: Record<string, unknown>[]) {
  const offsets: number[] = [];
  const filters: unknown[][] = [];
  mocks.from.mockImplementation(() => {
    const chain: Record<string, unknown> = {};
    for (const key of ["select", "order"]) chain[key] = () => chain;
    chain["eq"] = (...args: unknown[]) => { filters.push(args); return chain; };
    chain["range"] = (from: number) => {
      offsets.push(from);
      return Promise.resolve({ data: rows.slice(from, from + 137), error: null });
    };
    return chain;
  });
  return { offsets, filters };
}

describe("shared module picker reads", () => {
  it("includes products beyond 3,000 without dropping the business filter", async () => {
    const records = Array.from({ length: 3101 }, (_, i) => ({ id: String(i), name: `Product ${i}` }));
    const calls = capped(records);
    const { result } = renderHook(() => useProducts("SHOP_A"), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(3101));
    expect(result.current.data?.at(-1)?.id).toBe("3100");
    expect(calls.offsets.at(-1)).toBe(3101);
    expect(calls.filters.filter(([key]) => key === "business_id").every(([, value]) => value === "SHOP_A")).toBe(true);
  });
  it("loads staff after the API cap while excluding retired staff from choices", async () => {
    const records = Array.from({ length: 1101 }, (_, i) => ({ id: String(i), full_name: `Staff ${i}`, status: i === 0 ? "revoked" : "active", deleted_at: null, archived_at: null }));
    capped(records);
    const { result } = renderHook(() => useStaffOptions("SHOP_A"), { wrapper });
    await waitFor(() => expect(result.current.data).toHaveLength(1100));
    expect(result.current.data?.at(-1)?.id).toBe("1100");
    expect(result.current.data?.some((s) => s.id === "0")).toBe(false);
  });
  it("keeps retired staff names available for historical records", async () => {
    capped([{ id: "retired", full_name: "Former staff", status: "revoked", deleted_at: null, archived_at: null }]);
    const { result } = renderHook(() => useStaffNames("SHOP_A"), { wrapper });
    await waitFor(() => expect(result.current("retired")).toBe("Former staff"));
  });
});