import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, Check, Loader2, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { isDeletedLead } from "@/lib/crm-lead-assistant";
import { emitLiveSync } from "@/lib/live-sync";
import {
  completeCrmFollowupServer,
  listCrmDashboardFollowups,
  listCrmLeadsBoard,
} from "@/lib/crm-leads.functions";
import { readAllPages } from "@/lib/complete-read";
import { ALL_COUNTRY_OPTIONS } from "@/lib/world-locale";
import type { PermissionSet } from "@/lib/people-rules";
import { activityLabel, followUpBucket, formatMoney, isOpen, localDateYmd, pipelineValue, roundMoney, stageLabel, targetProgress } from "@/lib/crm-rules";
import { cn } from "@/lib/utils";
import { errorText } from "@/components/people/usePeopleRefs";
import { CustomerDeletePolicySetting } from "./CustomerDeletePolicySetting";
import { CrmCustomPromptCard } from "./CrmCustomPromptCard";
import { crmAccess, teamName, useCrmRefs } from "./useCrmRefs";

const CURRENCIES = [...new Set(["INR", "USD", "AED", "EUR", "GBP", "SGD", "AUD", ...ALL_COUNTRY_OPTIONS.map((c) => c.currency)])].sort();

function isPermissionDeniedError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : typeof err === "object" && err && "message" in err ? String((err as { message: unknown }).message) : String(err ?? "");
  const code = typeof err === "object" && err && "code" in err ? String((err as { code: unknown }).code) : "";
  return code === "42501" || /permission|policy|not allowed|forbidden|row-level security/i.test(msg);
}

function formatQuoteTotals(quotes: { total: number | string; currency: string | null }[], fallbackCurrency: string): string {
  const byCur = new Map<string, number>();
  for (const q of quotes) {
    const cur = (q.currency || fallbackCurrency).toUpperCase();
    byCur.set(cur, roundMoney((byCur.get(cur) ?? 0) + Number(q.total)));
  }
  if (byCur.size === 0) return formatMoney(0, fallbackCurrency);
  return [...byCur.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cur, amt]) => formatMoney(amt, cur))
    .join(" · ");
}

