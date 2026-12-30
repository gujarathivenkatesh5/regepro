import { ReviewTrackingPanel } from "./ReviewTrackingPanel";
import { ReadyFollowUpsPanel } from "@/components/crm/ReadyFollowUpsPanel";
import { isDeletedLead } from "@/lib/crm-lead-assistant";
import { readAllPages } from "@/lib/complete-read";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BarChart3,
  Download,
  ExternalLink,
  Info,
  LayoutTemplate,
  MessageCircle,
  QrCode,
  RefreshCw,
  SlidersHorizontal,
  Star,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { supabase } from "@/integrations/supabase/client";
import { conversionRate, countByDay, dayKeys } from "@/lib/growth-rules";
import { SectionCard, SimpleSelect, Stat } from "./shared";

const RANGES = [
  { value: "1", label: "Today" },
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "custom", label: "Custom range" },
];

type WidgetKey = "kpis" | "funnel" | "chart" | "pages" | "sources" | "reviews";
const DEFAULT_WIDGETS: Record<WidgetKey, boolean> = {
  kpis: true,
  funnel: true,
  chart: true,
  pages: true,
  sources: true,
  reviews: true,
};
const WIDGET_LABELS: Record<WidgetKey, string> = {
  kpis: "KPI summary cards",
  funnel: "Conversion funnel",
  chart: "Daily visits/clicks/leads chart",
  pages: "Landing page performance",
  sources: "Campaigns & QR sources",
  reviews: "Review tracking & inbox",
};

function loadWidgets(businessId: string): Record<WidgetKey, boolean> {
  try {
    const raw = localStorage.getItem(`rgp-growth-widgets-${businessId}`);
    if (!raw) return DEFAULT_WIDGETS;
    return { ...DEFAULT_WIDGETS, ...(JSON.parse(raw) as Partial<Record<WidgetKey, boolean>>) };
  } catch {
    return DEFAULT_WIDGETS;
  }
}

