// Server-only: reads the facts the eligibility rules need, always with the service client after the caller was checked.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { purchaseEligibility, upgradeCreditPaise, type PlanInfo, type SubscriptionState } from "./subscription-eligibility";

type Admin = SupabaseClient<Database>;

export async function loadSubscription(sa: Admin, businessId: string) {
  const [
    { data: biz, error: bizErr },
    { data: bp, error: bpErr },
    { data: planRows, error: planErr },
    { data: change, error: changeErr },
  ] = await Promise.all([
    sa.from("businesses").select("subscription_status, paid_until").eq("id", businessId).maybeSingle(),
    sa.from("business_plans").select("plan_id, expires_at").eq("business_id", businessId).maybeSingle(),
    sa.from("plans").select("id, position, is_custom, custom_business_id, status"),
    sa.from("subscription_plan_changes").select("id, to_plan, from_plan, effective_at, created_at").eq("business_id", businessId).eq("status", "scheduled").maybeSingle(),
  ]);
  if (bizErr) throw new Error(`Couldn't load business subscription status: ${bizErr.message}`);
  if (bpErr) throw new Error(`Couldn't load current plan: ${bpErr.message}`);
  if (planErr) throw new Error(`Couldn't load plans: ${planErr.message}`);
  if (changeErr) throw new Error(`Couldn't load scheduled plan changes: ${changeErr.message}`);
  const scopedPlans = (planRows ?? []).filter((p) => !p.is_custom || p.custom_business_id === businessId);
  const plans: PlanInfo[] = scopedPlans.map((p) => ({
    id: p.id,
    position: p.position ?? 0,
    isCustom: !!p.is_custom,
  }));
  const planStatuses: Record<string, string> = {};
  for (const p of scopedPlans) planStatuses[p.id] = p.status ?? "inactive";
  const state: SubscriptionState = {
    planId: bp?.plan_id ?? "trial",
    status: biz?.subscription_status ?? null,
    paidUntil: biz?.paid_until ? new Date(biz.paid_until) : null,
    expiresAt: bp?.expires_at ? new Date(bp.expires_at) : null,
  };
  return { state, plans, planStatuses, scheduled: change ?? null };
}

export async function checkPurchase(sa: Admin, businessId: string, planId: string) {
  const sub = await loadSubscription(sa, businessId);
  const target = sub.plans.find((p) => p.id === planId);
  const elig = purchaseEligibility(sub.state, target, sub.plans, { scheduledChangeTo: sub.scheduled?.to_plan ?? null });
  let creditPaise = 0;
  if (elig.ok && elig.kind === "upgrade") {
    // Every paid period of the current plan that hasn't ended (current + any queued renewal) earns credit for its unused days.
    const { data: open, error: openErr } = await sa.from("subscription_payments").select("amount_paise, refunded_paise, period_start, period_end")
      .eq("business_id", businessId).eq("plan_id", sub.state.planId).eq("status", "paid").gt("period_end", new Date().toISOString()).limit(24);
    if (openErr) throw new Error(`Couldn't calculate unused plan credit: ${openErr.message}`);
    creditPaise = (open ?? []).reduce((sum, r) => sum + (r.period_start && r.period_end
      ? upgradeCreditPaise({ amountPaise: Math.max(0, r.amount_paise - (r.refunded_paise ?? 0)), periodStart: new Date(r.period_start), periodEnd: new Date(r.period_end) })
      : 0), 0);
  }
  return { ...sub, elig, creditPaise };
}
