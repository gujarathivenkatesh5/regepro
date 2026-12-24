import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { AlertCircle, CheckCircle2, CreditCard, ExternalLink, Loader2, RefreshCw, Tag } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { formatInr, GST_INCLUDED, planChargePaise, type PayMonths } from "@/lib/billing-rules";
import { parsePlanDescription } from "@/lib/pricing";
import {
  confirmPlanPayment,
  payablePlans,
  paymentsReady,
  previewPlanPrices,
  startPlanPayment,
  subscriptionStatus,
} from "@/lib/billing.functions";
import { loadRazorpayCheckout } from "@/lib/razorpay-checkout";
import { clearPromoCode, parsePromoCode, storedPromoCode } from "@/lib/promo-capture";
import { errorMessage } from "@/lib/db";

const PLAN_NAMES: Record<string, string> = {
  trial: "Free trial",
  starter: "Starter",
  growth: "Growth",
  pro: "Professional",
  enterprise: "Enterprise",
};

export type PendingPaymentRow = {
  id: string;
  plan_id: string;
  months: number;
  amount_paise: number;
  status: string;
  change_kind?: string | null;
  failure_reason?: string | null;
  created_at: string;
};

const STALE_PENDING_MS = 24 * 3600_000;
const RENEWAL_MS = 7 * 86_400_000;

/**
 * Filters out abandoned or superseded pending orders so an active paid business
 * never sees a false "Pending payment" banner or popup.
 */
export function filterActionablePendingPayments<T extends PendingPaymentRow>(
  biz: {
    subscription_status?: string | null;
    paid_until?: string | null;
  },
  rows: readonly T[],
  latestPaidAtMs: number | null,
  now = Date.now(),
): T[] {
  const paidUntilMs = biz.paid_until ? Date.parse(biz.paid_until) : null;
  const isActivePaid =
    biz.subscription_status === "active" &&
    (paidUntilMs === null || (Number.isFinite(paidUntilMs) && paidUntilMs > now));
  const inRenewalWindow =
    isActivePaid &&
    paidUntilMs !== null &&
    Number.isFinite(paidUntilMs) &&
    paidUntilMs - now <= RENEWAL_MS;

  return rows.filter((r) => {
    if (r.status !== "pending") return false;
    const createdMs = Date.parse(r.created_at);
    if (!Number.isFinite(createdMs)) return false;
    // Ignore abandoned attempts older than 24 hours.
    if (now - createdMs > STALE_PENDING_MS) return false;
    // Ignore pending rows created before or at the latest confirmed payment.
    if (latestPaidAtMs !== null && Number.isFinite(latestPaidAtMs) && createdMs <= latestPaidAtMs) {
      return false;
    }
    if (isActivePaid) {
      // On an active paid plan, only surface an unfinished upgrade or a renewal inside the 7-day window.
      if (r.change_kind === "upgrade") return true;
      if (r.change_kind === "renewal" && inRenewalWindow) return true;
      return false;
    }
    return true;
  });
}

export function isPaymentActionNeeded(biz: {
  subscription_status?: string | null;
  demo_end_date?: string | null;
  paid_until?: string | null;
}, actionablePendingCount: number, now = Date.now()): "pending_order" | "trial_expired" | "plan_expired" | null {
  if (actionablePendingCount > 0) return "pending_order";
  if (biz.subscription_status === "active") {
    if (!biz.paid_until) return null;
    const endMs = Date.parse(biz.paid_until);
    if (Number.isFinite(endMs) && endMs < now) return "plan_expired";
    return null;
  }
  if (biz.subscription_status === "demo" && biz.demo_end_date) {
    const endMs = Date.parse(`${biz.demo_end_date}T23:59:59Z`);
    if (Number.isFinite(endMs) && endMs < now) return "trial_expired";
  }
  return null;
}

