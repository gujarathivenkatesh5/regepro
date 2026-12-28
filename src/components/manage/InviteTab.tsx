import { useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Ban, Copy, Download, Eye, Loader2, Mail, MessageCircle, MessageSquare, Plus, QrCode, Replace, Send, Share2, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { INVITE_LANGUAGES, inviteMessage, inviteShareHref, normalizeContact, slugify, type InviteLanguage } from "@/lib/growth-rules";
import { languageLabel } from "@/lib/language-script";
import { CREATABLE_QR_KINDS, qrPermanentLink, qrTypeLabel } from "@/lib/review-qr";
import { QrCodeDialog } from "./ReviewQrPanel";
import { invitationBlockMessage, reviewInvitationBlock } from "@/lib/review-invitation-rules";
import { prepareReviewInvitation, recordReviewInvitationHandoff, sendReviewInvitationEmail } from "@/lib/review-invitations.functions";
import { copyText } from "@/components/review/copy-text";
import { SectionCard, SimpleSelect } from "./shared";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { invitationOrigin } from "@/lib/public-origin";
import { getDefaultDepartments } from "@/lib/business-types";
import { buildWhatsAppShareUrl, downloadCanvasImage, shareQrAsset } from "@/lib/qr-share";
import { DeletedQrCodes } from "./DeletedQrCodes";
import { AssignedSmartQrCodes } from "./AssignedSmartQrCodes";
import { readAllPages } from "@/lib/complete-read";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import { Checkbox } from "@/components/ui/checkbox";

type Named = { name: string };
type TeamMember = { id?: string; name: string };

export function InviteTab({ business, team, services }: { business: Tables<"businesses">; team: TeamMember[]; services: Named[] }) {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(invitationOrigin()), []);
  return (
    <div className="grid min-w-0 gap-5">
      <div>
        <h1 className="font-display text-[28px] font-normal leading-9 tracking-tight text-foreground">
          Review QR codes for staff, locations &amp; campaigns
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Each QR opens the same honest review page (all ratings welcome) and shows which QR brought each visit. Printed codes are permanent.
        </p>
      </div>
      <QrCodes businessId={business.id} businessBid={business.bid} businessName={business.name} businessType={business.business_type} origin={origin} team={team} services={services} />
      <DeletedQrCodes businessId={business.id} />
      <AssignedSmartQrCodes businessId={business.id} />
      <Invitations business={business} origin={origin} />
    </div>
  );
}

