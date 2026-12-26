import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { whatsappNumberField } from "../whatsapp";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "../complete-read";
import { chunkIds } from "../chunk";
import { mergeOutcomes, type BulkOutcome, type DistBatch, type DistCampaign, type DistQr, type DistRecord, type Lead } from "./distribution";
import { requirePerm, holds, type RpcClient } from "../admin-perms.server";
import type { PlatformPermission } from "../platform-admin";
import { DIST_ACTIONS, GROUP_ACTIONS, distActionPerm, groupActionPerms } from "./permissions";

/** Every call checks the exact admin permission on the server (denials are written to the admin audit), then uses the service-role client. */
const need = (context: { supabase: RpcClient; userId: string }, perm: PlatformPermission | PlatformPermission[], action: string) => requirePerm(context, perm, { module: "bulk", action });
const auth = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]);
const uuid = z.string().uuid();

export type Salesperson = { id: string; email: string };
export type DistContact = { id: string; name: string; mobile: string; email: string; business_name: string; city: string; notes: string; opted_out: boolean; created_at: string };
export type DistributionData = {
  inventory: DistQr[]; records: (DistRecord & { qr_id: string })[]; batches: (DistBatch & { quantity: number; notes: string; created_at: string })[];
  campaigns: (DistCampaign & { description: string; title: string; notes: string; source: string; templates: Record<string, string>; assigned_to: string | null; created_at: string })[];
  opens: Record<string, { n: number; last: string | null }>; events: { qr_id: string; event: string }[]; leads: Lead[]; nfcRequests: { inventory_id: string; kind: string }[];
  contacts: DistContact[]; salespeople: Salesperson[];
  /** The caller's permissions, so screens only offer what the server will allow. */
  perms: string[]; master: boolean;
  /** Separate totals: revoked/deleted records never appear in the lists above. */
  counts: { revoked: number; recalled: number; archived: number; deleted: number; revokedCampaigns: number; revokedBatches: number };
};

