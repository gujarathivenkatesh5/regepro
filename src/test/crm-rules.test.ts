import { describe, expect, it } from "vitest";
import {
  conversionRate,
  csvToLeads,
  findDuplicates,
  followUpBucket,
  groupLeads,
  lastMonths,
  leadScore,
  MAX_CSV_LEAD_ROWS,
  mergeLeadEntityCustom,
  parseCsv,
  parseLeadsCsv,
  phoneKey,
  pipelineValue,
  quoteTotals,
  readLeadEntityInfo,
  roundMoney,
  targetProgress,
  wonByMonth,
} from "@/lib/crm-rules";
import { calcQuoteDiscount, discountPercentTooHigh } from "@/lib/quote-rules";
import { invoiceTotals } from "@/lib/ops-rules";

describe("pipeline", () => {
  it("conversion counts won out of closed (won + lost) only", () => {
    expect(conversionRate([{ status: "won" }, { status: "lost" }, { status: "lost" }, { status: "lost" }, { status: "new" }])).toBe(25);
    expect(conversionRate([{ status: "new" }])).toBe(0);
  });
  it("forecast weights open value by stage probability and ignores won/lost", () => {
    expect(pipelineValue([{ status: "proposal", value: 10000 }, { status: "negotiation", value: 4000 }, { status: "won", value: 9999 }, { status: "lost", value: 5 }]))
      .toEqual({ open: 14000, weighted: 8000 });
  });
  it("won revenue is grouped by the month it was won", () => {
    const base = { source: "manual", created_at: "2026-09-01T00:00:00Z", expected_close: null, assigned_staff_id: null, branch_id: null, lost_reason: "" };
    const r = wonByMonth([
      { ...base, status: "won", value: 500, won_at: "2026-10-05T00:00:00Z" },
      { ...base, status: "won", value: 250.5, won_at: "2026-11-02T00:00:00Z" },
      { ...base, status: "lost", value: 900, won_at: null },
    ], ["2026-10", "2026-11"]);
    expect(r).toEqual({ "2026-10": 500, "2026-11": 250.5 });
  });
  it("groups by source with conversion per group", () => {
    const base = { value: 100, created_at: "", won_at: "2026-11-01", expected_close: null, assigned_staff_id: null, branch_id: null, lost_reason: "" };
    const g = groupLeads([{ ...base, status: "won", source: "referral" }, { ...base, status: "lost", source: "referral" }, { ...base, status: "new", source: "qr_code" }], (l) => l.source);
    expect(g[0]).toEqual({ key: "referral", leads: 2, won: 1, lost: 1, wonValue: 100, conversion: 50 });
  });
  it("groups large datasets cleanly with O(n) aggregation and deterministic sorting", () => {
    const base = { created_at: "", won_at: "2026-11-01", expected_close: null, assigned_staff_id: null, branch_id: null, lost_reason: "" };
    const many = Array.from({ length: 1500 }, (_, i) => ({
      ...base,
      value: i % 3 === 0 ? 10.005 : 5,
      status: i % 3 === 0 ? "won" : i % 3 === 1 ? "lost" : "new",
      source: i % 2 === 0 ? "website" : "whatsapp",
    }));
    const grouped = groupLeads(many, (l) => l.source);
    expect(grouped).toHaveLength(2);
    expect(grouped.reduce((sum, r) => sum + r.leads, 0)).toBe(1500);
    expect(grouped[0]!.wonValue).toBeGreaterThanOrEqual(grouped[1]!.wonValue);
  });
  it("lastMonths handles year rollover correctly", () => {
    expect(lastMonths(3, new Date(2026, 0, 15))).toEqual(["2025-11", "2025-12", "2026-01"]);
    expect(lastMonths(4, new Date("2026-01-01T12:00:00Z"), "UTC")).toEqual(["2025-10", "2025-11", "2025-12", "2026-01"]);
  });
  it("target progress", () => {
    expect(targetProgress(75000, 100000)).toBe(75);
    expect(targetProgress(5, 0)).toBe(0);
    expect(targetProgress(5000, 100)).toBe(999);
    expect(targetProgress(-50, 100)).toBe(0);
    expect(targetProgress(Number.NaN, 100)).toBe(0);
  });
});

