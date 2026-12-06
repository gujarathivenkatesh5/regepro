import { describe, expect, it } from "vitest";
import { batchInputErrors, parseBatchInput, splitContactRows } from "@/lib/bulk-qr/batch-input";

const base = { quantity: 10, source: "", notes: "", expiresAt: null };
describe("bulk QR batch input", () => {
  it("accepts valid campaign and batch names, trimmed", () => {
    const d = parseBatchInput({ ...base, campaign: "  Diwali  drive ", batch: " Hyderabad " });
    expect(d.campaign).toBe("Diwali drive"); expect(d.batch).toBe("Hyderabad");
  });
  it("rejects a whitespace-only campaign with a clear message", () => {
    expect(batchInputErrors({ ...base, campaign: "   ", batch: "B1" })["campaign"]).toMatch(/at least 2 characters/);
  });
  it("rejects a whitespace-only batch name", () => {
    expect(batchInputErrors({ ...base, campaign: "Camp", batch: "  x " })["batch"]).toMatch(/at least 2 characters/);
  });
  it("names the batch from the campaign when batch is omitted", () => {
    expect(parseBatchInput({ ...base, campaign: "Camp", batch: "   " }, new Date("2026-12-06T00:00:00Z")).batch).toBe("Camp 2026-12-06");
    expect(parseBatchInput({ ...base, campaign: "Camp" }, new Date("2026-12-06T00:00:00Z")).batch).toBe("Camp 2026-12-06");
  });
  it("server error is plain words, not raw validation JSON", () => {
    expect(() => parseBatchInput({ ...base, campaign: "", batch: "" })).toThrow(/^Campaign name must have/);
  });
});

describe("contact import rows", () => {
  it("separates empty, invalid and duplicate contacts with row numbers", () => {
    const r = splitContactRows([
      { name: "A", contact: "+91 98765 43210" }, { name: "B", contact: "" }, { name: "C", contact: "abc" }, { name: "D", contact: "+919876543210" },
    ], "whatsapp");
    expect(r.valid).toEqual([{ row: 2, name: "A", contact: "+919876543210" }]);
    expect(r.invalid).toEqual([{ row: 3, reason: "Contact is empty" }, { row: 4, reason: expect.stringMatching(/phone/) }, { row: 5, reason: "Duplicate contact in this file" }]);
  });
  it("validates email addresses for the email channel", () => {
    const r = splitContactRows([{ email: "a@b.co" }, { email: "nope" }], "email");
    expect(r.valid.length).toBe(1); expect(r.invalid[0]!.reason).toMatch(/email/);
  });
});
