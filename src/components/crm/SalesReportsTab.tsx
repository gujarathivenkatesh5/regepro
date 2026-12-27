import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { downloadCsv, SectionCard, Stat } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/complete-read";
import type { PermissionSet } from "@/lib/people-rules";
import { conversionRate, formatMoney, groupLeads, isOpen, lastMonths, pipelineValue, sourceLabel, stageProbability, targetProgress, wonByMonth, type GroupRow } from "@/lib/crm-rules";
import { AiPanel } from "./AiPanel";
import { crmAccess, teamName, useCrmRefs } from "./useCrmRefs";

export function SalesReportsTab({ businessId, perms }: { businessId: string; perms: PermissionSet }) {
  const qc = useQueryClient();
  const acc = crmAccess(perms);
  const refs = useCrmRefs(businessId);
  const months = lastMonths(6);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["sales-report", businessId],
    queryFn: async () => {
      const [leads, targets] = await Promise.all([
        readAllPages((from, to) =>
          supabase
            .from("leads")
            .select("id, status, value, source, created_at, won_at, expected_close, assigned_staff_id, branch_id, lost_reason")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        supabase.from("sales_targets").select("*").eq("business_id", businessId).in("month", months),
      ]);
      if (targets.error) throw targets.error;
      return { leads: leads.map((l) => ({ ...l, value: Number(l.value) })), targets: targets.data ?? [] };
    },
  });
  const [edit, setEdit] = useState<Record<string, string>>({});
  if (error || refs.error) return (
    <div role="alert" className="alert-clear-destructive flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load sales reports."}</span>
      <Button size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !data || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const { team, branches, currency } = refs.data;
  const leads = data.leads;
  const won = wonByMonth(leads, months);
  const maxWon = Math.max(1, ...Object.values(won));
  const pv = pipelineValue(leads);
  const thisMonth = months[months.length - 1]!;
  const forecastMonths = lastMonths(3, new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 2, 1)));
  const forecast = forecastMonths.map((m) => ({ m, v: leads.filter((l) => isOpen(l.status) && l.expected_close?.slice(0, 7) === m).reduce((a, l) => a + l.value * stageProbability(l.status), 0) }));
  const lost: Record<string, number> = {};
  for (const l of leads.filter((x) => x.status === "lost")) lost[l.lost_reason || "Not given"] = (lost[l.lost_reason || "Not given"] ?? 0) + 1;
  const target = (staffId: string | null) => Number(data.targets.find((t) => t.staff_id === staffId && t.month === thisMonth)?.amount ?? 0);
  const wonBy = (staffId: string | null) => leads.filter((l) => l.status === "won" && l.won_at?.slice(0, 7) === thisMonth && (staffId === null || l.assigned_staff_id === staffId)).reduce((a, l) => a + l.value, 0);

  async function saveTarget(staffId: string | null) {
    const k = staffId ?? "business";
    const raw = (edit[k] ?? "").trim();
    const amount = Number(raw);
    if (!raw || !Number.isFinite(amount) || amount < 0) {
      toast.error("Enter a valid non-negative target amount");
      return;
    }
    const existing = data!.targets.find((t) => t.staff_id === staffId && t.month === thisMonth);
    const res = existing
      ? await supabase.from("sales_targets").update({ amount }).eq("id", existing.id).eq("business_id", businessId)
      : await supabase.from("sales_targets").insert({ business_id: businessId, staff_id: staffId, month: thisMonth, amount });
    if (res.error) toast.error(res.error.message);
    else {
      toast.success("Target saved");
      setEdit((prev) => {
        const next = { ...prev };
        delete next[k];
        return next;
      });
      void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
    }
  }

  const table = (title: string, rows: GroupRow[], label: (k: string) => string) => (
    <SectionCard title={title} actions={<Button size="sm" variant="ghost" onClick={() => downloadCsv(`${title.toLowerCase().replace(/\W+/g, "-")}.csv`, ["Group", "Leads", "Won", "Lost", "Won value", "Conversion %"], rows.map((r) => [label(r.key), r.leads, r.won, r.lost, r.wonValue, r.conversion]))}><Download /> CSV</Button>}>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No data yet.</p> : (
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[460px] text-sm tabular-nums">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1.5">Group</th><th>Leads</th><th>Won</th><th>Lost</th><th>Won value</th><th>Conversion</th></tr></thead>
          <tbody className="divide-y divide-border">{rows.map((r) => <tr key={r.key}><td className="py-1.5">{label(r.key)}</td><td>{r.leads}</td><td>{r.won}</td><td>{r.lost}</td><td>{formatMoney(r.wonValue, currency)}</td><td>{r.conversion}%</td></tr>)}</tbody>
        </table></div>
      )}
    </SectionCard>
  );

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Conversion" value={`${conversionRate(leads)}%`} hint="Won of closed leads" />
        <Stat label="Won this month" value={formatMoney(won[thisMonth] ?? 0, currency)} />
        <Stat label="Open pipeline" value={formatMoney(pv.open, currency)} />
        <Stat label="Weighted forecast" value={formatMoney(pv.weighted, currency)} hint="Value × stage probability" />
      </div>
      <SectionCard title="Revenue won (last 6 months)" description="Based on the deal value of leads marked as won.">
        <div className="flex h-44 items-end gap-3">
          {months.map((m) => (
            <div key={m} className="flex flex-1 flex-col items-center gap-1">
              <span className="text-xs text-muted-foreground">{formatMoney(won[m] ?? 0, currency)}</span>
              <div className="w-full rounded-t-md bg-primary/80" style={{ height: `${Math.max(2, ((won[m] ?? 0) / maxWon) * 120)}px` }} />
              <span className="text-xs">{m}</span>
            </div>
          ))}
        </div>
      </SectionCard>
      <div className="grid gap-4 lg:grid-cols-2">
        {table("By source", groupLeads(leads, (l) => l.source), sourceLabel)}
        {table("By team member", groupLeads(leads, (l) => l.assigned_staff_id ?? ""), (k) => teamName(team, k || null))}
        {branches.length > 0 && table("By branch", groupLeads(leads, (l) => l.branch_id ?? ""), (k) => branches.find((b) => b.id === k)?.name ?? "No branch")}
        <SectionCard title="Lost reasons">
          {Object.keys(lost).length === 0 ? <p className="text-sm text-muted-foreground">No lost leads.</p> : (
            <ul className="grid gap-1 text-sm">{Object.entries(lost).sort((a, b) => b[1] - a[1]).map(([k, v]) => <li key={k} className="flex justify-between"><span>{k}</span><span className="text-muted-foreground">{v}</span></li>)}</ul>
          )}
        </SectionCard>
        <SectionCard title="Forecast by expected close" description="Open leads with an expected close date, weighted by stage.">
          <ul className="grid gap-1 text-sm">{forecast.map((f) => <li key={f.m} className="flex justify-between"><span>{f.m}</span><span>{formatMoney(Math.round(f.v * 100) / 100, currency)}</span></li>)}</ul>
        </SectionCard>
      </div>
      <SectionCard title={`Targets for ${thisMonth}`} description={acc.manage ? "Set a monthly target for the business and for each person." : "Monthly targets set by your manager."}>
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[460px] text-sm tabular-nums">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1.5">Who</th><th>Won</th><th>Target</th><th>Progress</th>{acc.manage && <th />}</tr></thead>
          <tbody className="divide-y divide-border">
            {[{ id: null as string | null, full_name: "Whole business" }, ...team.filter((t) => t.can_own)].map((t) => {
              const k = t.id ?? "business";
              return (
                <tr key={k}>
                  <td className="py-1.5">{t.full_name}</td>
                  <td>{formatMoney(wonBy(t.id), currency)}</td>
                  <td>{acc.manage ? <Input aria-label={`Target for ${t.full_name}`} className="h-8 w-32" inputMode="decimal" value={edit[k] ?? String(target(t.id) || "")} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /> : formatMoney(target(t.id), currency)}</td>
                  <td>{target(t.id) ? `${targetProgress(wonBy(t.id), target(t.id))}%` : "—"}</td>
                  {acc.manage && <td><Button size="sm" variant="ghost" disabled={edit[k] === undefined} onClick={() => saveTarget(t.id)}>Save</Button></td>}
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </SectionCard>
      <AiPanel businessId={businessId} scope="business" />
    </div>
  );
}
