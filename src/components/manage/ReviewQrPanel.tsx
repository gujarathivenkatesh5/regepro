import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import QRCode from "qrcode";
import { toast } from "sonner";
import { Copy, Download, FileText, Loader2, QrCode, RefreshCw, Replace, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { useBrand } from "@/hooks/use-brand";
import { platformQrLine } from "@/lib/brand-contact";
import { readAllPages } from "@/lib/complete-read";
import { friendlyDbError } from "@/lib/db-errors";
import { publicOrigin } from "@/lib/public-origin";
import { copyText } from "@/components/review/copy-text";
import { customerVisible } from "@/lib/review-locations";
import { QR_FAILURE_LABEL, dropOffRate, groupQrRows, qrPermanentLink, qrRowState, qrTypeLabel, type QrReport } from "@/lib/review-qr";
import { downloadQrPdf, downloadQrPng, downloadQrSvg, type QrArt } from "@/lib/review-qr-download";
import { SectionCard, SimpleSelect, Stat } from "./shared";

export type ReviewQr = Tables<"review_qr_codes">;
type DbErr = { code?: string | null; message?: string | null } | null;
const ownMessage = (e: DbErr) => (e?.code === "P0001" && e.message ? e.message : friendlyDbError(e));
const dayStart = (d: string) => (d ? new Date(`${d}T00:00:00`).toISOString() : "2000-01-01T00:00:00Z");
const dayEnd = (d: string) => (d ? new Date(`${d}T23:59:59.999`).toISOString() : new Date().toISOString());

export function useQrArt(businessName: string) {
  const footer = platformQrLine(useBrand().settings);
  return (qr: Pick<ReviewQr, "public_id" | "label" | "kind">, origin: string): QrArt => ({
    url: qrPermanentLink(origin, qr.public_id),
    title: qr.kind === "main" ? businessName || qr.label : qr.label,
    subtitle: qr.kind === "main" ? "Scan to review us" : businessName ? `${businessName} · scan to review` : "Scan to review",
    ...(footer ? { footer } : {}),
  });
}

/** Preview, link and downloads for one saved QR. The picture always encodes the QR's permanent link. */
export function QrCodeDialog({ qr, businessName, onClose, onChanged }: { qr: ReviewQr | null; businessName: string; onClose: () => void; onChanged: () => void }) {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(publicOrigin()), []);
  const art = useQrArt(businessName);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const [busy, setBusy] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [reason, setReason] = useState("");
  const link = qr && origin ? qrPermanentLink(origin, qr.public_id) : "";
  const state = qr ? qrRowState(qr) : "active";
  useEffect(() => { setReplacing(false); setReason(""); }, [qr?.id]);
  const draw = (node: HTMLCanvasElement | null) => {
    canvas.current = node;
    if (node && link) void QRCode.toCanvas(node, link, { width: 320, margin: 4, errorCorrectionLevel: "M" }).catch(() => undefined);
  };
  async function run(name: string, job: () => Promise<void>) {
    setBusy(name);
    try { await job(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't create the file"); } finally { setBusy(""); }
  }
  async function replace() {
    if (!qr) return;
    setBusy("replace");
    const { error } = await supabase.rpc("replace_review_qr", { _id: qr.id, _reason: reason.trim() });
    setBusy("");
    if (error) { toast.error(ownMessage(error)); return; }
    toast.success("New QR created. The old one is switched off and its history is kept.");
    onChanged(); onClose();
  }
  return (
    <Dialog open={qr !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {qr && <>
          <DialogHeader>
            <DialogTitle>{qr.label}</DialogTitle>
            <DialogDescription>{qrTypeLabel(qr.kind)} QR{qr.location_name ? ` · ${qr.location_name}` : ""}. The printed code never changes; you can edit names, locations and review links without reprinting.</DialogDescription>
          </DialogHeader>
          {state !== "active" && <p role="status" className="rounded-xl bg-warning/15 p-3 text-sm text-warning">{state === "replaced" ? "This QR was replaced. Scanning it shows a “replaced” message." : state === "deleted" ? "This QR is deleted." : "This QR is switched off. Scanning it shows an “unavailable” message."}</p>}
          <div className="mx-auto rounded-xl bg-white p-3"><canvas key={link} ref={draw} className="size-56" aria-label={`QR code for ${qr.label}`} /></div>
          <p className="break-all rounded-lg bg-surface-alt p-2 text-center font-mono text-xs text-code-text">{link}</p>
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="hero" disabled={!link || !!busy} onClick={() => void run("png", () => downloadQrPng(art(qr, origin), `${businessName}_${qr.label}`))}>{busy === "png" ? <Loader2 className="animate-spin" /> : <Download />} PNG</Button>
            <Button size="sm" variant="tile" disabled={!link || !!busy} onClick={() => void run("svg", () => downloadQrSvg(art(qr, origin), `${businessName}_${qr.label}`))}>{busy === "svg" ? <Loader2 className="animate-spin" /> : <Download />} SVG</Button>
            <Button size="sm" variant="tile" disabled={!link || !!busy} onClick={() => void run("pdf", () => downloadQrPdf([art(qr, origin)], "single", `${businessName}_${qr.label}`))}>{busy === "pdf" ? <Loader2 className="animate-spin" /> : <FileText />} Print PDF</Button>
            <Button size="sm" variant="tile" disabled={!link} onClick={async () => (await copyText(link)) && toast.success("Link copied")}><Copy /> Copy link</Button>
          </div>
          <p className="text-center text-xs text-muted-foreground">Print at 3 cm or larger and keep the white border. Posters, table stands and staff cards with your logo and colours are in &ldquo;QR &amp; Design Studio&rdquo;.</p>
          {state !== "replaced" && state !== "deleted" && (replacing ? (
            <div className="grid gap-2 rounded-xl border border-border p-3">
              <Label htmlFor="qr-replace-reason">Why are you replacing this QR?</Label>
              <Input id="qr-replace-reason" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: the printed copy was lost" />
              <p className="text-xs text-muted-foreground">A new code is made. The old printed code stops working for good and keeps its own history; nothing is moved to the new one.</p>
              <DialogFooter><Button variant="ghost" onClick={() => setReplacing(false)}>Cancel</Button><Button variant="destructive" disabled={reason.trim().length < 3 || busy === "replace"} onClick={() => void replace()}>{busy === "replace" && <Loader2 className="animate-spin" />} Replace QR</Button></DialogFooter>
            </div>
          ) : <Button variant="ghost" size="sm" className="justify-self-center" onClick={() => setReplacing(true)}><Replace /> Replace this QR with a new code</Button>)}
        </>}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Main Business QR plus one QR per customer-visible location. Missing ones are created on request (and once
 * automatically for businesses set up before QR codes existed); repeating it never makes duplicates.
 */
export function ReviewQrPanel({ businessId, businessName, setupCompleted, openFor = null, onOpened }: { businessId: string; businessName: string; setupCompleted: boolean; openFor?: string | null; onOpened?: () => void }) {
  const qc = useQueryClient();
  const key = ["review-qr-panel", businessId];
  const { data, isPending, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [codes, branches] = await Promise.all([
        readAllPages<ReviewQr>((from, to) => supabase.from("review_qr_codes").select("*").eq("business_id", businessId).in("kind", ["main", "location", "service_area"]).is("deleted_at", null).is("archived_at", null).is("replaced_at", null).order("created_at").order("id").range(from, to)),
        readAllPages((from, to) => supabase.from("branches").select("id, name, display_name, is_active, show_on_review_page, collect_reviews, valid_from, valid_until, position").eq("business_id", businessId).is("deleted_at", null).is("archived_at", null).order("position").order("id").range(from, to)),
      ]);
      return { codes, branches };
    },
  });
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(publicOrigin()), []);
  const art = useQrArt(businessName);
  // Held by id so the window always shows the saved QR as it is now, and closes if that QR is replaced or removed.
  const [openId, setOpenId] = useState<string | null>(null);
  const setOpen = (c: ReviewQr | null) => setOpenId(c?.id ?? null);
  const [busy, setBusy] = useState("");
  const refresh = () => { void qc.invalidateQueries({ queryKey: key }); void qc.invalidateQueries({ queryKey: ["qr-codes", businessId] }); void qc.invalidateQueries({ queryKey: ["review-qr-report", businessId] }); };

  const main = data?.codes.find((c) => c.kind === "main") ?? null;
  const eligible = useMemo(() => (data?.branches ?? []).filter((b) => b.is_active && b.show_on_review_page && b.collect_reviews), [data]);
  const missing = useMemo(() => eligible.filter((b) => !data?.codes.some((c) => c.location_id === b.id && c.auto)), [eligible, data]);
  const needsWork = setupCompleted && !!data && (!main || missing.length > 0);

  async function generate(silent = false) {
    setBusy("make");
    const { data: res, error: err } = await supabase.rpc("ensure_review_qr_codes", { _business_id: businessId });
    setBusy("");
    if (err) { if (!silent) toast.error(ownMessage(err)); return; }
    const r = (res ?? {}) as { created?: number; blocked?: number; reason?: string };
    if (r.blocked) toast.error(`${r.blocked} QR code${r.blocked === 1 ? "" : "s"} could not be created: ${r.reason || "your plan's QR allowance is used up"}. Nothing was lost; try again after freeing or upgrading your allowance.`);
    else if (!silent) toast.success(r.created ? `${r.created} QR code${r.created === 1 ? "" : "s"} created` : "Every QR code already exists");
    refresh();
  }
  // Businesses that finished Setup before QR codes existed get theirs the first time this screen opens.
  const tried = useRef(false);
  useEffect(() => {
    if (!needsWork || tried.current) return;
    tried.current = true;
    void generate(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsWork]);
  useEffect(() => {
    if (!openFor || !data) return;
    const hit = data.codes.find((c) => c.location_id === openFor);
    if (hit) setOpen(hit); else toast.error("This location has no QR yet. It needs to be active and shown to customers; then press “Create missing QR codes”.");
    onOpened?.();
  }, [openFor, data, onOpened]);

  if (!setupCompleted) return <SectionCard title="Your QR codes" description="Your Main Business QR and a QR for every location are created as soon as you save Business Setup."><p className="text-sm text-muted-foreground">Finish and save Business Setup to get your QR codes.</p></SectionCard>;
  if (isPending) return <p role="status" className="text-sm text-muted-foreground">Loading QR codes…</p>;
  if (error || !data) return <div role="alert" className="grid gap-2"><p>QR codes couldn't be loaded.</p><Button className="w-fit" variant="tile" onClick={() => void refetch()}>Try again</Button></div>;

  const locationCodes = data.codes.filter((c) => c.kind !== "main");
  const printable = data.codes.filter((c) => c.active);
  async function toggle(c: ReviewQr, on: boolean) {
    const { error: err } = await supabase.from("review_qr_codes").update({ active: on }).eq("id", c.id).eq("business_id", businessId);
    if (err) toast.error(ownMessage(err)); else { toast.success(on ? "QR switched on" : "QR switched off. Scanning it now shows an unavailable message."); refresh(); }
  }
  async function sheet() {
    setBusy("sheet");
    try { await downloadQrPdf(printable.map((c) => art(c, origin)), "sheet", `${businessName}_all`); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't create the sheet"); } finally { setBusy(""); }
  }
  const row = (c: ReviewQr) => {
    const branch = data.branches.find((b) => b.id === c.location_id);
    const usable = c.kind === "main" || (!!branch && customerVisible({ ...branch, deleted_at: null, archived_at: null }));
    return (
      <li key={c.id} className="flex min-w-0 flex-col gap-3 overflow-hidden rounded-xl border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 sm:flex-1">
          <p className="truncate font-medium">{c.kind === "main" ? "Main Business QR" : c.label}</p>
          <p className="truncate text-xs text-muted-foreground">{c.kind === "main" ? "Opens your review page; customers choose a location when you have more than one." : `${qrTypeLabel(c.kind)} QR · chooses this ${c.kind === "service_area" ? "service area" : "location"} for the customer`}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <Badge variant={c.active ? "secondary" : "outline"}>{c.active ? "Active" : "Switched off"}</Badge>
            {!usable && <Badge variant="outline">Location not available to customers</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
          <Switch checked={c.active} aria-label={`Active ${c.kind === "main" ? "Main Business QR" : c.label}`} onCheckedChange={(v) => void toggle(c, v)} />
          <Button size="sm" variant="tile" onClick={() => setOpen(c)}><QrCode /> View & download</Button>
        </div>
      </li>
    );
  };

  return (
    <SectionCard
      title="Your QR codes"
      description="One Main Business QR, plus a separate QR for every location or service area customers can see. Each printed code is permanent and always opens the right page."
      actions={<>
        <Button size="sm" variant="tile" disabled={!!busy} onClick={() => void generate()}>{busy === "make" ? <Loader2 className="animate-spin" /> : <Wand2 />} Create missing QR codes</Button>
        <Button size="sm" variant="tile" disabled={!!busy || !origin || !printable.length} onClick={() => void sheet()}>{busy === "sheet" ? <Loader2 className="animate-spin" /> : <FileText />} Print all on one sheet</Button>
      </>}
    >
      {(!main || missing.length > 0) && <p role="status" className="mb-3 rounded-xl bg-warning/15 p-3 text-sm text-warning">{!main ? "Your Main Business QR hasn't been created yet. " : ""}{missing.length > 0 ? `${missing.length} location${missing.length === 1 ? " has" : "s have"} no QR yet. ` : ""}Press “Create missing QR codes”.</p>}
      <ul className="grid min-w-0 grid-cols-1 gap-2">{main && row(main)}{locationCodes.map(row)}</ul>
      {!locationCodes.length && <p className="mt-3 text-sm text-muted-foreground">Add a location or service area and it gets its own QR automatically.</p>}
      <p className="mt-3 text-xs text-muted-foreground">Staff, campaign and custom QR codes are in “Staff QR & invitations”.</p>
      <QrCodeDialog qr={data.codes.find((c) => c.id === openId) ?? null} businessName={businessName} onClose={() => setOpen(null)} onChanged={refresh} />
    </SectionCard>
  );
}

/** QR performance: one business for its managers, or platform totals and diagnostics for the Master Admin. */
export function QrPerformancePanel({ businessId = null }: { businessId?: string | null }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [group, setGroup] = useState("code");
  const report = useQuery({
    queryKey: ["review-qr-report", businessId, from, to],
    queryFn: async (): Promise<QrReport> => {
      const { data, error } = await supabase.rpc("review_qr_report", { ...(businessId ? { _business_id: businessId } : {}), _since: dayStart(from), _until: dayEnd(to) });
      if (error || !data) throw new Error("QR performance couldn't be loaded. Check your access and try again.");
      return data as unknown as QrReport;
    },
  });
  if (report.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading QR performance…</p>;
  if (report.isError) return <div role="alert" className="grid gap-2"><p>{report.error.message}</p><Button className="w-fit" variant="tile" onClick={() => void report.refetch()}>Retry QR performance</Button></div>;
  const r = report.data;
  const pct = (sessions: number, opened: number) => { const v = dropOffRate(sessions, opened); return v === null ? "—" : `${v}%`; };
  const grouped = group === "code" ? [] : groupQrRows(r.codes, group as "kind" | "staff" | "location");
  const reasons = Object.entries(r.failure_reasons);
  return (
    <SectionCard
      title={businessId ? "QR code performance" : "QR codes across all businesses"}
      description="A link request is the QR address being opened, which also happens when a phone previews a link, so it is not proof of a person scanning. Sessions are counted once per customer visit that started a review. A reported submission is the customer's own word, not a verified published review."
      actions={<Button size="sm" variant="tile" disabled={report.isFetching} onClick={() => void report.refetch()}><RefreshCw /> Refresh</Button>}
    >
      <div className="grid min-w-0 grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-4">
        <Stat label="QR link requests" value={r.totals.requests} /><Stat label="Review page visits from QR" value={r.totals.visits} hint="Page loads, including repeat visits" />
        <Stat label="Review sessions from QR" value={r.totals.qr_sessions} hint={`${r.totals.sessions} in total, including direct links`} /><Stat label="Reviews written" value={r.totals.generated} />
        <Stat label="Copied" value={r.totals.copied} /><Stat label="Opened a review platform" value={r.totals.opened} />
        <Stat label="Reported as submitted" value={r.totals.confirmed} hint="Customer reported, not verified" /><Stat label="QR could not open" value={r.totals.failures} hint={reasons.map(([k, n]) => `${QR_FAILURE_LABEL[k] ?? k}: ${n}`).join(" · ") || undefined} />
      </div>
      {!businessId && <div className="mt-3 grid min-w-0 grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-4">
        <Stat label="QR codes" value={r.summary.total} hint={`${r.summary.active} active · ${r.summary.inactive} off · ${r.summary.replaced} replaced · ${r.summary.deleted} deleted`} />
        <Stat label="Businesses with QR codes" value={r.summary.businesses} />
        <Stat label="Businesses without a Main QR" value={r.diagnostics.businesses_without_main ?? 0} hint="Created when the owner next opens Locations" />
        <Stat label="Visible locations without a QR" value={r.diagnostics.locations_without_qr ?? 0} />
        <Stat label="Active QR on an unavailable location" value={r.diagnostics.qr_on_unavailable_location ?? 0} hint="Scans show an unavailable message" />
        <Stat label="Main / location / staff / other" value={<span className="text-base">{r.summary.main} / {r.summary.location} / {r.summary.staff} / {r.summary.other}</span>} />
      </div>}
      <div className="mt-4 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
        {businessId && <SimpleSelect id="qrrep-group" label="Compare" value={group} onChange={setGroup} options={[{ value: "code", label: "Each QR code" }, { value: "kind", label: "QR types" }, { value: "location", label: "Locations" }, { value: "staff", label: "Staff members" }]} />}
        <div className="grid min-w-0 gap-1.5"><Label htmlFor="qrrep-from">From</Label><Input id="qrrep-from" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="grid min-w-0 gap-1.5"><Label htmlFor="qrrep-to">To</Label><Input id="qrrep-to" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></div>
      </div>
      {businessId && group === "code" && <div className="mt-4 min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[900px] text-left text-sm [&_td]:pr-3 [&_th]:pr-3">
          <thead className="text-xs text-muted-foreground"><tr><th className="py-2">QR code</th><th>Type</th><th>Link requests</th><th>Page visits</th><th>Sessions</th><th>Written</th><th>Copied</th><th>Opened platform</th><th>Reported submitted</th><th>Left before opening</th></tr></thead>
          <tbody>
            {r.codes.map((c) => <tr key={c.id} className="border-t border-border">
              <td className="py-2 font-medium">{c.label}{(c.replaced || c.deleted || !c.active) && <span className="ml-1 text-xs font-normal text-muted-foreground">({c.replaced ? "replaced" : c.deleted ? "deleted" : "off"})</span>}<div className="text-xs font-normal text-muted-foreground">{[c.location, c.staff].filter(Boolean).join(" · ")}</div></td>
              <td>{qrTypeLabel(c.kind)}</td><td>{c.requests}</td><td>{c.visits}</td><td>{c.sessions}</td><td>{c.generated}</td><td>{c.copied}</td><td>{c.opened}</td><td>{c.confirmed}</td><td>{pct(c.sessions, c.opened)}</td>
            </tr>)}
            <tr className="border-t border-border text-muted-foreground"><td className="py-2">Direct links (no QR)</td><td>—</td><td>—</td><td>—</td><td>{r.direct.sessions}</td><td>{r.direct.generated}</td><td>{r.direct.copied}</td><td>{r.direct.opened}</td><td>{r.direct.confirmed}</td><td>{pct(r.direct.sessions, r.direct.opened)}</td></tr>
          </tbody>
        </table>
        {!r.codes.length && <p className="mt-2 text-sm text-muted-foreground">No QR codes yet.</p>}
      </div>}
      {businessId && group !== "code" && <div className="mt-4 min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
        <table className="w-full min-w-[560px] text-left text-sm [&_td]:px-3 [&_th]:px-3 [&_th]:whitespace-nowrap">
          <thead className="text-xs text-muted-foreground"><tr><th className="py-2">{group === "kind" ? "QR type" : group === "staff" ? "Staff member" : "Location"}</th><th>QR codes</th><th>Link requests</th><th>Sessions</th><th>Written</th><th>Opened platform</th><th>Reported submitted</th></tr></thead>
          <tbody>{grouped.map((g) => <tr key={g.key} className="border-t border-border"><td className="py-2 font-medium">{g.key}</td><td>{g.codes}</td><td>{g.requests}</td><td>{g.sessions}</td><td>{g.generated}</td><td>{g.opened}</td><td>{g.confirmed}</td></tr>)}</tbody>
        </table>
        {!grouped.length && <p className="mt-2 text-sm text-muted-foreground">No QR code has a {group === "staff" ? "staff member" : group === "location" ? "location" : "type"} to compare yet.</p>}
      </div>}
      {!businessId && <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain">
          <h4 className="mb-2 text-sm font-semibold">QR use by business</h4>
          <table className="w-full text-left text-sm"><thead className="text-xs text-muted-foreground"><tr><th className="py-2">Business</th><th>QR codes</th><th>Link requests</th><th>Could not open</th><th>Sessions</th></tr></thead>
            <tbody>{r.businesses.map((b) => <tr key={b.business_id} className="border-t border-border"><td className="py-2">{b.business_name}</td><td>{b.codes}</td><td>{b.requests}</td><td>{b.failures}</td><td>{b.sessions}</td></tr>)}</tbody></table>
          {!r.businesses.length && <p className="text-sm text-muted-foreground">No business has QR codes yet.</p>}
        </div>
        <div className="min-w-0">
          <h4 className="mb-2 text-sm font-semibold">Unusual activity</h4>
          <p className="mb-2 text-xs text-muted-foreground">QR codes opened 200 times or more in this period without one review session.</p>
          {(r.diagnostics.busy_without_sessions ?? []).length ? <ul className="grid min-w-0 gap-1 text-sm">{(r.diagnostics.busy_without_sessions ?? []).map((x, i) => <li key={`${x.business_id}-${i}`} className="flex min-w-0 justify-between gap-2 border-b border-border py-1"><span className="min-w-0 flex-1 truncate">{x.label} · {x.business_name}</span><span className="shrink-0">{x.requests} requests</span></li>)}</ul> : <p className="text-sm text-muted-foreground">Nothing unusual in this period.</p>}
        </div>
      </div>}
    </SectionCard>
  );
}
