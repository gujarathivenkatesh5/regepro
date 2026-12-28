import { BUSINESS_ID_RE } from "@/lib/business-id";
// Owner / organization / affiliate side of Growth & Revenue. Reads use the caller's session (RLS + definer checks);
// benefit codes are validated here and applied once by a service-only database function.
import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { couponEligible, normalizeCode, type Coupon } from "./growth-revenue";
import { evaluateVoucher } from "./commercial-rules";
import { formatInr } from "./billing-rules";
import { readAllPages } from "./complete-read";

async function assertNotViewAs(supabase: unknown, businessId: string) {
  const client = supabase as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
  const { data, error } = await client.rpc("view_as_active_for", { _business_id: businessId });
  if (error) throw new Error(`Couldn't verify View-As status: ${error.message}`);
  if (data === true) throw new Error("Exit View-As before making changes.");
}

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
    if (s.referral_enabled) {
      const r = await context.supabase.rpc("my_referral_code", { _business_id: data.businessId });
      if (r.error) throw new Error(`Couldn't load your referral code: ${r.error.message}`);
      code = r.data ? String(r.data) : null;
    }
    const [{ data: ledger, error: ledgerErr }, { data: redemptions, error: redemptionsErr }] = await Promise.all([
      context.supabase.from("promo_wallet_ledger").select("id, entry_type, credit_type, amount_paise, expires_at, note, created_at").eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(50),
      context.supabase.from("coupon_redemptions").select("id, benefit, discount_paise, status, created_at, coupons(code)").eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(50),
    ]);
    if (ledgerErr) throw new Error(`Couldn't load wallet history: ${ledgerErr.message}`);
    if (redemptionsErr) throw new Error(`Couldn't load redeemed codes: ${redemptionsErr.message}`);
    return { summary: s, code, ledger: ledger ?? [], redemptions: redemptions ?? [] };
  });

/** Redeem a non-checkout benefit code: trial days, free months, wallet credit or AI requests.
 *  If the entered code is a Master Admin checkout voucher (platform_vouchers), returns redirect info instead of failing. */
