import { BUSINESS_ID_RE } from "@/lib/business-id";
// Growth & Revenue admin: campaigns, coupons, wallet, referrals, affiliates, payouts and fraud review.
// Every call runs as the signed-in admin; RLS and definer functions require the `growth.manage` permission.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { safeAffiliateRedirect } from "./affiliate-invite";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { COUPON_CODE_RE, normalizeCode, parseCouponCsv, parseRules } from "./growth-revenue";

type Ctx = { supabase: { rpc: (fn: "has_platform_permission", args: { _perm: string }) => PromiseLike<{ data: unknown }> } };
async function need(context: Ctx) {
  const { data } = await context.supabase.rpc("has_platform_permission", { _perm: "growth.manage" });
  if (!data) throw new Error("Missing permission: Growth & Revenue. The Super Admin can add it in Admin → Admin Team & Roles.");
}
export type GrowthOverview = {
  coupons_total: number; coupons_active: number; coupons_expired: number; redemptions: number; pending_payments_with_coupon: number;
  discount_paise: number; credits_issued_paise: number; credits_used_paise: number; referrals_registered: number; referrals_successful: number;
  referral_rewards_paise: number; affiliate_conversions: number; commissions_pending_paise: number; commissions_approved_paise: number;
  gross_sales_paise: number; collected_paise: number; refunded_paise: number; referral_revenue_paise: number; promo_revenue_paise: number; fraud_open: number;
  top_campaigns: { name: string; code: string; redemptions: number; discount_paise: number; revenue_paise: number }[];
  referral_leaders: { name: string | null; code: string; successful: number; total: number }[];
};
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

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

export const growthAdminData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { from?: string | null; to?: string | null }) => z.object({ from: z.string().datetime({ offset: true }).nullable().default(null), to: z.string().datetime({ offset: true }).nullable().default(null) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    const db = context.supabase;
    const [overview, settings, campaigns, coupons, referrals, affiliates, commissions, payouts, fraud] = await Promise.all([
      db.rpc("growth_overview", { ...(data.from ? { _from: data.from } : {}), ...(data.to ? { _to: data.to } : {}) }),
      db.from("growth_settings").select("*").eq("id", 1).maybeSingle(),
      readAllPages((from, to) => db.from("growth_campaigns").select("*").order("created_at", { ascending: false }).range(from, to)),
      readAllPages((from, to) => db.from("coupons").select("*").order("created_at", { ascending: false }).range(from, to)),
      readAllPages((from, to) => db.from("platform_referrals").select("id, status, reason, reward_paise, created_at, decided_at, referred_business_id, code_id").order("created_at", { ascending: false }).range(from, to)),
      readAllPages((from, to) => db.from("affiliates").select("*").order("created_at", { ascending: false }).range(from, to)),
      readAllPages((from, to) => db.from("affiliate_commissions").select("id, affiliate_id, amount_paise, status, note, created_at, payment_id").order("created_at", { ascending: false }).range(from, to)),
      readAllPages((from, to) => db.from("payout_records").select("*").order("created_at", { ascending: false }).range(from, to)),
      readAllPages((from, to) => db.from("fraud_events").select("*").order("created_at", { ascending: false }).range(from, to)),
    ]);
    const [requests, clicks, affCodes] = await Promise.all([
      readAllPages((from, to) => db.from("affiliate_payout_requests").select("*").order("created_at", { ascending: false }).range(from, to)),
      db.rpc("affiliate_click_counts"),
      readAllPages((from, to) => db.from("referral_codes").select("id, code, affiliate_id").not("affiliate_id", "is", null).order("id").range(from, to)),
    ]);
    fail(overview.error);
    // platform_referrals has no foreign key to referral_codes, so join the codes here.
    const codeIds = [...new Set(referrals.map((r) => r.code_id).filter(Boolean))];
    const codes: { id: string; code: string; business_id: string | null; group_id: string | null; affiliate_id: string | null }[] = [];
    for (let i = 0; i < codeIds.length; i += 200) {
      const chunk = codeIds.slice(i, i + 200);
      const batch = await readAllPages((from, to) => db.from("referral_codes").select("id, code, business_id, group_id, affiliate_id").in("id", chunk).order("id").range(from, to));
      codes.push(...batch);
    }
    const codeById = new Map(codes.map((c) => [c.id, c]));
    const referralRows = referrals.map(({ code_id, ...r }) => ({ ...r, referral_codes: codeById.get(code_id)! })).filter((r) => r.referral_codes);
    return {
      overview: (overview.data ?? {}) as unknown as GrowthOverview, settings: settings.data, campaigns, coupons,
      referrals: referralRows, affiliates, payoutRequests: requests,
      affiliateClicks: (clicks.data ?? []) as { affiliate_id: string; total: number; last30: number }[], affiliateCodes: affCodes, commissions, payouts, fraud,
    };
  });

