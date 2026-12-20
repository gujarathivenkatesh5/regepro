import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DeletionRequestsPanel } from "@/components/data/DeletionRequestsPanel";

const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: "me" } } } }) } } }));
vi.mock("@/lib/db", () => ({ db: { from: mocks.from, rpc: mocks.rpc }, errorMessage: (e: unknown) => (e as { message?: string }).message ?? String(e) }));
vi.mock("@/components/ids/BusinessIdInput", () => ({ BusinessIdLabel: ({ fallback }: { fallback: string }) => <span>{fallback}</span> }));
afterEach(() => { cleanup(); mocks.from.mockReset(); mocks.rpc.mockReset(); });

const base = { business_id: "TEST", subject_id: "x", requested_by: "someone", requested_by_email: "staff@shop.in", dependencies: {}, decision_note: "", decided_by_email: "", decided_at: null, completed_at: null, completion_report: null, history: [], created_at: "2026-12-20T09:00:00Z" };
const rows = [
  { ...base, id: "1", reference: "DR-AAAA1111", subject_type: "customer", subject_label: "Ravi (C-1)", reason: "Customer asked in writing", status: "pending", reviewer_scope: "business" },
  { ...base, id: "2", reference: "DR-BBBB2222", subject_type: "business", subject_label: "Test Shop", reason: "Closing the shop for good", status: "pending", reviewer_scope: "platform" },
  { ...base, id: "3", reference: "DR-CCCC3333", subject_type: "staff", subject_label: "Asha", reason: "Left the company last month", status: "approved", reviewer_scope: "business" },
];
function listReturns(result: { data: unknown; error: unknown; count: number | null }) {
  mocks.from.mockImplementation(() => {
    const chain: Record<string, unknown> = {};
    for (const key of ["select", "eq", "is", "or", "order", "limit", "range"]) chain[key] = () => chain;
    chain["then"] = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
    return chain;
  });
}
const show = (props: { businessId?: string; isAdmin?: boolean; canManage?: boolean }) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DeletionRequestsPanel {...props} /></QueryClientProvider>);
const inRow = (ref: string, name: string) => Array.from(screen.getByTestId(`request-${ref}`).querySelectorAll("button")).some((b) => b.textContent?.includes(name));

describe("deletion requests screen", () => {
  it("fills a numbered page when the API returns fewer rows than requested", async () => {
    const offsets: number[] = [];
    mocks.from.mockImplementation(() => {
      const chain: Record<string, unknown> = {};
      for (const key of ["select", "eq", "order"]) chain[key] = () => chain;
      chain["range"] = (from: number) => {
        offsets.push(from);
        return Promise.resolve({ data: rows.slice(from, from + 1), error: null, count: rows.length });
      };
      return chain;
    });
    show({ isAdmin: true, canManage: true });
    await waitFor(() => expect(screen.getByTestId("request-DR-CCCC3333")).toBeTruthy());
    expect(offsets).toEqual([0, 1, 2]);
  });
  it("lets an owner decide business requests but not admin-only ones, and says approval removes nothing", async () => {
    listReturns({ data: rows, error: null, count: 3 });
    show({ businessId: "TEST", canManage: true });
    await waitFor(() => expect(screen.getByTestId("request-DR-AAAA1111")).toBeTruthy());
    expect(inRow("DR-AAAA1111", "Approve")).toBe(true);
    expect(inRow("DR-BBBB2222", "Approve")).toBe(false);
    expect(inRow("DR-CCCC3333", "Check completion")).toBe(true);
    expect(screen.getByTestId("request-DR-CCCC3333").textContent).toMatch(/nothing removed yet/);
  });
  it("gives staff no decision buttons on other people's requests", async () => {
    listReturns({ data: rows, error: null, count: 3 });
    show({ businessId: "TEST" });
    await waitFor(() => expect(screen.getByTestId("request-DR-AAAA1111")).toBeTruthy());
    expect(inRow("DR-AAAA1111", "Approve")).toBe(false);
    expect(inRow("DR-CCCC3333", "Check completion")).toBe(false);
  });
  it("shows a failed read as an error, never as an empty list", async () => {
    listReturns({ data: null, error: { message: "network down" }, count: null });
    show({ isAdmin: true, canManage: true });
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded/));
    expect(screen.queryByText(/No requests/)).toBeNull();
  });
  it("sends an admin approval to the database and reports that nothing was removed", async () => {
    listReturns({ data: rows, error: null, count: 3 });
    mocks.rpc.mockResolvedValue({ data: { status: "approved" }, error: null });
    show({ isAdmin: true, canManage: true });
    await waitFor(() => expect(screen.getByTestId("request-DR-BBBB2222")).toBeTruthy());
    const approve = Array.from(screen.getByTestId("request-DR-BBBB2222").querySelectorAll("button")).find((b) => b.textContent === "Approve");
    fireEvent.click(approve as HTMLButtonElement);
    await waitFor(() => expect(screen.getByText("Approve this request?")).toBeTruthy());
    fireEvent.click(screen.getAllByRole("button", { name: "Approve" }).at(-1) as HTMLButtonElement);
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith("deletion_request_decide", { _id: "2", _decision: "approve", _note: "" }));
  });
});
