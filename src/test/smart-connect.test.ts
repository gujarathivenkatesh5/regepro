import { describe, expect, it } from "vitest";
import {
  activationProblem,
  buildNdefPayload,
  canEraseChip,
  canLockChip,
  canSoftLockChip,
  canUnlockChip,
  canWriteChip,
  chipDisplayStatus,
  decodeNdefRecords,
  destinationFor,
  detectMobileNfcSupport,
  liveState,
  normaliseSmartCode,
  scanSummary,
  smartLink,
  type ActivationDraft,
  validQuantity,
  validMoney,
  matchingCodes,
  externalEncodingProblem,
} from "@/lib/smart-connect";

const draft = (p: Partial<ActivationDraft> = {}): ActivationDraft => ({
  destination_kind: "review",
  business_id: "123456",
  landing_slug: "",
  staff_id: null,
  custom_url: "",
  activate_at: null,
  expires_at: null,
  ...p,
});

describe("smart codes", () => {
  it("accepts only 8-character codes without look-alike letters", () => {
    expect(normaliseSmartCode("ab3k9qw2")).toBe("AB3K9QW2");
    expect(normaliseSmartCode("AB3K9QW0")).toBeNull();
    expect(normaliseSmartCode("ABCDEFGI")).toBeNull();
  });

  it("prints the same permanent link whatever the destination is", () => {
    expect(smartLink("https://example.com/", "AB3K9QW2")).toBe("https://example.com/s/AB3K9QW2");
    expect(smartLink("https://example.com", "AB3K9QW2", "nfc")).toBe("https://example.com/s/AB3K9QW2?via=nfc");
  });

  it("cannot activate without a destination and business", () => {
    expect(activationProblem(draft({ destination_kind: "none" }))).toMatch(/destination/);
    expect(activationProblem(draft({ business_id: null }))).toMatch(/business/);
    expect(activationProblem(draft())).toBeNull();
  });

  it("custom links must be https and expiry after start", () => {
    expect(activationProblem(draft({ destination_kind: "custom", business_id: null, custom_url: "http://x.com" }))).toMatch(/https/);
    expect(activationProblem(draft({ destination_kind: "custom", business_id: null, custom_url: "https://x.com" }))).toBeNull();
    expect(activationProblem(draft({ activate_at: "2026-12-02T00:00:00Z", expires_at: "2026-12-01T00:00:00Z" }))).toMatch(/expiry/);
  });

  it("an active code follows its latest destination", () => {
    const t = { destination_kind: "review", business_id: "123456", landing_slug: null, staff_code: null, custom_url: null };
    expect(destinationFor("AB3K9QW2", t)).toBe("/r/123456?src=sc-ab3k9qw2");
    expect(destinationFor("AB3K9QW2", { ...t, destination_kind: "landing", landing_slug: "offer" })).toBe("/p/123456/offer?src=sc-ab3k9qw2");
    expect(destinationFor("AB3K9QW2", { ...t, destination_kind: "card" })).toBe("/card/123456?src=sc-ab3k9qw2");
    expect(destinationFor("AB3K9QW2", { ...t, destination_kind: "appreciation", staff_code: "STF1" })).toBe("/appreciate/STF1?src=sc-ab3k9qw2");
    expect(destinationFor("AB3K9QW2", { ...t, destination_kind: "custom", custom_url: "javascript:alert(1)" })).toBeNull();
  });

  it("printed codes stay off until activated, and respect schedule and expiry", () => {
    const now = new Date("2026-12-01T12:00:00Z");
    expect(liveState("inactive", null, null, now)).toBe("inactive");
    expect(liveState("active", "2026-12-02T00:00:00Z", null, now)).toBe("scheduled");
    expect(liveState("active", null, "2026-12-01T00:00:00Z", now)).toBe("expired");
    expect(liveState("lost", null, null, now)).toBe("disabled");
    expect(liveState("active", null, null, now)).toBe("active");
  });
});

