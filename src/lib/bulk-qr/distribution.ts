/** Pure rules for bulk QR distribution management, lead views and conversion analytics (tested in src/test/bulk-qr-distribution.test.ts). */

export type DistRecord = {
  id: string; name: string; contact: string; email: string; channel: string; status: "pending" | "shared" | "failed" | "opened";
  notes: string; message: string; assigned_to: string | null; campaign_id: string | null; failure_reason: string; send_count: number;
  last_sent_at: string | null; paused_at: string | null; recalled_at: string | null; archived_at: string | null; created_at: string; updated_at: string;
};
export type DistQr = {
  id: string; qr_id: string; batch_id: string; status: string; business_id: string | null; product: string | null;
  activated_at: string | null; trial_started_at: string | null; created_at: string; deleted_at: string | null;
};
export type DistCampaign = { id: string; name: string; status: string; expires_at: string | null; archived_at: string | null; deleted_at: string | null };
export type DistBatch = { id: string; campaign_id: string; name: string; archived_at: string | null; deleted_at: string | null };
export type DistRow = DistQr & {
  record: DistRecord | null; batch: DistBatch | null; campaign: DistCampaign | null; opens: number; lastOpenAt: string | null; state: DistState;
};
export type DistState = "activated" | "deleted" | "revoked" | "recalled" | "suspended" | "expired" | "archived" | "paused" | "failed" | "opened" | "shared" | "pending" | "unassigned";

export function campaignExpired(c: Pick<DistCampaign, "expires_at"> | null, now: number): boolean {
  return !!c?.expires_at && Date.parse(c.expires_at) <= now;
}

/** One state per QR, in priority order: permanent facts (activated, deleted, revoked) before distribution progress. */
export function distributionState(q: DistQr, record: DistRecord | null, campaign: DistCampaign | null, opens: number, now: number): DistState {
  if (q.business_id) return "activated";
  if (q.deleted_at || q.status === "deleted") return "deleted";
  if (q.status === "revoked") return "revoked";
  if (q.status === "recalled") return "recalled";
  if (q.status === "suspended") return "suspended";
  if (campaignExpired(campaign, now)) return "expired";
  if (record?.archived_at) return "archived";
  if (record?.paused_at) return "paused";
  if (record?.status === "failed") return "failed";
  if (opens > 0 || record?.status === "opened") return "opened";
  if (record && (record.status === "shared" || record.send_count > 0)) return "shared";
  if (record) return "pending";
  return "unassigned";
}

export function buildRows(input: { inventory: DistQr[]; records: (DistRecord & { qr_id: string })[]; batches: DistBatch[]; campaigns: DistCampaign[]; opens: Record<string, { n: number; last: string | null }> }, now = Date.now()): DistRow[] {
  const batches = new Map(input.batches.map((b) => [b.id, b]));
  const campaigns = new Map(input.campaigns.map((c) => [c.id, c]));
  const records = new Map(input.records.map((r) => [r.qr_id, r]));
  return input.inventory.map((q) => {
    const record = records.get(q.id) ?? null;
    const batch = batches.get(q.batch_id) ?? null;
    const campaign = (record?.campaign_id ? campaigns.get(record.campaign_id) : undefined) ?? (batch ? campaigns.get(batch.campaign_id) ?? null : null);
    const open = input.opens[q.id];
    const opens = open?.n ?? 0;
    return { ...q, record, batch, campaign, opens, lastOpenAt: open?.last ?? null, state: distributionState(q, record, campaign, opens, now) };
  });
}

export const DIST_VIEWS = [
  { id: "all", label: "All Distributions", test: (r: DistRow) => !!r.record && r.state !== "deleted" && r.state !== "archived" },
  { id: "queue", label: "Distribution Queue", test: (r: DistRow) => r.state === "pending" && (r.campaign?.status ?? "active") === "active" },
  { id: "pending", label: "Pending Distributions", test: (r: DistRow) => r.state === "pending" || r.state === "paused" },
  { id: "successful", label: "Successful Distributions", test: (r: DistRow) => !!r.record && r.record.send_count > 0 && ["shared", "opened", "activated"].includes(r.state) },
  { id: "failed", label: "Failed Distributions", test: (r: DistRow) => r.state === "failed" },
  { id: "opened", label: "Opened Invitations", test: (r: DistRow) => r.opens > 0 },
  { id: "recalled", label: "Recalled Invitations", test: (r: DistRow) => r.state === "recalled" },
  { id: "expired", label: "Expired Invitations", test: (r: DistRow) => r.state === "expired" },
  { id: "archived", label: "Archived Distributions", test: (r: DistRow) => r.state === "archived" },
  { id: "unassigned", label: "Bulk Distribution (unassigned QR codes)", test: (r: DistRow) => r.state === "unassigned" },
] as const;
export type DistViewId = (typeof DIST_VIEWS)[number]["id"];

