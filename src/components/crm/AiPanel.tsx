import { useEffect, useId, useMemo, useRef, useState, type ComponentType } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  Award,
  BadgeDollarSign,
  BookmarkPlus,
  BrainCircuit,
  CalendarClock,
  CheckSquare,
  ChevronDown,
  Compass,
  Copy,
  FileText,
  Flame,
  GraduationCap,
  Handshake,
  HelpCircle,
  Layers,
  Lightbulb,
  ListChecks,
  Loader2,
  Mail,
  Megaphone,
  MessageCircle,
  Phone,
  RefreshCw,
  Repeat,
  Rocket,
  Scale,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Swords,
  Target,
  TrendingUp,
  Undo2,
  Wand2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { CrmCustomPromptInline, useCrmCustomPrompt } from "./CrmCustomPromptCard";
import { useCrmRefs } from "./useCrmRefs";
import { analyzeCrmRecord, crmAssist } from "@/lib/crm.functions";
import { cleanAiOutput } from "@/lib/ai-text-cleaner";
import { formatPhoneForWhatsApp } from "@/lib/world-locale";
import {
  extractDraftPlaceholders,
  type IntelligenceBrief,
  type PriorityLevel,
  type SlaStatus,
} from "@/lib/crm-intelligence";
import {
  CALL_SCRIPT_QUESTION_MODES,
  CRM_DECORATIVE_ITEMS,
  CRM_DRAFT_STYLES,
  CRM_GOALS,
  CRM_LENGTHS,
  CRM_REFINE_MODES,
  CRM_SALES_FRAMEWORKS,
  CRM_TASKS,
  DEFAULT_CRM_DECORATIVE,
  type CallScriptQuestionMode,
  type CrmDecorativeOption,
  type CrmDraftGoal,
  type CrmDraftLength,
  type CrmDraftStyle,
  type CrmRefineMode,
  type CrmSalesFramework,
  type CrmTask,
  type RecordAnalysisPayload,
} from "@/lib/crm-prompts";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";
import { errorText } from "@/components/people/usePeopleRefs";
import { cn } from "@/lib/utils";

type IconComp = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

const TASK_ICONS: Record<CrmTask, IconComp> = {
  full_analysis: ScanSearch,
  battlecard: Layers,
  competitor_analysis: Swords,
  persuasion_playbook: Flame,
  roi_value_case: BadgeDollarSign,
  negotiation_closing: Scale,
  retention_growth: Repeat,
  sales_coaching: GraduationCap,
  sequence: CalendarClock,
  summary: ListChecks,
  next_step: Compass,
  intent: Target,
  objections: HelpCircle,
  data_gaps: AlertTriangle,
  whatsapp_intro: Sparkles,
  whatsapp_how_it_works: BrainCircuit,
  whatsapp_value: Rocket,
  whatsapp_consent: Handshake,
  whatsapp: MessageCircle,
  whatsapp_reengage: Undo2,
  trust_social_proof: Award,
  closing_nudge: CalendarClock,
  marketing_angle: Megaphone,
  email: Mail,
  proposal: FileText,
  call_script: Phone,
  pipeline: Target,
};

const WHATSAPP_TASK_IDS = new Set<CrmTask>([
  "whatsapp_intro",
  "whatsapp_how_it_works",
  "whatsapp_value",
  "whatsapp_consent",
  "whatsapp",
  "whatsapp_reengage",
  "trust_social_proof",
  "closing_nudge",
  "sequence",
]);

const VALID_DECOR_IDS = new Set<string>(CRM_DECORATIVE_ITEMS.map((d) => d.id));
const WHATSAPP_PRESET: readonly CrmDecorativeOption[] = [
  "emojis",
  "headings",
  "bullets",
  "numbered_steps",
  "line_spacing",
  "opt_out_line",
];

function loadSavedDecorative(businessId: string): CrmDecorativeOption[] {
  if (typeof window === "undefined") return [...DEFAULT_CRM_DECORATIVE];
  try {
    const raw = window.localStorage.getItem(`rgp.crm.decorative.${businessId}`);
    if (!raw) return [...DEFAULT_CRM_DECORATIVE];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_CRM_DECORATIVE];
    return parsed.filter((x): x is CrmDecorativeOption => typeof x === "string" && VALID_DECOR_IDS.has(x));
  } catch {
    return [...DEFAULT_CRM_DECORATIVE];
  }
}

type SavedAiPrefs = {
  language: (typeof REVIEW_LANGUAGES)[number];
  style: CrmDraftStyle;
  length: CrmDraftLength;
  goal: CrmDraftGoal;
  framework: CrmSalesFramework;
  callQuestionMode: CallScriptQuestionMode;
  callQuestionCount: number;
  callCustomQuestions: string;
};

const DEFAULT_AI_PREFS: SavedAiPrefs = {
  language: "English",
  style: "friendly",
  length: "balanced",
  goal: "auto",
  framework: "auto",
  callQuestionMode: "auto",
  callQuestionCount: 2,
  callCustomQuestions: "",
};