describe("NFC chips", () => {
  it("allows readback on locked chips but refuses a write or another lock", () => {
    expect(externalEncodingProblem("verify", "locked", true, "https://example.com/s/AB3K9QW2")).toBeNull();
    expect(externalEncodingProblem("write", "locked", true, "https://example.com")).not.toBeNull();
    expect(externalEncodingProblem("lock", "locked", true, "")).not.toBeNull();
  });
  it("allows a failed external write to be recorded without inventing a readback URL", () => {
    expect(externalEncodingProblem("write", "pending", false, "")).toBeNull();
    expect(externalEncodingProblem("write", "pending", true, "")).not.toBeNull();
    expect(externalEncodingProblem("lock", "encoded", true, "")).not.toBeNull();
  });
  it("locked chips cannot be rewritten and only verified chips can be locked", () => {
    expect(canWriteChip({ status: "locked" })).toBe(false);
    expect(canWriteChip({ status: "verified" })).toBe(true);
    expect(canLockChip({ status: "encoded" })).toBe(false);
    expect(canLockChip({ status: "verified" })).toBe(true);
  });

  it("shows unassigned and rewritable labels", () => {
    expect(chipDisplayStatus({ status: "verified", writable: true, business_id: null })).toEqual(["Verified", "Unassigned", "Rewritable"]);
    expect(chipDisplayStatus({ status: "locked", writable: false, business_id: "123456" })).toEqual(["Locked"]);
  });

  it("counts NFC link visits separately from QR scans and never as taps", () => {
    expect(scanSummary([{ via: "qr", resolved: true }, { via: "nfc", resolved: true }, { via: "nfc", resolved: false }])).toEqual({ qrVisits: 1, nfcVisits: 1, unresolved: 1 });
  });

  it("classifies mobile Web NFC support and decodes NDEF records cleanly", () => {
    expect(detectMobileNfcSupport({ hasNdefReader: true, isSecureContext: true, userAgent: "Android Chrome" }).supported).toBe(true);
    expect(detectMobileNfcSupport({ hasNdefReader: false, isSecureContext: false, userAgent: "Android Chrome" }).reason).toBe("insecure_context");
    expect(detectMobileNfcSupport({ hasNdefReader: false, isSecureContext: true, userAgent: "Mozilla/5.0 (iPhone)" }).reason).toBe("ios_restricted");
    expect(detectMobileNfcSupport({ hasNdefReader: false, isSecureContext: true, userAgent: "Macintosh" }).reason).toBe("unsupported_browser");
    const dv = new DataView(new TextEncoder().encode("https://reviewgeniepro.in/s/AB3K9QW2").buffer);
    expect(decodeNdefRecords([{ recordType: "url", data: dv }])).toEqual([
      { type: "url", value: "https://reviewgeniepro.in/s/AB3K9QW2" },
    ]);
  });

  it("supports erase, soft lock, unlock, and multi-payload NDEF builders while respecting permanent hardware locks", () => {
    expect(canSoftLockChip({ status: "verified", writable: true })).toBe(true);
    expect(canUnlockChip({ status: "verified", writable: false })).toBe(true);
    expect(canUnlockChip({ status: "locked", writable: false })).toBe(false);
    expect(canEraseChip({ status: "encoded", writable: true })).toBe(true);
    expect(canEraseChip({ status: "encoded", writable: false })).toBe(false);
    expect(canEraseChip({ status: "locked", writable: false })).toBe(false);
    expect(externalEncodingProblem("erase", "encoded", true, "")).toBeNull();
    expect(externalEncodingProblem("unlock", "locked", true, "")).toMatch(/permanently hardware-locked/i);
    expect(buildNdefPayload({ kind: "text", value: "Hello NFC" })).toEqual([{ recordType: "text", data: "Hello NFC" }]);
    expect(buildNdefPayload({ kind: "phone", value: "+91 98765 43210" })).toEqual([{ recordType: "url", data: "tel:+919876543210" }]);
    expect(buildNdefPayload({ kind: "whatsapp", value: "919876543210", label: "Hi" })).toEqual([{ recordType: "url", data: "https://wa.me/919876543210?text=Hi" }]);
    expect(buildNdefPayload({ kind: "vcard", value: "", name: "Asha", phone: "+919876543210" })[0]?.mediaType).toBe("text/vcard");
  });
});

import { actionsForView, chunk, lifecycleWarnings, needsTypedConfirm, sumPreviews, type CodePreview } from "@/lib/smart-connect";

const P = (o: Partial<CodePreview>): CodePreview => ({ total: 0, printed: 0, assigned: 0, active: 0, with_visits: 0, nfc_linked: 0, archived: 0, deleted: 0, retired: 0, batches: 0, ...o });

