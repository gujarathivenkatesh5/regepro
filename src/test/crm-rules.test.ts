import { describe, expect, it } from "vitest";
import {
  conversionRate, csvToLeads, findDuplicates, followUpBucket, groupLeads, leadScore, parseCsv, phoneKey, pipelineValue,
  quoteTotals, targetProgress, wonByMonth,
} from "@/lib/crm-rules";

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
  it("target progress", () => {
    expect(targetProgress(75000, 100000)).toBe(75);
    expect(targetProgress(5, 0)).toBe(0);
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
});

describe("follow-ups", () => {
  const now = new Date("2026-11-23T10:00:00Z");
  it("buckets overdue, today and upcoming; ignores done", () => {
    expect(followUpBucket({ due_at: "2026-11-23T09:00:00Z", done_at: null }, now, "2026-11-23")).toBe("overdue");
    expect(followUpBucket({ due_at: "2026-11-23T15:00:00Z", done_at: null }, now, "2026-11-23")).toBe("today");
    expect(followUpBucket({ due_at: "2026-11-25T09:00:00Z", done_at: null }, now, "2026-11-23")).toBe("upcoming");
    expect(followUpBucket({ due_at: "2026-11-20T09:00:00Z", done_at: "2026-11-20T10:00:00Z" }, now, "2026-11-23")).toBeNull();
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
      { name: "Wakefit", phone: "9866638401", email: "", interest: "Furniture", value: 0, source: "csv_import" },
      { name: "Rao Clinic", phone: "", email: "rao@clinic.in", interest: "Medical", value: 0, source: "csv_import" },
    ]);
    expect(r.skipped).toBe(0);
  });

  it("maps Contact Name to name instead of phone when Contact column also exists", () => {
    const r = csvToLeads("Contact Name,Contact,E-mail\nMallikarjuna,8056273445,sales@m.in");
    expect(r.leads).toEqual([
      { name: "Mallikarjuna", phone: "8056273445", email: "sales@m.in", interest: "", value: 0, source: "csv_import" },
    ]);
  });
});
