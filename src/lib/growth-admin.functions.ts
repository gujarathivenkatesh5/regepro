import { BUSINESS_ID_RE } from "@/lib/business-id";
// Growth & Revenue admin: campaigns, coupons, wallet, referrals, affiliates, payouts and fraud review.
// Verifies Master Admin (`has_role`) or `growth.manage` via caller's JWT before running authorized queries.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { safeAffiliateRedirect } from "./affiliate-invite";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { COUPON_CODE_RE, normalizeCode, parseCouponCsv, parseRules } from "./growth-revenue";
import { readAllPages } from "./complete-read";
import { chunkIds } from "./chunk";
import { buildAffiliateClickCounts, buildGrowthOverview, generateBatchCouponCode, type OverviewPayment } from "./growth-overview";
import { requireGrowthAdmin, userBelongsToBusiness } from "./growth-admin-auth.server";
import { asUntypedDb } from "./untyped-db";
export type GrowthOverview = {
  coupons_total: number; coupons_active: number; coupons_expired: number; redemptions: number; pending_payments_with_coupon: number;
  discount_paise: number; credits_issued_paise: number; credits_used_paise: number; referrals_registered: number; referrals_successful: number;
  referral_rewards_paise: number; affiliate_conversions: number; commissions_pending_paise: number; commissions_approved_paise: number;
  gross_sales_paise: number; collected_paise: number; refunded_paise: number; referral_revenue_paise: number; promo_revenue_paise: number; fraud_open: number;
  top_campaigns: { name: string; code: string; redemptions: number; discount_paise: number; revenue_paise: number }[];
  referral_leaders: { name: string | null; code: string; successful: number; total: number }[];
};
const fail = (e: { message: string } | null) => { if (e) throw new Error(e.message); };

async function readChunks<T>(ids: string[], fetchChunk: (chunk: string[]) => Promise<T[]>, size = 40): Promise<T[]> {
  const out: T[] = [];
  for (const chunk of chunkIds(ids, size)) out.push(...(await fetchChunk(chunk)));
  return out;
}

