import { describe, expect, it } from "vitest";
import { checkHrFile, downloadName, expiryState, hrFilePath } from "@/lib/hr-documents";
import { ALL_PERMISSIONS } from "@/lib/people-rules";

describe("HR documents", () => {
  it("accepts only allowed types up to 10 MB", () => {
    expect(checkHrFile({ size: 1000, type: "application/pdf" })).toBeNull();
    expect(checkHrFile({ size: 10 * 1024 * 1024 + 1, type: "application/pdf" })).toMatch(/10 MB/);
    expect(checkHrFile({ size: 1000, type: "application/x-msdownload" })).not.toBeNull();
    expect(checkHrFile({ size: 0, type: "image/png" })).not.toBeNull();
  });
  it("stores files in the business/staff folder without the original name", () => {
    expect(hrFilePath("123456", "abc-uuid", "application/pdf", "r4nd/../om")).toBe("123456/abc-uuid/r4ndom.pdf");
  });
  it("download names drop path characters", () => {
    expect(downloadName("../Aadhaar card.pdf", "x", "application/pdf")).toBe("..Aadhaar card.pdf");
    expect(downloadName("", "Offer letter!", "application/pdf")).toBe("Offer letter.pdf");
  });
  it("expiry: expired, expiring within 30 days, valid", () => {
    expect(expiryState("2026-11-22", "2026-11-23")).toBe("expired");
    expect(expiryState("2026-12-23", "2026-11-23")).toBe("expiring");
    expect(expiryState("2026-12-24", "2026-11-23")).toBe("valid");
    expect(expiryState(null, "2026-11-23")).toBe("none");
  });
  it("HR documents permission exists for roles", () => {
    expect(ALL_PERMISSIONS).toContain("documents.manage");
  });
});
