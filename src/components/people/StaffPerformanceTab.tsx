import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { SectionCard, SimpleSelect, Stat, downloadCsv } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { localDateIn } from "@/lib/people-rules";
import { latePercent, PERF_PERIODS, perfRange, rankStaff, teamTotals, type PerfPeriod, type PerfRow } from "@/lib/staff-performance";

function Rating({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  return <span className="inline-flex items-center gap-1 tabular-nums"><Star className="size-3.5 fill-star text-star" />{Number(value).toFixed(1)}</span>;
}

/** Staff scorecard. With `onlyStaffId` it shows just that person's numbers ("My performance"). */
export function StaffPerformanceTab({ businessId, timezone, onlyStaffId }: { businessId: string; timezone: string; onlyStaffId?: string }) {
  const [period, setPeriod] = useState<PerfPeriod>("this_month");
  const range = perfRange(period, localDateIn(timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"));
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["staff-performance", businessId, range.from, range.to],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("staff_performance", { _business_id: businessId, _from: range.from, _to: range.to });
      if (error) throw error;
      return (data ?? []) as PerfRow[];
    },
  });
  const rows = rankStaff((data ?? []).filter((r) => !onlyStaffId || r.staff_id === onlyStaffId));
  const t = teamTotals(rows);
  const mine = !!onlyStaffId;
  const periodPicker = <SimpleSelect id="perf-period" value={period} onChange={(v) => setPeriod(v as PerfPeriod)} options={PERF_PERIODS} />;

  if (isLoading) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  if (error) return (
    <SectionCard title="Staff performance">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-destructive">
        <span>These numbers could not be loaded. Please try again.</span>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
      </div>
    </SectionCard>
  );

  if (mine) {
    const me = rows[0];
    return (
      <div className="space-y-6">
        <SectionCard title="My performance" description={`${range.from} to ${range.to}. Reviews and feedback count when the customer named you.`} actions={periodPicker}>
          {!me ? <p className="text-sm text-muted-foreground">No numbers yet for this period.</p> : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Appreciations" value={me.appreciations} hint={me.appreciation_avg !== null ? `${Number(me.appreciation_avg).toFixed(1)} / 5 average` : undefined} />
              <Stat label="Reviews mentioning me" value={me.review_drafts} hint={me.review_avg !== null ? `${Number(me.review_avg).toFixed(1)} / 5 average` : undefined} />
              <Stat label="Days present" value={me.days_present} hint={me.late_days ? `${me.late_days} late` : "On time"} />
              <Stat label="Private feedback naming me" value={me.feedback_count} />
            </div>
          )}
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionCard title="Staff performance" description={`${range.from} to ${range.to}. Reviews and feedback count when the customer named the person. Late days are only a pointer — check before acting.`}
        actions={<div className="flex flex-wrap items-center gap-2">{periodPicker}
          <Button size="sm" variant="glass" disabled={!rows.length} onClick={() => downloadCsv(`staff-performance-${businessId}-${range.from}.csv`,
            ["Rank", "Name", "Designation", "Appreciations", "Appreciation rating", "Reviews mentioning", "Review rating", "Private feedback", "Feedback rating", "Days present", "Late days", "Flagged days"],
            rows.map((r, i) => [i + 1, r.name, r.designation, r.appreciations, r.appreciation_avg ?? "", r.review_drafts, r.review_avg ?? "", r.feedback_count, r.feedback_avg ?? "", r.days_present, r.late_days, r.flagged_days]))}>Export CSV</Button>
        </div>}>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Appreciations" value={t.appreciations} hint={t.appreciationAvg !== null ? `${t.appreciationAvg} / 5 average` : undefined} />
          <Stat label="Reviews naming staff" value={t.reviewDrafts} hint={t.reviewAvg !== null ? `${t.reviewAvg} / 5 average` : undefined} />
          <Stat label="Private feedback naming staff" value={t.feedback} />
          <Stat label="Days present" value={t.daysPresent} hint={`${t.lateDays} late`} />
        </div>
      </SectionCard>
      <SectionCard title="Leaderboard" description="Most appreciated first, then rating, then review mentions.">
        {rows.length === 0 ? <p className="text-sm text-muted-foreground">Add staff to see their numbers here.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr><th className="py-2 pr-3">#</th><th className="pr-3">Name</th><th className="pr-3">Appreciations</th><th className="pr-3">Reviews</th><th className="pr-3">Feedback</th><th className="pr-3">Present</th><th>Late</th></tr>
              </thead>
              <tbody>
                {rows.map((r, i) => {
                  const late = latePercent(r);
                  return (
                    <tr key={r.staff_id} className="border-t border-border/60">
                      <td className="py-2 pr-3 tabular-nums text-muted-foreground">{i + 1}</td>
                      <td className="pr-3"><span className="font-medium">{r.name}</span>{r.designation && <span className="block text-xs text-muted-foreground">{r.designation}</span>}{r.status !== "active" && <Badge variant="secondary" className="mt-1">{r.status}</Badge>}</td>
                      <td className="pr-3 tabular-nums">{r.appreciations} <Rating value={r.appreciation_avg} /></td>
                      <td className="pr-3 tabular-nums">{r.review_drafts} <Rating value={r.review_avg} /></td>
                      <td className="pr-3 tabular-nums">{r.feedback_count} <Rating value={r.feedback_avg} /></td>
                      <td className="pr-3 tabular-nums">{r.days_present}{r.flagged_days ? <span className="block text-xs text-muted-foreground">{r.flagged_days} to check</span> : null}</td>
                      <td className="tabular-nums">{late === null ? "—" : `${late}%`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