export const growthAdminData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { from?: string | null; to?: string | null }) => z.object({ from: z.string().datetime({ offset: true }).nullable().default(null), to: z.string().datetime({ offset: true }).nullable().default(null) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, isMasterAdmin } = await requireGrowthAdmin(context);
    const [settings, campaigns, coupons, referrals, affiliates, commissions, payouts, fraud, requests, clicks, affCodes, couponRedemptions, payments, wallet] = await Promise.all([
      db.from("growth_settings").select("*").eq("id", 1).maybeSingle(),
      readAllPages((from, to) => db.from("growth_campaigns").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("coupons").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("platform_referrals").select("id, status, reason, reward_paise, created_at, decided_at, referred_business_id, code_id").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("affiliates").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("affiliate_commissions").select("id, affiliate_id, amount_paise, status, note, created_at, payment_id").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("payout_records").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("fraud_events").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("affiliate_payout_requests").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("affiliate_link_clicks").select("affiliate_id, created_at").order("id").range(from, to)),
      readAllPages((from, to) => db.from("referral_codes").select("id, code, affiliate_id").not("affiliate_id", "is", null).order("id").range(from, to)),
      readAllPages((from, to) => db.from("coupon_redemptions").select("id, coupon_id, payment_id, status, discount_paise, created_at").order("id").range(from, to)),
      readAllPages((from, to) => asUntypedDb(db).from<OverviewPayment>("subscription_payments").select("id, business_id, status, coupon_id, voucher_id, auto_discount_paise, gross_paise, amount_paise, refunded_paise, discount_paise, referral_discount_paise, paid_at, created_at").order("id").range(from, to)),
      readAllPages((from, to) => db.from("promo_wallet_ledger").select("entry_type, credit_type, amount_paise, created_at").order("id").range(from, to)),
    ]);
    fail(settings.error);
    // platform_referrals has no foreign key to referral_codes, so join the codes here.
    const codeIds = [...new Set(referrals.map((r) => r.code_id).filter(Boolean))];
    const codes = await readChunks(codeIds, (chunk) =>
      readAllPages((from, to) => db.from("referral_codes").select("id, code, business_id, group_id, affiliate_id").in("id", chunk).order("id").range(from, to)),
    );
    const bizIds = [...new Set(codes.map((c) => c.business_id).filter((x): x is string => Boolean(x)))];
    const groupIds = [...new Set(codes.map((c) => c.group_id).filter((x): x is string => Boolean(x)))];
    const [bizRows, groupRows] = await Promise.all([
      readChunks(bizIds, async (chunk) => {
        const res = await db.from("businesses").select("id, name").in("id", chunk);
        fail(res.error);
        return res.data ?? [];
      }),
      readChunks(groupIds, async (chunk) => {
        const res = await db.from("business_groups").select("id, name").in("id", chunk);
        fail(res.error);
        return res.data ?? [];
      }),
    ]);
    const codeById = new Map(codes.map((c) => [c.id, c]));
    const referralRows = referrals.map(({ code_id, ...r }) => ({ ...r, referral_codes: codeById.get(code_id)! })).filter((r) => r.referral_codes);
    const overview = buildGrowthOverview({
      from: data.from,
      to: data.to,
      coupons,
      redemptions: couponRedemptions,
      payments,
      wallet,
      referrals,
      commissions,
      fraudOpen: fraud.filter((f) => !f.resolved).length,
      campaigns,
      codes,
      businessNames: new Map(bizRows.map((b) => [b.id, b.name])),
      groupNames: new Map(groupRows.map((g) => [g.id, g.name])),
      affiliateNames: new Map(affiliates.map((a) => [a.id, a.name])),
    });
    return {
      isMasterAdmin,
      overview,
      settings: settings.data,
      campaigns,
      coupons,
      referrals: referralRows,
      affiliates,
      payoutRequests: requests,
      affiliateClicks: buildAffiliateClickCounts(clicks),
      affiliateCodes: affCodes,
      commissions,
      payouts,
      fraud,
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
    const { db } = await requireGrowthAdmin(context);
    fail((await db.from("growth_settings").update({ ...data, updated_by: context.userId, updated_at: new Date().toISOString() }).eq("id", 1)).error);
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
    const { db } = await requireGrowthAdmin(context);
    const { id, ...row } = data;
    if (id) fail((await db.from("growth_campaigns").update(row).eq("id", id)).error);
    else fail((await db.from("growth_campaigns").insert({ ...row, created_by: context.userId })).error);
    await db.from("audit_logs").insert({ actor_id: context.userId, action: id ? "growth.campaign_updated" : "growth.campaign_created", details: { id: id ?? null, name: row.name, status: row.status } });
    return { ok: true };
  });

export const deleteCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    const { data: camp, error: fErr } = await db.from("growth_campaigns").select("id, name, code").eq("id", data.id).maybeSingle();
    fail(fErr);
    if (!camp) throw new Error("Campaign not found.");
    fail((await db.from("growth_campaigns").delete().eq("id", data.id)).error);
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "growth.campaign_deleted", details: { id: data.id, name: camp.name, code: camp.code } });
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
    const { db } = await requireGrowthAdmin(context);
    const code = normalizeCode(data.code);
    if (!COUPON_CODE_RE.test(code)) throw new Error("Code must be 4–40 letters, numbers or dashes");
    if (data.benefit === "percent" && data.value > 100) throw new Error("A percentage can't be more than 100");
    if (data.starts_at && data.expires_at && Date.parse(data.expires_at) <= Date.parse(data.starts_at)) throw new Error("Expiry must be after the start");
    const rules = parseRules(data.rules);
    const { id, ...rest } = data;
    const row = { ...rest, code, rules: rules as never };
    if (id) {
      const { error } = await db.from("coupons").update(row).eq("id", id);
      if (error?.code === "23505") throw new Error("That code already exists");
      fail(error);
    } else {
      const { error } = await db.from("coupons").insert({ ...row, created_by: context.userId });
      if (error?.code === "23505") throw new Error("That code already exists");
      fail(error);
    }
    return { ok: true };
  });

export const setCouponStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[]; status: "active" | "suspended" | "revoked" }) => z.object({ ids: z.array(z.string().uuid()).min(1).max(5000), status: z.enum(["active", "suspended", "revoked"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    for (const chunk of chunkIds(data.ids, 40)) {
      fail((await db.from("coupons").update({ status: data.status }).in("id", chunk)).error);
    }
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "growth.coupon_status_changed", details: { count: data.ids.length, status: data.status } });
    return { ok: true };
  });

