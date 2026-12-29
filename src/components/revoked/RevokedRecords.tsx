import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, History, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog, NativeSelect, useConfirm } from "@/components/bulk-qr/distribution/shared";
import { csvDownload } from "@/lib/bulk-qr/downloads";
import { deleteRevoked, exportRevoked, getRevocationHistory, getRevokedRecords, restoreRevoked, type RevocationEvent, type RevokedData } from "@/lib/revoked.functions";

type Kind = "smart_qr" | "bulk_qr" | "smart_batch" | "bulk_batch" | "bulk_campaign" | "retired" | "recalled";
type Row = {
  id: string; kind: Kind; label: string; batch: string; batchId: string | null; campaign: string; campaignId: string | null; who: string; channel: string;
  reason: string; by: string | null; at: string | null; prev: string; current: string; lead: string; codes?: number;
};
type ViewId = "smart_codes" | "bulk_invitations" | "bulk_tokens" | "bulk_records" | "bulk_recipients" | "batches" | "bulk_batches" | "campaigns" | "retired" | "recalled" | "history" | "reports";
const VIEWS: Record<"smart" | "bulk", { id: ViewId; label: string }[]> = {
  smart: [
    { id: "smart_codes", label: "Revoked QR Codes" }, { id: "bulk_invitations", label: "Revoked Invitations" }, { id: "bulk_tokens", label: "Revoked Activation Tokens" },
    { id: "bulk_records", label: "Revoked Distribution Records" }, { id: "batches", label: "Revoked Batches" }, { id: "campaigns", label: "Revoked Campaigns" },
    { id: "retired", label: "Retired QR Codes" }, { id: "history", label: "Revocation History" }, { id: "reports", label: "Revocation Reports" },
  ],
  bulk: [
    { id: "bulk_invitations", label: "Revoked Invitations" }, { id: "bulk_records", label: "Revoked QR Distribution Records" }, { id: "bulk_recipients", label: "Revoked Recipients / Assignments" },
    { id: "campaigns", label: "Revoked Distribution Campaigns" }, { id: "bulk_batches", label: "Revoked Batch Distribution Records" }, { id: "recalled", label: "Recalled Invitations" },
    { id: "history", label: "Revocation History" }, { id: "reports", label: "Revocation Reports" },
  ],
};
const KIND_LABEL: Record<Kind, string> = { smart_qr: "Smart Connect QR", bulk_qr: "Bulk QR invitation", smart_batch: "Smart Connect batch", bulk_batch: "Bulk QR batch", bulk_campaign: "Bulk QR campaign", retired: "Retired QR", recalled: "Recalled invitation" };
const fmt = (v: string | null) => (v ? new Date(v).toLocaleString() : "—");
const RESTORABLE: Kind[] = ["smart_qr", "bulk_qr", "smart_batch", "bulk_batch", "bulk_campaign"];
const DELETABLE: Kind[] = ["smart_qr", "bulk_qr"];

