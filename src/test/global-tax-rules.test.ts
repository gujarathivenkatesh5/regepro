import { describe, expect, it } from "vitest";
import {
  calculateGlobalTax,
  convertCurrency,
  getTaxPreset,
  GLOBAL_TAX_PRESETS,
} from "@/lib/global-tax-rules";
import { capabilityProgress, WORLDWIDE_CAPABILITIES } from "@/lib/global-readiness";

describe("global tax & multi-currency rules", () => {
  it("splits India intra-state GST evenly into CGST + SGST and inter-state into IGST", () => {
    const inPreset = getTaxPreset("IN");
    const intra = calculateGlobalTax({
      amount: 1000,
      rate: 18,
      inclusive: false,
      preset: inPreset,
      interstate: false,
    });
    expect(intra.subtotal).toBe(1000);
    expect(intra.taxAmount).toBe(180);
    expect(intra.total).toBe(1180);
    expect(intra.lines).toEqual([
      { label: "CGST", rate: 9, amount: 90 },
      { label: "SGST", rate: 9, amount: 90 },
    ]);

    const inter = calculateGlobalTax({
      amount: 1000,
      rate: 18,
      inclusive: false,
      preset: inPreset,
      interstate: true,
    });
    expect(inter.lines).toEqual([{ label: "IGST", rate: 18, amount: 180 }]);
  });

  it("extracts UK VAT from tax-inclusive totals accurately", () => {
    const uk = getTaxPreset("GB");
    const res = calculateGlobalTax({ amount: 120, rate: 20, inclusive: true, preset: uk });
    expect(res.subtotal).toBe(100);
    expect(res.taxAmount).toBe(20);
    expect(res.total).toBe(120);
    expect(res.lines[0]?.label).toBe("VAT");
  });

  it("splits Canada HST into GST (5%) + PST/QST remainder", () => {
    const ca = getTaxPreset("CA");
    const res = calculateGlobalTax({ amount: 200, rate: 13, inclusive: false, preset: ca });
    expect(res.subtotal).toBe(200);
    expect(res.taxAmount).toBe(26);
    expect(res.total).toBe(226);
    expect(res.lines).toEqual([
      { label: "GST", rate: 5, amount: 10 },
      { label: "PST / QST", rate: 8, amount: 16 },
    ]);
  });

  it("zeros tax under B2B reverse charge and tax-free regimes", () => {
    const eu = getTaxPreset("EU");
    const rc = calculateGlobalTax({
      amount: 500,
      rate: 19,
      inclusive: true,
      preset: eu,
      reverseCharge: true,
    });
    expect(rc.subtotal).toBe(500);
    expect(rc.taxAmount).toBe(0);
    expect(rc.total).toBe(500);
    expect(rc.lines[0]?.label).toContain("Reverse charge");
    expect(getTaxPreset("DE").countryIso).toBe("EU");
    expect(GLOBAL_TAX_PRESETS.length).toBeGreaterThanOrEqual(15);
  });

  it("converts currencies using FX reference map and handles identity", () => {
    expect(convertCurrency(100, "USD", "USD")).toBe(100);
    expect(convertCurrency(100, "USD", "INR")).toBe(8450);
    expect(convertCurrency(8450, "INR", "USD")).toBe(100);
  });

  it("tracks worldwide capability counts cleanly", () => {
    const p = capabilityProgress();
    expect(p.total).toBe(WORLDWIDE_CAPABILITIES.length);
    expect(p.live + p.foundation + p.planned).toBe(p.total);
    expect(p.live).toBeGreaterThanOrEqual(2);
  });
});