export const getDistributionData = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<DistributionData> => {
  const gate = await need(context, "bulk.view", "view");
  const db = gate.db;
  const canLeads = holds(gate, "bulk.leads.view") || holds(gate, "bulk.leads.manage");
  const canContacts = holds(gate, "bulk.recipients.manage");
  const count = async (q: PromiseLike<{ count: number | null; error: { message: string } | null }>) => { const r = await q; if (r.error) throw new Error(r.error.message); return r.count ?? 0; };
  // Revoked and deleted records are filtered out here, in the database query, never in the browser.
  const [inventory, records, batches, campaigns, events, leads, requests, contacts, admins, staff, revoked, recalled, archived, deleted, revokedCampaigns, revokedBatches] = await Promise.all([
    readAllPages((a, b) => db.from("bulk_qr_inventory").select("id,qr_id,batch_id,status,business_id,product,activated_at,trial_started_at,created_at,deleted_at").is("deleted_at", null).not("status", "in", "(revoked,deleted)").order("created_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_recipients").select("id,qr_id,name,contact,email,channel,status,notes,message,assigned_to,campaign_id,failure_reason,send_count,last_sent_at,paused_at,recalled_at,archived_at,created_at,updated_at,bulk_qr_inventory!inner(status,deleted_at)").is("deleted_at", null).is("bulk_qr_inventory.deleted_at", null).not("bulk_qr_inventory.status", "in", "(revoked,deleted)").order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_batches").select("id,campaign_id,name,quantity,notes,archived_at,deleted_at,created_at").is("deleted_at", null).is("revoked_at", null).order("created_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_campaigns").select("id,name,status,expires_at,archived_at,deleted_at,description,title,notes,source,templates,assigned_to,created_at").is("deleted_at", null).neq("status", "revoked").order("created_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_events").select("qr_id,event,created_at").in("event", ["link_open", "registration_started", "contact_submitted", "enquiry", "callback", "activated"]).order("id").range(a, b)),
    canLeads ? readAllPages((a, b) => db.from("bulk_qr_leads").select("*").order("created_at", { ascending: false }).order("id").range(a, b)) : Promise.resolve([]),
    readAllPages((a, b) => db.from("bulk_qr_requests").select("inventory_id,kind").order("id").range(a, b)),
    canContacts ? readAllPages((a, b) => db.from("bulk_qr_contacts").select("id,name,mobile,email,business_name,city,notes,opted_out,created_at").is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(a, b)) : Promise.resolve([]),
    db.from("user_roles").select("user_id").eq("role", "admin"),
    db.from("platform_admins").select("user_id,email").eq("active", true),
    count(db.from("bulk_qr_inventory").select("id", { count: "exact", head: true }).eq("status", "revoked").is("deleted_at", null)),
    count(db.from("bulk_qr_inventory").select("id", { count: "exact", head: true }).eq("status", "recalled").is("deleted_at", null)),
    count(db.from("bulk_qr_recipients").select("id", { count: "exact", head: true }).not("archived_at", "is", null).is("deleted_at", null)),
    count(db.from("bulk_qr_inventory").select("id", { count: "exact", head: true }).not("deleted_at", "is", null)),
    count(db.from("bulk_qr_campaigns").select("id", { count: "exact", head: true }).eq("status", "revoked").is("deleted_at", null)),
    count(db.from("bulk_qr_batches").select("id", { count: "exact", head: true }).not("revoked_at", "is", null).is("deleted_at", null)),
  ]);
  if (admins.error) throw new Error(admins.error.message);
  if (staff.error) throw new Error(staff.error.message);
  // Engagement from revoked/deleted QR codes stays in their own history and never counts in active analytics.
  const live = new Set(inventory.map((q) => q.id));
  const liveEvents = events.filter((e) => live.has(e.qr_id));
  const opens: DistributionData["opens"] = {};
  for (const e of liveEvents) if (e.event === "link_open") { const o = opens[e.qr_id] ?? { n: 0, last: null }; o.n += 1; if (!o.last || e.created_at > o.last) o.last = e.created_at; opens[e.qr_id] = o; }
  const people = new Map<string, string>();
  for (const s of staff.data ?? []) if (s.user_id) people.set(s.user_id, s.email ?? "");
  for (const a of admins.data ?? []) if (!people.get(a.user_id)) { const u = await db.auth.admin.getUserById(a.user_id); people.set(a.user_id, u.data.user?.email ?? a.user_id); }
  return {
    inventory: inventory as DistQr[], records: records.map(({ bulk_qr_inventory: _inv, ...r }) => r) as DistributionData["records"], batches: batches as DistributionData["batches"],
    campaigns: campaigns.map((c) => ({ ...c, templates: (c.templates && typeof c.templates === "object" && !Array.isArray(c.templates) ? c.templates : {}) as Record<string, string> })) as DistributionData["campaigns"],
    opens, events: liveEvents.map((e) => ({ qr_id: e.qr_id, event: e.event })), leads: leads as Lead[], nfcRequests: requests as DistributionData["nfcRequests"],
    contacts: contacts as DistContact[], salespeople: [...people.entries()].map(([id, email]) => ({ id, email })),
    perms: gate.access.permissions, master: gate.access.master,
    counts: { revoked, recalled, archived, deleted, revokedCampaigns, revokedBatches },
  };
});

