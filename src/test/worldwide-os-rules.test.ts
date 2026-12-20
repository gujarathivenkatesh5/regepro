import { describe, expect, it } from "vitest";
import {
  buildAccountingCsv,
  buildEmbedWidgets,
  buildTallyXml,
  DEFAULT_AUTOMATION_PLAYBOOKS,
  nextBillingDate,
} from "@/lib/worldwide-os-rules";

describe("worldwide business OS rules", () => {
  it("advances recurring billing dates cleanly for all cadences", () => {
    expect(nextBillingDate("2026-01-10", "weekly")).toBe("2026-01-17");
    expect(nextBillingDate("2026-01-10", "monthly")).toBe("2026-02-10");
    expect(nextBillingDate("2026-01-10", "quarterly")).toBe("2026-04-10");
    expect(nextBillingDate("2026-01-10", "yearly")).toBe("2027-01-10");
  });

  it("builds embeddable website widget snippets for all live surfaces", () => {
    const widgets = buildEmbedWidgets("https://app.example.com/", "123456");
    expect(widgets.length).toBe(5);
    expect(widgets[0]?.snippet).toContain("https://app.example.com/r/123456");
    expect(widgets[1]?.snippet).toContain("/book/123456");
    expect(widgets[4]?.snippet).toContain("/card/123456");
  });

  it("exports valid CSV journals for QuickBooks, Xero, and generic double-entry", () => {
    const invoices = [
      {
        number: "INV-1",
        issue_date: "2026-12-01",
        customer_name: "Acme Ltd",
        subtotal: 100,
        tax_total: 20,
        total: 120,
        currency: "GBP",
        status: "paid",
      },
    ];
    const expenses = [
      { expense_date: "2026-12-02", category: "rent", description: "Studio rent", amount: 50 },
    ];
    const qb = buildAccountingCsv("quickbooks", invoices, expenses);
    expect(qb).toContain("Accounts Receivable");
    expect(qb).toContain("Tax Payable");
    const xero = buildAccountingCsv("xero", invoices, expenses);
    expect(xero).toContain("*AccountCode");
    const gen = buildAccountingCsv("generic", invoices, expenses);
    expect(gen).toContain("GBP");
  });

  it("escapes XML safely in Tally export vouchers", () => {
    const xml = buildTallyXml("A & B Cafe", [
      {
        number: "INV<1>",
        issue_date: "2026-12-01",
        customer_name: "John & Co",
        subtotal: 100,
        tax_total: 18,
        total: 118,
        currency: "INR",
        status: "issued",
      },
    ]);
    expect(xml).toContain("A &amp; B Cafe");
    expect(xml).toContain("INV&lt;1&gt;");
    expect(xml).toContain("Output Tax");
  });

  it("ships 6 worldwide default automation playbooks", () => {
    expect(DEFAULT_AUTOMATION_PLAYBOOKS.length).toBe(6);
  });
});