export const deleteCoupons = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[]; force?: boolean }) => z.object({ ids: z.array(z.string().uuid()).min(1).max(5000), force: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, isMasterAdmin } = await requireGrowthAdmin(context);
    const canForce = Boolean(data.force && isMasterAdmin);
    const [rows, redemptions] = await Promise.all([
      readChunks(data.ids, async (chunk) => {
        const res = await db.from("coupons").select("id, code, used_count").in("id", chunk);
        fail(res.error);
        return res.data ?? [];
      }, 40),
      readChunks(data.ids, async (chunk) => {
        const res = await db.from("coupon_redemptions").select("coupon_id").in("coupon_id", chunk);
        fail(res.error);
        return res.data ?? [];
      }, 40),
    ]);
    const usedIds = new Set(redemptions.map((r) => r.coupon_id));
    for (const row of rows) {
      if (row.used_count > 0) usedIds.add(row.id);
    }
    const deletable = canForce ? rows.map((r) => r.id) : rows.filter((r) => !usedIds.has(r.id)).map((r) => r.id);
    const blocked = canForce ? [] : rows.filter((r) => usedIds.has(r.id)).map((r) => r.code);
    if (!deletable.length) {
      throw new Error(`Cannot delete redeemed code(s): ${blocked.slice(0, 5).join(", ")}. Revoke them instead, or Master Admin can force delete.`);
    }
    for (const chunk of chunkIds(deletable, 40)) {
      if (canForce) {
        fail((await db.from("coupon_redemptions").delete().in("coupon_id", chunk)).error);
        fail((await db.from("coupon_notice_log").delete().in("coupon_id", chunk)).error);
        fail((await db.from("subscription_payments").update({ coupon_id: null }).in("coupon_id", chunk)).error);
      }
      fail((await db.from("coupons").delete().in("id", chunk)).error);
    }
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      action: canForce ? "growth.coupons_force_deleted" : "growth.coupons_deleted",
      details: { deleted: deletable.length, blocked: blocked.length, forced: canForce, codes: rows.map((r) => r.code).slice(0, 50) },
    });
    return { deleted: deletable.length, blocked };
  });

export const generateCouponBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { templateId: string; count: number; prefix: string }) => z.object({ templateId: z.string().uuid(), count: z.number().int().min(1).max(5000), prefix: z.string().max(12) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    const { data: tpl, error: tplErr } = await db.from("coupons").select("*").eq("id", data.templateId).maybeSingle();
    fail(tplErr);
    if (!tpl) throw new Error("Template not found");
    const batchId = crypto.randomUUID();
    const createdCodes: string[] = [];
    const seen = new Set<string>();
    let attempts = 0;
    while (createdCodes.length < data.count && attempts < data.count * 3) {
      const need = data.count - createdCodes.length;
      const batch: string[] = [];
      while (batch.length < Math.min(need, 500) && attempts < data.count * 3) {
        attempts += 1;
        const code = generateBatchCouponCode(data.prefix);
        if (seen.has(code)) continue;
        seen.add(code);
        batch.push(code);
      }
      if (!batch.length) break;
      const rows = batch.map((code) => ({
        code,
        campaign_id: tpl.campaign_id,
        kind: tpl.kind,
        description: tpl.description,
        benefit: tpl.benefit,
        value: tpl.value,
        max_discount_paise: tpl.max_discount_paise,
        min_purchase_paise: tpl.min_purchase_paise,
        plan_ids: tpl.plan_ids,
        intervals: tpl.intervals,
        org_types: tpl.org_types,
        business_ids: tpl.business_ids,
        group_ids: tpl.group_ids,
        countries: tpl.countries,
        starts_at: tpl.starts_at,
        expires_at: tpl.expires_at,
        total_limit: 1,
        per_business_limit: 1,
        customer_scope: tpl.customer_scope,
        recurring: tpl.recurring,
        stackable: tpl.stackable,
        rules: tpl.rules,
        status: "active",
        batch_id: batchId,
        created_by: context.userId,
      }));
      const { data: inserted, error: insErr } = await db.from("coupons").insert(rows).select("code");
      if (insErr) {
        if (insErr.code === "23505") {
          for (const row of rows) {
            const single = await db.from("coupons").insert(row).select("code").maybeSingle();
            if (!single.error && single.data) createdCodes.push(single.data.code);
            else if (single.error && single.error.code !== "23505") fail(single.error);
          }
          continue;
        }
        fail(insErr);
      }
      createdCodes.push(...(inserted ?? []).map((r) => r.code));
    }
    return { batchId, codes: createdCodes };
  });