const tierSchema = z.object({ name: z.string().min(1).max(40), min_paid_paise: z.number().int().min(0), discount_percent: z.number().min(0).max(50) });
export const saveGrowthSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    referral_enabled: z.boolean(), referrer_reward_paise: z.number().int().min(0).max(10_000_000), referee_discount_paise: z.number().int().min(0).max(10_000_000),
    referral_min_payment_paise: z.number().int().min(0), referral_min_months: z.union([z.literal(1), z.literal(12)]), referral_requires_approval: z.boolean(),
    referral_credit_days: z.number().int().min(1).max(3650), affiliate_default_percent: z.number().min(0).max(90), tiers: z.array(tierSchema).max(10),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    fail((await context.supabase.from("growth_settings").update({ ...data, updated_by: context.userId, updated_at: new Date().toISOString() }).eq("id", 1)).error);
    return { ok: true };
  });

const campaignSchema = z.object({
  id: z.string().uuid().optional(), name: z.string().min(2).max(120), description: z.string().max(1000).default(""),
  purpose: z.enum(["launch", "festival", "seasonal", "acquisition", "retention", "agency", "enterprise", "partner", "event", "winback", "other"]),
  audience: z.enum(["all", "new", "existing"]), org_types: z.array(z.enum(["business", "agency", "enterprise"])).min(1),
  starts_at: z.string().datetime({ offset: true }).nullable(), ends_at: z.string().datetime({ offset: true }).nullable(),
  status: z.enum(["draft", "active", "paused", "ended"]), usage_limit: z.number().int().positive().nullable(),
});
export const saveCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof campaignSchema>) => campaignSchema.parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    const { id, ...row } = data;
    if (id) fail((await context.supabase.from("growth_campaigns").update(row).eq("id", id)).error);
    else fail((await context.supabase.from("growth_campaigns").insert({ ...row, created_by: context.userId })).error);
    return { ok: true };
  });

const couponSchema = z.object({
  id: z.string().uuid().optional(), code: z.string().max(40), campaign_id: z.string().uuid().nullable(),
  kind: z.enum(["coupon", "voucher", "gift", "corporate", "partner", "event"]), description: z.string().max(500).default(""),
  benefit: z.enum(["percent", "fixed", "trial_days", "free_months", "wallet_credit", "ai_credits"]), value: z.number().positive(),
  max_discount_paise: z.number().int().positive().nullable(), min_purchase_paise: z.number().int().min(0),
  plan_ids: z.array(z.string().max(60)).max(20), intervals: z.array(z.union([z.literal(1), z.literal(12)])).max(2),
  org_types: z.array(z.enum(["business", "agency", "enterprise"])).min(1), business_ids: z.array(z.string().regex(BUSINESS_ID_RE)).max(500),
  group_ids: z.array(z.string().uuid()).max(100), countries: z.array(z.string().min(2).max(60)).max(50),
  starts_at: z.string().datetime({ offset: true }).nullable(), expires_at: z.string().datetime({ offset: true }).nullable(),
  total_limit: z.number().int().positive().nullable(), per_business_limit: z.number().int().positive(),
  customer_scope: z.enum(["any", "new", "existing"]), recurring: z.boolean(), stackable: z.boolean(), rules: z.unknown().nullable(),
  status: z.enum(["active", "suspended", "revoked"]),
});
export const saveCoupon = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: z.input<typeof couponSchema>) => couponSchema.parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    const code = normalizeCode(data.code);
    if (!COUPON_CODE_RE.test(code)) throw new Error("Code must be 4–40 letters, numbers or dashes");
    if (data.benefit === "percent" && data.value > 100) throw new Error("A percentage can't be more than 100");
    if (data.starts_at && data.expires_at && Date.parse(data.expires_at) <= Date.parse(data.starts_at)) throw new Error("Expiry must be after the start");
    const rules = parseRules(data.rules);
    const { id, ...rest } = data;
    const row = { ...rest, code, rules: rules as never };
    if (id) fail((await context.supabase.from("coupons").update(row).eq("id", id)).error);
    else {
      const { error } = await context.supabase.from("coupons").insert({ ...row, created_by: context.userId });
      if (error?.code === "23505") throw new Error("That code already exists");
      fail(error);
    }
    return { ok: true };
  });

