// Master Admin referral dispute tools: list attribution records and correct them through admin_correct_referral (Master Admin only, audited).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

async function adminDb(context: { supabase: unknown; userId: string }) {
  const sb = context.supabase as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }> };
  const [master, growth] = await Promise.all([
    sb.rpc.call(context.supabase, "has_role", { _user_id: context.userId, _role: "admin" }),
    sb.rpc.call(context.supabase, "has_platform_permission", { _perm: "growth.manage" }),
  ]);
  if (!master.data && !growth.data) throw new Error("Missing permission: Growth & Revenue (growth.manage) required to manage referral disputes");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export const referralDisputes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { q?: string }) => z.object({ q: z.string().trim().max(120).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await adminDb(context);
    const q = (data.q ?? "").replace(/[%,()]/g, "");
    let bizIds: string[] | null = null;
    if (q) {
      const [bs, owners, codes] = await Promise.all([
        db.from("businesses").select("id").or(`name.ilike.%${q}%,id.ilike.%${q}%,bid.ilike.%${q}%`).limit(100),
        db.from("business_owners").select("business_id").ilike("email", `%${q}%`).limit(100),
        db.from("referral_codes").select("id, affiliate_id, affiliates!inner(code, name, email)").not("affiliate_id", "is", null).or(`code.ilike.%${q}%`).limit(50),
      ]);
      const affMatch = await db.from("affiliates").select("id").or(`code.ilike.%${q}%,name.ilike.%${q}%,email.ilike.%${q}%,id.eq.${/^[0-9a-f-]{36}$/i.test(q) ? q : "00000000-0000-0000-0000-000000000000"}`).limit(50);
      const codeIds = [...(codes.data ?? []).map((c) => c.id)];
      if (affMatch.data?.length) { const more = await db.from("referral_codes").select("id").in("affiliate_id", affMatch.data.map((a) => a.id)); codeIds.push(...(more.data ?? []).map((c) => c.id)); }
      const viaCode = codeIds.length ? (await db.from("platform_referrals").select("referred_business_id").in("code_id", codeIds)).data ?? [] : [];
      bizIds = [...new Set([...(bs.data ?? []).map((b) => b.id), ...(owners.data ?? []).map((o) => o.business_id), ...viaCode.map((r) => r.referred_business_id)])].slice(0, 200);
      if (!bizIds.length) return { rows: [] };
    } else {
      const recent = await db.from("platform_referrals").select("referred_business_id").order("created_at", { ascending: false }).limit(100);
      bizIds = (recent.data ?? []).map((r) => r.referred_business_id);
      if (!bizIds.length) return { rows: [] };
    }
    const payRows = await db.from("subscription_payments").select("id").in("business_id", bizIds);
    const payIds = (payRows.data ?? []).map((p) => p.id);
    const [bs, owners, refs, pays, comms, corr] = await Promise.all([
      db.from("businesses").select("id, bid, name, city, created_at, subscription_status").in("id", bizIds),
      db.from("business_owners").select("business_id, email").in("business_id", bizIds),
      db.from("platform_referrals").select("id, code_id, referred_business_id, status, reason, created_at, decided_at").in("referred_business_id", bizIds),
      db.from("subscription_payments").select("id, business_id, amount_paise, plan_id, status, created_at, paid_at").in("business_id", bizIds).order("created_at", { ascending: false }),
      payIds.length
        ? db.from("affiliate_commissions").select("id, affiliate_id, referral_id, payment_id, amount_paise, status, note, created_at").in("payment_id", payIds)
        : Promise.resolve({ data: [] as { id: string; affiliate_id: string; referral_id: string | null; payment_id: string; amount_paise: number; status: string; note: string; created_at: string }[], error: null }),
      db.from("affiliate_referral_corrections").select("*").in("business_id", bizIds).order("created_at", { ascending: false }),
    ]);
    const codeIds = [...new Set([...(refs.data ?? []).map((r) => r.code_id), ...(corr.data ?? []).flatMap((c) => [c.previous_code_id, c.new_code_id])].filter((x): x is string => !!x))];
    const codes = codeIds.length ? (await db.from("referral_codes").select("id, code, affiliate_id").in("id", codeIds)).data ?? [] : [];
    const affIds = [...new Set([...codes.map((c) => c.affiliate_id), ...(comms.data ?? []).map((c) => c.affiliate_id)].filter((x): x is string => !!x))];
    const affs = affIds.length ? (await db.from("affiliates").select("id, name, code").in("id", affIds)).data ?? [] : [];
    const codeById = new Map(codes.map((c) => [c.id, c])); const affById = new Map(affs.map((a) => [a.id, a]));
    const label = (codeId: string | null) => { const c = codeId ? codeById.get(codeId) : null; const a = c?.affiliate_id ? affById.get(c.affiliate_id) : null; return c ? `${a?.name ?? "Business referral"} (${c.code})` : null; };
    const rows = (bs.data ?? []).map((b) => {
      const ref = (refs.data ?? []).find((r) => r.referred_business_id === b.id) ?? null;
      const payments = (pays.data ?? []).filter((p) => p.business_id === b.id);
      const pIds = new Set(payments.map((p) => p.id));
      return {
        id: b.id, bid: b.bid, name: b.name, city: b.city, registered_at: b.created_at, subscription_status: b.subscription_status,
        owner_emails: (owners.data ?? []).filter((o) => o.business_id === b.id).map((o) => o.email),
        referral: ref ? { id: ref.id, status: ref.status, reason: ref.reason, created_at: ref.created_at, decided_at: ref.decided_at, partner: label(ref.code_id), is_affiliate: !!codeById.get(ref.code_id)?.affiliate_id } : null,
        payments: payments.map((p) => ({ id: p.id, amount_paise: p.amount_paise, plan_id: p.plan_id, status: p.status, at: p.paid_at ?? p.created_at })),
        commissions: (comms.data ?? []).filter((c) => pIds.has(c.payment_id)).map((c) => ({ id: c.id, partner: affById.get(c.affiliate_id)?.name ?? "—", amount_paise: c.amount_paise, status: c.status, note: c.note, created_at: c.created_at })),
        history: (corr.data ?? []).filter((c) => c.business_id === b.id).map((c) => ({ id: c.id, action: c.action, from: label(c.previous_code_id), to: label(c.new_code_id), reason: c.reason, note: c.admin_note, at: c.created_at, pending_rejected: c.pending_rejected, settled_kept: c.settled_kept, commissions_created: c.commissions_created })),
      };
    });
    return { rows };
  });

