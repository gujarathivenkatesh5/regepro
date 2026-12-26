import { Fragment, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getReviewLocationReport } from "@/lib/review-tracking.functions";
import { filterLocationRows, locationTypeLabel, sessionConversion, type LocationFilter } from "@/lib/review-locations";
import { SectionCard, SimpleSelect, Stat } from "./shared";

const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : "2000-01-01T00:00:00Z");
const dayEnd = (d: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : new Date().toISOString());

/** Location-wise review sessions. Owners see their business; without a business it is the Master Admin's global view. */
export function LocationPerformancePanel({ businessId = null }: { businessId?: string | null }) {
  const read = useServerFn(getReviewLocationReport);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [platform, setPlatform] = useState("");
  const [filter, setFilter] = useState<LocationFilter>("all");
  const [only, setOnly] = useState("");
  const [open, setOpen] = useState("");
  const report = useQuery({
    queryKey: ["review-locations-report", businessId, from, to, platform],
    queryFn: () => read({ data: { businessId, since: dayStart(from), until: dayEnd(to), platform } }),
  });
  // Platform choices come from what was actually recorded, so new platforms appear without a code change.
  const [seen, setSeen] = useState<Record<string, string>>({});
  useEffect(() => {
    setSeen({});
  }, [businessId]);
  useEffect(() => {
    const locs = report.data?.locations;
    if (!locs?.length) return;
    setSeen((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const l of locs) {
        for (const p of l.platforms) {
          const label = p.platform_name || p.platform_key;
          if (next[p.platform_key] !== label) {
            next[p.platform_key] = label;
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [report.data]);
  const platformsNow = useMemo(() => {
    const map: Record<string, string> = { ...seen };
    for (const l of report.data?.locations ?? []) for (const p of l.platforms) map[p.platform_key] = p.platform_name || p.platform_key;
    return map;
  }, [report.data, seen]);

  if (report.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading location performance…</p>;
  if (report.isError) return <div role="alert" className="grid gap-2"><p>{report.error.message}</p><Button className="w-fit" variant="tile" onClick={() => void report.refetch()}>Retry location performance</Button></div>;
  const { locations, summary, businesses } = report.data;
  const rows = filterLocationRows(locations, filter, only);
  const pct = (sessions: number, confirmed: number) => { const v = sessionConversion(sessions, confirmed); return v === null ? "—" : `${v}%`; };
  const cols = businessId ? 8 : 9;

  return (
    <SectionCard
      title={businessId ? "Location-wise performance" : "Locations across all businesses"}
      description="Counts are unique review sessions. Opening a platform is an attempt, and a submission is only what the customer reported — neither is a verified published review."
      actions={<Button size="sm" variant="tile" disabled={report.isFetching} onClick={() => void report.refetch()}>Refresh</Button>}
    >
      {!businessId && <div className="mb-4 grid min-w-0 grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-4">
        <Stat label="Business locations" value={summary.total} /><Stat label="Active" value={summary.active} /><Stat label="Inactive" value={summary.inactive} /><Stat label="Service areas" value={summary.service_areas} />
        <Stat label="Hidden from customers" value={summary.hidden} /><Stat label="Businesses using locations" value={summary.businesses_using} />
        <Stat label="Locations with no review link" value={summary.config_errors} hint="Visible to customers but nowhere to post" /><Stat label="Tracking failures" value={summary.tracking_failures} hint="Failed writes, copies or opens in this period" />
      </div>}
      {businessId && summary.config_errors > 0 && <p role="status" className="mb-4 rounded-xl bg-warning/15 p-3 text-sm text-warning">{summary.config_errors} visible location{summary.config_errors === 1 ? " has" : "s have"} no review link of its own and no business link to fall back on.</p>}
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
        <SimpleSelect id="locrep-kind" label="Show" value={filter} onChange={(v) => { setFilter(v as LocationFilter); setOnly(""); }} options={[{ value: "all", label: "All locations" }, { value: "locations", label: "Physical & other locations" }, { value: "service_areas", label: "Service areas" }, { value: "other", label: "Not listed / no location" }]} />
        <SimpleSelect id="locrep-one" label="Location" value={only || "__all__"} onChange={(v) => setOnly(v === "__all__" ? "" : v)} options={[{ value: "__all__", label: "Compare all" }, ...filterLocationRows(locations, filter).map((l) => ({ value: l.key, label: businessId ? l.name : `${l.name} · ${l.business_name}` }))]} />
        <SimpleSelect id="locrep-platform" label="Review platform" value={platform || "__all__"} onChange={(v) => setPlatform(v === "__all__" ? "" : v)} options={[{ value: "__all__", label: "All platforms" }, ...Object.entries(platformsNow).map(([value, label]) => ({ value, label }))]} />
        <div className="grid min-w-0 content-start gap-1.5"><Label htmlFor="locrep-from">From</Label><Input id="locrep-from" type="date" className="w-full min-w-0" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="grid min-w-0 content-start gap-1.5"><Label htmlFor="locrep-to">To</Label><Input id="locrep-to" type="date" className="w-full min-w-0" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
      </div>
      <div className="mt-4 w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-lg border border-border/60">
        <table className="w-full min-w-[780px] tabular-nums text-sm [&_td]:px-3 [&_th]:px-3 [&_th]:whitespace-nowrap">
          <caption className="sr-only">Review sessions by location</caption>
          <thead><tr className="border-b border-border bg-surface-alt/70 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground"><th className="py-2.5">Location</th>{!businessId && <th>Business</th>}<th>Sessions</th><th>Generated</th><th>Copied</th><th>Platform opens</th><th>Reported submitted</th><th>Session conversion</th><th><span className="sr-only">Platforms</span></th></tr></thead>
          <tbody>
            {rows.map((l) => {
              const id = `${l.business_id}:${l.key}`;
              return <Fragment key={id}>
                <tr className="border-t border-border">
                  <td className="py-2"><span className="font-medium">{l.name}</span>{l.removed && <span className="text-muted-foreground"> (removed)</span>}<span className="block text-xs text-muted-foreground">{l.key === "other" || l.key === "none" ? "No listed location" : locationTypeLabel(l.type, l.custom_type)}</span></td>
                  {!businessId && <td>{l.business_name}</td>}
                  <td>{l.sessions}</td><td>{l.generated}</td><td>{l.copied}</td><td>{l.opens}</td><td>{l.confirmed}</td><td>{pct(l.sessions, l.confirmed_sessions)}</td>
                  <td>{l.platforms.length > 0 && <Button size="sm" variant="ghost" aria-expanded={open === id} onClick={() => setOpen(open === id ? "" : id)}>{open === id ? "Hide platforms" : "By platform"}</Button>}</td>
                </tr>
                {open === id && l.platforms.map((p) => (
                  <tr key={`${id}:${p.platform_key}`} className="bg-surface-alt text-muted-foreground">
                    <td className="py-1.5 pl-4" colSpan={businessId ? 1 : 2}>{p.platform_name || p.platform_key}</td><td /><td /><td>{p.copied}</td><td>{p.opens}</td><td>{p.confirmed}</td><td colSpan={cols - (businessId ? 6 : 7)} />
                  </tr>
                ))}
              </Fragment>;
            })}
          </tbody>
        </table>
        {!rows.length && <p className="py-3 text-sm text-muted-foreground">No review sessions recorded for this selection yet.</p>}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">Session conversion = sessions where the customer reported submitting ÷ all sessions for that location. Sessions from before locations were set up appear under “No location recorded”.</p>
      {!businessId && businesses.length > 0 && <div className="mt-4 min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-lg border border-border/60"><table className="w-full min-w-[480px] tabular-nums text-sm [&_td]:px-3 [&_th]:px-3 [&_th]:whitespace-nowrap"><caption className="mb-2 px-3 pt-2 text-left font-semibold">Location use by business</caption><thead><tr className="border-b border-border bg-surface-alt/70 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground"><th className="py-2">Business</th><th>Locations</th><th>Service areas</th><th>Shown to customers</th></tr></thead><tbody>{businesses.map((b) => <tr key={b.business_id} className="border-t border-border"><td className="py-2">{b.business_name}</td><td>{b.locations}</td><td>{b.service_areas}</td><td>{b.visible}</td></tr>)}</tbody></table></div>}
    </SectionCard>
  );
}