export function CrmDashboardTab({ businessId, perms, myStaffId = null, onGo }: { businessId: string; perms: PermissionSet; myStaffId?: string | null; onGo: (tab: "leads" | "customers" | "quotes") => void }) {
  const qc = useQueryClient();
  const acc = crmAccess(perms);
  const refs = useCrmRefs(businessId);
  const boardFn = useServerFn(listCrmLeadsBoard);
  const followupsFn = useServerFn(listCrmDashboardFollowups);
  const completeFollowupFn = useServerFn(completeCrmFollowupServer);
  const timezone = refs.data?.timezone;
  const month = localDateYmd(new Date(), timezone).slice(0, 7);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["crm-followups", businessId, month],
    queryFn: async () => {
      const [followupsRes, boardRes, customers, quotes, targets] = await Promise.all([
        followupsFn({ data: { businessId } }),
        boardFn({ data: { businessId } }),
        readAllPages<{ id: string; name: string }>((from, to) =>
          supabase
            .from("customers")
            .select("id, name")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ).catch((err) => {
          if (!acc.seeAll || isPermissionDeniedError(err)) return [] as { id: string; name: string }[];
          throw err;
        }),
        readAllPages<{ id: string; status: string; total: number; currency: string }>((from, to) =>
          supabase
            .from("quotations")
            .select("id, status, total, currency")
            .eq("business_id", businessId)
            .eq("status", "sent")
            .order("id")
            .range(from, to),
        ).catch((err) => {
          if (!acc.seeAll || !acc.reports || isPermissionDeniedError(err)) {
            return [] as { id: string; status: string; total: number; currency: string }[];
          }
          throw err;
        }),
        (async () => {
          const res = await supabase
            .from("sales_targets")
            .select("staff_id, amount")
            .eq("business_id", businessId)
            .eq("month", month);
          if (res.error) {
            if (!acc.reports || isPermissionDeniedError(res.error)) return [] as { staff_id: string | null; amount: number }[];
            throw res.error;
          }
          return res.data ?? [];
        })(),
      ]);
      const allLeads = boardRes.leads;
      const activeLeads = allLeads.filter((l) => !isDeletedLead(l));
      const activeLeadIds = new Set(activeLeads.map((l) => l.id));
      const deletedLeadIdSet = new Set(allLeads.filter((l) => isDeletedLead(l)).map((l) => l.id));
      return {
        acts: followupsRes.acts.filter(
          (a) => !a.lead_id || activeLeadIds.has(a.lead_id) || !deletedLeadIdSet.has(a.lead_id),
        ),
        customerNames: followupsRes.customerNames,
        leads: activeLeads.map((l) => ({ ...l, value: Number(l.value) })),
        customers,
        quotes,
        targets,
        myStaffId: boardRes.myStaffId,
        isManager: boardRes.isManager,
        seeAll: boardRes.seeAll,
        hasOwnPerm: boardRes.hasOwnPerm,
      };
    },
  });
  const effectiveAcc = useMemo(
    () => ({
      ...acc,
      manage: acc.manage || Boolean(data?.isManager),
      seeAll: acc.seeAll || Boolean(data?.seeAll),
      own: acc.own || Boolean(data?.hasOwnPerm),
    }),
    [acc, data?.isManager, data?.seeAll, data?.hasOwnPerm],
  );
  const resolvedStaffId = myStaffId ?? data?.myStaffId ?? null;
  const [selectedStaff, setSelectedStaff] = useState<string>(() =>
    resolvedStaffId && !effectiveAcc.seeAll ? "__mine__" : "all",
  );
  const [bucketLimits, setBucketLimits] = useState<Record<string, number>>({});
  const [showAllStale, setShowAllStale] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [completing, setCompleting] = useState<{ id: string; label: string } | null>(null);
  const [outcomeText, setOutcomeText] = useState("");

  useEffect(() => {
    setCompleting(null);
    setOutcomeText("");
    setSelectedStaff(resolvedStaffId && !effectiveAcc.seeAll ? "__mine__" : "all");
    setBucketLimits({});
    setShowAllStale(false);
    setBusyIds(new Set());
    setSettingsBusy(false);
  }, [businessId, resolvedStaffId, effectiveAcc.seeAll]);

  const customerMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of data?.customerNames ?? []) map.set(c.id, c.name);
    for (const c of data?.customers ?? []) map.set(c.id, c.name);
    return map;
  }, [data?.customerNames, data?.customers]);
  const leadMap = useMemo(() => new Map((data?.leads ?? []).map((l) => [l.id, l.name])), [data?.leads]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
    void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["leads", businessId] });
    void qc.invalidateQueries({ queryKey: ["customers", businessId] });
    void qc.invalidateQueries({ queryKey: ["quotations", businessId] });
    void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
    void qc.invalidateQueries({ queryKey: ["work-assigned-leads-count", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-refs", businessId] });
    emitLiveSync({ businessId, domains: ["crm", "leads", "calendar", "notifications"] });
  };

  async function confirmDone() {
    if (!completing || busyIds.has(completing.id)) return;
    const targetId = completing.id;
    const targetLabel = completing.label;
    setBusyIds((prev) => new Set(prev).add(targetId));
    try {
      await completeFollowupFn({
        data: {
          businessId,
          activityId: targetId,
          outcome: outcomeText.trim().slice(0, 300),
        },
      });
      toast.success(`Marked "${targetLabel}" done`);
      setCompleting(null);
      setOutcomeText("");
      refresh();
    } catch (err) {
      toast.error(errorText(err));
      refresh();
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
    }
  }

  async function saveSettings(patch: { auto_assign?: boolean; currency?: string }) {
    if (!refs.data || settingsBusy) return;
    if (patch.currency !== undefined && !/^[A-Z]{3}$/.test(patch.currency)) {
      toast.error("Choose a valid 3-letter currency code");
      return;
    }
    setSettingsBusy(true);
    try {
      const upd = await supabase
        .from("crm_settings")
        .update(patch)
        .eq("business_id", businessId)
        .select("business_id");
      if (upd.error) {
        toast.error(upd.error.message);
        return;
      }
      if (!upd.data?.length) {
        const ins = await supabase
          .from("crm_settings")
          .insert({
            business_id: businessId,
            auto_assign: patch.auto_assign ?? refs.data.autoAssign,
            currency: patch.currency ?? refs.data.currency,
          })
          .select("business_id");
        if (ins.error) {
          toast.error(ins.error.message);
          return;
        }
        if (!ins.data?.length) {
          toast.error("Couldn't save settings for this business.");
          return;
        }
      }
      toast.success("Saved");
      void qc.invalidateQueries({ queryKey: ["crm-refs", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
      if (patch.currency !== undefined) {
        void qc.invalidateQueries({ queryKey: ["business-locale", businessId] });
        void qc.invalidateQueries({ queryKey: ["quotations", businessId] });
        void qc.invalidateQueries({ queryKey: ["leads", businessId] });
      }
    } finally {
      setSettingsBusy(false);
    }
  }

  if (error || refs.error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load CRM overview."}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !data || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const { team, currency } = refs.data;
  const now = new Date();
  const today = localDateYmd(now, refs.data.timezone);
  const matchesStaff = (assignedId: string | null | undefined) => {
    if (selectedStaff === "all") return true;
    if (selectedStaff === "__unassigned__") return !assignedId;
    if (selectedStaff === "__mine__") return Boolean(resolvedStaffId) && assignedId === resolvedStaffId;
    return assignedId === selectedStaff;
  };
  const filteredLeads = data.leads.filter((l) => matchesStaff(l.assigned_staff_id));
  const acts = data.acts.filter((a) => matchesStaff(a.assigned_staff_id));
  const bucket = (b: string) => acts.filter((a) => followUpBucket(a, now, today) === b);
  const whom = (a: { lead_id: string | null; customer_id: string | null }) =>
    (a.customer_id ? customerMap.get(a.customer_id) : undefined) ??
    (a.lead_id ? leadMap.get(a.lead_id) : undefined) ??
    "—";
  const pv = pipelineValue(filteredLeads);
  const openCount = filteredLeads.filter((l) => isOpen(l.status)).length;
  const wonMonth = filteredLeads.filter((l) => l.status === "won" && l.won_at?.slice(0, 7) === month);
  const wonValue = wonMonth.reduce((a, l) => a + l.value, 0);
  const myWon = resolvedStaffId
    ? data.leads
        .filter((l) => l.status === "won" && l.won_at?.slice(0, 7) === month && l.assigned_staff_id === resolvedStaffId)
        .reduce((a, l) => a + l.value, 0)
    : 0;
  const bizTarget = Number(data.targets.find((t) => !t.staff_id)?.amount ?? 0);
  const myTarget = Number(data.targets.find((t) => t.staff_id === resolvedStaffId)?.amount ?? 0);
  const selectedTargetId =
    selectedStaff === "__mine__"
      ? resolvedStaffId
      : selectedStaff !== "all" && selectedStaff !== "__unassigned__"
        ? selectedStaff
        : null;
  const selectedTarget = selectedTargetId
    ? Number(data.targets.find((t) => t.staff_id === selectedTargetId)?.amount ?? 0)
    : 0;
  const activeWonTarget = selectedStaff === "all" ? bizTarget : selectedTarget;
  const stale = filteredLeads.filter((l) => isOpen(l.status) && now.getTime() - Date.parse(l.stage_changed_at) > 14 * 86_400_000);

  const staffSelectValue =
    selectedStaff === "all" ||
    selectedStaff === "__mine__" ||
    selectedStaff === "__unassigned__" ||
    team.some((t) => t.id === selectedStaff)
      ? selectedStaff
      : "all";
  const selectedStaffLabel =
    selectedStaff === "__mine__"
      ? "Only mine"
      : selectedStaff === "__unassigned__"
        ? "Unassigned"
        : selectedStaff !== "all"
          ? teamName(team, selectedStaff)
          : "All team members";

  const unassignedOpen = data.leads.filter((l) => isOpen(l.status) && !l.assigned_staff_id).length;
  const unassignedOpenValue = data.leads
    .filter((l) => isOpen(l.status) && !l.assigned_staff_id)
    .reduce((sum, l) => sum + l.value, 0);
  const unassignedOverdue = data.acts.filter(
    (a) => !a.assigned_staff_id && followUpBucket(a, now, today) === "overdue",
  ).length;
  const unassignedDueSoon = data.acts.filter((a) => {
    if (a.assigned_staff_id) return false;
    const b = followUpBucket(a, now, today);
    return b === "today" || b === "upcoming";
  }).length;
  const hasUnassignedWorkload = unassignedOpen > 0 || unassignedOverdue > 0 || unassignedDueSoon > 0;

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      {effectiveAcc.seeAll && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <UserCheck className="size-3.5 text-primary" /> Team view
            </span>
            <SimpleSelect
              id="crm-dash-staff"
              value={staffSelectValue}
              onChange={setSelectedStaff}
              className="w-52"
              options={[
                { value: "all", label: "All team members" },
                ...(resolvedStaffId ? [{ value: "__mine__", label: "Only mine" }] : []),
                { value: "__unassigned__", label: "Unassigned" },
                ...team.filter((t) => t.id !== resolvedStaffId).map((t) => ({ value: t.id, label: t.full_name })),
              ]}
            />
            {resolvedStaffId && (
              <Button
                type="button"
                size="sm"
                variant={selectedStaff === "__mine__" ? "secondary" : "outline"}
                onClick={() => setSelectedStaff((v) => (v === "__mine__" ? "all" : "__mine__"))}
              >
                {selectedStaff === "__mine__" ? "Showing mine" : "Only mine"}
              </Button>
            )}
          </div>
          {selectedStaff !== "all" && (
            <div className="flex items-center gap-2">
              <Badge variant="info">{selectedStaffLabel}</Badge>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="min-h-7 px-2 text-xs"
                onClick={() => setSelectedStaff("all")}
              >
                Clear
              </Button>
            </div>
          )}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Overdue follow-ups" value={bucket("overdue").length} hint={`${bucket("today").length} due today`} />
        <Stat label="Open pipeline" value={formatMoney(pv.open, currency)} hint={`${openCount} open · Forecast ${formatMoney(pv.weighted, currency)}`} />
        <Stat label="Won this month" value={formatMoney(wonValue, currency)} hint={activeWonTarget ? `${targetProgress(wonValue, activeWonTarget)}% of ${formatMoney(activeWonTarget, currency)} target` : `${wonMonth.length} deal(s)`} />
        <button
          type="button"
          onClick={() => onGo("quotes")}
          className="grid min-w-0 rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Open quotations waiting for answer"
        >
          <Stat label="Quotes waiting" value={data.quotes.length} hint={formatQuoteTotals(data.quotes, currency)} />
        </button>
      </div>
      {effectiveAcc.seeAll && team.length > 0 && (
        <SectionCard
          title="Team lead & follow-up workload"
          description="Open leads and pending follow-ups by team member. Click anyone to filter this overview."
        >
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {team.map((t) => {
              const memberOpen = data.leads.filter((l) => isOpen(l.status) && l.assigned_staff_id === t.id);
              const memberOpenValue = memberOpen.reduce((sum, l) => sum + l.value, 0);
              const memberOverdue = data.acts.filter(
                (a) => a.assigned_staff_id === t.id && followUpBucket(a, now, today) === "overdue",
              ).length;
              const memberDueSoon = data.acts.filter((a) => {
                if (a.assigned_staff_id !== t.id) return false;
                const b = followUpBucket(a, now, today);
                return b === "today" || b === "upcoming";
              }).length;
              const isSelected =
                selectedStaff === t.id || (Boolean(resolvedStaffId) && t.id === resolvedStaffId && selectedStaff === "__mine__");
              const targetSelection = resolvedStaffId && t.id === resolvedStaffId ? "__mine__" : t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedStaff((cur) => (cur === targetSelection ? "all" : targetSelection))}
                  className={cn(
                    "flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    isSelected ? "border-primary bg-primary/5 ring-1 ring-primary/30" : "border-border bg-card",
                  )}
                >
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-foreground">{t.full_name}</span>
                    {resolvedStaffId && t.id === resolvedStaffId && (
                      <Badge variant="outline" className="shrink-0 text-[10px]">You</Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                    <span>{memberOpen.length} open</span>
                    {memberOpenValue > 0 && <span>· {formatMoney(memberOpenValue, currency)}</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {memberOverdue > 0 && (
                      <Badge variant="destructive" className="tabular-nums">{memberOverdue} overdue</Badge>
                    )}
                    <Badge variant="outline" className="tabular-nums">
                      {memberDueSoon} upcoming
                    </Badge>
                  </div>
                </button>
              );
            })}
            {hasUnassignedWorkload && (
              <button
                type="button"
                onClick={() => setSelectedStaff((cur) => (cur === "__unassigned__" ? "all" : "__unassigned__"))}
                className={cn(
                  "flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors hover:border-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  selectedStaff === "__unassigned__"
                    ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                    : "border-border bg-card",
                )}
              >
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-foreground">Unassigned</span>
                  <Badge variant="outline" className="shrink-0 text-[10px]">Needs owner</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                  <span>{unassignedOpen} open</span>
                  {unassignedOpenValue > 0 && <span>· {formatMoney(unassignedOpenValue, currency)}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {unassignedOverdue > 0 && (
                    <Badge variant="destructive" className="tabular-nums">{unassignedOverdue} overdue</Badge>
                  )}
                  <Badge variant="outline" className="tabular-nums">
                    {unassignedDueSoon} upcoming
                  </Badge>
                </div>
              </button>
            )}
          </div>
        </SectionCard>
      )}
      {resolvedStaffId && myTarget > 0 && (
        <SectionCard title="My target this month">
          <div className="h-3 overflow-hidden rounded-full bg-secondary"><div className="h-full bg-primary" style={{ width: `${Math.min(100, targetProgress(myWon, myTarget))}%` }} /></div>
          <p className="mt-2 text-sm text-muted-foreground">{formatMoney(myWon, currency)} of {formatMoney(myTarget, currency)} ({targetProgress(myWon, myTarget)}%)</p>
        </SectionCard>
      )}
      <SectionCard
        title="Follow-ups"
        description="Calls, messages and meetings you planned. Overdue ones are shown first."
        actions={resolvedStaffId && effectiveAcc.seeAll ? <Button type="button" size="sm" variant={selectedStaff === "__mine__" ? "secondary" : "ghost"} onClick={() => setSelectedStaff((v) => (v === "__mine__" ? "all" : "__mine__"))}>{selectedStaff === "__mine__" ? "Showing mine" : "Only mine"}</Button> : undefined}
      >
        {acts.length === 0 ? <p className="text-sm text-muted-foreground">Nothing planned. Schedule follow-ups from a lead or customer.</p> : (
          <div className="grid min-w-0 grid-cols-1 gap-4 md:grid-cols-3">
            {(["overdue", "today", "upcoming"] as const).map((b) => {
              const items = bucket(b);
              const limit = bucketLimits[b] ?? 30;
              return (
                <div key={b} className="min-w-0">
                  <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">{b === "overdue" ? <AlertTriangle className="size-4 text-destructive" /> : <CalendarClock className="size-4 text-primary" />}{b === "overdue" ? "Overdue" : b === "today" ? "Today" : "Upcoming"} ({items.length})</p>
                  <ul className="flex min-w-0 flex-col gap-2">
                    {items.slice(0, limit).map((a) => {
                      const label = whom(a);
                      const isBusy = busyIds.has(a.id);
                      return (
                        <li key={a.id} className="flex min-w-0 items-start justify-between gap-2 overflow-hidden rounded-lg border border-border px-3 py-2 text-sm">
                          <button type="button" className="min-w-0 flex-1 overflow-hidden text-left" onClick={() => onGo(a.customer_id ? "customers" : "leads")}>
                            <p className="truncate font-medium">{label}</p>
                            <p className="truncate text-xs text-muted-foreground">{activityLabel(a.kind)} · {new Date(a.due_at!).toLocaleString()} · {teamName(team, a.assigned_staff_id)}</p>
                            {a.summary && <p className="line-clamp-2 break-words text-xs">{a.summary}</p>}
                          </button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            disabled={isBusy}
                            aria-label={`Mark ${label} done`}
                            className="size-8 shrink-0"
                            onClick={() => {
                              setCompleting({ id: a.id, label });
                              setOutcomeText("");
                            }}
                          >
                            {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                  {items.length > limit && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="mt-2 min-h-7 w-full text-xs"
                      onClick={() => setBucketLimits((prev) => ({ ...prev, [b]: items.length }))}
                    >
                      Show all ({items.length})
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
      {stale.length > 0 && (
        <SectionCard title="Leads going cold" description="Open leads with no stage change for 14 days or more.">
          <ul className="flex flex-wrap gap-2">
            {(showAllStale ? stale : stale.slice(0, 30)).map((l) => (
              <li key={l.id} className="max-w-full">
                <button
                  type="button"
                  onClick={() => onGo("leads")}
                  className="max-w-full rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Badge variant="outline" className="max-w-full cursor-pointer truncate hover:bg-secondary">
                    {l.name} · {stageLabel(l.status)}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
          {stale.length > 30 && (
            <Button type="button" variant="ghost" size="sm" className="mt-2 min-h-7 text-xs" onClick={() => setShowAllStale((v) => !v)}>
              {showAllStale ? "Show fewer" : `Show all (${stale.length})`}
            </Button>
          )}
        </SectionCard>
      )}
      <CrmCustomPromptCard businessId={businessId} />
      {effectiveAcc.manage && (
        <SectionCard title="Sales settings">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex items-start gap-3 text-sm">
              <Switch
                className="mt-0.5 shrink-0"
                disabled={settingsBusy}
                checked={refs.data.autoAssign}
                onCheckedChange={(v) => void saveSettings({ auto_assign: v })}
                aria-label="Auto-assign new leads"
              />
              <span className="min-w-0">
                <span className="font-medium">Auto-assign new leads (round robin)</span>
                <br />
                <span className="text-muted-foreground">Unassigned leads go in turn to active team members whose role can “work on leads assigned to them” (same branch when set).</span>
              </span>
            </label>
            <SimpleSelect
              id="crm-cur"
              label="Currency"
              disabled={settingsBusy}
              value={currency}
              onChange={(v) => void saveSettings({ currency: v })}
              className="max-w-[220px]"
              options={[...new Set([currency, ...CURRENCIES])].map((c) => ({ value: c, label: c }))}
            />
            <CustomerDeletePolicySetting businessId={businessId} />
          </div>
        </SectionCard>
      )}
      <Dialog open={!!completing} onOpenChange={(o) => !o && setCompleting(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Mark follow-up done</DialogTitle>
            <DialogDescription>
              Updates only the follow-up for <strong>{completing?.label}</strong>.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="followup-outcome">Outcome (optional)</Label>
            <Input
              id="followup-outcome"
              maxLength={300}
              placeholder="e.g. Confirmed appointment, call back Friday..."
              value={outcomeText}
              onChange={(e) => setOutcomeText(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={() => setCompleting(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="hero"
              disabled={!!completing && busyIds.has(completing.id)}
              onClick={() => void confirmDone()}
            >
              {completing && busyIds.has(completing.id) && <Loader2 className="size-4 animate-spin" />}
              Mark done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