const VALID_LANGS = new Set<string>(REVIEW_LANGUAGES);
const VALID_STYLES = new Set<string>(CRM_DRAFT_STYLES.map((s) => s.id));
const VALID_LENGTHS = new Set<string>(CRM_LENGTHS.map((l) => l.id));
const VALID_GOALS = new Set<string>(CRM_GOALS.map((g) => g.id));
const VALID_FRAMEWORKS = new Set<string>(CRM_SALES_FRAMEWORKS.map((f) => f.id));
const VALID_CALL_MODES = new Set<string>(CALL_SCRIPT_QUESTION_MODES.map((m) => m.id));

function loadSavedAiPrefs(businessId: string): SavedAiPrefs {
  if (typeof window === "undefined") return DEFAULT_AI_PREFS;
  try {
    const raw = window.localStorage.getItem(`rgp.crm.aiPrefs.${businessId}`);
    if (!raw) return DEFAULT_AI_PREFS;
    const p = JSON.parse(raw) as Partial<SavedAiPrefs>;
    const count = Number(p.callQuestionCount);
    return {
      language: typeof p.language === "string" && VALID_LANGS.has(p.language) ? (p.language as SavedAiPrefs["language"]) : "English",
      style: typeof p.style === "string" && VALID_STYLES.has(p.style) ? (p.style as CrmDraftStyle) : "friendly",
      length: typeof p.length === "string" && VALID_LENGTHS.has(p.length) ? (p.length as CrmDraftLength) : "balanced",
      goal: typeof p.goal === "string" && VALID_GOALS.has(p.goal) ? (p.goal as CrmDraftGoal) : "auto",
      framework:
        typeof p.framework === "string" && VALID_FRAMEWORKS.has(p.framework)
          ? (p.framework as CrmSalesFramework)
          : "auto",
      callQuestionMode:
        typeof p.callQuestionMode === "string" && VALID_CALL_MODES.has(p.callQuestionMode)
          ? (p.callQuestionMode as CallScriptQuestionMode)
          : "auto",
      callQuestionCount: Number.isInteger(count) && count >= 0 && count <= 5 ? count : 2,
      callCustomQuestions: typeof p.callCustomQuestions === "string" ? p.callCustomQuestions.slice(0, 800) : "",
    };
  } catch {
    return DEFAULT_AI_PREFS;
  }
}

