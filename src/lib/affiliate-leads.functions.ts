// Affiliate leads (affiliate submits, admin reviews) and per-coupon performance for Master Admin.
// Writes go through definer functions; reads are limited by RLS to the affiliate's own rows or growth managers.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LEAD_STATUSES, couponPerformance } from "./affiliate-rules";
import { requireGrowthAdmin } from "./growth-admin-auth.server";
import { readAllPages } from "./complete-read";

const leadSchema = z.object({
  businessName: z.string().trim().min(2).max(150), contactName: z.string().trim().max(120), phone: z.string().trim().min(6).max(20), whatsapp: z.string().trim().max(20).default(""),
  email: z.union([z.literal(""), z.string().trim().email().max(255)]), category: z.string().trim().max(100), city: z.string().trim().max(100),
  state: z.string().trim().max(100), website: z.string().trim().max(300), notes: z.string().trim().max(1000),
  followUpOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
});

export const submitAffiliateLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof leadSchema>) => leadSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("submit_affiliate_lead", {
      _business_name: data.businessName, _contact_name: data.contactName, _phone: data.phone, _whatsapp: data.whatsapp, _email: data.email, _category: data.category,
      _city: data.city, _state: data.state, _website: data.website, _notes: data.notes, _follow_up_on: (data.followUpOn || null) as string,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const myAffiliateLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: aff, error: affErr } = await context.supabase.from("affiliates").select("id").eq("user_id", context.userId).maybeSingle();
    if (affErr) throw new Error(affErr.message);
    if (!aff) return [];
    const { data, error } = await context.supabase.from("affiliate_leads")
      .select("id, business_name, contact_name, phone, whatsapp, city, category, status, affiliate_note, follow_up_on, created_at").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).limit(1000);
    if (error) throw new Error(error.message);
    const { data: hist, error: he } = await context.supabase.rpc("my_affiliate_lead_history");
    if (he) throw new Error(he.message);
    return (data ?? []).map((l) => ({ ...l, history: (hist ?? []).filter((h) => h.lead_id === l.id) }));
  });

export const adminAffiliateLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, isMasterAdmin } = await requireGrowthAdmin(context);
    const rows = await readAllPages((from, to) =>
      db.from("affiliate_leads")
        .select("*, affiliates(name, email), affiliate_lead_history(id, old_status, new_status, admin_remark, affiliate_note, created_at)")
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    );
    return { isMasterAdmin, rows };
  });

export const deleteAffiliateLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, isMasterAdmin } = await requireGrowthAdmin(context);
    if (!isMasterAdmin) throw new Error("Only Master Admin can delete affiliate leads.");
    const { data: row, error: rErr } = await db.from("affiliate_leads").select("*").eq("id", data.id).maybeSingle();
    if (rErr) throw new Error(rErr.message);
    if (!row) throw new Error("Lead not found.");
    const { error } = await db.from("affiliate_leads").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    const { error: auditErr } = await db.from("audit_logs").insert({
      actor_id: context.userId,
      action: "growth.affiliate_lead_deleted",
      details: { snapshot: row },
    });
    if (auditErr) {
      console.error("[affiliate-leads] audit_logs insert failed (lead deleted):", auditErr.message);
      throw new Error(`Affiliate lead deleted, but audit log failed: ${auditErr.message}`);
    }
    return { ok: true };
  });

