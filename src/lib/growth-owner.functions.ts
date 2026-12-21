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

async function readAllPages<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>, pageSize = 500): Promise<T[]> {
  const out: T[] = [];
  let offset = 0;
  for (;;) {
    const { data, error } = await fetchPage(offset, offset + pageSize - 1);
    if (error) throw new Error(error.message);
    const batch = data ?? [];
    if (batch.length === 0) break;
    out.push(...batch);
    offset += batch.length;
  }
  return out;
}

export const myAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = context.supabase;
    const { data: settings } = await db.rpc("affiliate_program_settings");
    const minPayoutPaise = Number((settings as { min_payout_paise?: number } | null)?.min_payout_paise ?? 50000);
    const defaultPercent = Number((settings as { default_percent?: number } | null)?.default_percent ?? 10);
    const { data: aff } = await db.from("affiliates").select("*").eq("user_id", context.userId).maybeSingle();
    if (!aff) return { businesses: [], paymentEvents: [] as { date: string; net_paise: number }[], signups: [] as string[], affiliate: null, code: null, referrals: [], commissions: [], payouts: [], requests: [], coupons: [], clicks: 0, clicks30: 0, minPayoutPaise, defaultPercent };
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const [{ data: code }, commissions, payouts, requests, coupons, clicks, clicks30] = await Promise.all([
      db.from("referral_codes").select("id, code").eq("affiliate_id", aff.id).maybeSingle(),
      readAllPages((from, to) => db.from("affiliate_commissions").select("id, amount_paise, status, created_at, payout_id, hold_until").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).range(from, to)),
      readAllPages((from, to) => db.from("payout_records").select("id, amount_paise, method, reference, paid_on").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).range(from, to)),
      readAllPages((from, to) => db.from("affiliate_payout_requests").select("id, amount_paise, method, status, admin_note, created_at, decided_at").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).range(from, to)),
      readAllPages((from, to) => db.from("coupons").select("id, code, benefit, value, status, expires_at, used_count, total_limit, description").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).range(from, to)),
      db.from("affiliate_link_clicks").select("id", { count: "exact", head: true }).eq("affiliate_id", aff.id),
      db.from("affiliate_link_clicks").select("id", { count: "exact", head: true }).eq("affiliate_id", aff.id).gte("created_at", since),
    ]);
    const referrals = code
      ? await readAllPages((from, to) => db.from("platform_referrals").select("id, status, created_at, referred_business_id").eq("code_id", code.id).order("created_at", { ascending: false }).range(from, to))
      : [];
    // Referred businesses: only name, city, trial/paid state and plan — never contact details. Approved affiliates only.
    let businesses: { id: string; name: string; city: string | null; registered_at: string; status: string; paying: boolean; plan: string | null; revenue_paise: number }[] = [];
    let paymentEvents: { date: string; net_paise: number }[] = [];
    const ids = [...new Set(referrals.map((r) => r.referred_business_id).filter(Boolean))];
    if (aff.status === "approved" && ids.length) {
      const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
      const bsRows: { id: string; name: string; city: string | null; subscription_status: string | null }[] = [];
      const payRows: { business_id: string; amount_paise: number | null; refunded_paise: number | null; plan_id: string | null; status: string | null; paid_at: string | null; created_at: string }[] = [];
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200);
        const [bChunk, pChunk] = await Promise.all([
          readAllPages((from, to) => sa.from("businesses").select("id, name, city, subscription_status").in("id", chunk).order("id").range(from, to)),
          readAllPages((from, to) => sa.from("subscription_payments").select("business_id, amount_paise, refunded_paise, plan_id, status, paid_at, created_at").in("business_id", chunk).eq("status", "paid").order("created_at", { ascending: false }).range(from, to)),
        ]);
        bsRows.push(...bChunk);
        payRows.push(...pChunk);
      }
      const netOf = (p: { amount_paise: number | null; refunded_paise: number | null }) => Math.max(0, Number(p.amount_paise ?? 0) - Number(p.refunded_paise ?? 0));
      paymentEvents = payRows.map((p) => ({ date: p.paid_at ?? p.created_at, net_paise: netOf(p) }));
      const byId = new Map(bsRows.map((b) => [b.id, b]));
      businesses = referrals.flatMap((r) => {
        const b = byId.get(r.referred_business_id); if (!b) return [];
        const mine = payRows.filter((p) => p.business_id === b.id);
        return [{ id: b.id, name: b.name, city: b.city, registered_at: r.created_at, status: String(b.subscription_status ?? ""), paying: mine.some((p) => netOf(p) > 0), plan: mine[0]?.plan_id ?? null, revenue_paise: mine.reduce((t, p) => t + netOf(p), 0) }];
      });
    }
    let signups: string[] = [];
    if (aff.status === "approved" && code?.code) {
      const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
      const { data: d } = await sa.rpc("affiliate_signup_dates", { _code: code.code });
      signups = ((d ?? []) as string[]).map(String);
    }
    return {
      businesses, paymentEvents, signups,
      affiliate: aff, code: code?.code ?? null, referrals, commissions, payouts,
      requests, coupons, clicks: clicks.count ?? 0, clicks30: clicks30.count ?? 0, minPayoutPaise, defaultPercent,
    };
  });

const applySchema = z.object({
  name: z.string().trim().min(2).max(120), payoutNote: z.string().max(500), phone: z.string().trim().min(6).max(30),
  city: z.string().max(100), country: z.string().max(80), website: z.string().max(300), channels: z.string().max(500),
  whatsapp: z.string().trim().max(20).default(""), state: z.string().trim().max(100).default(""), organization: z.string().trim().max(150).default(""),
  experience: z.string().trim().max(500).default(""), reason: z.string().trim().max(500).default(""), acceptTerms: z.literal(true, { message: "Please accept the affiliate terms" }),
});
export const applyAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof applySchema>) => applySchema.parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("apply_affiliate_profile", {
      _name: data.name, _payout_note: data.payoutNote, _phone: data.phone, _whatsapp: data.whatsapp, _city: data.city, _state: data.state, _country: data.country,
      _organization: data.organization, _website: data.website, _channels: data.channels, _experience: data.experience, _reason: data.reason, _accept_terms: data.acceptTerms,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const requestAffiliatePayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { method: string; details: string }) => z.object({ method: z.enum(["bank_transfer", "upi"]), details: z.string().trim().min(5).max(500) }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("request_affiliate_payout", { _method: data.method, _details: data.details });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
