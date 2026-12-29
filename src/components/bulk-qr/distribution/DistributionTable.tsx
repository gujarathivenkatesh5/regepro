import { useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Download, Mail, MessageCircle, MessageSquare, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { distAction } from "@/lib/bulk-qr/distribution.functions";
import type { DistributionData } from "@/lib/bulk-qr/distribution.functions";
import { chunk, fillTemplate, mergeOutcomes, type BulkOutcome, type DistRow } from "@/lib/bulk-qr/distribution";
import { invitationMessage, type BulkBrand } from "@/lib/bulk-qr/rules";
import { csvDownload, downloadQrSet } from "@/lib/bulk-qr/downloads";
import { useBulkPrintColors } from "@/lib/bulk-qr/print-colors";
import { BulkPrintColorsPanel } from "../PrintColors";
import { ConfirmDialog, NativeSelect, OutcomeDialog, StateBadge, can, fmt, useRefreshDistribution, useShareLinks } from "./shared";
import { distActionPerm } from "@/lib/bulk-qr/permissions";
import { RecordDialog } from "./RecordDialog";

type Action = "send" | "pause" | "resume" | "recall" | "reinstate" | "revoke" | "archive" | "restore" | "delete" | "delete_qr" | "notes" | "assign_staff" | "set_campaign" | "mark_failed";
export const ACTION_INFO: Record<Action, { label: string; effect: string; danger?: boolean }> = {
  send: { label: "Distribute / resend", effect: "Records a manual share for each selected invitation and downloads a list of their links and messages so you can send them. Nothing is sent automatically, and paused, recalled, revoked or activated invitations are skipped." },
  pause: { label: "Pause", effect: "Stops future sends for these records. QR codes, links and history stay exactly as they are." },
  resume: { label: "Resume", effect: "Allows sending again. Nothing is resent automatically." },
  recall: { label: "Recall", effect: "Withdraws the unclaimed invitations: their links stop accepting registrations and no further sends are allowed. Already-delivered messages cannot be removed from recipients' phones. Activated business QR codes are protected.", danger: true },
  reinstate: { label: "Reinstate", effect: "Makes recalled invitations claimable again with the same QR ID and link." },
  revoke: { label: "Revoke token", effect: "Invalidates the activation token of each unclaimed QR, so the link can never be used to claim it, and moves it to Revoked & Recalled. An authorised admin can restore it later with a brand-new link. The QR ID and history are kept. Activated business QR codes are protected.", danger: true },
  archive: { label: "Archive", effect: "Moves the distribution records out of the active lists. QR codes and links are unchanged; you can restore them later." },
  restore: { label: "Restore", effect: "Brings archived distribution records back into the active lists." },
  delete: { label: "Delete record", effect: "Removes the distribution record from management. The QR code, its link, any business registration and the audit history are kept. Records of activated businesses are protected.", danger: true },
  delete_qr: { label: "Delete unclaimed QR", effect: "Switches off and removes each eligible unclaimed QR code from all active lists. Its ID is never reused and its history is kept. Claimed or activated QR codes are protected.", danger: true },
  notes: { label: "Update notes", effect: "Replaces the internal notes on every selected record." },
  assign_staff: { label: "Reassign salesperson", effect: "Sets the salesperson responsible for every selected record." },
  set_campaign: { label: "Change campaign", effect: "Changes which campaign these distributions are reported under. The QR code's batch and any business ownership do not change." },
  mark_failed: { label: "Mark as failed", effect: "Records that these invitations could not be delivered, with your reason." },
};

export function DistributionTable({ rows, data, brand, emptyText, allowSelectAll = true }: { rows: DistRow[]; data: DistributionData; brand: BulkBrand; emptyText: string; allowSelectAll?: boolean }) {
  const [printColors] = useBulkPrintColors();
  const run = useServerFn(distAction); const refresh = useRefreshDistribution(); const shareLinks = useShareLinks();
  const [search, setSearch] = useState(""); const [campaign, setCampaign] = useState(""); const [batch, setBatch] = useState(""); const [channel, setChannel] = useState(""); const [staff, setStaff] = useState(""); const [product, setProduct] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set()); const [pending, setPending] = useState<Action | null>(null); const [busy, setBusy] = useState(false); const [outcome, setOutcome] = useState<BulkOutcome | null>(null); const [outcomeTitle, setOutcomeTitle] = useState("");
  const [notes, setNotes] = useState(""); const [assignee, setAssignee] = useState(""); const [campaignTarget, setCampaignTarget] = useState(""); const [reason, setReason] = useState(""); const [open, setOpen] = useState<DistRow | null>(null); const [limit, setLimit] = useState(100);
  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => (!s || `${r.qr_id} ${r.record?.name ?? ""} ${r.record?.contact ?? ""} ${r.record?.email ?? ""}`.toLowerCase().includes(s))
      && (!campaign || r.campaign?.id === campaign) && (!batch || r.batch_id === batch) && (!channel || r.record?.channel === channel)
      && (!staff || r.record?.assigned_to === staff) && (!product || r.product === product)
      && (!from || (r.record?.created_at ?? r.created_at) >= from) && (!to || (r.record?.created_at ?? r.created_at).slice(0, 10) <= to));
  }, [rows, search, campaign, batch, channel, staff, product, from, to]);
  const ids = [...selected].filter((id) => filtered.some((r) => r.id === id));
  const toggle = (id: string, on: boolean) => setSelected((old) => { const n = new Set(old); if (on) n.add(id); else n.delete(id); return n; });

  async function execute(action: Action, targetIds: string[]) {
    const payload: Record<string, string> = {};
    if (action === "notes") payload["notes"] = notes;
    if (action === "assign_staff") payload["assignedTo"] = assignee;
    if (action === "set_campaign") payload["campaignId"] = campaignTarget;
    if (action === "mark_failed") payload["reason"] = reason || "Not delivered";
    if (action === "revoke") { if (reason.trim().length < 3) throw new Error("Enter a reason for revoking (at least 3 characters)"); payload["reason"] = reason.trim(); }
    const results: BulkOutcome[] = [];
    for (const part of chunk(targetIds, 500)) results.push(await run({ data: { action, ids: part, payload } }));
    const merged = mergeOutcomes(results);
    if (action === "send") {
      const ok = merged.results.filter((r) => r.outcome === "processed").map((r) => r.id);
      if (ok.length) {
        const links = await shareLinks(ok);
        const byId = new Map(rows.map((r) => [r.id, r]));
        csvDownload("distribution-send-list.csv", [["QR ID", "Recipient", "Contact", "Email", "Channel", "Activation link", "Message"], ...links.map((l) => { const r = byId.get(l.id); const tpl = r?.campaign ? data.campaigns.find((c) => c.id === r.campaign?.id)?.templates[r.record?.channel ?? "whatsapp"] : undefined; const msg = r?.record?.message || (tpl ? fillTemplate(tpl, { name: r?.record?.name ?? "", link: l.url, brand: brand.name, cta: brand.cta }) : invitationMessage(l.url, brand, r?.record?.name ?? "")); return [l.qrId, r?.record?.name ?? "", r?.record?.contact ?? "", r?.record?.email ?? "", r?.record?.channel ?? "", l.url, msg]; })]);
      }
    }
    setOutcomeTitle(ACTION_INFO[action].label); setOutcome(merged); setSelected(new Set()); await refresh();
  }
  async function download(kind: "zip" | "pdf") {
    setBusy(true);
    try { const live = ids.filter((id) => { const r = rows.find((x) => x.id === id); return r && !["deleted", "revoked"].includes(r.state); }); if (!live.length) throw new Error("Select live QR codes first"); await downloadQrSet(await shareLinks(live), brand, kind, printColors); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Download failed"); } finally { setBusy(false); }
  }
  function exportCsv() {
    const list = ids.length ? filtered.filter((r) => selected.has(r.id)) : filtered;
    csvDownload("distributions.csv", [["QR ID", "State", "Batch", "Campaign", "Recipient", "Contact", "Email", "Channel", "Send count", "Last sent", "Opens", "Salesperson", "Notes", "Business linked"], ...list.map((r) => [r.qr_id, r.state, r.batch?.name ?? "", r.campaign?.name ?? "", r.record?.name ?? "", r.record?.contact ?? "", r.record?.email ?? "", r.record?.channel ?? "", r.record?.send_count ?? 0, r.record?.last_sent_at ?? "", r.opens, data.salespeople.find((p) => p.id === r.record?.assigned_to)?.email ?? "", r.record?.notes ?? "", r.business_id ? "yes" : "no"])]);
  }
  async function shareOne(r: DistRow, how: "whatsapp" | "sms" | "email" | "copy") {
    const popup = how === "whatsapp" ? window.open("about:blank", "_blank") : null; if (popup) popup.opener = null;
    try {
      const out = await run({ data: { action: "send", ids: [r.id], payload: { channel: how } } });
      const res = out.results[0]; if (!res || res.outcome !== "processed") throw new Error(res?.reason || "Not shared");
      const link = (await shareLinks([r.id]))[0]; if (!link) throw new Error("Link unavailable");
      const tpl = r.campaign ? data.campaigns.find((c) => c.id === r.campaign?.id)?.templates[how] : undefined;
      const msg = r.record?.message || (tpl ? fillTemplate(tpl, { name: r.record?.name ?? "", link: link.url, brand: brand.name, cta: brand.cta }) : invitationMessage(link.url, brand, r.record?.name ?? ""));
      const phone = (r.record?.contact ?? "").replace(/\D/g, ""); const intl = phone.length === 10 ? `91${phone}` : phone;
      if (how === "copy") {
        try {
          await navigator.clipboard.writeText(link.url);
          toast.success("Invitation link copied — share recorded");
        } catch {
          toast.error("Share recorded, but copying to clipboard failed");
        }
      }
      else if (how === "whatsapp") { const url = `https://wa.me/${intl}?text=${encodeURIComponent(msg)}`; if (popup) popup.location.href = url; else window.location.assign(url); }
      else if (how === "sms") window.location.assign(`sms:${phone ? `+${intl}` : ""}?body=${encodeURIComponent(msg)}`);
      else window.location.assign(`mailto:${encodeURIComponent(r.record?.email || r.record?.contact || "")}?subject=${encodeURIComponent(`Your free business QR from ${brand.name}`)}&body=${encodeURIComponent(msg)}`);
      await refresh();
    } catch (e) { popup?.close(); toast.error(e instanceof Error ? e.message : "Sharing failed"); }
  }
  const info = pending ? ACTION_INFO[pending] : null;
  const shown = filtered.slice(0, limit);
  return <div className="space-y-3">
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
      <div className="sm:col-span-2"><Label htmlFor="dist-search" className="text-xs">Search QR ID or recipient</Label><Input id="dist-search" className="h-9" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <NativeSelect id="dist-campaign" label="Campaign" value={campaign} onChange={setCampaign}><option value="">All</option>{data.campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>
      <NativeSelect id="dist-batch" label="Batch" value={batch} onChange={setBatch}><option value="">All</option>{data.batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</NativeSelect>
      <NativeSelect id="dist-channel" label="Channel" value={channel} onChange={setChannel}><option value="">All</option>{["whatsapp", "sms", "email", "social", "copy", "qr_download", "print"].map((c) => <option key={c} value={c}>{c}</option>)}</NativeSelect>
      <NativeSelect id="dist-staff" label="Salesperson" value={staff} onChange={setStaff}><option value="">All</option>{data.salespeople.map((p) => <option key={p.id} value={p.id}>{p.email}</option>)}</NativeSelect>
      <NativeSelect id="dist-product" label="Product" value={product} onChange={setProduct}><option value="">All</option><option value="basic">Free Basic</option><option value="smart">Smart AI</option></NativeSelect>
      <div className="grid min-w-0 grid-cols-1 gap-2 sm:col-span-2 sm:grid-cols-2"><div className="min-w-0"><Label htmlFor="dist-from" className="text-xs">From</Label><Input id="dist-from" type="date" className="h-9 px-2" value={from} onChange={(e) => setFrom(e.target.value)} /></div><div className="min-w-0"><Label htmlFor="dist-to" className="text-xs">To</Label><Input id="dist-to" type="date" className="h-9 px-2" value={to} onChange={(e) => setTo(e.target.value)} /></div></div>
    </div>
    <BulkPrintColorsPanel />
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-border p-2 text-sm">
      <span role="status" className="font-medium">{ids.length} selected</span>
      {allowSelectAll && <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(filtered.map((r) => r.id)))}>Select all {filtered.length}</Button>}
      {ids.length > 0 && <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>}
      <select aria-label="Bulk action" className="h-8 w-full min-w-0 max-w-full rounded-md border border-input bg-card px-2 sm:w-auto" value="" disabled={!ids.length} onChange={(e) => { if (e.target.value) setPending(e.target.value as Action); }}>
        <option value="">Bulk action…</option>{(Object.keys(ACTION_INFO) as Action[]).filter((a) => can(data, distActionPerm(a))).map((a) => <option key={a} value={a}>{ACTION_INFO[a].label}</option>)}
      </select>
      <Button size="sm" variant="outline" onClick={exportCsv}><Download />Export {ids.length ? "selected" : "list"}</Button>
      <Button size="sm" variant="outline" disabled={!ids.length || busy} onClick={() => void download("zip")}>Download ZIP</Button>
      <Button size="sm" variant="outline" disabled={!ids.length || busy} onClick={() => void download("pdf")}>Print / PDF</Button>
    </div>
    {filtered.length === 0 ? <p className="rounded-md border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{emptyText}</p> :
    <div className="min-w-0 max-w-full overflow-x-auto rounded-md border border-border"><table className="w-full text-sm"><thead className="hidden bg-muted/40 text-left text-xs md:table-header-group"><tr><th className="p-2"><span className="sr-only">Select</span></th><th className="p-2">QR ID</th><th className="p-2">State</th><th className="p-2">Recipient</th><th className="p-2">Channel</th><th className="p-2">Campaign / batch</th><th className="p-2">Sent</th><th className="p-2">Opens</th><th className="p-2">Actions</th></tr></thead>
      <tbody>{shown.map((r) => <tr key={r.id} className="block border-t border-border p-2 md:table-row md:p-0">
        <td className="inline-block p-1 md:table-cell md:p-2"><Checkbox aria-label={`Select ${r.qr_id}`} checked={selected.has(r.id)} onCheckedChange={(v) => toggle(r.id, v === true)} /></td>
        <td className="inline-block p-1 font-mono text-xs md:table-cell md:p-2">{r.qr_id}</td>
        <td className="inline-block p-1 md:table-cell md:p-2"><StateBadge state={r.state} /></td>
        <td className="block p-1 md:table-cell md:p-2"><span className="block">{r.record?.name || "—"}</span><span className="block text-xs text-muted-foreground">{r.record?.contact || r.record?.email || ""}</span></td>
        <td className="inline-block p-1 md:table-cell md:p-2">{r.record?.channel ?? "—"}</td>
        <td className="block p-1 text-xs md:table-cell md:p-2">{r.campaign?.name ?? "—"}<span className="block text-muted-foreground">{r.batch?.name ?? ""}</span></td>
        <td className="inline-block p-1 text-xs md:table-cell md:p-2">{r.record?.send_count ?? 0}× {r.record?.last_sent_at ? fmt(r.record.last_sent_at) : ""}</td>
        <td className="inline-block p-1 md:table-cell md:p-2">{r.opens}</td>
        <td className="block p-1 md:table-cell md:p-2"><div className="flex flex-wrap gap-1">
          <Button size="sm" variant="outline" onClick={() => setOpen(r)} aria-label={`View ${r.qr_id}`}><Pencil />View</Button>
          {!r.business_id && !["revoked", "recalled", "deleted", "suspended"].includes(r.state) && <>
            <Button size="icon" variant="ghost" aria-label={`Copy link ${r.qr_id}`} onClick={() => void shareOne(r, "copy")}><Copy /></Button>
            <Button size="icon" variant="ghost" aria-label={`WhatsApp ${r.qr_id}`} onClick={() => void shareOne(r, "whatsapp")}><MessageCircle /></Button>
            <Button size="icon" variant="ghost" aria-label={`SMS ${r.qr_id}`} onClick={() => void shareOne(r, "sms")}><MessageSquare /></Button>
            <Button size="icon" variant="ghost" aria-label={`Email ${r.qr_id}`} onClick={() => void shareOne(r, "email")}><Mail /></Button>
            <Button size="icon" variant="ghost" aria-label={`Download QR ${r.qr_id}`} onClick={() => void shareLinks([r.id]).then((l) => downloadQrSet(l, brand, "png", printColors)).catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Download failed"))}><Download /></Button>
          </>}
        </div></td>
      </tr>)}</tbody></table>
      {filtered.length > limit && <div className="border-t border-border p-2 text-center"><Button size="sm" variant="ghost" onClick={() => setLimit(limit + 200)}>Show more ({filtered.length - limit} remaining)</Button></div>}
    </div>}
    <ConfirmDialog open={!!pending} title={`${info?.label ?? ""} — ${ids.length} record(s)`} description={info?.effect ?? ""} confirmLabel={`${info?.label ?? "Run"} ${ids.length}`} danger={info?.danger ?? false} busy={busy}
      onCancel={() => setPending(null)} onConfirm={() => { if (!pending) return; const a = pending; setBusy(true); void execute(a, ids).catch((e: unknown) => toast.error(e instanceof Error ? e.message : "Action failed")).finally(() => { setBusy(false); setPending(null); }); }}>
      {pending === "notes" && <div><Label htmlFor="bulk-notes">Internal notes</Label><Textarea id="bulk-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></div>}
      {pending === "assign_staff" && <NativeSelect id="bulk-assignee" label="Salesperson" value={assignee} onChange={setAssignee}><option value="">Nobody</option>{data.salespeople.map((p) => <option key={p.id} value={p.id}>{p.email}</option>)}</NativeSelect>}
      {pending === "set_campaign" && <NativeSelect id="bulk-campaign" label="Report under campaign" value={campaignTarget} onChange={setCampaignTarget}><option value="">Batch's own campaign</option>{data.campaigns.filter((c) => !c.archived_at).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</NativeSelect>}
      {pending === "revoke" && <div><Label htmlFor="bulk-revoke-reason">Reason for revoking (required, kept in the audit history)</Label><Textarea id="bulk-revoke-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /><p className="mt-1 text-xs text-muted-foreground">Revoked invitations leave every active list and appear only under Revoked &amp; Recalled.</p></div>}
      {pending === "mark_failed" && <div><Label htmlFor="bulk-reason">Reason</Label><Input id="bulk-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} /></div>}
    </ConfirmDialog>
    <OutcomeDialog outcome={outcome} title={outcomeTitle} onClose={() => setOutcome(null)} />
    <RecordDialog row={open} data={data} onClose={() => setOpen(null)} />
  </div>;
}
