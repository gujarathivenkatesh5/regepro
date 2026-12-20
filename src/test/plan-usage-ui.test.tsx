import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlanUsageCard } from "@/components/plans/PlanUsageCard";
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: mocks.rpc } }));
const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><PlanUsageCard businessId="TEST" /></QueryClientProvider>);
beforeEach(() => mocks.rpc.mockReset());
afterEach(cleanup);
describe("plan usage reads", () => {
  it("shows failed usage reads and retries rather than hiding the card", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "Unavailable" } });
    mount();
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("No allowance can be confirmed"));
    fireEvent.click(screen.getByRole("button", { name: "Retry plan usage" }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(2));
  });
  it("shows actual remaining allowance from the returned usage", async () => {
    mocks.rpc.mockResolvedValue({ data: { plan_name: "Test plan", is_custom: false, expires_at: null, usage: { staff: 4 }, limits: { staff: 10 }, features: {}, overrides: [] }, error: null });
    mount();
    await waitFor(() => expect(screen.getByText("6 remaining · 40% used")).toBeTruthy());
    expect(mocks.rpc).toHaveBeenCalledWith("business_entitlements", { _business_id: "TEST" });
  });
});