/** Recall, revoke and delete never touch a QR that a business has activated — unless the admin holds the override permission (reason required). */
export function isProtected(r: Pick<DistQr, "business_id">, action: string, canOverride = false): boolean {
  return !canOverride && !!r.business_id && ["recall", "revoke", "delete", "delete_qr"].includes(action);
}

export type BulkOutcome = { processed: number; failed: number; skipped: number; protected: number; results: { id: string; qrId: string | null; outcome: "processed" | "failed" | "skipped" | "protected"; reason: string }[] };
export function mergeOutcomes(list: BulkOutcome[]): BulkOutcome {
  return list.reduce<BulkOutcome>((a, b) => ({ processed: a.processed + b.processed, failed: a.failed + b.failed, skipped: a.skipped + b.skipped, protected: a.protected + b.protected, results: [...a.results, ...b.results] }), { processed: 0, failed: 0, skipped: 0, protected: 0, results: [] });
}
export function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

export function fillTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in vars ? vars[key] ?? "" : m));
}

// ---------- Leads ----------
export type LeadStage = "started" | "contact_submitted" | "enquiry" | "registered" | "free_basic" | "smart_selected" | "trial" | "paid";
export type FollowStatus = "new" | "contacted" | "follow_up" | "interested" | "not_interested" | "converted" | "lost";
export type Lead = {
  id: string; lead_code: string; inventory_id: string | null; business_id: string | null; batch_id: string | null; campaign_id: string | null;
  name: string; category: string; owner: string; mobile: string; whatsapp: string; email: string; state: string; district: string; city: string; locality: string;
  address: string; website: string; google_url: string; product: string; stage: LeadStage; follow_status: FollowStatus; assigned_to: string | null;
  follow_up_at: string | null; enquiry_notes: string; source: string; channel: string; consent: boolean; possible_duplicate: boolean;
  registered_at: string | null; activated_at: string | null; paid_at: string | null; archived_at: string | null; created_at: string; updated_at: string;
};
export const STAGE_LABEL: Record<LeadStage, string> = { started: "Registration started", contact_submitted: "Contact submitted", enquiry: "Enquiry", registered: "Registered", free_basic: "Free Basic customer", smart_selected: "Smart AI interest", trial: "Trial customer", paid: "Paying customer" };
export const FOLLOW_LABEL: Record<FollowStatus, string> = { new: "Uncontacted", contacted: "Contacted", follow_up: "Follow-up required", interested: "Interested", not_interested: "Not interested", converted: "Converted", lost: "Lost" };
const DAY = 86_400_000;
/** Contact details submitted but no business registered within 24 hours. */
export function isAbandoned(l: Pick<Lead, "business_id" | "stage" | "updated_at">, now: number): boolean {
  return !l.business_id && l.stage === "contact_submitted" && now - Date.parse(l.updated_at) > DAY;
}
export const LEAD_VIEWS = [
  { id: "all", label: "All Leads", test: (l: Lead, _now?: number) => !l.archived_at },
  { id: "new_registrations", label: "New Registrations", test: (l: Lead, now: number) => !l.archived_at && !!l.registered_at && now - Date.parse(l.registered_at) <= 7 * DAY },
  { id: "free_basic", label: "Free Basic QR Leads", test: (l: Lead, _now?: number) => !l.archived_at && l.product === "basic" && !!l.business_id },
  { id: "smart", label: "Smart AI Review Leads", test: (l: Lead, _now?: number) => !l.archived_at && l.product === "smart" },
  { id: "trial", label: "Trial Leads", test: (l: Lead, _now?: number) => !l.archived_at && l.stage === "trial" },
  { id: "paid", label: "Paid Conversion Leads", test: (l: Lead, _now?: number) => !l.archived_at && l.stage === "paid" },
  { id: "pending_activation", label: "Pending Activations", test: (l: Lead, _now?: number) => !l.archived_at && !l.business_id && (l.stage === "contact_submitted" || l.stage === "started") },
  { id: "incomplete", label: "Incomplete Registrations", test: (l: Lead, now: number) => !l.archived_at && isAbandoned(l, now) },
  { id: "uncontacted", label: "Uncontacted Leads", test: (l: Lead, _now?: number) => !l.archived_at && l.follow_status === "new" },
  { id: "follow_up", label: "Follow-up Required", test: (l: Lead, _now?: number) => !l.archived_at && l.follow_status === "follow_up" },
  { id: "contacted", label: "Contacted Leads", test: (l: Lead, _now?: number) => !l.archived_at && l.follow_status === "contacted" },
  { id: "interested", label: "Interested Leads", test: (l: Lead, _now?: number) => !l.archived_at && l.follow_status === "interested" },
  { id: "not_interested", label: "Not Interested", test: (l: Lead, _now?: number) => !l.archived_at && l.follow_status === "not_interested" },
  { id: "converted", label: "Converted Customers", test: (l: Lead, _now?: number) => !l.archived_at && (l.follow_status === "converted" || l.stage === "paid") },
  { id: "lost", label: "Lost Leads", test: (l: Lead, _now?: number) => !l.archived_at && l.follow_status === "lost" },
  { id: "duplicates", label: "Duplicate Leads", test: (l: Lead, _now?: number) => !l.archived_at && l.possible_duplicate },
  { id: "archived", label: "Archived Leads", test: (l: Lead, _now?: number) => !!l.archived_at },
  { id: "enquiries", label: "Enquiry Leads", test: (l: Lead, _now?: number) => !l.archived_at && l.enquiry_notes !== "" },
] as const;
export type LeadViewId = (typeof LEAD_VIEWS)[number]["id"];

