import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { getReviewTrackingReport } from "@/lib/review-tracking.functions";
import { reviewEventLabel, trackingConversion } from "@/lib/review-tracking";
import { SectionCard, Stat } from "./shared";

/** One SQL-aggregated report for owners and Master Admin; no client-side row ceilings. */
export function ReviewTrackingPanel({ businessId = null, since = "2000-01-01T00:00:00Z", until }: { businessId?: string | null; since?: string; until?: string }) {
  const read = useServerFn(getReviewTrackingReport);
  const [page, setPage] = useState(0);
  const [end] = useState(() => new Date().toISOString());
  const report = useQuery({ queryKey: ["review-tracking", businessId, since, until ?? end, page], queryFn: () => read({ data: { businessId, since, until: until ?? new Date().toISOString(), page } }) });
  if (report.isPending) return <p role="status">Loading review tracking…</p>;
  if (report.isError) return <div role="alert" className="grid gap-2"><p>{report.error.message}</p><Button variant="glass" onClick={() => void report.refetch()}>Retry review tracking</Button></div>;
  const { totals: t, platforms, businesses, history, eventCount } = report.data;
  return <SectionCard title="Review session tracking" description="Copying and opening are not submissions. Confirmation is customer-reported, not independently verified publication." actions={<Button size="sm" variant="glass" disabled={report.isFetching} onClick={() => void report.refetch()}>Refresh tracking</Button>}>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      <Stat label="Review sessions" value={t.sessions} /><Stat label="Generated" value={t.generated} /><Stat label="Copied" value={t.copied} />
      <Stat label="Platform opens (attempts)" value={t.opens} /><Stat label="Customer-reported submissions" value={t.confirmed} /><Stat label="Failed operations" value={t.failed} />
    </div>
    <div className="mt-4 w-full min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[650px] text-sm">
      <caption className="mb-2 text-left font-semibold">Platform-wise performance</caption>
      <thead><tr className="text-left text-muted-foreground"><th>Platform</th><th>Generated</th><th>Copied</th><th>Opens</th><th>Returned</th><th>Reported submitted</th><th>Failed</th><th>Reported conversion</th></tr></thead>
      <tbody>{platforms.map((p) => <tr key={`${p.platform_key}:${p.platform_name}`} className="border-t border-border"><td className="py-2">{p.platform_name || p.platform_key}</td><td>{p.generated}</td><td>{p.copied}</td><td>{p.opens}</td><td>{p.returned}</td><td>{p.confirmed}</td><td>{p.failed}</td><td>{trackingConversion(p.opens, p.confirmed) === null ? "—" : `${trackingConversion(p.opens, p.confirmed)}%`}</td></tr>)}</tbody>
    </table>{!platforms.length && <p className="py-3 text-sm text-muted-foreground">No platform selections recorded yet.</p>}</div>
    <p className="mt-2 text-xs text-muted-foreground">Conversion = customer-reported submissions ÷ open attempts. A review can be shared to several destinations.</p>
    {(t.legacy_opens > 0 || t.legacy_accepted > 0) && <p className="mt-3 text-sm text-muted-foreground">Historical records: {t.legacy_opens} legacy Google open flags; {t.legacy_accepted} accepted texts. These are preserved separately, not counted as copies or submissions.</p>}
    {!businessId && <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[550px] text-sm"><caption className="mb-2 text-left font-semibold">Business-wise performance</caption><thead><tr className="text-left text-muted-foreground"><th>Business</th><th>Sessions</th><th>Generated</th><th>Copied</th><th>Opens</th><th>Reported submitted</th></tr></thead><tbody>{businesses.map((b) => <tr key={b.business_id} className="border-t border-border"><td className="py-2">{b.business_name}</td><td>{b.sessions}</td><td>{b.generated}</td><td>{b.copied}</td><td>{b.opens}</td><td>{b.confirmed}</td></tr>)}</tbody></table></div>}
    <details className="mt-4"><summary className="cursor-pointer font-semibold">Event history ({eventCount})</summary>
      <ul className="mt-2 grid gap-2">{history.map((e) => <li key={e.id} className="rounded-lg border border-border p-2 text-sm"><p>{reviewEventLabel(e.event, e.platform_name)}</p><p className="text-xs text-muted-foreground">{new Date(e.created_at).toLocaleString()} · {e.platform_name || "Session"} · Session {e.session_id}</p></li>)}</ul>
      <div className="mt-3 flex items-center gap-3"><Button size="sm" variant="glass" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous events</Button><span className="text-xs">Page {page + 1}</span><Button size="sm" variant="glass" disabled={(page + 1) * 50 >= eventCount} onClick={() => setPage(page + 1)}>Next events</Button></div>
    </details>
  </SectionCard>;
}