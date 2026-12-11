// Affiliate leads (affiliate submits, admin reviews) and per-coupon performance for Master Admin.
// Writes go through definer functions; reads are limited by RLS to the affiliate's own rows or growth managers.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LEAD_STATUSES, couponPerformance } from "./affiliate-rules";

const leadSchema = z.object({
  businessName: z.string().trim().min(2).max(150), contactName: z.string().trim().max(120), phone: z.string().trim().min(6).max(20),
  email: z.union([z.literal(""), z.string().trim().email().max(255)]), category: z.string().trim().max(100), city: z.string().trim().max(100),
  state: z.string().trim().max(100), website: z.string().trim().max(300), notes: z.string().trim().max(1000),
  followUpOn: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
});

export const submitAffiliateLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof leadSchema>) => leadSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("submit_affiliate_lead", {
      _business_name: data.businessName, _contact_name: data.contactName, _phone: data.phone, _email: data.email, _category: data.category,
      _city: data.city, _state: data.state, _website: data.website, _notes: data.notes, _follow_up_on: (data.followUpOn || null) as string,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const myAffiliateLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: aff } = await context.supabase.from("affiliates").select("id").eq("user_id", context.userId).maybeSingle();
    if (!aff) return [];
    const { data, error } = await context.supabase.from("affiliate_leads")
      .select("id, business_name, contact_name, phone, city, status, follow_up_on, created_at").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).limit(500);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

async function need(context: { supabase: { rpc: (fn: "has_platform_permission", a: { _perm: string }) => PromiseLike<{ data: unknown }> } }) {
  const { data } = await context.supabase.rpc("has_platform_permission", { _perm: "growth.manage" });
  if (!data) throw new Error("Missing permission: Growth & Revenue.");
}

export const adminAffiliateLeads = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await need(context);
    const { data, error } = await context.supabase.from("affiliate_leads")
      .select("*, affiliates(name, email)").order("created_at", { ascending: false }).limit(1000);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const updateAffiliateLead = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: string; adminNote: string }) => z.object({ id: z.string().uuid(), status: z.enum(LEAD_STATUSES), adminNote: z.string().max(1000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("update_affiliate_lead", { _id: data.id, _status: data.status, _admin_note: data.adminNote });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const couponReport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await need(context);
    const db = context.supabase;
    const all: { coupon_id: string; status: string; discount_paise: number; payment_id: string | null }[] = [];
    for (let from = 0; ; ) {
      const { data, error } = await db.from("coupon_redemptions").select("coupon_id, status, discount_paise, payment_id").order("created_at").range(from, from + 999);
      if (error) throw new Error(error.message);
      all.push(...(data ?? []));
      if (!data || data.length === 0) break;
      from += data.length;
    }
    const ids = [...new Set(all.map((r) => r.payment_id).filter((x): x is string => !!x))];
    const pays: { id: string; status: string; amount_paise: number; refunded_paise: number }[] = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await db.from("subscription_payments").select("id, status, amount_paise, refunded_paise").in("id", ids.slice(i, i + 200));
      if (error) throw new Error(error.message);
      pays.push(...(data ?? []));
    }
    const { data: coupons, error } = await db.from("coupons").select("id, code, description, status, affiliate_id, used_count, total_limit, expires_at").limit(2000);
    if (error) throw new Error(error.message);
    const perf = couponPerformance(all, pays);
    return (coupons ?? []).map((c) => ({ ...c, ...(perf[c.id] ?? { redemptions: 0, reversed: 0, discountPaise: 0, revenuePaise: 0 }) }));
  });