function rowsFor(view: ViewId, d: RevokedData): Row[] {
  const bulk = (list: RevokedData["bulkQrs"], kind: Kind) => list.map((q): Row => ({
    id: q.id, kind, label: q.qr_id, batch: q.batch_name ?? "", batchId: q.batch_id, campaign: q.campaign_name ?? "", campaignId: q.campaign_id,
    who: q.recipient ? `${q.recipient.name} ${q.recipient.contact || q.recipient.email}`.trim() : "", channel: q.recipient?.channel ?? "",
    reason: q.reason, by: q.revoked_by, at: q.revoked_at, prev: q.status_before ?? "", current: q.status, lead: q.lead_code ?? (q.business_id ? `Business ${q.business_id}` : ""),
  }));
  switch (view) {
    case "smart_codes": return d.smartCodes.map((c) => ({ id: c.id, kind: "smart_qr", label: c.code, batch: c.batch_name ?? "", batchId: c.batch_id, campaign: "", campaignId: null, who: c.business_name ?? (c.business_id ? `Business ${c.business_id}` : "Unassigned"), channel: c.kind === "nfc" ? "NFC" : "Printed QR", reason: c.reason, by: c.revoked_by, at: c.revoked_at, prev: c.status_before ?? "", current: "revoked", lead: "" }));
    // Every bulk QR is an invitation with its own activation link, so both views list all revoked bulk QR codes.
    case "bulk_invitations": case "bulk_tokens": return bulk(d.bulkQrs, "bulk_qr");
    case "bulk_records": case "bulk_recipients": return bulk(d.bulkQrs.filter((q) => !!q.recipient), "bulk_qr");
    case "recalled": return bulk(d.recalled, "recalled");
    case "campaigns": return d.bulkCampaigns.map((c) => ({ id: c.id, kind: "bulk_campaign", label: c.name, batch: "", batchId: null, campaign: c.name, campaignId: c.id, who: "", channel: "", reason: c.reason, by: c.revoked_by, at: c.revoked_at, prev: "active", current: "revoked", lead: "", codes: c.codes }));
    case "bulk_batches": return d.bulkBatches.map((b) => ({ id: b.id, kind: "bulk_batch", label: b.name, batch: b.name, batchId: b.id, campaign: b.campaign_name ?? "", campaignId: b.campaign_id, who: "", channel: "", reason: b.reason, by: b.revoked_by, at: b.revoked_at, prev: "active", current: "revoked", lead: "", codes: b.codes }));
    case "batches": return [
      ...d.smartBatches.map((b): Row => ({ id: b.id, kind: "smart_batch", label: b.name, batch: b.name, batchId: b.id, campaign: "", campaignId: null, who: "", channel: "Smart Connect", reason: b.reason, by: b.revoked_by, at: b.revoked_at, prev: "active", current: "revoked", lead: "" })),
      ...rowsFor("bulk_batches", d),
    ];
    case "retired": return d.retired.map((c) => ({ id: c.id, kind: "retired", label: c.code, batch: c.batch_name ?? "", batchId: null, campaign: "", campaignId: null, who: "", channel: c.kind === "nfc" ? "NFC" : "Printed QR", reason: c.reason, by: null, at: c.retired_at, prev: "", current: "retired", lead: "" }));
    default: return [];
  }
}

/** Dedicated area for revoked, recalled and retired records. Normal lists never show these; every action is permission-checked on the server. */
export function RevokedRecords({ scope }: { scope: "smart" | "bulk" }) {
  const load = useServerFn(getRevokedRecords);
  const q = useQuery({ queryKey: ["revoked-records"], queryFn: () => load() });
  const [view, setView] = useState<ViewId>(VIEWS[scope][0]!.id);
  if (q.isLoading) return <p>Loading revoked records…</p>;
  if (q.error || !q.data) return <div role="alert"><p className="text-destructive">{q.error?.message ?? "Revoked records unavailable"}</p><Button variant="outline" onClick={() => void q.refetch()}>Retry</Button></div>;
  const d = q.data;
  const can = (p: string) => d.master || d.perms.includes(p);
  const views = VIEWS[scope].filter((v) => (v.id === "history" || v.id === "reports" ? can("revoked.history") || can("bulk.audit.view") : true));
  const current = views.find((v) => v.id === view) ?? views[0]!;
  return <section aria-label="Revoked records" className="space-y-3">
    <p className="text-sm text-muted-foreground">Revoked records are kept here only — they never appear in active inventory, batches, campaigns, distribution lists, selectors, counts or normal exports. History is never deleted.</p>
    <div className="flex flex-wrap gap-1" role="tablist" aria-label="Revoked record views">
      {views.map((v) => <Button key={v.id} role="tab" aria-selected={current.id === v.id} size="sm" variant={current.id === v.id ? "default" : "outline"} onClick={() => setView(v.id)}>{v.label}</Button>)}
    </div>
    <h3 className="text-lg font-semibold">{current.label}</h3>
    {current.id === "history" ? <HistoryView data={d} scope={scope} /> : current.id === "reports" ? <ReportsView data={d} scope={scope} /> : <RecordsView key={current.id} rows={rowsFor(current.id, d)} data={d} title={current.label} />}
  </section>;
}