const channel = z.enum(["whatsapp", "sms", "email", "social", "copy", "qr_download", "print"]);
export const distAction = auth.inputValidator((d: unknown) => z.object({
  action: z.enum(DIST_ACTIONS),
  ids: z.array(uuid).min(1).max(5000),
  payload: z.object({
    name: z.string().max(100).optional(), contact: z.string().max(255).optional(), email: z.string().max(255).optional(), channel: channel.optional(),
    notes: z.string().max(2000).optional(), message: z.string().max(2000).optional(), reason: z.string().max(300).optional(),
    assignedTo: z.string().uuid().or(z.literal("")).optional(), campaignId: z.string().uuid().or(z.literal("")).optional(),
  }).default({}),
  /** Create Distribution must never overwrite a QR that already has a recipient. */
  createOnly: z.boolean().default(false),
}).parse(d)).handler(async ({ data, context }): Promise<BulkOutcome> => {
  if (data.action === "revoke" && (data.payload.reason ?? "").trim().length < 3) throw new Error("Enter a reason for revoking (at least 3 characters)");
  const perms: PlatformPermission[] = data.action === "delete_qr" ? ["bulk.delete", "revoked.delete"] : [distActionPerm(data.action)];
  const { db } = await need(context, perms, data.action);
  if (data.createOnly) {
    const takenRows: { qr_id: string }[] = [];
    const qrRows: { id: string; qr_id: string; business_id: string | null; deleted_at: string | null; status: string }[] = [];
    for (const chunk of chunkIds(data.ids, 40)) {
      const [taken, qr] = await Promise.all([
        db.from("bulk_qr_recipients").select("qr_id").in("qr_id", chunk).is("deleted_at", null),
        db.from("bulk_qr_inventory").select("id,qr_id,business_id,deleted_at,status").in("id", chunk),
      ]);
      if (taken.error) throw new Error(taken.error.message);
      if (qr.error) throw new Error(qr.error.message);
      takenRows.push(...taken.data);
      qrRows.push(...qr.data);
    }
    const takenSet = new Set(takenRows.map((t) => t.qr_id));
    const blocked = qrRows.find((q) => q.business_id || q.deleted_at || takenSet.has(q.id) || !["available", "shared", "opened"].includes(q.status));
    if (qrRows.length !== data.ids.length) throw new Error("Some selected QR codes no longer exist.");
    if (blocked) throw new Error(`${blocked.qr_id} is no longer available — it was assigned or claimed. Pick another QR code.`);
  }
  const outcomes: BulkOutcome[] = [];
  for (const chunk of chunkIds(data.ids, 200)) {
    const r = await db.rpc("bulk_qr_dist_action", { _actor: context.userId, _action: data.action, _ids: chunk, _payload: data.payload });
    if (r.error) throw new Error(r.error.message);
    outcomes.push(r.data as unknown as BulkOutcome);
  }
  return mergeOutcomes(outcomes);
});

export const groupAction = auth.inputValidator((d: unknown) => z.object({
  target: z.enum(["campaign", "batch"]), id: uuid,
  action: z.enum(GROUP_ACTIONS),
  payload: z.object({
    name: z.string().max(100).optional(), description: z.string().max(1000).optional(), title: z.string().max(200).optional(), notes: z.string().max(500).optional(),
    source: z.string().max(100).optional(), expiresAt: z.string().datetime().or(z.literal("")).optional(), assignedTo: z.string().uuid().or(z.literal("")).optional(),
    templates: z.record(z.enum(["whatsapp", "sms", "email", "social"]), z.string().max(2000)).optional(),
    reason: z.string().max(300).optional(),
  }).default({}),
}).parse(d)).handler(async ({ data, context }) => {
  if (data.action === "revoke" && (data.payload.reason ?? "").trim().length < 3) throw new Error("Enter a reason for revoking (at least 3 characters)");
  const { db } = await need(context, groupActionPerms(data.target, data.action), `${data.target}.${data.action}`);
  const r = await db.rpc("bulk_qr_group_action", { _actor: context.userId, _target: data.target, _id: data.id, _action: data.action, _payload: data.payload });
  if (r.error) throw new Error(r.error.message);
  return r.data as unknown as { ok: boolean; deleted?: number; protected?: number; batchDeleted?: boolean; detachedRecords?: number; revoked?: number };
});

export type QrHistoryItem = { at: string; event: string; channel: string | null; actor: string | null };
export const getQrHistory = auth.inputValidator((d: unknown) => z.object({ id: uuid }).parse(d)).handler(async ({ data, context }) => {
  const { db } = await need(context, "bulk.view", "history");
  const r = await db.from("bulk_qr_events").select("event,channel,actor_id,created_at").eq("qr_id", data.id).order("created_at", { ascending: false }).limit(300);
  if (r.error) throw new Error(r.error.message);
  return r.data.map((e) => ({ at: e.created_at, event: e.event, channel: e.channel, actor: e.actor_id })) as QrHistoryItem[];
});