describe("duplicates", () => {
  const existing = [{ id: "1", name: "Asha", phone: "+91 98765-43210", email: "asha@x.com" }, { id: "2", name: "Bob", phone: "", email: "" }];
  it("matches on the last 10 phone digits or the email, ignoring case and formatting", () => {
    expect(phoneKey("+91 98765 43210")).toBe("9876543210");
    expect(findDuplicates({ phone: "09876543210", email: "" }, existing).map((c) => c.id)).toEqual(["1"]);
    expect(findDuplicates({ phone: "", email: "ASHA@x.com " }, existing).map((c) => c.id)).toEqual(["1"]);
  });
  it("ignores the record itself and short or empty numbers", () => {
    expect(findDuplicates({ id: "1", phone: "9876543210", email: "" }, existing)).toEqual([]);
    expect(findDuplicates({ phone: "123", email: "" }, [{ id: "3", name: "C", phone: "123", email: "" }])).toEqual([]);
  });
});

describe("lead score", () => {
  const now = new Date("2026-11-23T00:00:00Z");
  const lead = { phone: "9876543210", email: "a@b.com", consent: true, source: "referral", interest: "Bridal package", message: "Need it for 12 December wedding", value: 25000, status: "proposal", created_at: "2026-11-20T00:00:00Z" };
  it("rewards contact details, consent, referral, intent, value and stage", () => {
    expect(leadScore(lead, now)).toBe(90);
  });
  it("drops for old leads and is fixed for won/lost", () => {
    expect(leadScore({ ...lead, created_at: "2026-09-01T00:00:00Z" }, now)).toBe(75);
    expect(leadScore({ ...lead, status: "won" }, now)).toBe(100);
    expect(leadScore({ ...lead, status: "lost" }, now)).toBe(0);
  });
  it("validates email strictly instead of checking only for @", () => {
    const noEmail = leadScore({ ...lead, email: "" }, now);
    expect(leadScore({ ...lead, email: "@" }, now)).toBe(noEmail);
    expect(leadScore({ ...lead, email: "foo@bar" }, now)).toBe(noEmail);
    expect(leadScore({ ...lead, email: "foo@bar.com" }, now)).toBe(noEmail + 10);
  });
});

describe("quotation totals (same maths as the database)", () => {
  it("adds lines and tax", () => {
    expect(quoteTotals([{ name: "Facial", qty: 2, price: 1500, tax: 18 }, { name: "Kit", qty: 1, price: 999.99, tax: 0 }], 0))
      .toEqual({ subtotal: 3999.99, discount: 0, tax: 540, total: 4539.99, discountTooHigh: false });
  });
  it("charges tax after the discount", () => {
    expect(quoteTotals([{ name: "Package", qty: 1, price: 10000, tax: 18 }], 1000)).toMatchObject({ subtotal: 10000, tax: 1620, total: 10620 });
  });
  it("caps the discount at the subtotal and flags it", () => {
    expect(quoteTotals([{ name: "A", qty: 1, price: 100, tax: 0 }], 150)).toMatchObject({ discount: 100, total: 0, discountTooHigh: true });
  });
  it("handles NaN, negative values, midpoint rounding, and discountPercentTooHigh", () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(100000.005)).toBe(100000.01);
    expect(roundMoney(0.145)).toBe(0.15);
    expect(roundMoney(-0)).toBe(0);
    expect(quoteTotals([{ name: "Mid", qty: 1, price: 1.005, tax: 0 }], 0).total).toBe(1.01);
    expect(
      quoteTotals(
        [{ name: "Bad", qty: Number.NaN, price: -50, tax: Number.POSITIVE_INFINITY }],
        Number.NaN,
      ),
    ).toEqual({ subtotal: 0, discount: 0, tax: 0, total: 0, discountTooHigh: false });
    expect(discountPercentTooHigh("percent", 101)).toBe(true);
    expect(discountPercentTooHigh("percent", 100)).toBe(false);
    expect(discountPercentTooHigh("amount", 150)).toBe(false);
    expect(calcQuoteDiscount(200, "percent", 125)).toEqual({ amount: 200, discountPercentTooHigh: true });
    expect(invoiceTotals([{ name: "A", qty: 1, price: 100, tax: 18 }], 150, false)).toMatchObject({
      subtotal: 100,
      discount: 100,
      taxable: 0,
      tax: 0,
      total: 0,
      discountTooHigh: true,
    });
  });
});

