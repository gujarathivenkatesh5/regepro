import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SourceActionDialog } from "@/components/loyalty/SourceActionDialog";
import { SourceRulesDialog } from "@/components/loyalty/SourceRulesDialog";
import type { AccountProgram } from "@/lib/loyalty-accounts";
const mocks = vi.hoisted(() => ({ act: vi.fn(), save: vi.fn() }));
vi.mock("@/lib/loyalty-accounts.functions", () => ({ actLoyaltySource: mocks.act, saveLoyaltySourceRules: mocks.save }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/components/manage/shared", () => ({ SimpleSelect: ({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) => <label>{label}<select value={value} onChange={e => onChange(e.target.value)}>{options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label> }));
const program: AccountProgram = { id: "00000000-0000-0000-0000-000000000001", name: "Points", card_type: "points", description: "", reward: "Tea", color: "#5574FF", active: true, account_tiers: [], source_rules: { points_per_unit: 3, rewards: [{ title: "Tea", points: 100 }] } };
const mount = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{ui}</QueryClientProvider>);
beforeEach(() => { mocks.act.mockReset().mockResolvedValue({}); mocks.save.mockReset().mockResolvedValue({ saved: true }); });
afterEach(cleanup);
describe("native source loyalty controls", () => {
 it("sends the confirmed rules and integer minor amount, not the preview award", async () => {
  mount(<SourceActionDialog code="TESTCODE" program={program} currency="INR" action="purchase" onClose={vi.fn()} onSaved={async () => {}}/>);
  fireEvent.change(screen.getByLabelText("Purchase amount (INR)"), { target: { value: "4.50" } });
  fireEvent.change(screen.getByLabelText("Transaction reason"), { target: { value: "Paid purchase" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm loyalty transaction" }));
  await waitFor(() => expect(mocks.act).toHaveBeenCalledOnce());
  expect(mocks.act.mock.calls[0]?.[0]).toEqual({ data: { code: "TESTCODE", expectedRules: program.source_rules, action: "purchase", minor: 450, rewardIndex: null, reason: "Paid purchase", requestId: expect.any(String) } });
 });
 it("blocks a prepaid top-up below the configured minimum", () => {
  mount(<SourceActionDialog code="TESTCODE" program={{ ...program, card_type: "prepaid", source_rules: { min_top_up_minor: 1000, bonus_percent: 10 } }} currency="INR" action="top_up" onClose={vi.fn()} onSaved={async () => {}}/>);
  fireEvent.change(screen.getByLabelText("Paid top-up amount (INR)"), { target: { value: "9.99" } });
  fireEvent.change(screen.getByLabelText("Transaction reason"), { target: { value: "Paid top-up" } });
  expect((screen.getByRole("button", { name: "Confirm loyalty transaction" }) as HTMLButtonElement).disabled).toBe(true);
  expect(mocks.act).not.toHaveBeenCalled();
 });
 it("keeps the same request identity on a failed confirmation retry", async () => {
  mocks.act.mockRejectedValueOnce(new Error("Temporary service failure"));
  mount(<SourceActionDialog code="TESTCODE" program={program} currency="INR" action="reward" onClose={vi.fn()} onSaved={async () => {}}/>);
  fireEvent.change(screen.getByLabelText("Transaction reason"), { target: { value: "Customer chose tea" } });
  const confirm = screen.getByRole("button", { name: "Confirm loyalty transaction" });
  fireEvent.click(confirm);
  await waitFor(() => expect(mocks.act).toHaveBeenCalledTimes(1));
  await waitFor(() => expect((confirm as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(confirm);
  await waitFor(() => expect(mocks.act).toHaveBeenCalledTimes(2));
  expect(mocks.act.mock.calls[1]?.[0]).toEqual(mocks.act.mock.calls[0]?.[0]);
 });
 it("saves only validated source rules for the selected business and programme", async () => {
  mount(<SourceRulesDialog businessId="BIZTEST" program={program} currency="INR" onClose={vi.fn()} onSaved={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText("Points per INR 1 spent"), { target: { value: "4" } });
  fireEvent.click(screen.getByRole("button", { name: "Save loyalty rules" }));
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  expect(mocks.save.mock.calls[0]?.[0]).toEqual({ data: { businessId: "BIZTEST", programId: program.id, rules: { points_per_unit: 4, rewards: [{ title: "Tea", points: 100 }] } } });
 });
});
