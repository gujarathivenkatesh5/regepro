import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { downloadCsv, SectionCard, Stat } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { isDeletedLead } from "@/lib/crm-lead-assistant";
import { listCrmLeadsBoard } from "@/lib/crm-leads.functions";
import { readAllPages } from "@/lib/complete-read";
import type { Tables } from "@/integrations/supabase/types";
import type { PermissionSet } from "@/lib/people-rules";
import {
  conversionRate,
  formatMoney,
  groupLeads,
  isOpen,
  lastMonths,
  localDateYmd,
  parseStrictDecimal,
  pipelineValue,
  roundMoney,
  sourceLabel,
  stageProbability,
  targetProgress,
  wonByMonth,
  type GroupRow,
} from "@/lib/crm-rules";
import { AiPanel } from "./AiPanel";
import { crmAccess, teamName, useCrmRefs } from "./useCrmRefs";

const MAX_TARGET = 1e12;

export function SalesReportsTab({
  businessId,
  perms,
  myStaffId = null,
}: {
  businessId: string;
  perms: PermissionSet;
  myStaffId?: string | null;
}) {
  const qc = useQueryClient();
  const acc = crmAccess(perms);
  const refs = useCrmRefs(businessId);
  const boardFn = useServerFn(listCrmLeadsBoard);
  const timezone = refs.data?.timezone;
  const now = new Date();
  const months = lastMonths(6, now, timezone);
  const monthsKey = months.join(",");
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["sales-report", businessId, monthsKey],
    queryFn: async () => {
      const [leadsResult, targetsResult] = await Promise.all([
        (async () => {
          if (acc.reports && !acc.seeAll) {
            try {
              return await readAllPages<Tables<"leads">>((from, to) =>
                supabase
                  .from("leads")
                  .select("*")
                  .eq("business_id", businessId)
                  .order("id")
                  .range(from, to),
              );
            } catch {
              const res = await boardFn({ data: { businessId } });
              return res.leads;
            }
          }
          const res = await boardFn({ data: { businessId } });
          return res.leads;
        })(),
        (async (): Promise<{ targets: Tables<"sales_targets">[]; restricted: boolean }> => {
          try {
            const rows = await readAllPages<Tables<"sales_targets">>((from, to) =>
              supabase
                .from("sales_targets")
                .select("*")
                .eq("business_id", businessId)
                .in("month", months)
                .order("id")
                .range(from, to),
            );
            return { targets: rows, restricted: false };
          } catch (err) {
            if (!acc.reports) return { targets: [], restricted: true };
            throw err;
          }
        })(),
      ]);
      return {
        leads: leadsResult.filter((l) => !isDeletedLead(l)).map((l) => ({ ...l, value: Number(l.value) })),
        targets: targetsResult.targets,
        targetsRestricted: targetsResult.restricted,
      };
    },
  });
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [savingKeys, setSavingKeys] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    setEdit({});
    setSavingKeys(new Set());
  }, [businessId]);

  if (error || refs.error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load sales reports."}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !data || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const { team, branches, currency } = refs.data;
  const leads = data.leads;
  const won = wonByMonth(leads, months);
  const maxWon = Math.max(1, ...Object.values(won));
  const pv = pipelineValue(leads);
  const thisMonth = months[months.length - 1]!;
  const periodTag = `${months[0]}_to_${thisMonth}`;
  const [tmYear, tmMonth] = localDateYmd(now, timezone).split("-").map(Number);
  const forecastBase = new Date(Date.UTC(tmYear || now.getFullYear(), (tmMonth || now.getMonth() + 1) - 1 + 2, 1));
  const forecastMonths = lastMonths(3, forecastBase, "UTC");
  const forecastTag = `${forecastMonths[0]}_to_${forecastMonths[forecastMonths.length - 1]}`;
  const forecast = forecastMonths.map((m) => ({
    m,
    v: roundMoney(
      leads
        .filter((l) => isOpen(l.status) && l.expected_close?.slice(0, 7) === m)
        .reduce((a, l) => a + l.value * stageProbability(l.status), 0),
    ),
  }));
  const lost: Record<string, number> = {};
  for (const l of leads.filter((x) => x.status === "lost")) {
    const key = l.lost_reason || "Not given";
    lost[key] = (lost[key] ?? 0) + 1;
  }
  const lostRows = Object.entries(lost).sort((a, b) => b[1] - a[1]);
  const findTarget = (staffId: string | null) =>
    data.targets.find((t) => t.staff_id === staffId && t.month === thisMonth);
  const target = (staffId: string | null) => Number(findTarget(staffId)?.amount ?? 0);
  const wonBy = (staffId: string | null) =>
    roundMoney(
      leads
        .filter((l) => l.status === "won" && l.won_at?.slice(0, 7) === thisMonth && (staffId === null || l.assigned_staff_id === staffId))
        .reduce((a, l) => a + l.value, 0),
    );

  async function saveTarget(staffId: string | null) {
    const k = staffId ?? "business";
    if (savingKeys.has(k)) return;
    if (!perms.all && myStaffId && staffId === myStaffId) {
      toast.error("You cannot edit your own sales target.");
      return;
    }
    const raw = (edit[k] ?? "").trim();
    const amount = parseStrictDecimal(raw);
    if (amount === null || amount < 0 || amount >= MAX_TARGET) {
      toast.error("Enter a valid non-negative target amount below 1 trillion");
      return;
    }
    const existing = findTarget(staffId);
    setSavingKeys((prev) => new Set(prev).add(k));
    try {
      const res = existing
        ? await supabase.from("sales_targets").update({ amount }).eq("id", existing.id).eq("business_id", businessId).select("id")
        : await supabase.from("sales_targets").insert({ business_id: businessId, staff_id: staffId, month: thisMonth, amount }).select("id");
      if (res.error) {
        toast.error(res.error.message);
      } else if (!res.data?.length) {
        toast.error("Target could not be updated or you no longer have access.");
      } else {
        toast.success("Target saved");
        setEdit((prev) => {
          const next = { ...prev };
          delete next[k];
          return next;
        });
        void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
        void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
        void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
        void qc.invalidateQueries({ queryKey: ["leads", businessId] });
      }
    } finally {
      setSavingKeys((prev) => {
        const next = new Set(prev);
        next.delete(k);
        return next;
      });
    }
  }

  async function clearTarget(staffId: string | null) {
    const k = staffId ?? "business";
    const existing = findTarget(staffId);
    if (!existing || savingKeys.has(k)) return;
    if (!perms.all && myStaffId && staffId === myStaffId) {
      toast.error("You cannot delete your own sales target.");
      return;
    }
    setSavingKeys((prev) => new Set(prev).add(k));
    try {
      const res = await supabase
        .from("sales_targets")
        .delete()
        .eq("id", existing.id)
        .eq("business_id", businessId)
        .select("id");
      if (res.error) {
        toast.error(res.error.message);
      } else if (!res.data?.length) {
        toast.error("This target was already removed or you no longer have access.");
      } else {
        toast.success("Target cleared");
        setEdit((prev) => {
          const next = { ...prev };
          delete next[k];
          return next;
        });
        void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
        void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
        void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
        void qc.invalidateQueries({ queryKey: ["leads", businessId] });
      }
    } finally {
      setSavingKeys((prev) => {
        const next = new Set(prev);
        next.delete(k);
        return next;
      });
    }
  }

  const table = (title: string, rows: GroupRow[], label: (k: string) => string) => (
    <SectionCard
      title={title}
      actions={
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={!rows.length}
          onClick={() =>
            downloadCsv(
              `${title.toLowerCase().replace(/\W+/g, "-")}_${periodTag}.csv`,
              ["Period", "Group", "Leads", "Won", "Lost", `Won value (${currency})`, "Conversion %"],
              rows.map((r) => [thisMonth, label(r.key), r.leads, r.won, r.lost, r.wonValue, r.conversion]),
            )
          }
        >
          <Download /> CSV
        </Button>
      }
    >
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No data yet.</p> : (
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[460px] text-sm tabular-nums">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1.5">Group</th><th>Leads</th><th>Won</th><th>Lost</th><th>Won value</th><th>Conversion</th></tr></thead>
          <tbody className="divide-y divide-border">{rows.map((r) => <tr key={r.key}><td className="py-1.5">{label(r.key)}</td><td>{r.leads}</td><td>{r.won}</td><td>{r.lost}</td><td>{formatMoney(r.wonValue, currency)}</td><td>{r.conversion}%</td></tr>)}</tbody>
        </table></div>
      )}
    </SectionCard>
  );

  const chartSummary = months.map((m) => `${m}: ${formatMoney(won[m] ?? 0, currency)}`).join(", ");

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Conversion" value={`${conversionRate(leads)}%`} hint="Won of closed leads" />
        <Stat label="Won this month" value={formatMoney(won[thisMonth] ?? 0, currency)} />
        <Stat label="Open pipeline" value={formatMoney(pv.open, currency)} />
        <Stat label="Weighted forecast" value={formatMoney(pv.weighted, currency)} hint="Value × stage probability" />
      </div>
      <SectionCard title="Revenue won (last 6 months)" description="Based on the deal value of leads marked as won.">
        <div className="min-w-0 max-w-full overflow-x-auto pb-1">
          <div
            role="img"
            aria-label={`Revenue won for last 6 months: ${chartSummary}`}
            className="flex h-44 min-w-[480px] items-end gap-3"
          >
            {months.map((m) => (
              <div key={m} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                <span className="w-full truncate text-center text-xs tabular-nums text-muted-foreground" title={formatMoney(won[m] ?? 0, currency)}>
                  {formatMoney(won[m] ?? 0, currency)}
                </span>
                <div className="w-full rounded-t-md bg-primary/80" style={{ height: `${Math.max(2, ((won[m] ?? 0) / maxWon) * 120)}px` }} />
                <span className="truncate text-xs">{m}</span>
              </div>
            ))}
          </div>
        </div>
      </SectionCard>
      <div className="grid gap-4 lg:grid-cols-2">
        {table("By source", groupLeads(leads, (l) => l.source), sourceLabel)}
        {table("By team member", groupLeads(leads, (l) => l.assigned_staff_id ?? ""), (k) => teamName(team, k || null))}
        {branches.length > 0 && table("By branch", groupLeads(leads, (l) => l.branch_id ?? ""), (k) => branches.find((b) => b.id === k)?.name ?? "No branch")}
        <SectionCard
          title="Lost reasons"
          actions={
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!lostRows.length}
              onClick={() =>
                downloadCsv(
                  `lost-reasons_${periodTag}.csv`,
                  ["Period", "Reason", "Lost leads"],
                  lostRows.map(([reason, count]) => [thisMonth, reason, count]),
                )
              }
            >
              <Download /> CSV
            </Button>
          }
        >
          {lostRows.length === 0 ? <p className="text-sm text-muted-foreground">No lost leads.</p> : (
            <ul className="grid gap-1 text-sm">{lostRows.map(([k, v]) => <li key={k} className="flex justify-between gap-2"><span className="min-w-0 truncate">{k}</span><span className="tabular-nums text-muted-foreground">{v}</span></li>)}</ul>
          )}
        </SectionCard>
        <SectionCard
          title="Forecast by expected close"
          description="Open leads with an expected close date, weighted by stage."
          actions={
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!forecast.some((f) => f.v > 0)}
              onClick={() =>
                downloadCsv(
                  `forecast_${forecastTag}.csv`,
                  ["Month", `Weighted forecast (${currency})`],
                  forecast.map((f) => [f.m, f.v]),
                )
              }
            >
              <Download /> CSV
            </Button>
          }
        >
          <ul className="grid gap-1 text-sm tabular-nums">{forecast.map((f) => <li key={f.m} className="flex justify-between gap-2"><span>{f.m}</span><span>{formatMoney(f.v, currency)}</span></li>)}</ul>
        </SectionCard>
      </div>
      <SectionCard
        title={`Targets for ${thisMonth}`}
        description={
          data.targetsRestricted
            ? "Team targets are visible to users with Sales reports permission."
            : acc.manage
              ? "Set a monthly target for the business and for each person."
              : "Monthly targets set by your manager."
        }
      >
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain"><table className="w-full min-w-[520px] text-sm tabular-nums">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1.5">Who</th><th>Won</th><th>Target</th><th>Progress</th>{acc.manage && <th className="text-right">Actions</th>}</tr></thead>
          <tbody className="divide-y divide-border">
            {[{ id: null as string | null, full_name: "Whole business" }, ...team.filter((t) => t.can_own)].map((t) => {
              const k = t.id ?? "business";
              const existing = findTarget(t.id);
              const isSelfLocked = !perms.all && !!myStaffId && t.id === myStaffId;
              const rowBusy = savingKeys.has(k);
              return (
                <tr key={k}>
                  <td className="py-1.5">{t.full_name}</td>
                  <td>{formatMoney(wonBy(t.id), currency)}</td>
                  <td>
                    {acc.manage ? (
                      <div className="flex items-center gap-2">
                        <Input
                          aria-label={`Target for ${t.full_name}`}
                          className="h-8 w-32"
                          inputMode="decimal"
                          disabled={rowBusy || isSelfLocked}
                          title={isSelfLocked ? "Only the business owner can change your target" : undefined}
                          value={edit[k] ?? String(target(t.id) || "")}
                          onChange={(e) => setEdit({ ...edit, [k]: e.target.value })}
                        />
                        {isSelfLocked && <span className="text-[11px] text-muted-foreground">Owner only</span>}
                      </div>
                    ) : (
                      formatMoney(target(t.id), currency)
                    )}
                  </td>
                  <td>{target(t.id) ? `${targetProgress(wonBy(t.id), target(t.id))}%` : "—"}</td>
                  {acc.manage && (
                    <td className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          disabled={rowBusy || isSelfLocked || edit[k] === undefined}
                          onClick={() => void saveTarget(t.id)}
                        >
                          {rowBusy ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}
                        </Button>
                        {existing && !isSelfLocked && (
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-8 text-muted-foreground hover:text-destructive"
                            disabled={rowBusy}
                            aria-label={`Clear target for ${t.full_name}`}
                            onClick={() => void clearTarget(t.id)}
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  )}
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