export const correctReferral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    businessId: z.string().min(4).max(20), action: z.enum(["assign", "reassign", "remove", "note"]),
    code: z.string().trim().max(40).default(""), reason: z.string().trim().min(5, "Enter a reason (at least 5 characters)").max(500), note: z.string().trim().max(1000).default(""),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await adminDb(context);
    // Called with the admin's own session so the database re-checks Master Admin and records who made the change.
    const { data: res, error } = await context.supabase.rpc("admin_correct_referral", { _business_id: data.businessId, _action: data.action, _code: data.code, _reason: data.reason, _note: data.note });
    if (error) throw new Error(error.message);
    return res as { pending_rejected: number; settled_kept: number; commissions_created: number };
  });

/** Master Admin permanently deletes a business's referral record (and optionally its correction history). */
export const deleteReferralRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; clearHistory?: boolean }) =>
    z.object({ businessId: z.string().min(4).max(32), clearHistory: z.boolean().optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await adminDb(context);
    const [{ data: ref, error: rErr }, { data: hist, error: hErr }] = await Promise.all([
      db.from("platform_referrals").select("*").eq("referred_business_id", data.businessId).maybeSingle(),
      db.from("affiliate_referral_corrections").select("*").eq("business_id", data.businessId),
    ]);
    if (rErr) throw new Error(rErr.message);
    if (hErr) throw new Error(hErr.message);
    if (!ref && !(data.clearHistory && hist?.length)) {
      throw new Error("No referral record found to delete.");
    }
    if (ref) {
      const { error: u1 } = await db.from("affiliate_commissions").update({ referral_id: null }).eq("referral_id", ref.id);
      if (u1) throw new Error(u1.message);
      const { error: u2 } = await db.from("affiliate_referral_corrections").update({ referral_id: null }).eq("referral_id", ref.id);
      if (u2) throw new Error(u2.message);
      const { error: dRef } = await db.from("platform_referrals").delete().eq("id", ref.id);
      if (dRef) throw new Error(dRef.message);
    }
    let deletedHistory = 0;
    if (data.clearHistory && hist?.length) {
      const { error: dHist } = await db.from("affiliate_referral_corrections").delete().eq("business_id", data.businessId);
      if (dHist) throw new Error(dHist.message);
      deletedHistory = hist.length;
    }
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: data.businessId,
      action: "growth.referral_dispute_deleted",
      details: { referral: ref, deleted_history: deletedHistory, history_snapshots: data.clearHistory ? (hist ?? []).slice(0, 50) : [] },
    });
    return { deletedReferral: Boolean(ref), deletedHistory };
  });

/** Master Admin permanently deletes one referral dispute correction history entry. */
export const deleteReferralCorrection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await adminDb(context);
    const { data: row, error: rErr } = await db.from("affiliate_referral_corrections").select("*").eq("id", data.id).maybeSingle();
    if (rErr) throw new Error(rErr.message);
    if (!row) throw new Error("Correction history entry not found.");
    const { error } = await db.from("affiliate_referral_corrections").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: row.business_id,
      action: "growth.referral_correction_deleted",
      details: { snapshot: row },
    });
    return { ok: true };
  });
