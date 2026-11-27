import { describe, expect, it, vi } from "vitest";
import { saveKeyThenDiscover } from "@/lib/ai-key-save.server";

describe("AI credential persistence is separate from connection testing", () => {
  it.each(["Provider error 429", "Provider request timed out", "Model catalogue could not be saved"])("keeps the saved inactive key when discovery fails: %s", async (message) => {
    const calls: string[] = [];
    const result = await saveKeyThenDiscover(async () => { calls.push("saved"); return { id: "key-1", active: false, last_test_ok: null }; }, async () => { calls.push("discovery"); throw new Error(message); });
    expect(calls).toEqual(["saved", "discovery"]);
    expect(result.saved).toEqual({ id: "key-1", active: false, last_test_ok: null });
    expect(result.discovery).toEqual({ ok: false, error: message });
  });
  it("never discovers or claims success when persistence fails", async () => {
    const discover = vi.fn();
    await expect(saveKeyThenDiscover(async () => { throw new Error("Save failed"); }, discover)).rejects.toThrow("Save failed");
    expect(discover).not.toHaveBeenCalled();
  });
  it("discovery success never activates or verifies a saved key", async () => {
    const result = await saveKeyThenDiscover(async () => ({ active: false, last_test_ok: null }), async () => ({ ok: true, error: "" }));
    expect(result.saved.active).toBe(false);
    expect(result.saved.last_test_ok).toBeNull();
  });
});