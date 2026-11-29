import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "../complete-read";
import type { BulkOutcome, DistBatch, DistCampaign, DistQr, DistRecord, Lead } from "./distribution";

/** Master Admin only: role checked with the caller's session, then the service-role client for platform-wide records. */
async function adminDb(context: { supabase: { rpc: Function }; userId: string }) {
  const r = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (r.error || !r.data) throw new Error("Master Admin permission required");
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}
const auth = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]);
const uuid = z.string().uuid();

export type Salesperson = { id: string; email: string };
export type DistContact = { id: string; name: string; mobile: string; email: string; business_name: string; city: string; notes: string; opted_out: boolean; created_at: string };
export type DistributionData = {
  inventory: DistQr[]; records: (DistRecord & { qr_id: string })[]; batches: (DistBatch & { quantity: number; notes: string; created_at: string })[];
  campaigns: (DistCampaign & { description: string; title: string; notes: string; source: string; templates: Record<string, string>; assigned_to: string | null; created_at: string })[];
  opens: Record<string, { n: number; last: string | null }>; events: { qr_id: string; event: string }[]; leads: Lead[]; nfcRequests: { inventory_id: string; kind: string }[];
  contacts: DistContact[]; salespeople: Salesperson[];
};

export const getDistributionData = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<DistributionData> => {
  const db = await adminDb(context);
  const [inventory, records, batches, campaigns, events, leads, requests, contacts, admins, staff] = await Promise.all([
    readAllPages((a, b) => db.from("bulk_qr_inventory").select("id,qr_id,batch_id,status,business_id,product,activated_at,trial_started_at,created_at,deleted_at").order("created_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_recipients").select("id,qr_id,name,contact,email,channel,status,notes,message,assigned_to,campaign_id,failure_reason,send_count,last_sent_at,paused_at,recalled_at,archived_at,created_at,updated_at").is("deleted_at", null).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_batches").select("id,campaign_id,name,quantity,notes,archived_at,deleted_at,created_at").is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_campaigns").select("id,name,status,expires_at,archived_at,deleted_at,description,title,notes,source,templates,assigned_to,created_at").is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_events").select("qr_id,event,created_at").in("event", ["link_open", "registration_started", "contact_submitted", "enquiry", "callback", "activated"]).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_leads").select("*").order("created_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_requests").select("inventory_id,kind").order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_contacts").select("id,name,mobile,email,business_name,city,notes,opted_out,created_at").is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(a, b)),
    db.from("user_roles").select("user_id").eq("role", "admin"),
    db.from("platform_admins").select("user_id,email").eq("active", true),
  ]);
  if (admins.error) throw new Error(admins.error.message);
  if (staff.error) throw new Error(staff.error.message);
  const opens: DistributionData["opens"] = {};
  for (const e of events) if (e.event === "link_open") { const o = opens[e.qr_id] ?? { n: 0, last: null }; o.n += 1; if (!o.last || e.created_at > o.last) o.last = e.created_at; opens[e.qr_id] = o; }
  const people = new Map<string, string>();
  for (const s of staff.data ?? []) if (s.user_id) people.set(s.user_id, s.email ?? "");
  for (const a of admins.data ?? []) if (!people.get(a.user_id)) { const u = await db.auth.admin.getUserById(a.user_id); people.set(a.user_id, u.data.user?.email ?? a.user_id); }
  return {
    inventory: inventory as DistQr[], records: records as DistributionData["records"], batches: batches as DistributionData["batches"],
    campaigns: campaigns.map((c) => ({ ...c, templates: (c.templates && typeof c.templates === "object" && !Array.isArray(c.templates) ? c.templates : {}) as Record<string, string> })) as DistributionData["campaigns"],
    opens, events: events.map((e) => ({ qr_id: e.qr_id, event: e.event })), leads: leads as Lead[], nfcRequests: requests as DistributionData["nfcRequests"],
    contacts: contacts as DistContact[], salespeople: [...people.entries()].map(([id, email]) => ({ id, email })),
  };
});

