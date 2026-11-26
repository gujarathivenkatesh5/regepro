import { describe, expect, it } from "vitest";
import { buildPriceList, canConvertToInvoice, canCustomerDecide, discountAmount, findPrice, type PriceItem } from "@/lib/quote-rules";
import { quoteTotals } from "@/lib/crm-rules";

const item = (o: Partial<PriceItem>): PriceItem => ({ name: "X", description: "", price: 100, unit: "", tax: null, productId: null, source: "menu", ...o });

describe("price list", () => {
  it("keeps the first source per name and drops blanks", () => {
    const l = buildPriceList([[item({ name: "Facial", price: 800, source: "product", unit: "session", tax: 18 })], [item({ name: "facial ", price: 500 }), item({ name: " " })]]);
    expect(l).toHaveLength(1); expect(l[0]?.price).toBe(800); expect(l[0]?.unit).toBe("session");
    expect(findPrice(l, "FACIAL")?.price).toBe(800);
  });
});

describe("quote maths", () => {
  it("percentage discount, then tax on the discounted amount", () => {
    const items = [{ name: "A", qty: 2, price: 500, tax: 18 }];
    const d = discountAmount(1000, "percent", 10);
    expect(d).toBe(100);
    expect(quoteTotals(items, d)).toMatchObject({ subtotal: 1000, discount: 100, tax: 162, total: 1062 });
  });
  it("percentage is capped at 100", () => { expect(discountAmount(250, "percent", 150)).toBe(250); });
});

describe("conversion and customer answers", () => {
  it("only accepted quotes without an invoice convert", () => {
    expect(canConvertToInvoice({ status: "accepted", invoice_id: null })).toBe(true);
    expect(canConvertToInvoice({ status: "sent", invoice_id: null })).toBe(false);
    expect(canConvertToInvoice({ status: "accepted", invoice_id: "x" })).toBe(false);
  });
  it("customers answer only sent, unexpired quotes", () => {
    expect(canCustomerDecide({ status: "sent", valid_until: "2026-12-01" }, "2026-11-24")).toBe(true);
    expect(canCustomerDecide({ status: "sent", valid_until: "2026-11-01" }, "2026-11-24")).toBe(false);
    expect(canCustomerDecide({ status: "draft", valid_until: null }, "2026-11-24")).toBe(false);
  });
});
