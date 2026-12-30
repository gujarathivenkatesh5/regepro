import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Check,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  KanbanSquare,
  List,
  Loader2,
  Mail,
  Maximize2,
  MessageCircle,
  Minimize2,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Star,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { chunkIds } from "@/lib/chunk";
import { emitLiveSync } from "@/lib/live-sync";
import { supabase } from "@/integrations/supabase/client";
import type { Json, Tables } from "@/integrations/supabase/types";
import { readAllPages } from "@/lib/complete-read";
import { formatPhoneForWhatsApp } from "@/lib/world-locale";
import type { PermissionSet } from "@/lib/people-rules";
import {
  conversionRate, CRM_ENTITY_MODELS, ENTITY_TYPE_SELECT_OPTIONS, entityTypeShortLabel,
  findDuplicates, formatMoney, isConsumerEntityType, isOrgEntityType,
  LEAD_BUSINESS_CATEGORY_MAX_LEN, LEAD_BUSINESS_NAME_MAX_LEN, LEAD_CONTACT_PERSON_MAX_LEN,
  LEAD_SOURCES, LEAD_STAGES, leadScore, LOST_REASONS, mergeLeadEntityCustom,
  pipelineValue, readLeadEntityInfo, scoreBand, sourceLabel, stageLabel,
  type LeadEntityType, type LeadStage,
} from "@/lib/crm-rules";
import {
  buildLosslessLeadExport,
  buildXlsxBlob,
  leadIntelSearchText,
  mergeLeadCustomNonDestructive,
  readLeadIntel,
  triggerBlobDownload,
} from "@/lib/crm-lead-import";
import {
  computeLeadContentRevision,
  isDeletedLead,
  markLeadDncCustom,
  mergeLeadAiPrefs,
  readLeadDeletedMeta,
  readLeadDncFlag,
  stripLeadInternalKeysForCustomer,
} from "@/lib/crm-lead-assistant";
import {
  assignLeadsToStaffServer,
  checkDncMatches,
  listCrmLeadsBoard,
  permanentDeleteLeads,
  restoreLeads,
  softDeleteLeads,
  updateAssignedLeadStatusOrNotes,
} from "@/lib/crm-leads.functions";
import { cn } from "@/lib/utils";
import { errorText } from "@/components/people/usePeopleRefs";
import { ActivityPanel } from "./ActivityPanel";
import { AiPanel } from "./AiPanel";
import { LeadImportWizard } from "./LeadImportWizard";
import { LeadIntelSection } from "./LeadIntelSection";
import { canEditCrmRecord, crmAccess, teamName, useCrmRefs } from "./useCrmRefs";
import { downloadSampleCsv } from "@/lib/csv-tools";

type Lead = Tables<"leads">;
const NONE = "__none__";
const EMAIL_RE = /^\S+@\S+\.\S+$/;
const entityBadgeLabel = (t: LeadEntityType) => entityTypeShortLabel(t);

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

