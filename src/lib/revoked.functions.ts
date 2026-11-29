import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "./complete-read";
import { requirePerm } from "./admin-perms.server";

/**
 * Revoked & retired records (Smart Connect and Bulk QR Distribution). Only reachable through these permission-checked
 * server functions; normal lists never contain revoked records.
 */
const auth = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]);

export type RevokedSmartCode = { id: string; code: string; kind: string; label: string; business_id: string | null; business_name: string | null; batch_id: string | null; batch_name: string | null; status_before: string | null; reason: string; revoked_at: string | null; revoked_by: string | null };
export type RevokedSmartBatch = { id: string; name: string; reason: string; revoked_at: string; revoked_by: string | null; quantity: number };
export type RetiredSmartCode = { id: string; code: string; kind: string; reason: string; retired_at: string; batch_name: string | null };
export type RevokedBulkQr = {
  id: string; qr_id: string; batch_id: string; batch_name: string | null; campaign_id: string | null; campaign_name: string | null; status: string; status_before: string | null;
  reason: string; revoked_at: string | null; revoked_by: string | null; business_id: string | null; lead_code: string | null;
  recipient: { name: string; contact: string; email: string; channel: string; send_count: number; last_sent_at: string | null } | null;
};
export type RevokedBulkGroup = { id: string; name: string; campaign_id: string | null; campaign_name: string | null; reason: string; revoked_at: string | null; revoked_by: string | null; codes: number };
export type RevokedData = {
  smartCodes: RevokedSmartCode[]; smartBatches: RevokedSmartBatch[]; retired: RetiredSmartCode[];
  bulkQrs: RevokedBulkQr[]; recalled: RevokedBulkQr[]; bulkCampaigns: RevokedBulkGroup[]; bulkBatches: RevokedBulkGroup[];
  admins: Record<string, string>; perms: string[]; master: boolean;
};

export const getRevokedRecords = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<RevokedData> =>
  loadRevoked(await requirePerm(context, "revoked.view", { module: "admin", action: "revoked.view" })));