export const importCoupons = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { csv: string; campaignId: string | null }) => z.object({ csv: z.string().max(500_000), campaignId: z.string().uuid().nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    const { rows, errors } = parseCouponCsv(data.csv);
    if (rows.length > 5000) throw new Error("Import up to 5,000 codes at a time");
    let added = 0; const dupes: string[] = [];
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      const { data: existing, error: exErr } = await db.from("coupons").select("code").in("code", chunk.map((r) => r.code));
      fail(exErr);
      const taken = new Set((existing ?? []).map((e) => e.code.toUpperCase()));
      const fresh = chunk.filter((r) => !taken.has(r.code));
      dupes.push(...chunk.filter((r) => taken.has(r.code)).map((r) => r.code));
      if (fresh.length) {
        const { error } = await db.from("coupons").insert(fresh.map((r) => ({ ...r, campaign_id: data.campaignId, created_by: context.userId })));
        fail(error); added += fresh.length;
      }
    }
    return { added, errors, duplicates: dupes };
  });

export const adjustWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; amountPaise: number; creditType: string; note: string; expiresAt: string | null }) => z.object({
    businessId: z.string().regex(BUSINESS_ID_RE), amountPaise: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 100_000_000, "Enter a valid amount"),
    creditType: z.enum(["promotional", "compensation", "loyalty", "campaign", "admin", "subscription"]), note: z.string().trim().min(3, "Add a reason").max(300), expiresAt: z.string().datetime({ offset: true }).nullable(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, isMasterAdmin } = await requireGrowthAdmin(context);
    if (data.amountPaise > 0 && !isMasterAdmin && (await userBelongsToBusiness(db, context.userId, data.businessId))) {
      throw new Error("You can't add credit to a business you belong to. Ask another admin.");
    }
    if (data.amountPaise < 0) {
      const { data: balRaw, error: balErr } = await db.rpc("promo_wallet_balance", { _business_id: data.businessId });
      fail(balErr);
      const bal = Number(balRaw ?? 0);
      if (bal + data.amountPaise < 0) throw new Error(`Only ₹${(bal / 100).toLocaleString("en-IN")} is available to deduct`);
    }
    const { error: insErr } = await db.from("promo_wallet_ledger").insert({
      business_id: data.businessId,
      entry_type: data.amountPaise > 0 ? "credit" : "debit",
      credit_type: data.creditType,
      amount_paise: data.amountPaise,
      expires_at: data.amountPaise > 0 ? data.expiresAt : null,
      source: "admin",
      idempotency_key: `admin:${crypto.randomUUID()}`,
      note: data.note,
      created_by: context.userId,
    });
    fail(insErr);
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: data.businessId,
      action: "growth.wallet_adjusted",
      details: { amount_paise: data.amountPaise, type: data.creditType },
    });
    return { ok: true };
  });

export const walletLedger = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string }) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    const [rowsRes, balRes, bizRes] = await Promise.all([
      db.from("promo_wallet_ledger").select("*").eq("business_id", data.businessId).order("created_at", { ascending: false }).limit(200),
      db.rpc("promo_wallet_balance", { _business_id: data.businessId }),
      db.from("businesses").select("name, bid").eq("id", data.businessId).maybeSingle(),
    ]);
    fail(rowsRes.error);
    fail(balRes.error);
    fail(bizRes.error);
    return { rows: rowsRes.data ?? [], balance: Number(balRes.data ?? 0), business: bizRes.data };
  });