export type LeadActivity = { id: number; kind: string; body: string; actor_id: string | null; created_at: string };
export const getLeadActivity = auth.inputValidator((d: unknown) => z.object({ id: uuid }).parse(d)).handler(async ({ data, context }) => {
  const { db } = await need(context, ["bulk.leads.view", "bulk.leads.manage"], "lead.activity");
  const r = await db.from("bulk_qr_lead_activity").select("id,kind,body,actor_id,created_at").eq("lead_id", data.id).order("created_at", { ascending: false }).limit(500);
  if (r.error) throw new Error(r.error.message);
  return r.data as LeadActivity[];
});
const text = (n: number) => z.string().max(n);
export const updateLead = auth.inputValidator((d: unknown) => z.object({
  id: uuid,
  patch: z.object({
    name: text(200).optional(), category: text(60).optional(), owner: text(100).optional(), mobile: z.string().trim().refine((v) => /^\+?\d[\d\s\-()]{6,18}\d$/.test(v) && v.replace(/\D/g, "").length >= 8 && v.replace(/\D/g, "").length <= 15, "Enter a valid mobile number (8–15 digits, country code allowed)").optional(),
    whatsapp: whatsappNumberField.optional(), email: text(255).optional(), state: text(100).optional(), district: text(100).optional(), city: text(100).optional(), locality: text(100).optional(),
    address: text(300).optional(), website: text(500).optional(),
    followStatus: z.enum(["new", "contacted", "follow_up", "interested", "not_interested", "converted", "lost"]).optional(),
    assignedTo: z.string().uuid().or(z.literal("")).optional(), followUpAt: z.string().datetime().or(z.literal("")).optional(),
    archived: z.boolean().optional(), duplicate: z.boolean().optional(),
  }).default({}),
  note: z.string().max(2000).default(""), noteKind: z.enum(["note", "call", "whatsapp", "sms", "email", "visit"]).default("note"),
}).parse(d)).handler(async ({ data, context }) => {
  const { db } = await need(context, "bulk.leads.manage", "lead.update");
  const r = await db.rpc("bulk_qr_lead_update", { _actor: context.userId, _lead: data.id, _patch: data.patch, _note: data.note, _note_kind: data.noteKind });
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});

export const deleteBulkQrLeads = auth.inputValidator((d: unknown) => z.object({
  ids: z.array(uuid).min(1).max(5000),
  reason: z.string().trim().max(300).default(""),
}).parse(d)).handler(async ({ data, context }) => {
  const roleRes = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (roleRes.error || roleRes.data !== true) throw new Error("Only Master Admin can permanently delete Bulk QR leads.");
  const client = context.supabase as unknown as {
    rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
  };
  let deleted = 0;
  let activityDeleted = 0;
  // Call directly on the authenticated client receiver so auth.uid() matches Master Admin in Postgres.
  for (const chunk of chunkIds(data.ids, 200)) {
    const r = await client.rpc("master_delete_bulk_qr_leads", { _ids: chunk, _reason: data.reason });
    if (r.error) throw new Error(r.error.message);
    const res = (r.data && typeof r.data === "object" ? r.data : {}) as { deleted?: unknown; activityDeleted?: unknown };
    deleted += Number(res.deleted ?? 0);
    activityDeleted += Number(res.activityDeleted ?? 0);
  }
  return { deleted, activityDeleted };
});