describe("follow-ups", () => {
  const now = new Date("2026-11-23T10:00:00Z");
  it("buckets overdue, today and upcoming; ignores done", () => {
    expect(followUpBucket({ due_at: "2026-11-23T09:00:00Z", done_at: null }, now, "2026-11-23")).toBe("overdue");
    expect(followUpBucket({ due_at: "2026-11-23T15:00:00Z", done_at: null }, now, "2026-11-23")).toBe("today");
    expect(followUpBucket({ due_at: "2026-11-25T09:00:00Z", done_at: null }, now, "2026-11-23")).toBe("upcoming");
    expect(followUpBucket({ due_at: "2026-11-20T09:00:00Z", done_at: "2026-11-20T10:00:00Z" }, now, "2026-11-23")).toBeNull();
  });
  it("uses local date boundaries and ignores invalid dates", () => {
    const localNow = new Date(2026, 10, 23, 22, 0, 0);
    const laterSameLocalDay = new Date(2026, 10, 23, 23, 30, 0);
    const nextLocalDay = new Date(2026, 10, 24, 0, 30, 0);
    expect(followUpBucket({ due_at: laterSameLocalDay.toISOString(), done_at: null }, localNow)).toBe("today");
    expect(followUpBucket({ due_at: nextLocalDay.toISOString(), done_at: null }, localNow)).toBe("upcoming");
    expect(followUpBucket({ due_at: "not-a-date", done_at: null }, localNow)).toBeNull();
  });
});

describe("CSV import", () => {
  it("parses quoted cells and maps common headers", () => {
    expect(parseCsv('a,"b, c"\n"d ""e""",f')).toEqual([["a", "b, c"], ['d "e"', "f"]]);
    const r = csvToLeads("Name,Mobile,Email,Budget\nAsha,98765 43210,,\"₹25,000\"\n,,,\nNo contact,,,");
    expect(r.leads).toEqual([{ name: "Asha", phone: "98765 43210", email: "", interest: "", value: 25000, source: "csv_import" }]);
    expect(r.skipped).toBe(1);
    expect(r.headers).toEqual(["Name", "Mobile", "Email", "Budget"]);
  });

  it("recognises business/contact headers, semicolons, and emails inside contact", () => {
    const r = csvToLeads("Business Name;Contact;Category\nWakefit;9866638401;Furniture\nRao Clinic;rao@clinic.in;Medical");
    expect(r.leads).toEqual([
      { name: "Wakefit", phone: "9866638401", email: "", interest: "Furniture", businessCategory: "Furniture", value: 0, source: "csv_import" },
      { name: "Rao Clinic", phone: "", email: "rao@clinic.in", interest: "Medical", businessCategory: "Medical", value: 0, source: "csv_import" },
    ]);
    expect(r.skipped).toBe(0);
  });

  it("maps Contact Name to name instead of phone when Contact column also exists", () => {
    const r = csvToLeads("Contact Name,Contact,E-mail\nMallikarjuna,8056273445,sales@m.in");
    expect(r.leads).toEqual([
      { name: "Mallikarjuna", phone: "8056273445", email: "sales@m.in", interest: "", value: 0, source: "csv_import" },
    ]);
  });

  it("handles European/US decimals, rejects negatives/overflow/malformed values, validates email, normalizes source, and reports truncation", () => {
    const csv = [
      "Name,Phone,Email,Value,Source",
      'Euro One,9876543210,USER@Example.COM,"1.000,50",Walk-in',
      'Euro Two,9876543211,,"12,50",Google Ads',
      'US One,9876543212,,"1,200.50",WhatsApp',
      "Neg One,9876543213,,-500,manual",
      "Huge One,9876543214,,1000000000000,manual",
      "Bad Num,9876543215,,1.2.3,manual",
      "Bad Email,,not-an-email,100,manual",
    ].join("\n");
    const parsed = parseLeadsCsv(csv);
    expect(parsed.truncated).toBe(false);
    expect(parsed.skippedInvalid).toBe(4);
    expect(parsed.leads).toEqual([
      { name: "Euro One", phone: "9876543210", email: "user@example.com", interest: "", value: 1000.5, source: "walk_in" },
      { name: "Euro Two", phone: "9876543211", email: "", interest: "", value: 12.5, source: "google_ads" },
      { name: "US One", phone: "9876543212", email: "", interest: "", value: 1200.5, source: "whatsapp" },
    ]);

    const bigRows = ["Name,Phone", ...Array.from({ length: MAX_CSV_LEAD_ROWS + 5 }, (_, i) => `Lead ${i},9876543210`)].join("\n");
    const bigParsed = parseLeadsCsv(bigRows);
    expect(bigParsed.truncated).toBe(true);
    expect(bigParsed.leads).toHaveLength(MAX_CSV_LEAD_ROWS);
  });
});

