import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/complete-read";
import { ALL_COUNTRY_OPTIONS } from "@/lib/world-locale";
import type { PermissionSet } from "@/lib/people-rules";
import { activityLabel, followUpBucket, formatMoney, isOpen, pipelineValue, stageLabel, targetProgress } from "@/lib/crm-rules";
import { CustomerDeletePolicySetting } from "./CustomerDeletePolicySetting";
import { CrmCustomPromptCard } from "./CrmCustomPromptCard";
import { crmAccess, teamName, useCrmRefs } from "./useCrmRefs";

const CURRENCIES = [...new Set(["INR", "USD", "AED", "EUR", "GBP", "SGD", "AUD", ...ALL_COUNTRY_OPTIONS.map((c) => c.currency)])].sort();

export function CrmDashboardTab({ businessId, perms, myStaffId = null, onGo }: { businessId: string; perms: PermissionSet; myStaffId?: string | null; onGo: (tab: "leads" | "customers" | "quotes") => void }) {
  const qc = useQueryClient();
  const acc = crmAccess(perms);
  const refs = useCrmRefs(businessId);
  const month = new Date().toISOString().slice(0, 7);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: ["crm-followups", businessId],
    queryFn: async () => {
      const [acts, leads, customers, quotes, targets] = await Promise.all([
        readAllPages((from, to) =>
          supabase
            .from("crm_activities")
            .select("*")
            .eq("business_id", businessId)
            .is("done_at", null)
            .not("due_at", "is", null)
            .order("due_at")
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          supabase
            .from("leads")
            .select("id, name, status, value, created_at, won_at, stage_changed_at, assigned_staff_id")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages((from, to) =>
          supabase
            .from("customers")
            .select("id, name")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        supabase.from("quotations").select("id, status, total").eq("business_id", businessId).eq("status", "sent"),
        supabase.from("sales_targets").select("staff_id, amount").eq("business_id", businessId).eq("month", month),
      ]);
      if (quotes.error) throw quotes.error;
      if (targets.error) throw targets.error;
      return {
        acts,
        leads: leads.map((l) => ({ ...l, value: Number(l.value) })),
        customers,
        quotes: quotes.data ?? [],
        targets: targets.data ?? [],
      };
    },
  });
  const [mine, setMine] = useState(!!myStaffId && !acc.seeAll);
  const [bucketLimits, setBucketLimits] = useState<Record<string, number>>({});
  const [showAllStale, setShowAllStale] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [completing, setCompleting] = useState<{ id: string; label: string } | null>(null);
  const [outcomeText, setOutcomeText] = useState("");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
    void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
  };

  async function confirmDone() {
    if (!completing || busyIds.has(completing.id)) return;
    const targetId = completing.id;
    setBusyIds((prev) => new Set(prev).add(targetId));
    try {
      const { error } = await supabase
        .from("crm_activities")
        .update({ done_at: new Date().toISOString(), outcome: outcomeText.trim().slice(0, 300) })
        .eq("id", targetId)
        .eq("business_id", businessId);
      if (error) toast.error(error.message);
      else {
        toast.success(`Marked "${completing.label}" done`);
        setCompleting(null);
        setOutcomeText("");
        refresh();
      }
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(targetId);
        return next;
      });
    }
  }
  async function saveSettings(patch: { auto_assign?: boolean; currency?: string }) {
    const { error } = await supabase.from("crm_settings").upsert({ business_id: businessId, auto_assign: refs.data?.autoAssign ?? false, currency: refs.data?.currency ?? "INR", ...patch });
    if (error) toast.error(error.message); else { toast.success("Saved"); qc.invalidateQueries({ queryKey: ["crm-refs", businessId] }); }
  }

  if (error || refs.error) return (
    <div role="alert" className="alert-clear-destructive flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load CRM overview."}</span>
      <Button size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !data || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const { team, currency } = refs.data;
  const now = new Date();
  const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const acts = data.acts.filter((a) => !mine || a.assigned_staff_id === myStaffId);
  const bucket = (b: string) => acts.filter((a) => followUpBucket(a, now, today) === b);
  const whom = (a: { lead_id: string | null; customer_id: string | null }) =>
    data.customers.find((c) => c.id === a.customer_id)?.name ?? data.leads.find((l) => l.id === a.lead_id)?.name ?? "—";
  const pv = pipelineValue(data.leads);
  const wonMonth = data.leads.filter((l) => l.status === "won" && l.won_at?.slice(0, 7) === month);
  const wonValue = wonMonth.reduce((a, l) => a + l.value, 0);
  const myWon = myStaffId ? wonMonth.filter((l) => l.assigned_staff_id === myStaffId).reduce((a, l) => a + l.value, 0) : 0;
  const bizTarget = Number(data.targets.find((t) => !t.staff_id)?.amount ?? 0);
  const myTarget = Number(data.targets.find((t) => t.staff_id === myStaffId)?.amount ?? 0);
  const stale = data.leads.filter((l) => isOpen(l.status) && now.getTime() - Date.parse(l.stage_changed_at) > 14 * 86_400_000);

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Overdue follow-ups" value={bucket("overdue").length} hint={`${bucket("today").length} due today`} />
        <Stat label="Open pipeline" value={formatMoney(pv.open, currency)} hint={`Forecast ${formatMoney(pv.weighted, currency)}`} />
        <Stat label="Won this month" value={formatMoney(wonValue, currency)} hint={bizTarget ? `${targetProgress(wonValue, bizTarget)}% of ${formatMoney(bizTarget, currency)} target` : `${wonMonth.length} deal(s)`} />
        <Stat label="Quotes waiting" value={data.quotes.length} hint={formatMoney(data.quotes.reduce((a, q) => a + Number(q.total), 0), currency)} />
      </div>
      {myStaffId && myTarget > 0 && (
        <SectionCard title="My target this month">
          <div className="h-3 overflow-hidden rounded-full bg-secondary"><div className="h-full bg-primary" style={{ width: `${Math.min(100, targetProgress(myWon, myTarget))}%` }} /></div>
          <p className="mt-2 text-sm text-muted-foreground">{formatMoney(myWon, currency)} of {formatMoney(myTarget, currency)} ({targetProgress(myWon, myTarget)}%)</p>
        </SectionCard>
      )}
      <SectionCard
        title="Follow-ups"
        description="Calls, messages and meetings you planned. Overdue ones are shown first."
        actions={myStaffId && acc.seeAll ? <Button size="sm" variant={mine ? "secondary" : "ghost"} onClick={() => setMine(!mine)}>{mine ? "Showing mine" : "Show only mine"}</Button> : undefined}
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
                      className="mt-2 h-7 w-full text-xs"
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
            {(showAllStale ? stale : stale.slice(0, 30)).map((l) => <li key={l.id}><Badge variant="outline" className="cursor-pointer" onClick={() => onGo("leads")}>{l.name} · {stageLabel(l.status)}</Badge></li>)}
          </ul>
          {stale.length > 30 && (
            <Button type="button" variant="ghost" size="sm" className="mt-2 h-7 text-xs" onClick={() => setShowAllStale((v) => !v)}>
              {showAllStale ? "Show fewer" : `Show all (${stale.length})`}
            </Button>
          )}
        </SectionCard>
      )}
      <CrmCustomPromptCard businessId={businessId} />
      {acc.manage && (
        <SectionCard title="Sales settings">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex items-start gap-3 text-sm">
              <Switch className="mt-0.5 shrink-0" checked={refs.data.autoAssign} onCheckedChange={(v) => saveSettings({ auto_assign: v })} aria-label="Auto-assign new leads" />
              <span className="min-w-0"><span className="font-medium">Auto-assign new leads (round robin)</span><br /><span className="text-muted-foreground">Unassigned leads go in turn to active team members whose role can “work on leads assigned to them” (same branch when set).</span></span>
            </label>
            <CustomerDeletePolicySetting businessId={businessId} />
            <SimpleSelect id="crm-cur" label="Currency" value={currency} onChange={(v) => saveSettings({ currency: v })} className="max-w-[200px]" options={[...new Set([currency, ...CURRENCIES])].map((c) => ({ value: c, label: c }))} />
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
