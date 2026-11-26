import { describe, expect, it } from "vitest";
import {
  canStartItem, conditionOk, daySlots, daysOverdue, invoicePaymentStatus, invoiceTotals, isLowStock, pointsForInvoice, profitAndLoss,
  slaHours, stockValue, tierFor, ticketOverdue, voucherDiscount,
} from "@/lib/ops-rules";

describe("GST invoices", () => {
  const items = [{ name: "Haircut", qty: 2, price: 500, tax: 18 }, { name: "Shampoo", qty: 1, price: 200, tax: 12 }];
  it("same state splits tax into CGST and SGST", () => {
    const t = invoiceTotals(items, 0, false);
    expect(t.subtotal).toBe(1200);
    expect(t.tax).toBe(204);
    expect(t.cgst).toBe(102);
    expect(t.sgst).toBe(102);
    expect(t.igst).toBe(0);
    expect(t.total).toBe(1404);
  });
  it("another state charges IGST only", () => {
    const t = invoiceTotals(items, 0, true);
    expect(t.igst).toBe(204);
    expect(t.cgst + t.sgst).toBe(0);
  });
  it("tax is charged after discount", () => {
    const t = invoiceTotals([{ name: "A", qty: 1, price: 1000, tax: 18 }], 100, false);
    expect(t.taxable).toBe(900);
    expect(t.tax).toBe(162);
    expect(t.total).toBe(1062);
  });
  it("flags a discount above the subtotal", () => {
    expect(invoiceTotals([{ name: "A", qty: 1, price: 100, tax: 0 }], 150, false).discountTooHigh).toBe(true);
  });
  it("status follows payments", () => {
    expect(invoicePaymentStatus("issued", 1000, 0)).toBe("issued");
    expect(invoicePaymentStatus("issued", 1000, 400)).toBe("partially_paid");
    expect(invoicePaymentStatus("partially_paid", 1000, 1000)).toBe("paid");
    expect(invoicePaymentStatus("draft", 1000, 0)).toBe("draft");
  });
  it("counts overdue days only for unpaid issued invoices", () => {
    expect(daysOverdue("2026-11-01", "issued", "2026-11-11")).toBe(10);
    expect(daysOverdue("2026-11-01", "paid", "2026-11-11")).toBe(0);
  });
  it("profit & loss nets credit notes and counts only approved expenses", () => {
    const pl = profitAndLoss(
      [
        { kind: "invoice", status: "paid", subtotal: 1000, discount: 0, tax_total: 180, issue_date: "2026-11-05" },
        { kind: "credit_note", status: "issued", subtotal: 200, discount: 0, tax_total: 36, issue_date: "2026-11-06" },
        { kind: "invoice", status: "draft", subtotal: 5000, discount: 0, tax_total: 900, issue_date: "2026-11-07" },
      ],
      [{ status: "approved", amount: 300, expense_date: "2026-11-02" }, { status: "submitted", amount: 999, expense_date: "2026-11-02" }],
      "2026-11-01", "2026-11-30",
    );
    expect(pl).toEqual({ revenue: 800, tax: 144, expenses: 300, profit: 500 });
  });
});

describe("inventory", () => {
  it("low stock only when tracked and under the reorder level", () => {
    expect(isLowStock({ track_stock: true, stock_qty: 4, reorder_level: 5 })).toBe(true);
    expect(isLowStock({ track_stock: true, stock_qty: 5, reorder_level: 5 })).toBe(false);
    expect(isLowStock({ track_stock: false, stock_qty: 0, reorder_level: 5 })).toBe(false);
  });
  it("stock value uses cost of tracked items in stock", () => {
    expect(stockValue([{ track_stock: true, stock_qty: 10, cost: 25 }, { track_stock: true, stock_qty: -2, cost: 50 }, { track_stock: false, stock_qty: 9, cost: 9 }])).toBe(250);
  });
});

