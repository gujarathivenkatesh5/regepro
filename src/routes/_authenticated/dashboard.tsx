import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { applySignupPromoCode, attachReferral } from "@/lib/growth-owner.functions";
import { createBusiness, type NewBusiness } from "@/lib/register-business";
import { filterActionablePendingPayments, QuickPayDialog, type PendingPaymentRow } from "@/components/billing/QuickPayDialog";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { z } from "zod";
import { AlertTriangle, ArrowRight, Bell, Building2, Inbox, MessageSquareText, Star, Store, Users } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { AppHeader } from "@/components/AppHeader";
import { RegisterBusinessDialog } from "@/components/RegisterBusinessDialog";
import { useIsAdmin, usePlatformAccess, useSession } from "@/hooks/use-auth";
import { useLiveAppSync } from "@/hooks/use-live-sync";
import { hasAnyAdminAccess } from "@/lib/platform-admin";
import { usePortfolio } from "@/hooks/use-portfolio";
import { useWorkplaces } from "@/hooks/use-workplaces";
import { getBusinessType } from "@/lib/business-types";
import { PUBLIC_PLANS, mergePlanPrices } from "@/lib/pricing";
import { publicPlanPrices } from "@/lib/pricing.functions";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated/dashboard")({
  staticData: { sitemap: false },
  validateSearch: z.object({
    plan: z.string().max(30).optional(),
    months: z.union([z.literal(1), z.literal(12)]).optional(),
  }),
  head: () => ({
    meta: [
      { title: "My businesses — ReviewGeniePro" },
      {
        name: "description",
        content: "All your businesses in one place: reviews, feedback, leads and branches.",
      },
      { property: "og:title", content: "My businesses — ReviewGeniePro" },
      {
        property: "og:description",
        content: "All your businesses in one place: reviews, feedback, leads and branches.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Dashboard,
});

const ROLE_LABEL: Record<string, string> = {
  owner: "Owner",
  manager: "Manager",
  admin: "Admin access",
};

function Dashboard() {
  const { plan, months } = Route.useSearch();
  const loadPlans = useServerFn(publicPlanPrices);
  const { data: livePlanRows } = useQuery({
    queryKey: ["public-plan-prices"],
    queryFn: () => loadPlans(),
    staleTime: 60_000,
  });
  const availablePlans = livePlanRows ? mergePlanPrices(PUBLIC_PLANS, livePlanRows) : PUBLIC_PLANS;
  const selectedPlan = availablePlans.find((item) => item.id === plan && item.cta === "signup")?.id;
  const selectedMonths = months === 12 ? 12 : 1;
  const selectedPlanName =
    availablePlans.find((item) => item.id === selectedPlan)?.name ?? selectedPlan;
  const { user } = useSession();
  const { data: isAdmin, isLoading: adminLoading } = useIsAdmin(user?.id);
  const { data: access, isLoading: accessLoading } = usePlatformAccess(user?.id);
  const hasAdmin = !!isAdmin || (!!access && hasAnyAdminAccess(access));
  useLiveAppSync({ userId: user?.id ?? null, isAdmin: hasAdmin });
  const { data = [], isLoading, error, refetch } = usePortfolio();
  const { data: workplaces, isLoading: wpLoading } = useWorkplaces();
  const navigate = useNavigate();
  // Team members who don't own a business or hold platform admin access land on their work page.
  useEffect(() => {
    if (
      !selectedPlan &&
      !isLoading &&
      !wpLoading &&
      !adminLoading &&
      !accessLoading &&
      !error &&
      data.length === 0 &&
      !hasAdmin &&
      (workplaces?.length ?? 0) > 0
    ) {
      navigate({ to: "/work", replace: true });
    }
  }, [selectedPlan, isLoading, wpLoading, adminLoading, accessLoading, error, data.length, hasAdmin, workplaces, navigate]);

  // Finishes a /register sign-up that waited for email confirmation: creates the saved business once and applies referral + promo code.
  const attach = useServerFn(attachReferral);
  const applyPromoFn = useServerFn(applySignupPromoCode);
  const [quickPayBizId, setQuickPayBizId] = useState<string | null>(null);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const finishing = useRef(false);
  useEffect(() => {
    try {
      setAlertDismissed(window.sessionStorage.getItem(hasAdmin ? "rgp.dash.admin-alert.dismissed" : "rgp.dash.pay-alert.dismissed") === "1");
    } catch { /* ignore */ }
  }, [hasAdmin]);
  const dismissAlert = () => {
    setAlertDismissed(true);
    try {
      window.sessionStorage.setItem(hasAdmin ? "rgp.dash.admin-alert.dismissed" : "rgp.dash.pay-alert.dismissed", "1");
    } catch { /* ignore */ }
  };
  const bizIdsKey = data.map((b) => b.id).join(",");
  const { data: pendingOrders = [] } = useQuery({
    queryKey: ["dashboard-pending-payments", bizIdsKey],
    queryFn: async () => {
      const ids = data.map((b) => b.id);
      if (ids.length === 0) return [];
      const sinceIso = new Date(Date.now() - 24 * 3600_000).toISOString();
      const [pendRes, paidRes, bizRes] = await Promise.all([
        supabase
          .from("subscription_payments")
          .select("id, business_id, plan_id, months, amount_paise, status, change_kind, failure_reason, created_at")
          .in("business_id", ids)
          .eq("status", "pending")
          .gte("created_at", sinceIso)
          .order("created_at", { ascending: false })
          .limit(20),
        supabase
          .from("subscription_payments")
          .select("business_id, paid_at, created_at")
          .in("business_id", ids)
          .eq("status", "paid")
          .order("paid_at", { ascending: false })
          .limit(50),
        supabase
          .from("businesses")
          .select("id, subscription_status, paid_until")
          .in("id", ids),
      ]);
      const bizById = new Map((bizRes.data ?? []).map((b) => [b.id, b]));
      const latestPaidByBiz = new Map<string, number>();
      for (const p of paidRes.data ?? []) {
        const ms = Date.parse(p.paid_at ?? p.created_at);
        if (!Number.isFinite(ms)) continue;
        const prev = latestPaidByBiz.get(p.business_id);
        if (prev === undefined || ms > prev) latestPaidByBiz.set(p.business_id, ms);
      }
      const rows = (pendRes.data ?? []) as (PendingPaymentRow & { business_id: string })[];
      const out: (PendingPaymentRow & { business_id: string })[] = [];
      for (const bId of new Set(rows.map((r) => r.business_id))) {
        const bRow = bizById.get(bId);
        if (!bRow) continue;
        out.push(
          ...filterActionablePendingPayments(
            bRow,
            rows.filter((r) => r.business_id === bId),
            latestPaidByBiz.get(bId) ?? null,
          ),
        );
      }
      return out;
    },
    enabled: !isLoading && data.length > 0,
    staleTime: 60_000,
  });
  const pendingByBiz = new Map<string, number>();
  for (const p of pendingOrders) {
    pendingByBiz.set(p.business_id, (pendingByBiz.get(p.business_id) ?? 0) + 1);
  }
  // Only owners (not Master Admin "admin_access" rows) get personal payment prompts on /dashboard.
  const ownerPendingOrders = hasAdmin
    ? []
    : pendingOrders.filter((p) => {
        const b = data.find((x) => x.id === p.business_id);
        return b && b.my_role !== "admin_access";
      });
  const firstPendingBizId = ownerPendingOrders[0]?.business_id ?? null;
  const firstPendingBiz = firstPendingBizId ? data.find((b) => b.id === firstPendingBizId) : null;
  const pendingApprovalsCount = hasAdmin ? data.filter((b) => b.account_status === "pending").length : 0;
  const pendingPayBizCount = hasAdmin ? pendingByBiz.size : 0;
  useEffect(() => {
    if (hasAdmin || !firstPendingBizId) return;
    const key = `rgp.quickpay.dash.${firstPendingBizId}`;
    try {
      if (window.sessionStorage.getItem(key)) return;
      window.sessionStorage.setItem(key, "1");
    } catch {
      return;
    }
    setQuickPayBizId(firstPendingBizId);
  }, [hasAdmin, firstPendingBizId]);
  useEffect(() => {
    const pending = user?.user_metadata?.["pending_business"] as NewBusiness | null | undefined;
    if (
      !pending?.name ||
      !pending.type ||
      isLoading ||
      error ||
      data.length > 0 ||
      finishing.current
    )
      return;
    finishing.current = true;
    void (async () => {
      try {
        const { id, referral, promo, warnings } = await createBusiness(
          pending,
          attach,
          user?.user_metadata?.["ref_code"],
          applyPromoFn,
          user?.user_metadata?.["pending_promo_code"],
        );
        await supabase.auth.updateUser({ data: { pending_business: null, pending_promo_code: null } });
        if (referral === "attached") toast.success("Partner referral applied");
        if (promo?.mode === "redeemed") toast.success(`Offer code ${promo.code} applied to your trial account`);
        else if (promo?.mode === "checkout") toast.success(`Offer code ${promo.code} saved for checkout`);
        if (warnings?.length) toast.warning(warnings.join(" "));
        toast.success("Your business is registered — waiting for admin approval before going live");
        const p = pending.plan && pending.plan !== "free" ? pending.plan : null;
        const m: 1 | 12 = pending.months === 12 ? 12 : 1;
        const checkoutCode = promo?.mode === "checkout" ? promo.code : undefined;
        navigate({
          to: "/manage/$businessId",
          params: { businessId: id },
          search: p
            ? { tab: "plan", plan: p, months: m, ...(checkoutCode ? { code: checkoutCode } : {}) }
            : { tab: "setup" },
        });
      } catch (err) {
        finishing.current = false;
        toast.error(
          err instanceof Error ? err.message : "Couldn't finish registering your business",
        );
      }
    })();
  }, [user, isLoading, error, data.length, attach, applyPromoFn, navigate]);

  const totals = data.reduce(
    (t, b) => ({
      feedbackNew: t.feedbackNew + Number(b.feedback_new),
      drafts: t.drafts + Number(b.drafts_total),
      leads: t.leads + Number(b.leads_open),
      branches: t.branches + Number(b.branches),
    }),
    { feedbackNew: 0, drafts: 0, leads: 0, branches: 0 },
  );

  return (
    <div className="min-h-dvh bg-background">
      <AppHeader />
      <main className="mx-auto max-w-[1360px] pt-6 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))] sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-[28px] font-normal leading-9 tracking-tight text-foreground">My businesses</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {isAdmin
                ? "As admin you can open every business."
                : "Every business you own or manage, with live numbers."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/my-qr">My activated QR</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/organizations">Agencies &amp; enterprises</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/affiliate">Affiliate programme</Link>
            </Button>
            {hasAdmin && (
              <Button asChild variant="outline" size="sm">
                <Link to="/admin">{isAdmin ? "Admin: create for a client" : "Open Admin Control Tower"}</Link>
              </Button>
            )}
            <RegisterBusinessDialog
              selectedMonths={selectedMonths}
              {...(selectedPlan ? { selectedPlan } : {})}
            />
          </div>
        </div>

        {hasAdmin && !alertDismissed && (pendingApprovalsCount > 0 || pendingPayBizCount > 0) && (
          <Alert variant="info" onDismiss={dismissAlert} className="mt-6 rounded-2xl">
            <Bell className="size-4" />
            <AlertTitle>Admin status alerts</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 text-foreground/85">
                {[
                  pendingApprovalsCount > 0
                    ? `${pendingApprovalsCount} business${pendingApprovalsCount === 1 ? "" : "es"} pending approval`
                    : null,
                  pendingPayBizCount > 0
                    ? `${pendingPayBizCount} business${pendingPayBizCount === 1 ? "" : "es"} with pending plan checkout (badged on their card)`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {pendingApprovalsCount > 0 && (
                  <Button asChild size="sm" variant="outline">
                    <Link to="/admin" search={{ tab: "businesses" }}>Review approvals</Link>
                  </Button>
                )}
                {pendingPayBizCount > 0 && (
                  <Button asChild size="sm" variant="glass">
                    <Link to="/admin" search={{ tab: "finance" }}>Payments &amp; Renewals</Link>
                  </Button>
                )}
              </div>
            </AlertDescription>
          </Alert>
        )}

        {!hasAdmin && !alertDismissed && firstPendingBizId && (
          <Alert variant="warning" onDismiss={dismissAlert} className="mt-6 rounded-2xl">
            <AlertTriangle className="size-4" />
            <AlertTitle>Pending payment for {firstPendingBiz?.name || firstPendingBiz?.bid || "your business"}</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
              <p className="min-w-0 text-foreground/85">
                {ownerPendingOrders.length} unfinished plan checkout{ownerPendingOrders.length === 1 ? "" : "s"} ({firstPendingBiz?.bid ?? firstPendingBizId}). Open that business or complete payment in one click.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="hero" size="sm" onClick={() => setQuickPayBizId(firstPendingBizId)}>
                  Complete payment
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link to="/manage/$businessId" params={{ businessId: firstPendingBizId }} search={{ tab: "plan" }}>
                    View plans
                  </Link>
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}

        {selectedPlan && (
          <section className="mt-6 grid gap-3 rounded-2xl border border-primary/40 bg-info-container p-4">
            <div>
              <h2 className="font-semibold">Continue with {selectedPlanName}</h2>
              <p className="text-sm text-muted-foreground">
                {selectedPlan === "free"
                  ? "Register a new business to start the free trial."
                  : `Choose a business for ${selectedMonths === 12 ? "annual" : "monthly"} billing, or register a new one.`}
              </p>
            </div>
            {selectedPlan !== "free" && data.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {data.map((business) => (
                  <Button key={business.id} asChild variant="outline">
                    <Link
                      to="/manage/$businessId"
                      params={{ businessId: business.id }}
                      search={{ tab: "plan", plan: selectedPlan, months: selectedMonths }}
                    >
                      {business.name || business.bid}
                    </Link>
                  </Button>
                ))}
              </div>
            )}
            <div>
              <RegisterBusinessDialog
                label={selectedPlan === "free" ? "Register a business" : "Register a new business"}
                selectedMonths={selectedMonths}
                {...(selectedPlan ? { selectedPlan } : {})}
              />
            </div>
          </section>
        )}

        {data.length > 1 && (
          <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[
              { icon: Inbox, label: "New private feedback", value: totals.feedbackNew },
              { icon: MessageSquareText, label: "AI review drafts", value: totals.drafts },
              { icon: Users, label: "Open leads", value: totals.leads },
              { icon: Building2, label: "Branches", value: totals.branches },
            ].map((s) => (
              <div
                key={s.label}
                className="rounded-xl border border-border bg-card p-5"
              >
                <div className="grid size-9 place-items-center rounded-lg bg-surface-alt text-primary">
                  <s.icon className="size-4" />
                </div>
                <p className="mt-3 font-display text-3xl font-normal tracking-tight tabular-nums text-foreground">
                  {s.value}
                </p>
                <p className="mt-0.5 text-xs font-medium text-muted-foreground">{s.label}</p>
              </div>
            ))}
          </div>
        )}

        {isLoading ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-40 animate-pulse rounded-xl border border-border bg-card" />
            ))}
          </div>
        ) : error ? (
          <div role="alert" className="alert-clear-error mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 text-sm">
            <span>Couldn&apos;t load your businesses. Please retry.</span>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
          </div>
        ) : data.length === 0 ? (
          <div className="mt-6 rounded-xl border border-border bg-card p-8 text-center">
            <Store className="mx-auto size-10 text-muted-foreground" />
            <h2 className="mt-3 text-xl font-semibold">No business linked to {user?.email} yet</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Register your business now and start a 7-day free trial — or ask your admin to add it
              for you.
            </p>
            <div className="mt-4">
              <RegisterBusinessDialog
                label="Register my business"
                selectedMonths={selectedMonths}
                {...(selectedPlan ? { selectedPlan } : {})}
              />
            </div>
          </div>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.map((b) => {
              const t = getBusinessType(b.business_type);
              const paused = ["suspended", "archived"].includes(b.account_status);
              const pending = b.account_status === "pending";
              return (
                <Link
                  key={b.id}
                  to="/manage/$businessId"
                  params={{ businessId: b.id }}
                  className="group min-w-0 rounded-xl border border-border bg-card p-5 transition-colors hover:border-primary"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-surface-alt text-primary transition-colors group-hover:bg-accent group-hover:text-accent-foreground">
                      <CategoryIcon id={t.id} className="size-5 text-primary" />
                    </span>
                    <div className="min-w-0 text-right">
                      <p className="font-mono text-xs tabular-nums text-muted-foreground">{b.bid}</p>
                      <div className="mt-1 flex flex-wrap justify-end gap-1">
                        <Badge variant="secondary">{ROLE_LABEL[b.my_role] ?? b.my_role}</Badge>
                        {b.plan_name && <Badge variant="outline">{b.plan_name}</Badge>}
                        {(pendingByBiz.get(b.id) ?? 0) > 0 && (
                          <Badge variant="warning" className="tabular-nums">
                            Pending payment ({pendingByBiz.get(b.id)})
                          </Badge>
                        )}
                      </div>
                    </div>
                  </div>
                  <h2 className="mt-3 truncate text-[16px] font-semibold text-foreground">{b.name || "Unnamed business"}</h2>
                  <p className="truncate text-sm text-muted-foreground">{b.location || t.label}</p>
                  {paused ? (
                    <p className="mt-3 text-sm text-destructive">Account {b.account_status}</p>
                  ) : pending ? (
                    <p className="mt-3 text-sm text-warning">
                      Pending admin approval — finish setup while you wait
                    </p>
                  ) : (
                    <dl className="mt-3 grid grid-cols-4 gap-2 text-center text-xs tabular-nums">
                      <div>
                        <dt className="sr-only">Average rating</dt>
                        <dd className="flex items-center justify-center gap-0.5 text-sm font-semibold">
                          <Star className="size-3.5 text-primary" />
                          {b.avg_rating ?? "—"}
                        </dd>
                        <span className="text-muted-foreground">rating</span>
                      </div>
                      <div>
                        <dt className="sr-only">New feedback</dt>
                        <dd className="text-sm font-semibold">{Number(b.feedback_new)}</dd>
                        <span className="text-muted-foreground">new</span>
                      </div>
                      <div>
                        <dt className="sr-only">Drafts</dt>
                        <dd className="text-sm font-semibold">{Number(b.drafts_total)}</dd>
                        <span className="text-muted-foreground">drafts</span>
                      </div>
                      <div>
                        <dt className="sr-only">Open leads</dt>
                        <dd className="text-sm font-semibold">{Number(b.leads_open)}</dd>
                        <span className="text-muted-foreground">leads</span>
                      </div>
                    </dl>
                  )}
                  <p className="mt-3 flex items-center gap-1 text-sm text-primary">
                    {b.setup_completed ? "Open" : "Finish setup"}{" "}
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" />
                  </p>
                </Link>
              );
            })}
          </div>
        )}
      </main>
      {!hasAdmin && quickPayBizId && (
        <QuickPayDialog
          open={!!quickPayBizId}
          onOpenChange={(v) => { if (!v) setQuickPayBizId(null); }}
          businessId={quickPayBizId}
          businessName={data.find((b) => b.id === quickPayBizId)?.name || "your business"}
          reason="pending_order"
          pendingPayments={ownerPendingOrders.filter((p) => p.business_id === quickPayBizId)}
        />
      )}
    </div>
  );
}