const channel = z.enum(["whatsapp", "sms", "email", "social", "copy", "qr_download", "print"]);
export const distAction = auth.inputValidator((d: unknown) => z.object({
  action: z.enum(["edit", "send", "mark_failed", "pause", "resume", "recall", "reinstate", "revoke", "archive", "restore", "delete", "delete_qr", "notes", "assign_staff", "set_campaign"]),
  ids: z.array(uuid).min(1).max(500),
  payload: z.object({
    name: z.string().max(100).optional(), contact: z.string().max(255).optional(), email: z.string().max(255).optional(), channel: channel.optional(),
    notes: z.string().max(2000).optional(), message: z.string().max(2000).optional(), reason: z.string().max(300).optional(),
    assignedTo: z.string().uuid().or(z.literal("")).optional(), campaignId: z.string().uuid().or(z.literal("")).optional(),
  }).default({}),
  /** Create Distribution must never overwrite a QR that already has a recipient. */
  createOnly: z.boolean().default(false),
}).parse(d)).handler(async ({ data, context }): Promise<BulkOutcome> => {
  const db = await adminDb(context);
  if (data.createOnly) {
    const [taken, qr] = await Promise.all([
      db.from("bulk_qr_recipients").select("qr_id").in("qr_id", data.ids).is("deleted_at", null),
      db.from("bulk_qr_inventory").select("id,qr_id,business_id,deleted_at,status").in("id", data.ids),
    ]);
    if (taken.error) throw new Error(taken.error.message);
    if (qr.error) throw new Error(qr.error.message);
    const blocked = qr.data.find((q) => q.business_id || q.deleted_at || taken.data.some((t) => t.qr_id === q.id) || !["available", "shared", "opened"].includes(q.status));
    if (blocked) throw new Error(`${blocked.qr_id} is no longer available — it was assigned or claimed. Pick another QR code.`);
  }
  const r = await db.rpc("bulk_qr_dist_action", { _actor: context.userId, _action: data.action, _ids: data.ids, _payload: data.payload });
  if (r.error) throw new Error(r.error.message);
  return r.data as unknown as BulkOutcome;
});

export const groupAction = auth.inputValidator((d: unknown) => z.object({
  target: z.enum(["campaign", "batch"]), id: uuid,
  action: z.enum(["edit", "pause", "resume", "archive", "restore", "delete", "delete_unclaimed"]),
  payload: z.object({
    name: z.string().max(100).optional(), description: z.string().max(1000).optional(), title: z.string().max(200).optional(), notes: z.string().max(500).optional(),
    source: z.string().max(100).optional(), expiresAt: z.string().datetime().or(z.literal("")).optional(), assignedTo: z.string().uuid().or(z.literal("")).optional(),
    templates: z.record(z.enum(["whatsapp", "sms", "email", "social"]), z.string().max(2000)).optional(),
  }).default({}),
}).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  const r = await db.rpc("bulk_qr_group_action", { _actor: context.userId, _target: data.target, _id: data.id, _action: data.action, _payload: data.payload });
  if (r.error) throw new Error(r.error.message);
  return r.data as unknown as { ok: boolean; deleted?: number; protected?: number; batchDeleted?: boolean; detachedRecords?: number };
});

export type QrHistoryItem = { at: string; event: string; channel: string | null; actor: string | null };
export const getQrHistory = auth.inputValidator((d: unknown) => z.object({ id: uuid }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  const r = await db.from("bulk_qr_events").select("event,channel,actor_id,created_at").eq("qr_id", data.id).order("created_at", { ascending: false }).limit(300);
  if (r.error) throw new Error(r.error.message);
  return r.data.map((e) => ({ at: e.created_at, event: e.event, channel: e.channel, actor: e.actor_id })) as QrHistoryItem[];
});