describe("bookings", () => {
  it("slots must end by closing time", () => {
    expect(daySlots(["09:00", "11:00"], 30)).toEqual(["09:00", "09:30", "10:00", "10:30"]);
    expect(daySlots(["09:00", "11:00"], 30, 60)).toEqual(["09:00", "09:30", "10:00"]);
    expect(daySlots(null, 30)).toEqual([]);
  });
});

describe("support SLA", () => {
  it("uses the default response hours by priority", () => {
    expect(slaHours("urgent")).toBe(4);
    expect(slaHours("high")).toBe(8);
    expect(slaHours("normal")).toBe(24);
    expect(slaHours("low")).toBe(72);
  });
  it("only open or pending tickets past due are overdue", () => {
    expect(ticketOverdue({ status: "open", due_at: "2026-01-01T00:00:00Z" }, Date.parse("2026-01-02T00:00:00Z"))).toBe(true);
    expect(ticketOverdue({ status: "resolved", due_at: "2026-01-01T00:00:00Z" }, Date.parse("2026-01-02T00:00:00Z"))).toBe(false);
  });
});

describe("loyalty", () => {
  it("earns whole points per ₹100", () => {
    expect(pointsForInvoice(1499, 1)).toBe(14);
    expect(pointsForInvoice(1000, 2.5)).toBe(25);
  });
  it("picks the highest tier reached", () => {
    const tiers = [{ name: "Silver", min: 0 }, { name: "Gold", min: 500 }, { name: "Platinum", min: 2000 }];
    expect(tierFor(499, tiers)).toBe("Silver");
    expect(tierFor(500, tiers)).toBe("Gold");
    expect(tierFor(5000, tiers)).toBe("Platinum");
  });
  it("vouchers never exceed the order and respect the minimum", () => {
    expect(voucherDiscount("percent", 10, 1000)).toBe(100);
    expect(voucherDiscount("amount", 500, 300)).toBe(300);
    expect(() => voucherDiscount("amount", 50, 100, 200)).toThrow();
  });
});

describe("automations and projects", () => {
  it("evaluates conditions", () => {
    expect(conditionOk({ field: "rating", op: "lte", value: "2" }, { rating: 1 })).toBe(true);
    expect(conditionOk({ field: "rating", op: "lte", value: "2" }, { rating: 5 })).toBe(false);
    expect(conditionOk({ field: "source", op: "eq", value: "Google" }, { source: "google" })).toBe(true);
    expect(conditionOk({ field: "rating", op: "gt", value: "3" }, {})).toBe(false);
  });
  it("an item cannot start before what it depends on is done", () => {
    const items = [{ id: "a", status: "in_progress" }, { id: "b", status: "done" }];
    expect(canStartItem({ depends_on: "a" }, items)).toBe(false);
    expect(canStartItem({ depends_on: "b" }, items)).toBe(true);
    expect(canStartItem({ depends_on: null }, items)).toBe(true);
  });
});

import { tzOffsetMinutes, zonedToUtcIso, weekdayOf } from "@/lib/ops-rules";
describe("booking time zones", () => {
  it("India is 5h30 ahead of UTC", () => {
    expect(tzOffsetMinutes(Date.UTC(2026, 0, 15), "Asia/Kolkata")).toBe(330);
  });
  it("10:00 in Kolkata is 04:30 UTC", () => {
    expect(zonedToUtcIso("2026-03-10", "10:00", "Asia/Kolkata")).toBe("2026-03-10T04:30:00.000Z");
  });
  it("handles daylight saving in London", () => {
    expect(zonedToUtcIso("2026-07-01", "09:00", "Europe/London")).toBe("2026-07-01T08:00:00.000Z");
    expect(zonedToUtcIso("2026-01-01", "09:00", "Europe/London")).toBe("2026-01-01T09:00:00.000Z");
  });
  it("knows the weekday", () => {
    expect(weekdayOf("2026-03-10")).toBe(2);
  });
});