async function executeCouponBenefit(
  sa: SupabaseClient<Database>,
  businessId: string,
  userId: string,
  c: Coupon,
  record: (ok: boolean) => PromiseLike<unknown>,
): Promise<{ benefit: string; value: number }> {
  const benefit = c.benefit;
  let reserveQuery = sa.from("coupons")
    .update({ used_count: c.used_count + 1 })
    .eq("id", c.id)
    .eq("status", "active")
    .eq("used_count", c.used_count);
  if (c.total_limit !== null) reserveQuery = reserveQuery.lt("used_count", c.total_limit);
  const { data: reserved, error: resErr } = await reserveQuery.select("id, used_count").maybeSingle();
  if (resErr) throw new Error(resErr.message);
  if (!reserved) throw new Error("This code was just redeemed or reached its limit. Please try again.");
  const releaseSlot = () => sa.from("coupons").update({ used_count: Math.max(0, reserved.used_count - 1) }).eq("id", c.id).eq("used_count", reserved.used_count);

  try {
    const { count: freshMine, error: mineErr } = await sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("business_id", businessId).eq("status", "applied");
    if (mineErr) throw new Error(mineErr.message);
    const mine = freshMine ?? 0;
    if (mine >= c.per_business_limit) throw new Error("You have already used this code");
    const valInt = Math.floor(Number(c.value));
    const now = new Date();
    if (benefit === "trial_days") {
      const { data: bRow, error: bErr } = await sa.from("businesses").select("demo_end_date").eq("id", businessId).single();
      if (bErr) throw new Error(bErr.message);
      const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      const baseMs = bRow.demo_end_date ? Math.max(Date.parse(`${bRow.demo_end_date}T00:00:00Z`), todayMs) : todayMs;
      const nextDate = new Date(baseMs + valInt * 86_400_000).toISOString().slice(0, 10);
      const { error: uErr } = await sa.from("businesses").update({ demo_end_date: nextDate }).eq("id", businessId);
      if (uErr) throw new Error(uErr.message);
    } else if (benefit === "free_months") {
      const { data: bRow, error: bErr } = await sa.from("businesses").select("paid_until").eq("id", businessId).single();
      if (bErr) throw new Error(bErr.message);
      const base = bRow.paid_until && Date.parse(bRow.paid_until) > now.getTime() ? new Date(bRow.paid_until) : new Date(now);
      base.setUTCMonth(base.getUTCMonth() + valInt);
      const { error: uErr } = await sa.from("businesses").update({ paid_until: base.toISOString(), subscription_status: "active" }).eq("id", businessId);
      if (uErr) throw new Error(uErr.message);
      if (c.plan_ids.length > 0) {
        const { error: pErr } = await sa.from("business_plans").upsert({ business_id: businessId, plan_id: c.plan_ids[0]!, updated_by: userId, updated_at: now.toISOString() }, { onConflict: "business_id" });
        if (pErr) throw new Error(pErr.message);
      }
    } else if (benefit === "wallet_credit") {
      const { error: lErr } = await sa.from("promo_wallet_ledger").insert({
        business_id: businessId, entry_type: "credit", credit_type: "promotional",
        amount_paise: Math.round(Number(c.value) * 100), expires_at: c.expires_at,
        source: "coupon", source_ref: c.code, idempotency_key: `coupon:${c.id}:${businessId}:${mine + 1}`,
        note: `Coupon ${c.code}`, created_by: userId,
      });
      if (lErr) throw new Error(lErr.code === "23505" ? "You have already used this code" : lErr.message);
    } else {
      const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
      const { data: limRaw, error: limErr } = await sa.rpc("business_limit", { _business_id: businessId, _key: "ai_requests_month" });
      if (limErr) throw new Error(limErr.message);
      if (limRaw !== null && limRaw !== undefined) {
        const { data: existingOv, error: ovReadErr } = await sa.from("business_overrides").select("value_int, expires_at").eq("business_id", businessId).eq("kind", "limit").eq("key", "ai_requests_month").maybeSingle();
        if (ovReadErr) throw new Error(ovReadErr.message);
        const newVal = (existingOv?.value_int ?? Number(limRaw)) + valInt;
        const nextExp = existingOv?.expires_at && Date.parse(existingOv.expires_at) > Date.parse(nextMonth) ? existingOv.expires_at : nextMonth;
        const { error: ovErr } = await sa.from("business_overrides").upsert({
          business_id: businessId, kind: "limit", key: "ai_requests_month",
          value_int: newVal, unlimited: false, reason: `AI credits from coupon ${c.code}`,
          expires_at: nextExp, created_by: userId,
        }, { onConflict: "business_id,kind,key" });
        if (ovErr) throw new Error(ovErr.message);
      }
      const { error: lErr } = await sa.from("promo_wallet_ledger").insert({
        business_id: businessId, entry_type: "credit", credit_type: "ai",
        amount_paise: valInt, expires_at: nextMonth,
        source: "coupon", source_ref: c.code, idempotency_key: `coupon:${c.id}:${businessId}:${mine + 1}`,
        note: `${valInt} AI requests from ${c.code}`, created_by: userId,
      });
      if (lErr) throw new Error(lErr.code === "23505" ? "You have already used this code" : lErr.message);
    }
    const { error: crErr } = await sa.from("coupon_redemptions").insert({
      coupon_id: c.id, business_id: businessId, benefit, discount_paise: 0, redeemed_by: userId,
    });
    if (crErr) throw new Error(crErr.message);
    const { error: auditErr } = await sa.from("audit_logs").insert({
      actor_id: userId, business_id: businessId, action: "growth.coupon_redeemed",
      details: { code: c.code, benefit, value: c.value },
    });
    if (auditErr) console.error("[executeCouponBenefit] audit_logs insert failed:", auditErr.message);
    await record(true);
    return { benefit, value: Number(c.value) };
  } catch (e) {
    await releaseSlot();
    throw e;
  }
}

