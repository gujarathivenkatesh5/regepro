import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatInr } from "@/lib/billing-rules";
import { readAllPages } from "@/lib/complete-read";
import { hasPerm, type PlatformAccess } from "@/lib/platform-admin";

/** Role-aware platform overview: each admin sees only the figures their role allows. */
export function OverviewPanel({ access }: { access: PlatformAccess }) {
  const canViewPayments = hasPerm(access, "payments.view");
  const overview = useQuery({
    queryKey: ["platform-overview"],
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("platform_overview");
      if (error) throw error;
      return (data ?? {}) as Record<string, number>;
    },
  });
  const money = useQuery({
    queryKey: ["platform-overview-money"],
    enabled: canViewPayments,
    refetchInterval: 15_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 30 * 86400_000).toISOString();
      const [payments, dueBills] = await Promise.all([
        readAllPages((from, to) =>
          supabase
            .from("subscription_payments")
            .select("amount_paise, status, paid_at")
            .gte("created_at", since)
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          supabase
            .from("billing_records")
            .select("amount, tax")
            .eq("status", "due")
            .order("id")
            .range(from, to),
        ),
      ]);
      const paid = payments.filter((x) => x.status === "paid");
      return {
        revenue30: paid.reduce((a, x) => a + x.amount_paise, 0),
        failed30: payments.filter((x) => x.status === "failed").length,
        outstanding: Math.round(dueBills.reduce((a, x) => a + Number(x.amount) + Number(x.tax), 0) * 100),
      };
    },
  });

  const o = overview.data;
  const cards: { label: string; value: string | number }[] = [];
  if (o && "businesses" in o) {
    cards.push(
      { label: "Businesses", value: o["businesses"] ?? 0 },
      { label: "Active", value: o["active"] ?? 0 },
      { label: "Suspended", value: o["suspended"] ?? 0 },
      { label: "New in 30 days", value: o["new_30d"] ?? 0 },
      { label: "In Deleted items", value: o["deleted"] ?? 0 },
    );
  }
  if (o && "events_24h" in o) {
    cards.push(
      { label: "Activity in 24 h", value: o["events_24h"] ?? 0 },
      { label: "Open View-As sessions", value: o["view_as_open"] ?? 0 },
    );
  }
  if (money.data) {
    cards.push(
      { label: "Plan payments, 30 days", value: formatInr(money.data.revenue30) },
      { label: "Failed payments, 30 days", value: money.data.failed30 },
      { label: "Bills outstanding", value: formatInr(money.data.outstanding) },
    );
  }

  const isLoading = overview.isLoading || (canViewPayments && money.isLoading && !money.data);
  const isFetching = overview.isFetching || (canViewPayments && money.isFetching);
  const activeError = overview.error ?? (canViewPayments ? money.error : null);

  function refetchAll() {
    void Promise.all([
      overview.refetch(),
      ...(canViewPayments ? [money.refetch()] : []),
    ]);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Platform Overview</h2>
          <p className="text-xs text-muted-foreground">
            Signed in as <b>{access.role ?? "admin"}</b>. You only see the areas your role allows.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-pill border border-success/25 bg-success-container px-3 text-xs font-medium text-success">
            <span className="size-2 rounded-full bg-success" aria-hidden />
            <span>Live · 15s</span>
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isFetching}
            onClick={refetchAll}
          >
            <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      {activeError && (
        <div
          role="alert"
          className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"
        >
          <span>
            {activeError instanceof Error
              ? activeError.message
              : "Could not load platform overview metrics."}
          </span>
          <Button type="button" size="sm" variant="outline" onClick={refetchAll}>
            Retry
          </Button>
        </div>
      )}

      {isLoading && cards.length === 0 ? (
        <div
          aria-busy="true"
          aria-label="Loading platform overview"
          className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-5"
        >
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 animate-pulse rounded-xl border border-border bg-card p-5"
            />
          ))}
        </div>
      ) : cards.length === 0 && !activeError ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          No overview figures are available for your current role.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4 lg:grid-cols-5">
          {cards.map((c) => (
            <div key={c.label} className="rounded-xl border border-border bg-card p-5">
              <p className="text-xs font-medium text-muted-foreground">{c.label}</p>
              <p className="mt-2 font-display text-2xl font-normal tabular-nums text-foreground">
                {c.value}
              </p>
            </div>
          ))}
          {canViewPayments && money.isLoading && (
            <div className="h-24 animate-pulse rounded-xl border border-border bg-card p-5" />
          )}
        </div>
      )}
    </div>
  );
}