export const decideReferral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; approve: boolean; reason: string }) => z.object({ id: z.string().uuid(), approve: z.boolean(), reason: z.string().max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, isMasterAdmin } = await requireGrowthAdmin(context);
    const { data: ref, error: refErr } = await db.from("platform_referrals").select("*").eq("id", data.id).maybeSingle();
    fail(refErr);
    if (!ref || !["registered", "qualified"].includes(ref.status)) throw new Error("This referral has already been decided");
    const reason = data.reason.trim().slice(0, 300);
    if (!data.approve) {
      const { data: updated, error: updErr } = await db
        .from("platform_referrals")
        .update({ status: "rejected", reason, decided_at: new Date().toISOString() })
        .eq("id", ref.id)
        .in("status", ["registered", "qualified"])
        .select("id")
        .maybeSingle();
      fail(updErr);
      if (!updated) throw new Error("This referral has already been decided");
      const { error: commErr } = await db
        .from("affiliate_commissions")
        .update({ status: "rejected", note: `Referral rejected: ${reason}`.slice(0, 300), decided_by: context.userId, decided_at: new Date().toISOString() })
        .eq("referral_id", ref.id)
        .in("status", ["pending", "approved"]);
      fail(commErr);
      return { ok: true };
    }
    if (ref.status !== "qualified") throw new Error("Only referrals with a qualifying payment can be rewarded");
    const [{ data: rc, error: rcErr }, { data: settings, error: sErr }] = await Promise.all([
      db.from("referral_codes").select("business_id").eq("id", ref.code_id).maybeSingle(),
      db.from("growth_settings").select("referral_credit_days").eq("id", 1).maybeSingle(),
    ]);
    fail(rcErr);
    fail(sErr);
    if (rc?.business_id && ref.reward_paise > 0) {
      if (!isMasterAdmin && (await userBelongsToBusiness(db, context.userId, rc.business_id))) {
        throw new Error("You can't approve a reward for a business you belong to. Ask another admin.");
      }
    }
    const { data: claimed, error: claimErr } = await db
      .from("platform_referrals")
      .update({ status: "rewarded", reason, decided_at: new Date().toISOString() })
      .eq("id", ref.id)
      .eq("status", "qualified")
      .select("id")
      .maybeSingle();
    fail(claimErr);
    if (!claimed) throw new Error("This referral has already been decided");
    if (rc?.business_id && ref.reward_paise > 0) {
      const days = Math.max(1, Number(settings?.referral_credit_days ?? 365));
      const { error: ledErr } = await db.from("promo_wallet_ledger").insert({
        business_id: rc.business_id,
        entry_type: "credit",
        credit_type: "referral",
        amount_paise: ref.reward_paise,
        expires_at: new Date(Date.now() + days * 86_400_000).toISOString(),
        source: "referral",
        source_ref: ref.id,
        idempotency_key: `referral:${ref.id}`,
        note: "Referral reward (approved)",
        created_by: context.userId,
      });
      if (ledErr && ledErr.code !== "23505") {
        await db.from("platform_referrals").update({ status: "qualified", decided_at: null }).eq("id", ref.id);
        fail(ledErr);
      }
    }
    return { ok: true };
  });

