import { describe, expect, it } from "vitest";
import { applyModePolicy, billingOwner, effectiveStoredMode, enabledModes, levelsForBusiness, modeBlockMessage, normalizePreferredMode, resolveHybridOrder, type ModePolicyRow } from "@/lib/ai-access-modes";

const allOn: ModePolicyRow[] = [];
describe("AI access modes", () => {
  it("a standalone business is only at the business level", () => {
    expect(levelsForBusiness([])).toEqual(["business"]);
    expect(levelsForBusiness(["agency", "group"])).toEqual(["business", "agency"]);
  });
  it("modes are on unless switched off", () => {
    expect(enabledModes(allOn, ["business"])).toEqual({ hybrid: true, byok: true, managed: true });
  });
  it("a parent agency's switch-off applies to its businesses but not to standalone ones", () => {
    const rows = [{ account_level: "agency", mode: "byok", enabled: false }];
    expect(enabledModes(rows, ["business", "agency"]).byok).toBe(false);
    expect(enabledModes(rows, ["business"]).byok).toBe(true);
  });
  it("a switched-off mode blocks with a message instead of switching to another mode", () => {
    const enabled = { hybrid: false, byok: true, managed: true };
    expect(modeBlockMessage("hybrid", enabled)).toMatch(/Hybrid AI is switched off/);
    expect(modeBlockMessage("byok", enabled)).toBeNull();
    expect(modeBlockMessage("platform", { hybrid: true, byok: true, managed: false })).toMatch(/Admin-Managed/);
  });
  it("no chosen mode with both permissions means Hybrid", () => {
    expect(effectiveStoredMode({ preferred_mode: null, allow_byok: true, allow_platform: true })).toBe("hybrid");
    expect(effectiveStoredMode({ preferred_mode: null, allow_byok: true, allow_platform: false })).toBe("byok");
    expect(effectiveStoredMode({ preferred_mode: null, allow_byok: false, allow_platform: true })).toBe("platform");
  });
  it("clears contradictory preferred_mode while keeping matching modes", () => {
    expect(normalizePreferredMode({ preferred_mode: "byok", allow_byok: false, allow_platform: true })).toBeNull();
    expect(normalizePreferredMode({ preferred_mode: "platform", allow_byok: true, allow_platform: false })).toBeNull();
    expect(normalizePreferredMode({ preferred_mode: "hybrid", allow_byok: true, allow_platform: false })).toBeNull();
    expect(normalizePreferredMode({ preferred_mode: "hybrid", allow_byok: true, allow_platform: true })).toBe("hybrid");
    expect(normalizePreferredMode({ preferred_mode: null, allow_byok: true, allow_platform: true })).toBeNull();
  });
  it("own keys are blocked only when both BYOK and Hybrid are off", () => {
    const a = { allow_byok: true, allow_platform: true };
    expect(applyModePolicy(a, { hybrid: false, byok: false, managed: true }).allow_byok).toBe(false);
    expect(applyModePolicy(a, { hybrid: true, byok: false, managed: true }).allow_byok).toBe(true);
    expect(applyModePolicy({ allow_byok: false, allow_platform: false }, { hybrid: true, byok: true, managed: true })).toEqual({ allow_byok: false, allow_platform: false });
  });
  it("own-key requests are billed to the business directly; managed ones to the platform", () => {
    expect(billingOwner("business", "123456")).toEqual({ billing_owner_type: "byok", billing_owner_id: "123456" });
    expect(billingOwner("platform", "123456")).toEqual({ billing_owner_type: "platform", billing_owner_id: null });
  });
  it("business hybrid order overrides the platform default", () => {
    expect(resolveHybridOrder(null, "managed_first")).toBe("managed_first");
    expect(resolveHybridOrder("own_first", "managed_first")).toBe("own_first");
    expect(resolveHybridOrder(undefined, undefined)).toBe("own_first");
  });
});