export type LeadActivity = { id: number; kind: string; body: string; actor_id: string | null; created_at: string };
export const getLeadActivity = auth.inputValidator((d: unknown) => z.object({ id: uuid }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  const r = await db.from("bulk_qr_lead_activity").select("id,kind,body,actor_id,created_at").eq("lead_id", data.id).order("created_at", { ascending: false }).limit(500);
  if (r.error) throw new Error(r.error.message);
  return r.data as LeadActivity[];
});
const text = (n: number) => z.string().max(n);
export const updateLead = auth.inputValidator((d: unknown) => z.object({
  id: uuid,
  patch: z.object({
    name: text(200).optional(), category: text(60).optional(), owner: text(100).optional(), mobile: z.string().regex(/^[6-9]\d{9}$/, "Enter a 10-digit mobile number").optional(),
    whatsapp: text(15).optional(), email: text(255).optional(), state: text(100).optional(), district: text(100).optional(), city: text(100).optional(), locality: text(100).optional(),
    address: text(300).optional(), website: text(500).optional(),
    followStatus: z.enum(["new", "contacted", "follow_up", "interested", "not_interested", "converted", "lost"]).optional(),
    assignedTo: z.string().uuid().or(z.literal("")).optional(), followUpAt: z.string().datetime().or(z.literal("")).optional(),
    archived: z.boolean().optional(), duplicate: z.boolean().optional(),
  }).default({}),
  note: z.string().max(2000).default(""), noteKind: z.enum(["note", "call", "whatsapp", "sms", "email", "visit"]).default("note"),
}).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  const r = await db.rpc("bulk_qr_lead_update", { _actor: context.userId, _lead: data.id, _patch: data.patch, _note: data.note, _note_kind: data.noteKind });
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});

// ---------- Recipient directory ----------
const contactInput = z.object({
  name: z.string().trim().max(100).default(""), mobile: z.string().trim().max(20).refine((v) => !v || /^[6-9]\d{9}$/.test(v), "Enter a 10-digit mobile number").default(""),
  email: z.string().trim().max(255).refine((v) => !v || z.string().email().safeParse(v).success, "Enter a valid email").default(""),
  business_name: z.string().trim().max(200).default(""), city: z.string().trim().max(100).default(""), notes: z.string().max(2000).default(""), opted_out: z.boolean().default(false),
}).refine((v) => v.mobile || v.email, "Add a mobile number or email");
export const saveContact = auth.inputValidator((d: unknown) => z.object({ id: uuid.optional(), contact: contactInput }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  const r = data.id
    ? await db.from("bulk_qr_contacts").update({ ...data.contact, updated_at: new Date().toISOString() }).eq("id", data.id).is("deleted_at", null).select("id")
    : await db.from("bulk_qr_contacts").insert({ ...data.contact, created_by: context.userId }).select("id");
  if (r.error) throw new Error(r.error.code === "23505" ? "A recipient with this mobile number already exists" : r.error.message);
  if (r.data.length !== 1) throw new Error("Recipient not found");
  return { id: r.data[0]!.id };
});
export const removeContact = auth.inputValidator((d: unknown) => z.object({ id: uuid }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  const r = await db.from("bulk_qr_contacts").update({ deleted_at: new Date().toISOString() }).eq("id", data.id).is("deleted_at", null).select("id");
  if (r.error) throw new Error(r.error.message);
  return { removed: r.data.length };
});
/** Imports skip rows whose mobile already exists (counted as duplicates), so a re-import never creates copies. */
export const importContacts = auth.inputValidator((d: unknown) => z.object({ rows: z.array(z.object({ name: z.string(), mobile: z.string(), email: z.string(), business_name: z.string(), city: z.string() })).min(1).max(2000) }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  const existing = await readAllPages((a, b) => db.from("bulk_qr_contacts").select("mobile").is("deleted_at", null).neq("mobile", "").order("id").range(a, b));
  const seen = new Set(existing.map((e) => e.mobile));
  let invalid = 0; let duplicates = 0;
  const rows: { name: string; mobile: string; email: string; business_name: string; city: string; created_by: string }[] = [];
  for (const raw of data.rows) {
    const parsed = contactInput.safeParse({ ...raw, mobile: raw.mobile.replace(/\D/g, "").slice(-10) });
    if (!parsed.success) { invalid += 1; continue; }
    if (parsed.data.mobile && seen.has(parsed.data.mobile)) { duplicates += 1; continue; }
    if (parsed.data.mobile) seen.add(parsed.data.mobile);
    rows.push({ name: parsed.data.name, mobile: parsed.data.mobile, email: parsed.data.email, business_name: parsed.data.business_name, city: parsed.data.city, created_by: context.userId });
  }
  if (rows.length) { const r = await db.from("bulk_qr_contacts").insert(rows); if (r.error) throw new Error(r.error.message); }
  return { added: rows.length, duplicates, invalid };
});