export const decideAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; status: "approved" | "suspended" | "rejected" | "blocked"; commissionType: "percent" | "fixed"; commissionValue: number; recurring: boolean; reason?: string; adminNote?: string }) => z.object({
    id: z.string().uuid(), status: z.enum(["approved", "suspended", "rejected", "blocked"]), commissionType: z.enum(["percent", "fixed"]), commissionValue: z.number().min(0).max(100000), recurring: z.boolean(),
    reason: z.string().max(500).optional(), adminNote: z.string().max(1000).optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    if (data.commissionType === "percent" && data.commissionValue > 90) throw new Error("Commission can't be more than 90%");
    if (data.status !== "approved" && (data.reason ?? "").trim().length < 3) throw new Error("Give a reason the affiliate will see");
    fail((await db.from("affiliates").update({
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
    await requireGrowthAdmin(context);
    const args = { _email: data.email, _name: data.name, _commission_type: data.commissionType, _commission_value: data.commissionValue, _recurring: data.recurring, _phone: data.phone };
    let res = await context.supabase.rpc("admin_add_affiliate", args);
    let invited = false;
    if (res.error?.message.includes("No account uses that email")) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const inv = await supabaseAdmin.auth.admin.inviteUserByEmail(data.email, { redirectTo: safeAffiliateRedirect(data.redirectTo), data: { full_name: data.name } });
      if (inv.error) {
        console.error("[addAffiliate] inviteUserByEmail failed:", inv.error.message);
        throw new Error(`Could not send the invitation email (${inv.error.message}). Please check SMTP settings and try again.`);
      }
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
    await requireGrowthAdmin(context);
    fail((await context.supabase.rpc("decide_affiliate_payout_request", { _id: data.id, _approve: data.approve, _note: data.note, _reference: data.reference })).error);
    return { ok: true };
  });

export const assignCouponAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { couponId: string; affiliateId: string | null }) => z.object({ couponId: z.string().uuid(), affiliateId: z.string().uuid().nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    fail((await db.from("coupons").update({ affiliate_id: data.affiliateId }).eq("id", data.couponId)).error);
    return { ok: true };
  });

export const saveAffiliateMinPayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { paise: number }) => z.object({ paise: z.number().int().min(0).max(100_000_000) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    fail((await db.from("growth_settings").update({ affiliate_min_payout_paise: data.paise }).eq("id", 1)).error);
    return { ok: true };
  });

export const decideCommissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[]; approve: boolean; note: string }) => z.object({ ids: z.array(z.string().uuid()).min(1).max(5000), approve: z.boolean(), note: z.string().max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    const now = new Date().toISOString();
    for (const chunk of chunkIds(data.ids, 40)) {
      fail((await db.from("affiliate_commissions").update({ status: data.approve ? "approved" : "rejected", note: data.note, decided_by: context.userId, decided_at: now }).in("id", chunk).eq("status", "pending")).error);
    }
    return { ok: true };
  });

/** Records a payout made outside the app (bank transfer etc.). No money is sent from here. */
export const recordPayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { affiliateId: string; commissionIds: string[]; method: string; reference: string }) => z.object({ affiliateId: z.string().uuid(), commissionIds: z.array(z.string().uuid()).min(1).max(5000), method: z.string().min(2).max(40), reference: z.string().min(2).max(120) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    const eligible = await readChunks(data.commissionIds, async (chunk) => {
      const res = await db
        .from("affiliate_commissions")
        .select("id, amount_paise")
        .in("id", chunk)
        .eq("affiliate_id", data.affiliateId)
        .eq("status", "approved");
      fail(res.error);
      return res.data ?? [];
    }, 40);
    if (eligible.length === 0) throw new Error("Choose approved commissions");
    const total = eligible.reduce((sum, c) => sum + Number(c.amount_paise ?? 0), 0);
    if (total <= 0) throw new Error("Choose approved commissions");
    const ids = eligible.map((c) => c.id);
    const { data: payout, error: pErr } = await db
      .from("payout_records")
      .insert({
        affiliate_id: data.affiliateId,
        amount_paise: total,
        method: data.method.slice(0, 40),
        reference: data.reference.slice(0, 120),
        created_by: context.userId,
      })
      .select("id")
      .single();
    fail(pErr);
    const paidIds: string[] = [];
    let uErr: { message: string } | null = null;
    const now = new Date().toISOString();
    for (const chunk of chunkIds(ids, 40)) {
      const res = await db
        .from("affiliate_commissions")
        .update({ status: "paid", payout_id: payout!.id, decided_by: context.userId, decided_at: now })
        .in("id", chunk)
        .eq("affiliate_id", data.affiliateId)
        .eq("status", "approved")
        .select("id");
      if (res.error) { uErr = res.error; break; }
      paidIds.push(...(res.data ?? []).map((r) => r.id));
    }
    if (uErr || paidIds.length !== ids.length) {
      for (const chunk of chunkIds(paidIds, 40)) {
        await db.from("affiliate_commissions").update({ status: "approved", payout_id: null }).in("id", chunk);
      }
      await db.from("payout_records").delete().eq("id", payout!.id);
      if (uErr) fail(uErr);
      throw new Error("Commissions changed while recording the payout; please try again");
    }
    return { ok: true };
  });

export const resolveFraud = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; resolved?: boolean }) => z.object({ id: z.string().uuid(), resolved: z.boolean().default(true) }).parse(d))
  .handler(async ({ data, context }) => {
    const { db } = await requireGrowthAdmin(context);
    fail((await db.from("fraud_events").update({ resolved: data.resolved, resolved_by: data.resolved ? context.userId : null }).eq("id", data.id)).error);
    await db.from("audit_logs").insert({ actor_id: context.userId, action: data.resolved ? "growth.fraud_reviewed" : "growth.fraud_reopened", details: { id: data.id } });
    return { ok: true };
  });

