import { BUSINESS_ID_RE } from "@/lib/business-id";
// Owner / organization / affiliate side of Growth & Revenue. Reads use the caller's session (RLS + definer checks);
// benefit codes are validated here and applied once by a service-only database function.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { couponEligible, normalizeCode, type Coupon } from "./growth-revenue";

export type Tier = { name: string; min_paid_paise: number; discount_percent: number };
export type GrowthSummary = {
  wallet_paise: number; referral_enabled: boolean; referrer_reward_paise: number; referee_discount_paise: number; paid_total_paise: number;
  tier: Tier | null; tiers: Tier[]; referred_by: { status: string } | null; referrals: { total: number; rewarded: number; pending: number } | null;
};
const bizId = z.string().regex(BUSINESS_ID_RE);

export const myGrowth = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string }) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: summary, error } = await context.supabase.rpc("business_growth_summary", { _business_id: data.businessId });
    if (error) throw new Error(error.message);
    const s = summary as unknown as GrowthSummary;
    let code: string | null = null;
    if (s.referral_enabled) { const r = await context.supabase.rpc("my_referral_code", { _business_id: data.businessId }); code = r.data ? String(r.data) : null; }
    const [{ data: ledger }, { data: redemptions }] = await Promise.all([
      context.supabase.from("promo_wallet_ledger").select("id, entry_type, credit_type, amount_paise, expires_at, note, created_at").eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(50),
      context.supabase.from("coupon_redemptions").select("id, benefit, discount_paise, status, created_at, coupons(code)").eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(50),
    ]);
    return { summary: s, code, ledger: ledger ?? [], redemptions: redemptions ?? [] };
  });

/** Redeem a non-checkout benefit code: trial days, free months, wallet credit or AI requests. */
export const redeemBenefitCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; code: string }) => z.object({ businessId: bizId, code: z.string().min(4).max(40) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("can_manage_business", { _business_id: data.businessId });
    if (!allowed) throw new Error("You can't manage this business");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const { count: failed } = await sa.from("coupon_attempts").select("id", { count: "exact", head: true }).eq("business_id", data.businessId).eq("ok", false).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if ((failed ?? 0) >= 10) throw new Error("Too many wrong codes. Please try again in an hour.");
    const code = normalizeCode(data.code);
    const { data: row } = await sa.from("coupons").select("*").ilike("code", code).maybeSingle();
    const record = (ok: boolean) => sa.from("coupon_attempts").insert({ business_id: data.businessId, user_id: context.userId, ok });
    if (!row) { await record(false); throw new Error("This code doesn't exist"); }
    const c = row as unknown as Coupon;
    const [{ data: biz }, { count: paid }, { data: links }, { data: referral }, { count: usedTotal }, { count: usedMine }] = await Promise.all([
      sa.from("businesses").select("country").eq("id", data.businessId).maybeSingle(),
      sa.from("subscription_payments").select("id", { count: "exact", head: true }).eq("business_id", data.businessId).eq("status", "paid"),
      sa.from("business_group_members").select("group_id").eq("business_id", data.businessId).eq("status", "active"),
      sa.from("platform_referrals").select("id").eq("referred_business_id", data.businessId).maybeSingle(),
      sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("status", "applied"),
      sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("business_id", data.businessId).eq("status", "applied"),
    ]);
    const ok = couponEligible(c, {
      businessId: data.businessId, orgType: "business", groupIds: (links ?? []).map((l) => l.group_id), country: biz?.country ?? "India",
      planId: null, months: null, amountPaise: null, paidPayments: paid ?? 0, referred: !!referral, renewal: (paid ?? 0) > 0, usedByBusiness: usedMine ?? 0, usedTotal: usedTotal ?? 0,
    }, false);
    if (!ok.ok) { await record(false); throw new Error(ok.reason); }
    const { data: res, error } = await sa.rpc("apply_benefit_coupon", { _coupon_id: c.id, _business_id: data.businessId, _actor: context.userId });
    await record(!error);
    if (error) throw new Error(error.message);
    return res as { benefit: string; value: number };
  });

/** A new owner attaches the referral code they signed up with (only within a day and before any payment). */
export const attachReferral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; code: string }) => z.object({ businessId: bizId, code: z.string().min(4).max(40) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await context.supabase.rpc("attach_referral", { _business_id: data.businessId, _code: data.code });
    if (error) throw new Error(error.message);
    return { result: String(res) };
  });

export const myAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: aff } = await context.supabase.from("affiliates").select("*").eq("user_id", context.userId).maybeSingle();
    if (!aff) return { affiliate: null, code: null, referrals: [], commissions: [], payouts: [] };
    const [{ data: code }, { data: commissions }, { data: payouts }] = await Promise.all([
      context.supabase.from("referral_codes").select("id, code").eq("affiliate_id", aff.id).maybeSingle(),
      context.supabase.from("affiliate_commissions").select("id, amount_paise, status, created_at").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).limit(200),
      context.supabase.from("payout_records").select("id, amount_paise, method, reference, paid_on").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).limit(100),
    ]);
    const { data: referrals } = code ? await context.supabase.from("platform_referrals").select("id, status, created_at").eq("code_id", code.id).order("created_at", { ascending: false }).limit(200) : { data: [] };
    return { affiliate: aff, code: code?.code ?? null, referrals: referrals ?? [], commissions: commissions ?? [], payouts: payouts ?? [] };
  });

export const applyAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { name: string; payoutNote: string }) => z.object({ name: z.string().min(2).max(120), payoutNote: z.string().max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("apply_affiliate", { _name: data.name, _payout_note: data.payoutNote });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
