import { describe, expect, it } from "vitest";
import {
  ALL_COUNTRY_OPTIONS,
  countryLocale,
  currencySymbol,
  dialCodeForCountry,
  formatInZone,
  formatMoneyIntl,
  formatPhoneForWhatsApp,
  isE164,
  localeForCurrency,
} from "@/lib/world-locale";

describe("world locale", () => {
  it("maps country names and ISO codes to currency, dial code and timezone", () => {
    expect(countryLocale("India").currency).toBe("INR");
    expect(countryLocale("AE").currency).toBe("AED");
    expect(countryLocale("united kingdom").currency).toBe("GBP");
    expect(countryLocale("Atlantis").currency).toBe("INR");
    expect(ALL_COUNTRY_OPTIONS.length).toBeGreaterThanOrEqual(45);
    expect(dialCodeForCountry("United States")).toBe("1");
    expect(dialCodeForCountry("United Arab Emirates")).toBe("971");
    expect(dialCodeForCountry("GB")).toBe("44");
    expect(formatPhoneForWhatsApp("415-555-0100", "United States")).toBe("14155550100");
    expect(formatPhoneForWhatsApp("+44 7700 900123", "United States")).toBe("447700900123");
    expect(currencySymbol("USD")).toBe("$");
    expect(currencySymbol("GBP")).toBe("£");
    expect(currencySymbol("EUR")).toBe("€");
  });
  it("formats amounts natively per currency", () => {
    expect(formatMoneyIntl(1234.5, "USD")).toBe("$1,234.50");
    expect(formatMoneyIntl(100000, "INR")).toContain("1,00,000");
    expect(localeForCurrency("eur")).toBe("de-DE");
    expect(formatMoneyIntl(5, "XXZ").replace(/\s/g, " ")).toBe("XXZ 5.00");
    expect(formatMoneyIntl(5, "bad code")).toBe("BAD CODE 5.00");
  });
  it("uses the business time zone", () => {
    const d = "2026-01-01T00:00:00Z";
    expect(formatInZone(d, "Asia/Kolkata", "en-GB")).toContain("05:30");
    expect(formatInZone(d, "Not/AZone", "en-GB")).toContain("00:00");
  });
  it("validates international phones", () => {
    expect(isE164("+91 98765 43210")).toBe(true);
    expect(isE164("+1 (415) 555-0100")).toBe(true);
    expect(isE164("9876543210")).toBe(false);
  });
});