// ---------- Admin notification centre ----------
export type AdminNotification = { id: string; category: string; title: string; body: string; business_name: string | null; lead_id: string | null; lead_code: string | null; inventory_id: string | null; qr_id: string | null; batch_id: string | null; campaign_id: string | null; status: string; link: string | null; created_at: string; read: boolean };
export const getAdminNotifications = auth.inputValidator((d: unknown) => z.object({ category: z.string().max(40).default(""), search: z.string().max(100).default(""), limit: z.number().int().min(1).max(500).default(100) }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  const prefs = await db.from("admin_notification_prefs").select("muted").eq("user_id", context.userId).maybeSingle();
  if (prefs.error) throw new Error(prefs.error.message);
  const muted = prefs.data?.muted ?? [];
  let q = db.from("admin_notifications").select("id,category,title,body,business_name,lead_id,lead_code,inventory_id,qr_id,batch_id,campaign_id,status,link,created_at").order("created_at", { ascending: false }).limit(data.limit);
  if (data.category) q = q.eq("category", data.category);
  else if (muted.length) q = q.not("category", "in", `(${muted.join(",")})`);
  const s = data.search.replace(/[%,()*]/g, " ").trim();
  if (s) q = q.or(`title.ilike.%${s}%,business_name.ilike.%${s}%,qr_id.ilike.%${s}%,lead_code.ilike.%${s}%`);
  const list = await q;
  if (list.error) throw new Error(list.error.message);
  const ids = list.data.map((n) => n.id);
  const reads = ids.length ? await db.from("admin_notification_reads").select("notification_id").eq("user_id", context.userId).in("notification_id", ids) : { data: [], error: null };
  if (reads.error) throw new Error(reads.error.message);
  const readSet = new Set((reads.data ?? []).map((r) => r.notification_id));
  const unread = await db.rpc("admin_notification_unread", { _user: context.userId });
  if (unread.error) throw new Error(unread.error.message);
  return { items: list.data.map((n) => ({ ...n, read: readSet.has(n.id) })) as AdminNotification[], unread: Number(unread.data ?? 0), muted };
});
export const markNotificationsRead = auth.inputValidator((d: unknown) => z.object({ ids: z.array(uuid).max(500).default([]), all: z.boolean().default(false) }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  let ids = data.ids;
  if (data.all) ids = (await readAllPages((a, b) => db.from("admin_notifications").select("id").order("id").range(a, b))).map((r) => r.id);
  for (let i = 0; i < ids.length; i += 500) {
    const r = await db.from("admin_notification_reads").upsert(ids.slice(i, i + 500).map((id) => ({ notification_id: id, user_id: context.userId })), { onConflict: "notification_id,user_id", ignoreDuplicates: true });
    if (r.error) throw new Error(r.error.message);
  }
  return { marked: ids.length };
});
export const setNotificationMutes = auth.inputValidator((d: unknown) => z.object({ muted: z.array(z.enum(["inventory", "leads", "registrations", "free_basic", "smart", "trial", "paid", "enquiries", "nfc", "distribution", "system"])).max(11) }).parse(d)).handler(async ({ data, context }) => {
  const db = await adminDb(context);
  const r = await db.from("admin_notification_prefs").upsert({ user_id: context.userId, muted: data.muted, updated_at: new Date().toISOString() });
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});