function RecordsView({ rows, data, title }: { rows: Row[]; data: RevokedData; title: string }) {
  const qc = useQueryClient(); const restore = useServerFn(restoreRevoked); const remove = useServerFn(deleteRevoked); const exportFn = useServerFn(exportRevoked);
  const can = (p: string) => data.master || data.perms.includes(p);
  const [search, setSearch] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [reason, setReason] = useState(""); const [admin, setAdmin] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set()); const [open, setOpen] = useState<Row | null>(null); const [results, setResults] = useState<{ title: string; items: { label: string; outcome: string; reason: string }[] } | null>(null);
  const [delOpen, setDelOpen] = useState(false); const [delReason, setDelReason] = useState(""); const [typed, setTyped] = useState(""); const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const who = (id: string | null) => (id ? data.admins[id] ?? "Unknown admin" : "—");
  const admins = [...new Set(rows.map((r) => r.by).filter((x): x is string => !!x))];
  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => (!s || [r.label, r.batch, r.batchId ?? "", r.campaign, r.campaignId ?? "", r.who, r.lead].join(" ").toLowerCase().includes(s))
      && (!from || (r.at ?? "") >= from) && (!to || (r.at ?? "").slice(0, 10) <= to) && (!reason || r.reason.toLowerCase().includes(reason.toLowerCase())) && (!admin || r.by === admin));
  }, [rows, search, from, to, reason, admin]);
  const picked = list.filter((r) => selected.has(r.id));
  const restorable = picked.filter((r) => RESTORABLE.includes(r.kind));
  const deletable = picked.filter((r) => DELETABLE.includes(r.kind));
  const refresh = () => qc.invalidateQueries({ queryKey: ["revoked-records"] }).then(() => Promise.all([qc.invalidateQueries({ queryKey: ["bulk-distribution"] }), qc.invalidateQueries({ queryKey: ["bulk-qr-admin"] }), qc.invalidateQueries({ queryKey: ["sc"] }), qc.invalidateQueries({ queryKey: ["revocation-history"] })]));

  async function runRestore() {
    const byKind = new Map<Kind, string[]>();
    for (const r of restorable) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r.id]);
    const items: { label: string; outcome: string; reason: string }[] = [];
    for (const [kind, ids] of byKind) for (let i = 0; i < ids.length; i += 100) {
      const out = await restore({ data: { kind: kind as "bulk_qr", ids: ids.slice(i, i + 100) } });
      const names = new Map(rows.map((r) => [r.id, r.label]));
      items.push(...out.map((o) => ({ label: names.get(o.id) ?? o.label, outcome: o.outcome, reason: o.reason })));
    }
    setResults({ title: "Restore results", items }); setSelected(new Set()); await refresh();
  }
  async function runDelete() {
    setBusy(true);
    try {
      const items: { label: string; outcome: string; reason: string }[] = [];
      for (const kind of ["bulk_qr", "smart_qr"] as const) {
        const ids = deletable.filter((r) => r.kind === kind).map((r) => r.id);
        for (let i = 0; i < ids.length; i += 500) items.push(...(await remove({ data: { kind, ids: ids.slice(i, i + 500), reason: delReason.trim() } })).map((o) => ({ label: o.label, outcome: o.outcome, reason: o.reason })));
      }
      setResults({ title: "Moved to Deleted", items }); setSelected(new Set()); setDelOpen(false); setDelReason(""); setTyped(""); await refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Delete failed"); } finally { setBusy(false); }
  }
  async function doExport() {
    try {
      await exportFn(); // the server checks the export permission
      const out = picked.length ? picked : list;
      csvDownload(`${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`, [["Type", "Record", "Batch", "Batch ID", "Campaign", "Campaign ID", "Recipient / business", "Channel", "Reason", "Revoked by", "Date", "Previous status", "Current status", "Lead / business ref"],
        ...out.map((r) => [KIND_LABEL[r.kind], r.label, r.batch, r.batchId ?? "", r.campaign, r.campaignId ?? "", r.who, r.channel, r.reason, who(r.by), r.at ?? "", r.prev, r.current, r.lead])]);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Export not allowed"); }
  }
  const restoreText = restorable.some((r) => r.kind === "bulk_qr") ? "Each restored invitation gets a brand-new secure activation link — the old link never works again. " : "";
  return <div className="space-y-3">
    <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
      <div className="col-span-2"><Label htmlFor="rv-search" className="text-xs">Search QR ID, batch, campaign or business</Label><Input id="rv-search" className="h-9" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <div><Label htmlFor="rv-from" className="text-xs">Revoked from</Label><Input id="rv-from" type="date" className="h-9" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
      <div><Label htmlFor="rv-to" className="text-xs">Revoked to</Label><Input id="rv-to" type="date" className="h-9" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      <div><Label htmlFor="rv-reason" className="text-xs">Reason contains</Label><Input id="rv-reason" className="h-9" value={reason} onChange={(e) => setReason(e.target.value)} /></div>
      <NativeSelect id="rv-admin" label="Administrator" value={admin} onChange={setAdmin}><option value="">All</option>{admins.map((a) => <option key={a} value={a}>{who(a)}</option>)}</NativeSelect>
    </div>
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2 text-sm">
      <span>{picked.length} selected of {list.length}</span>
      <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(list.map((r) => r.id)))} disabled={!list.length}>Select all {list.length}</Button>
      {can("revoked.restore") && <Button size="sm" variant="outline" disabled={!restorable.length} onClick={() => confirm.ask({ title: `Restore ${restorable.length} record(s)?`, description: `${restoreText}Each record is checked first (ownership, batch, campaign and reuse). Activated business QR codes are never returned to unclaimed stock, and anything unsafe is skipped with the reason. Smart Connect codes come back switched off.`, confirmLabel: `Restore ${restorable.length}`, run: () => runRestore().catch((e: unknown) => { toast.error(e instanceof Error ? e.message : "Restore failed"); }) })}><RotateCcw /> Restore {restorable.length || ""}</Button>}
      {can("revoked.delete") && <Button size="sm" variant="destructive" disabled={!deletable.length} onClick={() => setDelOpen(true)}><Trash2 /> Move to Deleted {deletable.length || ""}</Button>}
      {can("revoked.export") && <Button size="sm" variant="outline" disabled={!list.length} onClick={() => void doExport()}><Download /> Export {picked.length ? picked.length : list.length}</Button>}
    </div>
    {list.length === 0 ? <p className="text-sm text-muted-foreground">No records in “{title}”.</p> : <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full min-w-[980px] text-left text-sm">
        <thead className="text-xs text-muted-foreground"><tr><th className="p-2"><Checkbox aria-label="Select all shown" checked={list.length > 0 && list.every((r) => selected.has(r.id))} onCheckedChange={(v) => setSelected(v ? new Set(list.map((r) => r.id)) : new Set())} /></th><th className="p-2">Record</th><th className="p-2">Batch</th><th className="p-2">Campaign</th><th className="p-2">Recipient / business</th><th className="p-2">Channel</th><th className="p-2">Reason</th><th className="p-2">Revoked by</th><th className="p-2">Date</th><th className="p-2">Status</th><th className="p-2" /></tr></thead>
        <tbody>{list.slice(0, 500).map((r) => <tr key={r.id} className="border-t border-border align-top">
          <td className="p-2"><Checkbox aria-label={`Select ${r.label}`} checked={selected.has(r.id)} onCheckedChange={(v) => setSelected((old) => { const n = new Set(old); if (v) n.add(r.id); else n.delete(r.id); return n; })} /></td>
          <td className="p-2"><p className="font-mono text-xs">{r.label}</p><p className="text-xs text-muted-foreground">{KIND_LABEL[r.kind]}{r.codes !== undefined ? ` · ${r.codes} revoked code(s)` : ""}</p></td>
          <td className="p-2">{r.batch || "—"}</td><td className="p-2">{r.campaign || "—"}</td><td className="p-2">{r.who || "—"}{r.lead && <p className="text-xs text-muted-foreground">{r.lead}</p>}</td><td className="p-2">{r.channel || "—"}</td>
          <td className="min-w-40 max-w-56 p-2">{r.reason || "—"}</td><td className="p-2">{who(r.by)}</td><td className="p-2 whitespace-nowrap">{fmt(r.at)}</td>
          <td className="p-2 text-xs">{r.prev ? `${r.prev} → ` : ""}<b>{r.current}</b></td>
          <td className="p-2"><Button size="sm" variant="ghost" onClick={() => setOpen(r)}>View details</Button></td>
        </tr>)}</tbody>
      </table>
      {list.length > 500 && <p className="p-2 text-xs text-muted-foreground">Showing the first 500 of {list.length}. Narrow the search or export the full list.</p>}
    </div>}
    {open && <DetailsDialog row={open} data={data} who={who} onClose={() => setOpen(null)} />}
    <ConfirmDialog open={delOpen} title={`Move ${deletable.length} revoked QR code(s) to Deleted?`} description="They leave the revoked list and go to Deleted QR codes. QR IDs are never reused and all history is kept. Permanent removal stays switched off until a retention period is set." confirmLabel={`Move ${deletable.length} to Deleted`} danger busy={busy}
      disabled={delReason.trim().length < 3 || typed.trim() !== String(deletable.length)} onCancel={() => setDelOpen(false)} onConfirm={() => void runDelete()}>
      <div className="space-y-2"><div><Label htmlFor="rv-del-reason">Reason (required)</Label><Input id="rv-del-reason" value={delReason} maxLength={300} onChange={(e) => setDelReason(e.target.value)} /></div>
        <div><Label htmlFor="rv-del-typed">Type <b>{deletable.length}</b> to confirm</Label><Input id="rv-del-typed" inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} /></div></div>
    </ConfirmDialog>
    {confirm.node}
    <Dialog open={!!results} onOpenChange={(o) => { if (!o) setResults(null); }}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg"><DialogHeader><DialogTitle>{results?.title}</DialogTitle><DialogDescription>{results?.items.filter((i) => i.outcome === "processed").length ?? 0} done · {results?.items.filter((i) => i.outcome !== "processed").length ?? 0} not processed</DialogDescription></DialogHeader>
        <ul aria-label="Results" className="space-y-1 text-sm">{results?.items.map((i, n) => <li key={n} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-border py-1"><span className="min-w-0"><span className="font-mono text-xs">{i.label}</span>{i.reason ? ` — ${i.reason}` : ""}</span><span className="text-xs">{i.outcome}</span></li>)}</ul>
        <DialogFooter><Button onClick={() => setResults(null)}>Close</Button></DialogFooter></DialogContent>
    </Dialog>
  </div>;
}

function useHistory(enabled: boolean) {
  const load = useServerFn(getRevocationHistory);
  return useQuery({ queryKey: ["revocation-history"], enabled, queryFn: () => load({ data: { module: "all" } }) });
}

function DetailsDialog({ row, data, who, onClose }: { row: Row; data: RevokedData; who: (id: string | null) => string; onClose: () => void }) {
  const canHistory = data.master || data.perms.includes("revoked.history") || data.perms.includes("bulk.audit.view");
  const h = useHistory(canHistory);
  const events = (h.data ?? []).filter((e) => e.target_label === row.label || (row.batchId && e.batch_id === row.batchId && e.target_type === "batch" && row.kind.endsWith("batch")) || (row.campaignId && e.campaign_id === row.campaignId && e.target_type === "campaign" && row.kind === "bulk_campaign"));
  return <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
      <DialogHeader><DialogTitle className="font-mono">{row.label}</DialogTitle><DialogDescription>{KIND_LABEL[row.kind]}</DialogDescription></DialogHeader>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        {([["Batch", `${row.batch || "—"}${row.batchId ? ` (${row.batchId})` : ""}`], ["Campaign", `${row.campaign || "—"}${row.campaignId ? ` (${row.campaignId})` : ""}`], ["Recipient / business", row.who || "—"], ["Channel", row.channel || "—"], ["Lead / business reference", row.lead || "—"], ["Revocation reason", row.reason || "—"], ["Revoked by", who(row.by)], ["Revocation date", fmt(row.at)], ["Previous status", row.prev || "—"], ["Current status", row.current]] as const).map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 break-words">{v}</dd></div>)}
      </dl>
      <h4 className="mt-2 flex items-center gap-1 font-semibold"><History className="size-4" /> Revocation history</h4>
      {!canHistory ? <p className="text-sm text-muted-foreground">You need permission to view revocation history.</p> : h.isLoading ? <p className="text-sm">Loading…</p> : events.length === 0 ? <p className="text-sm text-muted-foreground">No recorded changes yet.</p>
        : <ul className="space-y-1 text-sm">{events.map((e) => <li key={e.id} className="border-b border-border py-1"><b>{e.action.replace("_", " ")}</b> · {e.prev_status || "—"} → {e.new_status || "—"} · {e.result} · {who(e.actor)} ({e.actor_role}) · {fmt(e.at)}{e.reason && <p className="text-xs text-muted-foreground">{e.reason}</p>}</li>)}</ul>}
      <DialogFooter><Button onClick={onClose}>Close</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function HistoryView({ data, scope }: { data: RevokedData; scope: "smart" | "bulk" }) {
  const h = useHistory(true);
  const [module, setModule] = useState<string>(scope); const [action, setAction] = useState(""); const [admin, setAdmin] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [search, setSearch] = useState("");
  const who = (id: string | null) => (id ? data.admins[id] ?? "Unknown admin" : "—");
  if (h.isLoading) return <p>Loading history…</p>;
  if (h.error) return <p role="alert" className="text-destructive">{h.error.message}</p>;
  const all = h.data ?? [];
  const list = all.filter((e) => (!module || e.module === module) && (!action || e.action === action) && (!admin || e.actor === admin) && (!from || e.at >= from) && (!to || e.at.slice(0, 10) <= to)
    && (!search || `${e.target_label} ${e.batch_id ?? ""} ${e.campaign_id ?? ""} ${e.business_id ?? ""}`.toLowerCase().includes(search.toLowerCase())));
  const actions = [...new Set(all.map((e) => e.action))]; const admins = [...new Set(all.map((e) => e.actor).filter((x): x is string => !!x))];
  const canExport = data.master || data.perms.includes("revoked.export");
  return <div className="space-y-3">
    <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
      <div className="col-span-2"><Label htmlFor="rh-search" className="text-xs">Search QR ID, batch, campaign or business</Label><Input id="rh-search" className="h-9" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <NativeSelect id="rh-module" label="Module" value={module} onChange={setModule}><option value="">Both</option><option value="smart">Smart Connect</option><option value="bulk">Bulk QR Distribution</option></NativeSelect>
      <NativeSelect id="rh-action" label="Action" value={action} onChange={setAction}><option value="">All</option>{actions.map((a) => <option key={a} value={a}>{a}</option>)}</NativeSelect>
      <NativeSelect id="rh-admin" label="Administrator" value={admin} onChange={setAdmin}><option value="">All</option>{admins.map((a) => <option key={a} value={a}>{who(a)}</option>)}</NativeSelect>
      <div className="grid min-w-0 grid-cols-1 gap-1 sm:grid-cols-2"><div className="min-w-0"><Label htmlFor="rh-from" className="text-xs">From</Label><Input id="rh-from" type="date" className="h-9" value={from} onChange={(e) => setFrom(e.target.value)} /></div><div className="min-w-0"><Label htmlFor="rh-to" className="text-xs">To</Label><Input id="rh-to" type="date" className="h-9" value={to} onChange={(e) => setTo(e.target.value)} /></div></div>
    </div>
    {canExport && <Button size="sm" variant="outline" disabled={!list.length} onClick={() => csvDownload("revocation-history.csv", [["Date", "Module", "Action", "Record", "Batch ID", "Campaign ID", "Business ID", "Previous", "New", "Reason", "Result", "Admin", "Role", "Permission"], ...list.map((e) => [e.at, e.module, e.action, e.target_label, e.batch_id ?? "", e.campaign_id ?? "", e.business_id ?? "", e.prev_status, e.new_status, e.reason, e.result, who(e.actor), e.actor_role, e.permission])])}><Download /> Export {list.length}</Button>}
    <HistoryTable list={list} who={who} />
  </div>;
}

function HistoryTable({ list, who }: { list: RevocationEvent[]; who: (id: string | null) => string }) {
  if (!list.length) return <p className="text-sm text-muted-foreground">No revocation history matches.</p>;
  return <div className="overflow-x-auto rounded-md border border-border"><table className="w-full min-w-[900px] text-left text-sm">
    <thead className="text-xs text-muted-foreground"><tr><th className="p-2">Date</th><th className="p-2">Module</th><th className="p-2">Action</th><th className="p-2">Record</th><th className="p-2">Status</th><th className="p-2">Reason</th><th className="p-2">Result</th><th className="p-2">Admin (role)</th></tr></thead>
    <tbody>{list.slice(0, 500).map((e) => <tr key={e.id} className="border-t border-border"><td className="p-2 whitespace-nowrap">{fmt(e.at)}</td><td className="p-2">{e.module === "smart" ? "Smart Connect" : e.module === "bulk" ? "Bulk QR" : "Admin"}</td><td className="p-2">{e.action}</td><td className="p-2 font-mono text-xs">{e.target_label || e.target_type}</td><td className="p-2 text-xs">{e.prev_status || "—"} → {e.new_status || "—"}</td><td className="max-w-56 p-2">{e.reason || "—"}</td><td className="p-2">{e.result}</td><td className="p-2">{who(e.actor)} <span className="text-xs text-muted-foreground">({e.actor_role})</span></td></tr>)}</tbody>
  </table>{list.length > 500 && <p className="p-2 text-xs text-muted-foreground">Showing the latest 500 of {list.length}. Export for the full list.</p>}</div>;
}

function ReportsView({ data, scope }: { data: RevokedData; scope: "smart" | "bulk" }) {
  const h = useHistory(true);
  const who = (id: string | null) => (id ? data.admins[id] ?? "Unknown admin" : "—");
  const events = (h.data ?? []).filter((e) => e.module === scope && e.target_type === "qr");
  const tally = (pick: (e: RevocationEvent) => string, filter: (e: RevocationEvent) => boolean) => { const m = new Map<string, number>(); for (const e of events.filter(filter)) m.set(pick(e), (m.get(pick(e)) ?? 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const revokes = (e: RevocationEvent) => e.action === "revoke" && e.result === "ok";
  const restores = (e: RevocationEvent) => (e.action === "restore" || e.action === "restore_revoked") && e.result === "ok";
  const cards: [string, number][] = scope === "smart"
    ? [["Revoked QR codes now", data.smartCodes.length], ["Revoked batches now", data.smartBatches.length], ["Retired codes", data.retired.length], ["Revocations recorded", events.filter(revokes).length], ["Restorations recorded", events.filter(restores).length]]
    : [["Revoked invitations now", data.bulkQrs.length], ["Recalled invitations now", data.recalled.length], ["Revoked campaigns now", data.bulkCampaigns.length], ["Revoked batches now", data.bulkBatches.length], ["Revocations recorded", events.filter(revokes).length], ["Restorations recorded", events.filter(restores).length]];
  if (h.isLoading) return <p>Loading reports…</p>;
  return <div className="space-y-4">
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-6">{cards.map(([l, v]) => <div key={l} className="rounded-md border border-border p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="text-2xl font-semibold">{v}</p></div>)}</div>
    <div className="grid gap-3 md:grid-cols-3">
      <Tally title="Revocations by month" rows={tally((e) => e.at.slice(0, 7), revokes)} />
      <Tally title="Revocations by reason" rows={tally((e) => e.reason || "No reason recorded", revokes)} />
      <Tally title="Revocations by administrator" rows={tally((e) => who(e.actor), revokes)} />
    </div>
  </div>;
}
function Tally({ title, rows }: { title: string; rows: [string, number][] }) {
  return <div className="rounded-md border border-border p-3"><h4 className="text-sm font-semibold">{title}</h4>{rows.length === 0 ? <p className="text-sm text-muted-foreground">Nothing recorded yet.</p> : <ul className="mt-1 space-y-1 text-sm">{rows.slice(0, 12).map(([k, v]) => <li key={k} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2"><span className="truncate">{k}</span><b>{v}</b></li>)}</ul>}</div>;
}
