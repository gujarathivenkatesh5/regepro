import { BUSINESS_ID_RE } from "@/lib/business-id";
// Owner plan payments. The caller must be able to manage the business (checked with their own session);
// the amount is computed here from the plan list, never taken from the browser.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PAYABLE_PLANS, isPayablePlan, planChargePaise } from "./billing-rules";
import { canScheduleDowngrade, checkoutIdempotencyKey } from "./subscription-eligibility";
import { asUntypedDb } from "./untyped-db";

const businessId = z.string().regex(BUSINESS_ID_RE);

export const startPlanPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; plan: string; months: number; couponCode?: string; useWallet?: boolean }) =>
    z.object({ businessId, plan: z.string().max(30), months: z.union([z.literal(1), z.literal(12)]), couponCode: z.string().max(40).optional(), useWallet: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const [allowed, isMaster] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (allowed.error) throw new Error(`Couldn't verify business access: ${allowed.error.message}`);
    if (isMaster.error) throw new Error(`Couldn't verify admin access: ${isMaster.error.message}`);
    if (isMaster.data !== true && !allowed.data) throw new Error("You can't manage this business");
    // Prices come from the admin's plan list in the database (standard plans, or this business's own custom plan).
    const dbPlanId = isPayablePlan(data.plan) ? PAYABLE_PLANS[data.plan] : data.plan;
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const { data: planRow, error: planErr } = await sa.from("plans").select("id, monthly_price, annual_price, status, is_custom, custom_business_id").eq("id", dbPlanId).maybeSingle();
    if (planErr) throw new Error(`Couldn't load plan pricing: ${planErr.message}`);
    if (!planRow || planRow.status !== "active" || (planRow.is_custom && planRow.custom_business_id !== data.businessId)) throw new Error("This plan can't be paid online");
    // Eligibility first: no order is created for the same active plan, a lower plan, or a contract account.
    const { checkPurchase } = await import("./subscription.server");
    const { confirmPlanPaymentById } = await import("./billing.server");
    // Another tab may have just paid: settle recent pending orders before deciding.
    const { data: recentPending, error: pendingErr } = await sa.from("subscription_payments").select("id, rzp_order_id").eq("business_id", data.businessId).eq("status", "pending")
      .not("rzp_order_id", "is", null).gte("created_at", new Date(Date.now() - 24 * 3600_000).toISOString()).limit(5);
    if (pendingErr) throw new Error(`Couldn't check recent pending orders: ${pendingErr.message}`);
    for (const r of recentPending ?? []) { try { await confirmPlanPaymentById(r.id); } catch { /* checked again by the webhook */ } }
    const check = await checkPurchase(sa, data.businessId, planRow.id);
    if (!check.elig.ok) throw new Error(check.elig.message);
    const kind = check.elig.kind;
    const fullPrice = planChargePaise(planRow, data.months);
    const credit = Math.min(check.creditPaise, Math.max(0, fullPrice - 100));
    const gross = fullPrice - credit;
    const { priceCheckout } = await import("./growth-checkout.server");
    const quote = await priceCheckout(sa, { businessId: data.businessId, userId: context.userId, planId: planRow.id, months: data.months, grossPaise: gross, couponCode: data.couponCode, useWallet: data.useWallet });
    const beatenByLarger =
      quote.couponMessage?.startsWith("Your referral welcome discount") ||
      quote.couponMessage?.startsWith("An active automatic offer");
    if (data.couponCode && !quote.couponId && !quote.voucherId && quote.couponMessage && !beatenByLarger) {
      throw new Error(quote.couponMessage);
    }
    const amount = quote.netPaise;
    const totalDiscountPaise = quote.couponPaise + quote.voucherPaise + quote.autoDiscountPaise;
    const { razorpay, razorpayEnv } = await import("./razorpay.server");
    const env = razorpayEnv();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: biz, error: bizErr } = await supabaseAdmin.from("businesses").select("name, deleted_at").eq("id", data.businessId).maybeSingle();
    if (bizErr) throw new Error(`Couldn't load business details: ${bizErr.message}`);
    if (!biz) throw new Error("Business not found");
    if (biz.deleted_at) throw new Error("This business is in Deleted items. Restore it before taking a payment.");
    const dbPlan = planRow.id;

    // Reuse the unpaid order for exactly this purchase so double clicks, retries and extra tabs never create a second charge.
    const idempotencyKey = checkoutIdempotencyKey({
      businessId: data.businessId,
      planId: dbPlan,
      months: data.months,
      amountPaise: amount,
      walletPaise: quote.walletPaise,
      couponId: quote.couponId,
      voucherId: quote.voucherId,
      autoDiscountPaise: quote.autoDiscountPaise,
      kind,
    });
    const findExisting = async () => {
      const res = await supabaseAdmin.from("subscription_payments").select("id, rzp_order_id")
        .eq("idempotency_key", idempotencyKey).eq("status", "pending").maybeSingle();
      if (res.error) throw new Error(`Couldn't check existing pending orders: ${res.error.message}`);
      return res.data;
    };
    const existing = await findExisting();
    let paymentId = existing?.id;
    let orderId = existing?.rzp_order_id ?? null;
    if (!paymentId) {
      const udb = asUntypedDb(supabaseAdmin);
      const { data: row, error } = await udb.from<{ id: string }>("subscription_payments").insert({
        business_id: data.businessId, business_name: biz?.name ?? "", plan_id: dbPlan, months: data.months,
        amount_paise: amount, created_by: context.userId,
        gross_paise: fullPrice, discount_paise: totalDiscountPaise, referral_discount_paise: quote.referralPaise,
        wallet_paise: quote.walletPaise, coupon_id: quote.couponId,
        voucher_id: quote.voucherId, voucher_discount_paise: quote.voucherPaise,
        auto_discount_paise: quote.autoDiscountPaise, auto_discount_ids: quote.autoDiscountIds,
        applied_offer_code: quote.appliedOfferCode,
        change_kind: kind, credit_paise: credit, from_plan_id: check.state.planId, idempotency_key: idempotencyKey,
      }).select("id").single();
      if (error) {
        // A parallel request won the race: use its order.
        const again = error.code === "23505" ? await findExisting() : null;
        if (!again) throw new Error(error.message);
        paymentId = again.id; orderId = again.rzp_order_id ?? null;
      } else paymentId = row!.id;
    }
    if (!orderId) {
      const order = await razorpay<{ id: string }>("orders", {
        method: "POST",
        body: { amount, currency: "INR", receipt: paymentId.slice(0, 40), notes: { paymentId, businessId: data.businessId, plan: dbPlan, months: String(data.months), change: kind, ...(quote.appliedOfferCode ? { offer: quote.appliedOfferCode } : {}) } },
      });
      orderId = order.id;
      const { error: orderErr } = await supabaseAdmin.from("subscription_payments").update({ rzp_order_id: orderId, updated_at: new Date().toISOString() }).eq("id", paymentId);
      if (orderErr) throw new Error("Couldn't start the payment. Please try again.");
    }
    // Server-side InitiateCheckout tracking (non-blocking, linked to business/user attribution).
    void Promise.all([import("./ad-conversions.server"), import("./ad-tracking-rules")])
      .then(async ([conv, rules]) => {
        const attr = await conv.lookupAttributionForEntity({ businessId: data.businessId, userId: context.userId });
        await conv.recordAndDispatchAdEvent({
          eventId: `chk:${paymentId}`,
          eventName: "InitiateCheckout",
          domain: rules.PRIMARY_TRACKED_DOMAIN,
          source: "server",
          visitorId: attr.visitorId,
          userId: context.userId,
          businessId: data.businessId,
          paymentId,
          valuePaise: amount,
          currency: "INR",
          isRevenueVerified: false,
          consentGranted: attr.consentGranted,
          touch: attr.touch,
          meta: { plan: dbPlan, months: data.months, change_kind: kind, discount_paise: totalDiscountPaise, voucher_discount_paise: quote.voucherPaise, auto_discount_paise: quote.autoDiscountPaise },
        });
      })
      .catch(() => undefined);
    return { paymentId, orderId, amount, currency: "INR", keyId: env.keyId, businessName: biz?.name ?? "", quote, kind, creditPaise: credit };
  });

