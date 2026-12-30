import { useState } from "react";
import { LogoAdjustButton } from "@/components/media/LogoAdjustDialog";
import { ReviewTrackingPanel } from "./ReviewTrackingPanel";
import { readAllPages } from "@/lib/complete-read";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight,
  Award,
  ExternalLink,
  Gift,
  HeartHandshake,
  Inbox,
  MessageSquarePlus,
  QrCode,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Stamp,
  Star,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { profileCompletion } from "@/lib/review-rules";
import { recommendedTools } from "@/lib/growth-rules";
import { getBusinessType } from "@/lib/business-types";
import { getCategorySpecialisation } from "@/lib/business-category-specialisation";
import { customerWordForContext, discoverOperationalModules } from "@/lib/feature-registry";
import { resolveOwnerSubTabDisplay } from "@/lib/workspace-hubs";
import { languageLabel } from "@/lib/language-script";
import { InstallApp } from "@/components/system/InstallApp";
import { GrowthLaunchpad } from "./GrowthLaunchpad";

type Business = Tables<"businesses">;

function topCounts(values: string[], n = 5) {
  const m = new Map<string, number>();
  for (const v of values) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

function maskCode(code: string) {
  const clean = String(code ?? "").trim();
  if (clean.length <= 4) return clean || "—";
  return `•••• ${clean.slice(-4)}`;
}

const LOYALTY_EVENT_LABEL: Record<string, string> = {
  stamp: "Stamp added",
  bonus: "Bonus stamp",
  referral: "Referral bonus",
  redeem: "Reward redeemed",
  reverse: "Reversed",
  correction: "Correction",
};

type ReviewFilter = "all" | "needs_reply" | "five_star" | "low";

export function OverviewTab({
  business,
  onGo,
  opsDesk,
}: {
  business: Business;
  onGo: (tab: string, template?: string) => void;
  opsDesk?: import("react").ReactNode;
}) {
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("needs_reply");
  const { data, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ["overview", business.id],
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: () =>
      readAllPages((from, to) =>
        supabase
          .from("review_drafts")
          .select("created_at, services, checklist, language, copied")
          .eq("business_id", business.id)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
  });

  // Live cross-module command center telemetry (fails gracefully if a module isn't permitted/populated)
  const opsQuery = useQuery({
    queryKey: ["overview-ops", business.id],
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    queryFn: async () => {
      const todayIso = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
      const [
        inboxRes,
        unansweredCountRes,
        unansweredRes,
        cardsCountRes,
        todayStampsRes,
        recentLoyaltyRes,
        appreciationRows,
      ] = await Promise.all([
        readAllPages<{ id: string; reviewer_name: string; rating: number; review_text: string; reply_status: string; review_date: string; source: string }>((from, to) =>
          supabase
            .from("review_inbox")
            .select("id, reviewer_name, rating, review_text, reply_status, review_date, source")
            .eq("business_id", business.id)
            .order("review_date", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        supabase
          .from("review_inbox")
          .select("id", { count: "exact", head: true })
          .eq("business_id", business.id)
          .eq("reply_status", "unanswered"),
        supabase
          .from("review_inbox")
          .select("id, reviewer_name, rating, review_text, review_date, source")
          .eq("business_id", business.id)
          .eq("reply_status", "unanswered")
          .order("review_date", { ascending: false })
          .limit(4),
        supabase
          .from("loyalty_cards")
          .select("id", { count: "exact", head: true })
          .eq("business_id", business.id),
        supabase
          .from("loyalty_card_events")
          .select("id", { count: "exact", head: true })
          .eq("business_id", business.id)
          .in("kind", ["stamp", "bonus", "referral"])
          .gte("created_at", todayIso),
        supabase
          .from("loyalty_card_events")
          .select("id, kind, amount, created_at, loyalty_cards(code, loyalty_programs(name))")
          .eq("business_id", business.id)
          .order("created_at", { ascending: false })
          .limit(5),
        readAllPages<{ id: string; staff_name: string }>((from, to) =>
          supabase
            .from("staff_appreciations")
            .select("id, staff_name")
            .eq("business_id", business.id)
            .neq("status", "hidden")
            .order("id")
            .range(from, to),
        ),
      ]);

      const inboxRows = inboxRes ?? [];
      const avgRating =
        inboxRows.length > 0
          ? inboxRows.reduce((sum, r) => sum + Number(r.rating ?? 0), 0) / inboxRows.length
          : null;
      const praiseRows = appreciationRows ?? [];
      const unansweredCount = unansweredCountRes.error
        ? inboxRows.filter((r) => r.reply_status === "unanswered").length
        : (unansweredCountRes.count ?? 0);
      const topStaff = topCounts(
        praiseRows.map((p) => String(p.staff_name ?? "")),
        1,
      )[0];

      const opsWarnings: string[] = [];
      if (unansweredCountRes.error) opsWarnings.push("unanswered count");
      if (unansweredRes.error) opsWarnings.push("unanswered reviews");
      if (cardsCountRes.error) opsWarnings.push("loyalty cards");
      if (todayStampsRes.error) opsWarnings.push("today's stamps");
      if (recentLoyaltyRes.error) opsWarnings.push("recent loyalty activity");
      return {
        totalReviews: inboxRows.length,
        avgRating,
        inboxRows,
        unansweredCount,
        unanswered: unansweredRes.error ? [] : (unansweredRes.data ?? []),
        activeCards: cardsCountRes.error ? 0 : (cardsCountRes.count ?? 0),
        stampsToday: todayStampsRes.error ? 0 : (todayStampsRes.count ?? 0),
        recentLoyalty: recentLoyaltyRes.error ? [] : (recentLoyaltyRes.data ?? []),
        totalPraises: praiseRows.length,
        topStaffName: topStaff ? topStaff[0] : null,
        opsWarnings,
      };
    },
  });

  const rows = data ?? [];
  const ops = opsQuery.data;
  const filteredReviews = (ops?.inboxRows ?? [])
    .filter((r) => {
      if (reviewFilter === "needs_reply") return r.reply_status === "unanswered";
      if (reviewFilter === "five_star") return Number(r.rating) === 5;
      if (reviewFilter === "low") return Number(r.rating) > 0 && Number(r.rating) <= 3;
      return true;
    })
    .slice(0, 4);
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const month = today.slice(0, 7);
  const copiedCount = rows.filter((r) => r.copied).length;
  const copyRate = rows.length > 0 ? Math.round((copiedCount / rows.length) * 100) : 0;
  const todayDrafts = rows.filter((r) => r.created_at.slice(0, 10) === today).length;
  const monthDrafts = rows.filter((r) => r.created_at.slice(0, 7) === month).length;

  const completion = profileCompletion(business);
  const spec = getCategorySpecialisation(
    business.business_type || null,
    business.industry_category || business.custom_business_type_name || null,
  );
  const customerNoun = customerWordForContext({
    businessType: business.business_type,
    industryCategory: business.industry_category,
  });
  const activeOpsTools = discoverOperationalModules(
    {
      businessType: business.business_type,
      industryCategory: business.industry_category,
      operatingStructures: (business as { operating_structures?: string[] | null }).operating_structures ?? [],
      toolOverrides: business.tool_overrides,
      accountStatus: business.account_status,
    },
    12,
  );
  const lists = [
    {
      title:
        business.business_type === "food_beverage"
          ? "Popular dishes & categories"
          : "Popular services & products",
      items: topCounts(rows.flatMap((r) => r.services)),
    },
    { title: "Popular checklist picks", items: topCounts(rows.flatMap((r) => r.checklist)) },
    { title: "Languages", items: topCounts(rows.map((r) => languageLabel(r.language))) },
  ];

  const overviewIssues: string[] = [];
  if (isError) {
    overviewIssues.push(
      `Couldn't update review statistics.${data ? " Showing the last available figures." : " Statistics unavailable."}`,
    );
  }
  if (opsQuery.isError) {
    overviewIssues.push("Couldn't load live overview stats.");
  } else if ((opsQuery.data?.opsWarnings?.length ?? 0) > 0) {
    overviewIssues.push(
      `Some overview metrics couldn't load: ${opsQuery.data!.opsWarnings.join(", ")}.`,
    );
  }

  return (
    <div className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-6">
      {overviewIssues.length > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span>{overviewIssues.join(" ")}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="min-h-7 text-xs"
            disabled={isFetching || opsQuery.isFetching}
            onClick={() => {
              void refetch({ cancelRefetch: false });
              void opsQuery.refetch({ cancelRefetch: false });
            }}
          >
            Retry
          </Button>
        </div>
      )}
      {/* Stitch Page Header + Quick Actions */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          {business.logo_url && (
            <div className="grid justify-items-center gap-1">
              <img
                src={business.logo_url}
                alt=""
                className="size-11 rounded-lg border border-border bg-card object-contain p-0.5"
              />
              <LogoAdjustButton
                logoUrl={business.logo_url}
                businessId={business.id}
                label="Adjust"
                variant="ghost"
                size="sm"
                className="h-5 px-1.5 text-[10px]"
              />
            </div>
          )}
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-[28px] font-normal leading-9 tracking-tight text-foreground">
                {spec.icon} {spec.sectorBadge}
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-xs font-medium tabular-nums ${
                  business.account_status === "active"
                    ? "bg-success-container text-success"
                    : "bg-destructive-container text-destructive"
                }`}
              >
                <span
                  className={`size-1.5 rounded-full ${
                    business.account_status === "active" ? "bg-success" : "bg-destructive"
                  }`}
                  aria-hidden
                />
                {business.account_status === "active" ? "Active" : business.account_status} · {monthDrafts} drafts this month
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Live status &amp; growth command center for {business.name || "your business"} ({customerNoun.many.toLowerCase()}, {spec.projectNoun.toLowerCase()}s &amp; reviews · {todayDrafts} today).
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => onGo("qr")}>
            <QrCode className="size-4 text-primary" /> Review QR
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => onGo("invite")}>
            <Send className="size-4 text-primary" /> Send invite
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => onGo("loyalty")}>
            <Stamp className="size-4 text-success" /> Loyalty stamps
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => onGo("responses")}>
            <MessageSquarePlus className="size-4" /> Write reply
          </Button>
          <Button asChild size="sm">
            <a href={`/review/${encodeURIComponent(business.bid || business.id)}`} target="_blank" rel="noreferrer">
              <ExternalLink className="size-4" /> Live page
            </a>
          </Button>
        </div>
      </div>

      {/* Google Review Link Setup Blocker */}
      {!business.google_place_id?.trim() && !business.manual_review_url?.trim() && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-warning/35 bg-warning-container p-4 text-sm"
        >
          <div className="min-w-0 space-y-0.5">
            <p className="font-semibold text-warning">Add your Google review link to start collecting reviews</p>
            <p className="text-xs text-warning/90">
              Set a Google Place ID or paste your “Ask for reviews” link in Business Setup so QR codes and review pages send customers straight to Google.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <InstallApp />
            <Button type="button" size="sm" onClick={() => onGo("setup")}>
              Add Google link <ArrowRight className="size-4" />
            </Button>
          </div>
        </div>
      )}

      {/* Live Operations Queue Cards */}
      {opsDesk}

      {/* Refresh Control */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display text-lg font-normal text-foreground">Workspace summary</h2>
          <p className="text-xs text-muted-foreground">Updates every 30 seconds while visible.</p>
        </div>
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isFetching || opsQuery.isFetching}
            onClick={() => {
              void refetch({ cancelRefetch: false });
              void opsQuery.refetch({ cancelRefetch: false });
            }}
          >
            <RefreshCw
              className={`size-3.5 ${isFetching || opsQuery.isFetching ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        </div>
      </div>

      {/* Row 1: 4 Cross-Module KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Reviews in Inbox</span>
            <div className="grid size-9 place-items-center rounded-lg bg-warning/15 text-warning">
              <Star className="size-4" aria-hidden />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="inline-flex items-center gap-1.5 font-display text-3xl font-bold tracking-tight tabular-nums">
              {opsQuery.isLoading
                ? "…"
                : ops?.avgRating != null
                  ? (
                      <>
                        {ops.avgRating.toFixed(1)}
                        <Star className="size-5 fill-star text-star" aria-hidden />
                      </>
                    )
                  : "—"}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {ops?.totalReviews ?? 0} total
            </span>
          </div>
          <span className="w-fit rounded-pill bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground tabular-nums">
            {ops?.unansweredCount ?? 0} awaiting reply
          </span>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">AI Review Drafts</span>
            <div className="grid size-9 place-items-center rounded-lg bg-surface-alt text-primary">
              <Sparkles className="size-4" aria-hidden />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-display text-3xl font-normal tracking-tight tabular-nums">
              {isLoading ? "…" : !data && isError ? "—" : rows.length}
            </span>
            <span className="text-xs text-muted-foreground">drafts</span>
          </div>
          <div className="grid gap-1.5">
            <Progress value={copyRate} className="h-1.5" />
            <span className="w-fit rounded-pill bg-surface-alt px-2.5 py-0.5 text-xs font-medium text-primary tabular-nums">
              {copiedCount} copied ({copyRate}%)
            </span>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-xl border border-primary/25 bg-surface-alt p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">
              Loyalty &amp; Retention
            </span>
            <div className="grid size-9 place-items-center rounded-lg bg-success-container text-success">
              <Award className="size-4" aria-hidden />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-display text-3xl font-normal tracking-tight tabular-nums">
              {opsQuery.isLoading ? "…" : (ops?.activeCards ?? 0)}
            </span>
            <span className="text-xs text-muted-foreground">pass holders</span>
          </div>
          <span className="w-fit rounded-pill bg-success-container px-2.5 py-0.5 text-xs font-medium text-success tabular-nums">
            {ops?.stampsToday ?? 0} stamps today
          </span>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">Staff Appreciation</span>
            <div className="grid size-9 place-items-center rounded-lg bg-accent text-accent-foreground">
              <HeartHandshake className="size-4" aria-hidden />
            </div>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-display text-3xl font-normal tracking-tight tabular-nums">
              {opsQuery.isLoading ? "…" : (ops?.totalPraises ?? 0)}
            </span>
            <span className="text-xs text-muted-foreground">praises</span>
          </div>
          <span className="max-w-full truncate rounded-pill bg-secondary px-2.5 py-0.5 text-xs font-medium text-secondary-foreground">
            {ops?.topStaffName ? `Top: ${ops.topStaffName}` : "No praises yet"}
          </span>
        </div>
      </div>

      {/* Row 2: Live Operations Split (Review Inbox & AI Co-Pilot + Recent Loyalty Activity) */}
      <div className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-12">
        <section className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-5 shadow-[var(--shadow-card)] lg:col-span-7">
          <header className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Inbox className="size-4 text-primary" aria-hidden />
              <h3 className="font-semibold">Review Inbox &amp; AI Co-Pilot</h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="tablist"
                aria-label="Filter reviews"
                className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-surface-alt p-0.5"
              >
                {(
                  [
                    { id: "needs_reply", label: "Needs reply" },
                    { id: "all", label: "All" },
                    { id: "five_star", label: "5-Star" },
                    { id: "low", label: "Low" },
                  ] as const
                ).map((tab) => {
                  const active = reviewFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => setReviewFilter(tab.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 ${active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <Button type="button" variant="ghost" size="sm" onClick={() => onGo("responses")}>
                Open inbox
              </Button>
            </div>
          </header>

          {filteredReviews.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-surface-alt/60 px-4 py-8 text-center">
              <div className="grid size-10 place-items-center rounded-xl bg-success/15 text-success">
                <ShieldCheck className="size-5" aria-hidden />
              </div>
              <p className="text-sm font-medium">
                {reviewFilter === "needs_reply"
                  ? "All caught up on review replies"
                  : reviewFilter === "low"
                    ? "Zero low-rating reviews"
                    : "No reviews match this filter"}
              </p>
              <p className="max-w-sm text-xs text-muted-foreground">
                Invite recent customers to share feedback and keep conversations active.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-1"
                onClick={() => onGo("invite")}
              >
                <Send className="size-3.5" /> Invite customers
              </Button>
            </div>
          ) : (
            <div className="grid gap-2.5">
              {filteredReviews.map((rev) => (
                <article
                  key={rev.id}
                  className="grid gap-2 rounded-xl border border-border/80 bg-surface-alt/70 p-3.5 transition-colors duration-150 hover:border-primary/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">
                        {rev.reviewer_name || "Customer"}
                      </p>
                      <p className="text-xs text-muted-foreground capitalize">
                        {rev.source} · {new Date(rev.review_date).toLocaleDateString()}
                      </p>
                    </div>
                    <Badge variant="outline" className="inline-flex shrink-0 items-center gap-1 tabular-nums text-warning">
                      <span>{rev.rating}</span>
                      <Star className="size-3 fill-star text-star" aria-hidden />
                    </Badge>
                  </div>
                  {rev.review_text && (
                    <p className="line-clamp-2 text-xs text-muted-foreground">{rev.review_text}</p>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="secondary" className="text-[11px] capitalize">
                      {rev.reply_status === "unanswered"
                        ? "Needs reply"
                        : rev.reply_status || "Reviewed"}
                    </Badge>
                    <Button type="button" variant="outline" size="sm" onClick={() => onGo("responses")}>
                      <Sparkles className="size-3.5 text-primary" /> Draft AI reply
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-5 lg:col-span-5">
          <header className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wallet className="size-4 text-primary" aria-hidden />
              <h3 className="font-semibold">Recent Loyalty Activity</h3>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => onGo("loyalty")}>
              Manage
            </Button>
          </header>

          {!ops || ops.recentLoyalty.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-secondary/20 px-4 py-8 text-center">
              <div className="grid size-10 place-items-center rounded-xl bg-primary/15 text-primary">
                <Stamp className="size-5" aria-hidden />
              </div>
              <p className="text-sm font-medium">No loyalty activity yet</p>
              <p className="max-w-xs text-xs text-muted-foreground">
                Create a stamp card, visit pack, or voucher to see live customer check-ins here.
              </p>
              <Button type="button" variant="outline" size="sm" className="mt-1" onClick={() => onGo("loyalty")}>
                <Award className="size-3.5" /> Open loyalty
              </Button>
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {ops.recentLoyalty.map((ev) => {
                const card = ev.loyalty_cards as {
                  code?: string;
                  loyalty_programs?: { name?: string } | null;
                } | null;
                const label = LOYALTY_EVENT_LABEL[ev.kind] ?? ev.kind;
                const isRedeem = ev.kind === "redeem";
                return (
                  <li key={ev.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={`grid size-8 shrink-0 place-items-center rounded-lg ${isRedeem ? "bg-primary/15 text-primary" : "bg-success/15 text-success"}`}
                      >
                        {isRedeem ? (
                          <Gift className="size-4" aria-hidden />
                        ) : (
                          <Stamp className="size-4" aria-hidden />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs font-medium tabular-nums">
                          {maskCode(card?.code ?? "")}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {card?.loyalty_programs?.name ?? "Loyalty card"} ·{" "}
                          {new Date(ev.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[11px]">
                      {label}
                    </Badge>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      <GrowthLaunchpad
        businessName={business.name || "Your Business"}
        hasGoogleLink={Boolean(business.google_place_id?.trim() || business.manual_review_url?.trim())}
        hasLogo={Boolean(business.logo_url?.trim())}
        profilePercent={completion.percent}
        totalReviews={ops?.totalReviews ?? 0}
        avgRating={ops?.avgRating ?? null}
        monthDrafts={monthDrafts}
        activeCards={ops?.activeCards ?? 0}
        totalPraises={ops?.totalPraises ?? 0}
        topStaffName={ops?.topStaffName ?? null}
        onGo={(t) => onGo(t)}
      />

      {/* Profile Completion */}
      <div className="rounded-2xl border border-border bg-card p-5">
        <div className="flex items-center justify-between text-sm">
          <span className="font-medium">Profile completion</span>
          <span className="tabular-nums">{completion.percent}%</span>
        </div>
        <Progress value={completion.percent} className="mt-2" />
        {completion.missing.length > 0 && (
          <p className="mt-2 text-xs text-muted-foreground">
            Still missing: {completion.missing.join(", ")}
          </p>
        )}
      </div>

      {/* Recommended Tools */}
      <div className="rounded-2xl border border-border bg-card p-5">
        <h3 className="font-semibold">
          Recommended for{" "}
          {business.custom_business_type_name || getBusinessType(business.business_type).label}
        </h3>
        <p className="text-sm text-muted-foreground">
          Tools picked for your type of business, most useful first.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {recommendedTools(business.business_type).map((r) => (
            <button
              key={`${r.tool}-${r.template ?? ""}`}
              type="button"
              onClick={() => onGo(r.tool, r.template)}
              className="group flex items-start justify-between gap-2 rounded-xl border border-border/80 bg-surface-alt/60 p-3.5 text-left transition-colors duration-150 hover:border-primary/50 hover:bg-surface-high/60"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium">{r.label}</p>
                <p className="text-xs text-muted-foreground">{r.reason}</p>
              </div>
              <ArrowRight
                className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-primary"
                aria-hidden
              />
            </button>
          ))}
        </div>
        {activeOpsTools.length > 0 && (
          <div className="mt-4 border-t border-border/60 pt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Active {spec.sectorBadge} workspaces &amp; suites
            </p>
            <div className="flex flex-wrap gap-2">
              {activeOpsTools.map((mod) => {
                const subDisp = resolveOwnerSubTabDisplay(mod.key, {
                  businessType: business.business_type,
                  industryCategory: business.industry_category,
                });
                return (
                  <button
                    key={mod.key}
                    type="button"
                    onClick={() => onGo(mod.key)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary hover:bg-primary/5"
                  >
                    <span>{subDisp.label}</span>
                    <ArrowRight className="size-3 text-muted-foreground" aria-hidden />
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <ReviewTrackingPanel businessId={business.id} />

      <div className="grid gap-3 md:grid-cols-3">
        {lists.map((l) => (
          <div key={l.title} className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card p-4">
            <h3 className="text-sm font-semibold">{l.title}</h3>
            {l.items.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">
                {!data && isError ? "Statistics unavailable." : "No data yet."}
              </p>
            ) : (
              <ul className="mt-2 grid min-w-0 gap-1 text-sm">
                {l.items.map(([k, v]) => (
                  <li key={k} className="flex min-w-0 items-baseline justify-between gap-2">
                    <span className="min-w-0 flex-1 truncate" title={k}>
                      {k}
                    </span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{v}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
