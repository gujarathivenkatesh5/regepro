import { describe, expect, it } from "vitest";
import { buildRows, distributionState, DIST_VIEWS, funnel, isAbandoned, isProtected, LEAD_VIEWS, fillTemplate, mergeOutcomes, type DistQr, type DistRecord, type Lead } from "@/lib/bulk-qr/distribution";

const NOW = Date.parse("2026-11-29T12:00:00Z");
const qr = (o: Partial<DistQr> = {}): DistQr => ({ id: "q1", qr_id: "BGOS-0000000000000001", batch_id: "b1", status: "available", business_id: null, product: null, activated_at: null, trial_started_at: null, created_at: "2026-11-01T00:00:00Z", deleted_at: null, ...o });
const rec = (o: Partial<DistRecord> = {}): DistRecord => ({ id: "r1", name: "Ravi", contact: "9876543210", email: "", channel: "whatsapp", status: "pending", notes: "", message: "", assigned_to: null, campaign_id: null, failure_reason: "", send_count: 0, last_sent_at: null, paused_at: null, recalled_at: null, archived_at: null, created_at: "2026-11-02T00:00:00Z", updated_at: "2026-11-02T00:00:00Z", ...o });
const camp = { id: "c1", name: "Launch", status: "active", expires_at: null, archived_at: null, deleted_at: null };
const lead = (o: Partial<Lead> = {}): Lead => ({ id: "l1", lead_code: "LEAD-1", inventory_id: "q1", business_id: null, batch_id: "b1", campaign_id: "c1", name: "Cafe", category: "", owner: "", mobile: "9876543210", whatsapp: "", email: "", state: "", district: "", city: "", locality: "", address: "", website: "", google_url: "", product: "", stage: "contact_submitted", follow_status: "new", assigned_to: null, follow_up_at: null, enquiry_notes: "", source: "bulk_qr_contact", channel: "", consent: true, possible_duplicate: false, registered_at: null, activated_at: null, paid_at: null, archived_at: null, created_at: "2026-11-28T00:00:00Z", updated_at: "2026-11-28T00:00:00Z", ...o });

describe("distribution state", () => {
  it("an activated business QR is always 'activated', whatever its record says", () => {
    expect(distributionState(qr({ business_id: "B1", status: "activated" }), rec({ archived_at: "x", paused_at: "x" }), camp, 0, NOW)).toBe("activated");
  });
  it("recalled and revoked invitations are reported as such", () => {
    expect(distributionState(qr({ status: "recalled" }), rec(), camp, 0, NOW)).toBe("recalled");
    expect(distributionState(qr({ status: "revoked" }), rec(), camp, 0, NOW)).toBe("revoked");
  });
  it("an unclaimed QR in an expired campaign is expired", () => {
    expect(distributionState(qr(), rec(), { ...camp, expires_at: "2026-11-01T00:00:00Z" }, 0, NOW)).toBe("expired");
  });
  it("opens move a shared invitation to 'opened'; a QR without a record is unassigned", () => {
    expect(distributionState(qr(), rec({ status: "shared", send_count: 1 }), camp, 2, NOW)).toBe("opened");
    expect(distributionState(qr(), null, camp, 0, NOW)).toBe("unassigned");
  });
  it("deleting a distribution record leaves the QR itself in inventory as unassigned", () => {
    const rows = buildRows({ inventory: [qr()], records: [], batches: [{ id: "b1", campaign_id: "c1", name: "B", archived_at: null, deleted_at: null }], campaigns: [camp], opens: {} }, NOW);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.state).toBe("unassigned");
  });
});

describe("protection", () => {
  it("recall, revoke and delete are blocked for activated business QR codes", () => {
    for (const a of ["recall", "revoke", "delete", "delete_qr"]) expect(isProtected({ business_id: "B1" }, a)).toBe(true);
    expect(isProtected({ business_id: "B1" }, "notes")).toBe(false);
    expect(isProtected({ business_id: null }, "delete")).toBe(false);
  });
});