/** Master Admin permanent delete helpers for affiliates, referrals, commissions, payouts, requests & fraud logs.
 *  Every delete requires `has_role('admin')` via caller's JWT and writes a full JSON snapshot to audit_logs first. */
async function requireMasterGrowthAdmin(context: { supabase: unknown; userId: string }) {
  const { db, isMasterAdmin } = await requireGrowthAdmin(context);
  if (!isMasterAdmin) throw new Error("Only Master Admin can permanently delete these records.");
  return db;
}

export const deleteAffiliate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireMasterGrowthAdmin(context);
    const { data: aff, error: affErr } = await db.from("affiliates").select("*").eq("id", data.id).maybeSingle();
    fail(affErr);
    if (!aff) throw new Error("Affiliate member not found.");
    const [
      { data: refCodes, error: rcErr },
      { count: commCount, error: commErr },
      { count: payCount, error: payErr },
      { count: reqCount, error: reqErr },
    ] = await Promise.all([
      db.from("referral_codes").select("id, code").eq("affiliate_id", data.id),
      db.from("affiliate_commissions").select("id", { count: "exact", head: true }).eq("affiliate_id", data.id),
      db.from("payout_records").select("id", { count: "exact", head: true }).eq("affiliate_id", data.id),
      db.from("affiliate_payout_requests").select("id", { count: "exact", head: true }).eq("affiliate_id", data.id),
    ]);
    fail(rcErr);
    fail(commErr);
    fail(payErr);
    fail(reqErr);
    const codeIds = (refCodes ?? []).map((r) => r.id);
    fail((await db.from("audit_logs").insert({
      actor_id: context.userId,
      action: "growth.affiliate_force_deleted",
      details: { affiliate: aff, removed: { codes: codeIds.length, commissions: commCount ?? 0, payouts: payCount ?? 0, requests: reqCount ?? 0 } },
    })).error);
    // Clear ON DELETE RESTRICT / history references cleanly before deleting the affiliate record.
    fail((await db.from("affiliate_commissions").delete().eq("affiliate_id", data.id)).error);
    fail((await db.from("affiliate_payout_requests").delete().eq("affiliate_id", data.id)).error);
    fail((await db.from("payout_records").delete().eq("affiliate_id", data.id)).error);
    fail((await db.from("affiliate_commission_rules").delete().eq("affiliate_id", data.id)).error);
    fail((await db.from("affiliate_link_clicks").delete().eq("affiliate_id", data.id)).error);
    fail((await db.from("affiliate_leads").delete().eq("affiliate_id", data.id)).error);
    fail((await db.from("affiliate_attribution_decisions").update({ link_affiliate_id: null }).eq("link_affiliate_id", data.id)).error);
    fail((await db.from("affiliate_attribution_decisions").update({ coupon_affiliate_id: null }).eq("coupon_affiliate_id", data.id)).error);
    fail((await db.from("affiliate_attribution_decisions").update({ credited_affiliate_id: null }).eq("credited_affiliate_id", data.id)).error);
    fail((await db.from("coupons").update({ affiliate_id: null }).eq("affiliate_id", data.id)).error);
    if (codeIds.length > 0) {
      const refs = await readChunks(codeIds, async (chunk) => {
        const res = await db.from("platform_referrals").select("id").in("code_id", chunk);
        fail(res.error);
        return res.data ?? [];
      }, 40);
      const refIds = refs.map((r) => r.id);
      for (const chunk of chunkIds(refIds, 40)) {
        fail((await db.from("affiliate_referral_corrections").update({ referral_id: null }).in("referral_id", chunk)).error);
      }
      for (const chunk of chunkIds(codeIds, 40)) {
        fail((await db.from("platform_referrals").delete().in("code_id", chunk)).error);
        fail((await db.from("referral_codes").delete().in("id", chunk)).error);
      }
    }
    fail((await db.from("affiliates").delete().eq("id", data.id)).error);
    return { ok: true };
  });