describe("flexible lead business/entity fields", () => {
  it("reads, merges, normalizes aliases, clears, and preserves unrelated custom keys", () => {
    expect(readLeadEntityInfo(null)).toEqual({
      entityType: "",
      businessName: "",
      businessCategory: "",
      contactPerson: "",
    });
    expect(
      readLeadEntityInfo({
        entity_type: "B2B",
        company: "Littlebaby Studioz",
        business_type: "Baby photography",
        contact_person: "Ananya",
      }),
    ).toEqual({
      entityType: "business",
      businessName: "Littlebaby Studioz",
      businessCategory: "Baby photography",
      contactPerson: "Ananya",
    });

    const merged = mergeLeadEntityCustom(
      { company: "Old Name", category: "Old Cat", referral_note: "VIP friend" },
      {
        entityType: "individual",
        businessName: "Littlebaby Studioz",
        businessCategory: "Baby photography",
        contactPerson: "",
      },
    );
    expect(merged).toEqual({
      referral_note: "VIP friend",
      entity_type: "individual",
      business_name: "Littlebaby Studioz",
      business_category: "Baby photography",
    });

    const cleared = mergeLeadEntityCustom(merged, {
      entityType: "",
      businessName: "",
      businessCategory: "",
      contactPerson: "",
    });
    expect(cleared).toEqual({ referral_note: "VIP friend" });
  });

  it("imports unified CSV columns (type, category, contact person, date, consent, notes, BOM)", () => {
    const csv = "\uFEFFName,Type,Business Category,Contact Person,Phone,Interested In,Value,Expected Close,Agreed,Notes\n"
      + "Littlebaby Studioz,Business,Baby photography,Ananya,9959995803,Review Stand,12000,27/12/2026,Yes,Call afternoon\n"
      + "Priya Sharma,Individual,,,9876543210,Bridal package,8000,2026-12-30,no,Prefers WhatsApp";
    const parsed = parseLeadsCsv(csv);
    expect(parsed.skipped).toBe(0);
    expect(parsed.leads).toEqual([
      {
        name: "Littlebaby Studioz",
        phone: "9959995803",
        email: "",
        interest: "Review Stand",
        value: 12000,
        source: "csv_import",
        notes: "Call afternoon",
        expected_close: "2026-12-27",
        consent: true,
        entityType: "business",
        businessCategory: "Baby photography",
        contactPerson: "Ananya",
      },
      {
        name: "Priya Sharma",
        phone: "9876543210",
        email: "",
        interest: "Bridal package",
        value: 8000,
        source: "csv_import",
        notes: "Prefers WhatsApp",
        expected_close: "2026-12-30",
        consent: false,
        entityType: "individual",
      },
    ]);
  });
});