export const confirmPlanPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { paymentId: string }) => z.object({ paymentId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    // RLS: the caller can only see payments of businesses they manage.
    const { data: own, error: ownErr } = await context.supabase.from("subscription_payments").select("id, business_id").eq("id", data.paymentId).maybeSingle();
    if (ownErr) throw new Error(`Couldn't load payment: ${ownErr.message}`);
    if (!own) throw new Error("Payment not found");
    // Viewing a payment is not enough: only someone who manages that business may confirm/capture it.
    const { data: allowed, error: allowErr } = await context.supabase.rpc("can_manage_business", { _business_id: own.business_id });
    if (allowErr) throw new Error(`Couldn't verify business access: ${allowErr.message}`);
    if (!allowed) throw new Error("Payment not found");
    const { confirmPlanPaymentById } = await import("./billing.server");
    return confirmPlanPaymentById(data.paymentId);
  });

/** Whether Razorpay is connected (no secret values are returned). */
export const paymentsReady = createServerFn({ method: "GET" }).handler(async () => {
  const { razorpayConfigured } = await import("./razorpay.server");
  const id = (process.env["RAZORPAY_KEY_ID"] ?? process.env["RAZORPAY_CONNECTION_KEY_ID"] ?? "").trim();
  return { ready: razorpayConfigured(), live: id.startsWith("rzp_live_") };
});