// ---------- Funnel ----------
export type FunnelEvent = { qr_id: string; event: string };
export type Funnel = {
  generated: number; distributed: number; opened: number; scans: number; registrationStarts: number; capturedLeads: number; registered: number;
  freeBasic: number; smartSelected: number; trials: number; paid: number; nfcRequests: number; abandoned: number; expired: number;
  rates: { openRate: number | null; registrationRate: number | null; paidRate: number | null; leadRate: number | null };
};
const rate = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
/**
 * Scans and opens are engagement only. Captured leads need submitted contact details; registered means a business was created.
 * Rates: open = opened ÷ distributed; lead = captured leads ÷ opened; registration = registered ÷ opened; paid = paid ÷ registered.
 */
export function funnel(rows: DistRow[], events: FunnelEvent[], leads: Lead[], nfcRequests: number, now = Date.now()): Funnel {
  const ids = new Set(rows.map((r) => r.id));
  const ev = events.filter((e) => ids.has(e.qr_id));
  const openedQrs = new Set(ev.filter((e) => e.event === "link_open").map((e) => e.qr_id));
  const startedQrs = new Set(ev.filter((e) => e.event === "registration_started").map((e) => e.qr_id));
  const l = leads.filter((x) => x.inventory_id && ids.has(x.inventory_id));
  const distributed = rows.filter((r) => (r.record?.send_count ?? 0) > 0 || !!r.business_id).length;
  const registered = l.filter((x) => !!x.business_id).length;
  const captured = l.filter((x) => x.stage !== "started").length;
  return {
    generated: rows.length,
    distributed,
    opened: openedQrs.size,
    scans: ev.filter((e) => e.event === "link_open").length,
    registrationStarts: startedQrs.size,
    capturedLeads: captured,
    registered,
    freeBasic: l.filter((x) => !!x.business_id && x.product === "basic").length,
    smartSelected: l.filter((x) => x.product === "smart").length,
    trials: l.filter((x) => x.stage === "trial" || (x.stage === "paid" && rows.some((r) => r.id === x.inventory_id && !!r.trial_started_at))).length,
    paid: l.filter((x) => x.stage === "paid").length,
    nfcRequests,
    abandoned: l.filter((x) => isAbandoned(x, now)).length,
    expired: rows.filter((r) => r.state === "expired").length,
    rates: { openRate: rate(openedQrs.size, distributed), leadRate: rate(captured, openedQrs.size), registrationRate: rate(registered, openedQrs.size), paidRate: rate(l.filter((x) => x.stage === "paid").length, registered) },
  };
}

export const NOTIFICATION_CATEGORIES = [
  { id: "inventory", label: "QR Inventory" }, { id: "leads", label: "New Business Leads" }, { id: "registrations", label: "New Registrations" },
  { id: "free_basic", label: "Free Basic Activations" }, { id: "smart", label: "Smart AI Activations" }, { id: "trial", label: "Trial Activations" },
  { id: "paid", label: "Paid Conversions" }, { id: "enquiries", label: "Customer Enquiries" }, { id: "nfc", label: "NFC Requests" },
  { id: "distribution", label: "Distribution Events" }, { id: "system", label: "System Alerts" },
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]["id"];
