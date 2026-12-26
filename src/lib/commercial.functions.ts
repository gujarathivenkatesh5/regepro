import { BUSINESS_ID_RE } from "@/lib/business-id";
/**
 * Master Admin commercial synchronization server functions:
 * Vouchers & gift credits, unified stacking discounts, separate marketing plans,
 * custom pricing deals, plan price history, and owner commercial summary.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { marketingLimitsSchema } from "./marketing-limits";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { chunkIds } from "./chunk";
import { readAllPages } from "./complete-read";
import { evaluateVoucher } from "./commercial-rules";
import { COUPON_CODE_RE, normalizeCode } from "./growth-revenue";

type Ctx = { supabase: unknown; userId: string };
async function requireAdminCtx(context: Ctx) {
  const client = context.supabase as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error?: { message: string } | null }> };
  const [allowed, isAdmin] = await Promise.all([
    hasPlatformPermOrMaster(context, ["growth.manage", "payments.manage"]),
    client.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
  ]);
  if (!allowed) throw new Error("Missing permission: Growth & Revenue or Change bills. The Super Admin can add it in Admin → Admin Team & Roles.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { db: supabaseAdmin, isMasterAdmin: isAdmin.data === true };
}
async function requireAdmin(context: Ctx) {
  return (await requireAdminCtx(context)).db;
}
function ok<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export const listCommercialHub = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { db, isMasterAdmin } = await requireAdminCtx(context);
    const [vouchers, discounts, marketingPlans, assignments, deals, priceHistory] = await Promise.all([
      readAllPages((from, to) => db.from("platform_vouchers").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("platform_discounts").select("*").order("priority", { ascending: true }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("marketing_plans").select("*").order("monthly_price", { ascending: true }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("business_marketing_plans").select("*, marketing_plans(name, tier)").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("custom_pricing_deals").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("plan_price_history").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
    ]);
    return {
      isMasterAdmin,
      vouchers,
      discounts,
      marketingPlans,
      assignments,
      deals,
      priceHistory,
    };
  });

export const createVouchers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    prefix: z.string().trim().min(2).max(16).default("GIFT"),
    customCode: z.string().trim().max(40).optional(),
    name: z.string().trim().min(1).max(120),
    voucherKind: z.enum(["gift", "compensation", "partner", "promotional"]).default("gift"),
    discountType: z.enum(["fixed", "percent"]).default("fixed"),
    valueRupees: z.number().min(0).max(10_000_000).default(0),
    percentValue: z.number().min(0).max(100).nullable().default(null),
    maxUses: z.number().int().min(1).max(1_000_000).default(1),
    count: z.number().int().min(1).max(5000).default(1),
    targetBusinessId: z.string().regex(BUSINESS_ID_RE).nullable().default(null),
    expiresAt: z.string().nullable().default(null),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    if (data.discountType === "percent" && (!data.percentValue || data.percentValue <= 0)) {
      throw new Error("Percentage vouchers require a percentage greater than 0.");
    }
    if (data.discountType === "fixed" && data.valueRupees <= 0) {
      throw new Error("Fixed vouchers require an amount greater than 0.");
    }
    const valuePaise = Math.round(data.valueRupees * 100);
    const cleanCustom = data.customCode ? normalizeCode(data.customCode) : "";
    if (cleanCustom && data.count === 1 && !COUPON_CODE_RE.test(cleanCustom)) {
      throw new Error("Custom code must be 4–40 letters, numbers or dashes.");
    }
    const cleanPrefix = data.prefix.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 16);
    if (!cleanCustom && cleanPrefix.length < 2) {
      throw new Error("Prefix must contain at least 2 letters or numbers.");
    }
    const rows = Array.from({ length: data.count }, () => {
      const code = cleanCustom && data.count === 1
        ? cleanCustom
        : `${cleanPrefix}-${crypto.randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
      return {
        code,
        name: data.name,
        voucher_kind: data.voucherKind,
        discount_type: data.discountType,
        value_paise: valuePaise,
        remaining_paise: valuePaise,
        percent_value: data.discountType === "percent" ? data.percentValue : null,
        max_uses: data.maxUses,
        target_business_id: data.targetBusinessId,
        expires_at: data.expiresAt || null,
        created_by: context.userId,
      };
    });
    const inserted: { id: string; code: string }[] = [];
    for (const batch of chunkIds(rows, 100)) {
      const insRes = await db.from("platform_vouchers").insert(batch).select("id, code");
      if (insRes.error?.code === "23505") throw new Error("That voucher code already exists. Choose a different code.");
      inserted.push(...(ok(insRes) ?? []));
    }
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "voucher.created", details: { count: rows.length, prefix: data.prefix, kind: data.voucherKind } });
    return { created: inserted };
  });

export const redeemVoucherAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    code: z.string().trim().min(2).max(60),
    orderRupees: z.number().positive(),
    businessId: z.string().regex(BUSINESS_ID_RE).nullable().default(null),
    reference: z.string().max(120).default(""),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    const v = ok(await db.from("platform_vouchers").select("*").eq("code", data.code.toUpperCase()).maybeSingle());
    if (!v) throw new Error("Voucher code not found.");
    const evalRes = evaluateVoucher(
      {
        status: v.status,
        discount_type: v.discount_type as "fixed" | "percent",
        value_paise: Number(v.value_paise),
        remaining_paise: Number(v.remaining_paise),
        percent_value: v.percent_value == null ? null : Number(v.percent_value),
        max_uses: v.max_uses,
        used_count: v.used_count,
        target_business_id: v.target_business_id,
        expires_at: v.expires_at,
      },
      Math.round(data.orderRupees * 100),
      data.businessId,
    );
    if (!evalRes.valid) throw new Error(evalRes.reason ?? "Voucher cannot be redeemed.");
    if (evalRes.discountPaise <= 0) throw new Error("Voucher has no redeemable discount value.");
    const nextUses = v.used_count + 1;
    const exhausted = (v.discount_type === "fixed" && evalRes.newRemainingPaise <= 0) || nextUses >= v.max_uses;
    const updated = ok(await db.from("platform_vouchers").update({
      remaining_paise: evalRes.newRemainingPaise,
      used_count: nextUses,
      status: exhausted ? "exhausted" : "active",
      updated_at: new Date().toISOString(),
    }).eq("id", v.id).eq("used_count", v.used_count).eq("remaining_paise", v.remaining_paise).select("id").maybeSingle());
    if (!updated) throw new Error("Voucher was modified concurrently. Please try again.");
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: data.businessId,
      action: "voucher.redeemed",
      details: { voucherId: v.id, code: v.code, amountPaise: evalRes.discountPaise, reference: data.reference },
    });
    return { discountPaise: evalRes.discountPaise, remainingPaise: evalRes.newRemainingPaise };
  });

export const updatePlatformVoucher = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(120),
    voucherKind: z.enum(["gift", "compensation", "partner", "promotional"]),
    discountType: z.enum(["fixed", "percent"]),
    valueRupees: z.number().min(0).max(10_000_000).default(0),
    percentValue: z.number().min(0).max(100).nullable().default(null),
    maxUses: z.number().int().min(1).max(1_000_000).default(1),
    targetBusinessId: z.string().regex(BUSINESS_ID_RE).nullable().default(null),
    expiresAt: z.string().nullable().default(null),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    const cur = ok(await db.from("platform_vouchers").select("*").eq("id", data.id).maybeSingle());
    if (!cur) throw new Error("Voucher not found.");
    if (data.maxUses < cur.used_count) throw new Error("Max uses cannot be below existing redemptions.");
    if (data.discountType === "percent" && (!data.percentValue || data.percentValue <= 0)) {
      throw new Error("Percentage vouchers require a percentage greater than 0.");
    }
    if (data.discountType === "fixed" && data.valueRupees <= 0) {
      throw new Error("Fixed vouchers require an amount greater than 0.");
    }
    const nextValuePaise = data.discountType === "fixed" ? Math.round(data.valueRupees * 100) : 0;
    const spentPaise = Math.max(0, Number(cur.value_paise) - Number(cur.remaining_paise));
    const nextRemainingPaise = data.discountType === "fixed" ? Math.max(0, nextValuePaise - spentPaise) : 0;
    ok(await db.from("platform_vouchers").update({
      name: data.name,
      voucher_kind: data.voucherKind,
      discount_type: data.discountType,
      value_paise: nextValuePaise,
      remaining_paise: nextRemainingPaise,
      percent_value: data.discountType === "percent" ? data.percentValue : null,
      max_uses: data.maxUses,
      target_business_id: data.targetBusinessId,
      expires_at: data.expiresAt || null,
      updated_at: new Date().toISOString(),
    }).eq("id", data.id));
    await db.from("audit_logs").insert({ actor_id: context.userId, business_id: data.targetBusinessId, action: "voucher.updated", details: { id: data.id, code: cur.code, name: data.name } });
    return { ok: true };
  });

export const setPlatformVoucherStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), status: z.enum(["active", "paused", "expired", "archived"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    const updated = ok(await db.from("platform_vouchers").update({ status: data.status, updated_at: new Date().toISOString() }).eq("id", data.id).select("id, code").maybeSingle());
    if (!updated) throw new Error("Voucher not found.");
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "voucher.status_changed", details: { id: data.id, code: updated.code, status: data.status } });
    return { ok: true };
  });

export const deletePlatformVoucher = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), force: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, isMasterAdmin } = await requireAdminCtx(context);
    const cur = ok(await db.from("platform_vouchers").select("*").eq("id", data.id).maybeSingle());
    if (!cur) throw new Error("Voucher not found.");
    const canForce = Boolean(data.force && isMasterAdmin);
    if (cur.used_count > 0 && !canForce) {
      throw new Error("This voucher has already been redeemed — revoke/archive it instead, or Master Admin can force delete.");
    }
    ok(await db.from("platform_vouchers").delete().eq("id", data.id));
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      action: canForce && cur.used_count > 0 ? "voucher.force_deleted" : "voucher.deleted",
      details: { id: data.id, code: cur.code, used_count: cur.used_count, snapshot: cur },
    });
    return { ok: true };
  });

export const savePlatformDiscount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1).max(120),
    discountCategory: z.enum(["seasonal", "festival", "early_bird", "new_user", "bulk", "agency", "enterprise", "renewal", "loyalty", "upgrade", "custom"]).default("seasonal"),
    discountType: z.enum(["percent", "fixed"]).default("percent"),
    discountValue: z.number().min(0).max(10_000_000),
    maxDiscountRupees: z.number().min(0).nullable().default(null),
    minOrderRupees: z.number().min(0).default(0),
    eligiblePlanIds: z.array(z.string().trim().min(1).max(40)).max(30).default([]),
    autoApply: z.boolean().default(false),
    stackable: z.boolean().default(false),
    priority: z.number().int().min(1).max(100).default(10),
    validUntil: z.string().nullable().default(null),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    if (data.discountType === "percent" && data.discountValue > 100) throw new Error("Percentage discount cannot exceed 100%.");
    const payload = {
      name: data.name,
      discount_category: data.discountCategory,
      discount_type: data.discountType,
      discount_value: data.discountValue,
      max_discount_paise: data.maxDiscountRupees != null ? Math.round(data.maxDiscountRupees * 100) : null,
      min_order_paise: Math.round(data.minOrderRupees * 100),
      eligible_plan_ids: data.eligiblePlanIds,
      auto_apply: data.autoApply,
      stackable: data.stackable,
      priority: data.priority,
      valid_until: data.validUntil || null,
      updated_at: new Date().toISOString(),
    };
    if (data.id) {
      ok(await db.from("platform_discounts").update(payload).eq("id", data.id));
      await db.from("audit_logs").insert({ actor_id: context.userId, action: "discount.updated", details: { id: data.id, name: data.name } });
      return { ok: true, id: data.id };
    }
    const row = ok(await db.from("platform_discounts").insert({ ...payload, created_by: context.userId }).select("id").single());
    const id = row?.id ?? "";
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "discount.created", details: { id, name: data.name } });
    return { ok: true, id };
  });

export const toggleDiscountStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), status: z.enum(["active", "paused", "expired", "archived"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    ok(await db.from("platform_discounts").update({ status: data.status, updated_at: new Date().toISOString() }).eq("id", data.id));
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "discount.status_changed", details: { id: data.id, status: data.status } });
    return { ok: true };
  });

export const deletePlatformDiscount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    const cur = ok(await db.from("platform_discounts").select("id, name").eq("id", data.id).maybeSingle());
    if (!cur) throw new Error("Discount not found.");
    ok(await db.from("platform_discounts").delete().eq("id", data.id));
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "discount.deleted", details: { id: data.id, name: cur.name } });
    return { ok: true };
  });

export const saveMarketingPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    id: z.string().regex(/^[a-z0-9_-]{2,40}$/),
    name: z.string().trim().min(1).max(100),
    tier: z.enum(["starter", "growth", "professional", "premium", "enterprise", "custom"]).default("starter"),
    description: z.string().max(400).default(""),
    monthlyPrice: z.number().min(0).max(10_000_000),
    annualPrice: z.number().min(0).max(100_000_000).nullable().default(null),
    features: z.array(z.string().max(60)).max(30).default([]),
    isPublic: z.boolean().default(true),
    limits: marketingLimitsSchema.optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    ok(await db.from("marketing_plans").upsert({
      id: data.id,
      name: data.name,
      tier: data.tier,
      description: data.description,
      monthly_price: data.monthlyPrice,
      annual_price: data.annualPrice,
      features: data.features,
      is_public: data.isPublic,
      status: "active",
      ...(data.limits ? { voucher_limit: data.limits.voucher, coupon_limit: data.limits.coupon, campaign_limit: data.limits.campaign, qr_limit: data.limits.qr, reach_limit: data.limits.reach } : {}),
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" }));
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "marketing_plan.saved", details: { id: data.id, name: data.name } });
    return { ok: true };
  });

export const assignMarketingPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    businessId: z.string().regex(BUSINESS_ID_RE),
    marketingPlanId: z.string().min(2).max(40),
    customPrice: z.number().min(0).nullable().default(null),
    expiresAt: z.string().nullable().default(null),
    notes: z.string().max(300).default(""),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    ok(await db.from("business_marketing_plans").upsert({
      business_id: data.businessId,
      marketing_plan_id: data.marketingPlanId,
      status: "active",
      custom_price: data.customPrice,
      expires_at: data.expiresAt || null,
      notes: data.notes,
      assigned_by: context.userId,
      updated_at: new Date().toISOString(),
    }, { onConflict: "business_id" }));
    await db.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "marketing_plan.assigned", details: { marketingPlanId: data.marketingPlanId } });
    return { ok: true };
  });

export const setMarketingPlanStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().min(2).max(40), status: z.enum(["active", "inactive", "archived"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    ok(await db.from("marketing_plans").update({ status: data.status, updated_at: new Date().toISOString() }).eq("id", data.id));
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "marketing_plan.status_changed", details: { id: data.id, status: data.status } });
    return { ok: true };
  });

export const deleteMarketingPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().min(2).max(40), force: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, isMasterAdmin } = await requireAdminCtx(context);
    const { count, error: cErr } = await db.from("business_marketing_plans").select("id", { count: "exact", head: true }).eq("marketing_plan_id", data.id);
    if (cErr) throw new Error(cErr.message);
    const canForce = Boolean(data.force && isMasterAdmin);
    if ((count ?? 0) > 0 && !canForce) throw new Error("Businesses are still assigned to this plan — remove those assignments or Master Admin can force delete.");
    if ((count ?? 0) > 0 && canForce) {
      ok(await db.from("business_marketing_plans").delete().eq("marketing_plan_id", data.id));
    }
    ok(await db.from("marketing_plans").delete().eq("id", data.id));
    await db.from("audit_logs").insert({ actor_id: context.userId, action: canForce && (count ?? 0) > 0 ? "marketing_plan.force_deleted" : "marketing_plan.deleted", details: { id: data.id, removed_assignments: count ?? 0 } });
    return { ok: true };
  });

export const setMarketingAssignmentStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), status: z.enum(["active", "paused", "expired", "cancelled"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    const row = ok(await db.from("business_marketing_plans").update({ status: data.status, updated_at: new Date().toISOString() }).eq("id", data.id).select("id, business_id").maybeSingle());
    if (!row) throw new Error("Assignment not found.");
    await db.from("audit_logs").insert({ actor_id: context.userId, business_id: row.business_id, action: "marketing_plan.assignment_status", details: { id: data.id, status: data.status } });
    return { ok: true };
  });

export const removeMarketingAssignment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    const row = ok(await db.from("business_marketing_plans").select("id, business_id, marketing_plan_id").eq("id", data.id).maybeSingle());
    if (!row) throw new Error("Assignment not found.");
    ok(await db.from("business_marketing_plans").delete().eq("id", data.id));
    await db.from("audit_logs").insert({ actor_id: context.userId, business_id: row.business_id, action: "marketing_plan.unassigned", details: { marketingPlanId: row.marketing_plan_id } });
    return { ok: true };
  });

export const saveCustomDeal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    id: z.string().uuid().optional(),
    businessId: z.string().regex(BUSINESS_ID_RE).nullable().default(null),
    title: z.string().trim().min(1).max(120),
    planId: z.string().max(40).nullable().default(null),
    billingCycle: z.enum(["monthly", "quarterly", "half_yearly", "annual", "lifetime", "custom"]).default("annual"),
    customPriceRupees: z.number().min(0).max(100_000_000),
    discountPercent: z.number().min(0).max(100).default(0),
    validUntil: z.string().nullable().default(null),
    notes: z.string().max(300).default(""),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    const payload = {
      business_id: data.businessId,
      title: data.title,
      plan_id: data.planId || null,
      billing_cycle: data.billingCycle,
      custom_price_paise: Math.round(data.customPriceRupees * 100),
      discount_percent: data.discountPercent,
      valid_until: data.validUntil || null,
      notes: data.notes,
    };
    if (data.id) {
      ok(await db.from("custom_pricing_deals").update(payload).eq("id", data.id));
      await db.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "custom_deal.updated", details: { id: data.id, title: data.title } });
      return { ok: true, id: data.id };
    }
    const row = ok(await db.from("custom_pricing_deals").insert({ ...payload, created_by: context.userId }).select("id").single());
    const id = row?.id ?? "";
    await db.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "custom_deal.created", details: { id, title: data.title } });
    return { ok: true, id };
  });

export const setCustomDealStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), status: z.enum(["active", "used", "expired", "cancelled"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await requireAdmin(context);
    const row = ok(await db.from("custom_pricing_deals").update({ status: data.status }).eq("id", data.id).select("id, business_id").maybeSingle());
    if (!row) throw new Error("Custom deal not found.");
    await db.from("audit_logs").insert({ actor_id: context.userId, business_id: row.business_id, action: "custom_deal.status_changed", details: { id: data.id, status: data.status } });
    return { ok: true };
  });

export const deleteCustomDeal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), force: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { db, isMasterAdmin } = await requireAdminCtx(context);
    const cur = ok(await db.from("custom_pricing_deals").select("*").eq("id", data.id).maybeSingle());
    if (!cur) throw new Error("Custom deal not found.");
    const used = cur.status === "used" || cur.used_count > 0;
    const canForce = Boolean(data.force && isMasterAdmin);
    if (used && !canForce) throw new Error("This deal has already been used — cancel it instead, or Master Admin can force delete.");
    ok(await db.from("custom_pricing_deals").delete().eq("id", data.id));
    await db.from("audit_logs").insert({ actor_id: context.userId, business_id: cur.business_id, action: used && canForce ? "custom_deal.force_deleted" : "custom_deal.deleted", details: { id: data.id, title: cur.title, snapshot: cur } });
    return { ok: true };
  });

export const getBusinessCommercialSummary = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const [mp, deals] = await Promise.all([
      context.supabase.from("business_marketing_plans").select("*, marketing_plans(name, tier, monthly_price, features)").eq("business_id", data.businessId).maybeSingle(),
      context.supabase.from("custom_pricing_deals").select("id, title, billing_cycle, custom_price_paise, discount_percent, valid_until, status").eq("business_id", data.businessId).eq("status", "active"),
    ]);
    return { marketingPlan: ok(mp) ?? null, customDeals: ok(deals) ?? [] };
  });