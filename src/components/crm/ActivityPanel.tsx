import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { ACTIVITY_KINDS, activityLabel, followUpBucket } from "@/lib/crm-rules";
import { teamName, toLocalInput } from "./useCrmRefs";

export type TimelineExtra = { id: string; at: string; label: string; text: string };

/** Activity log + follow-up scheduler for a lead and/or customer, merged with extra timeline items (quotes, feedback…). */
export function ActivityPanel({ businessId, leadId, customerId, leadIds = [], team, canEdit, extras = [] }: {
  businessId: string; leadId?: string; customerId?: string; leadIds?: string[]; team: { id: string; full_name: string }[]; canEdit: boolean; extras?: TimelineExtra[];
}) {
  const qc = useQueryClient();
  const key = ["crm-activities", businessId, leadId ?? null, customerId ?? null, leadIds.join(",")];
  const { data: acts = [] } = useQuery({
    queryKey: key,
    queryFn: async () => {
      let q = supabase.from("crm_activities").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(200);
      if (customerId) {
        const ors = [`customer_id.eq.${customerId}`, ...leadIds.map((id) => `lead_id.eq.${id}`)];
        q = q.or(ors.join(","));
      } else if (leadId) q = q.eq("lead_id", leadId);
      const { data, error } = await q;
      if (error) throw error;
      return data;
    },
  });
  const [f, setF] = useState({ kind: "call", summary: "", outcome: "", due: "", assignee: "__me__" });
  const [busy, setBusy] = useState(false);
  const refresh = () => { qc.invalidateQueries({ queryKey: ["crm-activities", businessId] }); qc.invalidateQueries({ queryKey: ["crm-followups", businessId] }); };

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!f.summary.trim() && !f.due) { toast.error("Write what happened or pick a follow-up time"); return; }
    setBusy(true);
    const { error } = await supabase.from("crm_activities").insert({
      business_id: businessId, kind: f.kind, summary: f.summary.trim(), outcome: f.outcome.trim(),
      ...(leadId ? { lead_id: leadId } : {}), ...(customerId ? { customer_id: customerId } : {}),
      due_at: f.due ? new Date(f.due).toISOString() : null,
      done_at: f.due ? null : new Date().toISOString(),
      ...(f.assignee !== "__me__" ? { assigned_staff_id: f.assignee } : {}),
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(f.due ? "Follow-up scheduled" : "Saved to history");
    setF({ ...f, summary: "", outcome: "", due: "" });
    refresh();
  }
  async function done(id: string) {
    const outcome = prompt("Outcome (optional)") ?? "";
    const { error } = await supabase.from("crm_activities").update({ done_at: new Date().toISOString(), outcome: outcome.slice(0, 300) }).eq("id", id);
    if (error) toast.error(error.message); else refresh();
  }
  async function remove(id: string) {
    if (!confirm("Delete this entry?")) return;
    const { error } = await supabase.from("crm_activities").delete().eq("id", id);
    if (error) toast.error(error.message); else refresh();
  }

  const items = [
    ...acts.map((a) => ({ kind: "act" as const, at: a.due_at && !a.done_at ? a.due_at : a.created_at, a })),
    ...extras.map((x) => ({ kind: "extra" as const, at: x.at, x })),
  ].sort((p, q) => q.at.localeCompare(p.at));

  return (
    <div className="grid gap-3">
      {canEdit && (
        <form onSubmit={add} className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-2">
          <SimpleSelect id="act-kind" label="Type" value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={ACTIVITY_KINDS.map((k) => ({ value: k.value, label: k.label }))} />
          <div className="grid gap-1.5"><Label htmlFor="act-due">Follow-up at (leave empty if already done)</Label><Input id="act-due" type="datetime-local" min={toLocalInput(new Date())} value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></div>
          <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="act-sum">What happened / what to do</Label><Textarea id="act-sum" rows={2} maxLength={2000} value={f.summary} onChange={(e) => setF({ ...f, summary: e.target.value })} /></div>
          {!f.due && <div className="grid gap-1.5"><Label htmlFor="act-out">Outcome</Label><Input id="act-out" maxLength={300} value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value })} /></div>}
          {f.due && team.length > 0 && <SimpleSelect id="act-who" label="Who follows up" value={f.assignee} onChange={(v) => setF({ ...f, assignee: v })} options={[{ value: "__me__", label: "Me" }, ...team.map((t) => ({ value: t.id, label: t.full_name }))]} />}
          <Button type="submit" variant="hero" size="sm" disabled={busy} className="self-end justify-self-start">{busy && <Loader2 className="animate-spin" />} {f.due ? "Schedule follow-up" : "Add to history"}</Button>
        </form>
      )}
      {items.length === 0 ? <p className="text-sm text-muted-foreground">No history yet.</p> : (
        <ol className="grid gap-2">
          {items.map((it) => it.kind === "extra" ? (
            <li key={`x-${it.x.id}`} className="rounded-lg border border-border/60 px-3 py-2 text-sm">
              <span className="text-xs text-muted-foreground">{new Date(it.x.at).toLocaleString()} · </span><Badge variant="outline">{it.x.label}</Badge> <span>{it.x.text}</span>
            </li>
          ) : (() => {
            const a = it.a;
            const b = followUpBucket(a);
            return (
              <li key={a.id} className="flex items-start justify-between gap-2 rounded-lg border border-border/60 px-3 py-2 text-sm">
                <div className="min-w-0">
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
                  {b && canEdit && <Button size="icon" variant="ghost" aria-label="Mark done" onClick={() => done(a.id)}><Check /></Button>}
                  {a.kind !== "system" && canEdit && <Button size="icon" variant="ghost" aria-label="Delete entry" onClick={() => remove(a.id)}><Trash2 /></Button>}
                </div>
              </li>
            );
          })())}
        </ol>
      )}
    </div>
  );
}