/** One-click payment popup so owners with a pending order, ended trial, or expired plan can pay without hunting for Plan & billing. */
export function QuickPayDialog({
  open,
  onOpenChange,
  businessId,
  businessName,
  reason,
  pendingPayments,
  initialCode,
  onOpenFullBilling,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  businessId: string;
  businessName: string;
  reason?: "pending_order" | "trial_expired" | "plan_expired" | "trial_ending" | null;
  pendingPayments?: PendingPaymentRow[];
  initialCode?: string;
  onOpenFullBilling?: () => void;
}) {
  const qc = useQueryClient();
  const start = useServerFn(startPlanPayment);
  const confirm = useServerFn(confirmPlanPayment);
  const listPlans = useServerFn(payablePlans);
  const statusFn = useServerFn(subscriptionStatus);
  const preview = useServerFn(previewPlanPrices);

  const [months, setMonths] = useState<PayMonths>(1);
  const [selectedPlan, setSelectedPlan] = useState<string>("");
  const [couponInput, setCouponInput] = useState("");
  const [coupon, setCoupon] = useState("");
  const [rejectedCode, setRejectedCode] = useState<{ code: string; message: string } | null>(null);
  const [useWallet, setUseWallet] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const prefilledRef = useRef(false);

  useEffect(() => {
    if (!open) {
      prefilledRef.current = false;
      return;
    }
    if (prefilledRef.current) return;
    const prefill =
      parsePromoCode(initialCode) ??
      (() => {
        try {
          return storedPromoCode(window.localStorage);
        } catch {
          return null;
        }
      })();
    prefilledRef.current = true;
    if (prefill) {
      setCouponInput(prefill);
      setCoupon(prefill);
    }
  }, [open, initialCode]);

  const { data: ready } = useQuery({
    queryKey: ["payments-ready"],
    queryFn: () => paymentsReady(),
    enabled: open,
    staleTime: 300_000,
  });

  const { data: plans = [], isLoading: plansLoading } = useQuery({
    queryKey: ["payable-plans", businessId],
    queryFn: () => listPlans({ data: { businessId } }),
    enabled: open,
  });

  const sub = useQuery({
    queryKey: ["subscription-status", businessId],
    queryFn: () => statusFn({ data: { businessId } }),
    enabled: open,
  });

  const { data: fetchedPending = [], isError: pendingError, refetch: refetchPending } = useQuery({
    queryKey: ["pending-payments", businessId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subscription_payments")
        .select("id, plan_id, months, amount_paise, status, failure_reason, created_at")
        .eq("business_id", businessId)
        .eq("status", "pending")
        .order("created_at", { ascending: false })
        .limit(5);
      if (error) throw error;
      return (data ?? []) as PendingPaymentRow[];
    },
    enabled: open && !pendingPayments,
  });

  const pending = pendingPayments ?? fetchedPending;
  const buyablePlans = plans.filter((p) => {
    const elig = sub.data?.perPlan.find((x) => x.planId === p.id);
    if (!elig) return true;
    return elig.ok;
  });
  const chargeFor = (p: (typeof buyablePlans)[number], m: PayMonths) => {
    try {
      return planChargePaise(p, m);
    } catch {
      return 0;
    }
  };
  const visiblePlans = buyablePlans.filter((p) => chargeFor(p, months) > 0);

  useEffect(() => {
    if (!open) return;
    if (pending[0]?.plan_id && !selectedPlan && visiblePlans.some((p) => p.id === pending[0]?.plan_id)) {
      setSelectedPlan(pending[0].plan_id);
      if (pending[0].months === 12) setMonths(12);
      return;
    }
    if (visiblePlans.length > 0 && (!selectedPlan || !visiblePlans.some((p) => p.id === selectedPlan))) {
      const preferred = visiblePlans.find((p) => p.id === "growth") ?? visiblePlans[0];
      if (preferred) setSelectedPlan(preferred.id);
    }
  }, [open, pending, visiblePlans, selectedPlan]);

  const options = buyablePlans.flatMap((p) =>
    ([1, 12] as const)
      .filter((m) => {
        try {
          return planChargePaise(p, m) > 0;
        } catch {
          return false;
        }
      })
      .map((m) => ({ plan: p.id, months: m })),
  );

  const previewCoupon = coupon && rejectedCode?.code !== coupon ? coupon : "";
  const prices = useQuery({
    queryKey: [
      "plan-prices",
      businessId,
      previewCoupon,
      useWallet,
      options.map((o) => `${o.plan}-${o.months}`).join(","),
    ],
    queryFn: () =>
      preview({
        data: {
          businessId,
          items: options,
          ...(previewCoupon ? { couponCode: previewCoupon } : {}),
          useWallet,
        },
      }),
    enabled: open && options.length > 0,
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: 5 * 60_000,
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

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ["manage", businessId] });
    void qc.invalidateQueries({ queryKey: ["billing", businessId] });
    void qc.invalidateQueries({ queryKey: ["pending-payments", businessId] });
    void qc.invalidateQueries({ queryKey: ["dashboard-pending-payments"] });
    void qc.invalidateQueries({ queryKey: ["subscription-status", businessId] });
    void qc.invalidateQueries({ queryKey: ["plan-prices", businessId] });
    void qc.invalidateQueries({ queryKey: ["entitlements", businessId] });
  };

  const planName = (id: string) => plans.find((p) => p.id === id)?.name ?? PLAN_NAMES[id] ?? id;
  const activePlan = visiblePlans.find((p) => p.id === selectedPlan) ?? visiblePlans[0];
  const baseAmount = activePlan ? chargeFor(activePlan, months) : 0;
  const quote = activePlan
    ? prices.data?.find((x) => x.plan === activePlan.id && x.months === months)
    : undefined;
  const netAmount = quote?.netPaise ?? baseAmount;
  const credit = quote?.creditPaise ?? 0;
  const autoD = quote?.autoDiscountPaise ?? 0;
  const codeD = (quote?.couponPaise ?? 0) + (quote?.voucherPaise ?? 0);
  const refD = quote?.referralPaise ?? 0;
  const walD = quote?.walletPaise ?? 0;
  const hasBreakdown = credit > 0 || autoD > 0 || codeD > 0 || refD > 0 || walD > 0;
  const hasAppliedCode = Boolean(previewCoupon && prices.data?.some((x) => x.couponId || x.voucherId));
  const couponNote = coupon
    ? rejectedCode?.code === coupon
      ? rejectedCode.message
      : prices.error
        ? errorMessage(prices.error)
        : serverCouponMsg ??
          (hasAppliedCode ? `Offer ${coupon} applied — deducted before Razorpay checkout` : null)
    : null;
  const connected = !!ready?.ready;

  async function checkPayment(paymentId: string) {
    setBusy(`check-${paymentId}`);
    try {
      const r = await confirm({ data: { paymentId } });
      if (r.status === "paid") {
        try {
          clearPromoCode(window.localStorage);
        } catch {
          /* ignore */
        }
        toast.success("Payment received. Your plan is now active.");
        refreshAll();
        onOpenChange(false);
        return;
      }
      toast.message("Payment not completed yet. You can finish paying right here.");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
      refreshAll();
    }
  }

  async function startPayment(planId: string, payMonths: PayMonths) {
    if (busy) return;
    setBusy(`pay-${planId}-${payMonths}`);
    let checkoutOpened = false;
    try {
      const o = await start({
        data: {
          businessId,
          plan: planId,
          months: payMonths,
          ...(coupon ? { couponCode: coupon } : {}),
          useWallet,
        },
      });
      const Rzp = await loadRazorpayCheckout();
      const rzp = new Rzp({
        key: o.keyId,
        order_id: o.orderId,
        amount: o.amount,
        currency: o.currency,
        name: "ReviewGeniePro",
        description: `${planName(planId)} plan · ${payMonths === 12 ? "12 months" : "1 month"}`,
        notes: { business: o.businessName || businessName },
        handler: () => {
          setBusy(null);
          void checkPayment(o.paymentId);
        },
        modal: {
          ondismiss: () => {
            setBusy(null);
            void checkPayment(o.paymentId);
          },
        },
      });
      rzp.on("payment.failed", (r) => {
        setBusy(null);
        toast.error(r.error.description);
      });
      checkoutOpened = true;
      rzp.open();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      if (!checkoutOpened) setBusy(null);
    }
  }

  const heading =
    reason === "pending_order"
      ? "Complete your pending payment"
      : reason === "trial_expired"
        ? "Your free trial has ended"
        : reason === "plan_expired"
          ? "Your plan needs renewal"
          : "Upgrade or pay for your plan";

  const subtext =
    reason === "pending_order"
      ? `Finish your unfinished payment for ${businessName || "your business"} or pick another plan below. Active offers and vouchers are deducted before Razorpay opens.`
      : `Choose a plan for ${businessName || "your business"} and pay securely via Razorpay right here — no need to search through menus.`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-xl">
            <AlertCircle className="size-5 shrink-0 text-primary" />
            {heading}
          </DialogTitle>
          <DialogDescription>{subtext}</DialogDescription>
        </DialogHeader>

        {!connected && ready && (
          <div className="rounded-xl border border-warning/60 bg-warning/10 p-3 text-sm">
            Online Razorpay payments aren&apos;t available right now. Please contact the ReviewGeniePro team.
          </div>
        )}

        {pendingError && (
          <div role="alert" className="alert-clear-error flex items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>Couldn&apos;t load pending checkouts.</span>
            <Button size="sm" variant="outline" onClick={() => void refetchPending()}>
              Retry
            </Button>
          </div>
        )}

        {pending.length > 0 && (
          <div className="grid gap-2 rounded-xl border border-warning/50 bg-warning/10 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-foreground">
              Unfinished checkout{pending.length > 1 ? ` (${pending.length})` : ""}
            </p>
            {pending.map((p) => {
              const pm: PayMonths = p.months === 12 ? 12 : 1;
              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/80 p-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium">{planName(p.plan_id)}</span>
                      <Badge variant="secondary">{pm === 12 ? "12 mo" : "1 mo"}</Badge>
                      <span className="font-semibold tabular-nums">{formatInr(p.amount_paise)}</span>
                    </div>
                    {p.failure_reason && (
                      <p className="mt-0.5 text-xs text-destructive">{p.failure_reason}</p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Started {new Date(p.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!busy}
                      onClick={() => void checkPayment(p.id)}
                    >
                      {busy === `check-${p.id}` ? <Loader2 className="animate-spin" /> : <RefreshCw />}
                      Check status
                    </Button>
                    <Button
                      size="sm"
                      variant="hero"
                      disabled={!!busy || !connected}
                      onClick={() => void startPayment(p.plan_id, pm)}
                    >
                      {busy === `pay-${p.plan_id}-${pm}` ? <Loader2 className="animate-spin" /> : <CreditCard />}
                      Pay now
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="grid gap-3 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-medium">Select a plan</p>
            <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
              <button
                type="button"
                className={`rounded-md px-3 py-1 font-medium transition-colors ${months === 1 ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => setMonths(1)}
              >
                Monthly
              </button>
              <button
                type="button"
                className={`rounded-md px-3 py-1 font-medium transition-colors ${months === 12 ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}
                onClick={() => setMonths(12)}
              >
                Yearly
              </button>
            </div>
          </div>

          {plansLoading ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {[0, 1].map((i) => (
                <div key={i} className="h-20 animate-pulse rounded-xl bg-muted/50" />
              ))}
            </div>
          ) : visiblePlans.length === 0 ? (
            <p className="rounded-xl border border-border p-3 text-sm text-muted-foreground">
              No online plans are available for {months === 12 ? "yearly" : "monthly"} billing right now. Open Plan &amp; billing for details.
            </p>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {visiblePlans.map((p) => {
                const amt = chargeFor(p, months);
                const q = prices.data?.find((x) => x.plan === p.id && x.months === months);
                const net = q?.netPaise ?? amt;
                const selected = activePlan?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlan(p.id)}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      selected
                        ? "border-primary bg-primary/8 ring-1 ring-primary/40"
                        : "border-border/80 bg-card hover:border-primary/40"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{p.name}</span>
                      {selected && <CheckCircle2 className="size-4 text-primary" />}
                    </div>
                    {(() => {
                      const pd = parsePlanDescription(p.description);
                      return pd.tagline ? <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{pd.tagline}</p> : null;
                    })()}
                    <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                      <span className="text-lg font-bold">{formatInr(net)}</span>
                      {net < amt && <s className="text-xs text-muted-foreground">{formatInr(amt)}</s>}
                      <span className="text-xs text-muted-foreground">/ {months === 12 ? "year" : "month"}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid gap-1.5 rounded-xl border border-border/80 bg-muted/20 p-3 text-sm">
            <label htmlFor="qp-code" className="flex items-center gap-1.5 text-xs font-medium">
              <Tag className="size-3.5 text-primary" />
              Offer, coupon or voucher code (optional)
            </label>
            <div className="flex flex-wrap gap-2">
              <Input
                id="qp-code"
                className="h-9 flex-1 min-w-[140px]"
                placeholder="WELCOME20 or GIFT-XXXX"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
              />
              <Button
                size="sm"
                variant="glass"
                disabled={couponInput.trim().length < 4}
                onClick={() => {
                  setRejectedCode(null);
                  setCoupon(couponInput.trim().toUpperCase());
                }}
              >
                Apply
              </Button>
              {coupon && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setRejectedCode(null);
                    setCoupon("");
                    setCouponInput("");
                    try {
                      clearPromoCode(window.localStorage);
                    } catch {
                      /* ignore */
                    }
                  }}
                >
                  Remove
                </Button>
              )}
            </div>
            {(prices.data?.[0]?.walletAvailablePaise ?? 0) > 0 && (
              <label className="mt-1 flex cursor-pointer items-center gap-2 text-xs">
                <Checkbox
                  checked={useWallet}
                  onCheckedChange={(v) => setUseWallet(v === true)}
                />
                <span>Use wallet credit (<span className="tabular-nums">{formatInr(prices.data?.[0]?.walletAvailablePaise ?? 0)}</span> available)</span>
              </label>
            )}
            {couponNote && (
              <p className={`text-xs ${hasAppliedCode ? "font-medium text-primary" : "text-destructive"}`}>
                {couponNote}
              </p>
            )}
          </div>

          {activePlan && hasBreakdown && (
            <div className="space-y-1 rounded-xl border border-border/70 bg-muted/30 p-3 text-xs text-muted-foreground tabular-nums">
              <div className="flex justify-between">
                <span>{planName(activePlan.id)} ({months === 12 ? "12 mo" : "1 mo"})</span>
                <span>{formatInr(baseAmount)}</span>
              </div>
              {credit > 0 && (
                <div className="flex justify-between">
                  <span>Unused days credit</span>
                  <span>−{formatInr(credit)}</span>
                </div>
              )}
              {autoD > 0 && (
                <div className="flex justify-between text-primary">
                  <span>{quote?.autoDiscountNames.join(" + ") || "Automatic offer"}</span>
                  <span>−{formatInr(autoD)}</span>
                </div>
              )}
              {codeD > 0 && (
                <div className="flex justify-between text-primary">
                  <span>{quote?.appliedOfferCode ?? (quote?.voucherId ? "Voucher" : "Coupon")}</span>
                  <span>−{formatInr(codeD)}</span>
                </div>
              )}
              {refD > 0 && (
                <div className="flex justify-between text-primary">
                  <span>Referral welcome</span>
                  <span>−{formatInr(refD)}</span>
                </div>
              )}
              {walD > 0 && (
                <div className="flex justify-between text-primary">
                  <span>Wallet credit</span>
                  <span>−{formatInr(walD)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-border/60 pt-1 text-sm font-semibold text-foreground">
                <span>Pay via Razorpay</span>
                <span>{formatInr(netAmount)}</span>
              </div>
              {quote?.minChargeApplied && (
                <p className="text-[11px]">Minimum ₹1 required online by Razorpay after discount.</p>
              )}
            </div>
          )}

          {activePlan && baseAmount > 0 && (
            <Button
              size="lg"
              variant="hero"
              className="w-full"
              disabled={!!busy || !connected}
              onClick={() => void startPayment(activePlan.id, months)}
            >
              {busy === `pay-${activePlan.id}-${months}` ? (
                <Loader2 className="animate-spin" />
              ) : (
                <CreditCard />
              )}
              Pay {formatInr(netAmount)} now ({GST_INCLUDED ? "GST included" : "+ GST"})
            </Button>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            {onOpenFullBilling ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-primary hover:underline"
                onClick={() => {
                  onOpenChange(false);
                  onOpenFullBilling();
                }}
              >
                Open full Plan &amp; billing page <ExternalLink className="size-3" />
              </button>
            ) : (
              <Link
                to="/manage/$businessId"
                params={{ businessId }}
                search={{ tab: "plan" }}
                className="inline-flex items-center gap-1 text-primary hover:underline"
                onClick={() => onOpenChange(false)}
              >
                Open full Plan &amp; billing page <ExternalLink className="size-3" />
              </Link>
            )}
            <Button size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
              Remind me later
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
