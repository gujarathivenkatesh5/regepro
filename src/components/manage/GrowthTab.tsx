import { ReviewTrackingPanel } from "./ReviewTrackingPanel";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Info } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Input } from "@/components/ui/input";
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

export function GrowthTab({ businessId }: { businessId: string }) {
  const [range, setRange] = useState("30");
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const start = range === "custom" ? from : new Date(Date.now() - (Number(range) - 1) * 86_400_000).toISOString().slice(0, 10);
  const end = range === "custom" ? to : today;
  const startIso = `${start}T00:00:00Z`;
  const endIso = `${end}T23:59:59Z`;

  const { data, isLoading } = useQuery({
    queryKey: ["growth", businessId, startIso, endIso],
    queryFn: async () => {
      const [events, leads, inbox, drafts, feedback, pages] = await Promise.all([
        supabase.from("growth_events").select("event, source, landing_page_id, created_at").eq("business_id", businessId).gte("created_at", startIso).lte("created_at", endIso).limit(20000),
        supabase.from("leads").select("status, landing_page_id, campaign, created_at").eq("business_id", businessId).gte("created_at", startIso).lte("created_at", endIso).limit(5000),
        supabase.from("review_inbox").select("rating, reply_status, review_date").eq("business_id", businessId).gte("review_date", start).lte("review_date", end).limit(5000),
        supabase.from("review_drafts").select("created_at").eq("business_id", businessId).gte("created_at", startIso).lte("created_at", endIso).limit(5000),
        supabase.from("feedback").select("created_at").eq("business_id", businessId).is("deleted_at", null).is("archived_at", null).gte("created_at", startIso).lte("created_at", endIso).limit(5000),
        supabase.from("landing_pages").select("id, title, slug").eq("business_id", businessId).is("deleted_at", null).is("archived_at", null).neq("status", "archived"),
      ]);
      return { events: events.data ?? [], leads: leads.data ?? [], inbox: inbox.data ?? [], drafts: drafts.data ?? [], feedback: feedback.data ?? [], pages: pages.data ?? [] };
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
      cardViews: c("card_view"),
      leads: leads.length,
      won: leads.filter((l) => l.status === "won").length,
      bookings: leads.filter((l) => l.landing_page_id).length,
      reviews: inbox.length,
      avg: inbox.length ? (inbox.reduce((a, r) => a + r.rating, 0) / inbox.length).toFixed(1) : "–",
      unanswered: inbox.filter((r) => r.reply_status === "unanswered" || r.reply_status === "draft").length,
      posted: inbox.filter((r) => r.reply_status === "posted").length,
      drafts: (data?.drafts ?? []).length,
      feedback: (data?.feedback ?? []).length,
    };
  }, [data]);

  const keys = dayKeys(new Date(startIso), new Date(endIso));
  const series = useMemo(() => {
    const ev = data?.events ?? [];
    const visits = countByDay(ev.filter((e) => e.event === "landing_view" || e.event === "review_page_view").map((e) => e.created_at), keys);
    const clicks = countByDay(ev.filter((e) => ["whatsapp_click", "phone_click", "directions_click", "cta_click"].includes(e.event)).map((e) => e.created_at), keys);
    const leads = countByDay((data?.leads ?? []).map((l) => l.created_at), keys);
    return keys.map((k, i) => ({ day: k.slice(5), visits: visits[i], clicks: clicks[i], leads: leads[i] }));
  }, [data, keys.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const perPage = (data?.pages ?? []).map((p) => {
    const views = (data?.events ?? []).filter((e) => e.event === "landing_view" && e.landing_page_id === p.id).length;
    const leads = (data?.leads ?? []).filter((l) => l.landing_page_id === p.id).length;
    return { ...p, views, leads, rate: conversionRate(views, leads) };
  });
  const sources = new Map<string, number>();
  for (const e of data?.events ?? []) if (e.source && (e.event === "qr_scan" || e.event === "landing_view")) sources.set(e.source, (sources.get(e.source) ?? 0) + 1);

  const leadRate = conversionRate(m.landingViews, m.bookings);
  const fmt = (r: number | null) => (r === null ? "No visits recorded" : `${r}%`);
  const v = (n: number | string) => (isLoading ? "…" : n);

  return (
    <div className="grid gap-4">
      <div className="glass flex flex-wrap items-end gap-3 rounded-2xl p-4">
        <SimpleSelect id="gr-range" label="Period" value={range} onChange={setRange} options={RANGES} className="w-48" />
        {range === "custom" && (
          <>
            <Input type="date" aria-label="From" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-40" />
            <Input type="date" aria-label="To" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </>
        )}
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Info className="size-3.5" /> Counting started when this dashboard was added; earlier visits weren't recorded.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <Stat label="Reviews (inbox)" value={v(m.reviews)} />
        <Stat label="Average rating" value={v(m.avg)} />
        <Stat label="Unanswered" value={v(m.unanswered)} />
        <Stat label="Replies posted" value={v(m.posted)} />
        <Stat label="Review page visits" value={v(m.reviewViews)} />
        <Stat label="Review QR scans" value={v(m.qrScans)} />
        <Stat label="Review drafts" value={v(m.drafts)} />
        <Stat label="Private feedback" value={v(m.feedback)} />
        <Stat label="Landing page visits" value={v(m.landingViews)} />
        <Stat label="Landing page leads" value={v(m.bookings)} />
        <Stat label="Lead conversion" value={isLoading ? "…" : fmt(leadRate)} hint="Leads ÷ landing visits" />
        <Stat label="WhatsApp clicks" value={v(m.whatsapp)} />
        <Stat label="Phone clicks" value={v(m.phone)} />
        <Stat label="Direction clicks" value={v(m.directions)} />
        <Stat label="Business card views" value={v(m.cardViews)} />
        <Stat label="All enquiries" value={v(m.leads)} />
        <Stat label="Won customers" value={v(m.won)} hint={m.leads ? `${conversionRate(m.leads, m.won)}% of enquiries` : undefined} />
      </div>

      <ReviewTrackingPanel key={`${startIso}:${endIso}`} businessId={businessId} since={startIso} until={endIso} />

      <SectionCard title="Visits, clicks and leads per day">
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="day" fontSize={11} stroke="currentColor" minTickGap={16} />
              <YAxis allowDecimals={false} fontSize={11} stroke="currentColor" />
              <Tooltip contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 12 }} />
              <Legend />
              <Line type="monotone" dataKey="visits" name="Visits" stroke="var(--primary)" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="clicks" name="Call/WhatsApp/Directions" stroke="var(--star)" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="leads" name="Leads" stroke="var(--success)" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </SectionCard>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Landing page performance">
          {perPage.length === 0 ? <p className="text-sm text-muted-foreground">No landing pages yet.</p> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Page</th><th>Visits</th><th>Leads</th><th>Conversion</th></tr></thead>
              <tbody>{perPage.map((p) => <tr key={p.id} className="border-t border-border"><td className="py-1.5">{p.title}</td><td>{p.views}</td><td>{p.leads}</td><td>{p.rate === null ? "–" : `${p.rate}%`}</td></tr>)}</tbody>
            </table>
          )}
        </SectionCard>
        <SectionCard title="Campaigns & QR sources">
          {sources.size === 0 ? <p className="text-sm text-muted-foreground">No tracked QR codes or campaign links used in this period.</p> : (
            <ul className="grid gap-1 text-sm">{[...sources.entries()].sort((a, b) => b[1] - a[1]).map(([s, n]) => <li key={s} className="flex justify-between border-b border-border py-1"><span className="font-mono text-xs">{s}</span><span>{n}</span></li>)}</ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}
