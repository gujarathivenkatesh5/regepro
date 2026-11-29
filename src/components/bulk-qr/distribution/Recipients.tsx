import { useState } from "react";
import Papa from "papaparse";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { distAction, importContacts, removeContact, saveContact, type DistContact, type DistributionData } from "@/lib/bulk-qr/distribution.functions";
import { STAGE_LABEL, type DistRow } from "@/lib/bulk-qr/distribution";
import { csvDownload } from "@/lib/bulk-qr/downloads";
import { fmt, useConfirm, useRefreshDistribution } from "./shared";

const blank = { name: "", mobile: "", email: "", business_name: "", city: "", notes: "", opted_out: false };
export function RecipientManager({ data, rows }: { data: DistributionData; rows: DistRow[] }) {
  const save = useServerFn(saveContact), remove = useServerFn(removeContact), bulkImport = useServerFn(importContacts), run = useServerFn(distAction);
  const refresh = useRefreshDistribution(); const confirm = useConfirm();
  const [edit, setEdit] = useState<{ id?: string; c: typeof blank } | null>(null); const [search, setSearch] = useState(""); const [view, setView] = useState<DistContact | null>(null); const [busy, setBusy] = useState(false);
  const list = data.contacts.filter((c) => `${c.name} ${c.mobile} ${c.email} ${c.business_name} ${c.city}`.toLowerCase().includes(search.toLowerCase()));
  const recordsFor = (c: DistContact) => data.records.filter((r) => (c.mobile && r.contact.replace(/\D/g, "").endsWith(c.mobile)) || (c.email && r.email.toLowerCase() === c.email.toLowerCase()));
  const leadsFor = (c: DistContact) => data.leads.filter((l) => c.mobile && l.mobile === c.mobile);
  async function submit() {
    if (!edit) return;
    setBusy(true);
    try { await save({ data: edit.id ? { id: edit.id, contact: edit.c } : { contact: edit.c } }); toast.success("Recipient saved"); setEdit(null); await refresh(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); } finally { setBusy(false); }
  }
  function onFile(file: File) {
    Papa.parse<Record<string, string>>(file, { header: true, skipEmptyLines: true, complete: (res) => {
      const pick = (r: Record<string, string>, keys: string[]) => { for (const k of Object.keys(r)) if (keys.includes(k.trim().toLowerCase())) return String(r[k] ?? "").trim(); return ""; };
      const rowsIn = res.data.map((r) => ({ name: pick(r, ["name", "recipient", "contact name"]), mobile: pick(r, ["mobile", "phone", "contact", "whatsapp", "number"]), email: pick(r, ["email", "e-mail"]), business_name: pick(r, ["business", "business name", "company"]), city: pick(r, ["city", "town"]) })).slice(0, 2000);
      if (!rowsIn.length) { toast.error("No rows found. Use columns: name, mobile, email, business, city"); return; }
      setBusy(true);
      void bulkImport({ data: { rows: rowsIn } }).then(async (r) => { toast.success(`${r.added} added · ${r.duplicates} duplicates skipped · ${r.invalid} invalid`); await refresh(); }).catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Import failed")).finally(() => setBusy(false));
    } });
  }
  async function assignQr(c: DistContact) {
    const qr = rows.find((r) => r.state === "unassigned" && (r.campaign?.status ?? "active") === "active");
    if (!qr) { toast.error("No unassigned QR codes available. Generate a batch first."); return; }
    const out = await run({ data: { action: "edit", createOnly: true, ids: [qr.id], payload: { name: c.name || c.business_name, contact: c.mobile, email: c.email, channel: c.mobile ? "whatsapp" : "email" } } });
    if (out.results[0]?.outcome !== "processed") { toast.error(out.results[0]?.reason || "Not assigned"); return; }
    toast.success(`${qr.qr_id} assigned to ${c.name || c.mobile}`); await refresh();
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-end gap-2">
      <div><Label htmlFor="rcp-search" className="text-xs">Search recipients</Label><Input id="rcp-search" className="h-9" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <Button size="sm" onClick={() => setEdit({ c: { ...blank } })}>Add recipient</Button>
      <Label htmlFor="rcp-import" className="inline-flex h-8 cursor-pointer items-center rounded-md border border-input px-3 text-sm">{busy ? "Working…" : "Import CSV"}</Label>
      <input id="rcp-import" type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
      <Button size="sm" variant="outline" onClick={() => csvDownload("recipients.csv", [["Name", "Mobile", "Email", "Business", "City", "Opted out", "Assigned QR codes", "Notes"], ...list.map((c) => [c.name, c.mobile, c.email, c.business_name, c.city, c.opted_out ? "yes" : "no", recordsFor(c).length, c.notes])])}>Export</Button>
    </div>
    <p className="text-xs text-muted-foreground">Excel files: save as CSV first. Rows with a mobile number already in the directory are skipped as duplicates.</p>
    {list.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No recipients yet.</p> :
      <div className="grid gap-2">{list.slice(0, 300).map((c) => { const recs = recordsFor(c); return <article key={c.id} className="grid grid-cols-1 gap-2 rounded-md border border-border p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0"><p className="truncate font-medium">{c.name || c.business_name || "Unnamed"}{c.opted_out && <span className="ml-2 text-xs text-destructive">opted out</span>}</p><p className="text-xs text-muted-foreground">{c.mobile} {c.email} {c.city && `· ${c.city}`} · {recs.length} QR assigned · {leadsFor(c)[0] ? STAGE_LABEL[leadsFor(c)[0]!.stage] : "not registered"}</p></div>
        <div className="flex flex-wrap gap-1"><Button size="sm" variant="outline" onClick={() => setView(c)}>View</Button><Button size="sm" variant="outline" onClick={() => setEdit({ id: c.id, c: { name: c.name, mobile: c.mobile, email: c.email, business_name: c.business_name, city: c.city, notes: c.notes, opted_out: c.opted_out } })}>Edit</Button>
          <Button size="sm" variant="outline" disabled={c.opted_out} onClick={() => void assignQr(c)}>Assign QR</Button>
          <Button size="sm" variant="ghost" onClick={() => confirm.ask({ title: `Remove ${c.name || c.mobile}?`, description: "Removes the recipient from the directory. QR codes already assigned and their history are kept.", confirmLabel: "Remove", danger: true, run: async () => { try { await remove({ data: { id: c.id } }); toast.success("Recipient removed"); await refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } } })}>Remove</Button></div>
      </article>; })}</div>}
    {edit && <Dialog open onOpenChange={(o) => { if (!o) setEdit(null); }}><DialogContent className="sm:max-w-lg"><DialogHeader><DialogTitle>{edit.id ? "Edit recipient" : "Add recipient"}</DialogTitle></DialogHeader>
      <div className="grid gap-3 sm:grid-cols-2">{([["name", "Name"], ["mobile", "Mobile number"], ["email", "Email"], ["business_name", "Business name"], ["city", "City"]] as const).map(([k, l]) => <div key={k}><Label htmlFor={`rcp-${k}`}>{l}</Label><Input id={`rcp-${k}`} value={edit.c[k]} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, [k]: e.target.value } })} /></div>)}
        <div className="sm:col-span-2"><Label htmlFor="rcp-notes">Follow-up notes</Label><Textarea id="rcp-notes" value={edit.c.notes} maxLength={2000} onChange={(e) => setEdit({ ...edit, c: { ...edit.c, notes: e.target.value } })} /></div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><Checkbox checked={edit.c.opted_out} onCheckedChange={(v) => setEdit({ ...edit, c: { ...edit.c, opted_out: v === true } })} />Do not contact (communication preference)</label></div>
      <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button disabled={busy} onClick={() => void submit()}>Save recipient</Button></DialogFooter></DialogContent></Dialog>}
    {view && <Dialog open onOpenChange={(o) => { if (!o) setView(null); }}><DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg"><DialogHeader><DialogTitle>{view.name || view.mobile}</DialogTitle></DialogHeader>
      <h3 className="font-semibold">Assigned QR codes & sent invitations</h3>
      <ul className="space-y-1 text-sm">{recordsFor(view).map((r) => <li key={r.id}><span className="font-mono">{data.inventory.find((q) => q.id === r.qr_id)?.qr_id}</span> · {r.channel} · sent {r.send_count}× {r.last_sent_at ? `(last ${fmt(r.last_sent_at)})` : ""} · {r.status}</li>)}{!recordsFor(view).length && <li className="text-muted-foreground">None yet.</li>}</ul>
      <h3 className="font-semibold">Registration & activation</h3>
      <ul className="space-y-1 text-sm">{leadsFor(view).map((l) => <li key={l.id}><span className="font-mono">{l.lead_code}</span> · {STAGE_LABEL[l.stage]} · {fmt(l.created_at)}</li>)}{!leadsFor(view).length && <li className="text-muted-foreground">Not registered.</li>}</ul>
      {view.notes && <><h3 className="font-semibold">Notes</h3><p className="whitespace-pre-wrap text-sm">{view.notes}</p></>}
    </DialogContent></Dialog>}
    {confirm.node}
  </div>;
}
