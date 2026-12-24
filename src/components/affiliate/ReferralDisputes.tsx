import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/manage/shared";
import { formatInr } from "@/lib/billing-rules";
import { errorMessage } from "@/lib/db";
import { deleteAffiliateCommissions } from "@/lib/growth-admin.functions";
import { correctReferral, deleteReferralCorrection, deleteReferralRecord, referralDisputes } from "@/lib/referral-disputes.functions";

type Row = Awaited<ReturnType<typeof referralDisputes>>["rows"][number];
const sel = "h-9 rounded-md border border-input bg-background px-2 text-sm";
const when = (s: string | null | undefined) => (s ? new Date(s).toLocaleString() : "—");

/** Master Admin: find a business's partner credit, see its payments/commissions/history, and correct it with a required reason. */
export function ReferralDisputes() {
  const list = useServerFn(referralDisputes);
  const delRec = useServerFn(deleteReferralRecord);
  const qc = useQueryClient();
  const [q, setQ] = useState(""); const [term, setTerm] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const query = useQuery({ queryKey: ["referral-disputes", term], queryFn: () => list({ data: { q: term } }) });
  const removeRow = (r: Row, clearHistory: boolean) => {
    const label = clearHistory ? `referral record and correction history for "${r.name}"` : `referral record for "${r.name}"`;
    if (!window.confirm(`Permanently delete the ${label}? A snapshot is saved in Audit Logs.`)) return;
    void delRec({ data: { businessId: r.id, clearHistory } })
      .then((res) => {
        toast.success(`Deleted${res.deletedReferral ? " referral" : ""}${res.deletedHistory ? ` and ${res.deletedHistory} history entr${res.deletedHistory === 1 ? "y" : "ies"}` : ""}.`);
        if (open === r.id) setOpen(null);
        void qc.invalidateQueries({ queryKey: ["referral-disputes"] });
        void qc.invalidateQueries({ queryKey: ["growth-admin"] });
      })
      .catch((e) => toast.error(errorMessage(e)));
  };
  return <SectionCard title="Referral disputes" description="Search by business name or ID, owner email, partner name or ID, or referral code. Every correction needs a reason and is kept permanently.">
    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setTerm(q.trim()); }}>
      <Input aria-label="Search referrals" placeholder="Business, owner email, partner or code" value={q} onChange={(e) => setQ(e.target.value)} maxLength={120} />
      <Button type="submit" variant="glass"><Search /> Search</Button>
    </form>
    {query.isLoading ? <Loader2 className="mt-4 animate-spin" /> : query.error ? <p className="mt-4 text-sm text-destructive">{(query.error as Error).message}</p> :
      (query.data?.rows.length ?? 0) === 0 ? <p className="mt-4 text-sm text-muted-foreground">{term ? "No businesses match." : "No referral records yet."}</p> :
      <ul className="mt-4 grid gap-2">{query.data!.rows.map((r) => <li key={r.id} className="rounded-xl border border-border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-2 text-left" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
            <span className="min-w-0"><span className="font-semibold">{r.name}</span> <span className="font-mono text-xs text-muted-foreground">{r.bid ?? r.id}</span>
              <span className="block truncate text-xs text-muted-foreground">{r.owner_emails.join(", ") || "No owner email"} · registered {when(r.registered_at)}</span></span>
            <span className="text-sm">{r.referral ? <>{r.referral.partner}{r.referral.status === "rejected" ? " · removed" : ""}</> : <span className="text-muted-foreground">No partner</span>}</span>
          </button>
          {(r.referral || r.history.length > 0) && (
            <Button type="button" size="sm" variant="ghost" className="text-destructive shrink-0" onClick={() => removeRow(r, r.history.length > 0)}>
              <Trash2 className="size-3.5" /> Delete
            </Button>
          )}
        </div>
        {open === r.id && <Details row={r} onRemoveRecord={(clearHistory) => removeRow(r, clearHistory)} />}
      </li>)}</ul>}
  </SectionCard>;
}