export function PipelineTab({ businessId, perms }: { businessId: string; perms: PermissionSet }) {
  const qc = useQueryClient();
  const acc = crmAccess(perms);
  const refs = useCrmRefs(businessId);
  const key = ["leads", businessId];
  const boardFn = useServerFn(listCrmLeadsBoard);
  const updateAssignedFn = useServerFn(updateAssignedLeadStatusOrNotes);
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const res = await boardFn({ data: { businessId } });
      return {
        leads: res.leads.map((l) => ({ ...l, value: Number(l.value) })),
        pages: new Map(res.pages.map((p) => [p.id, p.title])),
        myStaffId: res.myStaffId,
        isManager: res.isManager,
        seeAll: res.seeAll,
        hasOwnPerm: res.hasOwnPerm,
      };
    },
  });
  const myStaffId = data?.myStaffId ?? null;
  const effectiveAcc = useMemo(
    () => ({
      ...acc,
      manage: acc.manage || Boolean(data?.isManager),
      seeAll: acc.seeAll || Boolean(data?.seeAll),
      own: acc.own || Boolean(data?.hasOwnPerm),
    }),
    [acc, data?.isManager, data?.seeAll, data?.hasOwnPerm],
  );
  const canEditLead = (l: Lead) => canEditCrmRecord(effectiveAcc, myStaffId, l.assigned_staff_id);
  const canDrag = effectiveAcc.manage || effectiveAcc.own || Boolean(myStaffId);
  const softDeleteFn = useServerFn(softDeleteLeads);
  const restoreFn = useServerFn(restoreLeads);
  const permanentDeleteFn = useServerFn(permanentDeleteLeads);
  const assignLeadsFn = useServerFn(assignLeadsToStaffServer);
  const [view, setView] = useState<"board" | "list" | "deleted">("board");
  const [confirmDeleteLead, setConfirmDeleteLead] = useState<Lead | null>(null);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [permDeleteIds, setPermDeleteIds] = useState<string[] | null>(null);
  const [permConfirmText, setPermConfirmText] = useState("");
  const [permBusy, setPermBusy] = useState(false);
  const [q, setQ] = useState("");
  const [source, setSource] = useState("all");
  const [stageFilter, setStageFilter] = useState("all");
  const [who, setWho] = useState("all");
  const [entityFilter, setEntityFilter] = useState("all");
  const [intelFilter, setIntelFilter] = useState("all");
  const [colLimits, setColLimits] = useState<Record<string, number>>({});
  const [expandAllCols, setExpandAllCols] = useState(false);
  const [listLimit, setListLimit] = useState(100);
  const [busyLeadIds, setBusyLeadIds] = useState<Set<string>>(() => new Set());
  const [openId, setOpenId] = useState<string | "new" | null>(null);
  const [lostForId, setLostForId] = useState<string | null>(null);
  const [otherLostMode, setOtherLostMode] = useState(false);
  const [customLostReason, setCustomLostReason] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [pickedDeleted, setPickedDeleted] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportingXlsx, setExportingXlsx] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);

  useEffect(() => {
    setOpenId(null);
    setPicked(new Set());
    setPickedDeleted(new Set());
    setQ("");
    setSource("all");
    setStageFilter("all");
    setWho("all");
    setEntityFilter("all");
    setIntelFilter("all");
    setColLimits({});
    setExpandAllCols(false);
    setListLimit(100);
    setLostForId(null);
    setOtherLostMode(false);
    setCustomLostReason("");
    setDragId(null);
    setImportOpen(false);
    setBulkBusy(false);
    setExportingXlsx(false);
    setBusyLeadIds(new Set());
  }, [businessId]);

  useEffect(() => {
    setPicked(new Set());
  }, [businessId, q, source, stageFilter, who, entityFilter, intelFilter]);

  const allLoadedLeads = useMemo(() => data?.leads ?? [], [data?.leads]);
  const leads = useMemo(() => allLoadedLeads.filter((l) => !isDeletedLead(l)), [allLoadedLeads]);
  const deletedLeads = useMemo(() => allLoadedLeads.filter((l) => isDeletedLead(l)), [allLoadedLeads]);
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
    void qc.invalidateQueries({ queryKey: ["crm-ai-diag", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-lead-drafts", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["quotations", businessId] });
    void qc.invalidateQueries({ queryKey: ["work-assigned-leads-count", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-refs", businessId] });
    emitLiveSync({ businessId, domains: ["leads", "crm", "calendar", "notifications"] });
  };

  const baseRows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return leads.filter((l) => {
      const ent = readLeadEntityInfo(l.custom);
      const intel = intelFilter !== "all" ? readLeadIntel(l.custom) : null;
      const matchesIntel =
        !intel ||
        intelFilter === "all" ||
        (intelFilter === "has_whatsapp" && intel.hasWhatsapp) ||
        (intelFilter === "has_website" && Boolean(intel.website)) ||
        (intelFilter === "no_website" && !intel.website) ||
        (intelFilter === "has_rating" && intel.bestRating !== null) ||
        (intelFilter === "low_rating" && intel.bestRating !== null && intel.bestRating < 4);
      const matchesEntity =
        entityFilter === "all" ||
        (entityFilter === NONE ? !ent.entityType : ent.entityType === entityFilter);
      return (
        matchesIntel &&
        matchesEntity &&
        (source === "all" || l.source === source) &&
        (who === "all" || (who === NONE ? !l.assigned_staff_id : l.assigned_staff_id === who)) &&
        (!s ||
          [l.name, ent.businessName, ent.businessCategory, ent.contactPerson, ent.entityType, entityTypeShortLabel(ent.entityType), l.phone, l.email, l.interest, l.message, l.notes].some((x) =>
            x.toLowerCase().includes(s),
          ) ||
          leadIntelSearchText(l.custom).includes(s))
      );
    });
  }, [leads, q, source, who, entityFilter, intelFilter]);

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
    if (!canEditLead(l)) {
      toast.error("You can only update leads assigned to you.");
      return false;
    }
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
      await updateAssignedFn({
        data: {
          businessId,
          leadId: l.id,
          status: status as LeadStage,
          ...(status === "lost" ? { lost_reason } : {}),
        },
      });
      toast.success(`${l.name} moved to ${stageLabel(status)}`);
      refresh();
      return true;
    } catch (e) {
      toast.error(errorText(e));
      return false;
    } finally {
      setBusyLeadIds((prev) => {
        const next = new Set(prev);
        next.delete(l.id);
        return next;
      });
    }
  }

  async function assignSingleLead(l: Lead, staffId: string) {
    if (!effectiveAcc.manage || busyLeadIds.has(l.id)) return;
    if ((l.assigned_staff_id ?? NONE) === staffId) return;
    setBusyLeadIds((prev) => {
      const next = new Set(prev);
      next.add(l.id);
      return next;
    });
    try {
      const res = await assignLeadsFn({
        data: {
          businessId,
          leadIds: [l.id],
          staffId: staffId === NONE ? null : staffId,
        },
      });
      if (res.succeeded === 0) {
        toast.error(res.errors[0]?.reason ?? "Couldn't assign lead.");
        return;
      }
      toast.success(
        staffId === NONE
          ? `Unassigned ${l.name}`
          : `Assigned ${l.name} to ${teamName(team, staffId)}`,
      );
      refresh();
    } catch (e) {
      toast.error(errorText(e));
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
      let succeeded = 0;
      let failed = 0;
      let firstErr = "";
      const succeededSet = new Set<string>();
      for (const chunk of chunkIds(ids, 100)) {
        const res = await assignLeadsFn({
          data: {
            businessId,
            leadIds: chunk,
            staffId: staffId === NONE ? null : staffId,
          },
        });
        succeeded += res.succeeded;
        failed += res.failed;
        for (const id of res.succeededIds) succeededSet.add(id);
        if (!firstErr && res.errors[0]?.reason) firstErr = res.errors[0].reason;
      }
      const assigneeName = staffId === NONE ? "" : teamName(team, staffId);
      if (succeeded === 0 && failed > 0) {
        toast.error(firstErr || "Couldn't assign selected leads.");
        return;
      }
      if (failed > 0) {
        toast.warning(
          staffId === NONE
            ? `Unassigned ${succeeded} of ${ids.length} lead(s)${firstErr ? ` (${firstErr})` : ""}.`
            : `Assigned ${succeeded} of ${ids.length} lead(s) to ${assigneeName}${firstErr ? ` (${firstErr})` : ""}.`,
        );
      } else {
        toast.success(
          staffId === NONE
            ? `Unassigned ${succeeded} lead(s)`
            : `${succeeded} lead(s) assigned to ${assigneeName}`,
        );
      }
      setPicked((prev) => {
        const next = new Set(prev);
        for (const id of succeededSet) next.delete(id);
        return next;
      });
      refresh();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBulkBusy(false);
    }
  }

  const allVisiblePicked = rows.length > 0 && rows.every((l) => picked.has(l.id));
  const pageSlice = rows.slice(0, listLimit);
  const allPagePicked = pageSlice.length > 0 && pageSlice.every((l) => picked.has(l.id));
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
  function togglePickPage(checked: boolean) {
    setPicked((prev) => {
      const next = new Set(prev);
      for (const l of pageSlice) {
        if (checked) next.add(l.id);
        else next.delete(l.id);
      }
      return next;
    });
  }

  async function handleSoftDeleteIds(ids: string[]) {
    if (!ids.length || bulkBusy) return;
    setBulkBusy(true);
    try {
      let succeeded = 0;
      let failed = 0;
      let firstErr = "";
      for (const batch of chunkIds(ids, 100)) {
        const res = await softDeleteFn({ data: { businessId, leadIds: batch } });
        succeeded += res.succeeded;
        failed += res.failed;
        if (!firstErr && res.errors[0]?.reason) firstErr = res.errors[0].reason;
      }
      if (failed === 0) {
        toast.success(`Moved ${succeeded} lead(s) to Deleted leads.`);
      } else {
        toast.warning(
          `Moved ${succeeded} lead(s); ${failed} failed${firstErr ? ` (${firstErr})` : ""}.`,
        );
      }
      setPicked(new Set());
      setConfirmDeleteLead(null);
      setConfirmBulkDelete(false);
      refresh();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleRestoreIds(ids: string[]) {
    if (!ids.length || bulkBusy) return;
    setBulkBusy(true);
    try {
      let succeeded = 0;
      let failed = 0;
      let firstErr = "";
      for (const batch of chunkIds(ids, 100)) {
        const res = await restoreFn({ data: { businessId, leadIds: batch } });
        succeeded += res.succeeded;
        failed += res.failed;
        if (!firstErr && res.errors[0]?.reason) firstErr = res.errors[0].reason;
      }
      if (failed === 0) {
        toast.success(`Restored ${succeeded} lead(s).`);
      } else {
        toast.warning(
          `Restored ${succeeded}; ${failed} failed${firstErr ? ` (${firstErr})` : ""}.`,
        );
      }
      setPickedDeleted(new Set());
      refresh();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBulkBusy(false);
    }
  }

  async function handlePermanentDelete() {
    if (!permDeleteIds?.length || permBusy) return;
    if (permConfirmText.trim() !== "DELETE") {
      toast.error('Type "DELETE" to confirm permanent deletion.');
      return;
    }
    setPermBusy(true);
    try {
      let succeeded = 0;
      let failed = 0;
      let firstErr = "";
      for (const batch of chunkIds(permDeleteIds, 100)) {
        const res = await permanentDeleteFn({
          data: { businessId, leadIds: batch, confirmText: "DELETE" },
        });
        succeeded += res.succeeded;
        failed += res.failed;
        if (!firstErr && res.errors[0]?.reason) firstErr = res.errors[0].reason;
      }
      if (failed === 0) {
        toast.success(`Permanently deleted ${succeeded} lead(s). Linked customer history and quotations were kept.`);
      } else {
        toast.warning(
          `Deleted ${succeeded}; ${failed} failed${firstErr ? ` (${firstErr})` : ""}.`,
        );
      }
      setPermDeleteIds(null);
      setPermConfirmText("");
      setPickedDeleted(new Set());
      refresh();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setPermBusy(false);
    }
  }

  if (error || refs.error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load leads pipeline."}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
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
        description={effectiveAcc.seeAll ? "Every enquiry and lead, from first contact to won or lost. Drag cards between stages." : "Leads assigned to you. Drag cards between stages."}
        actions={<>
          <Button type="button" size="sm" variant={view === "board" ? "secondary" : "ghost"} onClick={() => setView("board")}><KanbanSquare className="size-4" /> Board</Button>
          <Button type="button" size="sm" variant={view === "list" ? "secondary" : "ghost"} onClick={() => setView("list")}><List className="size-4" /> List</Button>
          {effectiveAcc.manage && (
            <Button type="button" size="sm" variant={view === "deleted" ? "secondary" : "ghost"} onClick={() => setView("deleted")}>
              <Trash2 className="size-4" /> Deleted leads{deletedLeads.length > 0 ? ` (${deletedLeads.length})` : ""}
            </Button>
          )}
          {view === "board" && (hasHiddenInBoard || expandAllCols) && (
            <Button
              type="button"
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
          <Button
            type="button"
            size="sm"
            variant="glass"
            disabled={!rows.length}
            onClick={() => {
              const exp = buildLosslessLeadExport(rows, {
                pageName,
                assignedName: (id) => teamName(team, id),
                scoreOf: (l) => leadScore(l as unknown as Lead),
                stageLabel,
                sourceLabel,
              });
              downloadCsv(`leads_${businessId}.csv`, exp.headers, exp.rows);
            }}
          >
            <Download className="size-4" /> CSV
          </Button>
          <Button
            type="button"
            size="sm"
            variant="glass"
            disabled={!rows.length || exportingXlsx}
            onClick={async () => {
              setExportingXlsx(true);
              try {
                const exp = buildLosslessLeadExport(rows, {
                  pageName,
                  assignedName: (id) => teamName(team, id),
                  scoreOf: (l) => leadScore(l as unknown as Lead),
                  stageLabel,
                  sourceLabel,
                });
                const blob = await buildXlsxBlob("Leads", exp.headers, exp.rows);
                triggerBlobDownload(`leads_${businessId}.xlsx`, blob);
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Could not export Excel file.");
              } finally {
                setExportingXlsx(false);
              }
            }}
          >
            {exportingXlsx ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />} Excel
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={!rows.length}
            onClick={() => {
              const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
              triggerBlobDownload(`leads_${businessId}.json`, blob);
            }}
          >
            <FileJson className="size-4" /> JSON
          </Button>
          {effectiveAcc.manage && (
            <Button type="button" size="sm" variant="glass" onClick={() => setImportOpen(true)}>
              <Upload className="size-4" /> Import leads
            </Button>
          )}
          {(effectiveAcc.manage || effectiveAcc.own) && <Button type="button" size="sm" variant="hero" onClick={() => setOpenId("new")}><Plus className="size-4" /> New lead</Button>}
        </>}
      >
        <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_150px_150px_160px_160px]">
          <div className="relative min-w-0 sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="h-9 pl-9" placeholder="Search name, phone, city, pincode, category, custom fields" value={q} onChange={(e) => { setQ(e.target.value); setListLimit(100); }} aria-label="Search leads" />
          </div>
          <SimpleSelect
            id="ld-entity-filter"
            value={entityFilter}
            onChange={(v) => { setEntityFilter(v); setListLimit(100); }}
            options={[
              { value: "all", label: "All types" },
              { value: NONE, label: "Auto / unconfirmed" },
              ...CRM_ENTITY_MODELS.map((m) => ({ value: m.id, label: m.shortLabel })),
            ]}
          />
          <SimpleSelect id="ld-src" value={source} onChange={(v) => { setSource(v); setListLimit(100); }} options={[{ value: "all", label: "Any source" }, ...[...new Set(leads.map((l) => l.source))].map((s) => ({ value: s, label: sourceLabel(s) }))]} />
          <SimpleSelect
            id="ld-intel"
            value={intelFilter}
            onChange={(v) => { setIntelFilter(v); setListLimit(100); }}
            options={[
              { value: "all", label: "All profiles" },
              { value: "has_whatsapp", label: "WhatsApp listed" },
              { value: "has_website", label: "Has website" },
              { value: "no_website", label: "Missing website" },
              { value: "has_rating", label: "Has rating" },
              { value: "low_rating", label: "Rating below 4.0" },
            ]}
          />
          {effectiveAcc.seeAll && <SimpleSelect id="ld-who" value={who} onChange={(v) => { setWho(v); setListLimit(100); }} options={[{ value: "all", label: "Anyone" }, { value: NONE, label: "Unassigned" }, ...team.map((t) => ({ value: t.id, label: t.full_name }))]} />}
        </div>
        {(leads.length > 0 || Boolean(myStaffId)) && (
          <div className="mb-4 flex min-w-0 flex-wrap items-center gap-1.5">
            {myStaffId && (
              <Button
                type="button"
                size="sm"
                variant={who === myStaffId ? "secondary" : "outline"}
                className="h-8 min-h-8 rounded-pill px-2.5 text-xs"
                onClick={() => {
                  setWho((cur) => (cur === myStaffId ? "all" : myStaffId));
                  setListLimit(100);
                }}
              >
                <UserCheck className="mr-1 size-3.5" />
                Assigned to me
                <Badge variant="outline" className="ml-1 tabular-nums">
                  {leads.filter((l) => l.assigned_staff_id === myStaffId).length}
                </Badge>
              </Button>
            )}
            {leads.length > 0 && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant={stageFilter === "all" ? "secondary" : "ghost"}
                  className="h-8 min-h-8 rounded-pill px-2.5 text-xs"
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
                      className="h-8 min-h-8 rounded-pill px-2.5 text-xs"
                      onClick={() => { setStageFilter(st.value); setListLimit(100); }}
                    >
                      {st.label}
                      <Badge variant="outline" className="ml-1 tabular-nums">{cnt}</Badge>
                    </Button>
                  );
                })}
              </>
            )}
          </div>
        )}
        {view !== "deleted" && who !== "all" && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-info-container px-3 py-2 text-xs text-foreground">
            <div className="flex min-w-0 items-center gap-2">
              <UserCheck className="size-3.5 shrink-0 text-primary" />
              <span className="truncate font-medium">
                {who === NONE
                  ? `Unassigned leads · ${rows.length} lead${rows.length === 1 ? "" : "s"}`
                  : `Assigned to ${teamName(team, who)} · ${rows.length} lead${rows.length === 1 ? "" : "s"}`}
              </span>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
              {who !== NONE && (effectiveAcc.manage || effectiveAcc.own) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setOpenId("new")}
                >
                  <Plus className="size-3" /> New for {teamName(team, who)}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 px-2.5 text-xs"
                onClick={() => {
                  setWho("all");
                  setListLimit(100);
                }}
              >
                Clear team filter
              </Button>
            </div>
          </div>
        )}
        {view === "deleted" && effectiveAcc.manage ? (
          deletedLeads.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Deleted leads is empty. Moving a lead here keeps its stage and history until you restore it or permanently delete it.
            </p>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-secondary/25 px-3 py-2 text-xs text-muted-foreground">
                <div className="flex flex-wrap items-center gap-2.5">
                  <label className="flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
                    <Checkbox
                      aria-label={`Select all ${deletedLeads.length} deleted leads`}
                      checked={deletedLeads.length > 0 && deletedLeads.every((l) => pickedDeleted.has(l.id))}
                      onCheckedChange={(c) => {
                        setPickedDeleted(c ? new Set(deletedLeads.map((l) => l.id)) : new Set());
                      }}
                    />
                    <span>Select all ({deletedLeads.length})</span>
                  </label>
                  <span>
                    {deletedLeads.length} deleted lead(s). No automatic purge. Linked customer history &amp; quotations are preserved on permanent delete.
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {pickedDeleted.size > 0 && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={bulkBusy || permBusy}
                        className="h-8 text-xs"
                        onClick={() => void handleRestoreIds([...pickedDeleted])}
                      >
                        <RotateCcw className="size-3" /> Restore selected ({pickedDeleted.size})
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={bulkBusy || permBusy}
                        className="h-8 text-xs"
                        onClick={() => {
                          setPermDeleteIds([...pickedDeleted]);
                          setPermConfirmText("");
                        }}
                      >
                        <Trash2 className="size-3" /> Delete selected ({pickedDeleted.size})
                      </Button>
                    </>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={bulkBusy || permBusy}
                    className="h-8 text-xs"
                    onClick={() => void handleRestoreIds(deletedLeads.map((l) => l.id))}
                  >
                    <RotateCcw className="size-3" /> Restore all
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={bulkBusy || permBusy}
                    className="h-8 text-xs"
                    onClick={() => {
                      setPermDeleteIds(deletedLeads.map((l) => l.id));
                      setPermConfirmText("");
                    }}
                  >
                    <Trash2 className="size-3" /> Delete all permanently
                  </Button>
                </div>
              </div>
              <ul className="space-y-2">
                {deletedLeads.map((l) => {
                  const meta = readLeadDeletedMeta(l.custom);
                  const isDnc = readLeadDncFlag(l.custom).active;
                  const checked = pickedDeleted.has(l.id);
                  return (
                    <li
                      key={l.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-xs"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <Checkbox
                          className="mt-0.5"
                          aria-label={`Select deleted lead ${l.name}`}
                          checked={checked}
                          onCheckedChange={(c) => {
                            setPickedDeleted((prev) => {
                              const next = new Set(prev);
                              if (c) next.add(l.id);
                              else next.delete(l.id);
                              return next;
                            });
                          }}
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-foreground">{l.name}</span>
                            <Badge variant="outline" className="text-[10px]">
                              Stage: {stageLabel(l.status)}
                            </Badge>
                            {isDnc && <Badge variant="destructive" className="text-[10px]">Do Not Contact</Badge>}
                          </div>
                          <p className="text-muted-foreground">
                            {[
                              l.phone || l.email || "No contact",
                              meta?.at ? `Deleted ${new Date(meta.at).toLocaleString()}` : "",
                              meta?.byEmail ? `by ${meta.byEmail}` : "",
                              meta?.reason ? `Reason: ${meta.reason}` : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={bulkBusy}
                          className="h-8 text-xs"
                          onClick={() => void handleRestoreIds([l.id])}
                        >
                          <RotateCcw className="size-3" /> Restore
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          disabled={bulkBusy}
                          className="h-8 text-xs"
                          onClick={() => {
                            setPermDeleteIds([l.id]);
                            setPermConfirmText("");
                          }}
                        >
                          <Trash2 className="size-3" /> Permanent delete
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )
        ) : leads.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {effectiveAcc.manage || effectiveAcc.own
              ? "No leads yet. Add one, import a CSV, or publish a landing page with an enquiry form."
              : "No leads assigned to you yet."}
          </p>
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
                    if (l && canEditLead(l)) void setStage(l, st.value);
                  }}
                >
                  <div className="mb-2 flex min-w-0 items-center justify-between gap-2 px-1 text-sm">
                    <span className="truncate font-semibold">{st.label}</span>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {col.length} · {formatAmount(col.reduce((a, l) => a + l.value, 0))}
                    </span>
                  </div>
                  <ul className="flex max-h-[68vh] min-w-0 flex-col gap-2 overflow-y-auto overflow-x-hidden pr-0.5">
                    {visibleCol.map((l) => {
                      const editable = canEditLead(l);
                      return (
                        <LeadCard
                          key={l.id}
                          l={l}
                          team={team}
                          currency={currency}
                          canDrag={editable}
                          canAssign={effectiveAcc.manage}
                          canDelete={effectiveAcc.manage}
                          canMarkContacted={editable && l.status === "new"}
                          busy={busyLeadIds.has(l.id) || bulkBusy}
                          onAssign={(staffId) => void assignSingleLead(l, staffId)}
                          onMarkContacted={() => void setStage(l, "contacted")}
                          onDelete={() => setConfirmDeleteLead(l)}
                          onOpen={() => setOpenId(l.id)}
                          onDrag={() => setDragId(l.id)}
                          onDragEnd={() => setDragId(null)}
                        />
                      );
                    })}
                  </ul>
                  {remaining > 0 && (
                    <div className="mt-2 flex flex-col gap-1.5 px-1">
                      <p className="text-center text-[11px] tabular-nums text-muted-foreground">
                        Showing {visibleCol.length} of {col.length} leads
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="min-h-8 min-w-[7rem] flex-1 text-xs"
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
                          className="min-h-8 text-xs"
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
            {effectiveAcc.manage && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/70 bg-secondary/30 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                    <Checkbox
                      aria-label="Select all on this page"
                      checked={allPagePicked}
                      onCheckedChange={(c) => togglePickPage(!!c)}
                    />
                    <span>Select this page ({pageSlice.length})</span>
                  </label>
                  {rows.length > pageSlice.length && (
                    <label className="flex cursor-pointer items-center gap-2 font-medium text-foreground">
                      <Checkbox
                        aria-label="Select all filtered leads"
                        checked={allVisiblePicked}
                        onCheckedChange={(c) => togglePickAllVisible(!!c)}
                      />
                      <span>Select all {rows.length} filtered leads</span>
                    </label>
                  )}
                </div>
                {picked.size > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1 font-medium text-foreground">
                      <UserCheck className="size-3.5" /> {picked.size} selected
                    </span>
                    <SimpleSelect
                      id="bulk-assign"
                      value=""
                      placeholder="Assign to…"
                      disabled={bulkBusy}
                      onChange={bulkAssign}
                      className="w-40"
                      options={[
                        { value: NONE, label: "Nobody" },
                        ...team.map((t) => ({ value: t.id, label: t.full_name })),
                      ]}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={bulkBusy}
                      className="h-9 text-xs"
                      onClick={() => setConfirmBulkDelete(true)}
                    >
                      <Trash2 className="size-3.5" /> Delete ({picked.size})
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={bulkBusy}
                      className="h-9 text-xs"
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
                const editable = canEditLead(l);
                return (
                  <li key={l.id} className="flex min-w-0 items-center gap-2">
                    {effectiveAcc.manage && (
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
                        {editable && l.status === "new" && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            className="h-8 text-xs"
                            onClick={() => void setStage(l, "contacted")}
                          >
                            {isBusy ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                            Mark contacted
                          </Button>
                        )}
                        {effectiveAcc.manage && (
                          <LeadAssigneeSelect
                            lead={l}
                            team={team}
                            disabled={isBusy || bulkBusy}
                            onAssign={(staffId) => void assignSingleLead(l, staffId)}
                            className="w-36"
                          />
                        )}
                        {effectiveAcc.manage && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={bulkBusy}
                            aria-label={`Delete ${l.name}`}
                            className="h-8 min-w-8 p-0 text-muted-foreground hover:text-destructive"
                            onClick={() => setConfirmDeleteLead(l)}
                          >
                            <Trash2 className="size-3.5" />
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
          key={openId === "new" ? `new-${businessId}-${who}` : `${businessId}-${openLead!.id}`}
          businessId={businessId}
          lead={openId === "new" ? null : openLead}
          defaultAssignedStaffId={openId === "new" && who !== "all" && who !== NONE ? who : null}
          leads={leads}
          acc={effectiveAcc}
          myStaffId={myStaffId}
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
                  type="button"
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

      <LeadImportWizard
        open={importOpen}
        onOpenChange={setImportOpen}
        businessId={businessId}
        existingLeads={leads}
        deletedLeads={deletedLeads}
        onImported={refresh}
        onDownloadSample={() => downloadSampleCsv("crmLeads")}
      />

      <ConfirmActionDialog
        open={!!confirmDeleteLead}
        onOpenChange={(o) => !o && !bulkBusy && setConfirmDeleteLead(null)}
        title={confirmDeleteLead ? `Move "${confirmDeleteLead.name}" to Deleted leads?` : "Delete lead?"}
        description="Its stage and history are kept. You can restore it later from Deleted leads."
        confirmLabel="Move to Deleted leads"
        destructive
        busy={bulkBusy}
        onConfirm={() => {
          if (confirmDeleteLead) void handleSoftDeleteIds([confirmDeleteLead.id]);
        }}
      />

      <ConfirmActionDialog
        open={confirmBulkDelete}
        onOpenChange={(o) => !o && !bulkBusy && setConfirmBulkDelete(false)}
        title={`Move ${picked.size} selected lead(s) to Deleted leads?`}
        description="Their stages and history are kept. You can restore them later from Deleted leads."
        confirmLabel={`Delete ${picked.size}`}
        destructive
        busy={bulkBusy}
        onConfirm={() => void handleSoftDeleteIds([...picked])}
      />

      <Dialog
        open={!!permDeleteIds}
        onOpenChange={(o) => {
          if (!o && !permBusy) {
            setPermDeleteIds(null);
            setPermConfirmText("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Permanently delete {permDeleteIds?.length ?? 0} lead(s)?</DialogTitle>
            <DialogDescription>
              This cannot be undone. Linked customer history and quotations are preserved automatically, and Do Not Contact holds stay enforced. Type <strong>DELETE</strong> below to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            aria-label="Type DELETE to confirm"
            placeholder="DELETE"
            value={permConfirmText}
            onChange={(e) => setPermConfirmText(e.target.value)}
            autoFocus
          />
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={permBusy}
              onClick={() => {
                setPermDeleteIds(null);
                setPermConfirmText("");
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={permBusy || permConfirmText.trim() !== "DELETE"}
              onClick={() => void handlePermanentDelete()}
            >
              {permBusy && <Loader2 className="animate-spin" />}
              Delete permanently
            </Button>
          </DialogFooter>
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

function LeadAssigneeSelect({
  lead,
  team,
  disabled,
  onAssign,
  className,
}: {
  lead: Lead;
  team: { id: string; full_name: string }[];
  disabled: boolean;
  onAssign: (staffId: string) => void;
  className?: string;
}) {
  const current = lead.assigned_staff_id ?? NONE;
  const hasCurrent = current === NONE || team.some((t) => t.id === current);
  return (
    <Select value={current} onValueChange={onAssign} disabled={disabled}>
      <SelectTrigger
        aria-label={`Assign ${lead.name}`}
        className={cn("h-8 text-xs", className)}
        onPointerDown={(e) => e.stopPropagation()}
      >
        <SelectValue placeholder="Assign to…" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>Unassigned</SelectItem>
        {!hasCurrent && <SelectItem value={current}>Former staff</SelectItem>}
        {team.map((t) => (
          <SelectItem key={t.id} value={t.id}>
            {t.full_name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function LeadCard({
  l,
  team,
  currency,
  canDrag,
  canAssign,
  canDelete,
  canMarkContacted,
  busy,
  onAssign,
  onMarkContacted,
  onDelete,
  onOpen,
  onDrag,
  onDragEnd,
}: {
  l: Lead;
  team: { id: string; full_name: string }[];
  currency: string;
  canDrag: boolean;
  canAssign: boolean;
  canDelete: boolean;
  canMarkContacted: boolean;
  busy: boolean;
  onAssign: (staffId: string) => void;
  onMarkContacted: () => void;
  onDelete: () => void;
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
              {(() => {
                const intel = readLeadIntel(l.custom);
                return intel.bestRating !== null ? (
                  <Badge variant="outline" className="gap-0.5 px-1 py-0 text-[10px] tabular-nums">
                    <Star className="size-2.5 fill-primary text-primary" /> {intel.bestRating}
                    {intel.totalReviews !== null ? ` (${intel.totalReviews})` : ""}
                  </Badge>
                ) : null;
              })()}
              {l.value > 0 && <span className="tabular-nums text-foreground">{currency ? formatMoney(l.value, currency) : l.value.toFixed(2)}</span>}
            </div>
            <span className="max-w-[110px] truncate text-muted-foreground">{teamName(team, l.assigned_staff_id)}</span>
          </div>
        </button>
        {(canMarkContacted || canAssign || canDelete) && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {canAssign && (
              <LeadAssigneeSelect
                lead={l}
                team={team}
                disabled={busy}
                onAssign={onAssign}
                className="min-w-[115px] flex-1"
              />
            )}
            {canMarkContacted && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={onMarkContacted}
                className={cn("min-h-8 text-xs", !canAssign && "min-w-[8.5rem] flex-1")}
              >
                {busy ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                Mark contacted
              </Button>
            )}
            {canDelete && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                aria-label={`Delete ${l.name}`}
                onClick={onDelete}
                className="ml-auto h-8 min-w-8 p-0 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </div>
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

function initialLeadForm(lead: Lead | null, defaultAssignedStaffId?: string | null): LeadFormState {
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
    assigned: lead?.assigned_staff_id ?? (defaultAssignedStaffId || NONE),
    branch: lead?.branch_id ?? NONE,
    consent: lead?.consent ?? false,
  };
}

function LeadDialog({ businessId, lead, defaultAssignedStaffId = null, leads, acc, myStaffId, busyStage, pageName, onClose, onSaved, onStage }: {
  businessId: string; lead: Lead | null; defaultAssignedStaffId?: string | null; leads: Lead[]; acc: ReturnType<typeof crmAccess>; myStaffId: string | null; busyStage: boolean; pageName: (id: string | null) => string;
  onClose: () => void; onSaved: () => void; onStage: (l: Lead, s: string) => Promise<boolean>;
}) {
  const refs = useCrmRefs(businessId);
  const softDeleteFn = useServerFn(softDeleteLeads);
  const checkDncFn = useServerFn(checkDncMatches);
  const updateAssignedFn = useServerFn(updateAssignedLeadStatusOrNotes);
  const team = refs.data?.team ?? [];
  const branches = refs.data?.branches ?? [];
  const [f, setF] = useState<LeadFormState>(() => initialLeadForm(lead, defaultAssignedStaffId));
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => JSON.stringify(initialLeadForm(lead, defaultAssignedStaffId)));
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [converting, setConverting] = useState(false);
  const [dncSyncFailure, setDncSyncFailure] = useState<{ customerId: string; message: string } | null>(null);
  const [retryingDncSync, setRetryingDncSync] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState<
    { kind: "close" } | { kind: "convert" } | { kind: "stage"; status: string } | null
  >(null);

  const isDirty = JSON.stringify(f) !== savedSnapshot;
  const canQueryCustomers = acc.manage || acc.seeAll || acc.own;
  const {
    data: customers = [],
    isLoading: customersLoading,
    error: dupCheckError,
    refetch: refetchDupCustomers,
  } = useQuery({
    queryKey: ["crm-dup-customers", businessId],
    enabled: canQueryCustomers,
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
  const linkedCustomerDnc =
    linkedCustomer?.status === "do_not_contact" || readLeadDncFlag(lead?.custom).active;
  const waitingForLinkedStatus = Boolean(canQueryCustomers && lead?.customer_id && (customersLoading || dupCheckError));
  const dial = lead ? dialDigits(lead.phone, refs.data?.country) : "";

  const dups = [...findDuplicates({ phone: f.phone, email: f.email.trim(), ...(lead ? { id: lead.id } : {}) }, leads).map((d) => `lead “${d.name}” (${stageLabel(d.status)})`),
    ...findDuplicates({ phone: f.phone, email: f.email.trim() }, customers).filter((c) => c.id !== lead?.customer_id).map((d) => `customer “${d.name}”`)];
  const canEdit = !lead ? (acc.manage || acc.own) : canEditCrmRecord(acc, myStaffId, lead.assigned_staff_id);
  const canConvertLead = (acc.manage || acc.own) && canEdit;
  const actionBusy = busy || deleting || converting || retryingDncSync || busyStage;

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
    const prevEntityType = readLeadEntityInfo(lead?.custom).entityType;
    const nextEntityType = f.entity_type === NONE ? "" : (f.entity_type as LeadEntityType);
    let mergedCustom: Record<string, unknown> = mergeLeadEntityCustom(lead?.custom, {
      entityType: nextEntityType,
      businessName: f.business_name,
      businessCategory: f.business_category,
      contactPerson: f.contact_person,
    });
    if (lead && nextEntityType !== prevEntityType) {
      mergedCustom = mergeLeadAiPrefs(mergedCustom, { leadTypeOverride: "auto" });
    }
    const values = {
      name: f.name.trim(), phone: f.phone.trim(), email: trimmedEmail.toLowerCase(), interest: f.interest.trim(), notes: f.notes.trim(),
      value, expected_close: f.expected_close || null, source: f.source, consent: f.consent,
      custom: mergedCustom as NonNullable<Json>,
      ...(acc.manage ? { assigned_staff_id: f.assigned === NONE ? null : f.assigned, branch_id: f.branch === NONE ? null : f.branch } : {}),
    };
    setBusy(true);
    try {
      if (lead) {
        await updateAssignedFn({
          data: {
            businessId,
            leadId: lead.id,
            name: values.name,
            phone: values.phone,
            email: values.email,
            interest: values.interest,
            notes: values.notes,
            value: values.value,
            expected_close: values.expected_close,
            source: values.source,
            consent: values.consent,
            entityType: nextEntityType,
            businessName: f.business_name,
            businessCategory: f.business_category,
            contactPerson: f.contact_person,
            ...(acc.manage
              ? {
                  assigned_staff_id: f.assigned === NONE ? null : f.assigned,
                  branch_id: f.branch === NONE ? null : f.branch,
                }
              : {}),
          },
        });
        const nextAssigned = acc.manage ? (f.assigned === NONE ? null : f.assigned) : lead.assigned_staff_id;
        const assignedChanged = Boolean(acc.manage && nextAssigned !== lead.assigned_staff_id);
        if (assignedChanged && nextAssigned) {
          toast.success(`Saved and assigned to ${teamName(team, nextAssigned)}`);
        } else if (assignedChanged && !nextAssigned) {
          toast.success("Saved and unassigned");
        } else {
          toast.success("Saved");
        }
        setSavedSnapshot(JSON.stringify(f));
        onSaved();
        return;
      }
      let nextCustom = values.custom;
      let nextConsent = values.consent;
      // C.8: Preserve historical Do Not Contact holds even after deleting and re-adding a lead.
      try {
        const dncRes = await checkDncFn({
          data: { businessId, contacts: [{ phone: values.phone, email: values.email }] },
        });
        if (dncRes.blockedIndices.length > 0) {
          nextCustom = markLeadDncCustom(nextCustom, "Do Not Contact preserved from previous record") as NonNullable<Json>;
          nextConsent = false;
          toast.warning("This contact was previously marked Do Not Contact — the hold has been kept active.");
        }
      } catch (err) {
        toast.error(`Couldn't check Do Not Contact history: ${errorText(err)}`);
        return;
      }
      const res = await supabase.from("leads").insert({ ...values, consent: nextConsent, custom: nextCustom, business_id: businessId });
      if (res.error) { toast.error(res.error.message); return; }
      const assignedId = acc.manage && f.assigned !== NONE ? f.assigned : null;
      const assigneeName = assignedId ? teamName(team, assignedId) : "";
      if (assignedId) {
        toast.success(`Lead added and assigned to ${assigneeName}`);
      } else {
        toast.success("Lead added");
      }
      setSavedSnapshot(JSON.stringify(f));
      onSaved();
      onClose();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function retryDncSync() {
    if (!lead || !dncSyncFailure || retryingDncSync) return;
    setRetryingDncSync(true);
    try {
      const { customerId } = dncSyncFailure;
      const custRes = await supabase
        .from("customers")
        .select("custom")
        .eq("id", customerId)
        .eq("business_id", businessId)
        .maybeSingle();
      if (custRes.error || !custRes.data) {
        const msg = custRes.error?.message || "Customer record could not be loaded.";
        setDncSyncFailure({ customerId, message: msg });
        toast.error(`Still couldn't copy Do Not Contact status: ${msg}`);
        return;
      }
      const cleanedLeadCustom = stripLeadInternalKeysForCustomer(lead.custom);
      const mergedCustom = markLeadDncCustom(
        mergeLeadCustomNonDestructive(custRes.data.custom, cleanedLeadCustom),
        "Do Not Contact copied during lead conversion",
      );
      const { error: syncErr } = await supabase
        .from("customers")
        .update({
          status: "do_not_contact",
          consent_whatsapp: false,
          consent_email: false,
          consent_sms: false,
          custom: mergedCustom as NonNullable<Json>,
        })
        .eq("id", customerId)
        .eq("business_id", businessId);
      if (syncErr) {
        setDncSyncFailure({ customerId, message: syncErr.message });
        toast.error(`Still couldn't copy Do Not Contact status: ${syncErr.message}`);
        return;
      }
      setDncSyncFailure(null);
      toast.success("Do Not Contact hold synced to the converted customer.");
      onSaved();
      onClose();
    } finally {
      setRetryingDncSync(false);
    }
  }

  async function performConvert() {
    if (!lead || converting || busy || deleting) return;
    setConverting(true);
    setDncSyncFailure(null);
    const isLeadDnc = readLeadDncFlag(lead.custom).active;
    try {
      const { data: customerId, error } = await supabase.rpc("convert_lead_to_customer", { _lead_id: lead.id });
      if (error) { toast.error(errorText(error)); return; }
      const ent = readLeadEntityInfo(lead.custom);
      if (customerId) {
        const custRes = await supabase
          .from("customers")
          .select("name, company, category, address, status, custom")
          .eq("id", customerId)
          .eq("business_id", businessId)
          .maybeSingle();
        if (custRes.error || !custRes.data) {
          const msg = custRes.error?.message || "Converted customer record could not be loaded.";
          if (isLeadDnc) {
            setDncSyncFailure({ customerId, message: msg });
            toast.error(`Converted to customer, but FAILED to copy Do Not Contact status: ${msg}`);
            onSaved();
            return;
          }
          toast.warning(`Converted to customer, but couldn't sync lead details: ${msg}`);
        } else {
          const patch: {
            company?: string;
            category?: string;
            address?: string;
            status?: string;
            consent_whatsapp?: boolean;
            consent_email?: boolean;
            consent_sms?: boolean;
            custom?: NonNullable<Json>;
          } = {};
          const intel = readLeadIntel(lead.custom);
          const nextCompany = ent.businessName || (isOrgEntityType(ent.entityType) ? lead.name : "");
          if (nextCompany && !custRes.data.company?.trim()) patch.company = nextCompany.slice(0, 120);
          if (ent.businessCategory && !custRes.data.category?.trim()) patch.category = ent.businessCategory.slice(0, 60);
          if (intel.address && !custRes.data.address?.trim()) patch.address = intel.address.slice(0, 300);
          // Preserve DNC flag, contacts, ratings & entity info, but strip lead-only _deleted/_draft_history/_ai_prefs!
          const cleanedLeadCustom = stripLeadInternalKeysForCustomer(lead.custom);
          if (isLeadDnc) {
            if (custRes.data.status !== "do_not_contact") patch.status = "do_not_contact";
            patch.consent_whatsapp = false;
            patch.consent_email = false;
            patch.consent_sms = false;
          }
          const mergedCustom = mergeLeadCustomNonDestructive(custRes.data.custom, cleanedLeadCustom);
          if (Object.keys(mergedCustom).length > 0) {
            patch.custom = mergedCustom as NonNullable<Json>;
          }
          if (patch.company || patch.category || patch.address || patch.status || patch.custom) {
            const { error: syncErr } = await supabase
              .from("customers")
              .update(patch)
              .eq("id", customerId)
              .eq("business_id", businessId);
            if (syncErr) {
              if (isLeadDnc) {
                setDncSyncFailure({ customerId, message: syncErr.message });
                toast.error(`Converted to customer, but FAILED to copy Do Not Contact status: ${syncErr.message}`);
                onSaved();
                return;
              }
              toast.warning(`Converted to customer, but couldn't copy extra lead details: ${syncErr.message}`);
              onSaved();
              onClose();
              return;
            }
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
      const res = await softDeleteFn({ data: { businessId, leadIds: [lead.id] } });
      if (res.failed > 0) {
        toast.error(res.errors[0]?.reason ?? "Couldn't move lead to Deleted leads.");
      } else {
        toast.success("Moved lead to Deleted leads. You can restore it anytime.");
        setConfirmDelete(false);
        onSaved();
        onClose();
      }
    } catch (e) {
      toast.error(errorText(e));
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
  const isBusinessType = isOrgEntityType(f.entity_type === NONE ? "" : f.entity_type);
  const isIndividualType = isConsumerEntityType(f.entity_type === NONE ? "" : f.entity_type);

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
        options={[...ENTITY_TYPE_SELECT_OPTIONS]}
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
          ? `AI assistant will tailor drafts for ${entityTypeShortLabel(f.entity_type)} (consumer / direct / employee tone).`
          : isBusinessType
            ? `AI assistant will tailor drafts for ${entityTypeShortLabel(f.entity_type)} (organization / partner / government tone).`
            : "One unified Name field. Select Lead type above for tailored AI drafts."}
      </p>
      {([["email", "Email", 255], ["interest", "Interested in", 200]] as const).map(([k, label, max]) => (
        <div key={k} className="grid gap-1.5"><Label htmlFor={`ld-${k}`}>{label}</Label><Input id={`ld-${k}`} maxLength={max} disabled={!canEdit} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
      ))}
      <div className="grid gap-1.5"><Label htmlFor="ld-value">Deal value</Label><Input id="ld-value" inputMode="decimal" disabled={!canEdit} value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></div>
      <div className="grid gap-1.5"><Label htmlFor="ld-close">Expected close</Label><Input id="ld-close" type="date" disabled={!canEdit} value={f.expected_close} onChange={(e) => setF({ ...f, expected_close: e.target.value })} /></div>
      <SimpleSelect id="ld-source" label="Source" disabled={!canEdit} value={f.source} onChange={(v) => setF({ ...f, source: v })} options={[...new Set([f.source, ...LEAD_SOURCES])].map((s) => ({ value: s, label: sourceLabel(s) }))} />
      {acc.manage && (
        <SimpleSelect
          id="ld-assign"
          label="Assigned to"
          value={f.assigned}
          onChange={(v) => setF({ ...f, assigned: v })}
          options={[
            { value: NONE, label: refs.data?.autoAssign && !lead ? "Automatic (round robin)" : "Nobody" },
            ...(lead?.assigned_staff_id && !team.some((t) => t.id === lead.assigned_staff_id)
              ? [{ value: lead.assigned_staff_id, label: "Inactive staff" }]
              : []),
            ...team.map((t) => ({ value: t.id, label: t.full_name })),
          ]}
        />
      )}
      {acc.manage && (branches.length > 0 || Boolean(lead?.branch_id)) && (
        <SimpleSelect
          id="ld-branch"
          label="Branch"
          value={f.branch}
          onChange={(v) => setF({ ...f, branch: v })}
          options={[
            { value: NONE, label: "Any branch" },
            ...(lead?.branch_id && !branches.some((b) => b.id === lead.branch_id)
              ? [{ value: lead.branch_id, label: "Inactive branch" }]
              : []),
            ...branches.map((b) => ({ value: b.id, label: b.name })),
          ]}
        />
      )}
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
            className="h-8 px-2.5 text-xs"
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
      {lead && (
        <LeadIntelSection
          custom={lead.custom}
          country={refs.data?.country}
          dnc={linkedCustomerDnc}
        />
      )}
    </form>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && requestClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="break-words [overflow-wrap:anywhere]">{lead ? lead.name : "New lead"}</DialogTitle>
          <DialogDescription>{lead ? `${sourceLabel(lead.source)} · added ${new Date(lead.created_at).toLocaleString()} · ${teamName(team, lead.assigned_staff_id)}` : "Add an enquiry from a call, walk-in, WhatsApp or referral."}</DialogDescription>
        </DialogHeader>
        {dncSyncFailure && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/50 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
          >
            <span>
              <strong>Do Not Contact hold was NOT copied to the new customer yet:</strong> {dncSyncFailure.message}. Retry before messaging this customer.
            </span>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={retryingDncSync}
              className="h-8 shrink-0 text-xs"
              onClick={() => void retryDncSync()}
            >
              {retryingDncSync && <Loader2 className="mr-1 size-3 animate-spin" />}
              Retry Do Not Contact sync
            </Button>
          </div>
        )}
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
            {!linkedCustomerDnc && !waitingForLinkedStatus && dial && <Button asChild variant="glass" className="h-9"><a href={`tel:+${dial}`}><Phone /> Call</a></Button>}
            {!linkedCustomerDnc && !waitingForLinkedStatus && dial && <Button asChild variant="glass" className="h-9"><a href={`https://wa.me/${dial}`} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp</a></Button>}
            {!linkedCustomerDnc && !waitingForLinkedStatus && lead.email && <Button asChild variant="glass" className="h-9"><a href={`mailto:${lead.email}`}><Mail /> Email</a></Button>}
            {canConvertLead && <Button type="button" variant="secondary" className="h-9" disabled={actionBusy || Boolean(dncSyncFailure)} onClick={requestConvert}>{converting ? <Loader2 className="animate-spin" /> : <UserCheck />} {lead.customer_id ? "Mark won" : "Won → save as customer"}</Button>}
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
                canManage={acc.manage}
                linkedCustomerDnc={linkedCustomerDnc}
                recordUpdatedAt={computeLeadContentRevision(lead)}
              />
            </TabsContent>
          </Tabs>
        ) : details}
        <DialogFooter className="gap-2">
          {lead && acc.manage && <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={actionBusy} onClick={() => setConfirmDelete(true)}><Trash2 /> Delete</Button>}
          <Button type="button" variant="ghost" disabled={actionBusy} onClick={requestClose}>Close</Button>
          {canEdit && <Button type="submit" form="lead-form" variant="hero" disabled={actionBusy}>{busy && <Loader2 className="animate-spin" />} {lead ? "Save" : "Add lead"}</Button>}
        </DialogFooter>

        <ConfirmActionDialog
          open={confirmDelete}
          onOpenChange={(o) => !o && !deleting && setConfirmDelete(false)}
          title={lead ? `Move "${lead.name}" to Deleted leads?` : "Delete lead?"}
          description="Its stage and history are kept. You can restore it later or permanently delete it from Deleted leads."
          confirmLabel="Move to Deleted leads"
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
            setF(initialLeadForm(lead, defaultAssignedStaffId));
            setSavedSnapshot(JSON.stringify(initialLeadForm(lead, defaultAssignedStaffId)));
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