export const redeemBenefitCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; code: string }) => z.object({ businessId: bizId, code: z.string().min(4).max(40) }).parse(d))
  .handler(async ({ data, context }): Promise<{ benefit: string; value: number; checkoutCode?: string; label?: string }> => {
    await assertNotViewAs(context.supabase, data.businessId);
    const master = await isMasterAdmin(context);
    if (!master) {
      const { data: allowed, error: allowErr } = await context.supabase.rpc("can_manage_business", { _business_id: data.businessId });
      if (allowErr) throw new Error(`Couldn't verify business access: ${allowErr.message}`);
      if (!allowed) throw new Error("You can't manage this business");
    }
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const { count: failed, error: failedErr } = await sa.from("coupon_attempts").select("id", { count: "exact", head: true }).eq("business_id", data.businessId).eq("ok", false).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if (failedErr) throw new Error(`Couldn't verify code attempt limit: ${failedErr.message}`);
    if ((failed ?? 0) >= 10) throw new Error("Too many wrong codes. Please try again in an hour.");
    const code = normalizeCode(data.code);
    const { data: row, error: couponErr } = await sa.from("coupons").select("*").ilike("code", code).maybeSingle();
    if (couponErr) throw new Error(`Couldn't check coupon code: ${couponErr.message}`);
    const record = async (ok: boolean) => {
      const { error: recErr } = await sa.from("coupon_attempts").insert({ business_id: data.businessId, user_id: context.userId, ok });
      if (recErr) throw new Error(`Couldn't record code attempt: ${recErr.message}`);
    };
    if (!row) {
      const { data: vRow, error: voucherErr } = await sa.from("platform_vouchers").select("code, name, status, discount_type, value_paise, remaining_paise, percent_value, max_uses, used_count, target_business_id, expires_at").ilike("code", code).maybeSingle();
      if (voucherErr) throw new Error(`Couldn't check voucher code: ${voucherErr.message}`);
      if (vRow) {
        const ev = evaluateVoucher({
          status: vRow.status, discount_type: vRow.discount_type as "fixed" | "percent",
          value_paise: Number(vRow.value_paise), remaining_paise: Number(vRow.remaining_paise),
          percent_value: vRow.percent_value == null ? null : Number(vRow.percent_value),
          max_uses: vRow.max_uses, used_count: vRow.used_count,
          target_business_id: vRow.target_business_id, expires_at: vRow.expires_at,
        }, 100_000, data.businessId);
        if (!ev.valid) throw new Error(ev.reason ?? "This voucher cannot be used right now.");
        const label = vRow.discount_type === "percent" ? `${Number(vRow.percent_value ?? 0)}% off at checkout` : `${formatInr(Number(vRow.remaining_paise))} off at checkout`;
        await record(true);
        return { benefit: "checkout_discount", value: 0, checkoutCode: vRow.code, label };
      }
      await record(false);
      throw new Error("This code doesn't exist");
    }
    const c = row as unknown as Coupon;
    const [
      { data: biz, error: bizErr },
      { count: paid, error: paidErr },
      { data: links, error: linksErr },
      { data: referral, error: refErr },
      { count: usedTotal, error: usedTotalErr },
      { count: usedMine, error: usedMineErr },
    ] = await Promise.all([
      sa.from("businesses").select("country").eq("id", data.businessId).maybeSingle(),
      sa.from("subscription_payments").select("id", { count: "exact", head: true }).eq("business_id", data.businessId).eq("status", "paid"),
      sa.from("business_group_members").select("group_id").eq("business_id", data.businessId).eq("status", "active"),
      sa.from("platform_referrals").select("id").eq("referred_business_id", data.businessId).maybeSingle(),
      sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("status", "applied"),
      sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("business_id", data.businessId).eq("status", "applied"),
    ]);
    const eligibilityErr = bizErr ?? paidErr ?? linksErr ?? refErr ?? usedTotalErr ?? usedMineErr;
    if (eligibilityErr) throw new Error(`Couldn't verify code eligibility: ${eligibilityErr.message}`);
    if (c.benefit === "percent" || c.benefit === "fixed") {
      const checkCk = couponEligible(c, {
        businessId: data.businessId, orgType: "business", groupIds: (links ?? []).map((l) => l.group_id), country: biz?.country ?? "India",
        planId: null, months: null, amountPaise: Math.max(100_000, c.min_purchase_paise), paidPayments: paid ?? 0, referred: !!referral, renewal: (paid ?? 0) > 0, usedByBusiness: usedMine ?? 0, usedTotal: usedTotal ?? 0,
      }, true);
      if (checkCk.ok) {
        const label = c.benefit === "percent" ? `${Number(c.value)}% off at checkout` : `${formatInr(Math.round(Number(c.value) * 100))} off at checkout`;
        await record(true);
        return { benefit: "checkout_discount", value: Number(c.value), checkoutCode: c.code, label };
      }
    }
    const ok = couponEligible(c, {
      businessId: data.businessId, orgType: "business", groupIds: (links ?? []).map((l) => l.group_id), country: biz?.country ?? "India",
      planId: null, months: null, amountPaise: null, paidPayments: paid ?? 0, referred: !!referral, renewal: (paid ?? 0) > 0, usedByBusiness: usedMine ?? 0, usedTotal: usedTotal ?? 0,
    }, false);
    if (!ok.ok) throw new Error(ok.reason);
    return executeCouponBenefit(sa, data.businessId, context.userId, c, record);
  });

/** Runs automatically right after new business registration: applies trial/benefit codes immediately
 *  alongside the active free trial, or validates checkout discount codes/vouchers for Billing. */
