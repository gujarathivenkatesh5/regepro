import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Check,
  CheckCircle2,
  Download,
  KanbanSquare,
  List,
  Loader2,
  Mail,
  Maximize2,
  MessageCircle,
  Minimize2,
  Phone,
  Plus,
  Search,
  Trash2,
  Upload,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/complete-read";
import { formatPhoneForWhatsApp } from "@/lib/world-locale";
import type { PermissionSet } from "@/lib/people-rules";
import {
  conversionRate, findDuplicates, formatMoney, LEAD_BUSINESS_CATEGORY_MAX_LEN,
  LEAD_BUSINESS_NAME_MAX_LEN, LEAD_CONTACT_PERSON_MAX_LEN, LEAD_SOURCES, LEAD_STAGES,
  leadScore, LOST_REASONS, MAX_CSV_LEAD_ROWS, mergeLeadEntityCustom, parseLeadsCsv,
  pipelineValue, readLeadEntityInfo, scoreBand, sourceLabel, stageLabel,
  type ImportedLead, type LeadEntityType,
} from "@/lib/crm-rules";
import { cn } from "@/lib/utils";
import { errorText } from "@/components/people/usePeopleRefs";
import { ActivityPanel } from "./ActivityPanel";
import { AiPanel } from "./AiPanel";
import { crmAccess, teamName, useCrmRefs } from "./useCrmRefs";
import { downloadSampleCsv } from "@/lib/csv-tools";

type Lead = Tables<"leads">;
const NONE = "__none__";
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const ENTITY_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: NONE, label: "Auto-detect" },
  { value: "individual", label: "End customer (Individual / B2C)" },
  { value: "business", label: "Business / Organization (B2B)" },
];
const entityBadgeLabel = (t: LeadEntityType) =>
  t === "business" ? "B2B" : t === "individual" ? "B2C" : "";

function dialDigits(phone: string | null | undefined, country?: string | null): string {
  const raw = (phone ?? "").trim();
  if (!raw) return "";
  const rawDigits = raw.replace(/\D/g, "");
  if (!rawDigits) return "";
  if (raw.startsWith("+")) {
    return rawDigits.length >= 7 && rawDigits.length <= 15 ? rawDigits : "";
  }
  if (rawDigits.startsWith("00")) {
    const intl = rawDigits.slice(2);
    return intl.length >= 7 && intl.length <= 15 ? intl : "";
  }
  const stripped = rawDigits.replace(/^0+/, "");
  if (stripped.length < 7 || stripped.length > 15) return "";
  const formatted = formatPhoneForWhatsApp(stripped, country).replace(/\D/g, "");
  return formatted.length >= 7 && formatted.length <= 15 ? formatted : "";
}

