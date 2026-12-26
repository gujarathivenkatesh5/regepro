import { useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, KanbanSquare, List, Loader2, Mail, MessageCircle, Phone, Plus, Search, Trash2, Upload, UserCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { phoneDigits } from "@/lib/growth-rules";
import type { PermissionSet } from "@/lib/people-rules";
import {
  conversionRate, csvToLeads, findDuplicates, formatMoney, LEAD_SOURCES, LEAD_STAGES, leadScore, LOST_REASONS, pipelineValue, scoreBand,
  sourceLabel, stageLabel,
} from "@/lib/crm-rules";
import { cn } from "@/lib/utils";
import { errorText } from "@/components/people/usePeopleRefs";
import { ActivityPanel } from "./ActivityPanel";
import { AiPanel } from "./AiPanel";
import { crmAccess, teamName, useCrmRefs } from "./useCrmRefs";
import { downloadSampleCsv } from "@/lib/csv-tools";

type Lead = Tables<"leads">;
const NONE = "__none__";

export function PipelineTab({ businessId, perms }: { businessId: string; perms: PermissionSet }) {
  const qc = useQueryClient();
  const acc = crmAccess(perms);
  const refs = useCrmRefs(businessId);
  const key = ["leads", businessId];
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [leads, pages] = await Promise.all([
        supabase.from("leads").select("*").eq("business_id", businessId).order("created_at", { ascending: false }).limit(3000),
        supabase.from("landing_pages").select("id, title").eq("business_id", businessId),
      ]);
      if (leads.error) throw leads.error;
      if (pages.error) throw pages.error;
      return { leads: leads.data.map((l) => ({ ...l, value: Number(l.value) })), pages: new Map((pages.data ?? []).map((p) => [p.id, p.title])) };
    },
  });
  const [view, setView] = useState<"board" | "list">("board");
  const [q, setQ] = useState("");
  const [source, setSource] = useState("all");
  const [who, setWho] = useState("all");
  const [open, setOpen] = useState<Lead | "new" | null>(null);
  const [lostFor, setLostFor] = useState<Lead | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [dragId, setDragId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const leads = data?.leads ?? [];
  const team = refs.data?.team ?? [];
  const currency = refs.data?.currency ?? "INR";
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
    void qc.invalidateQueries({ queryKey: ["customers", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-dup-customers", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
  };

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return leads.filter((l) => (source === "all" || l.source === source) && (who === "all" || (who === NONE ? !l.assigned_staff_id : l.assigned_staff_id === who))
      && (!s || [l.name, l.phone, l.email, l.interest, l.message, l.notes].some((x) => x.toLowerCase().includes(s))));
  }, [leads, q, source, who]);

  async function setStage(l: Lead, status: string, lost_reason = "") {
    if (status === l.status) return;
    if (status === "lost" && !lost_reason) { setLostFor(l); return; }
    const { error } = await supabase.from("leads").update({ status, ...(status === "lost" ? { lost_reason } : {}) }).eq("id", l.id);
    if (error) toast.error(error.message); else { toast.success(`Moved to ${stageLabel(status)}`); refresh(); }
  }

  async function bulkAssign(staffId: string) {
    const ids = [...picked];
    const { error } = await supabase.from("leads").update({ assigned_staff_id: staffId === NONE ? null : staffId }).in("id", ids);
    if (error) toast.error(error.message); else { toast.success(`${ids.length} lead(s) assigned`); setPicked(new Set()); refresh(); }
  }

  async function importCsv(file: File) {
    if (file.size > 2_000_000) { toast.error("File is too large (max 2 MB)"); return; }
    const { leads: rowsIn, skipped, headers } = csvToLeads(await file.text());
    if (!rowsIn.length) {
      const cols = headers.length ? ` Found columns: ${headers.slice(0, 8).join(", ")}.` : "";
      toast.error(`No rows with a name/business and a phone, contact, or email were found.${cols}`);
      return;
    }
    const fresh = rowsIn.filter((r) => findDuplicates(r, leads).length === 0);
    const dup = rowsIn.length - fresh.length;
    if (!confirm(`Import ${fresh.length} lead(s)? ${dup} duplicate(s) and ${skipped} incomplete row(s) will be skipped.`)) return;
    for (let i = 0; i < fresh.length; i += 200) {
      const { error } = await supabase.from("leads").insert(fresh.slice(i, i + 200).map((r) => ({ business_id: businessId, ...r })));
      if (error) { toast.error(error.message); break; }
    }
    toast.success("Import finished");
    refresh();
  }

  if (error || refs.error) return (
    <div role="alert" className="alert-clear-destructive flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load leads pipeline."}</span>
      <Button size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const pv = pipelineValue(leads);
  const pageName = (id: string | null) => (id ? data?.pages.get(id) ?? "Deleted page" : "");

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open leads" value={leads.filter((l) => !["won", "lost"].includes(l.status)).length} hint={`${leads.filter((l) => l.status === "new").length} new`} />
        <Stat label="Pipeline value" value={formatMoney(pv.open, currency)} hint={`Forecast ${formatMoney(pv.weighted, currency)}`} />
        <Stat label="Won" value={leads.filter((l) => l.status === "won").length} hint={formatMoney(leads.filter((l) => l.status === "won").reduce((a, l) => a + l.value, 0), currency)} />
        <Stat label="Conversion" value={`${conversionRate(leads)}%`} hint="Won of closed" />
      </div>
      <SectionCard
        title="Sales pipeline"
        description={acc.seeAll ? "Every enquiry and lead, from first contact to won or lost. Drag cards between stages." : "Leads assigned to you. Drag cards between stages."}
        actions={<>
          <Button size="sm" variant={view === "board" ? "secondary" : "ghost"} onClick={() => setView("board")}><KanbanSquare /> Board</Button>
          <Button size="sm" variant={view === "list" ? "secondary" : "ghost"} onClick={() => setView("list")}><List /> List</Button>
          <Button size="sm" variant="glass" disabled={!rows.length} onClick={() => downloadCsv(`leads_${businessId}.csv`,
            ["Date", "Name", "Phone", "Email", "Interest", "Message", "Source", "Page", "Campaign", "Stage", "Value", "Expected close", "Assigned to", "Score", "Lost reason", "Notes"],
            rows.map((l) => [l.created_at, l.name, l.phone, l.email, l.interest, l.message, sourceLabel(l.source), pageName(l.landing_page_id), l.campaign, stageLabel(l.status), l.value, l.expected_close ?? "", teamName(team, l.assigned_staff_id), leadScore(l), l.lost_reason, l.notes]))}><Download /> CSV</Button>
          {acc.manage && <>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Import leads from CSV" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importCsv(f); e.target.value = ""; }} />
            <Button size="sm" variant="ghost" onClick={() => downloadSampleCsv("crmLeads")}><Download /> Sample CSV</Button>
            <Button size="sm" variant="glass" onClick={() => fileRef.current?.click()}><Upload /> Import CSV</Button>
          </>}
          {(acc.manage || acc.own) && <Button size="sm" variant="hero" onClick={() => setOpen("new")}><Plus /> New lead</Button>}
        </>}
      >
        <div className="mb-4 grid gap-2 md:grid-cols-[1fr_180px_200px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search name, phone, message" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search leads" />
          </div>
          <SimpleSelect id="ld-src" value={source} onChange={setSource} options={[{ value: "all", label: "Any source" }, ...[...new Set(leads.map((l) => l.source))].map((s) => ({ value: s, label: sourceLabel(s) }))]} />
          {acc.seeAll && <SimpleSelect id="ld-who" value={who} onChange={setWho} options={[{ value: "all", label: "Anyone" }, { value: NONE, label: "Unassigned" }, ...team.map((t) => ({ value: t.id, label: t.full_name }))]} />}
        </div>
        {leads.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No leads yet. Add one, import a CSV, or publish a landing page with an enquiry form.</p>
        ) : view === "board" ? (
          <div className="flex min-w-0 max-w-full gap-3 overflow-x-auto pb-2 overscroll-x-contain">
            {LEAD_STAGES.map((st) => {
              const col = rows.filter((l) => l.status === st.value);
              return (
                <div
                  key={st.value}
                  className={cn(
                    "flex w-72 shrink-0 min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-secondary/20 p-2.5",
                    dragId && "border-dashed",
                  )}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => { const l = leads.find((x) => x.id === dragId); setDragId(null); if (l) void setStage(l, st.value); }}
                >
                  <div className="mb-2 flex min-w-0 items-center justify-between gap-2 px-1 text-sm">
                    <span className="truncate font-semibold">{st.label}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {col.length} · {formatMoney(col.reduce((a, l) => a + l.value, 0), currency)}
                    </span>
                  </div>
                  <ul className="flex max-h-[68vh] min-w-0 flex-col gap-2 overflow-y-auto overflow-x-hidden pr-0.5">
                    {col.slice(0, 100).map((l) => (
                      <LeadCard key={l.id} l={l} team={team} currency={currency} onOpen={() => setOpen(l)} onDrag={() => setDragId(l.id)} />
                    ))}
                  </ul>
                  {col.length > 100 && (
                    <p className="mt-2 px-1 text-center text-[11px] text-muted-foreground">
                      Showing 100 of {col.length} leads
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <>
            {acc.manage && picked.size > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-secondary/40 p-2 text-sm">
                <UserCheck className="size-4" /> {picked.size} selected — assign to
                <SimpleSelect id="bulk-assign" value="" onChange={bulkAssign} className="w-48" options={[{ value: NONE, label: "Nobody" }, ...team.map((t) => ({ value: t.id, label: t.full_name }))]} />
              </div>
            )}
            <ul className="flex min-w-0 flex-col gap-2">
              {rows.map((l) => (
                <li key={l.id} className="flex min-w-0 items-center gap-2">
                  {acc.manage && <Checkbox aria-label={`Select ${l.name}`} checked={picked.has(l.id)} onCheckedChange={(c) => { const n = new Set(picked); if (c) n.add(l.id); else n.delete(l.id); setPicked(n); }} />}
                  <button type="button" onClick={() => setOpen(l)} className="min-w-0 flex-1 overflow-hidden rounded-xl border border-border bg-secondary/30 p-3 text-left transition-colors hover:border-primary/50">
                    <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                      <span className="min-w-0 break-words font-medium">{l.name}</span>
                      <span className="min-w-0 truncate text-xs text-muted-foreground">{l.phone || l.email} · {sourceLabel(l.source)} · {teamName(team, l.assigned_staff_id)} · {new Date(l.created_at).toLocaleDateString()}</span>
                      <span className="ml-auto flex shrink-0 flex-wrap items-center gap-1"><ScoreBadge l={l} />{l.value > 0 && <Badge variant="outline">{formatMoney(l.value, currency)}</Badge>}<Badge variant={l.status === "new" ? "default" : "secondary"}>{stageLabel(l.status)}</Badge></span>
                    </div>
                    {(l.interest || l.message) && <p className="mt-1 line-clamp-1 break-words text-sm text-muted-foreground">{[l.interest, l.message].filter(Boolean).join(" — ")}</p>}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </SectionCard>

      {open && <LeadDialog businessId={businessId} lead={open === "new" ? null : open} leads={leads} acc={acc} pageName={pageName} onClose={() => setOpen(null)} onSaved={refresh} onStage={setStage} />}

      <Dialog open={!!lostFor} onOpenChange={(o) => !o && setLostFor(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Why was {lostFor?.name} lost?</DialogTitle><DialogDescription>This helps you see patterns in the sales reports.</DialogDescription></DialogHeader>
          <div className="grid gap-2 sm:grid-cols-2">
            {LOST_REASONS.map((r) => <Button key={r} variant="glass" onClick={() => { const l = lostFor!; setLostFor(null); void setStage(l, "lost", r); }}>{r}</Button>)}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ScoreBadge({ l }: { l: Lead }) {
  if (l.status === "won" || l.status === "lost") return null;
  const s = leadScore(l);
  const band = scoreBand(s);
  return <Badge variant={band === "hot" ? "default" : "outline"} title="Lead score (contact details, consent, source, interest, value, stage, age)">{band === "hot" ? "Hot" : band === "warm" ? "Warm" : "Cold"} {s}</Badge>;
}

function LeadCard({ l, team, currency, onOpen, onDrag }: { l: Lead; team: { id: string; full_name: string }[]; currency: string; onOpen: () => void; onDrag: () => void }) {
  return (
    <li draggable onDragStart={onDrag} className="min-w-0 max-w-full">
      <button
        type="button"
        onClick={onOpen}
        className="block w-full min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-2.5 text-left text-sm transition-colors hover:border-primary/50"
      >
        <p className="line-clamp-2 break-words font-medium leading-snug text-foreground">{l.name}</p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{l.interest || l.phone || l.email}</p>
        <div className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-1.5 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            <ScoreBadge l={l} />
            {l.value > 0 && <span className="tabular-nums text-foreground">{formatMoney(l.value, currency)}</span>}
          </div>
          <span className="max-w-[110px] truncate text-muted-foreground">{teamName(team, l.assigned_staff_id)}</span>
        </div>
      </button>
    </li>
  );
}

function LeadDialog({ businessId, lead, leads, acc, pageName, onClose, onSaved, onStage }: {
  businessId: string; lead: Lead | null; leads: Lead[]; acc: ReturnType<typeof crmAccess>; pageName: (id: string | null) => string;
  onClose: () => void; onSaved: () => void; onStage: (l: Lead, s: string) => Promise<void>;
}) {
  const refs = useCrmRefs(businessId);
  const team = refs.data?.team ?? [];
  const branches = refs.data?.branches ?? [];
  const [f, setF] = useState(() => ({
    name: lead?.name ?? "", phone: lead?.phone ?? "", email: lead?.email ?? "", interest: lead?.interest ?? "", notes: lead?.notes ?? "",
    value: lead ? String(lead.value || "") : "", expected_close: lead?.expected_close ?? "", source: lead?.source ?? "manual",
    assigned: lead?.assigned_staff_id ?? NONE, branch: lead?.branch_id ?? NONE, consent: lead?.consent ?? false,
  }));
  const [busy, setBusy] = useState(false);
  const [converting, setConverting] = useState(false);
  const { data: customers = [] } = useQuery({
    queryKey: ["crm-dup-customers", businessId],
    queryFn: async () => (await supabase.from("customers").select("id, name, phone, email").eq("business_id", businessId).limit(5000)).data ?? [],
  });
  const dups = [...findDuplicates({ phone: f.phone, email: f.email, ...(lead ? { id: lead.id } : {}) }, leads).map((d) => `lead “${d.name}” (${stageLabel(d.status)})`),
    ...findDuplicates({ phone: f.phone, email: f.email }, customers).filter((c) => c.id !== lead?.customer_id).map((d) => `customer “${d.name}”`)];
  const canEdit = !lead || acc.manage || acc.own;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) { toast.error("Enter a name"); return; }
    if (!f.phone.trim() && !f.email.trim()) { toast.error("Enter a phone number or email"); return; }
    const value = Number(f.value || 0);
    if (!(value >= 0)) { toast.error("Value must be a positive number"); return; }
    const values = {
      name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim().toLowerCase(), interest: f.interest.trim(), notes: f.notes.trim(),
      value, expected_close: f.expected_close || null, source: f.source, consent: f.consent,
      ...(acc.manage ? { assigned_staff_id: f.assigned === NONE ? null : f.assigned, branch_id: f.branch === NONE ? null : f.branch } : {}),
    };
    setBusy(true);
    const res = lead ? await supabase.from("leads").update(values).eq("id", lead.id) : await supabase.from("leads").insert({ ...values, business_id: businessId });
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return; }
    toast.success(lead ? "Saved" : "Lead added");
    onSaved();
    if (!lead) onClose();
  }
  async function convert() {
    if (!lead || converting) return;
    setConverting(true);
    try {
      const { error } = await supabase.rpc("convert_lead_to_customer", { _lead_id: lead.id });
      if (error) toast.error(errorText(error)); else { toast.success("Marked as won and saved as a customer"); onSaved(); onClose(); }
    } finally {
      setConverting(false);
    }
  }
  async function remove() {
    if (!lead || !confirm(`Delete the lead ${lead.name}? Its history is deleted too.`)) return;
    const { error } = await supabase.from("leads").delete().eq("id", lead.id);
    if (error) toast.error(error.message); else { onSaved(); onClose(); }
  }

  const details = (
    <form id="lead-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      {([["name", "Name *", 120], ["phone", "Phone", 30], ["email", "Email", 255], ["interest", "Interested in", 200]] as const).map(([k, label, max]) => (
        <div key={k} className="grid gap-1.5"><Label htmlFor={`ld-${k}`}>{label}</Label><Input id={`ld-${k}`} maxLength={max} disabled={!canEdit} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
      ))}
      <div className="grid gap-1.5"><Label htmlFor="ld-value">Deal value</Label><Input id="ld-value" inputMode="decimal" disabled={!canEdit} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></div>
      <div className="grid gap-1.5"><Label htmlFor="ld-close">Expected close</Label><Input id="ld-close" type="date" disabled={!canEdit} value={f.expected_close} onChange={(e) => setF({ ...f, expected_close: e.target.value })} /></div>
      <SimpleSelect id="ld-source" label="Source" value={f.source} onChange={(v) => setF({ ...f, source: v })} options={[...new Set([f.source, ...LEAD_SOURCES])].map((s) => ({ value: s, label: sourceLabel(s) }))} />
      {acc.manage && <SimpleSelect id="ld-assign" label="Assigned to" value={f.assigned} onChange={(v) => setF({ ...f, assigned: v })} options={[{ value: NONE, label: refs.data?.autoAssign && !lead ? "Automatic (round robin)" : "Nobody" }, ...team.map((t) => ({ value: t.id, label: t.full_name }))]} />}
      {acc.manage && branches.length > 0 && <SimpleSelect id="ld-branch" label="Branch" value={f.branch} onChange={(v) => setF({ ...f, branch: v })} options={[{ value: NONE, label: "Any branch" }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} />}
      <label className="flex items-center gap-2 self-end text-sm"><Checkbox checked={f.consent} disabled={!canEdit} onCheckedChange={(c) => setF({ ...f, consent: !!c })} /> Agreed to be contacted</label>
      <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="ld-notes">Notes</Label><Textarea id="ld-notes" rows={3} maxLength={2000} disabled={!canEdit} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
      {dups.length > 0 && <p className="rounded-lg bg-warning/15 p-2 text-sm sm:col-span-2">Possible duplicate: same phone or email as {dups.slice(0, 3).join(", ")}.</p>}
      {lead && (lead.message || lead.landing_page_id || lead.preferred_contact) && (
        <dl className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-1 rounded-lg bg-secondary/30 p-3 text-sm sm:col-span-2">
          {([["Message", lead.message], ["Page", pageName(lead.landing_page_id)], ["Campaign", lead.campaign], ["Preferred contact", lead.preferred_contact], ["Preferred time", lead.preferred_time], ...Object.entries((lead.answers as Record<string, string>) ?? {})] as [string, string][]).filter(([, v]) => v).map(([k, v]) => (
            <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd className="whitespace-pre-wrap">{String(v)}</dd></div>
          ))}
        </dl>
      )}
    </form>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{lead ? lead.name : "New lead"}</DialogTitle>
          <DialogDescription>{lead ? `${sourceLabel(lead.source)} · added ${new Date(lead.created_at).toLocaleString()} · ${teamName(team, lead.assigned_staff_id)}` : "Add an enquiry from a call, walk-in, WhatsApp or referral."}</DialogDescription>
        </DialogHeader>
        {lead && (
          <div className="flex flex-wrap items-center gap-2">
            <SimpleSelect id="ld-stage" value={lead.status} onChange={(v) => void onStage(lead, v).then(onClose)} className="w-44" options={LEAD_STAGES.map((s) => ({ value: s.value, label: s.label }))} />
            {lead.status === "lost" && lead.lost_reason && <Badge variant="outline">Lost: {lead.lost_reason}</Badge>}
            {phoneDigits(lead.phone) && <Button asChild variant="glass" size="sm"><a href={`tel:+${phoneDigits(lead.phone)}`}><Phone /> Call</a></Button>}
            {phoneDigits(lead.phone) && <Button asChild variant="glass" size="sm"><a href={`https://wa.me/${phoneDigits(lead.phone)}`} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp</a></Button>}
            {lead.email && <Button asChild variant="glass" size="sm"><a href={`mailto:${lead.email}`}><Mail /> Email</a></Button>}
            {canEdit && <Button size="sm" variant="secondary" disabled={converting || busy} onClick={convert}>{converting ? <Loader2 className="animate-spin" /> : <UserCheck />} {lead.customer_id ? "Mark won" : "Won → save as customer"}</Button>}
          </div>
        )}
        {lead ? (
          <Tabs defaultValue="details">
            <TabsList><TabsTrigger value="details">Details</TabsTrigger><TabsTrigger value="history">History & follow-ups</TabsTrigger><TabsTrigger value="ai">AI assistant</TabsTrigger></TabsList>
            <TabsContent value="details" forceMount className="mt-3 data-[state=inactive]:hidden">{details}</TabsContent>
            <TabsContent value="history" className="mt-3"><ActivityPanel businessId={businessId} leadId={lead.id} team={team} canEdit={canEdit} /></TabsContent>
            <TabsContent value="ai" className="mt-3"><AiPanel businessId={businessId} leadId={lead.id} scope="record" /></TabsContent>
          </Tabs>
        ) : details}
        <DialogFooter className="gap-2">
          {lead && acc.manage && <Button variant="ghost" className="mr-auto text-destructive" onClick={remove}><Trash2 /> Delete</Button>}
          <Button variant="ghost" onClick={onClose}>Close</Button>
          {canEdit && <Button type="submit" form="lead-form" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {lead ? "Save" : "Add lead"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
