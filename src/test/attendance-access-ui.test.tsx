import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AttendanceTab } from "@/components/people/AttendanceTab";

const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: mocks.from } }));
vi.mock("@/components/people/AttendanceTerminals", () => ({ AttendanceTerminals: () => <div>Terminal controls</div> }));
afterEach(() => { cleanup(); mocks.from.mockReset(); });
describe("attendance-only terminal access", () => {
  it("opens terminal controls without requesting team attendance", () => {
    render(<QueryClientProvider client={new QueryClient()}><AttendanceTab businessId="TEST" timezone="Asia/Kolkata" perms={{ all: false, perms: ["attendance.terminals"] }} /></QueryClientProvider>);
    expect(screen.getByText("Terminal controls")).toBeTruthy();
    expect(mocks.from).not.toHaveBeenCalled();
    expect(screen.queryByText("Monthly summary")).toBeNull();
  });
  it("does not give unrelated staff team or terminal access", () => {
    render(<QueryClientProvider client={new QueryClient()}><AttendanceTab businessId="TEST" timezone="Asia/Kolkata" perms={{ all: false, perms: [] }} /></QueryClientProvider>);
    expect(screen.queryByText("Terminal controls")).toBeNull();
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it.each(["attendance.view", "attendance.approve"])("keeps the full attendance screen for %s", async (right) => {
    mocks.from.mockImplementation(() => {
      const chain: Record<string, unknown> = {};
      for (const key of ["select", "eq", "neq", "is", "gte", "lte", "order"]) chain[key] = () => chain;
      chain["then"] = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve);
      return chain;
    });
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><AttendanceTab businessId="TEST" timezone="Asia/Kolkata" perms={{ all: false, perms: [right] }} /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByText("Monthly summary")).toBeTruthy());
    expect(mocks.from).toHaveBeenCalledWith("attendance_records");
  });
  it("offers branch staff only their assigned terminal and location", async () => {
    const { AttendanceTerminals } = await vi.importActual<typeof import("@/components/people/AttendanceTerminals")>("@/components/people/AttendanceTerminals");
    mocks.from.mockImplementation((table: string) => {
      const data = table === "branches" ? [{ id: "A", name: "Location A" }, { id: "B", name: "Location B" }] : table === "attendance_terminals" ? ["A", "B"].map(id => ({ id, name: `Desk ${id}`, branch_id: id, is_active: true, archived_at: null, last_seen_at: null })) : [];
      const chain: Record<string, unknown> = {};
      for (const key of ["select", "eq", "is", "gte", "order", "limit"]) chain[key] = () => chain;
      chain["then"] = (resolve: (value: unknown) => unknown) => Promise.resolve({ data, error: null, count: 0 }).then(resolve);
      return chain;
    });
    render(<QueryClientProvider client={new QueryClient()}><AttendanceTerminals businessId="TEST" canManage branchId="A" /></QueryClientProvider>);
    await waitFor(() => expect(screen.getByText("Desk A")).toBeTruthy());
    expect(screen.queryByText("Desk B")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add terminal" }));
    expect(screen.getByRole("combobox", { name: "Location" }).textContent).toContain("Location A");
    expect(screen.queryByText("All locations")).toBeNull();
    expect(screen.queryByText("Location B")).toBeNull();
  });
});