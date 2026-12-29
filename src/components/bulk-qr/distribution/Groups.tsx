import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { groupAction, type DistributionData } from "@/lib/bulk-qr/distribution.functions";
import { forceDeleteBulkBatch, forceDeleteBulkCampaign } from "@/lib/master-qr.functions";
import { fillTemplate, type DistRow } from "@/lib/bulk-qr/distribution";
import { invitationMessage, type BulkBrand } from "@/lib/bulk-qr/rules";
import { NativeSelect, can, fmt, useConfirm, useRefreshDistribution } from "./shared";
import { MasterQrControl } from "@/components/admin/MasterQrControl";

type Campaign = DistributionData["campaigns"][number];
type GroupPayload = { reason?: string; name?: string; description?: string; title?: string; notes?: string; source?: string; expiresAt?: string; assignedTo?: string; templates?: Partial<Record<"whatsapp" | "sms" | "email" | "social", string>> };
function useGroup() {
  const run = useServerFn(groupAction); const refresh = useRefreshDistribution();
  return async (target: "campaign" | "batch", id: string, action: "edit" | "pause" | "resume" | "archive" | "restore" | "delete" | "delete_unclaimed" | "revoke", payload: GroupPayload = {}) => {
    const r = await run({ data: { target, id, action, payload } });
    await refresh();
    return r;
  };
}
const localInput = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");

