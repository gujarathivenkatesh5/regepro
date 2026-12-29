import { BUSINESS_ID_RE } from "@/lib/business-id";
/**
 * Server functions for the Unified Voucher & Coupon Promotion Engine and Master Admin Role Inventory Matrix.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { ALL_MODULE_KEYS, canonicalPromotionCode, generatePromotionCodes, randomCodeSuffix } from "./promotion-engine";
import { businessPromotionAccess, platformPromotionAccess, promotionStatusAllowed, requirePromotionWrite } from "./promotion-access";
import { createPublicClient } from "./public-client.server";
import { callerCoordsSchema } from "./premises-geofence";
import { readAllPages } from "./complete-read";

export const listPromotionsAdmin = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const access = await platformPromotionAccess(context.supabase, context.userId);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const [offers, redemptions, claims, businesses] = await Promise.all([
      readAllPages((from, to) => db.from("promotion_offers").select("*").is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("promotion_redemptions").select("*").order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("promotion_claims").select("id,offer_id,status").order("id").range(from, to)),
      readAllPages((from, to) => db.from("businesses").select("id,name,vouchers_enabled").is("deleted_at", null).is("archived_at", null).eq("account_status", "active").order("name").order("id").range(from, to)),
    ]);
    const applied = redemptions.filter((r) => r.status === "applied");
    const reversed = redemptions.filter((r) => r.status === "reversed");
    const totalDiscountRedeemed = applied.reduce((s, r) => s + (r.discount_paise ?? 0), 0);
    const totalRevenueBefore = applied.reduce((s, r) => s + (r.order_amount_paise ?? 0), 0);
    const totalRevenueAfter = applied.reduce((s, r) => s + (r.final_amount_paise ?? 0), 0);
    const byModule: Record<string, { count: number; discountPaise: number }> = {};
    for (const r of applied) {
      const entry = byModule[r.module_key] ?? { count: 0, discountPaise: 0 };
      entry.count += 1;
      entry.discountPaise += r.discount_paise ?? 0;
      byModule[r.module_key] = entry;
    }
    return {
      ...access,
      offers,
      redemptions,
      businesses,
      stats: {
        totalOffers: offers.length,
        totalVouchers: offers.filter((o) => o.kind === "voucher").length,
        totalCoupons: offers.filter((o) => o.kind === "coupon").length,
        activeOffers: offers.filter((o) => o.status === "active").length,
        pausedOffers: offers.filter((o) => o.status === "paused").length,
        expiredOffers: offers.filter((o) => o.status === "expired").length,
        totalClaims: claims.length,
        totalRedemptions: applied.length,
        reversedRedemptions: reversed.length,
        totalDiscountRedeemedPaise: totalDiscountRedeemed,
        totalRevenueBeforePaise: totalRevenueBefore,
        totalRevenueAfterPaise: totalRevenueAfter,
        byModule,
      },
    };
  });

const createOfferSchema = z.object({
  scope: z.enum(["platform", "business"]).default("platform"),
  businessId: z.string().regex(BUSINESS_ID_RE).nullable().default(null),
  kind: z.enum(["voucher", "coupon"]).default("voucher"),
  codePrefix: z.string().trim().min(2).max(24).transform(canonicalPromotionCode).refine((v) => /^[A-Z0-9][A-Z0-9-]{1,23}$/.test(v), "Use 2–24 letters, numbers or hyphens for the code."),
  codeMode: z.enum(["single", "random", "sequential"]).default("single"),
  count: z.number().int().min(1).max(1000).default(1),
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).default(""),
  campaignName: z.string().trim().max(120).default(""),
  discountType: z.enum(["percent", "fixed", "free_service", "bogo", "cashback", "wallet_credit", "upgrade", "bundle"]).default("percent"),
  discountValue: z.number().int().min(0).max(100_000_000).default(10),
  maxDiscountPaise: z.number().int().min(0).nullable().default(null),
  minPurchasePaise: z.number().int().min(0).default(0),
  applicableModules: z.array(z.string().refine((value) => ALL_MODULE_KEYS.includes(value), "Unknown promotion module")).min(1).default(["subscriptions", "shop", "bookings", "invoices", "services"]),
  stackingPolicy: z.enum(["no_stack", "stack_loyalty", "stack_platform"]).default("no_stack"),
  visibility: z.enum(["public", "private", "invite_only"]).default("public"),
  maxUses: z.number().int().min(1).nullable().default(null),
  perCustomerLimit: z.number().int().min(1).default(1),
  terms: z.string().trim().max(500).default(""),
  assignedCustomer: z.string().trim().max(160).default(""),
  assignedStaffId: z.string().uuid().nullable().default(null),
  startsAt: z.string().datetime({ offset: true }).nullable().default(null),
  expiresAt: z.string().datetime({ offset: true }).nullable().default(null),
}).refine((offer) => offer.discountType !== "percent" || offer.discountValue <= 100, { message: "Percent cannot exceed 100.", path: ["discountValue"] })
  .refine((offer) => !offer.startsAt || !offer.expiresAt || Date.parse(offer.expiresAt) > Date.parse(offer.startsAt), "Expiry must follow the start date.")
  .refine((offer) => offer.visibility !== "invite_only" || !!offer.assignedCustomer, "Invite-only vouchers require a customer.");

export const createPromotionOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => createOfferSchema.parse(d))
  .handler(async ({ data, context }) => {
    if (data.scope === "platform") {
      requirePromotionWrite((await platformPromotionAccess(context.supabase, context.userId)).canWrite);
    } else {
      if (!data.businessId) throw new Error("Business is required.");
      requirePromotionWrite((await businessPromotionAccess(context.supabase, data.businessId)).canCreate);
    }
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    if (data.assignedStaffId) {
      if (!data.businessId) throw new Error("Staff-specific offers require a business.");
      const staff = await db.from("staff_members").select("id").eq("id", data.assignedStaffId).eq("business_id", data.businessId).eq("status", "active").is("deleted_at", null).maybeSingle();
      if (staff.error || !staff.data) throw new Error("Choose active staff from this business.");
    }
    if (data.scope === "business" && data.businessId) {
      const { data: biz, error } = await db.from("businesses").select("vouchers_enabled,deleted_at,archived_at,account_status").eq("id", data.businessId).maybeSingle();
      if (error) throw new Error(error.message);
      if (!biz?.vouchers_enabled || biz.deleted_at || biz.archived_at || biz.account_status !== "active") throw new Error("Voucher creation is currently paused for this business.");
    }

    // Codes are unique across live offers (promotion_offers_code_unique_idx). On a
    // collision we regenerate fresh codes and retry; existing offers are never touched.
    const codesFor = (attempt: number): string[] => {
      if (data.codeMode === "single") return attempt === 0 ? [data.codePrefix] : [`${data.codePrefix.slice(0, 18)}-${randomCodeSuffix(5)}`];
      if (data.codeMode === "sequential" && attempt > 0)
        return generatePromotionCodes({ prefix: `${data.codePrefix.slice(0, 9)}-${randomCodeSuffix(4)}`, count: data.count, mode: "sequential" });
      return generatePromotionCodes({ prefix: data.codePrefix, count: data.count, mode: data.codeMode });
    };
    const buildRows = (codes: string[], batchId: string | null) => codes.map((code) => ({
      scope: data.scope,
      business_id: data.scope === "business" ? data.businessId : null,
      kind: data.kind,
      code,
      title: data.title,
      description: data.description,
      campaign_name: data.campaignName,
      batch_id: batchId,
      discount_type: data.discountType,
      discount_value: data.discountValue,
      max_discount_paise: data.maxDiscountPaise,
      min_purchase_paise: data.minPurchasePaise,
      applicable_modules: data.applicableModules,
      stacking_policy: data.stackingPolicy,
      visibility: data.visibility,
      max_uses: data.maxUses,
      per_customer_limit: data.perCustomerLimit,
      terms: data.terms,
      assigned_customer: data.assignedCustomer,
      assigned_staff_id: data.assignedStaffId,
      starts_at: data.startsAt,
      status: data.startsAt && Date.parse(data.startsAt) > Date.now() ? "scheduled" : "active",
      expires_at: data.expiresAt || null,
      created_by: context.userId,
    }));

    for (let attempt = 0; attempt < 6; attempt++) {
      const codes = codesFor(attempt);
      const batchId = codes.length > 1 ? crypto.randomUUID() : null;
      const rows = buildRows(codes, batchId);
      const { error } = await db.from("promotion_offers").insert(rows);
      if (!error) return { created: rows.length, batchId, firstCode: codes[0] ?? "", regenerated: attempt > 0 };
      if (error.code !== "23505") throw new Error("Could not create the offer. Please try again.");
    }
    throw new Error("Could not generate a unique code. Please try a different code prefix.");
  });

export const updatePromotionStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    offerId: z.string().uuid(),
    businessId: z.string().regex(BUSINESS_ID_RE).nullable().default(null),
    status: z.enum(["draft", "scheduled", "active", "paused", "revoked", "expired", "archived"]).optional(),
    softDelete: z.boolean().optional(),
  }).parse(d))
  .handler(async ({ data, context }) => {
    let canManage = false;
    let canApprove = false;
    if (data.businessId) {
      const access = await businessPromotionAccess(context.supabase, data.businessId);
      canManage = access.canManage;
      canApprove = access.canApprove;
    } else {
      const access = await platformPromotionAccess(context.supabase, context.userId);
      canManage = access.canWrite;
      canApprove = access.canApprove;
    }
    requirePromotionWrite(canManage || (canApprove && data.status === "active" && !data.softDelete));
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    let currentQuery = db.from("promotion_offers").select("status,deleted_at").eq("id", data.offerId);
    if (data.businessId) currentQuery = currentQuery.eq("business_id", data.businessId);
    const current = await currentQuery.maybeSingle();
    if (current.error || !current.data) throw new Error("Offer not found or no longer available.");
    requirePromotionWrite(promotionStatusAllowed(canManage, canApprove, data.status, data.softDelete, current.data.status, current.data.deleted_at !== null));
    const patch: { updated_at: string; status?: string; deleted_at?: string } = { updated_at: new Date().toISOString() };
    if (data.status) patch.status = data.status;
    if (data.softDelete) patch.deleted_at = new Date().toISOString();
    let q = db.from("promotion_offers").update(patch).eq("id", data.offerId);
    if (!canManage) q = q.in("status", ["draft", "pending", "scheduled", "paused"]).is("deleted_at", null);
    const { data: saved, error } = data.businessId ? await q.eq("business_id", data.businessId).select("id") : await q.select("id");
    if (error) throw new Error(error.message);
    if (saved.length !== 1) throw new Error("Offer not found or no longer available.");
    return { ok: true };
  });

export const toggleBusinessVouchersEnabled = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    requirePromotionWrite((await platformPromotionAccess(context.supabase, context.userId)).canWrite);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const { error } = await db.from("businesses").update({ vouchers_enabled: data.enabled }).eq("id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const listBusinessPromotions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const access = await businessPromotionAccess(context.supabase, data.businessId);
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const [bizRes, offersRes, redemptionsRes] = await Promise.all([
      db.from("businesses").select("id,name,vouchers_enabled").eq("id", data.businessId).maybeSingle(),
      readAllPages((from, to) => db.from("promotion_offers").select("*").eq("business_id", data.businessId).is("deleted_at", null).order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("promotion_redemptions").select("*").eq("business_id", data.businessId).order("created_at", { ascending: false }).order("id").range(from, to)),
    ]);
    if (bizRes.error) throw new Error(bizRes.error.message);
    if (!bizRes.data) throw new Error("Business not found.");
    return {
      ...access,
      vouchersEnabled: bizRes.data.vouchers_enabled,
      offers: offersRes,
      redemptions: redemptionsRes,
    };
  });

export const getPublicOffer = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().min(1).max(60) }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: offer, error } = await supabaseAdmin
      .from("promotion_offers")
      .select("id,code,kind,scope,business_id,title,description,campaign_name,discount_type,discount_value,max_discount_paise,min_purchase_paise,applicable_modules,terms,status,starts_at,expires_at,used_count,max_uses,visibility,deleted_at")
      .eq("code", data.code.trim().toUpperCase())
      .is("deleted_at", null)
      .eq("visibility", "public")
      .maybeSingle();
    if (error) throw new Error("The offer could not be loaded. Please try again.");
    if (!offer) return null;
    let businessName = "Platform Offer";
    let currency = "INR";
    let locale = "en-IN";
    if (offer.business_id) {
      const { countryLocale } = await import("./world-locale");
      const [nameRes, crmRes, bizRes] = await Promise.all([
        createPublicClient().rpc("public_promotion_business_name", { _business_id: offer.business_id }),
        supabaseAdmin.from("crm_settings").select("currency").eq("business_id", offer.business_id).maybeSingle(),
        supabaseAdmin.from("businesses").select("country").eq("id", offer.business_id).maybeSingle(),
      ]);
      if (nameRes.error) throw new Error("The offer could not be loaded. Please try again.");
      if (!nameRes.data) return null;
      businessName = nameRes.data;
      const loc = countryLocale(bizRes.data?.country);
      locale = loc.locale;
      const savedCurrency = typeof crmRes.data?.currency === "string" ? crmRes.data.currency.trim() : "";
      currency = (savedCurrency || loc.currency || "INR").toUpperCase();
    }
    const { visibility: _v, deleted_at: _d, ...safeOffer } = offer;
    return { ...safeOffer, businessName, currency, locale };
  });

function normalizeClaimantIdentifier(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes("@")) return trimmed.toLowerCase();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length >= 10) return digits.slice(-10);
  return trimmed.toLowerCase();
}

export const claimPublicOffer = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({
    code: z.string().trim().min(1).max(60),
    claimantKey: z.string().trim().min(3).max(160),
    claimantName: z.string().trim().max(120).default(""),
    claimantContact: z.string().trim().max(120).default(""),
    coords: callerCoordsSchema.nullable().optional(),
  }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { visitorHash } = await import("./visitor.server");
    const visitor = await visitorHash(`claim-offer:${data.code.trim().toUpperCase()}`);
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: visitor,
      _action: "claim-offer",
      _limit: 20,
      _minutes: 10,
    });
    if (gate.error) return { ok: false, error: "Offer claiming is temporarily unavailable. Please try again." };
    if (gate.data !== true) return { ok: false, error: "Too many claim attempts. Please wait a few minutes." };

    const { data: offerRow, error: offerErr } = await supabaseAdmin
      .from("promotion_offers")
      .select("business_id")
      .eq("code", data.code.trim().toUpperCase())
      .is("deleted_at", null)
      .maybeSingle();
    if (offerErr) {
      return { ok: false, error: "Offer claiming is temporarily unavailable. Please try again." };
    }
    if (offerRow?.business_id) {
      try {
        const { requireCallerWithinBusinessPremises } = await import("./premises-geofence.server");
        await requireCallerWithinBusinessPremises({
          businessId: offerRow.business_id,
          feature: "loyalty",
          coords: data.coords,
        });
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Location verification failed.",
        };
      }
    }

    const pub = createPublicClient();
    const normalizedContact = normalizeClaimantIdentifier(data.claimantContact || data.claimantKey);
    const normalizedKey = normalizeClaimantIdentifier(data.claimantKey || data.claimantContact);
    const { data: res, error } = await pub.rpc("claim_promotion_offer", {
      _code: data.code,
      _claimant_key: normalizedKey,
      _claimant_name: data.claimantName,
      _claimant_contact: normalizedContact,
    });
    if (error) throw new Error(error.message);
    return res as { ok: boolean; error?: string; already_claimed?: boolean; claim_id?: string; code?: string };
  });

export const redeemPromotion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({
    code: z.string().trim().min(1).max(60),
    moduleKey: z.string().trim().min(1).max(40),
    orderAmountPaise: z.number().int().min(0),
    businessId: z.string().regex(BUSINESS_ID_RE).nullable().default(null),
    customerKey: z.string().trim().max(160).default(""),
    idempotencyKey: z.string().trim().max(120).nullable().default(null),
    reference: z.string().trim().max(120).default(""),
  }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await context.supabase.rpc("redeem_promotion_code", {
      _code: data.code,
      _module_key: data.moduleKey,
      _order_amount_paise: data.orderAmountPaise,
      ...(data.businessId ? { _business_id: data.businessId } : {}),
      _customer_key: data.customerKey,
      ...(data.idempotencyKey ? { _idempotency_key: data.idempotencyKey } : {}),
      _reference: data.reference,
    });
    if (error) throw new Error(error.message);
    return res as { ok: boolean; error?: string; discount_paise?: number; final_amount_paise?: number; redemption_id?: string };
  });

export const reversePromotion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ redemptionId: z.string().uuid(), reason: z.string().trim().max(240).default("") }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: res, error } = await context.supabase.rpc("reverse_promotion_redemption", { _redemption_id: data.redemptionId, _reason: data.reason });
    if (error) throw new Error(error.message);
    return res as { ok: boolean; error?: string };
  });

export const getRoleInventoryMatrix = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    if (!(await hasPlatformPermOrMaster(context, "admins.manage"))) throw new Error("Admin team permission required.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [appRoles, platformRoles, platformAdmins, bizMembers, staffRoles, orgMembers, affiliates, customers] = await Promise.all([
      readAllPages((from, to) => supabaseAdmin.from("user_roles").select("role").order("id").range(from, to)),
      readAllPages((from, to) => supabaseAdmin.from("platform_admin_roles").select("id,key,name,description,permissions,active,is_system").order("name").order("id").range(from, to)),
      readAllPages((from, to) => supabaseAdmin.from("platform_admins").select("role_id,active").order("id").range(from, to)),
      readAllPages((from, to) => supabaseAdmin.from("business_members").select("role,status").order("id").range(from, to)),
      readAllPages((from, to) => supabaseAdmin.from("business_roles").select("id,name,preset_key,scope,permissions,is_active").order("id").range(from, to)),
      readAllPages((from, to) => supabaseAdmin.from("organization_members").select("role,status").order("id").range(from, to)),
      readAllPages((from, to) => supabaseAdmin.from("affiliates").select("status").order("id").range(from, to)),
      supabaseAdmin.from("customers").select("id", { count: "exact", head: true }),
    ]);
    if (customers.error) throw new Error(customers.error.message);
    const mainAdmins = appRoles.filter((r) => r.role === "admin").length;
    const pAdminCounts = new Map<string, number>();
    for (const a of platformAdmins) {
      if (a.active) pAdminCounts.set(a.role_id, (pAdminCounts.get(a.role_id) ?? 0) + 1);
    }
    const bizMemberCounts = { owner: 0, manager: 0 };
    for (const m of bizMembers) {
      if (m.status === "active" && (m.role === "owner" || m.role === "manager")) bizMemberCounts[m.role] += 1;
    }
    const orgCounts: Record<string, number> = { owner: 0, admin: 0, manager: 0, staff: 0 };
    for (const m of orgMembers) {
      if (m.status === "active") orgCounts[m.role] = (orgCounts[m.role] ?? 0) + 1;
    }
    return {
      mainAdmins,
      platformRoles: platformRoles.map((r) => ({ ...r, assignedCount: pAdminCounts.get(r.id) ?? 0 })),
      bizMemberCounts,
      staffRolesCount: staffRoles.length,
      orgCounts,
      affiliatesCount: affiliates.length,
      customersCount: customers.count ?? 0,
    };
  });