describe("views", () => {
  const rows = buildRows({ inventory: [qr({ id: "a" }), qr({ id: "b" }), qr({ id: "c", status: "recalled" })], records: [{ ...rec({ status: "failed" }), qr_id: "a" }, { ...rec({ send_count: 1, status: "shared" }), qr_id: "b" }], batches: [{ id: "b1", campaign_id: "c1", name: "B", archived_at: null, deleted_at: null }], campaigns: [camp], opens: {} }, NOW);
  const ids = (id: string) => rows.filter((r) => DIST_VIEWS.find((v) => v.id === id)!.test(r)).map((r) => r.id);
  it("failed, successful and recalled views pick the right records", () => {
    expect(ids("failed")).toEqual(["a"]);
    expect(ids("successful")).toEqual(["b"]);
    expect(ids("recalled")).toEqual(["c"]);
  });
});

describe("leads and funnel", () => {
  it("contact submitted without registration for over 24h is an incomplete registration", () => {
    expect(isAbandoned(lead(), NOW)).toBe(true);
    expect(isAbandoned(lead({ updated_at: "2026-11-29T06:00:00Z" }), NOW)).toBe(false);
    expect(isAbandoned(lead({ business_id: "B1" }), NOW)).toBe(false);
  });
  it("Free Basic customers appear in the Free Basic lead view", () => {
    const view = LEAD_VIEWS.find((v) => v.id === "free_basic")!;
    expect(view.test(lead({ product: "basic", business_id: "B1", stage: "free_basic" }), NOW)).toBe(true);
  });
  it("QR scans count as engagement only, never as leads", () => {
    const rows = buildRows({ inventory: [qr()], records: [{ ...rec({ send_count: 1, status: "shared" }), qr_id: "q1" }], batches: [{ id: "b1", campaign_id: "c1", name: "B", archived_at: null, deleted_at: null }], campaigns: [camp], opens: { q1: { n: 3, last: null } } }, NOW);
    const f = funnel(rows, [{ qr_id: "q1", event: "link_open" }, { qr_id: "q1", event: "link_open" }, { qr_id: "q1", event: "link_open" }], [], 0, NOW);
    expect(f.scans).toBe(3);
    expect(f.opened).toBe(1);
    expect(f.capturedLeads).toBe(0);
    expect(f.rates.openRate).toBe(100);
    expect(f.rates.leadRate).toBe(0);
  });
  it("conversion rates use their defined denominators", () => {
    const rows = buildRows({ inventory: [qr({ id: "q1", business_id: "B1" }), qr({ id: "q2" })], records: [{ ...rec({ send_count: 1 }), qr_id: "q2" }], batches: [{ id: "b1", campaign_id: "c1", name: "B", archived_at: null, deleted_at: null }], campaigns: [camp], opens: {} }, NOW);
    const f = funnel(rows, [{ qr_id: "q1", event: "link_open" }, { qr_id: "q2", event: "link_open" }], [lead({ id: "l1", inventory_id: "q1", business_id: "B1", stage: "paid", product: "basic" })], 0, NOW);
    expect(f.distributed).toBe(2);
    expect(f.registered).toBe(1);
    expect(f.rates.registrationRate).toBe(50);
    expect(f.rates.paidRate).toBe(100);
  });
});

describe("helpers", () => {
  it("fills known template placeholders and leaves unknown ones", () => {
    expect(fillTemplate("Hi {name}, {link} {other}", { name: "Ravi", link: "L" })).toBe("Hi Ravi, L {other}");
  });
  it("merges bulk outcomes from several chunks", () => {
    const m = mergeOutcomes([{ processed: 1, failed: 0, skipped: 1, protected: 0, results: [] }, { processed: 2, failed: 1, skipped: 0, protected: 1, results: [] }]);
    expect(m).toMatchObject({ processed: 3, failed: 1, skipped: 1, protected: 1 });
  });
});