describe("QR inventory lifecycle", () => {
  it("searches all matching records beyond the former 500-code ceiling", () => {
    const codes = Array.from({ length: 1201 }, (_, i) => ({ code: `CODE${i}`, label: i === 1200 ? "Window sticker" : "Table", campaign: "November" }));
    expect(matchingCodes(codes, " window ")).toEqual([codes[1200]]);
    expect(matchingCodes(codes, "november")).toHaveLength(1201);
  });
  it("requires a promotional offer code before activation", () => {
    expect(activationProblem(draft({ destination_kind: "offer", landing_slug: "" }))).not.toBeNull();
    expect(activationProblem(draft({ destination_kind: "offer", landing_slug: "NOV26" }))).toBeNull();
  });
  it("rejects invalid chunk sizes instead of looping forever", () => {
    expect(() => chunk([1], 0)).toThrow("Invalid chunk size");
  });
  it("only offers remove-forever from Deleted items, and nothing for retired codes", () => {
    expect(actionsForView("active")).not.toContain("purge");
    expect(actionsForView("archived")).not.toContain("purge");
    expect(actionsForView("deleted")).toContain("purge");
    expect(actionsForView("retired")).toEqual([]);
  });
  it("asks for typed confirmation before retiring or removing forever", () => {
    expect(needsTypedConfirm("retire")).toBe(true);
    expect(needsTypedConfirm("purge")).toBe(true);
    expect(needsTypedConfirm("archive")).toBe(false);
  });
  it("warns about printed, active and scanned codes before removing them", () => {
    const w = lifecycleWarnings("soft_delete", P({ total: 5, printed: 2, active: 1, with_visits: 3 }));
    expect(w).toHaveLength(3);
    expect(w[0]).toContain("2 already printed");
    expect(lifecycleWarnings("restore", P({ printed: 2 }))).toEqual([]);
    expect(lifecycleWarnings("purge", P({ nfc_linked: 1 })).join()).toContain("NFC");
  });
  it("splits big selections into steps of at most 500 and adds previews up", () => {
    expect(chunk(Array.from({ length: 1201 }, (_, i) => i), 500).map((c) => c.length)).toEqual([500, 500, 201]);
    expect(sumPreviews([P({ total: 500, printed: 3 }), P({ total: 20, printed: 1 })])).toMatchObject({ total: 520, printed: 4 });
  });
});

describe("Smart Connect input limits", () => {
  it("requires whole QR batch quantities between 1 and 1000", () => {
    expect(validQuantity(1000, 1000)).toBe(true);
    expect(validQuantity(1001, 1000)).toBe(false);
    expect(validQuantity(1.5, 1000)).toBe(false);
    expect(validQuantity(0, 1000)).toBe(false);
  });
  it("requires whole NFC registration quantities between 1 and 200", () => {
    expect(validQuantity(200, 200)).toBe(true);
    expect(validQuantity(201, 200)).toBe(false);
  });
  it("requires order quantities between 1 and 100000", () => {
    expect(validQuantity(100000, 100000)).toBe(true);
    expect(validQuantity(100001, 100000)).toBe(false);
  });
  it("rejects blank, negative and infinite prices rather than silently making them free", () => {
    expect(validMoney("99.50")).toBe(true);
    expect(validMoney("0")).toBe(true);
    expect(validMoney("")).toBe(false);
    expect(validMoney("-1")).toBe(false);
    expect(validMoney("Infinity")).toBe(false);
    expect(validMoney("100000000")).toBe(false);
  });
});

import { batchDeleteOptions, batchResultMessage } from "@/lib/smart-connect";
describe("batch deletion", () => {
  it("an empty batch can always be deleted on its own", () => {
    expect(batchDeleteOptions(0, 0)).toEqual({ batchOnly: true, withUnclaimed: false, blockedReason: "" });
    expect(batchResultMessage({ result: "deleted", codesKept: 0, recordRemoved: true })).toBe("Batch deleted successfully.");
  });
  it("live or assigned codes block deleting the codes with the batch, but not deleting the batch only", () => {
    const o = batchDeleteOptions(5, 2);
    expect(o.batchOnly).toBe(true);
    expect(o.withUnclaimed).toBe(false);
    expect(o.blockedReason).toContain("2 QR codes are active or assigned");
  });
  it("unclaimed codes may be deleted together with the batch", () => {
    expect(batchDeleteOptions(4, 0).withUnclaimed).toBe(true);
    expect(batchResultMessage({ result: "deleted", codesDeleted: 4 })).toContain("4 unclaimed QR codes moved to Deleted QR Codes");
  });
  it("archive messages are batch-level", () => {
    expect(batchResultMessage({ result: "archived" })).toBe("Batch archived successfully.");
  });
});

describe("batch pause and resume messages", () => {
  it("reports how many codes a pause switched off and a resume switched back on", () => {
    expect(batchResultMessage({ result: "paused", codesChanged: 3 })).toBe("Batch paused. 3 live QR codes were switched off.");
    expect(batchResultMessage({ result: "resumed", codesChanged: 1 })).toBe("Batch resumed. 1 QR code was switched back on.");
    expect(batchResultMessage({ result: "edited" })).toBe("Batch updated successfully.");
  });
});
