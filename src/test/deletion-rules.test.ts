import { describe, expect, it } from "vitest";
import { confirmIdMatches, deletionVerified, purgeConfirmed, retentionDaysLeft, retentionDeadline, storageRemovalCounts, summariseDependencies } from "@/lib/deletion-rules";

describe("truthful deletion completion", () => {
  it("verifies deletion only with a successful exact zero count", () => {
    expect(deletionVerified({ count: 0, error: null })).toBe(true);
    expect(deletionVerified({ count: null, error: null })).toBe(false);
    expect(deletionVerified({ count: 0, error: { message: "Read failed" } })).toBe(false);
    expect(deletionVerified({ count: 1, error: null })).toBe(false);
  });
  it("does not report failed receipt removal as erased files", () => {
    expect(storageRemovalCounts(3, { message: "Removal failed" })).toEqual({ removed: 0, left: 3 });
    expect(storageRemovalCounts(3, null)).toEqual({ removed: 3, left: 0 });
  });
});

describe("deleted items retention", () => {
  it("keeps a deleted business for 30 days", () => {
    expect(retentionDeadline("2026-11-01T00:00:00Z").toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
  it("counts days left and stops at zero", () => {
    expect(retentionDaysLeft("2026-11-01T00:00:00Z", new Date("2026-11-21T00:00:00Z"))).toBe(10);
    expect(retentionDaysLeft("2026-11-01T00:00:00Z", new Date("2026-12-05T00:00:00Z"))).toBe(0);
  });
});

describe("permanent removal", () => {
  it("needs the exact business ID typed", () => {
    expect(purgeConfirmed("123456", "123456")).toBe(true);
    expect(purgeConfirmed("12345", "123456")).toBe(false);
    expect(purgeConfirmed("delete", "123456")).toBe(false);
  });
  it("flags money records and printed QR codes in the dependency report", () => {
    const s = summariseDependencies({ quotations: 2, qr_codes: 5, feedback: 0, staff: 3 });
    expect(s.financial.map((r) => r.key)).toEqual(["quotations"]);
    expect(s.printed.map((r) => r.key)).toEqual(["qr_codes"]);
    expect(s.total).toBe(10);
    expect(s.rows.some((r) => r.key === "feedback")).toBe(false);
  });
});

describe("confirmIdMatches", () => {
  it("accepts the exact alphanumeric ID with hyphens and underscores", () => {
    expect(confirmIdMatches("BUSINESS-A82K91", "BUSINESS-A82K91")).toBe(true);
    expect(confirmIdMatches(" AB_12-cd ", "AB_12-cd")).toBe(true);
  });
  it("is case-sensitive and keeps leading zeros", () => {
    expect(confirmIdMatches("business-a82k91", "BUSINESS-A82K91")).toBe(false);
    expect(confirmIdMatches("12345", "012345")).toBe(false);
    expect(confirmIdMatches("012345", "012345")).toBe(true);
  });
  it("rejects empty and partial input", () => {
    expect(confirmIdMatches("", "")).toBe(false);
    expect(confirmIdMatches("BUSINESS-A82K9", "BUSINESS-A82K91")).toBe(false);
  });
});

describe("protected loyalty records", () => {
  it("lists customer loyalty items that block permanent deletion and keeps zero rows in the full list", async () => {
    const { summariseDependencies } = await import("@/lib/deletion-rules");
    const s = summariseDependencies({ stamp_cards: 2, gift_cards: 1, loyalty_programs: 3, customers: 0 });
    expect(s.protectedRows.map((r) => r.key)).toEqual(["stamp_cards", "gift_cards"]);
    expect(s.all.find((r) => r.key === "customers")?.count).toBe(0);
  });
  it("does not block when only programmes exist", async () => {
    const { summariseDependencies } = await import("@/lib/deletion-rules");
    expect(summariseDependencies({ loyalty_programs: 3 }).protectedRows).toHaveLength(0);
  });
});