export const updateAffiliateLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: string; adminRemark: string; affiliateNote: string }) => z.object({ id: z.string().uuid(), status: z.enum(LEAD_STATUSES), adminRemark: z.string().max(1000), affiliateNote: z.string().max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    await requireGrowthAdmin(context);
    const { error } = await context.supabase.rpc("update_affiliate_lead", { _id: data.id, _status: data.status, _admin_remark: data.adminRemark, _affiliate_note: data.affiliateNote });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const couponReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, isMasterAdmin } = await requireGrowthAdmin(context);
    const [all, coupons] = await Promise.all([
      readAllPages((from, to) =>
        db.from("coupon_redemptions").select("coupon_id, status, discount_paise, payment_id").order("created_at").order("id").range(from, to),
      ),
      readAllPages((from, to) =>
        db.from("coupons").select("id, code, description, status, affiliate_id, used_count, total_limit, expires_at").order("created_at", { ascending: false }).order("id").range(from, to),
      ),
    ]);
    const ids = [...new Set(all.map((r) => r.payment_id).filter((x): x is string => !!x))];
    const pays: { id: string; status: string; amount_paise: number; refunded_paise: number }[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.from("subscription_payments").select("id, status, amount_paise, refunded_paise").in("id", ids.slice(i, i + 200));
      if (error) throw new Error(error.message);
      pays.push(...(data ?? []));
    }
    const perf = couponPerformance(all, pays);
    return { isMasterAdmin, rows: coupons.map((c) => ({ ...c, ...(perf[c.id] ?? { redemptions: 0, reversed: 0, discountPaise: 0, revenuePaise: 0 }) })) };
  });

export const attributionSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, isMasterAdmin } = await requireGrowthAdmin(context);
    const [s, d] = await Promise.all([
      db.from("growth_settings").select("attribution_strategy, attribution_window_days, coupon_reminder_days").eq("id", 1).maybeSingle(),
      db.from("affiliate_attribution_decisions").select("id, business_id, coupon_code, strategy, reason, created_at, credited:affiliates!affiliate_attribution_decisions_credited_affiliate_id_fkey(name)").order("created_at", { ascending: false }).limit(200),
    ]);
    if (s.error) throw new Error(s.error.message);
    if (d.error) throw new Error(d.error.message);
    return { isMasterAdmin, strategy: s.data?.attribution_strategy ?? "link", windowDays: s.data?.attribution_window_days ?? 30, reminderDays: s.data?.coupon_reminder_days ?? [7, 1], decisions: d.data ?? [] };
  });

export const deleteAttributionDecision = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, isMasterAdmin } = await requireGrowthAdmin(context);
    if (!isMasterAdmin) throw new Error("Only Master Admin can delete attribution decisions.");
    const { data: row, error: rErr } = await db.from("affiliate_attribution_decisions").select("*").eq("id", data.id).maybeSingle();
    if (rErr) throw new Error(rErr.message);
    if (!row) throw new Error("Decision not found.");
    const { error } = await db.from("affiliate_attribution_decisions").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    const { error: auditErr } = await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: row.business_id,
      action: "growth.attribution_decision_deleted",
      details: { snapshot: row },
    });
    if (auditErr) {
      console.error("[affiliate-leads] audit_logs insert failed (decision deleted):", auditErr.message);
      throw new Error(`Attribution decision deleted, but audit log failed: ${auditErr.message}`);
    }
    return { ok: true };
  });

export const clearAttributionDecisions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, isMasterAdmin } = await requireGrowthAdmin(context);
    if (!isMasterAdmin) throw new Error("Only Master Admin can clear attribution decisions.");
    const { count, error } = await db.from("affiliate_attribution_decisions").delete({ count: "exact" }).not("id", "is", null);
    if (error) throw new Error(error.message);
    const { error: auditErr } = await db.from("audit_logs").insert({
      actor_id: context.userId,
      action: "growth.attribution_decisions_cleared",
      details: { deleted: count ?? 0 },
    });
    if (auditErr) {
      console.error("[affiliate-leads] audit_logs insert failed (decisions cleared):", auditErr.message);
      throw new Error(`Attribution decisions cleared, but audit log failed: ${auditErr.message}`);
    }
    return { deleted: count ?? 0 };
  });

export const saveAttributionSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { strategy: string; windowDays: number; reminderDays: number[] }) => z.object({
    strategy: z.enum(["link", "coupon", "first", "last"]), windowDays: z.number().int().min(1).max(365), reminderDays: z.array(z.number().int().min(1).max(90)).min(1).max(5),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    const { error } = await db.from("growth_settings").update({
      attribution_strategy: data.strategy, attribution_window_days: data.windowDays, coupon_reminder_days: [...new Set(data.reminderDays)].sort((a, b) => b - a), updated_at: new Date().toISOString(),
    }).eq("id", 1);
    if (error) throw new Error(error.message);
    return { ok: true };
  });
