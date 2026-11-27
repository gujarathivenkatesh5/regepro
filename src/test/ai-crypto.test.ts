import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, usableKeys } from "@/lib/ai-crypto";

const S = "x".repeat(64);
describe("AI provider key encryption", () => {
  it("round-trips and never stores the plain key", async () => {
    const e = await encryptSecret("sk-test-1234567890ABCD", S);
    expect(e.ciphertext).not.toContain("sk-test");
    expect(e.last4).toBe("ABCD");
    expect(await decryptSecret(e.ciphertext, e.iv, S)).toBe("sk-test-1234567890ABCD");
  });
  it("fails with the wrong secret", async () => {
    const e = await encryptSecret("sk-abc", S);
    await expect(decryptSecret(e.ciphertext, e.iv, "y".repeat(64))).rejects.toThrow();
  });
  it("refuses a short secret", async () => {
    await expect(encryptSecret("sk-abc", "short")).rejects.toThrow();
  });
});

describe("key fallback order", () => {
  const k = (id: string, o: Partial<{ active: boolean; priority: number; monthly_limit: number | null; used_month: string; used_count: number; last_test_ok: boolean | null }>) =>
    ({ id, active: true, priority: 0, monthly_limit: null, used_month: "", used_count: 0, last_test_ok: true, ...o });
  it("skips off, failed and over-limit keys, then orders by priority", () => {
    const keys = [k("a", { priority: 2 }), k("b", { active: false }), k("c", { last_test_ok: false }), k("d", { monthly_limit: 10, used_month: "2026-11", used_count: 10 }), k("e", { priority: 1 }), k("f", { monthly_limit: 10, used_month: "2026-10", used_count: 10, priority: 3 })];
    expect(usableKeys(keys, "2026-11").map((x) => x.id)).toEqual(["e", "a", "f"]);
  });
  it("never routes an untested saved credential", () => {
    expect(usableKeys([k("untested", { last_test_ok: null })], "2026-11")).toEqual([]);
  });
});
