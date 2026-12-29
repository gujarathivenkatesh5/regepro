import { distActionPerm } from "@/lib/bulk-qr/permissions";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { distAction, getQrHistory, type DistributionData } from "@/lib/bulk-qr/distribution.functions";
import { isProtected, type DistRow } from "@/lib/bulk-qr/distribution";
import { NativeSelect, StateBadge, can, fmt, useConfirm, useRefreshDistribution } from "./shared";
import { ACTION_INFO } from "./DistributionTable";

const CHANNELS = ["whatsapp", "sms", "email", "social", "copy", "qr_download", "print"] as const;
type Channel = (typeof CHANNELS)[number];

export function QrHistory({ id }: { id: string }) {
  const load = useServerFn(getQrHistory);
  const q = useQuery({ queryKey: ["bulk-qr-history", id], queryFn: () => load({ data: { id } }) });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading activity…</p>;
  if (q.error) return <p role="alert" className="text-sm text-destructive">{q.error.message}</p>;
  if (!q.data?.length) return <p className="text-sm text-muted-foreground">No activity recorded yet.</p>;
  return <ol aria-label="QR activity" className="max-h-72 space-y-1 overflow-y-auto text-sm">{q.data.map((e, i) => <li key={`${e.at}-${i}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-b border-border py-1"><span className="min-w-0 break-words">{e.event.replace(/_/g, " ")}{e.channel ? ` · ${e.channel}` : ""}{e.actor ? " · by admin" : ""}</span><span className="shrink-0 text-xs text-muted-foreground">{fmt(e.at)}</span></li>)}</ol>;
}

export function RecordDialog({ row, data, onClose }: { row: DistRow | null; data: DistributionData; onClose: () => void }) {
  const run = useServerFn(distAction); const refresh = useRefreshDistribution(); const confirm = useConfirm();
  const [form, setForm] = useState({ name: "", contact: "", email: "", channel: "whatsapp" as Channel, message: "", notes: "" });
  const [assignee, setAssignee] = useState(""); const [campaign, setCampaign] = useState(""); const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!row) return;
    const r = row.record;
    setForm({ name: r?.name ?? "", contact: r?.contact ?? "", email: r?.email ?? "", channel: (CHANNELS as readonly string[]).includes(r?.channel ?? "") ? (r?.channel as Channel) : "whatsapp", message: r?.message ?? "", notes: r?.notes ?? "" });
    setAssignee(r?.assigned_to ?? ""); setCampaign(r?.campaign_id ?? "");
  }, [row]);
  if (!row) return null;
  const sameRecipient = row.record?.contact ? data.records.filter((r) => r.contact === row.record?.contact && r.qr_id !== row.id) : [];
  const leads = data.leads.filter((l) => l.inventory_id === row.id || (!!row.record?.contact && l.mobile === row.record.contact.replace(/\D/g, "").slice(-10)));
  async function single(action: keyof typeof ACTION_INFO, payload: Record<string, string> = {}) {
    if (!row) return;
    const out = await run({ data: { action, ids: [row.id], payload } });
    const res = out.results[0];
    if (res?.outcome === "processed") toast.success(`${ACTION_INFO[action].label}: done`); else toast.error(res?.reason || "Not processed");
    await refresh(); onClose();
  }
  async function save() {
    if (!row) return;
    setSaving(true);
    try {
      const out = await run({ data: { action: "edit", ids: [row.id], payload: form } });
      if (out.results[0]?.outcome !== "processed") throw new Error(out.results[0]?.reason || "Not saved");
      if (row.record || form.contact) {
        if (assignee !== (row.record?.assigned_to ?? "")) await run({ data: { action: "assign_staff", ids: [row.id], payload: { assignedTo: assignee } } });
        if (campaign !== (row.record?.campaign_id ?? "")) await run({ data: { action: "set_campaign", ids: [row.id], payload: { campaignId: campaign } } });
      }
      toast.success("Distribution record saved"); await refresh(); onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Save failed"); } finally { setSaving(false); }
  }
  const ask = (action: keyof typeof ACTION_INFO) => confirm.ask({ title: `${ACTION_INFO[action].label} ${row.qr_id}?`, description: ACTION_INFO[action].effect, confirmLabel: ACTION_INFO[action].label, danger: ACTION_INFO[action].danger ?? false, needsReason: action === "revoke",
    run: (reason) => single(action, action === "revoke" ? { reason } : {}).catch((e: unknown) => { toast.error(e instanceof Error ? e.message : "Action failed"); }) });
  const allowed = (action: keyof typeof ACTION_INFO) => can(data, action === "delete_qr" ? "bulk.delete" : distActionPerm(action));
  const r = row.record;
  return <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-3xl">
      <DialogHeader><DialogTitle className="flex flex-wrap items-center gap-2"><span className="font-mono">{row.qr_id}</span><StateBadge state={row.state} /></DialogTitle>
        <DialogDescription>Batch {row.batch?.name ?? "—"} · Campaign {row.campaign?.name ?? "—"} · Created {fmt(row.created_at)}{row.business_id ? " · Linked to an activated business (ownership and destination are never changed here)" : ""}</DialogDescription></DialogHeader>
      <section className="grid gap-3 sm:grid-cols-2" aria-label="Edit distribution details">
        <div><Label htmlFor="rec-name">Recipient name</Label><Input id="rec-name" value={form.name} maxLength={100} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
        <div><Label htmlFor="rec-contact">Contact number</Label><Input id="rec-contact" type="tel" value={form.contact} maxLength={255} onChange={(e) => setForm({ ...form, contact: e.target.value })} /></div>
        <div><Label htmlFor="rec-email">Email</Label><Input id="rec-email" type="email" value={form.email} maxLength={255} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
        <NativeSelect id="rec-channel" label="Distribution channel" value={form.channel} onChange={(v) => setForm({ ...form, channel: v as Channel })}>{CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect>
        <NativeSelect id="rec-campaign" label="Campaign association" value={campaign} onChange={setCampaign}><option value="">Batch's own campaign</option>{data.campaigns.filter((c) => !c.archived_at).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
        <NativeSelect id="rec-staff" label="Assigned salesperson" value={assignee} onChange={setAssignee}><option value="">Nobody</option>{data.salespeople.map((p) => <option key={p.id} value={p.id}>{p.email}</option>)}</NativeSelect>
        <div className="sm:col-span-2"><Label htmlFor="rec-message">Personal message for future sends (leave empty to use the campaign template)</Label><Textarea id="rec-message" value={form.message} maxLength={2000} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
        <div className="sm:col-span-2"><Label htmlFor="rec-notes">Internal notes</Label><Textarea id="rec-notes" value={form.notes} maxLength={2000} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
        <p className="text-xs text-muted-foreground sm:col-span-2">Batch association is part of the permanent QR ID and cannot be changed. Changing the message only affects future sends — messages already delivered are not modified.</p>
        <div className="sm:col-span-2"><Button disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save details"}</Button></div>
      </section>
      <section aria-label="Record actions" className="flex flex-wrap gap-2 border-t border-border pt-3">
        {r && !r.paused_at && <Button size="sm" variant="outline" onClick={() => ask("pause")} hidden={!allowed("pause")}>Pause distribution</Button>}
        {r?.paused_at && <Button size="sm" variant="outline" onClick={() => ask("resume")} hidden={!allowed("resume")}>Resume distribution</Button>}
        {row.state === "recalled" ? <Button size="sm" variant="outline" onClick={() => ask("reinstate")} hidden={!allowed("reinstate")}>Reinstate invitation</Button> : !isProtected(row, "recall") && row.state !== "revoked" && <Button size="sm" variant="outline" onClick={() => ask("recall")} hidden={!allowed("recall")}>Recall invitation</Button>}
        {!isProtected(row, "revoke") && row.state !== "revoked" && <Button size="sm" variant="outline" onClick={() => ask("revoke")} hidden={!allowed("revoke")}>Revoke token</Button>}
        {r && !r.archived_at && <Button size="sm" variant="outline" onClick={() => ask("archive")} hidden={!allowed("archive")}>Archive record</Button>}
        {r?.archived_at && <Button size="sm" variant="outline" onClick={() => ask("restore")} hidden={!allowed("restore")}>Restore record</Button>}
        {r && <Button size="sm" variant="outline" onClick={() => ask("delete")} hidden={!allowed("delete")} disabled={isProtected(row, "delete")} title={isProtected(row, "delete") ? "Protected: linked to an activated business" : undefined}>Delete record</Button>}
        {!isProtected(row, "delete_qr") && <Button size="sm" variant="destructive" onClick={() => ask("delete_qr")} hidden={!allowed("delete_qr")}>Delete unclaimed QR</Button>}
        {isProtected(row, "delete") && <p className="w-full text-xs text-muted-foreground">Recall, revoke and delete are blocked: this QR belongs to an activated business.</p>}
      </section>
      <div className="grid gap-4 border-t border-border pt-3 md:grid-cols-2">
        <section aria-label="QR activity"><h3 className="mb-2 font-semibold">QR activity</h3><QrHistory id={row.id} /></section>
        <section aria-label="Recipient activity"><h3 className="mb-2 font-semibold">Recipient activity</h3>
          {r ? <ul className="space-y-1 text-sm"><li>Sent {r.send_count} time(s){r.last_sent_at ? `, last ${fmt(r.last_sent_at)}` : ""}</li><li>Opened {row.opens} time(s){row.lastOpenAt ? `, last ${fmt(row.lastOpenAt)}` : ""}</li>{r.failure_reason && <li>Last failure: {r.failure_reason}</li>}
            {sameRecipient.length > 0 && <li>Also assigned: {sameRecipient.map((x) => data.inventory.find((q) => q.id === x.qr_id)?.qr_id).filter(Boolean).join(", ")}</li>}
            {leads.map((l) => <li key={l.id}>Lead <span className="font-mono">{l.lead_code}</span> — {l.stage.replace(/_/g, " ")}</li>)}</ul> : <p className="text-sm text-muted-foreground">No recipient assigned yet. Save details above to create the distribution record.</p>}
        </section>
      </div>
      {confirm.node}
    </DialogContent>
  </Dialog>;
}