async function loadRevoked(gate: Awaited<ReturnType<typeof requirePerm>>): Promise<RevokedData> {
  const db = gate.db;
  const [codes, sBatches, retired, inv, campaigns, batches, recipients, leads, admins, mains] = await Promise.all([
    readAllPages((a, b) => db.from("smart_codes").select("id,code,kind,label,business_id,batch_id,status_before_remove,remove_reason,removed_at,removed_by").eq("removed_mode", "revoked").is("retired_at", null).is("deleted_at", null).order("removed_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("smart_batches").select("id,name,quantity,revoke_reason,revoked_at,revoked_by").not("revoked_at", "is", null).is("deleted_at", null).order("revoked_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("smart_codes").select("id,code,kind,remove_reason,retired_at,batch_id").not("retired_at", "is", null).is("deleted_at", null).order("retired_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_inventory").select("id,qr_id,batch_id,status,status_before_revoke,revoke_reason,revoked_at,revoked_by,business_id").in("status", ["revoked", "recalled"]).is("deleted_at", null).order("revoked_at", { ascending: false }).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_campaigns").select("id,name,status,revoke_reason,revoked_at,revoked_by").is("deleted_at", null).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_batches").select("id,name,campaign_id,revoke_reason,revoked_at,revoked_by").is("deleted_at", null).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_recipients").select("qr_id,name,contact,email,channel,send_count,last_sent_at,recalled_at,bulk_qr_inventory!inner(status)").is("deleted_at", null).in("bulk_qr_inventory.status", ["revoked", "recalled"]).order("id").range(a, b)),
    readAllPages((a, b) => db.from("bulk_qr_leads").select("inventory_id,lead_code").not("inventory_id", "is", null).order("id").range(a, b)),
    db.from("platform_admins").select("user_id,email"),
    db.from("user_roles").select("user_id").eq("role", "admin"),
  ]);
  if (admins.error) throw new Error(admins.error.message);
  if (mains.error) throw new Error(mains.error.message);
  const people: Record<string, string> = {};
  for (const a of admins.data) if (a.user_id) people[a.user_id] = a.email;
  for (const m of mains.data) if (!people[m.user_id]) { const u = await db.auth.admin.getUserById(m.user_id); people[m.user_id] = u.data.user?.email ?? "Main admin"; }
  const bizIds = [...new Set(codes.map((c) => c.business_id).filter((x): x is string => !!x))];
  const biz = bizIds.length ? await db.from("businesses").select("id,name").in("id", bizIds) : { data: [], error: null };
  if (biz.error) throw new Error(biz.error.message);
  const bizName = new Map((biz.data ?? []).map((b) => [b.id, b.name]));
  const sBatchIds = [...new Set([...codes, ...retired].map((c) => c.batch_id).filter((x): x is string => !!x))];
  const sb = sBatchIds.length ? await db.from("smart_batches").select("id,name").in("id", sBatchIds) : { data: [], error: null };
  if (sb.error) throw new Error(sb.error.message);
  const sBatchName = new Map((sb.data ?? []).map((b) => [b.id, b.name]));
  const camp = new Map(campaigns.map((c) => [c.id, c]));
  const bat = new Map(batches.map((b) => [b.id, b]));
  const rec = new Map(recipients.map((r) => [r.qr_id, r]));
  const leadCode = new Map(leads.map((l) => [l.inventory_id, l.lead_code]));
  const toBulk = (q: (typeof inv)[number]): RevokedBulkQr => {
    const b = bat.get(q.batch_id); const c = b ? camp.get(b.campaign_id) : undefined; const r = rec.get(q.id);
    return {
      id: q.id, qr_id: q.qr_id, batch_id: q.batch_id, batch_name: b?.name ?? null, campaign_id: c?.id ?? null, campaign_name: c?.name ?? null, status: q.status,
      status_before: q.status_before_revoke, reason: q.revoke_reason, revoked_at: q.status === "recalled" ? r?.recalled_at ?? null : q.revoked_at, revoked_by: q.revoked_by,
      business_id: q.business_id, lead_code: leadCode.get(q.id) ?? null,
      recipient: r ? { name: r.name, contact: r.contact, email: r.email, channel: r.channel, send_count: r.send_count, last_sent_at: r.last_sent_at } : null,
    };
  };
  const codesPer = (pred: (q: (typeof inv)[number]) => boolean) => inv.filter((q) => q.status === "revoked" && pred(q)).length;
  return {
    smartCodes: codes.map((c) => ({ id: c.id, code: c.code, kind: c.kind, label: c.label, business_id: c.business_id, business_name: c.business_id ? bizName.get(c.business_id) ?? null : null, batch_id: c.batch_id, batch_name: c.batch_id ? sBatchName.get(c.batch_id) ?? null : null, status_before: c.status_before_remove, reason: c.remove_reason, revoked_at: c.removed_at, revoked_by: c.removed_by })),
    smartBatches: sBatches.map((b) => ({ id: b.id, name: b.name, quantity: b.quantity, reason: b.revoke_reason, revoked_at: b.revoked_at as string, revoked_by: b.revoked_by })),
    retired: retired.map((c) => ({ id: c.id, code: c.code, kind: c.kind, reason: c.remove_reason, retired_at: c.retired_at as string, batch_name: c.batch_id ? sBatchName.get(c.batch_id) ?? null : null })),
    bulkQrs: inv.filter((q) => q.status === "revoked").map(toBulk),
    recalled: inv.filter((q) => q.status === "recalled").map(toBulk),
    bulkCampaigns: campaigns.filter((c) => c.status === "revoked").map((c) => ({ id: c.id, name: c.name, campaign_id: c.id, campaign_name: c.name, reason: c.revoke_reason, revoked_at: c.revoked_at, revoked_by: c.revoked_by, codes: codesPer((q) => camp.get(bat.get(q.batch_id)?.campaign_id ?? "")?.id === c.id) })),
    bulkBatches: batches.filter((b) => b.revoked_at).map((b) => ({ id: b.id, name: b.name, campaign_id: b.campaign_id, campaign_name: camp.get(b.campaign_id)?.name ?? null, reason: b.revoke_reason, revoked_at: b.revoked_at, revoked_by: b.revoked_by, codes: codesPer((q) => q.batch_id === b.id) })),
    admins: people, perms: gate.access.permissions, master: gate.access.master,
  };
}

export type RevocationEvent = { id: number; at: string; actor: string | null; actor_role: string; permission: string; module: string; action: string; target_type: string; target_label: string; batch_id: string | null; campaign_id: string | null; business_id: string | null; prev_status: string; new_status: string; reason: string; result: string };
export const getRevocationHistory = auth.inputValidator((d: unknown) => z.object({ module: z.enum(["all", "smart", "bulk"]).default("all") }).parse(d)).handler(async ({ data, context }) => {
  const { db } = await requirePerm(context, ["revoked.history", "bulk.audit.view"], { module: "admin", action: "revoked.history" });
  let q = db.from("admin_action_audit").select("id,created_at,actor_id,actor_role,permission,module,action,target_type,target_label,batch_id,campaign_id,business_id,prev_status,new_status,reason,result")
    .or("action.in.(revoke,restore_revoked,restore),prev_status.eq.revoked,new_status.eq.revoked,result.eq.denied").order("created_at", { ascending: false }).limit(3000);
  if (data.module !== "all") q = q.eq("module", data.module);
  const r = await q;
  if (r.error) throw new Error(r.error.message);
  return r.data.map((e) => ({ id: e.id, at: e.created_at, actor: e.actor_id, actor_role: e.actor_role, permission: e.permission, module: e.module, action: e.action, target_type: e.target_type, target_label: e.target_label, batch_id: e.batch_id, campaign_id: e.campaign_id, business_id: e.business_id, prev_status: e.prev_status, new_status: e.new_status, reason: e.reason, result: e.result })) as RevocationEvent[];
});

type Outcome = { id: string; label: string; outcome: "processed" | "skipped" | "protected" | "failed"; reason: string };
const kind = z.enum(["bulk_qr", "bulk_campaign", "bulk_batch", "smart_qr", "smart_batch"]);

/** Restore eligible revoked records. Bulk QR invitations get a brand-new secure link; the old one never works again. */
export const restoreRevoked = auth.inputValidator((d: unknown) => z.object({ kind, ids: z.array(z.string().uuid()).min(1).max(100) }).parse(d)).handler(async ({ data, context }): Promise<Outcome[]> => {
  const { db } = await requirePerm(context, "revoked.restore", { module: data.kind.startsWith("smart") ? "smart" : "bulk", action: "restore", target: data.kind });
  const out: Outcome[] = [];
  if (data.kind === "bulk_qr") {
    const { newInvitationToken } = await import("./bulk-qr/token.server");
    for (const id of data.ids) {
      const t = await newInvitationToken();
      const r = await db.rpc("bulk_qr_restore_revoked", { _actor: context.userId, _id: id, _hash: t.hash, _cipher: t.ciphertext, _iv: t.iv });
      if (r.error) out.push({ id, label: id, outcome: "failed", reason: r.error.message });
      else { const v = r.data as { qrId: string | null; outcome: Outcome["outcome"]; reason: string }; out.push({ id, label: v.qrId ?? id, outcome: v.outcome, reason: v.reason }); }
    }
  } else if (data.kind === "bulk_campaign" || data.kind === "bulk_batch") {
    for (const id of data.ids) {
      const r = await db.rpc("bulk_qr_group_action", { _actor: context.userId, _target: data.kind === "bulk_campaign" ? "campaign" : "batch", _id: id, _action: "restore_revoked", _payload: {} });
      out.push({ id, label: id, outcome: r.error ? "skipped" : "processed", reason: r.error?.message ?? "" });
    }
  } else if (data.kind === "smart_qr") {
    const r = await context.supabase.rpc("smart_codes_bulk", { _ids: data.ids, _action: "restore_revoked", _reason: "" });
    if (r.error) throw new Error(r.error.message);
    const v = r.data as { skipped: { id: string; code: string; reason: string }[] };
    const skipped = new Map(v.skipped.map((s) => [s.id, s]));
    for (const id of data.ids) { const s = skipped.get(id); out.push({ id, label: s?.code ?? id, outcome: s ? "skipped" : "processed", reason: s?.reason ?? "" }); }
  } else {
    for (const id of data.ids) {
      const r = await context.supabase.rpc("smart_batch_revoke", { _batch: id, _action: "restore", _reason: "" });
      out.push({ id, label: id, outcome: r.error ? "skipped" : "processed", reason: r.error?.message ?? "" });
    }
  }
  return out;
});

/** Move eligible revoked QR codes to Deleted (IDs are never reused; history is kept). Permanent purge stays switched off until a retention period is set. */
export const deleteRevoked = auth.inputValidator((d: unknown) => z.object({ kind: z.enum(["bulk_qr", "smart_qr"]), ids: z.array(z.string().uuid()).min(1).max(500), reason: z.string().trim().min(3, "Enter a reason (at least 3 characters)").max(300) }).parse(d)).handler(async ({ data, context }): Promise<Outcome[]> => {
  const gate = await requirePerm(context, "revoked.delete", { module: data.kind === "smart_qr" ? "smart" : "bulk", action: "delete_revoked" });
  const { db } = gate;
  if (data.kind === "bulk_qr") {
    // Revoked QR codes still linked to an activated business can be moved to Deleted only by admins holding the override permission.
    const payload: Record<string, string> = { reason: data.reason };
    if (gate.access.master || gate.access.permissions.includes("bulk.activated.override")) payload["override"] = "true";
    const r = await db.rpc("bulk_qr_dist_action", { _actor: context.userId, _action: "delete_qr", _ids: data.ids, _payload: payload });
    if (r.error) throw new Error(r.error.message);
    return (r.data as unknown as { results: { id: string; qrId: string | null; outcome: Outcome["outcome"]; reason: string }[] }).results.map((x) => ({ id: x.id, label: x.qrId ?? x.id, outcome: x.outcome, reason: x.reason }));
  }
  const r = await context.supabase.rpc("smart_codes_bulk", { _ids: data.ids, _action: "soft_delete", _reason: data.reason });
  if (r.error) throw new Error(r.error.message);
  const v = r.data as { skipped: { id: string; code: string; reason: string }[] };
  const skipped = new Map(v.skipped.map((s) => [s.id, s]));
  return data.ids.map((id) => { const s = skipped.get(id); return { id, label: s?.code ?? id, outcome: s ? "skipped" : "processed", reason: s?.reason ?? "" }; });
});

/** Export needs its own permission, checked here — viewing alone does not allow downloading. */
export const exportRevoked = createServerFn({ method: "GET" }).middleware([requireSupabaseAuth]).handler(async ({ context }): Promise<RevokedData> =>
  loadRevoked(await requirePerm(context, "revoked.export", { module: "admin", action: "revoked.export" })));