/** Plans this business can pay for online, with prices from the database (standard active plans + its own custom plan). */
export const payablePlans = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string }) => z.object({ businessId }).parse(d))
  .handler(async ({ data, context }) => {
    const [allowed, isMaster] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (allowed.error) throw new Error(`Couldn't verify business access: ${allowed.error.message}`);
    if (isMaster.error) throw new Error(`Couldn't verify admin access: ${isMaster.error.message}`);
    if (isMaster.data !== true && !allowed.data) throw new Error("You can't manage this business");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error: rowsErr } = await supabaseAdmin
      .from("plans")
      .select("id, name, description, monthly_price, annual_price, status, is_custom, custom_business_id, trial_days, position, support_level, features, max_staff, max_branches, max_departments, max_ai_drafts_month, max_ai_requests_month, max_bookings_month, max_quotations_month, max_storage_mb, max_businesses, max_agency_clients, max_qr_codes, max_nfc_chips")
      .eq("status", "active").or("monthly_price.gt.0,annual_price.gt.0").order("position");
    if (rowsErr) throw new Error(`Couldn't load payable plans: ${rowsErr.message}`);
    return ((rows ?? []) as {
      id: string; name: string; description: string; monthly_price: number | null; annual_price: number | null; is_custom: boolean; custom_business_id: string | null; trial_days: number;
      support_level: string; features: string[] | null; max_staff: number | null; max_branches: number | null; max_departments: number | null;
      max_ai_drafts_month: number | null; max_ai_requests_month: number | null; max_bookings_month: number | null; max_quotations_month: number | null;
      max_storage_mb: number | null; max_businesses: number | null; max_agency_clients: number | null; max_qr_codes: number | null; max_nfc_chips: number | null;
    }[])
      .filter((p) => !p.is_custom || p.custom_business_id === data.businessId)
      .map((p) => ({
        id: p.id, name: p.name, description: p.description, monthly_price: p.monthly_price, annual_price: p.annual_price, is_custom: p.is_custom,
        support_level: p.support_level, features: p.features, max_staff: p.max_staff, max_branches: p.max_branches, max_departments: p.max_departments,
        max_ai_drafts_month: p.max_ai_drafts_month, max_ai_requests_month: p.max_ai_requests_month, max_bookings_month: p.max_bookings_month,
        max_quotations_month: p.max_quotations_month, max_storage_mb: p.max_storage_mb, max_businesses: p.max_businesses,
        max_agency_clients: p.max_agency_clients, max_qr_codes: p.max_qr_codes, max_nfc_chips: p.max_nfc_chips,
      }));
  });

/** Price preview before checkout for each plan option: coupon, referral welcome discount and wallet, all checked on the server. */
export const previewPlanPrices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; items: { plan: string; months: number }[]; couponCode?: string; useWallet?: boolean }) =>
    z.object({ businessId, items: z.array(z.object({ plan: z.string().max(30), months: z.union([z.literal(1), z.literal(12)]) })).min(1).max(12), couponCode: z.string().max(40).optional(), useWallet: z.boolean().optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const [allowed, isMaster] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (allowed.error) throw new Error(`Couldn't verify business access: ${allowed.error.message}`);
    if (isMaster.error) throw new Error(`Couldn't verify admin access: ${isMaster.error.message}`);
    if (isMaster.data !== true && !allowed.data) throw new Error("You can't manage this business");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const { priceCheckout } = await import("./growth-checkout.server");
    const { checkPurchase } = await import("./subscription.server");
    const out: ({ plan: string; months: number; creditPaise: number; fullPaise: number } & Awaited<ReturnType<typeof priceCheckout>>)[] = [];
    let first = true;
    for (const item of data.items) {
      const dbPlanId = isPayablePlan(item.plan) ? PAYABLE_PLANS[item.plan] : item.plan;
      const { data: planRow, error: planErr } = await sa.from("plans").select("id, monthly_price, annual_price, status, is_custom, custom_business_id").eq("id", dbPlanId).maybeSingle();
      if (planErr) throw new Error(`Couldn't load plan pricing: ${planErr.message}`);
      if (!planRow || planRow.status !== "active" || (planRow.is_custom && planRow.custom_business_id !== data.businessId)) continue;
      let full = 0; try { full = planChargePaise(planRow, item.months); } catch { continue; }
      if (!full) continue;
      const check = await checkPurchase(sa, data.businessId, planRow.id);
      if (!check.elig.ok) continue; // not buyable now: the screen shows why instead of a price
      const credit = Math.min(check.creditPaise, Math.max(0, full - 100));
      const gross = full - credit;
      // One attempt is recorded per preview, so the wrong-code limit can't be bypassed by previewing many plans.
      out.push({ plan: item.plan, months: item.months, creditPaise: credit, fullPaise: full, ...(await priceCheckout(sa, { businessId: data.businessId, userId: context.userId, planId: planRow.id, months: item.months, grossPaise: gross, couponCode: data.couponCode, useWallet: data.useWallet, recordAttempt: first })) });
      first = false;
    }
    return out;
  });


