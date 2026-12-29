import { useEffect, useMemo, useState } from "react";
import { parseWhatsAppNumber, whatsappFieldValue } from "@/lib/whatsapp";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { deleteBulkQrLeads, getLeadActivity, updateLead, type DistributionData } from "@/lib/bulk-qr/distribution.functions";
import { FOLLOW_LABEL, LEAD_VIEWS, STAGE_LABEL, type FollowStatus, type Lead, type LeadViewId } from "@/lib/bulk-qr/distribution";
import { csvDownload } from "@/lib/bulk-qr/downloads";
import { NativeSelect, fmt, useRefreshDistribution } from "./shared";

export function LeadsSection({ view, data, focus, onFocusDone }: { view: LeadViewId; data: DistributionData; focus: string | undefined; onFocusDone: () => void }) {
  const [search, setSearch] = useState(""); const [product, setProduct] = useState(""); const [stage, setStage] = useState(""); const [campaign, setCampaign] = useState(""); const [batch, setBatch] = useState(""); const [place, setPlace] = useState(""); const [source, setSource] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const [open, setOpen] = useState<Lead | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [deleting, setDeleting] = useState(false);
  const removeLeads = useServerFn(deleteBulkQrLeads);
  const refresh = useRefreshDistribution();
  useEffect(() => { if (focus) { const l = data.leads.find((x) => x.id === focus); if (l) setOpen(l); onFocusDone(); } }, [focus, data.leads, onFocusDone]);
  const def = LEAD_VIEWS.find((v) => v.id === view) ?? LEAD_VIEWS[0];
  const now = Date.now();
  const list = useMemo(() => { const s = search.trim().toLowerCase(); return data.leads.filter((l) => def.test(l, now)
    && (!s || `${l.name} ${l.mobile} ${l.lead_code} ${l.owner}`.toLowerCase().includes(s)) && (!product || l.product === product) && (!stage || l.stage === stage)
    && (!campaign || l.campaign_id === campaign) && (!batch || l.batch_id === batch) && (!place || `${l.state} ${l.district} ${l.city} ${l.locality}`.toLowerCase().includes(place.toLowerCase()))
    && (!source || l.source === source) && (!from || l.created_at >= from) && (!to || l.created_at.slice(0, 10) <= to)); }, [data.leads, def, now, search, product, stage, campaign, batch, place, source, from, to]);
  const shown = useMemo(() => list.slice(0, 300), [list]);
  const shownIds = useMemo(() => shown.map((l) => l.id), [shown]);
  const selectedIds = useMemo(() => { const live = new Set(data.leads.map((l) => l.id)); return [...selected].filter((id) => live.has(id)); }, [selected, data.leads]);
  const allShownSelected = shownIds.length > 0 && shownIds.every((id) => selected.has(id));
  function toggleLead(id: string) { setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
  function toggleAllShown() { setSelected((prev) => { const next = new Set(prev); if (allShownSelected) { for (const id of shownIds) next.delete(id); } else { for (const id of shownIds) next.add(id); } return next; }); }
  async function handleDelete(ids: string[], label: string) {
    if (!data.master || ids.length === 0) return;
    if (!window.confirm(`Permanently delete ${label}? Their activity timeline will also be deleted (a snapshot is kept in Audit Logs).`)) return;
    setDeleting(true);
    try {
      const res = await removeLeads({ data: { ids, reason: "Deleted by Master Admin from Bulk QR Leads" } });
      setSelected((prev) => { const next = new Set(prev); for (const id of ids) next.delete(id); return next; });
      if (open && ids.includes(open.id)) setOpen(null);
      toast.success(`Deleted ${res.deleted} lead${res.deleted === 1 ? "" : "s"}`);
      await refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Delete failed"); } finally { setDeleting(false); }
  }
  const qrId = (id: string | null) => data.inventory.find((q) => q.id === id)?.qr_id ?? "";
  function exportCsv() {
    csvDownload("leads.csv", [["Lead ID", "Business", "Category", "Owner", "Mobile", "WhatsApp", "Email", "State", "District", "City", "Locality", "Address", "Website", "Google review URL", "Product", "Stage", "Follow-up status", "QR ID", "Batch", "Campaign", "Source", "Channel", "Salesperson", "Follow-up date", "Enquiry notes", "Registered", "Activated", "Paid", "Created"],
      ...list.map((l) => [l.lead_code, l.name, l.category, l.owner, l.mobile, l.whatsapp, l.email, l.state, l.district, l.city, l.locality, l.address, l.website, l.google_url, l.product, STAGE_LABEL[l.stage], FOLLOW_LABEL[l.follow_status], qrId(l.inventory_id), data.batches.find((b) => b.id === l.batch_id)?.name ?? "", data.campaigns.find((c) => c.id === l.campaign_id)?.name ?? "", l.source, l.channel, data.salespeople.find((p) => p.id === l.assigned_to)?.email ?? "", l.follow_up_at ?? "", l.enquiry_notes, l.registered_at ?? "", l.activated_at ?? "", l.paid_at ?? "", l.created_at])]);
  }
  const sources = [...new Set(data.leads.map((l) => l.source))];
  return <div className="space-y-3">
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
      <div className="sm:col-span-2"><Label htmlFor="lead-search" className="text-xs">Search business, mobile or Lead ID</Label><Input id="lead-search" className="h-9" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <NativeSelect id="lead-product" label="Product" value={product} onChange={setProduct}><option value="">All</option><option value="basic">Free Basic</option><option value="smart">Smart AI</option></NativeSelect>
      <NativeSelect id="lead-stage" label="Status" value={stage} onChange={setStage}><option value="">All</option>{Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>
      <NativeSelect id="lead-source" label="Source" value={source} onChange={setSource}><option value="">All</option>{sources.map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}</NativeSelect>
      <NativeSelect id="lead-campaign" label="Campaign" value={campaign} onChange={setCampaign}><option value="">All</option>{data.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
      <NativeSelect id="lead-batch" label="Batch" value={batch} onChange={setBatch}><option value="">All</option>{data.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</NativeSelect>
      <div><Label htmlFor="lead-place" className="text-xs">Location</Label><Input id="lead-place" className="h-9" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="State, district or city" /></div>
      <div><Label htmlFor="lead-from" className="text-xs">From</Label><Input id="lead-from" type="date" className="h-9" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
      <div><Label htmlFor="lead-to" className="text-xs">To</Label><Input id="lead-to" type="date" className="h-9" value={to} onChange={(e) => setTo(e.target.value)} /></div>
    </div>
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span role="status" className="tabular-nums">{list.length > shown.length ? `Showing ${shown.length} of ${list.length} lead(s)` : `${list.length} lead(s)`}</span>
      <Button size="sm" variant="outline" onClick={exportCsv}>Export CSV</Button>
      {data.master && selectedIds.length > 0 && <>
        <Button size="sm" variant="destructive" disabled={deleting} onClick={() => void handleDelete(selectedIds, `${selectedIds.length} selected lead${selectedIds.length === 1 ? "" : "s"}`)}>
          {deleting ? "Deleting…" : `Delete selected (${selectedIds.length})`}
        </Button>
        <Button size="sm" variant="ghost" disabled={deleting} onClick={() => setSelected(new Set())}>Clear selection</Button>
      </>}
    </div>
    {list.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No leads in “{def.label}”.</p> :
    <div className="overflow-x-auto rounded-md border border-border"><table className="w-full text-sm"><thead className="hidden bg-muted/40 text-left text-xs md:table-header-group"><tr>
      {data.master && <th className="w-9 p-2"><input type="checkbox" aria-label="Select all shown leads" checked={allShownSelected} onChange={toggleAllShown} disabled={deleting || shownIds.length === 0} /></th>}
      {["Lead ID", "Business", "Mobile", "Location", "Product / stage", "Follow-up", "QR / campaign", "Created", ""].map((h) => <th key={h} className="p-2">{h}</th>)}
    </tr></thead>
      <tbody>{shown.map((l) => <tr key={l.id} className="block border-t border-border p-2 md:table-row md:p-0">
        {data.master && <td className="inline-block p-1 align-middle md:table-cell md:p-2"><input type="checkbox" aria-label={`Select lead ${l.lead_code}`} checked={selected.has(l.id)} onChange={() => toggleLead(l.id)} disabled={deleting} /></td>}
        <td className="inline-block p-1 font-mono text-xs md:table-cell md:p-2">{l.lead_code}</td>
        <td className="block p-1 md:table-cell md:p-2"><span className="font-medium">{l.name || "—"}</span>{l.possible_duplicate && <span className="ml-1 text-xs text-destructive">possible duplicate</span>}<span className="block text-xs text-muted-foreground">{l.owner}</span></td>
        <td className="inline-block p-1 md:table-cell md:p-2">{l.mobile}</td>
        <td className="block p-1 text-xs md:table-cell md:p-2">{[l.city, l.district, l.state].filter(Boolean).join(", ") || "—"}</td>
        <td className="block p-1 text-xs md:table-cell md:p-2">{l.product === "smart" ? "Smart AI" : l.product === "basic" ? "Free Basic" : "—"}<span className="block">{STAGE_LABEL[l.stage]}</span></td>
        <td className="inline-block p-1 text-xs md:table-cell md:p-2">{FOLLOW_LABEL[l.follow_status]}{l.follow_up_at && <span className="block">{fmt(l.follow_up_at)}</span>}</td>
        <td className="block p-1 text-xs md:table-cell md:p-2"><span className="font-mono">{qrId(l.inventory_id)}</span><span className="block text-muted-foreground">{data.campaigns.find((c) => c.id === l.campaign_id)?.name ?? ""}</span></td>
        <td className="inline-block p-1 text-xs md:table-cell md:p-2">{fmt(l.created_at)}</td>
        <td className="inline-block p-1 md:table-cell md:p-2"><div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" onClick={() => setOpen(l)} aria-label={`Open lead ${l.lead_code}`}>Open</Button>
          {data.master && <Button size="sm" variant="destructive" disabled={deleting} onClick={() => void handleDelete([l.id], `lead ${l.lead_code}`)} aria-label={`Delete lead ${l.lead_code}`}>Delete</Button>}
        </div></td>
      </tr>)}</tbody></table></div>}
    {open && <LeadDialog lead={data.leads.find((x) => x.id === open.id) ?? open} data={data} onClose={() => setOpen(null)} />}
  </div>;
}

function LeadDialog({ lead, data, onClose }: { lead: Lead; data: DistributionData; onClose: () => void }) {
  const update = useServerFn(updateLead), activity = useServerFn(getLeadActivity), removeLeads = useServerFn(deleteBulkQrLeads); const refresh = useRefreshDistribution(); const qc = useQueryClient();
  const hist = useQuery({ queryKey: ["bulk-lead-activity", lead.id], queryFn: () => activity({ data: { id: lead.id } }) });
  const [f, setF] = useState({ name: lead.name, owner: lead.owner, mobile: lead.mobile, whatsapp: whatsappFieldValue(lead.whatsapp), email: lead.email, state: lead.state, district: lead.district, city: lead.city, locality: lead.locality, address: lead.address, website: lead.website });
  const [status, setStatus] = useState<FollowStatus>(lead.follow_status); const [assignee, setAssignee] = useState(lead.assigned_to ?? ""); const [followUp, setFollowUp] = useState(lead.follow_up_at ? lead.follow_up_at.slice(0, 16) : "");
  const [note, setNote] = useState(""); const [noteKind, setNoteKind] = useState<"note" | "call" | "whatsapp" | "sms" | "email" | "visit">("note"); const [busy, setBusy] = useState(false);
  async function handleDelete() {
    if (!data.master) return;
    if (!window.confirm(`Permanently delete lead ${lead.lead_code}? Its activity timeline will also be deleted (a snapshot is kept in Audit Logs).`)) return;
    setBusy(true);
    try {
      const res = await removeLeads({ data: { ids: [lead.id], reason: "Deleted by Master Admin from Bulk QR Lead dialog" } });
      toast.success(`Deleted ${res.deleted} lead${res.deleted === 1 ? "" : "s"}`);
      onClose();
      await refresh();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Delete failed"); } finally { setBusy(false); }
  }
  async function save(extra: { archived?: boolean; duplicate?: boolean } = {}) {
    const wa = parseWhatsAppNumber(f.whatsapp);
    if (!wa.ok) { toast.error(wa.error); return; }
    setBusy(true);
    try {
      const patch: Record<string, string | boolean> = { ...extra };
      for (const [k, v] of Object.entries(f)) if (v !== lead[k as keyof typeof f]) patch[k] = v;
      if (status !== lead.follow_status) patch["followStatus"] = status;
      if (assignee !== (lead.assigned_to ?? "")) patch["assignedTo"] = assignee;
      const fu = followUp ? new Date(followUp).toISOString() : "";
      if ((lead.follow_up_at ?? "") !== fu && !(followUp && lead.follow_up_at && lead.follow_up_at.slice(0, 16) === followUp)) patch["followUpAt"] = fu;
      await update({ data: { id: lead.id, patch, note, noteKind } });
      toast.success("Lead updated"); setNote(""); await refresh(); await qc.invalidateQueries({ queryKey: ["bulk-lead-activity", lead.id] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "Update failed"); } finally { setBusy(false); }
  }
  const qr = data.inventory.find((q) => q.id === lead.inventory_id);
  return <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
    <DialogHeader><DialogTitle className="flex flex-wrap items-center gap-2"><span className="font-mono">{lead.lead_code}</span><span>{lead.name}</span></DialogTitle>
      <DialogDescription>{STAGE_LABEL[lead.stage]} · {lead.product === "smart" ? "Smart AI Review QR" : lead.product === "basic" ? "Free Basic QR" : "No product yet"} · QR {qr?.qr_id ?? "—"} · Source {lead.source.replace(/_/g, " ")}{lead.channel ? ` via ${lead.channel}` : ""} · Consent {lead.consent ? "given" : "not recorded"}</DialogDescription></DialogHeader>
    <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4"><div><dt className="text-muted-foreground">Created</dt><dd>{fmt(lead.created_at)}</dd></div><div><dt className="text-muted-foreground">Registered</dt><dd>{fmt(lead.registered_at)}</dd></div><div><dt className="text-muted-foreground">Activated</dt><dd>{fmt(lead.activated_at)}</dd></div><div><dt className="text-muted-foreground">Paid</dt><dd>{fmt(lead.paid_at)}</dd></div>
      <div><dt className="text-muted-foreground">Business ID</dt><dd>{lead.business_id ? "Linked" : "—"}</dd></div><div><dt className="text-muted-foreground">Batch</dt><dd>{data.batches.find((b) => b.id === lead.batch_id)?.name ?? "—"}</dd></div><div><dt className="text-muted-foreground">Campaign</dt><dd>{data.campaigns.find((c) => c.id === lead.campaign_id)?.name ?? "—"}</dd></div><div><dt className="text-muted-foreground">Category</dt><dd>{lead.category || "—"}</dd></div></dl>
    {lead.google_url && <p className="break-all text-xs">Google review link: {lead.google_url}</p>}
    {lead.enquiry_notes && <p className="rounded bg-muted/40 p-2 text-sm">Enquiry: {lead.enquiry_notes}</p>}
    <section className="grid gap-2 sm:grid-cols-3" aria-label="Lead details">{(Object.keys(f) as (keyof typeof f)[]).map((k) => <div key={k}><Label htmlFor={`lead-${k}`} className="text-xs capitalize">{k === "owner" ? "Owner / contact" : k}</Label><Input id={`lead-${k}`} className="h-9" type={k === "mobile" || k === "whatsapp" ? "tel" : "text"} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>)}</section>
    <section className="grid gap-2 sm:grid-cols-3" aria-label="Follow-up">
      <NativeSelect id="lead-status" label="Follow-up status" value={status} onChange={(v) => setStatus(v as FollowStatus)}>{Object.entries(FOLLOW_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</NativeSelect>
      <NativeSelect id="lead-assignee" label="Salesperson" value={assignee} onChange={setAssignee}><option value="">Nobody</option>{data.salespeople.map((p) => <option key={p.id} value={p.id}>{p.email}</option>)}</NativeSelect>
      <div><Label htmlFor="lead-followup" className="text-xs">Follow-up date</Label><Input id="lead-followup" type="datetime-local" className="h-9" value={followUp} onChange={(e) => setFollowUp(e.target.value)} /></div>
      <NativeSelect id="lead-note-kind" label="Record contact / note" value={noteKind} onChange={(v) => setNoteKind(v as typeof noteKind)}>{["note", "call", "whatsapp", "sms", "email", "visit"].map((k) => <option key={k} value={k}>{k}</option>)}</NativeSelect>
      <div className="sm:col-span-2"><Label htmlFor="lead-note" className="text-xs">Note</Label><Textarea id="lead-note" rows={2} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></div>
    </section>
    <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save lead"}</Button>
      <Button variant="outline" disabled={busy} onClick={() => void save({ duplicate: !lead.possible_duplicate })}>{lead.possible_duplicate ? "Not a duplicate" : "Mark as duplicate"}</Button>
      <Button variant="outline" disabled={busy} onClick={() => void save({ archived: !lead.archived_at })}>{lead.archived_at ? "Restore lead" : "Archive lead"}</Button>
      {data.master && <Button variant="destructive" disabled={busy} onClick={() => void handleDelete()}>Delete lead</Button>}</div>
    <section aria-label="Lead activity timeline"><h3 className="mb-1 font-semibold">Activity timeline</h3>
      {hist.isLoading ? <p className="text-sm text-muted-foreground">Loading…</p> : hist.error ? <p role="alert" className="text-sm text-destructive">{hist.error.message}</p> :
        <ol className="max-h-64 space-y-1 overflow-y-auto text-sm">{(hist.data ?? []).map((a) => <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-border py-1"><span className="min-w-0 break-words"><strong className="font-medium">{a.kind.replace(/_/g, " ")}</strong>{a.body ? ` — ${a.body.replace(/_/g, " ")}` : ""}{a.actor_id ? " · admin" : ""}</span><span className="shrink-0 text-xs text-muted-foreground">{fmt(a.created_at)}</span></li>)}</ol>}
    </section>
  </DialogContent></Dialog>;
}