function saveAiPrefs(businessId: string, prefs: SavedAiPrefs) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`rgp.crm.aiPrefs.${businessId}`, JSON.stringify(prefs));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function saveDecorative(businessId: string, items: readonly CrmDecorativeOption[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`rgp.crm.decorative.${businessId}`, JSON.stringify(items));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function priorityClass(p: PriorityLevel): string {
  if (p === "urgent") return "border-destructive/50 bg-destructive-container text-destructive";
  if (p === "high") return "border-warning/50 bg-warning-container text-foreground";
  if (p === "medium") return "border-primary/40 bg-primary/10 text-primary";
  return "border-border bg-secondary text-muted-foreground";
}

function slaLabel(s: SlaStatus): string {
  if (s === "critical") return "Critical SLA";
  if (s === "stalling") return "Stalling";
  if (s === "due_soon") return "Due soon";
  if (s === "closed") return "Closed";
  return "On track";
}

type CachedResult = {
  text: string;
  task: CrmTask;
  analysis?: RecordAnalysisPayload;
  intelligence?: IntelligenceBrief;
};

/**
 * Industry-aware CRM AI Assistant with STRICT on-demand generation:
 * - Clicking a task ONLY selects it (0 AI calls).
 * - AI runs ONLY when the user explicitly clicks Generate or Regenerate (or a Refine action).
 * - Preview cache + in-flight deduplication prevent duplicate credit usage.
 * - Users can edit, clean, copy, open in WhatsApp, or save any draft to CRM notes with 0 extra AI calls.
 */
export function AiPanel({
  businessId,
  leadId,
  customerId,
  scope,
  phone,
  recipientName,
  hasConsent,
  canEdit = false,
}: {
  businessId: string;
  leadId?: string;
  customerId?: string;
  scope: "record" | "business";
  phone?: string | null;
  recipientName?: string | null;
  hasConsent?: boolean;
  canEdit?: boolean;
}) {
  const uid = useId();
  const qc = useQueryClient();
  const refs = useCrmRefs(businessId);
  const analyzeFn = useServerFn(analyzeCrmRecord);
  const run = useServerFn(crmAssist);
  const resultRef = useRef<HTMLDivElement | null>(null);
  const reqIdRef = useRef(0);
  const inFlightKeyRef = useRef<string | null>(null);
  const cacheRef = useRef<Map<string, CachedResult>>(new Map());

  const defaultTask: CrmTask = scope === "business" ? "pipeline" : "whatsapp_intro";
  const [selectedTask, setSelectedTask] = useState<CrmTask>(defaultTask);
  const [busy, setBusy] = useState<string | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [lastTask, setLastTask] = useState<CrmTask | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<SavedAiPrefs>(() => loadSavedAiPrefs(businessId));
  const {
    language,
    style,
    length,
    goal,
    framework,
    callQuestionMode,
    callQuestionCount,
    callCustomQuestions,
  } = prefs;
  const [decorative, setDecorative] = useState<CrmDecorativeOption[]>(() => loadSavedDecorative(businessId));
  const sharedPrompt = useCrmCustomPrompt(businessId);
  const [out, setOut] = useState("");
  const [analysisOverride, setAnalysisOverride] = useState<RecordAnalysisPayload | null>(null);
  const [intelOverride, setIntelOverride] = useState<IntelligenceBrief | null>(null);

  function updatePrefs(patch: Partial<SavedAiPrefs>) {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveAiPrefs(businessId, next);
      return next;
    });
  }

  // Reset generated output & overrides when switching leads/customers/businesses so stale drafts never leak across records.
  useEffect(() => {
    reqIdRef.current += 1;
    inFlightKeyRef.current = null;
    setBusy(null);
    setOut("");
    setLastTask(null);
    setFromCache(false);
    setGenError(null);
    setSelectedTask(scope === "business" ? "pipeline" : "whatsapp_intro");
    setAnalysisOverride(null);
    setIntelOverride(null);
  }, [businessId, leadId, customerId, scope]);

  useEffect(() => {
    cacheRef.current.clear();
    setDecorative(loadSavedDecorative(businessId));
    setPrefs(loadSavedAiPrefs(businessId));
  }, [businessId]);

  const effectiveDecorative = useMemo<CrmDecorativeOption[]>(() => {
    if (hasConsent === false && !decorative.includes("opt_out_line")) {
      return [...decorative, "opt_out_line"];
    }
    return decorative;
  }, [decorative, hasConsent]);

  function updateDecorative(next: CrmDecorativeOption[]) {
    setDecorative(next);
    saveDecorative(businessId, next);
  }

  function toggleDecorative(id: CrmDecorativeOption) {
    if (id === "opt_out_line" && hasConsent === false) return;
    const next = decorative.includes(id)
      ? decorative.filter((x) => x !== id)
      : [...decorative, id];
    updateDecorative(next);
  }

  // If the manager has unsaved edits in the shared CRM prompt editor, send them immediately for this run.
  const unsavedNote = sharedPrompt.dirty
    ? [sharedPrompt.draft.instructions.trim(), sharedPrompt.draft.businessContext.trim()]
        .filter(Boolean)
        .join("\n")
        .slice(0, 3200)
    : "";

  const hasRecord = scope === "record" && Boolean(leadId || customerId);
  // Zero-token deterministic SQL + TS diagnostics (never invokes an LLM).
  const diagQ = useQuery({
    queryKey: ["crm-ai-diag", businessId, leadId ?? null, customerId ?? null],
    enabled: hasRecord,
    staleTime: 60_000,
    queryFn: () =>
      analyzeFn({
        data: {
          businessId,
          ...(leadId ? { leadId } : {}),
          ...(customerId ? { customerId } : {}),
        },
      }),
  });

  const intel = intelOverride ?? diagQ.data?.intelligence ?? null;
  const analysis = analysisOverride ?? diagQ.data?.analysis ?? null;

  function buildCacheKey(task: CrmTask): string {
    return JSON.stringify([
      businessId,
      leadId ?? "",
      customerId ?? "",
      task,
      language,
      style,
      length,
      goal,
      framework,
      [...effectiveDecorative].sort().join(","),
      callQuestionMode,
      callQuestionCount,
      callCustomQuestions.trim(),
      sharedPrompt.draft.instructions.trim(),
      sharedPrompt.draft.businessContext.trim(),
    ]);
  }

  function selectTask(task: CrmTask) {
    setSelectedTask(task);
    setGenError(null);
    // Show cached preview instantly (0 extra AI calls) if this exact task + config was already generated.
    const cached = cacheRef.current.get(buildCacheKey(task));
    if (cached) {
      setOut(cached.text);
      setLastTask(cached.task);
      setFromCache(true);
      if (cached.analysis) setAnalysisOverride(cached.analysis);
      if (cached.intelligence) setIntelOverride(cached.intelligence);
    }
  }

  async function go(task: CrmTask, forceRegenerate = false) {
    const cacheKey = buildCacheKey(task);
    if (!forceRegenerate) {
      const cached = cacheRef.current.get(cacheKey);
      if (cached) {
        setSelectedTask(task);
        setLastTask(cached.task);
        setOut(cached.text);
        setFromCache(true);
        setGenError(null);
        if (cached.analysis) setAnalysisOverride(cached.analysis);
        if (cached.intelligence) setIntelOverride(cached.intelligence);
        toast.info("Restored from preview cache (0 extra AI credits used). Click Regenerate for a fresh draft.");
        return;
      }
    }
    // Duplicate-request guard prevents double-clicks from burning extra credits.
    if (inFlightKeyRef.current === cacheKey) return;
    inFlightKeyRef.current = cacheKey;

    const reqId = ++reqIdRef.current;
    setSelectedTask(task);
    setBusy(task);
    setLastTask(task);
    setFromCache(false);
    setGenError(null);
    try {
      const r = await run({
        data: {
          businessId,
          task,
          language,
          style,
          decorative: effectiveDecorative,
          length,
          goal,
          framework,
          callQuestionMode,
          callQuestionCount,
          ...(callCustomQuestions.trim() ? { callCustomQuestions: callCustomQuestions.trim() } : {}),
          ...(unsavedNote ? { focusNote: unsavedNote } : {}),
          ...(leadId ? { leadId } : {}),
          ...(customerId ? { customerId } : {}),
        },
      });
      if (reqId !== reqIdRef.current) return;
      setOut(r.text);
      if (r.analysis) setAnalysisOverride(r.analysis);
      if (r.intelligence) setIntelOverride(r.intelligence);
      cacheRef.current.set(cacheKey, {
        text: r.text,
        task,
        ...(r.analysis ? { analysis: r.analysis } : {}),
        ...(r.intelligence ? { intelligence: r.intelligence } : {}),
      });
      requestAnimationFrame(() =>
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
      );
    } catch (e) {
      if (reqId !== reqIdRef.current) return;
      const msg = errorText(e);
      setGenError(msg);
      toast.error(msg);
    } finally {
      if (inFlightKeyRef.current === cacheKey) inFlightKeyRef.current = null;
      if (reqId === reqIdRef.current) setBusy(null);
    }
  }

  async function refine(mode: CrmRefineMode) {
    if (!out.trim() || !lastTask) return;
    const dedupeKey = `refine:${lastTask}:${mode}:${out.length}:${out.slice(0, 64)}`;
    if (inFlightKeyRef.current === dedupeKey) return;
    inFlightKeyRef.current = dedupeKey;

    const reqId = ++reqIdRef.current;
    setBusy(`refine:${mode}`);
    setFromCache(false);
    setGenError(null);
    try {
      const r = await run({
        data: {
          businessId,
          task: lastTask,
          language,
          style,
          decorative: effectiveDecorative,
          length,
          goal,
          framework,
          refineMode: mode,
          currentDraft: out,
          ...(unsavedNote ? { focusNote: unsavedNote } : {}),
          ...(leadId ? { leadId } : {}),
          ...(customerId ? { customerId } : {}),
        },
      });
      if (reqId !== reqIdRef.current) return;
      setOut(r.text);
      if (r.analysis) setAnalysisOverride(r.analysis);
      if (r.intelligence) setIntelOverride(r.intelligence);
    } catch (e) {
      if (reqId !== reqIdRef.current) return;
      const msg = errorText(e);
      setGenError(msg);
      toast.error(msg);
    } finally {
      if (inFlightKeyRef.current === dedupeKey) inFlightKeyRef.current = null;
      if (reqId === reqIdRef.current) setBusy(null);
    }
  }

  async function saveDraftAsNote() {
    if (!out.trim() || (!leadId && !customerId) || savingNote) return;
    setSavingNote(true);
    try {
      const label = CRM_TASKS.find((t) => t.id === lastTask)?.label ?? "AI Draft";
      const summary = `[AI Draft · ${label} · ${language}]\n${out.trim()}`.slice(0, 2000);
      const { error } = await supabase.from("crm_activities").insert({
        business_id: businessId,
        lead_id: leadId ?? null,
        customer_id: customerId ?? null,
        kind: "note",
        summary,
        outcome: "",
        done_at: new Date().toISOString(),
      });
      if (error) throw error;
      void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
      toast.success("Saved draft to CRM history (0 AI credits used)");
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setSavingNote(false);
    }
  }

  const scopedTasks = CRM_TASKS.filter((t) => t.scope === scope);
  const insightTasks = scopedTasks.filter((t) => t.group === "insights");
  const draftTasks = scopedTasks.filter((t) => t.group === "drafts");
  const waDigits = phone ? formatPhoneForWhatsApp(phone, refs.data?.country) : "";
  const isWhatsappDraft = lastTask !== null && WHATSAPP_TASK_IDS.has(lastTask);
  const hasVisualDecor =
    effectiveDecorative.includes("emojis") ||
    effectiveDecorative.includes("headings") ||
    effectiveDecorative.includes("numbered_steps");
  const showConsentWarning = scope === "record" && hasConsent === false;
  const openAnalysisByDefault =
    lastTask === "full_analysis" || lastTask === "battlecard" || lastTask === "data_gaps";
  const currentStyleMeta = CRM_DRAFT_STYLES.find((s) => s.id === style) ?? CRM_DRAFT_STYLES[0];
  const currentFrameworkMeta =
    CRM_SALES_FRAMEWORKS.find((f) => f.id === framework) ?? CRM_SALES_FRAMEWORKS[0];
  const selectedTaskMeta = CRM_TASKS.find((t) => t.id === selectedTask) ?? scopedTasks[0]!;
  const activeTaskLabel = CRM_TASKS.find((t) => t.id === lastTask)?.label ?? selectedTaskMeta.label;
  const isNonEnglish = language !== "English" && language !== "Indian English";
  const selectedHasCached = cacheRef.current.has(buildCacheKey(selectedTask));
  const words = out.trim() ? out.trim().split(/\s+/).length : 0;
  const placeholders = useMemo(() => (out ? extractDraftPlaceholders(out) : []), [out]);

  return (
    <div className="grid min-w-0 gap-3.5 rounded-xl border border-dashed border-border bg-card/50 p-3.5 sm:p-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-semibold text-foreground">
            <BrainCircuit className="size-4 shrink-0 text-primary" aria-hidden />
            <span>{scope === "business" ? "Pipeline AI Insights" : "Smart CRM AI Assistant"}</span>
            {recipientName && scope === "record" && (
              <span className="truncate text-xs font-normal text-muted-foreground">
                · {recipientName}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            On-demand only — AI never runs automatically. Pick a task, adjust options, then click <strong>Generate</strong>.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isNonEnglish && (
            <Badge variant="outline" className="border-primary/35 bg-primary/5 text-[11px] text-primary">
              Native spelling guard ON
            </Badge>
          )}
          {scope === "record" && hasConsent !== undefined && (
            hasConsent ? (
              <Badge
                variant="outline"
                className="gap-1 border-success/40 bg-success/10 text-[11px] text-success"
              >
                <ShieldCheck className="size-3 shrink-0" aria-hidden />
                Consent recorded
              </Badge>
            ) : (
              <Badge
                variant="outline"
                className="gap-1 border-warning/50 bg-warning-container text-[11px] text-foreground"
              >
                <ShieldAlert className="size-3 shrink-0 text-warning" aria-hidden />
                No consent — polite intro draft
              </Badge>
            )
          )}
        </div>
      </div>

      {/* Live zero-token intelligence dashboard (no AI calls) */}
      {hasRecord && diagQ.isLoading && !intel && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="h-16 animate-pulse rounded-xl bg-muted/40" />
          ))}
        </div>
      )}
      {hasRecord && diagQ.error && !intel && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-xs"
        >
          <span className="text-destructive">
            Couldn&apos;t load live diagnostics: {errorText(diagQ.error)}
          </span>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void diagQ.refetch()}>
            <RefreshCw className="size-3" /> Retry
          </Button>
        </div>
      )}
      {hasRecord && intel && (
        <div className="grid gap-3 rounded-xl border border-border bg-background p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <Badge variant="secondary" className="font-medium">
                {intel.detectedVertical}
              </Badge>
              <span className="text-[11px] text-muted-foreground">Instant diagnostics (0 AI credits)</span>
            </div>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 gap-1 px-2 text-xs text-muted-foreground"
              disabled={diagQ.isFetching}
              onClick={() => {
                setIntelOverride(null);
                setAnalysisOverride(null);
                void diagQ.refetch();
              }}
            >
              <RefreshCw className={cn("size-3", diagQ.isFetching && "animate-spin")} />
              Refresh
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg border border-border bg-secondary/20 px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Priority
              </p>
              <div className="mt-1 flex items-center gap-1.5">
                <Badge
                  variant="outline"
                  className={cn("px-1.5 py-0 text-[10px] font-semibold uppercase tabular-nums", priorityClass(intel.priority))}
                >
                  {intel.priority}
                </Badge>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {intel.priorityScore}
                </span>
              </div>
            </div>
            <div className="rounded-lg border border-border bg-secondary/20 px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                SLA status
              </p>
              <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-foreground">
                <Activity className="size-3.5 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{slaLabel(intel.slaStatus)}</span>
              </p>
              {intel.slaLimitDays ? (
                <p className="text-[10px] text-muted-foreground">Target {intel.slaLimitDays}d</p>
              ) : null}
            </div>
            <div className="rounded-lg border border-border bg-secondary/20 px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Momentum
              </p>
              <p className="mt-1 flex items-center gap-1 text-xs font-semibold capitalize text-foreground">
                <TrendingUp className="size-3.5 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{intel.momentum}</span>
              </p>
            </div>
            <div className="rounded-lg border border-border bg-secondary/20 px-2.5 py-2">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  Data score
                </p>
                <span className="text-xs font-semibold tabular-nums text-foreground">
                  {intel.completenessPct}%
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full bg-primary transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, intel.completenessPct))}%` }}
                />
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-xs leading-relaxed">
            <p className="flex items-center gap-1.5 font-semibold text-foreground">
              <Compass className="size-3.5 shrink-0 text-primary" aria-hidden />
              Next best action [Fact-based rule]
            </p>
            <p className="mt-1 text-foreground/90">{intel.nextBestAction.action}</p>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Channel: <strong>{intel.nextBestAction.channel}</strong> · Timing:{" "}
              <strong>{intel.nextBestAction.timing}</strong>
              {intel.nextBestAction.recommendedStage ? (
                <>
                  {" "}
                  · Stage move: <strong>{intel.nextBestAction.recommendedStage}</strong>
                </>
              ) : null}
            </p>
          </div>

          {(intel.risks.length > 0 || intel.opportunities.length > 0) && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {intel.risks.length > 0 && (
                <div className="rounded-lg border border-warning/35 bg-warning-container/60 p-2.5 text-xs">
                  <p className="mb-1 flex items-center gap-1 font-semibold text-foreground">
                    <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-hidden />
                    Risks &amp; logic checks ({intel.risks.length})
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4 text-foreground/90">
                    {intel.risks.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
              {intel.opportunities.length > 0 && (
                <div className="rounded-lg border border-success/30 bg-success/10 p-2.5 text-xs">
                  <p className="mb-1 flex items-center gap-1 font-semibold text-foreground">
                    <Lightbulb className="size-3.5 shrink-0 text-success" aria-hidden />
                    Opportunities ({intel.opportunities.length})
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4 text-foreground/90">
                    {intel.opportunities.map((o) => (
                      <li key={o}>{o}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {(intel.matchedServices.length > 0 || intel.missingFields.length > 0) && (
            <div className="flex flex-col gap-1.5 text-[11px]">
              {intel.matchedServices.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold uppercase tracking-wide text-muted-foreground">
                    Best-fit services:
                  </span>
                  {intel.matchedServices.map((m) => (
                    <Badge key={m.service} variant="outline" title={m.reason} className="font-normal">
                      {m.service}
                    </Badge>
                  ))}
                </div>
              )}
              {intel.missingFields.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold uppercase tracking-wide text-muted-foreground">
                    Missing:
                  </span>
                  {intel.missingFields.slice(0, 6).map((f) => (
                    <Badge key={f} variant="outline" className="border-dashed font-normal text-muted-foreground">
                      {f}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {showConsentWarning && (
        <p className="rounded-lg border border-warning/35 bg-warning-container px-3 py-2 text-xs leading-relaxed text-foreground/90">
          You can still draft polite <strong>introduction</strong>,{" "}
          <strong>how it works</strong>, and <strong>ask permission</strong> messages for{" "}
          {recipientName || "this contact"}. The opt-in / opt-out line stays locked on until consent is recorded — verify permission before sending manually.
        </p>
      )}

      {/* Step 1: Inputs & Strategy Controls */}
      <div className="grid gap-3 rounded-xl border border-border bg-background/80 p-3">
        <div
          className={cn(
            "grid gap-2.5",
            scope === "record"
              ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-5"
              : "grid-cols-1 sm:max-w-xs",
          )}
        >
          <SimpleSelect
            id={`${uid}-lang`}
            label="Language"
            value={language}
            onChange={(v) => updatePrefs({ language: v as SavedAiPrefs["language"] })}
            options={REVIEW_LANGUAGES.map((l) => ({ value: l, label: l }))}
          />
          {scope === "record" && (
            <>
              <div className="grid min-w-0 content-start gap-1">
                <SimpleSelect
                  id={`${uid}-style`}
                  label="Draft style"
                  value={style}
                  onChange={(v) => updatePrefs({ style: v as CrmDraftStyle })}
                  options={CRM_DRAFT_STYLES.map((s) => ({ value: s.id, label: s.label }))}
                />
                <p className="truncate text-[10px] text-muted-foreground" title={currentStyleMeta.hint}>
                  {currentStyleMeta.hint}
                </p>
              </div>
              <div className="grid min-w-0 content-start gap-1">
                <SimpleSelect
                  id={`${uid}-framework`}
                  label="Sales lens"
                  value={framework}
                  onChange={(v) => updatePrefs({ framework: v as CrmSalesFramework })}
                  options={CRM_SALES_FRAMEWORKS.map((f) => ({ value: f.id, label: f.label }))}
                />
                <p className="truncate text-[10px] text-muted-foreground" title={currentFrameworkMeta.hint}>
                  {currentFrameworkMeta.hint}
                </p>
              </div>
              <SimpleSelect
                id={`${uid}-length`}
                label="Length"
                value={length}
                onChange={(v) => updatePrefs({ length: v as CrmDraftLength })}
                options={CRM_LENGTHS.map((l) => ({ value: l.id, label: l.label }))}
              />
              <SimpleSelect
                id={`${uid}-goal`}
                label="Primary goal"
                value={goal}
                onChange={(v) => updatePrefs({ goal: v as CrmDraftGoal })}
                options={CRM_GOALS.map((g) => ({ value: g.id, label: g.label }))}
              />
            </>
          )}
        </div>

        {/* Separate Decorative Checklist */}
        {scope === "record" && (
          <div className="grid gap-2 rounded-lg border border-border bg-secondary/20 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <CheckSquare className="size-3.5 shrink-0 text-primary" aria-hidden />
                <span>Decorative checklist</span>
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal tabular-nums">
                  {effectiveDecorative.length}/{CRM_DECORATIVE_ITEMS.length} on
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-6 px-2 text-[11px]"
                  onClick={() => updateDecorative([...WHATSAPP_PRESET])}
                >
                  WhatsApp-ready
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-6 px-2 text-[11px]"
                  onClick={() =>
                    updateDecorative(hasConsent === false ? ["opt_out_line"] : [])
                  }
                >
                  Plain text
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {CRM_DECORATIVE_ITEMS.map((item) => {
                const locked = item.id === "opt_out_line" && hasConsent === false;
                const checked = effectiveDecorative.includes(item.id);
                const cid = `${uid}-dec-${item.id}`;
                return (
                  <label
                    key={item.id}
                    htmlFor={cid}
                    className={cn(
                      "flex cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                      checked
                        ? "border-primary/40 bg-primary/5 text-foreground"
                        : "border-border bg-background text-muted-foreground hover:border-primary/30",
                      locked && "cursor-not-allowed opacity-90",
                    )}
                  >
                    <Checkbox
                      id={cid}
                      checked={checked}
                      disabled={locked}
                      onCheckedChange={() => toggleDecorative(item.id)}
                      className="mt-0.5 shrink-0"
                    />
                    <span className="min-w-0 leading-tight">
                      <span className="block font-medium text-foreground">
                        {item.label}
                        {locked && (
                          <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                            (required)
                          </span>
                        )}
                      </span>
                      <span className="mt-0.5 block text-[10px] text-muted-foreground">
                        {item.hint}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <CrmCustomPromptInline state={sharedPrompt} />

        {/* Customizable Call Script Questions */}
        {scope === "record" && (
          <details
            open={selectedTask === "call_script" || Boolean(callCustomQuestions.trim()) || callQuestionMode !== "auto"}
            className="group overflow-hidden rounded-lg border border-border bg-secondary/20"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/40 [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 items-center gap-1.5">
                <Phone className="size-3.5 shrink-0 text-primary" aria-hidden />
                <span className="truncate">Call script questions (customisable)</span>
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                  {callQuestionMode === "none"
                    ? "No questions"
                    : callQuestionMode === "custom_only"
                      ? "Custom only"
                      : `Up to ${callQuestionCount}`}
                </Badge>
              </span>
              <ChevronDown
                className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0"
                aria-hidden
              />
            </summary>
            <div className="grid gap-2.5 border-t border-border/70 p-3 text-xs">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[1fr_140px]">
                <SimpleSelect
                  id={`${uid}-call-mode`}
                  label="Question focus"
                  value={callQuestionMode}
                  onChange={(v) => updatePrefs({ callQuestionMode: v as CallScriptQuestionMode })}
                  options={CALL_SCRIPT_QUESTION_MODES.map((m) => ({ value: m.id, label: m.label }))}
                />
                <SimpleSelect
                  id={`${uid}-call-count`}
                  label="Max questions"
                  value={String(callQuestionCount)}
                  onChange={(v) => updatePrefs({ callQuestionCount: Number(v) })}
                  options={["0", "1", "2", "3", "4", "5"].map((n) => ({
                    value: n,
                    label: n === "0" ? "0 (none)" : n,
                  }))}
                />
              </div>
              {callQuestionMode !== "none" && (
                <div className="grid gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor={`${uid}-call-qs`} className="font-medium text-foreground">
                      Your custom questions (optional, one per line)
                    </label>
                    <span className="text-[10px] text-muted-foreground tabular-nums">
                      {callCustomQuestions.length}/800
                    </span>
                  </div>
                  <Textarea
                    id={`${uid}-call-qs`}
                    rows={3}
                    maxLength={800}
                    placeholder="Write only the questions that actually fit your business (one per line). Leave blank for relevant questions based on your description & services."
                    value={callCustomQuestions}
                    onChange={(e) => updatePrefs({ callCustomQuestions: e.target.value })}
                    className="bg-background text-xs"
                  />
                  {callCustomQuestions.trim() && (
                    <div className="flex justify-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[11px] text-muted-foreground"
                        onClick={() => updatePrefs({ callCustomQuestions: "" })}
                      >
                        Clear custom questions
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </details>
        )}
      </div>

      {/* Step 2: Select Task (0 AI calls on click!) */}
      {insightTasks.length > 0 && (
        <div className="grid gap-1.5">
          {scope === "record" && (
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Analysis, strategy, competitors, ROI, negotiation &amp; coaching
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {insightTasks.map((t) => {
              const Icon = TASK_ICONS[t.id];
              const isSelected = selectedTask === t.id;
              return (
                <Button
                  key={t.id}
                  type="button"
                  size="sm"
                  variant={isSelected ? "default" : "glass"}
                  aria-pressed={isSelected}
                  disabled={!!busy}
                  onClick={() => selectTask(t.id)}
                  className="h-8 gap-1.5 text-xs"
                >
                  <Icon className="size-3.5 shrink-0 opacity-90" aria-hidden />
                  <span>{t.label}</span>
                </Button>
              );
            })}
          </div>
        </div>
      )}

      {draftTasks.length > 0 && (
        <div className="grid gap-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            WhatsApp, email, trust, urgency, marketing &amp; call drafts
          </p>
          <div className="flex flex-wrap gap-1.5">
            {draftTasks.map((t) => {
              const Icon = TASK_ICONS[t.id];
              const isSelected = selectedTask === t.id;
              const isIntroHighlight =
                showConsentWarning &&
                !isSelected &&
                (t.id === "whatsapp_intro" || t.id === "whatsapp_consent");
              return (
                <Button
                  key={t.id}
                  type="button"
                  size="sm"
                  variant={isSelected ? "default" : isIntroHighlight ? "outline" : "glass"}
                  aria-pressed={isSelected}
                  disabled={!!busy}
                  onClick={() => selectTask(t.id)}
                  className={cn(
                    "h-8 gap-1.5 text-xs",
                    isIntroHighlight && "border-primary/45 bg-primary/5 text-foreground hover:bg-primary/10",
                  )}
                >
                  <Icon className={cn("size-3.5 shrink-0", !isSelected && "text-primary")} aria-hidden />
                  <span>{t.label}</span>
                </Button>
              );
            })}
          </div>
        </div>
      )}

      {/* Explicit On-Demand Generate Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground">
            <span>Selected: {selectedTaskMeta.label}</span>
            <Badge variant="outline" className="bg-background px-1.5 py-0 text-[10px] font-normal">
              {isNonEnglish || selectedTaskMeta.tier === "standard" ? "Standard quality" : "Light credits"}
            </Badge>
            {selectedHasCached && (
              <Badge variant="outline" className="border-success/40 bg-success/10 px-1.5 py-0 text-[10px] font-normal text-success">
                Cached preview
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">{selectedTaskMeta.hint}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {selectedHasCached && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!!busy}
              onClick={() => void go(selectedTask, true)}
              className="h-9 gap-1.5 text-xs"
            >
              {busy === selectedTask ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              Regenerate
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="hero"
            disabled={!!busy}
            onClick={() => void go(selectedTask, false)}
            className="h-9 gap-1.5 px-4 text-xs"
          >
            {busy === selectedTask ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            {busy === selectedTask
              ? "Generating…"
              : selectedHasCached
                ? "Load cached preview"
                : `Generate ${selectedTaskMeta.label}`}
          </Button>
        </div>
      </div>

      {/* Attributes analysed */}
      {analysis && analysis.items.length > 0 && (
        <details
          open={openAnalysisByDefault}
          className="group overflow-hidden rounded-xl border border-border bg-secondary/25"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/40 [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-1.5">
              <ScanSearch className="size-3.5 shrink-0 text-primary" aria-hidden />
              <span className="truncate">
                Attributes analysed ({analysis.items.length}) · {analysis.recipient.label}
              </span>
            </span>
            <ChevronDown
              className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0"
              aria-hidden
            />
          </summary>
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2 border-t border-border/70 px-3 py-2.5 text-xs sm:grid-cols-2">
            {analysis.items.map((item) => (
              <div key={item.label} className="min-w-0">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {item.label}
                </dt>
                <dd className="break-words text-foreground/90">{item.value}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}

      {/* Generating indicator */}
      {busy && !out && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-4 text-sm text-foreground"
        >
          <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
          <span>Writing {activeTaskLabel.toLowerCase()}…</span>
        </div>
      )}

      {/* Inline error state */}
      {genError && !busy && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5 text-xs"
        >
          <span className="text-destructive">{genError}</span>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void go(selectedTask, true)}>
            <RefreshCw className="size-3" /> Try again
          </Button>
        </div>
      )}

      {/* Output / Results */}
      {out && (
        <div
          ref={resultRef}
          className={cn(
            "grid gap-2.5 rounded-xl border border-border bg-background p-3",
            busy && "opacity-75 transition-opacity",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-foreground">{activeTaskLabel}</span>
              {scope === "record" && (
                <>
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                    {currentStyleMeta.label}
                  </Badge>
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                    {currentFrameworkMeta.label}
                  </Badge>
                  <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal tabular-nums">
                    {effectiveDecorative.length} decorative
                  </Badge>
                </>
              )}
              {fromCache && (
                <Badge variant="outline" className="border-success/40 bg-success/10 px-1.5 py-0 text-[10px] font-normal text-success">
                  From cache · 0 extra credits
                </Badge>
              )}
              {busy && <Loader2 className="size-3.5 animate-spin text-primary" />}
            </div>
            <span className="tabular-nums">
              {words} word{words === 1 ? "" : "s"} · {out.length} chars
            </span>
          </div>

          {placeholders.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-warning/40 bg-warning-container/70 px-2.5 py-2 text-[11px] text-foreground">
              <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-hidden />
              <span className="font-medium">Fill before sending:</span>
              {placeholders.map((p) => (
                <Badge key={p} variant="outline" className="bg-background font-mono text-[11px]">
                  {p}
                </Badge>
              ))}
            </div>
          )}

          <Textarea
            aria-label="Editable AI draft"
            rows={Math.min(20, Math.max(6, out.split("\n").length + 1))}
            value={out}
            onChange={(e) => {
              setOut(e.target.value);
              setFromCache(false);
            }}
            className="resize-y bg-secondary/20 text-sm leading-relaxed"
          />

          {scope === "record" && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-0.5 flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                <Wand2 className="size-3 shrink-0" aria-hidden /> Refine:
              </span>
              {CRM_REFINE_MODES.map((m) => (
                <Button
                  key={m.id}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!!busy}
                  className="h-7 rounded-pill px-2.5 text-[11px]"
                  onClick={() => void refine(m.id)}
                >
                  {busy === `refine:${m.id}` && <Loader2 className="mr-1 size-3 animate-spin" />}
                  {m.label}
                </Button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-8 text-xs"
              onClick={() => {
                void navigator.clipboard.writeText(out).then(
                  () => toast.success("Draft copied"),
                  () => toast.error("Could not copy"),
                );
              }}
            >
              <Copy className="size-3.5" /> Copy
            </Button>
            {scope === "record" && canEdit && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingNote}
                className="h-8 text-xs"
                onClick={() => void saveDraftAsNote()}
              >
                {savingNote ? <Loader2 className="size-3.5 animate-spin" /> : <BookmarkPlus className="size-3.5" />}
                Save as note
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => {
                const cleaned = cleanAiOutput(out, {
                  mode: isWhatsappDraft && hasVisualDecor ? "whatsapp" : "plain",
                  maxBoldSpans: lastTask === "sequence" ? 8 : 3,
                });
                setOut(cleaned);
                toast.success("Cleaned extra stars & filler");
              }}
            >
              <Sparkles className="size-3.5" /> Clean text
            </Button>
            {waDigits && (
              <Button
                asChild
                size="sm"
                variant={isWhatsappDraft ? "hero" : "outline"}
                className="h-8 text-xs"
              >
                <a
                  href={`https://wa.me/${waDigits}?text=${encodeURIComponent(out)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle className="size-3.5" /> Open in WhatsApp
                </a>
              </Button>
            )}
            {lastTask && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={!!busy}
                className="h-8 text-xs"
                onClick={() => void go(lastTask, true)}
              >
                {busy === lastTask ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                Regenerate
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={!!busy}
              className="ml-auto h-8 text-xs text-muted-foreground hover:text-destructive"
              onClick={() => {
                setOut("");
                setGenError(null);
                setLastTask(null);
                setFromCache(false);
              }}
            >
              <X className="size-3.5" /> Clear
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
