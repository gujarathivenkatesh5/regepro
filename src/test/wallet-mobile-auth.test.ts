import { describe, expect, it } from "vitest";
import {
  formatMobileFromLoginEmail,
  isValidWalletMobile,
  mobileLoginEmail,
  mobileLookupVariants,
  normalizeMobile,
  normalizeMobileWithDialCode,
} from "@/lib/account-rules";

describe("wallet mobile number helpers", () => {
  it("normalizes Indian mobiles consistently across normalizeMobile and dial code helpers", () => {
    expect(normalizeMobile("9876543210")).toBe("919876543210");
    expect(normalizeMobile("098765 43210")).toBe("919876543210");
    expect(normalizeMobile("+91 98765-43210")).toBe("919876543210");
    expect(normalizeMobile("00919876543210")).toBe("919876543210");
    expect(normalizeMobile("00447911123456")).toBe("447911123456");
    expect(normalizeMobileWithDialCode("9876543210", "91")).toBe("919876543210");
    expect(normalizeMobileWithDialCode("098765 43210", "91")).toBe("919876543210");
    expect(normalizeMobileWithDialCode("+91 98765-43210", "91")).toBe("919876543210");
    expect(normalizeMobileWithDialCode("00919876543210", "91")).toBe("919876543210");
  });

  it("produces safe lookup variants for legacy Indian and international formats", () => {
    expect(mobileLookupVariants("+91 98765 43210")).toEqual([
      "919876543210",
      "+919876543210",
      "9876543210",
      "09876543210",
    ]);
    expect(mobileLookupVariants("00447911123456")).toEqual([
      "447911123456",
      "+447911123456",
    ]);
  });

  it("normalizes international numbers using selected dial code or typed + prefix", () => {
    expect(normalizeMobileWithDialCode("4155551234", "1")).toBe("14155551234");
    expect(normalizeMobileWithDialCode("07911123456", "44")).toBe("447911123456");
    expect(normalizeMobileWithDialCode("501234567", "971")).toBe("971501234567");
    expect(normalizeMobileWithDialCode("+44 7911 123456", "91")).toBe("447911123456");
    expect(normalizeMobileWithDialCode("006581234567", "91")).toBe("6581234567");
    expect(normalizeMobileWithDialCode("6581234567", "65")).toBe("6581234567");
    expect(normalizeMobileWithDialCode("13800138000", "86")).toBe("8613800138000");
  });

  it("validates Indian and international normalized wallet numbers", () => {
    expect(isValidWalletMobile("919876543210")).toBe(true);
    expect(isValidWalletMobile("911234567890")).toBe(false);
    expect(isValidWalletMobile("14155551234")).toBe(true);
    expect(isValidWalletMobile("447911123456")).toBe(true);
    expect(isValidWalletMobile("971501234567")).toBe(true);
    expect(isValidWalletMobile("12345")).toBe(false);
    expect(isValidWalletMobile("1234567890123456")).toBe(false);
  });

  it("formats internal mobile login emails for customer display only", () => {
    expect(formatMobileFromLoginEmail(mobileLoginEmail("9876543210"))).toBe("+91 98765 43210");
    expect(formatMobileFromLoginEmail("m447911123456@mobile.reviewgeniepro.invalid")).toBe("+447911123456");
    expect(formatMobileFromLoginEmail("customer@example.com")).toBeNull();
    expect(formatMobileFromLoginEmail("m123@mobile.reviewgeniepro.invalid")).toBeNull();
  });
});