/** What this business can do with each plan right now (current plan, renewal, upgrade, downgrade...). */
export const subscriptionStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string }) => z.object({ businessId }).parse(d))
  .handler(async ({ data, context }) => {
    const [allowed, isMaster] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (allowed.error) throw new Error(`Couldn't verify business access: ${allowed.error.message}`);
    if (isMaster.error) throw new Error(`Couldn't verify admin access: ${isMaster.error.message}`);
    if (isMaster.data !== true && !allowed.data) throw new Error("You can't manage this business");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const { loadSubscription } = await import("./subscription.server");
    const { purchaseEligibility, isActiveSubscription } = await import("./subscription-eligibility");
    const sub = await loadSubscription(sa, data.businessId);
    const perPlan = sub.plans.map((p) => {
      const e = purchaseEligibility(sub.state, p, sub.plans, { scheduledChangeTo: sub.scheduled?.to_plan ?? null });
      return { planId: p.id, ok: e.ok, kind: e.ok ? e.kind : null, reason: e.ok ? null : e.reason, message: e.ok ? null : e.message,
        canScheduleDowngrade: !sub.scheduled && canScheduleDowngrade(sub.state, p, sub.plans) };
    });
    return { currentPlan: sub.state.planId, active: isActiveSubscription(sub.state), paidUntil: sub.state.paidUntil?.toISOString() ?? null, scheduled: sub.scheduled, perPlan };
  });

/** Schedules a lower plan for when the current paid period ends. Nothing is charged now. */
export const scheduleDowngrade = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; plan: string }) => z.object({ businessId, plan: z.string().min(2).max(30) }).parse(d))
  .handler(async ({ data, context }) => {
    const [allowed, isMaster] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (allowed.error) throw new Error(`Couldn't verify business access: ${allowed.error.message}`);
    if (isMaster.error) throw new Error(`Couldn't verify admin access: ${isMaster.error.message}`);
    if (isMaster.data !== true && !allowed.data) throw new Error("You can't manage this business");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const { loadSubscription } = await import("./subscription.server");
    const sub = await loadSubscription(sa, data.businessId);
    const target = sub.plans.find((p) => p.id === data.plan);
    if (sub.scheduled) throw new Error("A plan change is already scheduled. Cancel it first.");
    if (!canScheduleDowngrade(sub.state, target, sub.plans)) throw new Error("This downgrade can't be scheduled");
    const { error } = await sa.from("subscription_plan_changes").insert({ business_id: data.businessId, from_plan: sub.state.planId, to_plan: data.plan,
      effective_at: sub.state.paidUntil?.toISOString() ?? null, requested_by: context.userId });
    if (error) throw new Error(error.code === "23505" ? "A plan change is already scheduled" : error.message);
    const { error: auditErr } = await sa.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "billing.downgrade_scheduled", details: { from: sub.state.planId, to: data.plan, effective_at: sub.state.paidUntil?.toISOString() ?? null } });
    if (auditErr) console.error("[scheduleDowngrade] audit_logs insert failed:", auditErr.message);
    return { ok: true };
  });

export const cancelScheduledChange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string }) => z.object({ businessId }).parse(d))
  .handler(async ({ data, context }) => {
    const [allowed, isMaster] = await Promise.all([
      context.supabase.rpc("can_manage_business", { _business_id: data.businessId }),
      context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    if (allowed.error) throw new Error(`Couldn't verify business access: ${allowed.error.message}`);
    if (isMaster.error) throw new Error(`Couldn't verify admin access: ${isMaster.error.message}`);
    if (isMaster.data !== true && !allowed.data) throw new Error("You can't manage this business");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await sa.from("subscription_plan_changes").update({ status: "cancelled", resolved_at: new Date().toISOString(), resolved_by: context.userId })
      .eq("business_id", data.businessId).eq("status", "scheduled").select("id, to_plan");
    if (error) throw new Error(error.message);
    if (rows?.length) {
      const { error: auditErr } = await sa.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "billing.downgrade_cancelled", details: { to: rows[0]?.to_plan } });
      if (auditErr) console.error("[cancelScheduledChange] audit_logs insert failed:", auditErr.message);
    }
    return { ok: true, cancelled: rows?.length ?? 0 };
  });