function formatAnswerValue(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

type PendingImport = {
  fresh: ImportedLead[];
  dup: number;
  inCsvDup: number;
  skipped: number;
  invalidValue: number;
  truncated: boolean;
};

export function PipelineTab({ businessId, perms }: { businessId: string; perms: PermissionSet }) {
  const qc = useQueryClient();
  const acc = crmAccess(perms);
  const refs = useCrmRefs(businessId);
  const canDrag = acc.manage || acc.own;
  const key = ["leads", businessId];
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [leadsRows, pagesRows] = await Promise.all([
        readAllPages<Lead>((from, to) =>
          supabase
            .from("leads")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        ),
        readAllPages<{ id: string; title: string }>((from, to) =>
          supabase
            .from("landing_pages")
            .select("id, title")
            .eq("business_id", businessId)
            .is("deleted_at", null)
            .order("id")
            .range(from, to),
        ),
      ]);
      return {
        leads: leadsRows.map((l) => ({ ...l, value: Number(l.value) })),
        pages: new Map(pagesRows.map((p) => [p.id, p.title])),
      };
    },
  });
  const [view, setView] = useState<"board" | "list">("board");
  const [q, setQ] = useState("");
  const [source, setSource] = useState("all");
  const [stageFilter, setStageFilter] = useState("all");
  const [who, setWho] = useState("all");
  const [colLimits, setColLimits] = useState<Record<string, number>>({});
  const [expandAllCols, setExpandAllCols] = useState(false);
  const [listLimit, setListLimit] = useState(100);
  const [busyLeadIds, setBusyLeadIds] = useState<Set<string>>(() => new Set());
  const [openId, setOpenId] = useState<string | "new" | null>(null);
  const [lostForId, setLostForId] = useState<string | null>(null);
  const [otherLostMode, setOtherLostMode] = useState(false);
  const [customLostReason, setCustomLostReason] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setOpenId(null);
    setPicked(new Set());
    setQ("");
    setSource("all");
    setStageFilter("all");
    setWho("all");
    setColLimits({});
    setExpandAllCols(false);
    setListLimit(100);
    setLostForId(null);
    setOtherLostMode(false);
    setCustomLostReason("");
    setDragId(null);
    setPendingImport(null);
    setBulkBusy(false);
    setImporting(false);
    setBusyLeadIds(new Set());
  }, [businessId]);

  useEffect(() => {
    setPicked(new Set());
  }, [businessId, q, source, stageFilter, who]);

  const leads = data?.leads ?? [];
  const team = refs.data?.team ?? [];
  const currency = refs.data?.currency ?? "";
  const formatAmount = (n: number) => (currency ? formatMoney(n, currency) : n.toFixed(2));

  const openLead = useMemo(
    () => (openId && openId !== "new" ? leads.find((l) => l.id === openId) ?? null : null),
    [openId, leads],
  );
  const lostFor = useMemo(
    () => (lostForId ? leads.find((l) => l.id === lostForId) ?? null : null),
    [lostForId, leads],
  );

  useEffect(() => {
    if (!isLoading && openId && openId !== "new" && !openLead) {
      setOpenId(null);
    }
  }, [isLoading, openId, openLead]);

  useEffect(() => {
    if (!isLoading && lostForId && !lostFor) {
      setLostForId(null);
      setOtherLostMode(false);
      setCustomLostReason("");
    }
  }, [isLoading, lostForId, lostFor]);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
    void qc.invalidateQueries({ queryKey: ["customers", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-dup-customers", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
  };

  const baseRows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return leads.filter((l) => {
      const ent = readLeadEntityInfo(l.custom);
      return (
        (source === "all" || l.source === source) &&
        (who === "all" || (who === NONE ? !l.assigned_staff_id : l.assigned_staff_id === who)) &&
        (!s ||
          [l.name, ent.businessName, ent.businessCategory, ent.contactPerson, ent.entityType, l.phone, l.email, l.interest, l.message, l.notes].some((x) =>
            x.toLowerCase().includes(s),
          ))
      );
    });
  }, [leads, q, source, who]);

  const rows = useMemo(
    () => (stageFilter === "all" ? baseRows : baseRows.filter((l) => l.status === stageFilter)),
    [baseRows, stageFilter],
  );

  const stageCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const l of baseRows) counts.set(l.status, (counts.get(l.status) ?? 0) + 1);
    return counts;
  }, [baseRows]);

  const hasHiddenInBoard = useMemo(
    () =>
      !expandAllCols &&
      LEAD_STAGES.some((st) => {
        if (stageFilter !== "all" && stageFilter !== st.value) return false;
        const count = stageCounts.get(st.value) ?? 0;
        return count > (colLimits[st.value] ?? 100);
      }),
    [expandAllCols, stageFilter, stageCounts, colLimits],
  );

  async function setStage(l: Lead, status: string, lost_reason = ""): Promise<boolean> {
    if (status === l.status || busyLeadIds.has(l.id)) return false;
    if (status === "lost" && !lost_reason) {
      setOtherLostMode(false);
      setCustomLostReason("");
      setLostForId(l.id);
      return false;
    }
    setBusyLeadIds((prev) => {
      const next = new Set(prev);
      next.add(l.id);
      return next;
    });
    try {
      const { error } = await supabase
        .from("leads")
        .update({ status, ...(status === "lost" ? { lost_reason } : {}) })
        .eq("id", l.id)
        .eq("business_id", businessId);
      if (error) {
        toast.error(error.message);
        return false;
      }
      toast.success(`${l.name} moved to ${stageLabel(status)}`);
      refresh();
      return true;
    } finally {
      setBusyLeadIds((prev) => {
        const next = new Set(prev);
        next.delete(l.id);
        return next;
      });
    }
  }

  async function bulkAssign(staffId: string) {
    const ids = [...picked];
    if (!ids.length || !staffId || bulkBusy) return;
    setBulkBusy(true);
    try {
      const { data: updated, error } = await supabase
        .from("leads")
        .update({ assigned_staff_id: staffId === NONE ? null : staffId })
        .eq("business_id", businessId)
        .in("id", ids)
        .select("id");
      if (error) toast.error(error.message);
      else {
        const count = updated?.length ?? 0;
        toast.success(
          count === ids.length
            ? `${count} lead(s) assigned`
            : `${count} of ${ids.length} lead(s) assigned`,
        );
        setPicked(new Set());
        refresh();
      }
    } finally {
      setBulkBusy(false);
    }
  }

  const allVisiblePicked = rows.length > 0 && rows.every((l) => picked.has(l.id));
  function togglePickAllVisible(checked: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      for (const l of rows) {
        if (checked) next.add(l.id);
        else next.delete(l.id);
      }
      return next;
    });
  }

  async function prepareImportCsv(file: File) {
    if (importing) return;
    if (file.size > 2_000_000) { toast.error("File is too large (max 2 MB)"); return; }
    let text: string;
    try {
      text = await file.text();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not read CSV file.");
      return;
    }
    const { leads: rowsIn, skipped, skippedInvalid, truncated, headers } = parseLeadsCsv(text);
    if (!rowsIn.length) {
      const cols = headers.length ? ` Found columns: ${headers.slice(0, 8).join(", ")}.` : "";
      toast.error(`No valid rows with a name/business and a phone, contact, or email were found.${cols}`);
      return;
    }
    const seen: { id: string; name: string; phone: string; email: string }[] = [];
    const fresh: ImportedLead[] = [];
    let dup = 0;
    let inCsvDup = 0;
    for (let i = 0; i < rowsIn.length; i++) {
      const r = rowsIn[i]!;
      if (findDuplicates(r, leads).length > 0) {
        dup++;
        continue;
      }
      if (findDuplicates(r, seen).length > 0) {
        inCsvDup++;
        continue;
      }
      seen.push({ id: `csv-${i}`, name: r.name, phone: r.phone, email: r.email });
      fresh.push(r);
    }
    if (fresh.length === 0) {
      toast.info(
        `No new leads to import (${dup} existing duplicate(s), ${inCsvDup} in-file duplicate(s), ${skipped} skipped${truncated ? `, truncated at ${MAX_CSV_LEAD_ROWS} rows` : ""}).`,
      );
      return;
    }
    setPendingImport({ fresh, dup, inCsvDup, skipped, invalidValue: skippedInvalid, truncated });
  }

  async function executeImport() {
    if (!pendingImport || importing) return;
    const { fresh, dup, inCsvDup, truncated } = pendingImport;
    setImporting(true);
    let inserted = 0;
    let failed = false;
    try {
      for (let i = 0; i < fresh.length; i += 200) {
        // Map strictly to DB columns (never spread client-only fields that PostgREST rejects with PGRST204).
        const batch = fresh.slice(i, i + 200).map((r) => {
          const custom = mergeLeadEntityCustom({}, {
            ...(r.entityType ? { entityType: r.entityType } : {}),
            ...(r.businessCategory ? { businessCategory: r.businessCategory } : {}),
            ...(r.contactPerson ? { contactPerson: r.contactPerson } : {}),
          });
          return {
            business_id: businessId,
            name: r.name.slice(0, 120),
            phone: r.phone.slice(0, 30),
            email: r.email.slice(0, 255),
            interest: r.interest.slice(0, 200),
            value: r.value,
            source: r.source.slice(0, 60) || "csv_import",
            ...(r.notes ? { notes: r.notes.slice(0, 2000) } : {}),
            ...(r.expected_close ? { expected_close: r.expected_close } : {}),
            ...(r.consent !== undefined ? { consent: r.consent } : {}),
            ...(Object.keys(custom).length > 0 ? { custom: custom as NonNullable<Json> } : {}),
          };
        });
        const { error } = await supabase.from("leads").insert(batch);
        if (error) {
          failed = true;
          toast.error(`Import stopped after ${inserted} lead(s): ${error.message}`);
          break;
        }
        inserted += batch.length;
      }
      if (!failed) {
        const notes: string[] = [];
        if (dup) notes.push(`${dup} duplicate skipped`);
        if (inCsvDup) notes.push(`${inCsvDup} in-file duplicate skipped`);
        if (truncated) notes.push(`rows past ${MAX_CSV_LEAD_ROWS} not imported`);
        toast.success(`Imported ${inserted} lead(s)${notes.length ? ` (${notes.join(", ")})` : ""}`);
      }
      setPendingImport(null);
      refresh();
    } finally {
      setImporting(false);
    }
  }

  if (error || refs.error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load leads pipeline."}</span>
      <Button size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const pv = pipelineValue(leads);
  const pageName = (id: string | null) => (id ? data?.pages.get(id) ?? "Deleted page" : "");
  const closeLostDialog = () => {
    setLostForId(null);
    setOtherLostMode(false);
    setCustomLostReason("");
  };

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Open leads" value={leads.filter((l) => !["won", "lost"].includes(l.status)).length} hint={`${leads.filter((l) => l.status === "new").length} new`} />
        <Stat label="Pipeline value" value={formatAmount(pv.open)} hint={`Forecast ${formatAmount(pv.weighted)}`} />
        <Stat label="Won" value={leads.filter((l) => l.status === "won").length} hint={formatAmount(leads.filter((l) => l.status === "won").reduce((a, l) => a + l.value, 0))} />
        <Stat label="Conversion" value={`${conversionRate(leads)}%`} hint="Won of closed" />
      </div>
      <SectionCard
        title="Sales pipeline"
        description={acc.seeAll ? "Every enquiry and lead, from first contact to won or lost. Drag cards between stages." : "Leads assigned to you. Drag cards between stages."}
        actions={<>
          <Button size="sm" variant={view === "board" ? "secondary" : "ghost"} onClick={() => setView("board")}><KanbanSquare className="size-4" /> Board</Button>
          <Button size="sm" variant={view === "list" ? "secondary" : "ghost"} onClick={() => setView("list")}><List className="size-4" /> List</Button>
          {view === "board" && (hasHiddenInBoard || expandAllCols) && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setExpandAllCols((v) => !v);
                if (expandAllCols) setColLimits({});
              }}
            >
              {expandAllCols ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
              {expandAllCols ? "Compact columns" : "Show all leads"}
            </Button>
          )}
          <Button size="sm" variant="glass" disabled={!rows.length} onClick={() => downloadCsv(`leads_${businessId}.csv`,
            ["Date", "Name", "Type", "Business category", "Contact person", "Phone", "Email", "Interest", "Message", "Source", "Page", "Campaign", "Stage", "Value", "Expected close", "Assigned to", "Score", "Lost reason", "Notes"],
            rows.map((l) => {
              const ent = readLeadEntityInfo(l.custom);
              return [l.created_at, l.name, ent.entityType || "auto", ent.businessCategory, ent.contactPerson, l.phone, l.email, l.interest, l.message, sourceLabel(l.source), pageName(l.landing_page_id), l.campaign, stageLabel(l.status), l.value, l.expected_close ?? "", teamName(team, l.assigned_staff_id), leadScore(l), l.lost_reason, l.notes];
            }))}><Download className="size-4" /> CSV</Button>
          {acc.manage && <>
            <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Import leads from CSV" onChange={(e) => { const f = e.target.files?.[0]; if (f) void prepareImportCsv(f); e.target.value = ""; }} />
            <Button size="sm" variant="ghost" onClick={() => downloadSampleCsv("crmLeads")}><Download className="size-4" /> Sample CSV</Button>
            <Button size="sm" variant="glass" disabled={importing} onClick={() => fileRef.current?.click()}>
              {importing ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />} Import CSV
            </Button>
          </>}
          {(acc.manage || acc.own) && <Button size="sm" variant="hero" onClick={() => setOpenId("new")}><Plus className="size-4" /> New lead</Button>}
        </>}
      >
        <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_180px_200px]">
          <div className="relative min-w-0 sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="h-9 pl-9" placeholder="Search name, phone, message" value={q} onChange={(e) => { setQ(e.target.value); setListLimit(100); }} aria-label="Search leads" />
          </div>
          <SimpleSelect id="ld-src" value={source} onChange={(v) => { setSource(v); setListLimit(100); }} options={[{ value: "all", label: "Any source" }, ...[...new Set(leads.map((l) => l.source))].map((s) => ({ value: s, label: sourceLabel(s) }))]} />
          {acc.seeAll && <SimpleSelect id="ld-who" value={who} onChange={(v) => { setWho(v); setListLimit(100); }} options={[{ value: "all", label: "Anyone" }, { value: NONE, label: "Unassigned" }, ...team.map((t) => ({ value: t.id, label: t.full_name }))]} />}
        </div>
        {leads.length > 0 && (
          <div className="mb-4 flex min-w-0 flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={stageFilter === "all" ? "secondary" : "ghost"}
              className="h-7 rounded-pill px-2.5 text-xs"
              onClick={() => { setStageFilter("all"); setListLimit(100); }}
            >
              All stages
              <Badge variant="outline" className="ml-1 tabular-nums">{baseRows.length}</Badge>
            </Button>
            {LEAD_STAGES.map((st) => {
              const cnt = stageCounts.get(st.value) ?? 0;
              return (
                <Button
                  key={st.value}
                  type="button"
                  size="sm"
                  variant={stageFilter === st.value ? "secondary" : "ghost"}
                  className="h-7 rounded-pill px-2.5 text-xs"
                  onClick={() => { setStageFilter(st.value); setListLimit(100); }}
                >
                  {st.label}
                  <Badge variant="outline" className="ml-1 tabular-nums">{cnt}</Badge>
                </Button>
              );
            })}
          </div>
        )}
        {leads.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No leads yet. Add one, import a CSV, or publish a landing page with an enquiry form.</p>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">No leads match the current filters.</p>
        ) : view === "board" ? (
          <div className="flex min-w-0 max-w-full gap-3 overflow-x-auto pb-2 overscroll-x-contain">
            {LEAD_STAGES.filter((st) => stageFilter === "all" || stageFilter === st.value).map((st) => {
              const col = rows.filter((l) => l.status === st.value);
              const limit = expandAllCols ? col.length : (colLimits[st.value] ?? 100);
              const visibleCol = col.slice(0, limit);
              const remaining = Math.max(0, col.length - visibleCol.length);
              return (
                <div
                  key={st.value}
                  className={cn(
                    "flex w-[min(82vw,18rem)] shrink-0 min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-secondary/20 p-2.5 sm:w-72",
                    stageFilter !== "all" && "w-full sm:w-full",
                    canDrag && dragId && "border-dashed",
                  )}
                  onDragOver={(e) => {
                    if (canDrag && dragId) e.preventDefault();
                  }}
                  onDrop={() => {
                    if (!canDrag) { setDragId(null); return; }
                    const l = leads.find((x) => x.id === dragId);
                    setDragId(null);
                    if (l) void setStage(l, st.value);
                  }}
                >
                  <div className="mb-2 flex min-w-0 items-center justify-between gap-2 px-1 text-sm">
                    <span className="truncate font-semibold">{st.label}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {col.length} · {formatAmount(col.reduce((a, l) => a + l.value, 0))}
                    </span>
                  </div>
                  <ul className="flex max-h-[68vh] min-w-0 flex-col gap-2 overflow-y-auto overflow-x-hidden pr-0.5">
                    {visibleCol.map((l) => (
                      <LeadCard
                        key={l.id}
                        l={l}
                        team={team}
                        currency={currency}
                        canDrag={canDrag}
                        canMarkContacted={canDrag && l.status === "new"}
                        busy={busyLeadIds.has(l.id)}
                        onMarkContacted={() => void setStage(l, "contacted")}
                        onOpen={() => setOpenId(l.id)}
                        onDrag={() => setDragId(l.id)}
                        onDragEnd={() => setDragId(null)}
                      />
                    ))}
                  </ul>
                  {remaining > 0 && (
                    <div className="mt-2 flex flex-col gap-1.5 px-1">
                      <p className="text-center text-[11px] tabular-nums text-muted-foreground">
                        Showing {visibleCol.length} of {col.length} leads
                      </p>
                      <div className="flex items-center justify-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 flex-1 text-xs"
                          onClick={() =>
                            setColLimits((prev) => ({
                              ...prev,
                              [st.value]: (prev[st.value] ?? 100) + 100,
                            }))
                          }
                        >
                          +{Math.min(100, remaining)} more
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={() =>
                            setColLimits((prev) => ({
                              ...prev,
                              [st.value]: col.length,
                            }))
                          }
                        >
                          All ({col.length})
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="space-y-3">
            {acc.manage && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-secondary/30 px-3 py-2 text-xs">
                <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                  <Checkbox
                    aria-label="Select all filtered leads"
                    checked={allVisiblePicked}
                    onCheckedChange={(c) => togglePickAllVisible(!!c)}
                  />
                  <span>Select all filtered ({rows.length})</span>
                </label>
                {picked.size > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1 font-medium text-foreground">
                      <UserCheck className="size-3.5" /> {picked.size} selected — assign to
                    </span>
                    <SimpleSelect
                      id="bulk-assign"
                      value=""
                      placeholder="Assign to…"
                      disabled={bulkBusy}
                      onChange={bulkAssign}
                      className="w-44"
                      options={[
                        { value: NONE, label: "Nobody" },
                        ...team.map((t) => ({ value: t.id, label: t.full_name })),
                      ]}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={bulkBusy}
                      className="h-8 text-xs"
                      onClick={() => setPicked(new Set())}
                    >
                      Clear
                    </Button>
                  </div>
                )}
              </div>
            )}
            <ul className="flex min-w-0 flex-col gap-2">
              {rows.slice(0, listLimit).map((l) => {
                const isBusy = busyLeadIds.has(l.id);
                return (
                  <li key={l.id} className="flex min-w-0 items-center gap-2">
                    {acc.manage && (
                      <Checkbox
                        aria-label={`Select ${l.name}`}
                        checked={picked.has(l.id)}
                        onCheckedChange={(c) => {
                          const n = new Set(picked);
                          if (c) n.add(l.id);
                          else n.delete(l.id);
                          setPicked(n);
                        }}
                      />
                    )}
                    <div className="flex min-w-0 flex-1 flex-col gap-2 overflow-hidden rounded-xl border border-border bg-secondary/30 p-3 transition-colors hover:border-primary/50 sm:flex-row sm:items-center">
                      <button
                        type="button"
                        onClick={() => setOpenId(l.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
                          <span className="min-w-0 break-words [overflow-wrap:anywhere] font-medium text-foreground">{l.name}</span>
                          {entityBadgeLabel(readLeadEntityInfo(l.custom).entityType) && (
                            <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                              {entityBadgeLabel(readLeadEntityInfo(l.custom).entityType)}
                            </Badge>
                          )}
                          <span className="min-w-0 truncate text-xs text-muted-foreground">
                            {l.phone || l.email} · {sourceLabel(l.source)} · {teamName(team, l.assigned_staff_id)} · {new Date(l.created_at).toLocaleDateString()}
                          </span>
                        </div>
                        {(l.interest || l.message || readLeadEntityInfo(l.custom).businessName || readLeadEntityInfo(l.custom).businessCategory) && (
                          <p className="mt-1 line-clamp-1 break-words [overflow-wrap:anywhere] text-xs text-muted-foreground">
                            {(() => {
                              const ent = readLeadEntityInfo(l.custom);
                              const entityTag = [
                                ent.businessName && ent.businessName.toLowerCase() !== l.name.toLowerCase() ? ent.businessName : "",
                                ent.businessCategory,
                              ].filter(Boolean).join(" · ");
                              return [entityTag, l.interest, l.message].filter(Boolean).join(" — ");
                            })()}
                          </p>
                        )}
                      </button>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <ScoreBadge l={l} />
                        {l.value > 0 && <Badge variant="outline">{formatAmount(l.value)}</Badge>}
                        <Badge
                          variant={l.status === "new" ? "default" : "secondary"}
                          className={cn(l.status === "contacted" && "border-success/40 bg-success/10 text-success")}
                        >
                          {l.status === "contacted" && <CheckCircle2 className="mr-1 size-3" />}
                          {stageLabel(l.status)}
                        </Badge>
                        {canDrag && l.status === "new" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            className="h-7 text-xs"
                            onClick={() => void setStage(l, "contacted")}
                          >
                            {isBusy ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                            Mark contacted
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex flex-col items-center justify-between gap-2 text-xs text-muted-foreground sm:flex-row">
              <span className="tabular-nums">
                Showing {Math.min(listLimit, rows.length)} of {rows.length} leads
              </span>
              {rows.length > listLimit && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs"
                    onClick={() => setListLimit((n) => n + 100)}
                  >
                    Show {Math.min(100, rows.length - listLimit)} more
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 text-xs"
                    onClick={() => setListLimit(rows.length)}
                  >
                    Show all ({rows.length})
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </SectionCard>

      {(openId === "new" || openLead) && (
        <LeadDialog
          key={openId === "new" ? `new-${businessId}` : `${businessId}-${openLead!.id}`}
          businessId={businessId}
          lead={openId === "new" ? null : openLead}
          leads={leads}
          acc={acc}
          busyStage={openLead ? busyLeadIds.has(openLead.id) : false}
          pageName={pageName}
          onClose={() => setOpenId(null)}
          onSaved={refresh}
          onStage={setStage}
        />
      )}

      <Dialog open={!!lostFor} onOpenChange={(o) => !o && closeLostDialog()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Why was {lostFor?.name} lost?</DialogTitle>
            <DialogDescription>This helps you see patterns in the sales reports.</DialogDescription>
          </DialogHeader>
          {otherLostMode ? (
            <form
              className="grid gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                const trimmed = customLostReason.trim();
                if (!trimmed || !lostFor) {
                  toast.error("Enter a brief reason");
                  return;
                }
                const target = lostFor;
                closeLostDialog();
                void setStage(target, "lost", `Other: ${trimmed}`);
              }}
            >
              <div className="grid gap-1.5">
                <Label htmlFor="lost-custom-reason">Reason</Label>
                <Input
                  id="lost-custom-reason"
                  maxLength={200}
                  placeholder="Describe why the deal was lost…"
                  value={customLostReason}
                  onChange={(e) => setCustomLostReason(e.target.value)}
                  autoFocus
                />
              </div>
              <DialogFooter className="gap-2">
                <Button type="button" variant="ghost" onClick={() => setOtherLostMode(false)}>Back</Button>
                <Button type="submit" variant="destructive">Mark lost</Button>
              </DialogFooter>
            </form>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {LOST_REASONS.map((r) => (
                <Button
                  key={r}
                  variant="glass"
                  onClick={() => {
                    if (r === "Other") {
                      setOtherLostMode(true);
                      return;
                    }
                    const target = lostFor!;
                    closeLostDialog();
                    void setStage(target, "lost", r);
                  }}
                >
                  {r}
                </Button>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={!!pendingImport}
        onOpenChange={(o) => !o && !importing && setPendingImport(null)}
        title={pendingImport ? `Import ${pendingImport.fresh.length} lead(s)?` : "Import leads?"}
        {...(pendingImport
          ? {
              description:
                [
                  pendingImport.dup ? `${pendingImport.dup} existing duplicate(s) skipped.` : "",
                  pendingImport.inCsvDup ? `${pendingImport.inCsvDup} duplicate row(s) inside this file skipped.` : "",
                  pendingImport.skipped ? `${pendingImport.skipped} incomplete/invalid row(s) skipped.` : "",
                  pendingImport.invalidValue ? `(${pendingImport.invalidValue} had negative or invalid deal values.)` : "",
                  pendingImport.truncated ? `Warning: rows beyond the ${MAX_CSV_LEAD_ROWS.toLocaleString()}-row limit will NOT be imported.` : "",
                ]
                  .filter(Boolean)
                  .join(" ") || "All rows passed duplicate and format checks.",
            }
          : {})}
        confirmLabel="Import leads"
        busy={importing}
        onConfirm={executeImport}
      />
    </div>
  );
}

function ScoreBadge({ l }: { l: Lead }) {
  if (l.status === "won" || l.status === "lost") return null;
  const s = leadScore(l);
  const band = scoreBand(s);
  return <Badge variant={band === "hot" ? "default" : "outline"} title="Lead score (contact details, consent, source, interest, value, stage, age)">{band === "hot" ? "Hot" : band === "warm" ? "Warm" : "Cold"} {s}</Badge>;
}

function LeadCard({
  l,
  team,
  currency,
  canDrag,
  canMarkContacted,
  busy,
  onMarkContacted,
  onOpen,
  onDrag,
  onDragEnd,
}: {
  l: Lead;
  team: { id: string; full_name: string }[];
  currency: string;
  canDrag: boolean;
  canMarkContacted: boolean;
  busy: boolean;
  onMarkContacted: () => void;
  onOpen: () => void;
  onDrag: () => void;
  onDragEnd: () => void;
}) {
  return (
    <li
      draggable={canDrag}
      onDragStart={canDrag ? onDrag : undefined}
      onDragEnd={onDragEnd}
      className="min-w-0 max-w-full"
    >
      <div className="w-full min-w-0 max-w-full overflow-hidden rounded-lg border border-border bg-card p-2.5 text-left text-sm transition-colors hover:border-primary/50">
        <button type="button" onClick={onOpen} className="block w-full min-w-0 text-left">
          <div className="flex items-start justify-between gap-1.5">
            <p className="line-clamp-2 min-w-0 flex-1 break-words [overflow-wrap:anywhere] font-medium leading-snug text-foreground">{l.name}</p>
            {(() => {
              const tag = entityBadgeLabel(readLeadEntityInfo(l.custom).entityType);
              return tag ? <Badge variant="outline" className="shrink-0 px-1 py-0 text-[9px]">{tag}</Badge> : null;
            })()}
          </div>
          {(() => {
            const ent = readLeadEntityInfo(l.custom);
            const meta = [
              ent.contactPerson && ent.contactPerson.toLowerCase() !== l.name.toLowerCase() ? ent.contactPerson : "",
              ent.businessName && ent.businessName.toLowerCase() !== l.name.toLowerCase() ? ent.businessName : "",
              ent.businessCategory,
            ].filter(Boolean).join(" · ");
            return meta ? (
              <p className="mt-0.5 truncate text-[11px] font-medium text-primary/90">{meta}</p>
            ) : null;
          })()}
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{l.interest || l.phone || l.email}</p>
          <div className="mt-2 flex min-w-0 flex-wrap items-center justify-between gap-1.5 text-xs">
            <div className="flex flex-wrap items-center gap-1">
              <ScoreBadge l={l} />
              {l.value > 0 && <span className="tabular-nums text-foreground">{currency ? formatMoney(l.value, currency) : l.value.toFixed(2)}</span>}
            </div>
            <span className="max-w-[110px] truncate text-muted-foreground">{teamName(team, l.assigned_staff_id)}</span>
          </div>
        </button>
        {canMarkContacted && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={onMarkContacted}
            className="mt-2 h-7 w-full text-xs"
          >
            {busy ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
            Mark contacted
          </Button>
        )}
      </div>
    </li>
  );
}

type LeadFormState = {
  entity_type: string;
  name: string;
  business_name: string;
  business_category: string;
  contact_person: string;
  phone: string;
  email: string;
  interest: string;
  notes: string;
  value: string;
  expected_close: string;
  source: string;
  assigned: string;
  branch: string;
  consent: boolean;
};

function initialLeadForm(lead: Lead | null): LeadFormState {
  const ent = readLeadEntityInfo(lead?.custom);
  return {
    entity_type: ent.entityType || NONE,
    name: lead?.name ?? "",
    business_name: ent.businessName,
    business_category: ent.businessCategory,
    contact_person: ent.contactPerson,
    phone: lead?.phone ?? "",
    email: lead?.email ?? "",
    interest: lead?.interest ?? "",
    notes: lead?.notes ?? "",
    value: lead ? String(lead.value || "") : "",
    expected_close: lead?.expected_close ?? "",
    source: lead?.source ?? "manual",
    assigned: lead?.assigned_staff_id ?? NONE,
    branch: lead?.branch_id ?? NONE,
    consent: lead?.consent ?? false,
  };
}

function LeadDialog({ businessId, lead, leads, acc, busyStage, pageName, onClose, onSaved, onStage }: {
  businessId: string; lead: Lead | null; leads: Lead[]; acc: ReturnType<typeof crmAccess>; busyStage: boolean; pageName: (id: string | null) => string;
  onClose: () => void; onSaved: () => void; onStage: (l: Lead, s: string) => Promise<boolean>;
}) {
  const refs = useCrmRefs(businessId);
  const team = refs.data?.team ?? [];
  const branches = refs.data?.branches ?? [];
  const [f, setF] = useState<LeadFormState>(() => initialLeadForm(lead));
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => JSON.stringify(initialLeadForm(lead)));
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [converting, setConverting] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState<
    { kind: "close" } | { kind: "convert" } | { kind: "stage"; status: string } | null
  >(null);

  const isDirty = JSON.stringify(f) !== savedSnapshot;
  const {
    data: customers = [],
    isLoading: customersLoading,
    error: dupCheckError,
    refetch: refetchDupCustomers,
  } = useQuery({
    queryKey: ["crm-dup-customers", businessId],
    queryFn: async () =>
      readAllPages<{ id: string; name: string; phone: string; email: string; status: string }>((from, to) =>
        supabase
          .from("customers")
          .select("id, name, phone, email, status")
          .eq("business_id", businessId)
          .order("id")
          .range(from, to),
      ),
  });
  const linkedCustomer = lead?.customer_id
    ? customers.find((c) => c.id === lead.customer_id) ?? null
    : null;
  const linkedCustomerDnc = linkedCustomer?.status === "do_not_contact";
  const waitingForLinkedStatus = Boolean(lead?.customer_id && (customersLoading || dupCheckError));
  const dial = lead ? dialDigits(lead.phone, refs.data?.country) : "";

  const dups = [...findDuplicates({ phone: f.phone, email: f.email.trim(), ...(lead ? { id: lead.id } : {}) }, leads).map((d) => `lead “${d.name}” (${stageLabel(d.status)})`),
    ...findDuplicates({ phone: f.phone, email: f.email.trim() }, customers).filter((c) => c.id !== lead?.customer_id).map((d) => `customer “${d.name}”`)];
  const canEdit = !lead || acc.manage || acc.own;
  const actionBusy = busy || deleting || converting || busyStage;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (actionBusy) return;
    if (!f.name.trim()) { toast.error("Enter a name"); return; }
    if (!f.phone.trim() && !f.email.trim()) { toast.error("Enter a phone number or email"); return; }
    const trimmedEmail = f.email.trim();
    if (trimmedEmail && !EMAIL_RE.test(trimmedEmail)) { toast.error("Enter a valid email or leave it empty"); return; }
    const rawVal = f.value.trim();
    const value = rawVal === "" ? 0 : Number(rawVal);
    if (!Number.isFinite(value) || value < 0 || value >= 1e12) {
      toast.error("Deal value must be a valid number between 0 and 999,999,999,999");
      return;
    }
    const values = {
      name: f.name.trim(), phone: f.phone.trim(), email: trimmedEmail.toLowerCase(), interest: f.interest.trim(), notes: f.notes.trim(),
      value, expected_close: f.expected_close || null, source: f.source, consent: f.consent,
      custom: mergeLeadEntityCustom(lead?.custom, {
        entityType: f.entity_type === "individual" || f.entity_type === "business" ? f.entity_type : "",
        businessName: f.business_name,
        businessCategory: f.business_category,
        contactPerson: f.contact_person,
      }) as NonNullable<Json>,
      ...(acc.manage ? { assigned_staff_id: f.assigned === NONE ? null : f.assigned, branch_id: f.branch === NONE ? null : f.branch } : {}),
    };
    setBusy(true);
    try {
      const res = lead
        ? await supabase.from("leads").update(values).eq("id", lead.id).eq("business_id", businessId)
        : await supabase.from("leads").insert({ ...values, business_id: businessId });
      if (res.error) { toast.error(res.error.message); return; }
      toast.success(lead ? "Saved" : "Lead added");
      setSavedSnapshot(JSON.stringify(f));
      onSaved();
      if (!lead) onClose();
    } finally {
      setBusy(false);
    }
  }

  async function performConvert() {
    if (!lead || converting || busy || deleting) return;
    setConverting(true);
    try {
      const { data: customerId, error } = await supabase.rpc("convert_lead_to_customer", { _lead_id: lead.id });
      if (error) { toast.error(errorText(error)); return; }
      const ent = readLeadEntityInfo(lead.custom);
      if (customerId && (ent.businessName || ent.businessCategory || ent.entityType || ent.contactPerson)) {
        const custRes = await supabase
          .from("customers")
          .select("name, company, category, custom")
          .eq("id", customerId)
          .eq("business_id", businessId)
          .maybeSingle();
        if (!custRes.error && custRes.data) {
          const patch: { company?: string; category?: string; custom?: NonNullable<Json> } = {};
          const nextCompany = ent.businessName || (ent.entityType === "business" ? lead.name : "");
          if (nextCompany && !custRes.data.company?.trim()) patch.company = nextCompany.slice(0, 120);
          if (ent.businessCategory && !custRes.data.category?.trim()) patch.category = ent.businessCategory.slice(0, 60);
          if (ent.entityType || ent.contactPerson) {
            patch.custom = mergeLeadEntityCustom(custRes.data.custom, {
              ...(ent.entityType ? { entityType: ent.entityType } : {}),
              ...(ent.contactPerson ? { contactPerson: ent.contactPerson } : {}),
            }) as NonNullable<Json>;
          }
          if (patch.company || patch.category || patch.custom) {
            await supabase
              .from("customers")
              .update(patch)
              .eq("id", customerId)
              .eq("business_id", businessId);
          }
        }
      }
      toast.success("Marked as won and saved as a customer");
      onSaved();
      onClose();
    } finally {
      setConverting(false);
    }
  }

  async function confirmRemove() {
    if (!lead || deleting || busy || converting) return;
    setDeleting(true);
    try {
      const { error } = await supabase.from("leads").delete().eq("id", lead.id).eq("business_id", businessId);
      if (error) toast.error(error.message);
      else {
        setConfirmDelete(false);
        onSaved();
        onClose();
      }
    } finally {
      setDeleting(false);
    }
  }

  const requestClose = () => {
    if (actionBusy) return;
    if (isDirty) {
      setPendingDiscard({ kind: "close" });
      return;
    }
    onClose();
  };

  const requestConvert = () => {
    if (actionBusy) return;
    if (isDirty) {
      setPendingDiscard({ kind: "convert" });
      return;
    }
    void performConvert();
  };

  const requestStageChange = (status: string) => {
    if (!lead || actionBusy || status === lead.status) return;
    if (isDirty) {
      setPendingDiscard({ kind: "stage", status });
      return;
    }
    void onStage(lead, status);
  };

  const answerEntries: [string, string][] = lead
    ? (
        [
          ["Message", lead.message],
          ["Page", pageName(lead.landing_page_id)],
          ["Campaign", lead.campaign],
          ["Preferred contact", lead.preferred_contact],
          ["Preferred time", lead.preferred_time],
          ...(lead.answers && typeof lead.answers === "object" && !Array.isArray(lead.answers)
            ? Object.entries(lead.answers as Record<string, unknown>).map(
                ([k, v]) => [k, formatAnswerValue(v)] as [string, string],
              )
            : []),
        ] as [string, string][]
      ).filter(([, v]) => Boolean(v))
    : [];

  const hasDistinctLegacyBizName =
    Boolean(f.business_name.trim()) && f.business_name.trim().toLowerCase() !== f.name.trim().toLowerCase();
  const isBusinessType = f.entity_type === "business";
  const isIndividualType = f.entity_type === "individual";

  const details = (
    <form id="lead-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <div className="grid gap-1.5">
        <Label htmlFor="ld-name">
          {isBusinessType ? "Business / entity name *" : isIndividualType ? "Customer name *" : "Name (person or business) *"}
        </Label>
        <Input id="ld-name" maxLength={120} disabled={!canEdit} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </div>
      <SimpleSelect
        id="ld-entity-type"
        label="Lead type (optional)"
        disabled={!canEdit}
        value={f.entity_type}
        onChange={(v) => setF({ ...f, entity_type: v })}
        options={ENTITY_TYPE_OPTIONS}
      />
      <div className="grid gap-1.5">
        <Label htmlFor="ld-biz-cat">
          {isBusinessType ? "Business category / type (optional)" : isIndividualType ? "Customer segment / note (optional)" : "Category / business type (optional)"}
        </Label>
        <Input
          id="ld-biz-cat"
          maxLength={LEAD_BUSINESS_CATEGORY_MAX_LEN}
          disabled={!canEdit}
          placeholder={isBusinessType ? "e.g. Baby photography, Clinic, Salon" : isIndividualType ? "e.g. Regular, Wedding, VIP" : "e.g. Baby photography, Clinic, Salon"}
          value={f.business_category}
          onChange={(e) => setF({ ...f, business_category: e.target.value })}
        />
      </div>
      {isBusinessType ? (
        <div className="grid gap-1.5">
          <Label htmlFor="ld-contact-person">Contact person (optional)</Label>
          <Input
            id="ld-contact-person"
            maxLength={LEAD_CONTACT_PERSON_MAX_LEN}
            disabled={!canEdit}
            placeholder="e.g. Priya / Owner name"
            value={f.contact_person}
            onChange={(e) => setF({ ...f, contact_person: e.target.value })}
          />
        </div>
      ) : (
        <div className="grid gap-1.5">
          <Label htmlFor="ld-phone">Phone</Label>
          <Input id="ld-phone" maxLength={30} disabled={!canEdit} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </div>
      )}
      {isBusinessType && (
        <div className="grid gap-1.5">
          <Label htmlFor="ld-phone">Phone</Label>
          <Input id="ld-phone" maxLength={30} disabled={!canEdit} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </div>
      )}
      {hasDistinctLegacyBizName && (
        <div className="grid gap-1.5">
          <Label htmlFor="ld-biz-name">Separate company / entity name (optional)</Label>
          <Input
            id="ld-biz-name"
            maxLength={LEAD_BUSINESS_NAME_MAX_LEN}
            disabled={!canEdit}
            value={f.business_name}
            onChange={(e) => setF({ ...f, business_name: e.target.value })}
          />
        </div>
      )}
      <p className="-mt-1 text-[11px] text-muted-foreground sm:col-span-2">
        {isIndividualType
          ? "AI assistant will treat this lead as an end customer (B2C) with warm personal messaging."
          : isBusinessType
            ? "AI assistant will treat this lead as a business (B2B) tailored to their category and contact person."
            : "One unified Name field (no duplicate box). Switch Lead type to End customer (B2C) or Business (B2B) for sharper AI drafts."}
      </p>
      {([["email", "Email", 255], ["interest", "Interested in", 200]] as const).map(([k, label, max]) => (
        <div key={k} className="grid gap-1.5"><Label htmlFor={`ld-${k}`}>{label}</Label><Input id={`ld-${k}`} maxLength={max} disabled={!canEdit} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
      ))}
      <div className="grid gap-1.5"><Label htmlFor="ld-value">Deal value</Label><Input id="ld-value" inputMode="decimal" disabled={!canEdit} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></div>
      <div className="grid gap-1.5"><Label htmlFor="ld-close">Expected close</Label><Input id="ld-close" type="date" disabled={!canEdit} value={f.expected_close} onChange={(e) => setF({ ...f, expected_close: e.target.value })} /></div>
      <SimpleSelect id="ld-source" label="Source" disabled={!canEdit} value={f.source} onChange={(v) => setF({ ...f, source: v })} options={[...new Set([f.source, ...LEAD_SOURCES])].map((s) => ({ value: s, label: sourceLabel(s) }))} />
      {acc.manage && <SimpleSelect id="ld-assign" label="Assigned to" value={f.assigned} onChange={(v) => setF({ ...f, assigned: v })} options={[{ value: NONE, label: refs.data?.autoAssign && !lead ? "Automatic (round robin)" : "Nobody" }, ...team.map((t) => ({ value: t.id, label: t.full_name }))]} />}
      {acc.manage && branches.length > 0 && <SimpleSelect id="ld-branch" label="Branch" value={f.branch} onChange={(v) => setF({ ...f, branch: v })} options={[{ value: NONE, label: "Any branch" }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} />}
      <label className="flex items-center gap-2 self-end text-sm"><Checkbox checked={f.consent} disabled={!canEdit} onCheckedChange={(c) => setF({ ...f, consent: !!c })} /> Agreed to be contacted</label>
      <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="ld-notes">Notes</Label><Textarea id="ld-notes" rows={3} maxLength={2000} disabled={!canEdit} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
      {dups.length > 0 && <p className="rounded-lg bg-warning/15 p-2 text-sm sm:col-span-2">Possible duplicate: same phone or email as {dups.slice(0, 3).join(", ")}.</p>}
      {dupCheckError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/45 bg-warning-container/60 px-2.5 py-2 text-xs text-foreground sm:col-span-2"
        >
          <span>
            Couldn&apos;t check existing customers for duplicates or opt-out status: {errorText(dupCheckError)}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-6 px-2 text-xs"
            onClick={() => void refetchDupCustomers()}
          >
            Retry
          </Button>
        </div>
      )}
      {lead && answerEntries.length > 0 && (
        <dl className="grid grid-cols-1 gap-x-3 gap-y-1.5 rounded-lg bg-secondary/30 p-3 text-sm sm:col-span-2 sm:grid-cols-[140px_minmax(0,1fr)]">
          {answerEntries.map(([k, v], idx) => (
            <div key={`ans-${idx}-${k}`} className="contents">
              <dt className="break-words text-muted-foreground">{k}</dt>
              <dd className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
        </dl>
      )}
    </form>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && requestClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="break-words [overflow-wrap:anywhere]">{lead ? lead.name : "New lead"}</DialogTitle>
          <DialogDescription>{lead ? `${sourceLabel(lead.source)} · added ${new Date(lead.created_at).toLocaleString()} · ${teamName(team, lead.assigned_staff_id)}` : "Add an enquiry from a call, walk-in, WhatsApp or referral."}</DialogDescription>
        </DialogHeader>
        {lead && (
          <div className="flex flex-wrap items-center gap-2">
            <SimpleSelect
              id="ld-stage"
              disabled={!canEdit || actionBusy}
              value={lead.status}
              onChange={requestStageChange}
              className="w-44"
              options={LEAD_STAGES.map((s) => ({ value: s.value, label: s.label }))}
            />
            {lead.status === "lost" && lead.lost_reason && <Badge variant="outline" className="break-words">Lost: {lead.lost_reason}</Badge>}
            {linkedCustomerDnc && <Badge variant="destructive">Customer marked Do not contact</Badge>}
            {!linkedCustomerDnc && !waitingForLinkedStatus && dial && <Button asChild variant="glass" size="sm"><a href={`tel:+${dial}`}><Phone /> Call</a></Button>}
            {!linkedCustomerDnc && !waitingForLinkedStatus && dial && <Button asChild variant="glass" size="sm"><a href={`https://wa.me/${dial}`} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp</a></Button>}
            {!linkedCustomerDnc && !waitingForLinkedStatus && lead.email && <Button asChild variant="glass" size="sm"><a href={`mailto:${lead.email}`}><Mail /> Email</a></Button>}
            {canEdit && <Button size="sm" variant="secondary" disabled={actionBusy} onClick={requestConvert}>{converting ? <Loader2 className="animate-spin" /> : <UserCheck />} {lead.customer_id ? "Mark won" : "Won → save as customer"}</Button>}
          </div>
        )}
        {lead ? (
          <Tabs defaultValue="details">
            <TabsList className="max-w-full justify-start overflow-x-auto">
              <TabsTrigger value="details">Details</TabsTrigger>
              <TabsTrigger value="history">History &amp; follow-ups</TabsTrigger>
              <TabsTrigger value="ai">AI assistant</TabsTrigger>
            </TabsList>
            <TabsContent value="details" forceMount className="mt-3 data-[state=inactive]:hidden">{details}</TabsContent>
            <TabsContent value="history" className="mt-3"><ActivityPanel businessId={businessId} leadId={lead.id} team={team} canEdit={canEdit} /></TabsContent>
            <TabsContent value="ai" forceMount className="mt-3 data-[state=inactive]:hidden">
              <AiPanel
                businessId={businessId}
                leadId={lead.id}
                scope="record"
                phone={linkedCustomerDnc ? null : lead.phone}
                recipientEmail={linkedCustomerDnc ? null : lead.email}
                recipientName={lead.name}
                hasConsent={linkedCustomerDnc ? false : lead.consent}
                canEdit={canEdit}
                linkedCustomerDnc={linkedCustomerDnc}
                recordUpdatedAt={lead.updated_at}
              />
            </TabsContent>
          </Tabs>
        ) : details}
        <DialogFooter className="gap-2">
          {lead && acc.manage && <Button variant="ghost" className="mr-auto text-destructive" disabled={actionBusy} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</Button>}
          <Button variant="ghost" disabled={actionBusy} onClick={requestClose}>Close</Button>
          {canEdit && <Button type="submit" form="lead-form" variant="hero" disabled={actionBusy}>{busy && <Loader2 className="animate-spin" />} {lead ? "Save" : "Add lead"}</Button>}
        </DialogFooter>

        <ConfirmActionDialog
          open={confirmDelete}
          onOpenChange={(o) => !o && !deleting && setConfirmDelete(false)}
          title={lead ? `Delete the lead ${lead.name}?` : "Delete lead?"}
          description="Its history is deleted too. This cannot be undone."
          confirmLabel="Delete"
          destructive
          busy={deleting}
          onConfirm={confirmRemove}
        />

        <ConfirmActionDialog
          open={!!pendingDiscard}
          onOpenChange={(o) => !o && setPendingDiscard(null)}
          title="Discard unsaved changes?"
          description={
            pendingDiscard?.kind === "convert"
              ? "You have unsaved edits on this lead. Converting now will discard those edits."
              : pendingDiscard?.kind === "stage"
                ? "You have unsaved edits on this lead. Changing stage now will discard those edits."
                : "You have unsaved edits on this lead. Closing now will discard them."
          }
          confirmLabel="Discard & continue"
          destructive
          onConfirm={() => {
            const action = pendingDiscard;
            setPendingDiscard(null);
            if (!action) return;
            setF(initialLeadForm(lead));
            setSavedSnapshot(JSON.stringify(initialLeadForm(lead)));
            if (action.kind === "close") {
              onClose();
            } else if (action.kind === "convert") {
              void performConvert();
            } else if (action.kind === "stage" && lead) {
              void onStage(lead, action.status);
            }
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