export const deleteReferral = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireMasterGrowthAdmin(context);
    const { data: row, error: rErr } = await db.from("platform_referrals").select("*").eq("id", data.id).maybeSingle();
    fail(rErr);
    if (!row) throw new Error("Referral not found.");
    fail((await db.from("audit_logs").insert({ actor_id: context.userId, business_id: row.referred_business_id, action: "growth.referral_deleted", details: { snapshot: row } })).error);
    fail((await db.from("affiliate_commissions").update({ referral_id: null }).eq("referral_id", data.id)).error);
    fail((await db.from("affiliate_referral_corrections").update({ referral_id: null }).eq("referral_id", data.id)).error);
    fail((await db.from("platform_referrals").delete().eq("id", data.id)).error);
    return { ok: true };
  });

export const deletePayoutRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireMasterGrowthAdmin(context);
    const { data: row, error: rErr } = await db.from("affiliate_payout_requests").select("*").eq("id", data.id).maybeSingle();
    fail(rErr);
    if (!row) throw new Error("Payout request not found.");
    fail((await db.from("audit_logs").insert({ actor_id: context.userId, action: "growth.payout_request_deleted", details: { snapshot: row } })).error);
    fail((await db.from("affiliate_payout_requests").delete().eq("id", data.id)).error);
    return { ok: true };
  });

export const deletePayoutRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireMasterGrowthAdmin(context);
    const { data: row, error: rErr } = await db.from("payout_records").select("*").eq("id", data.id).maybeSingle();
    fail(rErr);
    if (!row) throw new Error("Payout record not found.");
    fail((await db.from("audit_logs").insert({ actor_id: context.userId, action: "growth.payout_record_deleted", details: { snapshot: row } })).error);
    fail((await db.from("affiliate_commissions").update({ payout_id: null }).eq("payout_id", data.id)).error);
    fail((await db.from("affiliate_payout_requests").update({ payout_id: null }).eq("payout_id", data.id)).error);
    fail((await db.from("payout_records").delete().eq("id", data.id)).error);
    return { ok: true };
  });

export const deleteFraudEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireMasterGrowthAdmin(context);
    const { data: row, error: rErr } = await db.from("fraud_events").select("*").eq("id", data.id).maybeSingle();
    fail(rErr);
    if (!row) throw new Error("Fraud event not found.");
    fail((await db.from("audit_logs").insert({ actor_id: context.userId, action: "growth.fraud_event_deleted", details: { snapshot: row } })).error);
    fail((await db.from("fraud_events").delete().eq("id", data.id)).error);
    return { ok: true };
  });

export const clearFraudEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { mode: "resolved" | "all" }) => z.object({ mode: z.enum(["resolved", "all"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireMasterGrowthAdmin(context);
    let countQ = db.from("fraud_events").select("id", { count: "exact", head: true });
    if (data.mode === "resolved") countQ = countQ.eq("resolved", true);
    const { count: plannedCount, error: countErr } = await countQ;
    fail(countErr);
    fail((await db.from("audit_logs").insert({ actor_id: context.userId, action: "growth.fraud_events_cleared", details: { mode: data.mode, planned_delete: plannedCount ?? 0 } })).error);
    let q = db.from("fraud_events").delete({ count: "exact" });
    if (data.mode === "resolved") q = q.eq("resolved", true);
    else q = q.not("id", "is", null);
    const { count, error } = await q;
    fail(error);
    return { deleted: count ?? 0 };
  });

export const deleteAffiliateCommissions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { ids: string[] }) => z.object({ ids: z.array(z.string().uuid()).min(1).max(5000) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireMasterGrowthAdmin(context);
    const rows = await readChunks(data.ids, async (chunk) => {
      const res = await db.from("affiliate_commissions").select("*").in("id", chunk);
      fail(res.error);
      return res.data ?? [];
    }, 40);
    if (!rows.length) throw new Error("Commission record(s) not found.");
    fail((await db.from("audit_logs").insert({
      actor_id: context.userId,
      action: "growth.affiliate_commissions_deleted",
      details: { deleted: rows.length, snapshots: rows.slice(0, 50) },
    })).error);
    for (const chunk of chunkIds(data.ids, 40)) {
      fail((await db.from("affiliate_commissions").delete().in("id", chunk)).error);
    }
    return { deleted: rows.length };
  });
