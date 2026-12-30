import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { CheckCircle2, CreditCard, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { buildPlanBullets, parsePlanDescription } from "@/lib/pricing";
import { formatInr, planChargePaise, GST_INCLUDED, type PayMonths } from "@/lib/billing-rules";
import { PlanUsageCard } from "@/components/plans/PlanUsageCard";
import { cancelScheduledChange, confirmPlanPayment, payablePlans, paymentsReady, previewPlanPrices, scheduleDowngrade, startPlanPayment, subscriptionStatus } from "@/lib/billing.functions";
import { OffersCard } from "@/components/growth/OffersCard";
import { OrgLinksCard } from "@/components/growth/OrgLinksCard";
import { Input } from "@/components/ui/input";
import { errorMessage } from "@/lib/db";
import { emitLiveSync } from "@/lib/live-sync";
import { clearPromoCode, parsePromoCode, storedPromoCode } from "@/lib/promo-capture";
import { loadRazorpayCheckout } from "@/lib/razorpay-checkout";

const PLAN_NAMES: Record<string, string> = { trial: "Free trial", starter: "Starter", growth: "Growth", pro: "Professional", enterprise: "Enterprise" };

export function BillingTab({ businessId, selectedPlan, selectedMonths, initialCode }: { businessId: string; selectedPlan?: string; selectedMonths?: PayMonths; initialCode?: string }) {
  const qc = useQueryClient();
  const start = useServerFn(startPlanPayment);
  const confirm = useServerFn(confirmPlanPayment);
  const [busy, setBusy] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState("");
  const [rejectedCode, setRejectedCode] = useState<{ code: string; message: string } | null>(null);
  const [useWallet, setUseWallet] = useState(false);
  const couponBoxRef = useRef<HTMLElement | null>(null);
  const prefilledRef = useRef(false);

  useEffect(() => {
    if (prefilledRef.current) return;
    const prefill = parsePromoCode(initialCode) ?? (() => { try { return storedPromoCode(window.localStorage); } catch { return null; } })();
    prefilledRef.current = true;
    if (prefill) {
      setCouponInput(prefill);
      setCoupon(prefill);
    }
  }, [initialCode]);

  const { data, isError: billingError, refetch: refetchBilling } = useQuery({
    queryKey: ["billing", businessId],
    queryFn: async () => {
      const [b, plan, pays] = await Promise.all([
        supabase.from("businesses").select("subscription_status, paid_until, demo_end_date").eq("id", businessId).maybeSingle(),
        supabase.from("business_plans").select("plan_id").eq("business_id", businessId).maybeSingle(),
        supabase.from("subscription_payments").select("id, plan_id, months, amount_paise, status, paid_at, period_end, created_at").eq("business_id", businessId).order("created_at", { ascending: false }).limit(50),
      ]);
      if (b.error) throw b.error;
      if (plan.error) throw plan.error;
      if (pays.error) throw pays.error;
      return { biz: b.data, planId: plan.data?.plan_id ?? "trial", payments: pays.data ?? [] };
    },
  });

  const { data: ready } = useQuery({ queryKey: ["payments-ready"], queryFn: () => paymentsReady(), staleTime: 300_000 });
  const listPlans = useServerFn(payablePlans);
  const { data: plans = [], isLoading: plansLoading, isError: plansError, refetch: refetchPlans } = useQuery({ queryKey: ["payable-plans", businessId], queryFn: () => listPlans({ data: { businessId } }) });
  const connected = !!ready?.ready;
  const storedSelectedPlan = selectedPlan === "professional" ? "pro" : selectedPlan;
  const selected = plans.find((plan) => plan.id === storedSelectedPlan);
  const statusFn = useServerFn(subscriptionStatus);
  const sub = useQuery({ queryKey: ["subscription-status", businessId], queryFn: () => statusFn({ data: { businessId } }) });
  const schedule = useServerFn(scheduleDowngrade);
  const cancelChange = useServerFn(cancelScheduledChange);
  const refresh = () => {
    emitLiveSync({ businessId, domains: ["orders", "ops", "admin", "notifications"] });
    void qc.invalidateQueries({ queryKey: ["billing", businessId] });
    void qc.invalidateQueries({ queryKey: ["subscription-status", businessId] });
    void qc.invalidateQueries({ queryKey: ["plan-prices", businessId] });
    void qc.invalidateQueries({ queryKey: ["entitlements", businessId] });
    void qc.invalidateQueries({ queryKey: ["pending-payments", businessId] });
    void qc.invalidateQueries({ queryKey: ["dashboard-pending-payments"] });
    void qc.invalidateQueries({ queryKey: ["manage", businessId] });
    void qc.invalidateQueries({ queryKey: ["my-growth"] });
    void qc.invalidateQueries({ queryKey: ["growth-admin"] });
    void qc.invalidateQueries({ queryKey: ["finance-payments"] });
  };
  const planName = (id: string) => plans.find((p) => p.id === id)?.name ?? PLAN_NAMES[id] ?? id;
  async function doSchedule(plan: string) {
    setBusy(`schedule-${plan}`);
    try { await schedule({ data: { businessId, plan } }); toast.success(`Downgrade to ${planName(plan)} scheduled. Pay for that plan after your current period ends to activate it. Nothing is charged now.`); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); refresh(); }
  }
  async function doCancelChange() {
    setBusy("cancel-change");
    try { await cancelChange({ data: { businessId } }); toast.success("Scheduled plan change cancelled"); }
    catch (e) { toast.error(errorMessage(e)); } finally { setBusy(null); refresh(); }
  }
  const preview = useServerFn(previewPlanPrices);
  const options = plans.flatMap((p) => ([1, 12] as const).filter((m) => { try { return planChargePaise(p, m) > 0; } catch { return false; } }).map((m) => ({ plan: p.id, months: m })));
  const previewCoupon = coupon && rejectedCode?.code !== coupon ? coupon : "";
  const prices = useQuery({
    queryKey: ["plan-prices", businessId, previewCoupon, useWallet, options.map((o) => `${o.plan}-${o.months}`).join(",")],
    queryFn: () => preview({ data: { businessId, items: options, ...(previewCoupon ? { couponCode: previewCoupon } : {}), useWallet } }),
    enabled: options.length > 0, retry: false, refetchOnWindowFocus: false, staleTime: 5 * 60_000,
  });
  const serverCouponMsg = previewCoupon ? prices.data?.find((x) => x.couponMessage)?.couponMessage ?? null : null;
  useEffect(() => {
    if (!previewCoupon || !serverCouponMsg) return;
    if (serverCouponMsg === "This code doesn't exist" || serverCouponMsg.startsWith("Too many wrong codes")) {
      setRejectedCode({ code: previewCoupon, message: serverCouponMsg });
      if (serverCouponMsg === "This code doesn't exist") {
        try {
          if (storedPromoCode(window.localStorage) === previewCoupon) clearPromoCode(window.localStorage);
        } catch { /* ignore */ }
      }
    }
  }, [previewCoupon, serverCouponMsg]);
  const priceFor = (plan: string, months: number) => prices.data?.find((x) => x.plan === plan && x.months === months);
  const hasAppliedCode = Boolean(previewCoupon && prices.data?.some((x) => x.couponId || x.voucherId));
  const couponNote = coupon
    ? (rejectedCode?.code === coupon
      ? rejectedCode.message
      : prices.error
        ? errorMessage(prices.error)
        : serverCouponMsg ?? (hasAppliedCode ? `Offer code ${coupon} applied — deducted before Razorpay checkout` : null))
    : null;

  async function check(paymentId: string) {
    try {
      const r = await confirm({ data: { paymentId } });
      if (r.status === "paid") {
        try { clearPromoCode(window.localStorage); } catch { /* ignore */ }
        setCoupon("");
        setCouponInput("");
        toast.success("Payment received. Your plan is active.");
      } else toast.message("Payment not completed yet. If money was taken, it will show here within a few minutes.");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't check the payment"); }
    refresh();
  }

  async function pay(plan: string, months: PayMonths) {
    if (busy) return; // ignore double clicks while an order is being prepared
    setBusy(`${plan}-${months}`);
    let checkoutOpened = false;
    try {
      const o = await start({ data: { businessId, plan, months, ...(coupon ? { couponCode: coupon } : {}), useWallet } });
      const Rzp = await loadRazorpayCheckout();
      const rzp = new Rzp({
        key: o.keyId, order_id: o.orderId, amount: o.amount, currency: o.currency,
        name: "ReviewGeniePro", description: `${plans.find((p) => p.id === plan)?.name ?? plan} plan · ${months === 12 ? "12 months" : "1 month"}`,
        notes: { business: o.businessName },
        handler: () => { setBusy(null); void check(o.paymentId); },
        modal: { ondismiss: () => { setBusy(null); void check(o.paymentId); } },
      });
      rzp.on("payment.failed", (r) => { setBusy(null); toast.error(r.error.description); });
      checkoutOpened = true;
      rzp.open();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't start the payment");
    } finally { if (!checkoutOpened) setBusy(null); }
  }

  const until = data?.biz?.paid_until ? new Date(data.biz.paid_until) : null;
  const pending = data?.payments.filter((p) => p.status === "pending") ?? [];

  return (
    <div className="grid gap-6">
      {(billingError || plansError || sub.isError) && (
        <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
          <span>
            {sub.isError && !billingError && !plansError
              ? "Subscription eligibility could not be checked right now, so purchase buttons are paused. Please retry."
              : "Billing details could not be loaded cleanly."}
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              void refetchBilling();
              void refetchPlans();
              void sub.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      <PlanUsageCard businessId={businessId} />
      <OrgLinksCard businessId={businessId} />
      <OffersCard
        businessId={businessId}
        onCheckoutCode={(c) => {
          setRejectedCode(null);
          setCouponInput(c);
          setCoupon(c);
          couponBoxRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        }}
      />
      {selectedPlan && <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 text-sm">
        {selected ? <><p className="font-medium">Selected: {selected.name} · {selectedMonths === 12 ? "annual" : "monthly"}</p><p className="mt-1 text-muted-foreground">Choose the matching payment option below. The payment amount is confirmed before checkout.</p></> : <p className="text-muted-foreground">The selected plan is no longer available for online payment. Choose an active plan below or contact the team.</p>}
      </div>}
      <section className="glass rounded-2xl p-5">
        <h2 className="text-lg font-semibold">Your plan</h2>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
          <Badge>{PLAN_NAMES[data?.planId ?? "trial"] ?? data?.planId}</Badge>
          <span className="text-muted-foreground">Status: {sub.data ? (sub.data.active ? "active" : data?.biz?.subscription_status === "active" ? "expired" : data?.biz?.subscription_status ?? "—") : data?.biz?.subscription_status ?? "—"}</span>
          {until && <span className="text-muted-foreground">Paid until {until.toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>}
          {!until && data?.biz?.demo_end_date && <span className="text-muted-foreground">Trial ends {data.biz.demo_end_date}</span>}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">Prices {GST_INCLUDED ? "include" : "exclude"} GST. You can renew the same plan in the last 7 days of your period (the time is added to the end). Upgrades start immediately, with credit for the unused days of your current plan.</p>
        {sub.data?.scheduled && <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/40 p-3 text-sm">
          <span>Pending downgrade: <b>{planName(sub.data.scheduled.to_plan)}</b>. Your current period ends {sub.data.scheduled.effective_at ? `on ${new Date(sub.data.scheduled.effective_at).toLocaleDateString("en-IN", { dateStyle: "medium" })}` : "at the end of the current cycle"}. Pay for the target plan after that to activate it; scheduling alone does not activate it. An eligible renewal or upgrade cancels this downgrade only after payment is confirmed.</span>
          <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void doCancelChange()}>{busy === "cancel-change" ? <Loader2 className="animate-spin" /> : null}Cancel scheduled change</Button>
        </div>}
      </section>

      {ready && !connected && (
        <p className="rounded-2xl border border-warning/60 bg-warning/10 p-3 text-sm">Online card/UPI payments aren't available right now. Contact the ReviewGeniePro team to renew your plan.</p>
      )}
      {plans.length > 0 && <section ref={couponBoxRef} className="glass flex flex-wrap items-end gap-3 rounded-2xl p-4 text-sm">
        <div className="grid gap-1"><label htmlFor="bt-coupon" className="font-medium">Offer, coupon or voucher code</label>
          <div className="flex flex-wrap gap-2"><Input id="bt-coupon" className="w-full sm:w-48" placeholder="WELCOME20 or GIFT-XXXX" value={couponInput} onChange={(e) => setCouponInput(e.target.value.toUpperCase())} />
            <Button variant="glass" disabled={couponInput.trim().length < 4} onClick={() => { setRejectedCode(null); setCoupon(couponInput.trim().toUpperCase()); }}>Apply</Button>
            {coupon && <Button variant="ghost" onClick={() => { setRejectedCode(null); setCoupon(""); setCouponInput(""); try { clearPromoCode(window.localStorage); } catch { /* ignore */ } }}>Remove</Button>}</div></div>
        {(prices.data?.[0]?.walletAvailablePaise ?? 0) > 0 && <label className="flex cursor-pointer items-center gap-2"><Checkbox checked={useWallet} onCheckedChange={(v) => setUseWallet(v === true)} /><span>Use wallet credit (<span className="tabular-nums">{formatInr(prices.data?.[0]?.walletAvailablePaise ?? 0)}</span> available)</span></label>}
        {couponNote && <p className={`basis-full text-xs ${hasAppliedCode ? "text-primary font-medium" : "text-destructive"}`}>{couponNote}</p>}
        {(prices.data?.[0]?.autoDiscountPaise ?? 0) > 0 && <p className="basis-full text-xs text-primary font-medium">Automatic offer applied: {prices.data?.[0]?.autoDiscountNames.join(", ") || "Active discount"} — deducted before Razorpay checkout.</p>}
        {(prices.data?.[0]?.referralPaise ?? 0) > 0 && <p className="basis-full text-xs text-primary">Referral welcome discount of {formatInr(prices.data?.[0]?.referralPaise ?? 0)} included.</p>}
        <p className="basis-full text-xs text-muted-foreground">Active offers, vouchers, referral discounts and wallet credit are deducted before opening Razorpay. You only pay the final net amount.</p>
      </section>}
      {plansLoading && plans.length === 0 ? (
        <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="glass h-56 animate-pulse rounded-2xl p-5" />)}
        </section>
      ) : plans.length === 0 && !plansError ? (
        <section className="glass rounded-2xl p-5 text-sm text-muted-foreground">
          No online self-serve plans are available right now. Contact the ReviewGeniePro team to renew or activate your plan.
        </section>
      ) : null}
      <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {plans.map((p) => {
          const { tagline } = parsePlanDescription(p.description);
          const features = buildPlanBullets(p);
          return (
            <div key={p.id} className="glass flex min-w-0 flex-col rounded-2xl p-5">
              <h3 className="font-semibold">{p.name}{p.is_custom ? " · your custom plan" : ""}</h3>
              {tagline && <p className="text-sm text-muted-foreground">{tagline}</p>}
              {features.length > 0 && (
                <ul className="mt-3 grid gap-1.5 text-sm">
                  {features.map((f, idx) => <li key={`${idx}-${f}`} className="flex items-start gap-2 min-w-0 break-words"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" /><span className="min-w-0 break-words">{f}</span></li>)}
                </ul>
              )}
              <div className="mt-auto grid gap-2 pt-4">
                {(() => {
                  const e = sub.data?.perPlan.find((x) => x.planId === p.id);
                  if (!e) return sub.isLoading ? <p className="text-xs text-muted-foreground">Checking your plan…</p> : sub.isError ? <p className="text-xs text-destructive">Couldn&apos;t check plan eligibility. Use Retry above.</p> : null;
                  if (e.ok) return e.kind === "upgrade" ? <p className="text-xs text-muted-foreground">Upgrade from {planName(sub.data?.currentPlan ?? "")} — starts now.</p> : e.kind === "renewal" ? <p className="text-xs text-muted-foreground">Renew your current plan.</p> : null;
                  if (e.reason === "current_plan") return <><Button variant="secondary" disabled>Current Plan</Button><p className="text-xs text-muted-foreground">You are already subscribed to this plan{sub.data?.paidUntil ? `. Renewal opens 7 days before ${new Date(sub.data.paidUntil).toLocaleDateString("en-IN", { dateStyle: "medium" })}.` : "."}</p></>;
                  if (e.reason === "downgrade") return <><p className="text-sm font-medium">Downgrade Not Available for Immediate Purchase</p>
                    {e.canScheduleDowngrade ? <Button variant="outline" disabled={!!busy} onClick={() => void doSchedule(p.id)}>{busy === `schedule-${p.id}` ? <Loader2 className="animate-spin" /> : null}Schedule Downgrade</Button>
                      : <p className="text-xs text-muted-foreground">{sub.data?.scheduled ? "A plan change is already scheduled." : "Contact us to change to this plan."}</p>}</>;
                  return <p className="text-sm text-muted-foreground">{e.message}</p>;
                })()}
                {sub.data?.perPlan.find((x) => x.planId === p.id)?.ok && ([1, 12] as const).map((m) => {
                  let amount = 0; try { amount = planChargePaise(p, m); } catch { amount = 0; }
                  if (!amount) return null;
                  const q = priceFor(p.id, m); const net = q?.netPaise ?? amount;
                  const credit = q?.creditPaise ?? 0;
                  const autoD = q?.autoDiscountPaise ?? 0;
                  const codeD = (q?.couponPaise ?? 0) + (q?.voucherPaise ?? 0);
                  const refD = q?.referralPaise ?? 0;
                  const walD = q?.walletPaise ?? 0;
                  const hasBreakdown = credit > 0 || autoD > 0 || codeD > 0 || refD > 0 || walD > 0;
                  return (
                    <div key={m} className="grid gap-1">
                    {hasBreakdown && (
                      <div className="rounded-lg border border-border/60 bg-muted/30 px-2.5 py-1.5 text-xs text-muted-foreground space-y-0.5 tabular-nums">
                        <div className="flex justify-between"><span>{planName(p.id)} ({m === 12 ? "12 mo" : "1 mo"})</span><span>{formatInr(amount)}</span></div>
                        {credit > 0 && <div className="flex justify-between"><span>Unused days credit</span><span>−{formatInr(credit)}</span></div>}
                        {autoD > 0 && <div className="flex justify-between text-primary"><span>{q?.autoDiscountNames.join(" + ") || "Auto offer"}</span><span>−{formatInr(autoD)}</span></div>}
                        {codeD > 0 && <div className="flex justify-between text-primary"><span>{q?.appliedOfferCode ?? (q?.voucherId ? "Voucher" : "Coupon")}</span><span>−{formatInr(codeD)}</span></div>}
                        {refD > 0 && <div className="flex justify-between text-primary"><span>Referral welcome</span><span>−{formatInr(refD)}</span></div>}
                        {walD > 0 && <div className="flex justify-between text-primary"><span>Wallet credit</span><span>−{formatInr(walD)}</span></div>}
                        <div className="flex justify-between border-t border-border/50 pt-0.5 font-semibold text-foreground"><span>Pay via Razorpay</span><span>{formatInr(net)}</span></div>
                        {q?.minChargeApplied && <p className="text-[11px] text-muted-foreground">Minimum ₹1 required online by Razorpay after discount.</p>}
                      </div>
                    )}
                    <Button variant={p.id === storedSelectedPlan && m === selectedMonths ? "hero" : m === 1 ? "default" : "outline"} className="h-auto min-h-9 whitespace-normal py-2 text-center tabular-nums" disabled={!!busy || !connected} onClick={() => void pay(p.id, m)}>
                      {busy === `${p.id}-${m}` ? <Loader2 className="animate-spin" /> : <CreditCard />}
                      Pay {formatInr(net)}{net < amount && <s className="ml-1 text-xs opacity-70">{formatInr(amount)}</s>} · {m === 1 ? "1 month" : "12 months"}
                    </Button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </section>

      <section className="glass rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">Payment history</h2>
          {pending.length > 0 && <Button size="sm" variant="outline" onClick={() => pending.forEach((p) => void check(p.id))}>Check pending payments</Button>}
        </div>
        {data?.payments.length ? (
          <div className="mt-3 overflow-x-auto rounded-xl border border-border/60">
            <table className="w-full min-w-[540px] text-sm">
              <thead className="bg-muted/40 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground"><tr><th className="px-3 py-2.5">Date</th><th className="px-3 py-2.5">Plan</th><th className="px-3 py-2.5">Period</th><th className="px-3 py-2.5 text-right">Amount</th><th className="px-3 py-2.5">Status</th></tr></thead>
              <tbody className="divide-y divide-border/60">
                {data.payments.map((p) => (
                  <tr key={p.id} className="transition-colors hover:bg-muted/30">
                    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums">{new Date(p.created_at).toLocaleDateString("en-IN")}</td>
                    <td className="px-3 py-2.5 font-medium">{PLAN_NAMES[p.plan_id] ?? p.plan_id}</td>
                    <td className="px-3 py-2.5">{p.months === 12 ? "12 months" : "1 month"}{p.period_end ? ` · until ${new Date(p.period_end).toLocaleDateString("en-IN")}` : ""}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums font-medium">{formatInr(p.amount_paise)}</td>
                    <td className="px-3 py-2.5"><Badge variant={p.status === "paid" ? "default" : p.status === "failed" ? "destructive" : "secondary"}>{p.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="mt-2 text-sm text-muted-foreground">No payments yet.</p>}
      </section>
    </div>
  );
}
