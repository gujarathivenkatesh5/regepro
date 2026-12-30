import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/complete-read";
import {
  completeLeadActivityForStaff,
  createLeadActivityForStaff,
  deleteLeadActivityForStaff,
  listLeadActivitiesForStaff,
} from "@/lib/crm-leads.functions";
import { ACTIVITY_KINDS, activityLabel, followUpBucket } from "@/lib/crm-rules";
import { teamName } from "./useCrmRefs";

type ActivityRow = Tables<"crm_activities">;
const LEAD_CHUNK_SIZE = 40;

export type TimelineExtra = { id: string; at: string; label: string; text: string };

/** Activity log + follow-up scheduler for a lead and/or customer, merged with extra timeline items (quotes, feedback…). */
export function ActivityPanel({ businessId, leadId, customerId, leadIds = [], team, canEdit, extras = [] }: {
  businessId: string; leadId?: string; customerId?: string; leadIds?: string[]; team: { id: string; full_name: string }[]; canEdit: boolean; extras?: TimelineExtra[];
}) {
  const qc = useQueryClient();
  const sortedLeadIds = [...new Set(leadIds.filter(Boolean))].sort();
  const key = ["crm-activities", businessId, leadId ?? null, customerId ?? null, sortedLeadIds.join(",")];
  const { data: acts = [], isLoading, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const base = () =>
        supabase
          .from("crm_activities")
          .select("*")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false });

      if (customerId) {
        const chunks: string[][] = [];
        for (let i = 0; i < sortedLeadIds.length; i += LEAD_CHUNK_SIZE) {
          chunks.push(sortedLeadIds.slice(i, i + LEAD_CHUNK_SIZE));
        }
        const results = await Promise.all([
          readAllPages<ActivityRow>((from, to) =>
            base().eq("customer_id", customerId).range(from, to),
          ),
          ...chunks.map((chunk) =>
            readAllPages<ActivityRow>((from, to) =>
              base().in("lead_id", chunk).range(from, to),
            ),
          ),
        ]);
        const byId = new Map<string, ActivityRow>();
        for (const list of results) {
          for (const row of list) byId.set(row.id, row);
        }
        return [...byId.values()];
      }
      if (leadId) {
        try {
          const rows = await readAllPages<ActivityRow>((from, to) =>
            base().eq("lead_id", leadId).range(from, to),
          );
          if (rows.length > 0) return rows;
          return await listLeadActivitiesForStaff({ data: { businessId, leadId } });
        } catch {
          return await listLeadActivitiesForStaff({ data: { businessId, leadId } });
        }
      }
      return readAllPages<ActivityRow>((from, to) => base().range(from, to));
    },
  });
  const [f, setF] = useState({ kind: "call", summary: "", outcome: "", due: "", assignee: "__me__" });
  const [busy, setBusy] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [completingId, setCompletingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [outcomeText, setOutcomeText] = useState("");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["work-assigned-leads-count", businessId] });
  };

  async function add(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!f.summary.trim() && !f.due) { toast.error("Write what happened or pick a follow-up time"); return; }
    const parsedDue = f.due ? Date.parse(f.due) : NaN;
    if (f.due && Number.isNaN(parsedDue)) {
      toast.error("Enter a valid follow-up date and time");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.from("crm_activities").insert({
        business_id: businessId,
        kind: f.kind,
        summary: f.summary.trim(),
        outcome: f.due ? "" : f.outcome.trim(),
        ...(leadId ? { lead_id: leadId } : {}),
        ...(customerId ? { customer_id: customerId } : {}),
        due_at: f.due ? new Date(parsedDue).toISOString() : null,
        done_at: f.due ? null : new Date().toISOString(),
        ...(f.assignee !== "__me__" ? { assigned_staff_id: f.assignee } : {}),
      });
      if (error) {
        if (leadId && !customerId) {
          try {
            await createLeadActivityForStaff({
              data: {
                businessId,
                leadId,
                kind: f.kind as (typeof ACTIVITY_KINDS)[number]["value"],
                summary: f.summary.trim(),
                ...(f.due ? {} : { outcome: f.outcome.trim() }),
                ...(f.due ? { due_at: new Date(parsedDue).toISOString() } : {}),
                ...(f.assignee !== "__me__" ? { assigned_staff_id: f.assignee } : {}),
              },
            });
            toast.success(f.due ? "Follow-up scheduled" : "Saved to history");
            setF({ ...f, summary: "", outcome: "", due: "" });
            refresh();
          } catch (staffErr) {
            toast.error(staffErr instanceof Error ? staffErr.message : error.message);
          }
          return;
        }
        toast.error(error.message);
        return;
      }
      toast.success(f.due ? "Follow-up scheduled" : "Saved to history");
      setF({ ...f, summary: "", outcome: "", due: "" });
      refresh();
    } finally {
      setBusy(false);
    }
  }
  async function confirmDone() {
    if (!completingId || busyIds.has(completingId)) return;
    const targetId = completingId;
    const trimmedOutcome = outcomeText.trim().slice(0, 300);
    const patch: { done_at: string; outcome?: string } = { done_at: new Date().toISOString() };
    if (trimmedOutcome) patch.outcome = trimmedOutcome;
    setBusyIds((prev) => new Set(prev).add(targetId));
    try {
      const { data: updated, error } = await supabase
        .from("crm_activities")
        .update(patch)
        .eq("id", targetId)
        .eq("business_id", businessId)
        .select("id");
      if (error || !updated?.length) {
        if (leadId && !customerId) {
          try {
            await completeLeadActivityForStaff({
              data: {
                businessId,
                leadId,
                activityId: targetId,
                ...(trimmedOutcome ? { outcome: trimmedOutcome } : {}),
              },
            });
            toast.success("Follow-up marked done");
            setCompletingId(null);
            setOutcomeText("");
            refresh();
          } catch (staffErr) {
            toast.error(staffErr instanceof Error ? staffErr.message : error?.message ?? "Couldn't mark follow-up done.");
          }
          return;
        }
        toast.error(error?.message ?? "Couldn't mark follow-up done.");
      } else {
        toast.success("Follow-up marked done");
        setCompletingId(null);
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
  async function confirmRemove() {
    if (!deletingId || busyIds.has(deletingId)) return;
    const id = deletingId;
    setBusyIds((prev) => new Set(prev).add(id));
    try {
      const { data: deleted, error } = await supabase
        .from("crm_activities")
        .delete()
        .eq("id", id)
        .eq("business_id", businessId)
        .select("id");
      if (error || !deleted?.length) {
        if (leadId && !customerId) {
          try {
            await deleteLeadActivityForStaff({
              data: { businessId, leadId, activityId: id },
            });
            setDeletingId(null);
            refresh();
          } catch (staffErr) {
            toast.error(staffErr instanceof Error ? staffErr.message : error?.message ?? "Couldn't delete activity.");
          }
          return;
        }
        toast.error(error?.message ?? "Couldn't delete activity.");
      } else {
        setDeletingId(null);
        refresh();
      }
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  const items = [
    ...acts.map((a) => ({ kind: "act" as const, at: a.due_at && !a.done_at ? a.due_at : a.created_at, a })),
    ...extras.map((x) => ({ kind: "extra" as const, at: x.at, x })),
  ].sort((p, q) => {
    const pm = Date.parse(p.at);
    const qm = Date.parse(q.at);
    return (Number.isFinite(qm) ? qm : 0) - (Number.isFinite(pm) ? pm : 0);
  });

  const isCompletingBusy = !!completingId && busyIds.has(completingId);
  const isDeletingBusy = !!deletingId && busyIds.has(deletingId);

  return (
    <div className="grid gap-3">
      {canEdit && (
        <form onSubmit={add} className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-2">
          <SimpleSelect id="act-kind" label="Type" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={ACTIVITY_KINDS.map((k) => ({ value: k.value, label: k.label }))} />
          <div className="grid gap-1.5">
            <Label htmlFor="act-due">Follow-up at (local time; leave empty if done)</Label>
            <Input
              id="act-due"
              type="datetime-local"
              value={f.due}
              onChange={(e) => {
                const nextDue = e.target.value;
                setF({ ...f, due: nextDue, ...(nextDue ? { outcome: "" } : {}) });
              }}
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="act-sum">What happened / what to do</Label><Textarea id="act-sum" rows={2} maxLength={2000} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></div>
          {!f.due && <div className="grid gap-1.5"><Label htmlFor="act-out">Outcome</Label><Input id="act-out" maxLength={300} value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })} /></div>}
          {f.due && team.length > 0 && <SimpleSelect id="act-who" label="Who follows up" value={f.assignee} onChange={(v) => setF({ ...f, assignee: v })} options={[{ value: "__me__", label: "Me" }, ...team.map((t) => ({ value: t.id, label: t.full_name }))]} />}
          <Button type="submit" variant="hero" size="sm" disabled={busy} className="self-end justify-self-start">{busy && <Loader2 className="animate-spin" />} {f.due ? "Schedule follow-up" : "Add to history"}</Button>
        </form>
      )}
      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <span>Couldn&apos;t load activity history: {error instanceof Error ? error.message : "Unknown error"}</span>
          <Button type="button" size="sm" variant="outline" className="min-h-7 text-xs" onClick={() => void refetch()}>Retry</Button>
        </div>
      ) : isLoading ? (
        <div className="h-16 animate-pulse rounded-lg bg-muted/40" />
      ) : items.length === 0 ? <p className="text-sm text-muted-foreground">No history yet.</p> : (
        <ol className="grid gap-2">
          {items.map((it) => it.kind === "extra" ? (
            <li key={`x-${it.x.id}`} className="min-w-0 break-words [overflow-wrap:anywhere] rounded-lg border border-border/60 px-3 py-2 text-sm">
              <span className="text-xs text-muted-foreground">{new Date(it.x.at).toLocaleString()} · </span><Badge variant="outline">{it.x.label}</Badge> <span>{it.x.text}</span>
            </li>
          ) : (() => {
            const a = it.a;
            const b = followUpBucket(a);
            return (
              <li key={a.id} className="flex items-start justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                  <p className="text-xs text-muted-foreground">
                    {new Date(a.due_at && !a.done_at ? a.due_at : a.created_at).toLocaleString()} · {activityLabel(a.kind)}
                    {a.due_at && ` · ${a.done_at ? "follow-up done" : `follow-up for ${teamName(team, a.assigned_staff_id)}`}`}
                  </p>
                  {a.summary && <p className="whitespace-pre-wrap">{a.summary}</p>}
                  {a.outcome && <p className="text-muted-foreground">→ {a.outcome}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  {b === "overdue" && <Badge variant="destructive">Overdue</Badge>}
                  {b === "today" && <Badge>Today</Badge>}
                  {b && canEdit && (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-8"
                      disabled={busyIds.has(a.id)}
                      aria-label="Mark done"
                      onClick={() => {
                        setCompletingId(a.id);
                        setOutcomeText("");
                      }}
                    >
                      {busyIds.has(a.id) ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                    </Button>
                  )}
                  {a.kind !== "system" && canEdit && (
                    <Button size="icon" variant="ghost" className="size-8" disabled={busyIds.has(a.id)} aria-label="Delete entry" onClick={() => setDeletingId(a.id)}>
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
              </li>
            );
          })())}
        </ol>
      )}
      <Dialog open={!!completingId} onOpenChange={(o) => !o && !isCompletingBusy && setCompletingId(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Mark follow-up done</DialogTitle>
            <DialogDescription>Record an optional outcome for this single activity.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="act-done-outcome">Outcome (optional — leave blank to keep existing)</Label>
            <Input
              id="act-done-outcome"
              maxLength={300}
              disabled={isCompletingBusy}
              value={outcomeText}
              onChange={(e) => setOutcomeText(e.target.value)}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" disabled={isCompletingBusy} onClick={() => setCompletingId(null)}>Cancel</Button>
            <Button
              type="button"
              variant="hero"
              disabled={isCompletingBusy}
              onClick={() => void confirmDone()}
            >
              {isCompletingBusy && <Loader2 className="size-4 animate-spin" />}
              Mark done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmActionDialog
        open={!!deletingId}
        onOpenChange={(o) => !o && setDeletingId(null)}
        title="Delete this entry?"
        description="This activity will be permanently removed from the timeline."
        confirmLabel="Delete"
        destructive
        busy={isDeletingBusy}
        onConfirm={confirmRemove}
      />
    </div>
  );
}
