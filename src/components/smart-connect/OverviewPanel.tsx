import { useState } from "react";
import { z } from "zod";
import {
  Activity,
  AlertTriangle,
  Building2,
  Cpu,
  Eye,
  Package,
  QrCode,
  Radio,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isLowStock, SMART_STATUS_LABELS, type SmartStatus } from "@/lib/smart-connect";
import { useScBusinesses, useScProducts } from "./data";

/** Platform-wide numbers from recorded data only: NFC figures are visits to the stored link, not physical taps. */
export function OverviewPanel() {
  const [live, setLive] = useState(true);
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["sc", "overview"],
    refetchInterval: live ? 10_000 : false,
    queryFn: async () => {
      const result = await supabase.rpc("smart_connect_overview", { _since: since });
      if (result.error) throw result.error;
      return z
        .object({
          byStatus: z.record(z.string(), z.number()),
          qrCodes: z.number(),
          removed: z.number(),
          archived: z.number(),
          deleted: z.number(),
          retired: z.number(),
          chips: z.number(),
          encoded: z.number(),
          failures: z.number(),
          sum: z.object({ qrVisits: z.number(), nfcVisits: z.number(), unresolved: z.number() }),
          openOrders: z.number(),
          sales: z.number(),
          top: z.array(
            z.object({
              c: z.object({ id: z.string(), code: z.string(), business_id: z.string().nullable() }),
              n: z.number(),
            }),
          ),
          perBusiness: z.array(z.object({ business_id: z.string(), count: z.number() })),
        })
        .parse(result.data);
    },
  });
  const productQuery = useScProducts();
  const businessQuery = useScBusinesses();
  const products = productQuery.data ?? [];
  const businesses = businessQuery.data ?? [];
  if (error || productQuery.error || businessQuery.error)
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-5"
      >
        <p className="text-sm font-medium text-destructive">
          Smart Connect totals could not be loaded.
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            void refetch();
            void productQuery.refetch();
            void businessQuery.refetch();
          }}
        >
          <RefreshCw className="size-3.5" /> Retry
        </Button>
      </div>
    );
  if (isLoading || productQuery.isLoading || businessQuery.isLoading || !data)
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl border border-border bg-muted/40" />
        ))}
      </div>
    );

  const byStatus = (status: SmartStatus) => data.byStatus[status] ?? 0;
  const { sum, top, openOrders, sales } = data;
  const bizName = (id: string | null) =>
    businesses.find((b) => b.id === id)?.name ?? (id ? `#${id}` : "Unassigned");
  const perBusiness = data.perBusiness;
  const activePct = data.qrCodes > 0 ? Math.round((byStatus("active") / data.qrCodes) * 100) : 0;
  const encodedPct = data.chips > 0 ? Math.round((data.encoded / data.chips) * 100) : 0;
  const issuesCount =
    byStatus("disabled") + byStatus("lost") + byStatus("damaged") + byStatus("replaced");
  const totalVisits = sum.qrVisits + sum.nfcVisits;
  const low = products.filter((p) => p.is_active && isLowStock(p));

  const heroStats = [
    {
      label: "Active QR codes",
      value: byStatus("active"),
      sub: `${data.qrCodes} in operation · ${activePct}% live`,
      icon: QrCode,
      tone: "text-primary bg-primary/10 border-primary/25",
    },
    {
      label: "Visits (30 days)",
      value: totalVisits,
      sub: `${sum.qrVisits} QR · ${sum.nfcVisits} NFC links`,
      icon: TrendingUp,
      tone: "text-success bg-success/10 border-success/25",
    },
    {
      label: "NFC chips encoded",
      value: `${data.encoded} / ${data.chips}`,
      sub: `${encodedPct}% ready · ${data.failures} failures`,
      icon: Cpu,
      tone: "text-info bg-info/10 border-info/25",
    },
    {
      label: "Open orders",
      value: openOrders,
      sub: `₹${sales.toLocaleString("en-IN")} recorded sales`,
      icon: ShoppingBag,
      tone: "text-warning bg-warning/10 border-warning/25",
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Live Smart Connect operations across QR &amp; NFC activations.</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" size="sm" variant={live ? "secondary" : "outline"} aria-pressed={live} onClick={() => setLive((v) => !v)}>
            <Radio className={`size-3.5 ${live ? "animate-pulse text-success" : "text-muted-foreground"}`} />
            {live ? "Live · 10s" : "Paused"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isFetching || productQuery.isFetching || businessQuery.isFetching}
            onClick={() => {
              void refetch();
              void productQuery.refetch();
              void businessQuery.refetch();
            }}
          >
            <RefreshCw className={`size-3.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>
      {/* Hero KPI Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {heroStats.map((s) => {
          const Icon = s.icon;
          return (
            <Card key={s.label} className="overflow-hidden border-border shadow-sm">
              <CardContent className="flex items-start justify-between gap-3 p-5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
                  <p className="mt-1.5 font-display text-2xl font-bold tabular-nums tracking-tight sm:text-3xl">
                    {s.value}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{s.sub}</p>
                </div>
                <span
                  className={`flex size-10 shrink-0 items-center justify-center rounded-xl border ${s.tone}`}
                >
                  <Icon className="size-5" />
                </span>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Grouped Operational Health */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="border-border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <QrCode className="size-4 text-primary" /> QR inventory health
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-muted-foreground">Active share</span>
                <span className="font-semibold tabular-nums">{activePct}%</span>
              </div>
              <Progress value={activePct} className="h-2" />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <MetricRow label="Inactive" value={byStatus("inactive")} />
              <MetricRow label="Issues / lost" value={issuesCount} warn={issuesCount > 0} />
              <MetricRow label="Archived" value={data.archived} />
              <MetricRow label="Deleted" value={data.deleted} />
              <MetricRow label="Retired" value={data.retired} />
              <MetricRow label="In operation" value={data.qrCodes} />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Cpu className="size-4 text-info" /> NFC chip readiness
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-muted-foreground">Encoding progress</span>
                <span className="font-semibold tabular-nums">{encodedPct}%</span>
              </div>
              <Progress value={encodedPct} className="h-2" />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <MetricRow label="Total chips" value={data.chips} />
              <MetricRow label="Encoded" value={data.encoded} />
              <MetricRow label="Unencoded" value={data.chips - data.encoded} />
              <MetricRow label="Failures" value={data.failures} warn={data.failures > 0} />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Activity className="size-4 text-success" /> 30-day engagement
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-xs">
            <MetricRow label="QR link visits" value={sum.qrVisits} />
            <MetricRow label="NFC link visits" value={sum.nfcVisits} />
            <MetricRow
              label="Inactive code opens"
              value={sum.unresolved}
              warn={sum.unresolved > 0}
            />
            <p className="rounded-lg bg-muted/50 p-2.5 leading-relaxed text-[11px] text-muted-foreground">
              Visits are counted only when someone opens a code&apos;s link. NFC chips themselves do
              not report physical taps.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Operational Insights */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="border-border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Eye className="size-4 text-primary" /> Most visited codes (30d)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {top.length === 0 ? (
              <p className="text-xs text-muted-foreground">No visits recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border/60 text-sm">
                {top.map(({ c, n }) => (
                  <li key={c?.id} className="flex min-w-0 items-center justify-between gap-2 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono text-xs font-semibold">{c?.code}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {bizName(c?.business_id ?? null)}
                      </p>
                    </div>
                    <Badge variant="secondary" className="shrink-0 tabular-nums">
                      {n}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Building2 className="size-4 text-primary" /> Codes per business
            </CardTitle>
          </CardHeader>
          <CardContent>
            {perBusiness.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nothing assigned yet.</p>
            ) : (
              <ul className="divide-y divide-border/60 text-sm">
                {perBusiness.map(({ business_id: id, count: n }) => (
                  <li key={id} className="flex min-w-0 items-center justify-between gap-2 py-2">
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">{bizName(id)}</span>
                    <Badge variant="outline" className="shrink-0 tabular-nums">
                      {n}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              {low.length > 0 ? (
                <AlertTriangle className="size-4 text-destructive" />
              ) : (
                <Package className="size-4 text-success" />
              )}
              Low stock alerts
            </CardTitle>
          </CardHeader>
          <CardContent>
            {low.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                All active products are above their alert threshold.
              </p>
            ) : (
              <ul className="divide-y divide-border/60 text-sm">
                {low.map((p) => (
                  <li key={p.id} className="flex min-w-0 items-center justify-between gap-2 py-2">
                    <span className="min-w-0 flex-1 truncate text-xs font-medium">{p.name}</span>
                    <Badge variant="destructive" className="shrink-0 tabular-nums">
                      {p.stock_on_hand} left
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Status Breakdown Pills */}
      <Card className="border-border shadow-sm">
        <CardContent className="flex flex-wrap items-center gap-2 p-4">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Status breakdown
          </span>
          {(Object.keys(SMART_STATUS_LABELS) as SmartStatus[]).map((s) => (
            <Badge key={s} variant="outline" className="gap-1.5 px-2.5 py-1 text-xs font-normal">
              <span className="text-muted-foreground">{SMART_STATUS_LABELS[s]}</span>
              <span className="font-semibold tabular-nums text-foreground">{byStatus(s)}</span>
            </Badge>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function MetricRow({ label, value, warn = false }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="flex items-center justify-between rounded-lg border border-border/70 bg-muted/30 px-2.5 py-2">
      <span className="text-muted-foreground">{label}</span>
      <span className={`font-semibold tabular-nums ${warn ? "text-destructive" : "text-foreground"}`}>
        {value}
      </span>
    </div>
  );
}