// ---------- Recipient directory ----------
const contactInput = z.object({
  name: z.string().trim().max(100).default(""), mobile: z.string().trim().max(20).refine((v) => !v || (/^\+?\d[\d\s\-()]{6,18}\d$/.test(v) && v.replace(/\D/g, "").length >= 8 && v.replace(/\D/g, "").length <= 15), "Enter a valid mobile number (8–15 digits, country code allowed)").default(""),
  email: z.string().trim().max(255).refine((v) => !v || z.string().email().safeParse(v).success, "Enter a valid email").default(""),
  business_name: z.string().trim().max(200).default(""), city: z.string().trim().max(100).default(""), notes: z.string().max(2000).default(""), opted_out: z.boolean().default(false),
}).refine((v) => v.mobile || v.email, "Add a mobile number or email");
export const saveContact = auth.inputValidator((d: unknown) => z.object({ id: uuid.optional(), contact: contactInput }).parse(d)).handler(async ({ data, context }) => {
  const { db } = await need(context, "bulk.recipients.manage", "contact.save");
  const r = data.id
    ? await db.from("bulk_qr_contacts").update({ ...data.contact, updated_at: new Date().toISOString() }).eq("id", data.id).is("deleted_at", null).select("id")
    : await db.from("bulk_qr_contacts").insert({ ...data.contact, created_by: context.userId }).select("id");
  if (r.error) throw new Error(r.error.code === "23505" ? "A recipient with this mobile number already exists" : r.error.message);
  if (r.data.length !== 1) throw new Error("Recipient not found");
  return { id: r.data[0]!.id };
});
export const removeContact = auth.inputValidator((d: unknown) => z.object({ id: uuid }).parse(d)).handler(async ({ data, context }) => {
  const { db } = await need(context, "bulk.recipients.manage", "contact.remove");
  const r = await db.from("bulk_qr_contacts").update({ deleted_at: new Date().toISOString() }).eq("id", data.id).is("deleted_at", null).select("id");
  if (r.error) throw new Error(r.error.message);
  return { removed: r.data.length };
});
/** Imports skip rows whose mobile already exists (counted as duplicates), so a re-import never creates copies. */
export const importContacts = auth.inputValidator((d: unknown) => z.object({ rows: z.array(z.object({ name: z.string(), mobile: z.string(), email: z.string(), business_name: z.string(), city: z.string() })).min(1).max(5000) }).parse(d)).handler(async ({ data, context }) => {
  const { db } = await need(context, "bulk.recipients.manage", "contact.import");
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
  for (const chunk of chunkIds(rows, 200)) {
    const r = await db.from("bulk_qr_contacts").insert(chunk);
    if (r.error) throw new Error(r.error.message);
  }
  return { added: rows.length, duplicates, invalid };
});

// ---------- Admin notification centre ----------
export type AdminNotification = { id: string; category: string; title: string; body: string; business_name: string | null; lead_id: string | null; lead_code: string | null; inventory_id: string | null; qr_id: string | null; batch_id: string | null; campaign_id: string | null; status: string; link: string | null; created_at: string; read: boolean };
export const getAdminNotifications = auth.inputValidator((d: unknown) => z.object({ category: z.string().max(40).default(""), search: z.string().max(100).default(""), limit: z.number().int().min(1).max(500).default(100) }).parse(d)).handler(async ({ data, context }) => {
  const { db } = await need(context, "bulk.notifications.view", "notifications");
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
  const reads = ids.length ? await db.from("admin_notification_reads").select("notification_id").eq("user_id", context.userId) : { data: [], error: null };
  if (reads.error) throw new Error(reads.error.message);
  const readSet = new Set((reads.data ?? []).map((r) => r.notification_id));
  const unread = await db.rpc("admin_notification_unread", { _user: context.userId });
  if (unread.error) throw new Error(unread.error.message);
  return { items: list.data.map((n) => ({ ...n, read: readSet.has(n.id) })) as AdminNotification[], unread: Number(unread.data ?? 0), muted };
});
export const markNotificationsRead = auth.inputValidator((d: unknown) => z.object({ ids: z.array(uuid).max(500).default([]), all: z.boolean().default(false) }).parse(d)).handler(async ({ data, context }) => {
  const { db } = await need(context, "bulk.notifications.view", "notifications.read");
  let ids = data.ids;
  if (data.all) ids = (await readAllPages((a, b) => db.from("admin_notifications").select("id").order("id").range(a, b))).map((r) => r.id);
  for (let i = 0; i < ids.length; i += 500) {
    const r = await db.from("admin_notification_reads").upsert(ids.slice(i, i + 500).map((id) => ({ notification_id: id, user_id: context.userId })), { onConflict: "notification_id,user_id", ignoreDuplicates: true });
    if (r.error) throw new Error(r.error.message);
  }
  return { marked: ids.length };
});
export const setNotificationMutes = auth.inputValidator((d: unknown) => z.object({ muted: z.array(z.enum(["inventory", "leads", "registrations", "free_basic", "smart", "trial", "paid", "enquiries", "nfc", "distribution", "system"])).max(11) }).parse(d)).handler(async ({ data, context }) => {
  const { db } = await need(context, "bulk.notifications.view", "notifications.mute");
  const r = await db.from("admin_notification_prefs").upsert({ user_id: context.userId, muted: data.muted, updated_at: new Date().toISOString() });
  if (r.error) throw new Error(r.error.message);
  return { ok: true };
});