export const setCouponStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[]; status: "active" | "suspended" | "revoked" }) => z.object({ ids: z.array(z.string().uuid()).min(1).max(5000), status: z.enum(["active", "suspended", "revoked"]) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    fail((await context.supabase.from("coupons").update({ status: data.status }).in("id", data.ids)).error);
    return { ok: true };
  });

export const generateCouponBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { templateId: string; count: number; prefix: string }) => z.object({ templateId: z.string().uuid(), count: z.number().int().min(1).max(5000), prefix: z.string().max(12) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    const { data: batch, error } = await context.supabase.rpc("generate_coupon_batch", { _template_id: data.templateId, _count: data.count, _prefix: data.prefix });
    fail(error);
    const { data: codes } = await context.supabase.from("coupons").select("code").eq("batch_id", String(batch)).limit(5000);
    return { batchId: String(batch), codes: (codes ?? []).map((c) => c.code) };
  });

export const importCoupons = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { csv: string; campaignId: string | null }) => z.object({ csv: z.string().max(500_000), campaignId: z.string().uuid().nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    const { rows, errors } = parseCouponCsv(data.csv);
    if (rows.length > 5000) throw new Error("Import up to 5,000 codes at a time");
    let added = 0; const dupes: string[] = [];
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const { data: existing } = await context.supabase.from("coupons").select("code").in("code", chunk.map((r) => r.code));
      const taken = new Set((existing ?? []).map((e) => e.code.toUpperCase()));
      const fresh = chunk.filter((r) => !taken.has(r.code));
      dupes.push(...chunk.filter((r) => taken.has(r.code)).map((r) => r.code));
      if (fresh.length) {
        const { error } = await context.supabase.from("coupons").insert(fresh.map((r) => ({ ...r, campaign_id: data.campaignId, created_by: context.userId })));
        fail(error); added += fresh.length;
      }
    }
    return { added, errors, duplicates: dupes };
  });

export const adjustWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; amountPaise: number; creditType: string; note: string; expiresAt: string | null }) => z.object({
    businessId: z.string().regex(BUSINESS_ID_RE), amountPaise: z.number().int().refine((n) => n !== 0, "Enter an amount"),
    creditType: z.enum(["promotional", "compensation", "loyalty", "campaign", "admin", "subscription"]), note: z.string().min(3).max(300), expiresAt: z.string().datetime({ offset: true }).nullable(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    fail((await context.supabase.rpc("wallet_adjust", { _business_id: data.businessId, _amount_paise: data.amountPaise, _credit_type: data.creditType, _note: data.note, ...(data.expiresAt ? { _expires_at: data.expiresAt } : {}) })).error);
    return { ok: true };
  });

export const walletLedger = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string }) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    const [{ data: rows }, { data: balance }, { data: biz }] = await Promise.all([
      context.supabase.from("promo_wallet_ledger").select("*").eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(200),
      context.supabase.rpc("promo_wallet_balance", { _business_id: data.businessId }),
      context.supabase.from("businesses").select("name, bid").eq("id", data.businessId).maybeSingle(),
    ]);
    return { rows: rows ?? [], balance: Number(balance ?? 0), business: biz };
  });

export const decideReferral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; approve: boolean; reason: string }) => z.object({ id: z.string().uuid(), approve: z.boolean(), reason: z.string().max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    fail((await context.supabase.rpc("decide_referral", { _referral_id: data.id, _approve: data.approve, _reason: data.reason })).error);
    return { ok: true };
  });