function Details({ row, onRemoveRecord }: { row: Row; onRemoveRecord: (clearHistory: boolean) => void }) {
  const fix = useServerFn(correctReferral);
  const delCorr = useServerFn(deleteReferralCorrection);
  const delComm = useServerFn(deleteAffiliateCommissions);
  const qc = useQueryClient();
  const has = !!row.referral && row.referral.status !== "rejected";
  const [action, setAction] = useState<"assign" | "reassign" | "remove" | "note">(row.referral ? "reassign" : "assign");
  const [code, setCode] = useState(""); const [reason, setReason] = useState(""); const [note, setNote] = useState("");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["referral-disputes"] });
    void qc.invalidateQueries({ queryKey: ["growth-admin"] });
  };
  const m = useMutation({
    mutationFn: () => fix({ data: { businessId: row.id, action, code, reason, note } }),
    onSuccess: (r) => {
      toast.success(`Saved. ${r.pending_rejected} unsettled commission(s) cancelled, ${r.commissions_created} created.${r.settled_kept ? ` ${r.settled_kept} approved/paid commission(s) kept — make a manual money adjustment.` : ""}`);
      setReason(""); setNote(""); setCode(""); refresh();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save the correction"),
  });
  return <div className="mt-3 grid gap-4 border-t border-border pt-3 text-sm">
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b>Original referral</b>
        {(row.referral || row.history.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {row.referral && (
              <Button type="button" size="sm" variant="destructive" onClick={() => onRemoveRecord(false)}>
                <Trash2 className="size-3.5" /> Delete referral
              </Button>
            )}
            {row.history.length > 0 && (
              <Button type="button" size="sm" variant="outline" className="text-destructive" onClick={() => onRemoveRecord(true)}>
                <Trash2 className="size-3.5" /> Delete referral &amp; history
              </Button>
            )}
          </div>
        )}
      </div>
      {row.referral ? <span>{row.referral.partner} · status {row.referral.status} · attributed {when(row.referral.created_at)}{row.referral.decided_at ? ` · last change ${when(row.referral.decided_at)}` : ""}{row.referral.reason ? ` · ${row.referral.reason}` : ""}</span> : <span className="text-muted-foreground">None recorded</span>}
    </div>
    <div className="grid gap-1"><b>Payments</b>{row.payments.length ? row.payments.map((p) => <span key={p.id}>{when(p.at)} · {p.plan_id ?? "plan"} · {formatInr(p.amount_paise)} · {p.status}</span>) : <span className="text-muted-foreground">No payments</span>}</div>
    <div className="grid gap-1"><b>Commissions</b>{row.commissions.length ? row.commissions.map((c) => <div key={c.id} className="flex flex-wrap items-center justify-between gap-2">
      <span>{c.partner} · {formatInr(c.amount_paise)} · {c.status}{c.note ? ` · ${c.note}` : ""}</span>
      <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => { if (!window.confirm(`Permanently delete this ${formatInr(c.amount_paise)} commission for ${c.partner}?`)) return; void delComm({ data: { ids: [c.id] } }).then(() => { toast.success("Commission deleted"); refresh(); }).catch((e) => toast.error(errorMessage(e))); }}><Trash2 className="size-3.5" /> Delete</Button>
    </div>) : <span className="text-muted-foreground">No commissions</span>}</div>
    <div className="grid gap-1"><b>Correction history</b>{row.history.length ? row.history.map((h) => <div key={h.id} className="flex flex-wrap items-center justify-between gap-2">
      <span>{when(h.at)} · {h.action}{h.from ? ` from ${h.from}` : ""}{h.to ? ` to ${h.to}` : ""} · “{h.reason}”{h.note ? ` · note: ${h.note}` : ""} · {h.pending_rejected} cancelled, {h.commissions_created} created, {h.settled_kept} settled kept</span>
      <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => { if (!window.confirm("Permanently delete this correction history entry?")) return; void delCorr({ data: { id: h.id } }).then(() => { toast.success("History entry deleted"); refresh(); }).catch((e) => toast.error(errorMessage(e))); }}><Trash2 className="size-3.5" /> Delete</Button>
    </div>) : <span className="text-muted-foreground">No corrections yet</span>}</div>
    <form className="grid gap-2 rounded-lg bg-muted/40 p-3" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <div className="grid gap-2 sm:grid-cols-2">
        <div className="grid gap-1"><Label htmlFor={`ra-${row.id}`}>Action</Label>
          <select id={`ra-${row.id}`} className={sel} value={action} onChange={(e) => setAction(e.target.value as typeof action)}>
            {!row.referral && <option value="assign">Assign a partner</option>}
            {row.referral && <option value="reassign">Move to another partner</option>}
            {has && <option value="remove">Remove partner credit</option>}
            <option value="note">Add note only</option>
          </select></div>
        {(action === "assign" || action === "reassign") && <div className="grid gap-1"><Label htmlFor={`rc-${row.id}`}>Correct partner referral code</Label><Input id={`rc-${row.id}`} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="REF-XXXXXXXX" maxLength={40} /></div>}
      </div>
      <div className="grid gap-1"><Label htmlFor={`rr-${row.id}`}>Reason (required)</Label><Input id={`rr-${row.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></div>
      <div className="grid gap-1"><Label htmlFor={`rn-${row.id}`}>Internal admin note</Label><Textarea id={`rn-${row.id}`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={2} /></div>
      <p className="text-xs text-muted-foreground">Unsettled commissions of the old partner are cancelled. Approved or paid commissions are never reversed automatically — record a manual money adjustment for them.</p>
      <Button type="submit" variant="hero" disabled={m.isPending || reason.trim().length < 5}>{m.isPending && <Loader2 className="animate-spin" />} Save correction</Button>
    </form>
  </div>;
}