function downloadCsv(filename: string, rows: (string | number)[][]) {
  const csv = `\uFEFF${rows
    .map((r) =>
      r
        .map((c) => {
          let v = String(c);
          if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
          return `"${v.replace(/"/g, '""')}"`;
        })
        .join(","),
    )
    .join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function GrowthTab({ businessId }: { businessId: string }) {
  const [range, setRange] = useState("30");
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const [widgets, setWidgets] = useState<Record<WidgetKey, boolean>>(() =>
    typeof window !== "undefined" ? loadWidgets(businessId) : DEFAULT_WIDGETS,
  );
  useEffect(() => {
    if (typeof window !== "undefined") setWidgets(loadWidgets(businessId));
  }, [businessId]);
  const start =
    range === "custom"
      ? from
      : new Date(Date.now() - (Number(range) - 1) * 86_400_000).toISOString().slice(0, 10);
  const end = range === "custom" ? to : today;
  const startIso = `${start}T00:00:00Z`;
  const endIso = `${end}T23:59:59.999Z`;

  function toggleWidget(k: WidgetKey, checked: boolean) {
    setWidgets((prev) => {
      const next = { ...prev, [k]: checked };
      try {
        localStorage.setItem(`rgp-growth-widgets-${businessId}`, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  }

  const { data, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["growth", businessId, startIso, endIso],
    queryFn: async () => {
      const [events, leads, inbox, drafts, feedback, pages] = await Promise.all([
        readAllPages((from, to) =>
          supabase
            .from("growth_events")
            .select("event, source, landing_page_id, created_at")
            .eq("business_id", businessId)
            .gte("created_at", startIso)
            .lte("created_at", endIso)
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          supabase
            .from("leads")
            .select("status, source, landing_page_id, campaign, created_at, custom")
            .eq("business_id", businessId)
            .gte("created_at", startIso)
            .lte("created_at", endIso)
            .order("id")
            .range(from, to),
        ).then((rows) => rows.filter((l) => !isDeletedLead(l))),
        readAllPages((from, to) =>
          supabase
            .from("review_inbox")
            .select("rating, reply_status, review_date")
            .eq("business_id", businessId)
            .gte("review_date", start)
            .lte("review_date", end)
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          supabase
            .from("review_drafts")
            .select("created_at")
            .eq("business_id", businessId)
            .gte("created_at", startIso)
            .lte("created_at", endIso)
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          supabase
            .from("feedback")
            .select("created_at")
            .eq("business_id", businessId)
            .is("deleted_at", null)
            .is("archived_at", null)
            .gte("created_at", startIso)
            .lte("created_at", endIso)
            .order("id")
            .range(from, to),
        ),
        supabase
          .from("landing_pages")
          .select("id, title, slug, status")
          .eq("business_id", businessId)
          .is("deleted_at", null)
          .is("archived_at", null)
          .neq("status", "archived"),
      ]);
      if (pages.error) throw pages.error;
      return {
        events,
        leads,
        inbox,
        drafts,
        feedback,
        pages: pages.data ?? [],
      };
    },
  });

  const m = useMemo(() => {
    const ev = data?.events ?? [];
    const c = (name: string) => ev.filter((e) => e.event === name).length;
    const leads = data?.leads ?? [];
    const inbox = data?.inbox ?? [];
    return {
      reviewViews: c("review_page_view"),
      qrScans: c("qr_scan"),
      landingViews: c("landing_view"),
      whatsapp: c("whatsapp_click"),
      phone: c("phone_click"),
      directions: c("directions_click"),
      ctaClicks: c("cta_click"),
      cardViews: c("card_view"),
      totalVisits: c("review_page_view") + c("landing_view") + c("card_view"),
      totalClicks: c("whatsapp_click") + c("phone_click") + c("directions_click") + c("cta_click"),
      platformOpens: c("review_platform_open") + c("review_selected"),
      qrRequested: c("qr_requested"),
      leads: leads.length,
      won: leads.filter((l) => l.status === "won").length,
      bookings: leads.filter((l) => l.landing_page_id && l.source !== "business_profile").length,
      reviews: inbox.length,
      avg: inbox.length
        ? (inbox.reduce((a, r) => a + r.rating, 0) / inbox.length).toFixed(1)
        : "–",
      unanswered: inbox.filter((r) => r.reply_status === "unanswered" || r.reply_status === "draft")
        .length,
      posted: inbox.filter((r) => r.reply_status === "posted").length,
      drafts: (data?.drafts ?? []).length,
      feedback: (data?.feedback ?? []).length,
    };
  }, [data]);

  const keys = dayKeys(new Date(startIso), new Date(endIso));
  const keysStr = keys.join();
  const series = useMemo(() => {
    const ev = data?.events ?? [];
    const visits = countByDay(
      ev
        .filter(
          (e) =>
            e.event === "landing_view" ||
            e.event === "review_page_view" ||
            e.event === "card_view",
        )
        .map((e) => e.created_at),
      keys,
    );
    const clicks = countByDay(
      ev
        .filter((e) =>
          ["whatsapp_click", "phone_click", "directions_click", "cta_click"].includes(e.event),
        )
        .map((e) => e.created_at),
      keys,
    );
    const leads = countByDay(
      (data?.leads ?? []).map((l) => l.created_at),
      keys,
    );
    return keys.map((k, i) => ({
      day: k.slice(5),
      visits: visits[i],
      clicks: clicks[i],
      leads: leads[i],
    }));
  }, [data, keysStr]); // eslint-disable-line react-hooks/exhaustive-deps

  const perPage = (data?.pages ?? []).map((p) => {
    const views = (data?.events ?? []).filter(
      (e) => e.event === "landing_view" && e.landing_page_id === p.id,
    ).length;
    const leads = (data?.leads ?? []).filter(
      (l) => l.landing_page_id === p.id && l.source !== "business_profile",
    ).length;
    return { ...p, views, leads, rate: conversionRate(views, leads) };
  });

  const sourceRows = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of data?.events ?? []) {
      if (
        e.source &&
        ["qr_scan", "qr_requested", "landing_view", "card_view", "review_page_view"].includes(e.event)
      ) {
        map.set(e.source, (map.get(e.source) ?? 0) + 1);
      }
    }
    return [...map.entries()].sort((a, b) => b[1] - a[1]);
  }, [data]);
  const totalSourceHits = sourceRows.reduce((s, [, n]) => s + n, 0);

  const funnelData = [
    { stage: "Visits", count: m.totalVisits },
    { stage: "Actions", count: m.totalClicks },
    { stage: "Leads", count: m.leads },
    { stage: "Won", count: m.won },
  ];

  const leadRate = conversionRate(m.landingViews, m.bookings);
  const fmt = (r: number | null) => (r === null ? "No visits" : `${r}%`);
  const v = (n: number | string) => (isLoading ? "…" : n);

  function exportReport() {
    downloadCsv(`growth-report-${start}-to-${end}.csv`, [
      ["Day", "Visits", "Action Clicks", "Leads"],
      ...series.map((r) => [r.day, r.visits ?? 0, r.clicks ?? 0, r.leads ?? 0]),
    ]);
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="glass flex flex-wrap items-end justify-between gap-3 rounded-2xl p-4">
        <div className="flex flex-wrap items-end gap-3">
          <SimpleSelect
            id="gr-range"
            label="Period"
            value={range}
            onChange={setRange}
            options={RANGES}
            className="w-44"
          />
          {range === "custom" && (
            <>
              <Input
                type="date"
                aria-label="From"
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
                className="w-40"
              />
              <Input
                type="date"
                aria-label="To"
                value={to}
                min={from}
                max={today}
                onChange={(e) => setTo(e.target.value)}
                className="w-40"
              />
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className="min-h-9">
                <SlidersHorizontal className="size-3.5" /> Customize
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-64 space-y-2" align="end">
              <p className="text-xs font-semibold">Show / hide dashboard widgets</p>
              {(Object.keys(DEFAULT_WIDGETS) as WidgetKey[]).map((k) => (
                <label
                  key={k}
                  className="flex cursor-pointer items-center justify-between text-xs"
                >
                  <span>{WIDGET_LABELS[k]}</span>
                  <Switch
                    className="shrink-0"
                    checked={widgets[k]}
                    onCheckedChange={(checked) => toggleWidget(k, checked)}
                  />
                </label>
              ))}
            </PopoverContent>
          </Popover>
          <Button variant="outline" className="min-h-9" onClick={exportReport}>
            <Download className="size-3.5" /> Export CSV
          </Button>
          <Button
            variant="outline"
            className="min-h-9"
            disabled={isFetching}
            onClick={() => void refetch()}
          >
            <RefreshCw className={isFetching ? "size-3.5 animate-spin" : "size-3.5"} /> Refresh
          </Button>
        </div>
        <p className="flex w-full items-center gap-1.5 text-xs text-muted-foreground">
          <Info className="size-3.5" /> Counting started when this dashboard was added; earlier
          visits weren't recorded.
        </p>
      </div>

      {error && (
        <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-3 text-sm">
          <span>Growth analytics could not be loaded.</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}

      <Tabs defaultValue="overview" className="grid min-w-0 grid-cols-1 gap-4">
        <TabsList className="w-full justify-start sm:w-auto">
          <TabsTrigger value="overview">
            <BarChart3 className="size-3.5" /> Overview
          </TabsTrigger>
          <TabsTrigger value="reviews">
            <Star className="size-3.5" /> Reviews &amp; Reputation
          </TabsTrigger>
          <TabsTrigger value="pages">
            <LayoutTemplate className="size-3.5" /> Landing Pages ({perPage.length})
          </TabsTrigger>
          <TabsTrigger value="sources">
            <QrCode className="size-3.5" /> Campaigns &amp; QR ({sourceRows.length})
          </TabsTrigger>
          <TabsTrigger value="followups">
            <MessageCircle className="size-3.5" /> Ready Follow-Ups
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-0 grid gap-4">
          {widgets.kpis && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
              <Stat label="Total visits" value={v(m.totalVisits)} />
              <Stat label="Action clicks" value={v(m.totalClicks)} />
              <Stat label="All enquiries" value={v(m.leads)} />
              <Stat
                label="Won customers"
                value={v(m.won)}
                hint={m.leads ? `${conversionRate(m.leads, m.won)}% of enquiries` : undefined}
              />
              <Stat label="Reviews (inbox)" value={v(m.reviews)} />
              <Stat label="Average rating" value={v(m.avg)} />
            </div>
          )}

          {widgets.chart && (
            <SectionCard title="Visits, clicks and leads per day">
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="day" fontSize={11} stroke="currentColor" minTickGap={16} />
                    <YAxis allowDecimals={false} fontSize={11} stroke="currentColor" />
                    <Tooltip
                      contentStyle={{
                        background: "var(--popover)",
                        border: "1px solid var(--border)",
                        borderRadius: 12,
                      }}
                    />
                    <Legend />
                    <Line
                      type="monotone"
                      dataKey="visits"
                      name="Visits"
                      stroke="var(--primary)"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="clicks"
                      name="Call/WhatsApp/Directions"
                      stroke="var(--star)"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="leads"
                      name="Leads"
                      stroke="var(--success)"
                      strokeWidth={2}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>
          )}

          {widgets.funnel && (
            <SectionCard
              title="Conversion funnel"
              description="How visitors move from page views to action clicks, enquiries and won customers."
            >
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={funnelData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                    <XAxis dataKey="stage" fontSize={12} stroke="currentColor" />
                    <YAxis allowDecimals={false} fontSize={11} stroke="currentColor" />
                    <Tooltip
                      contentStyle={{
                        background: "var(--popover)",
                        border: "1px solid var(--border)",
                        borderRadius: 12,
                      }}
                    />
                    <Bar dataKey="count" name="Count" fill="var(--primary)" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </SectionCard>
          )}
        </TabsContent>

        <TabsContent value="reviews" className="mt-0 grid gap-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <Stat label="Review page visits" value={v(m.reviewViews)} />
            <Stat label="Review QR scans" value={v(m.qrScans)} />
            <Stat label="Review drafts" value={v(m.drafts)} />
            <Stat label="Private feedback" value={v(m.feedback)} />
            <Stat label="Unanswered" value={v(m.unanswered)} />
            <Stat label="Replies posted" value={v(m.posted)} />
          </div>
          {widgets.reviews && (
            <ReviewTrackingPanel
              key={`${startIso}:${endIso}`}
              businessId={businessId}
              since={startIso}
              until={endIso}
            />
          )}
        </TabsContent>

        <TabsContent value="pages" className="mt-0 grid gap-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <Stat label="Landing visits" value={v(m.landingViews)} />
            <Stat label="Landing leads" value={v(m.bookings)} />
            <Stat
              label="Lead conversion"
              value={isLoading ? "…" : fmt(leadRate)}
              hint="Leads ÷ landing visits"
            />
            <Stat label="WhatsApp clicks" value={v(m.whatsapp)} />
            <Stat label="Phone & directions" value={v(m.phone + m.directions)} />
          </div>
          {widgets.pages && (
            <SectionCard title="Landing page performance">
              {perPage.length === 0 ? (
                <p className="text-sm text-muted-foreground">No landing pages yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[520px] text-sm tabular-nums">
                    <thead className="text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-2 py-1.5">Page</th>
                        <th className="px-2 py-1.5">Status</th>
                        <th className="px-2 py-1.5">Visits</th>
                        <th className="px-2 py-1.5">Leads</th>
                        <th className="px-2 py-1.5">Conversion</th>
                        <th className="px-2 py-1.5 text-right">Open</th>
                      </tr>
                    </thead>
                    <tbody>
                      {perPage.map((p) => (
                        <tr key={p.id} className="border-t border-border">
                          <td className="px-2 py-2 font-medium">{p.title}</td>
                          <td className="px-2 py-2 capitalize text-muted-foreground">{p.status}</td>
                          <td className="px-2 py-2">{p.views}</td>
                          <td className="px-2 py-2">{p.leads}</td>
                          <td className="px-2 py-2">{p.rate === null ? "–" : `${p.rate}%`}</td>
                          <td className="px-2 py-2 text-right">
                            {p.status === "published" ? (
                              <a
                                href={`/p/${businessId}/${p.slug}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                              >
                                Live <ExternalLink className="size-3" />
                              </a>
                            ) : (
                              <span className="text-xs text-muted-foreground">Draft</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          )}
        </TabsContent>

        <TabsContent value="sources" className="mt-0 grid gap-4">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Tracked QR scans" value={v(m.qrScans)} />
            <Stat label="Business card views" value={v(m.cardViews)} />
            <Stat label="WhatsApp clicks" value={v(m.whatsapp)} />
            <Stat label="Direction clicks" value={v(m.directions)} />
          </div>
          {widgets.sources && (
            <SectionCard
              title="Campaigns & QR sources"
              actions={
                sourceRows.length > 0 ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      downloadCsv(`sources-${start}-to-${end}.csv`, [
                        ["Source", "Visits/Scans", "Share %"],
                        ...sourceRows.map(([s, n]) => [
                          s,
                          n,
                          totalSourceHits ? Math.round((n / totalSourceHits) * 100) : 0,
                        ]),
                      ])
                    }
                  >
                    <Download className="size-3.5" /> CSV
                  </Button>
                ) : undefined
              }
            >
              {sourceRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No tracked QR codes or campaign links used in this period.
                </p>
              ) : (
                <ul className="grid gap-2.5 text-sm">
                  {sourceRows.map(([s, n]) => {
                    const pct = totalSourceHits ? Math.round((n / totalSourceHits) * 100) : 0;
                    return (
                      <li key={s} className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs">{s}</span>
                          <span className="text-xs text-muted-foreground">
                            <strong className="text-foreground">{n}</strong> ({pct}%)
                          </span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-muted">
                          <div
                            className="h-full rounded-full bg-primary"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </SectionCard>
          )}
        </TabsContent>

        <TabsContent value="followups" className="mt-0 grid gap-4">
          <ReadyFollowUpsPanel key={businessId} businessId={businessId} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