export function CampaignManager({ rows, data }: { rows: DistRow[]; data: DistributionData }) {
  const group = useGroup(); const forceDel = useServerFn(forceDeleteBulkCampaign); const refresh = useRefreshDistribution(); const confirm = useConfirm(); const [edit, setEdit] = useState<Campaign | null>(null); const [showArchived, setShowArchived] = useState(false);
  const list = data.campaigns.filter((c) => showArchived ? !!c.archived_at : !c.archived_at);
  const act = (c: Campaign, action: "pause" | "resume" | "archive" | "restore" | "delete", label: string, description: string, danger = false) => confirm.ask({ title: `${label}: ${c.name}`, description, confirmLabel: label, danger,
    run: async () => { try { await group("campaign", c.id, action); toast.success(`${label}: done`); } catch (e) { toast.error(e instanceof Error ? e.message : "Action failed"); } } });
  return <div className="space-y-3">
    <label className="flex cursor-pointer items-center gap-2 text-sm"><Checkbox checked={showArchived} onCheckedChange={(v) => setShowArchived(v === true)} />Show archived campaigns</label>
    {list.length === 0 && <p className="text-sm text-muted-foreground">No {showArchived ? "archived " : ""}campaigns.</p>}
    <div className="grid gap-3">{list.map((c) => { const r = rows.filter((x) => x.campaign?.id === c.id && x.state !== "deleted"); return <article key={c.id} className="rounded-md border border-border p-3">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"><div className="min-w-0"><h3 className="truncate font-semibold">{c.name}</h3><p className="text-xs text-muted-foreground">{c.status}{c.archived_at ? " · archived" : ""} · {r.length} QR codes · {r.filter((x) => !!x.business_id).length} activated · expires {fmt(c.expires_at)}</p>{c.description && <p className="mt-1 text-sm">{c.description}</p>}</div>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" hidden={!can(data, "bulk.campaigns.manage")} onClick={() => setEdit(c)}>Edit</Button>
          {c.status === "active" ? <Button size="sm" variant="outline" onClick={() => act(c, "pause", "Pause campaign", "Stops new sends and new registrations through this campaign's unclaimed invitations. QR codes, links and history are kept.")}>Pause</Button> : <Button size="sm" variant="outline" onClick={() => act(c, "resume", "Resume campaign", "Allows sends and registrations again. Nothing is resent automatically.")}>Resume</Button>}
          {c.archived_at ? <Button size="sm" variant="outline" onClick={() => act(c, "restore", "Restore campaign", "Brings the campaign back into the active lists.")}>Restore</Button> : <Button size="sm" variant="outline" onClick={() => act(c, "archive", "Archive campaign", "Hides the campaign from active lists. Its QR codes keep working.")}>Archive</Button>}
          {can(data, "bulk.revoke") && <Button size="sm" variant="destructive" onClick={() => confirm.ask({ title: `Revoke campaign: ${c.name}`, description: `Revokes the campaign and the activation links of all its unclaimed QR codes (${r.filter((x) => !x.business_id).length} now). They leave every active list and appear only under Revoked & Recalled. ${r.filter((x) => !!x.business_id).length} activated business QR code(s) are protected and keep working.`, confirmLabel: "Revoke campaign", danger: true, needsReason: true,
            run: async (reason) => { try { const out = await group("campaign", c.id, "revoke", { reason }); toast.success(`Campaign revoked · ${out.revoked ?? 0} invitation(s) revoked · ${out.protected ?? 0} protected`); } catch (e) { toast.error(e instanceof Error ? e.message : "Action failed"); } } })}>Revoke</Button>}
          <Button size="sm" variant="destructive" hidden={!can(data, "bulk.campaigns.delete")} onClick={() => act(c, "delete", "Delete campaign", "Deletes the campaign only when it has no QR codes left. Distribution records that pointed to it go back to their batch's campaign. Activated business QR codes are never deleted.", true)}>Delete</Button>
          {data.master && <Button size="sm" variant="destructive" onClick={() => confirm.ask({ title: `Force delete campaign: ${c.name}`, description: "Permanently deletes this campaign, all its batches, and any remaining QR codes (including hidden revoked/deleted ones). IDs are retired forever; lead & audit history are kept.", confirmLabel: "Force delete campaign", danger: true, needsReason: true,
            run: async (reason) => { try { const out = await forceDel({ data: { id: c.id, reason } }); toast.success(`Campaign deleted (${out.deletedBatches} batch(es), ${out.deletedQrs} QR(s) retired)`); await refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Delete failed"); } } })}>Force delete</Button>}
        </div></div>
    </article>; })}</div>
    {edit && <CampaignEdit campaign={edit} data={data} onClose={() => setEdit(null)} save={async (p) => { await group("campaign", edit.id, "edit", p); toast.success("Campaign saved"); setEdit(null); }} />}
    {confirm.node}
  </div>;
}

function CampaignEdit({ campaign, data, onClose, save }: { campaign: Campaign; data: DistributionData; onClose: () => void; save: (p: GroupPayload) => Promise<void> }) {
  const [f, setF] = useState({ name: campaign.name, title: campaign.title, description: campaign.description, notes: campaign.notes, source: campaign.source, expires: localInput(campaign.expires_at), assignedTo: campaign.assigned_to ?? "" });
  const [busy, setBusy] = useState(false);
  return <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}><DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl"><DialogHeader><DialogTitle>Edit campaign</DialogTitle></DialogHeader>
    <div className="grid gap-3 sm:grid-cols-2">
      <div><Label htmlFor="cmp-name">Campaign name</Label><Input id="cmp-name" value={f.name} maxLength={100} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
      <div><Label htmlFor="cmp-title">Distribution title</Label><Input id="cmp-title" value={f.title} maxLength={200} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
      <div className="sm:col-span-2"><Label htmlFor="cmp-desc">Description</Label><Textarea id="cmp-desc" value={f.description} maxLength={1000} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
      <div><Label htmlFor="cmp-source">Source</Label><Input id="cmp-source" value={f.source} maxLength={100} onChange={(e) => setF({ ...f, source: e.target.value })} /></div>
      <div><Label htmlFor="cmp-expiry">Invitation expiry</Label><Input id="cmp-expiry" type="datetime-local" value={f.expires} onChange={(e) => setF({ ...f, expires: e.target.value })} /></div>
      <NativeSelect id="cmp-staff" label="Assigned salesperson" value={f.assignedTo} onChange={(v) => setF({ ...f, assignedTo: v })}><option value="">Nobody</option>{data.salespeople.map((p) => <option key={p.id} value={p.id}>{p.email}</option>)}</NativeSelect>
      <div className="sm:col-span-2"><Label htmlFor="cmp-notes">Internal notes</Label><Textarea id="cmp-notes" value={f.notes} maxLength={500} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
    </div>
    <DialogFooter><Button variant="outline" onClick={onClose}>Cancel</Button><Button disabled={busy} onClick={() => { setBusy(true); void save({ name: f.name, title: f.title, description: f.description, notes: f.notes, source: f.source, expiresAt: f.expires ? new Date(f.expires).toISOString() : "", assignedTo: f.assignedTo, templates: campaign.templates }).catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Save failed")).finally(() => setBusy(false)); }}>{busy ? "Saving…" : "Save campaign"}</Button></DialogFooter>
  </DialogContent></Dialog>;
}

export function BatchManager({ rows, data }: { rows: DistRow[]; data: DistributionData }) {
  const group = useGroup(); const forceDelBatch = useServerFn(forceDeleteBulkBatch); const refresh = useRefreshDistribution(); const confirm = useConfirm(); const [edit, setEdit] = useState<{ id: string; name: string; notes: string } | null>(null); const [showArchived, setShowArchived] = useState(false);
  const list = data.batches.filter((b) => showArchived ? !!b.archived_at : !b.archived_at);
  return <div className="space-y-3">
    <label className="flex cursor-pointer items-center gap-2 text-sm"><Checkbox checked={showArchived} onCheckedChange={(v) => setShowArchived(v === true)} />Show archived batches</label>
    {list.length === 0 && <p className="text-sm text-muted-foreground">No {showArchived ? "archived " : ""}batches.</p>}
    <div className="grid gap-3">{list.map((b) => { const r = rows.filter((x) => x.batch_id === b.id && x.state !== "deleted"); const claimed = r.filter((x) => !!x.business_id).length; return <article key={b.id} className="grid grid-cols-1 gap-2 rounded-md border border-border p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0"><h3 className="truncate font-semibold">{b.name}</h3><p className="text-xs text-muted-foreground">{data.campaigns.find((c) => c.id === b.campaign_id)?.name ?? "—"} · {r.length} live QR codes of {b.quantity} · {claimed} activated (protected) · created {fmt(b.created_at)}</p>{b.notes && <p className="text-sm">{b.notes}</p>}</div>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="outline" hidden={!can(data, "bulk.batches.manage")} onClick={() => setEdit({ id: b.id, name: b.name, notes: b.notes })}>Edit</Button>
        <MasterQrControl source="bulk_batch" ids={[b.id]} linkedCount={claimed} label="Master control" />
        {can(data, "bulk.revoke") && r.length > claimed && <Button size="sm" variant="destructive" onClick={() => confirm.ask({ title: `Revoke batch: ${b.name}`, description: `Revokes the activation links of ${r.length - claimed} unclaimed QR code(s) in this batch. They leave every active list and appear only under Revoked & Recalled. ${claimed} activated code(s) are protected.`, confirmLabel: "Revoke batch", danger: true, needsReason: true,
          run: async (reason) => { try { const out = await group("batch", b.id, "revoke", { reason }); toast.success(`Batch revoked · ${out.revoked ?? 0} invitation(s) revoked · ${out.protected ?? 0} protected`); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } } })}>Revoke</Button>}
        {b.archived_at ? <Button size="sm" variant="outline" onClick={() => confirm.ask({ title: `Restore ${b.name}`, description: "Brings the batch back into the active lists.", confirmLabel: "Restore", run: async () => { try { await group("batch", b.id, "restore"); toast.success("Batch restored"); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } } })}>Restore</Button>
          : <Button size="sm" variant="outline" onClick={() => confirm.ask({ title: `Archive ${b.name}`, description: "Hides the batch from active lists. Its QR codes keep working.", confirmLabel: "Archive", run: async () => { try { await group("batch", b.id, "archive"); toast.success("Batch archived"); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } } })}>Archive</Button>}
        {r.length === 0 ? <Button size="sm" variant="destructive" onClick={() => confirm.ask({ title: `Delete empty batch ${b.name}`, description: "This batch has no QR codes left, so only the batch itself is removed.", confirmLabel: "Delete batch", danger: true, run: async () => { try { await group("batch", b.id, "delete"); toast.success("Batch deleted"); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } } })}>Delete batch</Button>
          : <Button size="sm" variant="destructive" disabled={r.length === claimed} onClick={() => confirm.ask({ title: `Delete ${r.length - claimed} unclaimed QR code(s) in ${b.name}`, description: `Switches off and removes every unclaimed QR in this batch from active lists. ${claimed} activated code(s) are protected and stay. IDs are never reused and history is kept. The batch itself is removed only if nothing is left.`, confirmLabel: "Delete unclaimed codes", danger: true, run: async () => { try { const out = await group("batch", b.id, "delete_unclaimed"); toast.success(`${out.deleted ?? 0} deleted · ${out.protected ?? 0} protected${out.batchDeleted ? " · batch removed" : ""}`); } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } } })}>Delete unclaimed codes</Button>}
        {data.master && <Button size="sm" variant="destructive" onClick={() => confirm.ask({ title: `Force delete batch: ${b.name}`, description: "Permanently deletes this batch and all remaining QR codes inside it (including hidden revoked/deleted ones). IDs are retired forever; lead & audit history are kept.", confirmLabel: "Force delete batch", danger: true, needsReason: true, run: async (reason) => { try { await forceDelBatch({ data: { id: b.id, reason } }); toast.success("Batch deleted"); await refresh(); } catch (e) { toast.error(e instanceof Error ? e.message : "Delete failed"); } } })}>Force delete</Button>}
      </div>
    </article>; })}</div>
    {edit && <Dialog open onOpenChange={(o) => { if (!o) setEdit(null); }}><DialogContent><DialogHeader><DialogTitle>Edit batch</DialogTitle></DialogHeader>
      <div className="space-y-3"><div><Label htmlFor="batch-name">Batch name</Label><Input id="batch-name" value={edit.name} maxLength={100} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div><div><Label htmlFor="batch-notes">Notes</Label><Textarea id="batch-notes" value={edit.notes} maxLength={500} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></div></div>
      <DialogFooter><Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button><Button onClick={() => void group("batch", edit.id, "edit", { name: edit.name, notes: edit.notes }).then(() => { toast.success("Batch saved"); setEdit(null); }).catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Save failed"))}>Save batch</Button></DialogFooter>
    </DialogContent></Dialog>}
    {confirm.node}
  </div>;
}

const TEMPLATE_CHANNELS = ["whatsapp", "sms", "email", "social"] as const;
export function TemplateManager({ data, brand }: { data: DistributionData; brand: BulkBrand }) {
  const group = useGroup(); const live = data.campaigns.filter((c) => !c.archived_at);
  const [id, setId] = useState(live[0]?.id ?? ""); const campaign = live.find((c) => c.id === id) ?? live[0];
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({}); const [busy, setBusy] = useState(false);
  if (!campaign) return <p className="text-sm text-muted-foreground">Create a campaign first.</p>;
  const values = { ...campaign.templates, ...(drafts[campaign.id] ?? {}) };
  const sample = "https://example.invalid/activate/BGOS-EXAMPLE";
  async function save() {
    if (!campaign) return;
    setBusy(true);
    try {
      const templates: Partial<Record<(typeof TEMPLATE_CHANNELS)[number], string>> = {};
      for (const ch of TEMPLATE_CHANNELS) { const v = values[ch]; if (v && v.trim()) templates[ch] = v; }
      await group("campaign", campaign.id, "edit", { name: campaign.name, title: campaign.title, description: campaign.description, notes: campaign.notes, source: campaign.source, expiresAt: campaign.expires_at ?? "", assignedTo: campaign.assigned_to ?? "", templates });
      toast.success("Templates saved — used for future sends only");
    } catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); } finally { setBusy(false); }
  }
  return <div className="space-y-3">
    <NativeSelect id="tpl-campaign" label="Campaign" value={campaign.id} onChange={setId} className="max-w-sm">{live.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
    <p className="text-xs text-muted-foreground">Placeholders: {"{name}"} recipient name, {"{link}"} activation link, {"{brand}"} platform name, {"{cta}"} support line. Empty channels use the standard invitation. Changing a template never edits messages already delivered.</p>
    <div className="grid gap-3 md:grid-cols-2">{TEMPLATE_CHANNELS.map((ch) => { const v = values[ch] ?? ""; return <div key={ch} className="space-y-1"><Label htmlFor={`tpl-${ch}`}>{ch === "whatsapp" ? "WhatsApp" : ch === "sms" ? "SMS" : ch === "email" ? "Email" : "Social"} template</Label>
      <Textarea id={`tpl-${ch}`} rows={6} maxLength={2000} value={v} placeholder={invitationMessage("{link}", brand, "{name}")} onChange={(e) => setDrafts({ ...drafts, [campaign.id]: { ...(drafts[campaign.id] ?? {}), [ch]: e.target.value } })} />
      <p className="whitespace-pre-wrap rounded bg-muted/40 p-2 text-xs" aria-label={`${ch} preview`}>{v ? fillTemplate(v, { name: "Ravi", link: sample, brand: brand.name, cta: brand.cta }) : "Standard invitation"}</p></div>; })}</div>
    <Button disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save templates"}</Button>
  </div>;
}