export const decideAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: "approved" | "suspended" | "rejected" | "blocked"; commissionType: "percent" | "fixed"; commissionValue: number; recurring: boolean; reason?: string; adminNote?: string }) => z.object({
    id: z.string().uuid(), status: z.enum(["approved", "suspended", "rejected", "blocked"]), commissionType: z.enum(["percent", "fixed"]), commissionValue: z.number().min(0).max(100000), recurring: z.boolean(),
    reason: z.string().max(500).optional(), adminNote: z.string().max(1000).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    if (data.commissionType === "percent" && data.commissionValue > 90) throw new Error("Commission can't be more than 90%");
    if (data.status !== "approved" && (data.reason ?? "").trim().length < 3) throw new Error("Give a reason the affiliate will see");
    fail((await context.supabase.from("affiliates").update({
      status: data.status, commission_type: data.commissionType, commission_value: data.commissionValue, recurring: data.recurring,
      rejection_reason: data.status === "approved" ? "" : (data.reason ?? "").trim(), ...(data.adminNote !== undefined ? { admin_note: data.adminNote } : {}),
      decided_by: context.userId, decided_at: new Date().toISOString(),
    }).eq("id", data.id)).error);
    return { ok: true };
  });

/** Adds an approved affiliate. If no account uses the email, an invitation email is sent first so they can set a password. */
export const addAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { email: string; name: string; phone: string; commissionType: "percent" | "fixed"; commissionValue: number; recurring: boolean; redirectTo: string }) => z.object({
    email: z.string().trim().email().max(255), name: z.string().trim().min(2).max(120), phone: z.string().max(30),
    commissionType: z.enum(["percent", "fixed"]), commissionValue: z.number().min(0).max(100000), recurring: z.boolean(), redirectTo: z.string().url().max(300),
  }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    const args = { _email: data.email, _name: data.name, _commission_type: data.commissionType, _commission_value: data.commissionValue, _recurring: data.recurring, _phone: data.phone };
    let res = await context.supabase.rpc("admin_add_affiliate", args);
    let invited = false;
    if (res.error?.message.includes("No account uses that email")) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const inv = await supabaseAdmin.auth.admin.inviteUserByEmail(data.email, { redirectTo: safeAffiliateRedirect(data.redirectTo), data: { full_name: data.name } });
      if (inv.error) throw new Error("Could not send the invitation email. Please try again.");
      invited = true;
      res = await context.supabase.rpc("admin_add_affiliate", args);
    }
    fail(res.error);
    return { ok: true, invited };
  });

export const decidePayoutRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; approve: boolean; note: string; reference: string }) => z.object({ id: z.string().uuid(), approve: z.boolean(), note: z.string().max(500), reference: z.string().max(120) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    fail((await context.supabase.rpc("decide_affiliate_payout_request", { _id: data.id, _approve: data.approve, _note: data.note, _reference: data.reference })).error);
    return { ok: true };
  });

export const assignCouponAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { couponId: string; affiliateId: string | null }) => z.object({ couponId: z.string().uuid(), affiliateId: z.string().uuid().nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    fail((await context.supabase.from("coupons").update({ affiliate_id: data.affiliateId }).eq("id", data.couponId)).error);
    return { ok: true };
  });

export const saveAffiliateMinPayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { paise: number }) => z.object({ paise: z.number().int().min(0).max(100_000_000) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    fail((await context.supabase.from("growth_settings").update({ affiliate_min_payout_paise: data.paise }).eq("id", 1)).error);
    return { ok: true };
  });

export const decideCommissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[]; approve: boolean; note: string }) => z.object({ ids: z.array(z.string().uuid()).min(1).max(500), approve: z.boolean(), note: z.string().max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    fail((await context.supabase.from("affiliate_commissions").update({ status: data.approve ? "approved" : "rejected", note: data.note, decided_by: context.userId, decided_at: new Date().toISOString() }).in("id", data.ids).eq("status", "pending")).error);
    return { ok: true };
  });

/** Records a payout made outside the app (bank transfer etc.). No money is sent from here. */
export const recordPayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { affiliateId: string; commissionIds: string[]; method: string; reference: string }) => z.object({ affiliateId: z.string().uuid(), commissionIds: z.array(z.string().uuid()).min(1).max(500), method: z.string().min(2).max(40), reference: z.string().min(2).max(120) }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    fail((await context.supabase.rpc("record_affiliate_payout", { _affiliate_id: data.affiliateId, _commission_ids: data.commissionIds, _method: data.method, _reference: data.reference })).error);
    return { ok: true };
  });

export const resolveFraud = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await need(context);
    fail((await context.supabase.from("fraud_events").update({ resolved: true, resolved_by: context.userId }).eq("id", data.id)).error);
    return { ok: true };
  });