function QrCodes({ businessId, businessBid: _businessBid, businessName, businessType, origin, team, services }: { businessId: string; businessBid: string | null; businessName: string; businessType: string; origin: string; team: TeamMember[]; services: Named[] }) {
  const { settings: brandSettings } = useBrand();
  const qc = useQueryClient();
  const key = ["qr-codes", businessId];
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busyQr, setBusyQr] = useState(false);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [codes, scans, depts, places] = await Promise.all([
        readAllPages((from, to) => supabase.from("review_qr_codes").select("*").eq("business_id", businessId).is("deleted_at", null).is("archived_at", null).is("replaced_at", null).order("created_at").order("id").range(from, to)),
        readAllPages((from, to) => supabase.from("growth_events").select("source, event").eq("business_id", businessId).eq("event", "qr_scan").order("id").range(from, to)),
        readAllPages((from, to) => supabase.from("departments").select("name").eq("business_id", businessId).eq("is_active", true).order("position").order("id").range(from, to)),
        readAllPages((from, to) => supabase.from("branches").select("id, name, display_name").eq("business_id", businessId).is("deleted_at", null).is("archived_at", null).order("position").order("id").range(from, to)),
      ]);
      const [drafts, fb] = await Promise.all([
        readAllPages((from, to) => supabase.from("review_drafts").select("source").eq("business_id", businessId).neq("source", "").order("id").range(from, to)),
        readAllPages((from, to) => supabase.from("feedback").select("source").eq("business_id", businessId).is("deleted_at", null).is("archived_at", null).neq("source", "").order("id").range(from, to)),
      ]);
      const count = (list: { source: string }[] | null) => {
        const m = new Map<string, number>();
        for (const r of list ?? []) m.set(r.source, (m.get(r.source) ?? 0) + 1);
        return m;
      };
      return { codes, departments: depts.map((d) => d.name), places: places.map((b) => ({ id: b.id, name: b.display_name || b.name })), scans: count(scans), drafts: count(drafts), feedback: count(fb) };
    },
  });
  const [kind, setKind] = useState("staff");
  const [label, setLabel] = useState("");
  const [staffId, setStaffId] = useState("");
  const [placeId, setPlaceId] = useState("");
  const [purpose, setPurpose] = useState("");
  const [creating, setCreating] = useState(false);
  const [manage, setManage] = useState<Tables<"review_qr_codes"> | null>(null);
  const [confirmDeleteIds, setConfirmDeleteIds] = useState<string[] | null>(null);
  const [previewItem, setPreviewItem] = useState<{ label: string; code: string; url: string } | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  const teamWithIds = useMemo(() => team.filter((t): t is { id: string; name: string } => Boolean(t.id)), [team]);

  const deptSuggestions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const d of [...(data?.departments ?? []), ...getDefaultDepartments(businessType)]) {
      const k = d.trim().toLowerCase();
      if (k && !seen.has(k)) { seen.add(k); out.push(d.trim()); }
    }
    return out;
  }, [data?.departments, businessType]);

  const suggestions = kind === "service" ? services.map((s) => s.name) : kind === "department" ? deptSuggestions : [];
  const sampleDept = deptSuggestions[0] || "Department";
  const placeholder = kind === "department" ? `Department, e.g. ${sampleDept}` : kind === "service" ? `Service, e.g. ${services[0]?.name || "Service"}` : "Name, e.g. Diwali campaign";

  async function add() {
    if (creating) return;
    const place = (data?.places ?? []).find((x) => x.id === placeId) ?? null;
    if (kind === "location" && !place) { toast.error("Choose the location this QR is for"); return; }
    // A staff QR must point at a real team member, so scanning it chooses that exact person on the review page.
    const member = kind === "staff"
      ? (teamWithIds.find((t) => t.id === staffId) ?? (label.trim() ? findTeamMember(team, label) : null))
      : null;
    if (kind === "staff" && !member?.id) { toast.error("Select a staff member from your team list (add them in Business Setup → Team first)"); return; }
    const l = kind === "location" ? place?.name ?? "" : kind === "staff" ? member?.name ?? "" : label.trim();
    if (!l) { toast.error("Enter a name for this QR"); return; }
    // The readable code is for reports only; the printed link uses the QR's permanent code, made by the database.
    const code = `${kind.slice(0, 4)}-${slugify(place && kind !== "location" ? `${l}-${place.name}` : l)}`.slice(0, 40).replace(/-+$/, "");
    setCreating(true);
    try {
      const { data: made, error } = await supabase.from("review_qr_codes").insert({
        business_id: businessId, kind, label: l.slice(0, 80), code,
        ...(member?.id ? { team_member_id: member.id } : {}), ...(place ? { location_id: place.id } : {}), ...(kind === "custom" ? { purpose: purpose.trim().slice(0, 200) } : {}),
      }).select("public_id, code, label").single();
      if (error || !made) {
        toast.error(error?.code === "23505" ? "A QR with this name already exists" : error?.code === "P0001" ? error.message : error?.message ?? "Couldn't create the QR");
        return;
      }
      setPreviewItem({ label: made.label, code: made.code, url: qrPermanentLink(origin, made.public_id) });
      setLabel(""); setStaffId(""); setPurpose("");
      toast.success(`QR created for ${made.label}`);
      void invalidateBusinessConfig(qc, businessId, ["locations"]);
    } finally {
      setCreating(false);
    }
  }

  async function deleteCodes(ids: string[]) {
    if (!ids.length) return;
    setBusyQr(true);
    try {
      let done = 0;
      for (let i = 0; i < ids.length; i += 500) {
        const { data: result, error: failure } = await supabase.rpc("review_qr_lifecycle", { _ids: ids.slice(i, i + 500), _action: "soft_delete", _reason: "Removed from QR management" });
        if (failure) throw new Error(`${done} deleted. ${failure.message}`);
        done += (result as { done?: number } | null)?.done ?? 0;
      }
      toast.success(`${done} QR codes moved to Deleted QR Codes`);
      setSelected(new Set());
      setConfirmDeleteIds(null);
      setPreviewItem(null);
      await invalidateBusinessConfig(qc, businessId, ["locations"]);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Could not delete QR codes"); }
    finally { setBusyQr(false); }
  }

  const platformLine = platformQrLine(brandSettings);

  useEffect(() => {
    if (!previewItem || !previewCanvasRef.current) return;
    void QRCode.toCanvas(previewCanvasRef.current, previewItem.url, { width: 320, margin: 2, errorCorrectionLevel: "M" }).catch(() => undefined);
  }, [previewItem]);
  async function download(l: string, url: string) {
    const qr = document.createElement("canvas");
    await QRCode.toCanvas(qr, url, { width: 800, margin: 2, errorCorrectionLevel: "M" });
    // Same QR, with the label and the platform attribution printed underneath (outside the code).
    const canvas = document.createElement("canvas");
    canvas.width = 800; canvas.height = platformLine ? 940 : 880;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(qr, 0, 0);
      ctx.textAlign = "center"; ctx.fillStyle = "#0f172a"; ctx.font = "700 34px system-ui, sans-serif";
      ctx.fillText(l.slice(0, 40), 400, 845, 760);
      if (platformLine) { ctx.fillStyle = "#64748b"; ctx.font = "600 24px system-ui, sans-serif"; ctx.fillText(platformLine, 400, 910, 760); }
    }
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `${(businessName || "business").replace(/[^\w]+/g, "_")}_${l.replace(/[^\w]+/g, "_")}_QR.png`;
    a.click();
  }

  if (error) return <div role="alert"><p className="text-destructive">QR codes could not be loaded.</p><Button variant="outline" onClick={() => void refetch()}>Retry</Button></div>;
  if (isLoading) return <p className="text-muted-foreground">Loading QR codes…</p>;
  const rows = (data?.codes ?? []).filter((c) => !c.deleted_at && !c.archived_at);
  const places = data?.places ?? [];
  const placeName = (id: string | null) => places.find((x) => x.id === id)?.name ?? "";
  return (
    <section className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-3 rounded-xl border border-border bg-card p-5 md:grid-cols-12 md:items-end">
        <div className="md:col-span-3">
          <SimpleSelect id="qr-kind" label="QR type" value={kind} onChange={(v) => { setKind(v); setLabel(""); setStaffId(""); }} options={CREATABLE_QR_KINDS.map((k) => ({ value: k.id, label: k.label }))} />
        </div>
        <div className="min-w-0 md:col-span-4">
          {kind === "location" ? (
            <SimpleSelect id="qr-place" label="Location" value={placeId || "__none__"} onChange={(v) => setPlaceId(v === "__none__" ? "" : v)} options={[{ value: "__none__", label: places.length ? "Choose a location…" : "Add a location first (Locations & Service Areas)" }, ...places.map((x) => ({ value: x.id, label: x.name }))]} />
          ) : kind === "staff" ? (
            <SimpleSelect
              id="qr-staff"
              label="Team member"
              value={staffId || "__none__"}
              onChange={(v) => setStaffId(v === "__none__" ? "" : v)}
              options={[
                { value: "__none__", label: teamWithIds.length ? "Choose a team member…" : "Add staff in Business Setup → Team first" },
                ...teamWithIds.map((t) => ({ value: t.id, label: t.name })),
              ]}
            />
          ) : (
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="qr-name">QR name</Label>
              <Input id="qr-name" list="qr-suggest" placeholder={kind === "custom" ? "e.g. Reception desk" : placeholder} value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void add(); }} />
            </div>
          )}
        </div>
        <div className="min-w-0 md:col-span-3">
          {kind !== "location" && places.length > 0 && (
            <SimpleSelect id="qr-place-opt" label="Location (optional)" value={placeId || "__none__"} onChange={(v) => setPlaceId(v === "__none__" ? "" : v)} options={[{ value: "__none__", label: "All / customer chooses" }, ...places.map((x) => ({ value: x.id, label: x.name }))]} />
          )}
        </div>
        <datalist id="qr-suggest">{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
        <div className="md:col-span-2 md:flex md:justify-end">
          <Button className="w-full md:w-auto" disabled={creating || (kind === "staff" && teamWithIds.length === 0) || (kind === "location" && places.length === 0)} onClick={() => void add()}>
            {creating ? <Loader2 className="animate-spin" /> : <Plus className="size-4" />} {creating ? "Creating…" : "Create QR"}
          </Button>
        </div>
        {kind === "custom" && (
          <div className="grid min-w-0 gap-1.5 md:col-span-12">
            <Label htmlFor="qr-purpose">What is this QR for? (optional)</Label>
            <Input id="qr-purpose" maxLength={200} value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="For example: printed on delivery boxes" />
          </div>
        )}
        {kind === "staff" && teamWithIds.length === 0 && (
          <p className="text-xs text-muted-foreground md:col-span-12">
            No saved team members yet. Add your staff under <strong>Business Setup → Team</strong> to create personal staff QR codes.
          </p>
        )}
      </div>
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/25 bg-destructive-container px-3.5 py-2.5">
          <span className="text-xs font-medium text-destructive">{selected.size} QR code{selected.size === 1 ? "" : "s"} selected</span>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>Clear</Button>
            <Button size="sm" variant="destructive" disabled={busyQr} onClick={() => setConfirmDeleteIds([...selected])}><Trash2 /> Delete selected</Button>
          </div>
        </div>
      )}
      {previewItem && (
        <div className="flex flex-col items-center gap-4 rounded-xl border border-primary/25 bg-surface-alt p-4 sm:flex-row sm:items-start">
          <div className="shrink-0 rounded-lg bg-white p-3 border border-border">
            <canvas ref={previewCanvasRef} className="aspect-square size-44" aria-label={`QR preview for ${previewItem.label}`} />
          </div>
          <div className="min-w-0 flex-1 space-y-2.5 text-center sm:text-left">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{previewItem.label}</p>
                <p className="mt-0.5 break-all rounded-md bg-card px-2 py-1 font-mono text-xs text-muted-foreground border border-border">{previewItem.url}</p>
              </div>
              <Button type="button" size="icon" variant="ghost" className="size-8 shrink-0" aria-label="Close preview" onClick={() => setPreviewItem(null)}><X className="size-4" /></Button>
            </div>
            <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
              <Button size="sm" onClick={() => void download(previewItem.label, previewItem.url).catch(() => toast.error("Couldn't download PNG"))}><Download /> PNG</Button>
              <Button size="sm" variant="outline" onClick={() => previewCanvasRef.current && void downloadCanvasImage(previewCanvasRef.current, `${(businessName || "business").replace(/[^\w]+/g, "_")}_${previewItem.label.replace(/[^\w]+/g, "_")}_QR`, "jpg")}><Download /> JPG</Button>
              <Button size="sm" variant="outline" onClick={async () => {
                const res = await shareQrAsset({ canvas: previewCanvasRef.current, url: previewItem.url, title: `${businessName} — ${previewItem.label}`, text: `Scan this QR code for ${previewItem.label}`, fileName: previewItem.code });
                if (!res.shared && (await copyText(previewItem.url))) toast.success("Link copied");
              }}><Share2 /> Share QR</Button>
              <Button size="sm" variant="outline" asChild>
                <a href={buildWhatsAppShareUrl(previewItem.url, `${businessName} — ${previewItem.label}`)} target="_blank" rel="noopener noreferrer"><MessageCircle /> WhatsApp</a>
              </Button>
              <Button size="sm" variant="outline" onClick={async () => (await copyText(previewItem.url)) && toast.success("Link copied")}><Copy /> Copy link</Button>
            </div>
          </div>
        </div>
      )}
      {rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">No extra QR codes yet. Choose a type above to create one, or open your main QR poster and Design Studio in &ldquo;QR &amp; Design Studio&rdquo;.</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full min-w-[740px] text-sm">
            <thead className="border-b border-border bg-surface-alt text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="w-10 px-4 py-3"><Checkbox aria-label="Select all review QR codes" checked={rows.length > 0 && rows.every((r) => selected.has(r.id))} onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())} /></th>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Type &amp; link</th>
                <th className="px-3 py-3 text-right tabular-nums">Scans</th>
                <th className="px-3 py-3 text-right tabular-nums">Drafts</th>
                <th className="px-3 py-3 text-right tabular-nums">Feedback</th>
                <th className="px-4 py-3 text-center">Active</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {rows.map((c: Tables<"review_qr_codes">) => {
                // Permanent link: it resolves this saved QR on every scan, so nothing needs reprinting after edits.
                const link = qrPermanentLink(origin, c.public_id);
                return (
                  <tr key={c.id} className="transition-colors hover:bg-surface-alt/60">
                    <td className="px-4 py-3 align-middle"><Checkbox aria-label={`Select QR ${c.code}`} checked={selected.has(c.id)} onCheckedChange={(v) => setSelected((old) => { const next = new Set(old); if (v) next.add(c.id); else next.delete(c.id); return next; })} /></td>
                    <td className="px-4 py-3 align-middle font-medium text-foreground">
                      <span className="block max-w-[200px] truncate">{c.label}</span>
                      <div className="font-mono text-[11px] font-normal text-muted-foreground">{c.code}</div>
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <span className="inline-flex rounded-pill bg-surface-container px-2.5 py-0.5 text-[11px] font-medium text-foreground">{qrTypeLabel(c.kind)}</span>
                      {c.location_id && <div className="mt-1 text-[11px] text-muted-foreground">{placeName(c.location_id) || c.location_name}</div>}
                      {c.purpose && <div className="mt-0.5 max-w-[220px] break-words text-[11px] text-muted-foreground">{c.purpose}</div>}
                      {c.kind === "staff" && <StaffLinkCell qr={c} team={team} onSaved={() => void qc.invalidateQueries({ queryKey: key })} />}
                    </td>
                    <td className="px-3 py-3 text-right align-middle font-mono text-xs tabular-nums">{data?.scans.get(c.code) ?? 0}</td>
                    <td className="px-3 py-3 text-right align-middle font-mono text-xs tabular-nums">{data?.drafts.get(c.code) ?? 0}</td>
                    <td className="px-3 py-3 text-right align-middle font-mono text-xs tabular-nums">{data?.feedback.get(c.code) ?? 0}</td>
                    <td className="px-4 py-3 text-center align-middle"><Switch checked={c.active} aria-label={`Active ${c.code}`} onCheckedChange={async (v) => { const { error: failure } = await supabase.from("review_qr_codes").update({ active: v }).eq("id", c.id).eq("business_id", businessId); if (failure) { toast.error(failure.message); return; } toast.success(v ? "QR switched on" : "QR switched off"); void invalidateBusinessConfig(qc, businessId, ["locations"]); }} /></td>
                    <td className="whitespace-nowrap px-4 py-3 text-right align-middle">
                      <div className="inline-flex items-center gap-1">
                        <Button variant="ghost" size="icon" className="size-8" title="Preview QR" aria-label="Preview QR" onClick={() => setPreviewItem({ label: c.label, code: c.code, url: link })}><Eye className="size-4" /></Button>
                        <Button variant="ghost" size="icon" className="size-8" title="Copy link" aria-label="Copy link" onClick={async () => (await copyText(link)) && toast.success("Link copied")}><Copy className="size-4" /></Button>
                        <Button variant="ghost" size="icon" className="size-8" title="Download PNG" aria-label="Download QR" onClick={() => void download(c.label, link).catch(() => toast.error("Couldn't download PNG"))}><Download className="size-4" /></Button>
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`More downloads or replace QR ${c.code}`} title="SVG, print PDF or replace" onClick={() => setManage(c)}><Replace className="size-4" /></Button>
                        <Button variant="ghost" size="icon" className="size-8 text-destructive hover:bg-destructive-container hover:text-destructive" title="Delete QR" disabled={busyQr} aria-label={`Delete QR ${c.code}`} onClick={() => setConfirmDeleteIds([c.id])}><Trash2 className="size-4" /></Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <QrCodeDialog qr={manage} businessName={businessName} onClose={() => setManage(null)} onChanged={() => void qc.invalidateQueries({ queryKey: key })} />
      <ConfirmActionDialog
        open={confirmDeleteIds !== null}
        onOpenChange={(next) => !next && setConfirmDeleteIds(null)}
        title={`Delete ${confirmDeleteIds?.length ?? 0} QR code${confirmDeleteIds?.length === 1 ? "" : "s"}?`}
        description="Printed links will be disabled immediately and moved to Deleted QR Codes; scan history is preserved."
        confirmLabel="Delete QR code"
        destructive
        busy={busyQr}
        onConfirm={() => (confirmDeleteIds ? deleteCodes(confirmDeleteIds) : undefined)}
      />
    </section>
  );
}

function findTeamMember(team: TeamMember[], name: string): TeamMember | null {
  const n = name.trim().toLowerCase();
  const hits = team.filter((t) => t.name.trim().toLowerCase() === n);
  return hits.length === 1 ? hits[0] ?? null : null;
}

/** Which team member a staff QR chooses on the review page; unlinked codes can be linked here. */
function StaffLinkCell({ qr, team, onSaved }: { qr: Tables<"review_qr_codes">; team: TeamMember[]; onSaved: () => void }) {
  const linked = team.find((t) => t.id && t.id === qr.team_member_id) ?? null;
  if (linked) return <div className="text-[11px] normal-case text-primary">Chooses {linked.name}</div>;
  const options = team.filter((t) => t.id);
  return (
    <div className="mt-1 normal-case">
      <span className="text-[11px] text-destructive">Not linked to a staff member</span>
      <select
        aria-label={`Link ${qr.label} to a staff member`}
        className="mt-1 block w-full max-w-[180px] rounded-md border border-input bg-background px-2 py-1 text-xs"
        defaultValue=""
        onChange={async (e) => {
          const id = e.target.value;
          if (!id) return;
          const { error } = await supabase.from("review_qr_codes").update({ team_member_id: id }).eq("id", qr.id).eq("business_id", qr.business_id);
          if (error) { toast.error(error.message); return; }
          toast.success("Staff QR linked");
          onSaved();
        }}
      >
        <option value="">Choose staff…</option>
        {options.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
    </div>
  );
}

function Invitations({ business, origin }: { business: Tables<"businesses">; origin: string }) {
  const qc = useQueryClient();
  const prepare = useServerFn(prepareReviewInvitation);
  const recordHandoff = useServerFn(recordReviewInvitationHandoff);
  const sendEmailInv = useServerFn(sendReviewInvitationEmail);
  const key = ["invitations", business.id];
  const { data, error: loadError, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [inv, opt] = await Promise.all([
        supabase.from("review_invitations").select("*").eq("business_id", business.id).order("created_at", { ascending: false }).limit(200),
        supabase.from("contact_opt_outs").select("*").eq("business_id", business.id).order("created_at", { ascending: false }),
      ]);
      if (inv.error) throw inv.error;
      if (opt.error) throw opt.error;
      return { invitations: inv.data ?? [], optOuts: opt.data ?? [] };
    },
  });
  const [channel, setChannel] = useState<"whatsapp" | "sms" | "email" | "link">("whatsapp");
  const [language, setLanguage] = useState<InviteLanguage>("English");
  const [recipient, setRecipient] = useState("");
  const [name, setName] = useState("");
  const [campaign, setCampaign] = useState("");
  const src = `invite-${channel}${campaign ? `-${slugify(campaign)}` : ""}`.slice(0, 40).replace(/-+$/, "");
  const link = origin ? `${origin}/r/${business.id}?src=${src}` : "";
  const auto = useMemo(() => inviteMessage(language, business.name || "us", link, name), [language, business.name, link, name]);
  const [message, setMessage] = useState("");
  const [edited, setEdited] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preparedDraft, setPreparedDraft] = useState<{ key: string; id: string } | null>(null);
  const [emailFallbackMsg, setEmailFallbackMsg] = useState<string | null>(null);
  useEffect(() => { if (!edited) setMessage(auto); }, [auto, edited]);
  const [optOut, setOptOut] = useState("");
  const optOutContacts = (data?.optOuts ?? []).map((o) => o.contact);
  const block = reviewInvitationBlock({ channel, recipient, consent, optOuts: optOutContacts });
  const draftKey = `${channel}|${recipient.trim()}|${language}|${message.slice(0, 1500)}|${consent}`;

  async function ensurePrepared(targetChannel: typeof channel) {
    if (preparedDraft && preparedDraft.key === draftKey) return { id: preparedDraft.id };
    const created = await prepare({
      data: {
        businessId: business.id,
        channel: targetChannel,
        recipient: recipient.trim(),
        language,
        message: message.slice(0, 1500),
        consent,
      },
    });
    setPreparedDraft({ key: draftKey, id: created.id });
    return { id: created.id };
  }

  async function openHandoff(overrideChannel?: "email" | "link") {
    const activeChannel = overrideChannel ?? channel;
    if (overrideChannel !== "link" && block) { toast.error(invitationBlockMessage(block)); return; }
    const popup = activeChannel === "link" ? null : window.open("about:blank", "_blank");
    if (popup) popup.opener = null;
    setBusy(true);
    try {
      const prepared = overrideChannel === "link" ? null : await ensurePrepared(activeChannel);
      if (activeChannel === "link") {
        if (!(await copyText(message))) throw new Error("Couldn't copy the message.");
        toast.success("Message copied to your clipboard");
        setEmailFallbackMsg(null);
        return;
      }
      await recordHandoff({ data: { businessId: business.id, invitationId: prepared!.id } });
      const href = inviteShareHref(activeChannel, recipient, message, `Your feedback for ${business.name}`);
      if (popup) popup.location.href = href;
      else window.location.assign(href);
      setConsent(false);
      setPreparedDraft(null);
      setEmailFallbackMsg(null);
      void qc.invalidateQueries({ queryKey: key });
    } catch (error) {
      popup?.close();
      toast.error(error instanceof Error ? error.message : "Couldn't open the message app.");
    } finally { setBusy(false); }
  }

  async function addOptOut() {
    const c = normalizeContact(optOut);
    if (c.length < 3) return;
    const { error } = await supabase.from("contact_opt_outs").insert({ business_id: business.id, contact: c });
    if (error && error.code !== "23505") { toast.error(error.message); return; }
    setOptOut("");
    void qc.invalidateQueries({ queryKey: key });
  }

  async function sendDirectEmail() {
    if (block) { toast.error(invitationBlockMessage(block)); return; }
    setBusy(true);
    setEmailFallbackMsg(null);
    try {
      const prepared = await ensurePrepared("email");
      const sent = await sendEmailInv({ data: { businessId: business.id, invitationId: prepared.id } });
      toast.success(
        `Invitation email sent to ${recipient.trim()}${sent.fallbackUsed ? ` via ${sent.provider.toUpperCase()} fallback` : ""}`,
      );
      setConsent(false);
      setPreparedDraft(null);
      void qc.invalidateQueries({ queryKey: key });
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Couldn't send the invitation email.";
      setEmailFallbackMsg(msg);
      toast.error(`${msg} Use Open email app or Copy message below.`);
    } finally { setBusy(false); }
  }

  return (
    <SectionCard title="Review invitations" description="Send a neutral request by email directly, or hand off to your own WhatsApp, SMS or email app. The message never asks for a positive rating.">
      {loadError && (
        <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
          <span>Couldn&apos;t load invitation history or opt-outs. {loadError instanceof Error ? loadError.message : ""}</span>
          <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
        </div>
      )}
      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <div className="grid min-w-0 content-start gap-3.5">
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <SimpleSelect id="inv-ch" label="Channel" value={channel} onChange={(v) => { setChannel(v as typeof channel); setConsent(false); }} options={[{ value: "whatsapp", label: "WhatsApp" }, { value: "sms", label: "SMS" }, { value: "email", label: "Email" }, { value: "link", label: "Copy message (receipt, website…)" }]} />
            <SimpleSelect id="inv-lang" label="Language" value={language} onChange={(v) => { setLanguage(v as InviteLanguage); setEdited(false); }} options={INVITE_LANGUAGES.map((l) => ({ value: l, label: languageLabel(l) }))} />
          </div>
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="inv-to">{channel === "email" ? "Customer email" : "Customer phone"} {channel === "link" ? "(optional)" : "(required)"}</Label>
              <Input
                id="inv-to"
                className="w-full min-w-0"
                type={channel === "email" ? "email" : "tel"}
                placeholder={channel === "email" ? "customer@example.com" : "+91 98765 43210"}
                value={recipient}
                onChange={(e) => { setRecipient(e.target.value); setConsent(false); }}
                maxLength={255}
              />
            </div>
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor="inv-name">Customer name (optional)</Label>
              <Input id="inv-name" className="w-full min-w-0" placeholder="e.g. Priya" value={name} onChange={(e) => { setName(e.target.value); setEdited(false); }} maxLength={60} />
            </div>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor="inv-camp">Campaign name (optional, for tracking)</Label>
            <Input id="inv-camp" className="w-full min-w-0" value={campaign} onChange={(e) => { setCampaign(e.target.value); setEdited(false); }} maxLength={30} placeholder="e.g. November" />
            {link && (
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-border/60 bg-secondary/30 px-2.5 py-2">
                <span className="min-w-0 flex-1 break-all font-mono text-[11px] leading-relaxed text-foreground/80">{link}</span>
                <button
                  type="button"
                  className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-primary hover:bg-primary/10 hover:underline"
                  onClick={async () => (await copyText(link)) && toast.success("Tracking link copied")}
                >
                  <Copy className="size-3" /> Copy link
                </button>
              </div>
            )}
          </div>
          <div className="grid min-w-0 gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="inv-msg">Message</Label>
              {edited && (
                <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => setEdited(false)}>
                  Reset template
                </button>
              )}
            </div>
            <Textarea id="inv-msg" className="w-full min-w-0" rows={5} maxLength={1500} value={message} onChange={(e) => { setMessage(e.target.value); setEdited(true); }} />
            <p className="text-right text-[11px] tabular-nums text-muted-foreground">{message.length}/1500</p>
          </div>
          {(channel !== "link" || recipient.trim()) && (
            <label className="flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-border/70 bg-secondary/20 px-3 py-2.5 text-sm leading-snug">
              <Switch className="shrink-0" checked={consent} onCheckedChange={setConsent} aria-label="Customer agreed to receive this invitation" />
              <span className="min-w-0 break-words">Customer agreed to receive this invitation</span>
            </label>
          )}
          {block && (
            <p className="flex min-w-0 items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
              <Ban className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 break-words">{invitationBlockMessage(block)}</span>
            </p>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {channel === "email"
              ? "Direct email sends through ReviewGeniePro mail only after you confirm customer consent and opt-out checks pass."
              : "Opening an app or copying a message is a handoff only; this screen cannot confirm that it was sent or delivered."}
          </p>
          {channel === "email" ? (
            <div className="grid min-w-0 gap-2">
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <Button variant="hero" className="h-auto min-h-9 w-full whitespace-normal py-2 text-center" disabled={busy || !!block || !message.trim()} onClick={() => void sendDirectEmail()}>
                  {busy ? <Loader2 className="shrink-0 animate-spin" /> : <Send className="shrink-0" />} {busy ? "Sending…" : "Send invitation email"}
                </Button>
                <Button variant="outline" className="h-auto min-h-9 w-full whitespace-normal py-2 text-center" disabled={busy || !!block || !message.trim()} onClick={() => void openHandoff("email")}>
                  <Mail className="shrink-0" /> Open email app
                </Button>
              </div>
              {emailFallbackMsg && (
                <div role="status" className="grid min-w-0 gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
                  <p className="break-words">{emailFallbackMsg}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={busy || !!block || !message.trim()} onClick={() => void openHandoff("email")}>
                      <Mail /> Open email app instead
                    </Button>
                    <Button size="sm" variant="glass" disabled={busy || !message.trim()} onClick={() => void openHandoff("link")}>
                      <Copy /> Copy message
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Button variant="hero" className="h-auto min-h-9 w-full whitespace-normal py-2 text-center" disabled={busy || !!block || !message.trim()} onClick={() => void openHandoff()}>
              {busy ? <Loader2 className="shrink-0 animate-spin" /> : channel === "whatsapp" ? <MessageCircle className="shrink-0" /> : channel === "sms" ? <MessageSquare className="shrink-0" /> : <Copy className="shrink-0" />}
              {busy ? "Preparing…" : channel === "link" ? "Copy message" : `Open ${channel === "whatsapp" ? "WhatsApp" : "SMS"}`}
            </Button>
          )}
        </div>
        <div className="grid min-w-0 content-start gap-4">
          <div className="min-w-0 rounded-xl border border-border bg-surface-alt p-3.5">
            <h4 className="mb-2 text-sm font-semibold">Opt-outs</h4>
            <div className="flex min-w-0 flex-wrap gap-2 sm:flex-nowrap">
              <Input
                className="min-w-0 flex-1"
                placeholder="Phone or email that asked not to be contacted"
                value={optOut}
                onChange={(e) => setOptOut(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") void addOptOut(); }}
                aria-label="Opt-out contact"
              />
              <Button variant="glass" className="shrink-0" onClick={() => void addOptOut()}><Ban /> Add</Button>
            </div>
            {isLoading ? (
              <p className="mt-2 text-xs text-muted-foreground">Loading opt-outs…</p>
            ) : (data?.optOuts ?? []).length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">No opted-out contacts.</p>
            ) : (
              <ul className="mt-2.5 flex flex-wrap gap-2">
                {(data?.optOuts ?? []).map((o) => (
                  <li key={o.id} className="flex max-w-full items-center gap-1.5 rounded-pill border border-border bg-card px-3 py-1 text-xs">
                    <span className="min-w-0 break-all">{o.contact}</span>
                    <button type="button" className="shrink-0 text-muted-foreground hover:text-destructive" aria-label={`Remove ${o.contact}`} onClick={async () => { const { error } = await supabase.from("contact_opt_outs").delete().eq("id", o.id).eq("business_id", business.id); if (error) { toast.error(error.message); return; } void qc.invalidateQueries({ queryKey: key }); }}><Trash2 className="size-3" /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="min-w-0 rounded-xl border border-border bg-surface-alt p-3.5">
            <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><QrCode className="size-4 shrink-0 text-primary" /> Invitation history {(data?.invitations ?? []).length > 0 ? `(${data!.invitations.length})` : ""}</h4>
            {isLoading ? (
              <p className="text-xs text-muted-foreground">Loading history…</p>
            ) : (data?.invitations ?? []).length === 0 ? <p className="text-xs text-muted-foreground">None yet.</p> : (
              <ul className="grid max-h-96 divide-y divide-border/70 overflow-y-auto text-sm">
                {data!.invitations.map((i) => {
                  const statusLabel = i.status === "handoff_opened"
                    ? (i.channel === "email" ? "Sent / opened" : "Handoff opened")
                    : i.consent_at ? "Prepared" : "Not recorded";
                  return (
                    <li key={i.id} className="grid min-w-0 gap-1 py-2.5">
                      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 flex-1 break-all text-xs font-medium text-foreground">{i.recipient || "(general link)"}</span>
                        <span className="shrink-0 rounded-pill border border-border bg-card px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{statusLabel}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                        <span className="capitalize">{i.channel}</span>
                        <span>·</span>
                        <span>{languageLabel(i.language)}</span>
                        <span>·</span>
                        <span>{new Date(i.created_at).toLocaleString()}</span>
                      </div>
                      {i.message && (
                        <p className="whitespace-pre-wrap break-words rounded-md bg-background/70 px-2 py-1.5 text-[11px] leading-relaxed text-muted-foreground">
                          {i.message}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </SectionCard>
  );
}