export const applySignupPromoCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; code: string }) => z.object({ businessId: bizId, code: z.string().min(4).max(40) }).parse(d))
  .handler(async ({ data, context }): Promise<{ mode: "redeemed" | "checkout" | "ignored"; code: string; benefit?: string; value?: number; label?: string; reason?: string }> => {
    await assertNotViewAs(context.supabase, data.businessId);
    const master = await isMasterAdmin(context);
    if (!master) {
      const { data: allowed, error: allowErr } = await context.supabase.rpc("can_manage_business", { _business_id: data.businessId });
      if (allowErr) return { mode: "ignored", code: data.code, reason: `Couldn't verify business access: ${allowErr.message}` };
      if (!allowed) return { mode: "ignored", code: data.code, reason: "Business access denied" };
    }
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const code = normalizeCode(data.code);
    const { count: failed, error: failedErr } = await sa.from("coupon_attempts").select("id", { count: "exact", head: true }).eq("business_id", data.businessId).eq("ok", false).gte("created_at", new Date(Date.now() - 3600_000).toISOString());
    if (failedErr) return { mode: "ignored", code, reason: `Couldn't verify code attempt limit: ${failedErr.message}` };
    if ((failed ?? 0) >= 10) return { mode: "ignored", code, reason: "Too many wrong codes" };
    const record = async (ok: boolean) => {
      const { error: recErr } = await sa.from("coupon_attempts").insert({ business_id: data.businessId, user_id: context.userId, ok });
      if (recErr) throw new Error(`Couldn't record code attempt: ${recErr.message}`);
    };

    const { data: row, error: sCouponErr } = await sa.from("coupons").select("*").ilike("code", code).maybeSingle();
    if (sCouponErr) return { mode: "ignored", code, reason: `Couldn't check coupon code: ${sCouponErr.message}` };
    if (row) {
      const c = row as unknown as Coupon;
      if (c.benefit === "percent" || c.benefit === "fixed") {
        const label = c.benefit === "percent" ? `${Number(c.value)}% off plan payment` : `${formatInr(Math.round(Number(c.value) * 100))} off plan payment`;
        return { mode: "checkout", code: c.code, benefit: c.benefit, value: Number(c.value), label };
      }
      const [
        { data: biz, error: bizErr },
        { count: paid, error: paidErr },
        { data: links, error: linksErr },
        { data: referral, error: refErr },
        { count: usedTotal, error: usedTotalErr },
        { count: usedMine, error: usedMineErr },
      ] = await Promise.all([
        sa.from("businesses").select("country").eq("id", data.businessId).maybeSingle(),
        sa.from("subscription_payments").select("id", { count: "exact", head: true }).eq("business_id", data.businessId).eq("status", "paid"),
        sa.from("business_group_members").select("group_id").eq("business_id", data.businessId).eq("status", "active"),
        sa.from("platform_referrals").select("id").eq("referred_business_id", data.businessId).maybeSingle(),
        sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("status", "applied"),
        sa.from("coupon_redemptions").select("id", { count: "exact", head: true }).eq("coupon_id", c.id).eq("business_id", data.businessId).eq("status", "applied"),
      ]);
      const eligibilityErr = bizErr ?? paidErr ?? linksErr ?? refErr ?? usedTotalErr ?? usedMineErr;
      if (eligibilityErr) return { mode: "ignored", code, reason: `Couldn't verify code eligibility: ${eligibilityErr.message}` };
      const ok = couponEligible(c, {
        businessId: data.businessId, orgType: "business", groupIds: (links ?? []).map((l) => l.group_id), country: biz?.country ?? "India",
        planId: null, months: null, amountPaise: null, paidPayments: paid ?? 0, referred: !!referral, renewal: (paid ?? 0) > 0, usedByBusiness: usedMine ?? 0, usedTotal: usedTotal ?? 0,
      }, false);
      if (!ok.ok) return { mode: "ignored", code, reason: ok.reason };
      const applied = await executeCouponBenefit(sa, data.businessId, context.userId, c, record);
      return { mode: "redeemed", code: c.code, benefit: applied.benefit, value: applied.value };
    }

    const { data: vRow, error: sVoucherErr } = await sa.from("platform_vouchers").select("code, status, discount_type, value_paise, remaining_paise, percent_value, max_uses, used_count, target_business_id, expires_at").ilike("code", code).maybeSingle();
    if (sVoucherErr) return { mode: "ignored", code, reason: `Couldn't check voucher code: ${sVoucherErr.message}` };
    if (!vRow) { await record(false); return { mode: "ignored", code, reason: "Code not found" }; }
    const ev = evaluateVoucher({
      status: vRow.status, discount_type: vRow.discount_type as "fixed" | "percent",
      value_paise: Number(vRow.value_paise), remaining_paise: Number(vRow.remaining_paise),
      percent_value: vRow.percent_value == null ? null : Number(vRow.percent_value),
      max_uses: vRow.max_uses, used_count: vRow.used_count,
      target_business_id: vRow.target_business_id, expires_at: vRow.expires_at,
    }, 100_000, data.businessId);
    if (!ev.valid) return { mode: "ignored", code, reason: ev.reason ?? "Voucher not eligible" };
    const label = vRow.discount_type === "percent" ? `${Number(vRow.percent_value ?? 0)}% off plan payment` : `${formatInr(Number(vRow.remaining_paise))} voucher discount`;
    return { mode: "checkout", code: vRow.code, benefit: vRow.discount_type, label };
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
    const db = context.supabase;
    const { data: settings, error: settingsErr } = await db.rpc("affiliate_program_settings");
    if (settingsErr) throw new Error(`Couldn't load affiliate program settings: ${settingsErr.message}`);
    const minPayoutPaise = Number((settings as { min_payout_paise?: number } | null)?.min_payout_paise ?? 50000);
    const defaultPercent = Number((settings as { default_percent?: number } | null)?.default_percent ?? 10);
    const { data: aff, error: affErr } = await db.from("affiliates").select("*").eq("user_id", context.userId).maybeSingle();
    if (affErr) throw new Error(`Couldn't load your affiliate profile: ${affErr.message}`);
    if (!aff) return { businesses: [], paymentEvents: [] as { date: string; net_paise: number }[], signups: [] as string[], affiliate: null, code: null, referrals: [], commissions: [], payouts: [], requests: [], coupons: [], clicks: 0, clicks30: 0, clicks90: 0, clicks365: 0, minPayoutPaise, defaultPercent };
    const nowMs = Date.now();
    const since = new Date(nowMs - 30 * 86_400_000).toISOString();
    const since90 = new Date(nowMs - 90 * 86_400_000).toISOString();
    const since365 = new Date(nowMs - 365 * 86_400_000).toISOString();
    const [{ data: code, error: codeErr }, commissions, payouts, requests, coupons, clicks, clicks30, clicks90, clicks365] = await Promise.all([
      db.from("referral_codes").select("id, code").eq("affiliate_id", aff.id).maybeSingle(),
      readAllPages((from, to) => db.from("affiliate_commissions").select("id, amount_paise, status, created_at, payout_id, hold_until").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("payout_records").select("id, amount_paise, method, reference, paid_on").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("affiliate_payout_requests").select("id, amount_paise, method, status, admin_note, created_at, decided_at").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("coupons").select("id, code, benefit, value, status, expires_at, used_count, total_limit, description").eq("affiliate_id", aff.id).order("created_at", { ascending: false }).order("id").range(from, to)),
      db.from("affiliate_link_clicks").select("id", { count: "exact", head: true }).eq("affiliate_id", aff.id),
      db.from("affiliate_link_clicks").select("id", { count: "exact", head: true }).eq("affiliate_id", aff.id).gte("created_at", since),
      db.from("affiliate_link_clicks").select("id", { count: "exact", head: true }).eq("affiliate_id", aff.id).gte("created_at", since90),
      db.from("affiliate_link_clicks").select("id", { count: "exact", head: true }).eq("affiliate_id", aff.id).gte("created_at", since365),
    ]);
    if (codeErr) throw new Error(`Couldn't load your referral code: ${codeErr.message}`);
    const clickErr = clicks.error ?? clicks30.error ?? clicks90.error ?? clicks365.error;
    if (clickErr) throw new Error(`Couldn't load link click totals: ${clickErr.message}`);
    const referrals = code
      ? await readAllPages((from, to) => db.from("platform_referrals").select("id, status, created_at, referred_business_id").eq("code_id", code.id).order("created_at", { ascending: false }).order("id").range(from, to))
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
          readAllPages((from, to) => sa.from("subscription_payments").select("business_id, amount_paise, refunded_paise, plan_id, status, paid_at, created_at").in("business_id", chunk).eq("status", "paid").order("created_at", { ascending: false }).order("id").range(from, to)),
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
      const { data: d, error: signupErr } = await sa.rpc("affiliate_signup_dates", { _code: code.code });
      if (signupErr) throw new Error(`Couldn't load signup dates: ${signupErr.message}`);
      signups = ((d ?? []) as string[]).map(String);
    }
    return {
      businesses, paymentEvents, signups,
      affiliate: aff, code: code?.code ?? null, referrals, commissions, payouts,
      requests, coupons, clicks: clicks.count ?? 0, clicks30: clicks30.count ?? 0, clicks90: clicks90.count ?? 0, clicks365: clicks365.count ?? 0, minPayoutPaise, defaultPercent,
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
