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
  Check,
  CheckSquare,
  ChevronDown,
  Compass,
  Copy,
  FileText,
  Flame,
  GraduationCap,
  Handshake,
  HelpCircle,
  Info,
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
  Search,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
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
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { CrmCustomPromptInline, useCrmCustomPrompt } from "./CrmCustomPromptCard";
import { PlaybookPreview, splitEmailDraft } from "./PlaybookPreview";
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
  CRM_DECORATIVE_ITEMS,
  CRM_DRAFT_STYLES,
  CRM_GOALS,
  CRM_LENGTHS,
  CRM_REFINE_MODES,
  CRM_SALES_FRAMEWORKS,
  CRM_TASK_CATEGORIES,
  CRM_TASKS,
  DEFAULT_CRM_DECORATIVE,
  isRecordOutreachTask,
  isRecordWhatsappTask,
  MAX_COMBINED_TASKS,
  parsePlaybookSections,
  type CrmDecorativeOption,
  type CrmDraftGoal,
  type CrmDraftLength,
  type CrmDraftStyle,
  type CrmRefineMode,
  type CrmSalesFramework,
  type CrmTask,
  type CrmTaskCategory,
  type RecordAnalysisPayload,
} from "@/lib/crm-prompts";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";
import { errorText } from "@/components/people/usePeopleRefs";
import { cn } from "@/lib/utils";

type IconComp = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
type RecordTask = Exclude<CrmTask, "pipeline">;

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

const VALID_DECOR_IDS = new Set<string>(CRM_DECORATIVE_ITEMS.map((d) => d.id));
const WHATSAPP_PRESET: readonly CrmDecorativeOption[] = [
  "emojis",
  "headings",
  "bullets",
  "numbered_steps",
  "line_spacing",
  "opt_out_line",
];

const WORKFLOW_PRESETS: readonly {
  id: string;
  label: string;
  tasks: readonly RecordTask[];
}[] = [
  {
    id: "first_contact",
    label: "First contact",
    tasks: ["full_analysis", "whatsapp_intro", "whatsapp_how_it_works", "whatsapp_consent", "call_script"],
  },
  {
    id: "single_whatsapp",
    label: "Single WhatsApp",
    tasks: ["whatsapp_intro", "whatsapp_how_it_works", "whatsapp_value"],
  },
  {
    id: "quote_close",
    label: "Quote & close",
    tasks: ["battlecard", "whatsapp", "email", "objections", "negotiation_closing"],
  },
  {
    id: "revive_quiet",
    label: "Revive quiet",
    tasks: ["whatsapp_reengage", "sequence", "persuasion_playbook", "marketing_angle"],
  },
  {
    id: "care_retention",
    label: "Care & retention",
    tasks: ["retention_growth", "trust_social_proof", "whatsapp_reengage"],
  },
];

function loadSavedDecorative(businessId: string): CrmDecorativeOption[] {
  if (typeof window === "undefined") return [...DEFAULT_CRM_DECORATIVE];
  try {
    const raw = window.localStorage.getItem(`rgp.crm.decorative.${businessId}`);
    if (!raw) return [...DEFAULT_CRM_DECORATIVE];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_CRM_DECORATIVE];
    return parsed.filter(
      (x): x is CrmDecorativeOption => typeof x === "string" && VALID_DECOR_IDS.has(x),
    );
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
};

const DEFAULT_AI_PREFS: SavedAiPrefs = {
  language: "English",
  style: "friendly",
  length: "balanced",
  goal: "auto",
  framework: "auto",
};

const VALID_LANGS = new Set<string>(REVIEW_LANGUAGES);
const VALID_STYLES = new Set<string>(CRM_DRAFT_STYLES.map((s) => s.id));
const VALID_LENGTHS = new Set<string>(CRM_LENGTHS.map((l) => l.id));
const VALID_GOALS = new Set<string>(CRM_GOALS.map((g) => g.id));
const VALID_FRAMEWORKS = new Set<string>(CRM_SALES_FRAMEWORKS.map((f) => f.id));

function loadSavedAiPrefs(businessId: string): SavedAiPrefs {
  if (typeof window === "undefined") return DEFAULT_AI_PREFS;
  try {
    const raw = window.localStorage.getItem(`rgp.crm.aiPrefs.${businessId}`);
    if (!raw) return DEFAULT_AI_PREFS;
    const p = JSON.parse(raw) as Partial<SavedAiPrefs>;
    return {
      language:
        typeof p.language === "string" && VALID_LANGS.has(p.language)
          ? (p.language as SavedAiPrefs["language"])
          : "English",
      style:
        typeof p.style === "string" && VALID_STYLES.has(p.style)
          ? (p.style as CrmDraftStyle)
          : "friendly",
      length:
        typeof p.length === "string" && VALID_LENGTHS.has(p.length)
          ? (p.length as CrmDraftLength)
          : "balanced",
      goal:
        typeof p.goal === "string" && VALID_GOALS.has(p.goal)
          ? (p.goal as CrmDraftGoal)
          : "auto",
      framework:
        typeof p.framework === "string" && VALID_FRAMEWORKS.has(p.framework)
          ? (p.framework as CrmSalesFramework)
          : "auto",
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

function taskLabel(id: CrmTask): string {
  return CRM_TASKS.find((t) => t.id === id)?.label ?? id;
}

type CachedResult = {
  text: string;
  tasks: CrmTask[];
  analysis?: RecordAnalysisPayload;
  intelligence?: IntelligenceBrief;
};

/**
 * Smart CRM AI Assistant with full cross-tab custom checklist mode:
 * - Check 1 item OR combine up to 10 items across Outreach & WhatsApp, Strategy & Analysis, and Closing, Docs & Calls.
 * - One Generate click runs ONE combined AI request (saving credits & latency).
 * - Strict on-demand only: zero AI calls on mount, checking, filtering, or setting changes.
 * - Task-scoped preview cache + in-flight deduplication prevent duplicate credit burn.
 */
export function AiPanel({
  businessId,
  leadId,
  customerId,
  scope,
  phone,
  recipientEmail,
  recipientName,
  hasConsent,
  canEdit = false,
}: {
  businessId: string;
  leadId?: string;
  customerId?: string;
  scope: "record" | "business";
  phone?: string | null;
  recipientEmail?: string | null;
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

  const defaultSelected: CrmTask[] = scope === "business" ? ["pipeline"] : ["whatsapp_intro"];
  const [selectedTasks, setSelectedTasks] = useState<CrmTask[]>(defaultSelected);
  const [activeCategory, setActiveCategory] = useState<CrmTaskCategory>("outreach");
  const [taskSearch, setTaskSearch] = useState("");
  const [showDiagDetails, setShowDiagDetails] = useState(false);
  const [showFormatting, setShowFormatting] = useState(false);
  const [resultView, setResultView] = useState<"preview" | "edit">("preview");
  const [busy, setBusy] = useState(false);
  const [busyRefine, setBusyRefine] = useState<CrmRefineMode | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [lastTasks, setLastTasks] = useState<CrmTask[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<SavedAiPrefs>(() => loadSavedAiPrefs(businessId));
  const { language, style, length, goal, framework } = prefs;
  const [decorative, setDecorative] = useState<CrmDecorativeOption[]>(() =>
    loadSavedDecorative(businessId),
  );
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

  // Clear cross-record drafts & overrides whenever lead/customer/business changes.
  useEffect(() => {
    reqIdRef.current += 1;
    inFlightKeyRef.current = null;
    setBusy(false);
    setBusyRefine(null);
    setOut("");
    setLastTasks([]);
    setFromCache(false);
    setGenError(null);
    setSelectedTasks(scope === "business" ? ["pipeline"] : ["whatsapp_intro"]);
    setActiveCategory("outreach");
    setTaskSearch("");
    setShowDiagDetails(false);
    setResultView("preview");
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

  // Only pass unsaved focusNote when instructions or businessContext actually differ from the loaded saved baseline.
  const savedInstructions = sharedPrompt.query.data?.instructions?.trim() ?? "";
  const savedContext = sharedPrompt.query.data?.businessContext?.trim() ?? "";
  const draftInstructions = sharedPrompt.draft.instructions.trim();
  const draftContext = sharedPrompt.draft.businessContext.trim();
  const promptTextChanged =
    sharedPrompt.loaded &&
    Boolean(sharedPrompt.query.data) &&
    (draftInstructions !== savedInstructions || draftContext !== savedContext);
  const unsavedNote = promptTextChanged
    ? [draftInstructions, draftContext].filter(Boolean).join("\n").slice(0, 3200)
    : "";

  const hasRecord = scope === "record" && Boolean(leadId || customerId);
  // Zero-token deterministic diagnostics (SQL + pure TS; never invokes an LLM).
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

  const sortedSelectedKey = [...selectedTasks].sort().join(",");
  const sortedLastKey = [...lastTasks].sort().join(",");

  // Task-scoped cache key so irrelevant option changes never throw away cached drafts.
  function buildCacheKey(tasks: readonly CrmTask[]): string {
    const usesOutreach = tasks.some((t) => isRecordOutreachTask(t));
    const usesCall = tasks.includes("call_script");
    return JSON.stringify([
      businessId,
      leadId ?? "",
      customerId ?? "",
      [...tasks].sort().join(","),
      language,
      framework,
      usesOutreach ? style : "",
      usesOutreach ? length : "",
      usesOutreach ? goal : "",
      usesOutreach ? [...effectiveDecorative].sort().join(",") : "",
      usesCall ? sharedPrompt.draft.callQuestionMode : "",
      usesCall ? sharedPrompt.draft.callQuestionCount : 0,
      usesCall ? sharedPrompt.draft.callCustomQuestions.trim() : "",
      sharedPrompt.draft.instructions.trim(),
      sharedPrompt.draft.businessContext.trim(),
    ]);
  }

  function toggleTask(task: CrmTask) {
    if (scope === "business") return;
    setGenError(null);
    setSelectedTasks((prev) => {
      const exists = prev.includes(task);
      if (exists) return prev.filter((t) => t !== task);
      if (prev.length >= MAX_COMBINED_TASKS) {
        toast.warning(`You can combine up to ${MAX_COMBINED_TASKS} checked items in one run.`);
        return prev;
      }
      const next = [...prev, task];
      // If an exact cached result exists for this combo, note it without auto-calling AI.
      return next;
    });
  }

  function selectAllVisible(ids: readonly CrmTask[]) {
    if (scope === "business" || !ids.length) return;
    setGenError(null);
    setSelectedTasks((prev) => {
      const next = [...prev];
      let hitCap = false;
      for (const id of ids) {
        if (next.includes(id)) continue;
        if (next.length >= MAX_COMBINED_TASKS) {
          hitCap = true;
          break;
        }
        next.push(id);
      }
      if (hitCap) {
        toast.warning(`Selected up to the ${MAX_COMBINED_TASKS}-item combined limit.`);
      }
      return next;
    });
  }

  function clearVisible(ids: readonly CrmTask[]) {
    const drop = new Set<CrmTask>(ids);
    setSelectedTasks((prev) => prev.filter((t) => !drop.has(t)));
  }

  async function go(tasksToRun: readonly CrmTask[], forceRegenerate = false) {
    if (!tasksToRun.length) {
      toast.error("Check at least one item from Outreach, Strategy, or Closing & Calls.");
      return;
    }
    const cacheKey = buildCacheKey(tasksToRun);
    if (!forceRegenerate) {
      const cached = cacheRef.current.get(cacheKey);
      if (cached) {
        setLastTasks([...cached.tasks]);
        setOut(cached.text);
        setFromCache(true);
        setGenError(null);
        if (cached.analysis) setAnalysisOverride(cached.analysis);
        if (cached.intelligence) setIntelOverride(cached.intelligence);
        toast.info("Restored from preview cache (0 extra AI credits used).");
        return;
      }
    }
    if (inFlightKeyRef.current === cacheKey) return;
    inFlightKeyRef.current = cacheKey;

    const reqId = ++reqIdRef.current;
    setBusy(true);
    setLastTasks([...tasksToRun]);
    setFromCache(false);
    setGenError(null);
    const primaryTask = tasksToRun[0]!;
    const recordList =
      scope === "record"
        ? (tasksToRun.filter((t): t is RecordTask => t !== "pipeline") as RecordTask[])
        : undefined;
    try {
      const r = await run({
        data: {
          businessId,
          task: primaryTask,
          ...(recordList && recordList.length > 0 ? { selectedTasks: recordList } : {}),
          language,
          style,
          decorative: effectiveDecorative,
          length,
          goal,
          framework,
          callQuestionMode: sharedPrompt.draft.callQuestionMode,
          callQuestionCount: sharedPrompt.draft.callQuestionCount,
          callCustomQuestions: sharedPrompt.draft.callCustomQuestions.trim(),
          ...(unsavedNote ? { focusNote: unsavedNote } : {}),
          ...(leadId ? { leadId } : {}),
          ...(customerId ? { customerId } : {}),
        },
      });
      if (reqId !== reqIdRef.current) return;
      setOut(r.text);
      setResultView(/^##\s+/m.test(r.text) ? "preview" : "edit");
      if (r.analysis) setAnalysisOverride(r.analysis);
      if (r.intelligence) setIntelOverride(r.intelligence);
      cacheRef.current.set(cacheKey, {
        text: r.text,
        tasks: [...tasksToRun],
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
      if (reqId === reqIdRef.current) setBusy(false);
    }
  }

  async function refine(mode: CrmRefineMode) {
    if (!out.trim() || !lastTasks.length) return;
    const dedupeKey = `refine:${sortedLastKey}:${mode}:${out.length}:${out.slice(0, 64)}`;
    if (inFlightKeyRef.current === dedupeKey) return;
    inFlightKeyRef.current = dedupeKey;

    const reqId = ++reqIdRef.current;
    setBusy(true);
    setBusyRefine(mode);
    setFromCache(false);
    setGenError(null);
    try {
      const r = await run({
        data: {
          businessId,
          task: lastTasks[0]!,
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
      setResultView(/^##\s+/m.test(r.text) ? "preview" : "edit");
      if (r.analysis) setAnalysisOverride(r.analysis);
      if (r.intelligence) setIntelOverride(r.intelligence);
    } catch (e) {
      if (reqId !== reqIdRef.current) return;
      const msg = errorText(e);
      setGenError(msg);
      toast.error(msg);
    } finally {
      if (inFlightKeyRef.current === dedupeKey) inFlightKeyRef.current = null;
      if (reqId === reqIdRef.current) {
        setBusy(false);
        setBusyRefine(null);
      }
    }
  }

  async function saveDraftAsNote() {
    if (!out.trim() || (!leadId && !customerId) || savingNote) return;
    setSavingNote(true);
    try {
      const title =
        lastTasks.length > 1
          ? `Custom Playbook (${lastTasks.length}): ${lastTasks.map((t) => taskLabel(t)).join(", ")}`
          : taskLabel(lastTasks[0] ?? "whatsapp_intro");
      const rawNote = `[AI Draft · ${title} · ${language}]\n${out.trim()}`;
      const truncated = rawNote.length > 2000;
      const summary = truncated
        ? `${rawNote.slice(0, rawNote.lastIndexOf("\n", 1960) > 1200 ? rawNote.lastIndexOf("\n", 1960) : 1960).trim()}\n… [trimmed to 2,000 chars]`
        : rawNote;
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
      if (truncated) {
        toast.info("Saved trimmed note (2,000 char CRM limit) — use Copy for the full playbook.");
      } else {
        toast.success("Saved draft to CRM history (0 AI credits used)");
      }
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setSavingNote(false);
    }
  }

  const scopedTasks = useMemo(() => CRM_TASKS.filter((t) => t.scope === scope), [scope]);
  const visibleTasks = useMemo(() => {
    if (scope === "business") return scopedTasks;
    const q = taskSearch.trim().toLowerCase();
    if (q) {
      return scopedTasks.filter(
        (t) => t.label.toLowerCase().includes(q) || t.hint.toLowerCase().includes(q),
      );
    }
    return scopedTasks.filter((t) => t.category === activeCategory);
  }, [scope, scopedTasks, taskSearch, activeCategory]);

  const visibleIds = useMemo(() => visibleTasks.map((t) => t.id), [visibleTasks]);
  const allVisibleSelected =
    visibleIds.length > 0 && visibleIds.every((id) => selectedTasks.includes(id));
  const someVisibleSelected = visibleIds.some((id) => selectedTasks.includes(id));

  const waDigits = phone ? formatPhoneForWhatsApp(phone, refs.data?.country) : "";
  const isDoNotContact = intel?.outreachPhase === "do_not_contact";
  const playbookSections = useMemo(() => parsePlaybookSections(out), [out]);
  const isStructuredPlaybook = playbookSections.length > 0;
  const waSection = playbookSections.find((s) => s.kind === "whatsapp");
  const emailSection = playbookSections.find((s) => s.kind === "email");
  const singleEmailMode = !isStructuredPlaybook && lastTasks.length === 1 && lastTasks[0] === "email";
  const allLastWhatsapp = lastTasks.length > 0 && lastTasks.every((t) => isRecordWhatsappTask(t));
  const hasVisualDecor =
    effectiveDecorative.includes("emojis") ||
    effectiveDecorative.includes("headings") ||
    effectiveDecorative.includes("numbered_steps");
  const showConsentWarning = scope === "record" && hasConsent === false;
  const currentStyleMeta = CRM_DRAFT_STYLES.find((s) => s.id === style) ?? CRM_DRAFT_STYLES[0];
  const currentFrameworkMeta =
    CRM_SALES_FRAMEWORKS.find((f) => f.id === framework) ?? CRM_SALES_FRAMEWORKS[0];
  const selectedUsesOutreach = selectedTasks.some((t) => isRecordOutreachTask(t));
  const selectedHasCall = selectedTasks.includes("call_script");
  const sanityAdvisories = useMemo(() => {
    if (scope !== "record") return [];
    const items: { id: string; tone: "info" | "warning" | "destructive"; text: string }[] = [];
    if (isDoNotContact && selectedUsesOutreach) {
      items.push({
        id: "dnc_outreach",
        tone: "destructive",
        text: "Do Not Contact is active — outreach drafts will be replaced with a compliance hold brief.",
      });
    }
    if (selectedTasks.includes("whatsapp_consent") && hasConsent === true) {
      items.push({
        id: "consent_already_recorded",
        tone: "info",
        text: "Consent is already recorded — AI will keep the opt-in note minimal or skip redundancy.",
      });
    }
    if (selectedTasks.includes("closing_nudge") && intel?.outreachPhase === "initial") {
      items.push({
        id: "closing_nudge_initial",
        tone: "info",
        text: "Initial contact with no active quote yet — closing nudge will stay gentle and intro-first.",
      });
    }
    if (selectedTasks.includes("whatsapp_reengage") && intel?.momentum === "rising") {
      items.push({
        id: "reengage_rising",
        tone: "info",
        text: "Recent active momentum detected — check-in will acknowledge recent contact instead of silence.",
      });
    }
    if (selectedTasks.includes("retention_growth") && intel?.outreachPhase === "recovery") {
      items.push({
        id: "retention_recovery",
        tone: "warning",
        text: "Low feedback detected — playbook will lead with calm service recovery first.",
      });
    }
    return items;
  }, [scope, isDoNotContact, selectedUsesOutreach, selectedTasks, hasConsent, intel]);
  const isComboSelection = selectedTasks.length > 1;
  const isNonEnglish = language !== "English" && language !== "Indian English";
  const selectedHasStandard =
    isComboSelection ||
    isNonEnglish ||
    selectedTasks.some((id) => CRM_TASKS.find((t) => t.id === id)?.tier === "standard");
  const selectedCacheKey = selectedTasks.length ? buildCacheKey(selectedTasks) : "";
  const selectedHasCached = Boolean(selectedCacheKey && cacheRef.current.has(selectedCacheKey));
  const isShowingSelectedCached =
    selectedHasCached && sortedSelectedKey === sortedLastKey && Boolean(out);

  const activeTitle =
    lastTasks.length > 1
      ? `Custom Pack (${lastTasks.length} items)`
      : lastTasks.length === 1
        ? taskLabel(lastTasks[0]!)
        : selectedTasks.length > 1
          ? `Custom Pack (${selectedTasks.length} items)`
          : selectedTasks.length === 1
            ? taskLabel(selectedTasks[0]!)
            : "AI Assistant";

  const words = out.trim() ? out.trim().split(/\s+/).length : 0;
  const placeholders = useMemo(() => (out ? extractDraftPlaceholders(out) : []), [out]);
  const diagDetailCount =
    (intel?.risks.length ?? 0) +
    (intel?.opportunities.length ?? 0) +
    (analysis?.items.length ?? 0);

  return (
    <div className="grid min-w-0 gap-3.5 rounded-2xl border border-border bg-card/70 p-3.5 sm:p-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-start gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <BrainCircuit className="size-4.5" aria-hidden />
          </div>
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-semibold text-foreground">
                {scope === "business" ? "Pipeline AI Insights" : "Smart CRM AI Assistant"}
              </h3>
              {recipientName && scope === "record" && (
                <Badge variant="secondary" className="max-w-[200px] truncate text-[11px] font-normal">
                  {recipientName}
                </Badge>
              )}
              {intel?.detectedVertical && scope === "record" && (
                <Badge variant="outline" className="text-[11px] font-normal">
                  {intel.detectedVertical}
                </Badge>
              )}
              {intel?.outreachPhaseLabel && scope === "record" && (
                <Badge
                  variant="outline"
                  className={cn(
                    "text-[11px] font-semibold",
                    intel.outreachPhase === "do_not_contact" || intel.outreachPhase === "recovery"
                      ? "border-destructive/45 bg-destructive-container text-destructive"
                      : intel.outreachPhase === "initial"
                        ? "border-primary/40 bg-primary/10 text-primary"
                        : "border-border bg-secondary text-foreground",
                  )}
                >
                  {intel.outreachPhaseLabel}
                </Badge>
              )}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {scope === "business"
                ? "On-demand only — AI runs solely when you click Generate."
                : "Custom checklist across all tabs — check 1 item or combine up to 10 in one click. Strictly on-demand."}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {isNonEnglish && (
            <Badge variant="outline" className="border-primary/35 bg-primary/5 text-[11px] text-primary">
              Native spelling guard
            </Badge>
          )}
          {scope === "record" &&
            hasConsent !== undefined &&
            (hasConsent ? (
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
                Permission needed
              </Badge>
            ))}
        </div>
      </div>

      {/* Compact zero-token intelligence strip */}
      {hasRecord && diagQ.isLoading && !intel && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[0, 1, 2, 3].map((k) => (
            <div key={k} className="h-14 animate-pulse rounded-xl bg-muted/40" />
          ))}
        </div>
      )}
      {hasRecord && diagQ.error && !intel && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs"
        >
          <span className="text-destructive">
            Couldn&apos;t load diagnostics: {errorText(diagQ.error)}
          </span>
          <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void diagQ.refetch()}>
            <RefreshCw className="size-3" /> Retry
          </Button>
        </div>
      )}
      {hasRecord && intel && (
        <div className="grid gap-2.5 rounded-xl border border-border bg-background p-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg border border-border/80 bg-secondary/20 px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Priority
              </p>
              <div className="mt-1 flex items-center gap-1.5">
                <Badge
                  variant="outline"
                  className={cn(
                    "px-1.5 py-0 text-[10px] font-semibold uppercase tabular-nums",
                    priorityClass(intel.priority),
                  )}
                >
                  {intel.priority}
                </Badge>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {intel.priorityScore}
                </span>
              </div>
            </div>
            <div className="rounded-lg border border-border/80 bg-secondary/20 px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                SLA status
              </p>
              <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-foreground">
                <Activity className="size-3.5 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{slaLabel(intel.slaStatus)}</span>
              </p>
            </div>
            <div className="rounded-lg border border-border/80 bg-secondary/20 px-2.5 py-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Momentum
              </p>
              <p className="mt-1 flex items-center gap-1 text-xs font-semibold capitalize text-foreground">
                <TrendingUp className="size-3.5 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{intel.momentum}</span>
              </p>
            </div>
            <div className="rounded-lg border border-border/80 bg-secondary/20 px-2.5 py-2">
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

          <div className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 font-semibold text-foreground">
                <Compass className="size-3.5 shrink-0 text-primary" aria-hidden />
                <span>{intel.nextBestAction.action}</span>
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {intel.nextBestAction.channel} · {intel.nextBestAction.timing}
                {intel.nextBestAction.recommendedStage
                  ? ` · Next stage: ${intel.nextBestAction.recommendedStage}`
                  : ""}
                {" · "}0 AI credits
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => setShowDiagDetails((v) => !v)}
              >
                <span>{showDiagDetails ? "Hide" : `Details (${diagDetailCount})`}</span>
                <ChevronDown
                  className={cn(
                    "size-3.5 transition-transform duration-150",
                    showDiagDetails && "rotate-180",
                  )}
                />
              </Button>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label="Refresh diagnostics"
                className="size-7 text-muted-foreground"
                disabled={diagQ.isFetching}
                onClick={() => {
                  setIntelOverride(null);
                  setAnalysisOverride(null);
                  void diagQ.refetch();
                }}
              >
                <RefreshCw className={cn("size-3.5", diagQ.isFetching && "animate-spin")} />
              </Button>
            </div>
          </div>

          {showDiagDetails && (
            <div className="grid gap-2.5 border-t border-border/60 pt-2.5 text-xs">
              {(intel.risks.length > 0 || intel.opportunities.length > 0) && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {intel.risks.length > 0 && (
                    <div className="rounded-lg border border-warning/35 bg-warning-container/60 p-2.5">
                      <p className="mb-1 flex items-center gap-1 font-semibold text-foreground">
                        <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-hidden />
                        Risks &amp; checks ({intel.risks.length})
                      </p>
                      <ul className="list-disc space-y-0.5 pl-4 text-foreground/90">
                        {intel.risks.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {intel.opportunities.length > 0 && (
                    <div className="rounded-lg border border-success/30 bg-success/10 p-2.5">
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
                <div className="grid gap-1.5 text-[11px]">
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
              {analysis && analysis.items.length > 0 && (
                <dl className="grid grid-cols-1 gap-x-4 gap-y-2 rounded-lg border border-border/70 bg-secondary/20 p-2.5 sm:grid-cols-2">
                  {analysis.items.map((item) => (
                    <div key={item.label} className="min-w-0">
                      <dt className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                        {item.label}
                      </dt>
                      <dd className="break-words text-foreground/90">{item.value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          )}
        </div>
      )}

      {isDoNotContact && (
        <p role="alert" className="rounded-lg border border-destructive/45 bg-destructive-container px-3 py-2 text-xs font-medium text-destructive">
          This contact is marked Do Not Contact. Direct WhatsApp/Email send buttons are disabled — pause promotional outreach.
        </p>
      )}
      {!isDoNotContact && showConsentWarning && (
        <p className="rounded-lg border border-warning/35 bg-warning-container px-3 py-2 text-xs leading-relaxed text-foreground/90">
          No consent recorded yet — outreach drafts default to polite permission-seeking messages with an opt-out line locked on. Verify permission before sending.
        </p>
      )}

      {/* Step 1: Multi-select custom checklist across all 3 tabs (0 AI calls!) */}
      {scope === "record" && (
        <div className="grid gap-2.5">
          {/* Universal Workflow Presets (0 AI calls — sets checklist only, editable after clicking) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Presets:
            </span>
            {WORKFLOW_PRESETS.map((preset) => {
              const presetKey = [...preset.tasks].sort().join(",");
              const active = sortedSelectedKey === presetKey;
              return (
                <button
                  key={preset.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  onClick={() => {
                    setGenError(null);
                    setSelectedTasks([...preset.tasks]);
                  }}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50",
                    active
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
                  )}
                >
                  <span>{preset.label}</span>
                  <span className="text-[10px] tabular-nums opacity-70">({preset.tasks.length})</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-border bg-secondary/35 p-1">
              {CRM_TASK_CATEGORIES.map((cat) => {
                const catTasks = scopedTasks.filter((t) => t.category === cat.id);
                const checkedInCat = catTasks.filter((t) => selectedTasks.includes(t.id)).length;
                const active = !taskSearch.trim() && activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setTaskSearch("");
                      setActiveCategory(cat.id);
                    }}
                    className={cn(
                      "shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                      active
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {cat.label}
                    <span
                      className={cn(
                        "ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums",
                        checkedInCat > 0
                          ? "bg-primary/15 font-semibold text-primary"
                          : "opacity-70",
                      )}
                    >
                      {checkedInCat > 0 ? `${checkedInCat}/${catTasks.length}` : catTasks.length}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
              <div className="relative min-w-0 flex-1 sm:w-44 sm:flex-none">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={taskSearch}
                  onChange={(e) => setTaskSearch(e.target.value)}
                  placeholder="Find a task…"
                  aria-label="Filter AI tasks"
                  className="h-8 bg-background pl-8 text-xs"
                />
              </div>
              {visibleIds.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  className="h-8 px-2.5 text-[11px]"
                  onClick={() =>
                    allVisibleSelected ? clearVisible(visibleIds) : selectAllVisible(visibleIds)
                  }
                >
                  {allVisibleSelected ? "Uncheck tab" : "Check tab"}
                </Button>
              )}
              {(someVisibleSelected || selectedTasks.length > 0) && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy || selectedTasks.length === 0}
                  className="h-8 px-2 text-[11px] text-muted-foreground"
                  onClick={() => setSelectedTasks([])}
                >
                  Clear all
                </Button>
              )}
            </div>
          </div>

          {visibleTasks.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border py-5 text-center text-xs text-muted-foreground">
              No tasks match &ldquo;{taskSearch}&rdquo;.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {visibleTasks.map((t) => {
                const Icon = TASK_ICONS[t.id];
                const checked = selectedTasks.includes(t.id);
                const isConsentPick =
                  showConsentWarning &&
                  (t.id === "whatsapp_intro" || t.id === "whatsapp_consent");
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    disabled={busy}
                    onClick={() => toggleTask(t.id)}
                    className={cn(
                      "group flex min-w-0 flex-col items-start gap-1 rounded-xl border p-2.5 text-left transition-all disabled:opacity-60",
                      checked
                        ? "border-primary bg-primary/10 ring-1 ring-primary/30"
                        : "border-border bg-background hover:border-primary/40 hover:bg-primary/5",
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-foreground">
                        <span
                          aria-hidden
                          className={cn(
                            "flex size-4 shrink-0 items-center justify-center rounded border transition-colors",
                            checked
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-muted-foreground/40 bg-background",
                          )}
                        >
                          {checked && <Check className="size-3" />}
                        </span>
                        <Icon
                          className={cn(
                            "size-3.5 shrink-0",
                            checked ? "text-primary" : "text-muted-foreground group-hover:text-primary",
                          )}
                          aria-hidden
                        />
                        <span className="truncate">{t.label}</span>
                      </span>
                      <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-muted-foreground">
                        {isNonEnglish || t.tier === "standard" ? "Std" : "Light"}
                      </span>
                    </div>
                    <p className="line-clamp-2 pl-5.5 text-[11px] leading-snug text-muted-foreground">
                      {t.hint}
                    </p>
                    {isConsentPick && !checked && (
                      <span className="pl-5.5 text-[10px] font-medium text-primary">
                        Recommended for first contact
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Cross-tab checked summary strip */}
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-dashed border-border bg-secondary/20 px-3 py-2 text-[11px]">
            <span className="mr-0.5 flex items-center gap-1 font-semibold text-foreground tabular-nums">
              <CheckSquare className="size-3.5 shrink-0 text-primary" aria-hidden />
              Selected ({selectedTasks.length}/{MAX_COMBINED_TASKS}):
            </span>
            {selectedTasks.length === 0 ? (
              <span className="text-muted-foreground">
                Check any item(s) across Outreach, Strategy, or Closing &amp; Calls to build your custom pack.
              </span>
            ) : (
              selectedTasks.map((id) => (
                <button
                  key={id}
                  type="button"
                  disabled={busy}
                  onClick={() => toggleTask(id)}
                  className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-2 py-0.5 font-medium text-primary transition-colors hover:bg-primary/20 disabled:opacity-50"
                >
                  <span>{taskLabel(id)}</span>
                  <X className="size-3 shrink-0" aria-hidden />
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Step 2: Smart Options Row + Merged Settings */}
      <div className="grid gap-2.5 rounded-xl border border-border bg-background p-3">
        <div
          className={cn(
            "grid gap-2.5",
            scope === "business"
              ? "grid-cols-1 sm:max-w-xs"
              : selectedUsesOutreach
                ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-5"
                : "grid-cols-1 sm:grid-cols-2",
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
          )}
          {scope === "record" && selectedUsesOutreach && (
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

        {/* Collapsible Decorative Formatting (when any outreach/draft task is checked) */}
        {scope === "record" && selectedUsesOutreach && (
          <details
            open={showFormatting}
            onToggle={(e) => setShowFormatting((e.currentTarget as HTMLDetailsElement).open)}
            className="group overflow-hidden rounded-xl border border-border bg-secondary/15"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/35 [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <SlidersHorizontal className="size-3.5 shrink-0 text-primary" aria-hidden />
                <span className="font-semibold">Formatting &amp; decorative checklist</span>
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal tabular-nums">
                  {effectiveDecorative.length}/{CRM_DECORATIVE_ITEMS.length} on
                </Badge>
              </span>
              <ChevronDown
                className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0"
                aria-hidden
              />
            </summary>
            <div className="grid gap-2 border-t border-border/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <CheckSquare className="size-3.5 shrink-0 text-primary" aria-hidden />
                  Applies to every checked outreach/message section.
                </span>
                <div className="flex items-center gap-1">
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
                    onClick={() => updateDecorative(hasConsent === false ? ["opt_out_line"] : [])}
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
          </details>
        )}

        {/* Unified Shared CRM Custom Prompt + Call Script Questions */}
        <CrmCustomPromptInline
          state={sharedPrompt}
          defaultOpen={selectedHasCall && scope === "record"}
        />
      </div>

      {/* Compact non-blocking Smart Sanity Advisories (0 AI tokens) */}
      {sanityAdvisories.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="status" aria-live="polite">
          {sanityAdvisories.map((adv) => (
            <p
              key={adv.id}
              className={cn(
                "inline-flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] leading-snug",
                adv.tone === "destructive"
                  ? "border-destructive/40 bg-destructive-container/60 text-destructive"
                  : adv.tone === "warning"
                    ? "border-warning/45 bg-warning-container/60 text-foreground"
                    : "border-info/35 bg-info-container/40 text-foreground",
              )}
            >
              {adv.tone === "destructive" ? (
                <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              ) : adv.tone === "warning" ? (
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden />
              ) : (
                <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden />
              )}
              <span>{adv.text}</span>
            </p>
          ))}
        </div>
      )}

      {/* Step 3: Single Clean On-Demand Generate Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground">
            <span>
              {selectedTasks.length === 0
                ? "No items checked yet"
                : selectedTasks.length === 1
                  ? taskLabel(selectedTasks[0]!)
                  : `Custom pack (${selectedTasks.length} checked items)`}
            </span>
            {selectedTasks.length > 0 && (
              <Badge variant="outline" className="bg-background px-1.5 py-0 text-[10px] font-normal">
                {selectedTasks.length > 1
                  ? "1 combined call · Standard"
                  : selectedHasStandard
                    ? "Standard quality"
                    : "Light credits"}
              </Badge>
            )}
            {selectedHasCached && (
              <Badge variant="outline" className="border-success/40 bg-success/10 px-1.5 py-0 text-[10px] font-normal text-success">
                Cached · 0 credits
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {selectedTasks.length === 0
              ? "Check 1 item or mix Outreach, Strategy, and Closing & Calls together."
              : selectedTasks.length === 1
                ? CRM_TASKS.find((t) => t.id === selectedTasks[0])?.hint
                : "Generates all checked sections cleanly in one AI call to save credits and time."}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {selectedHasCached && !isShowingSelectedCached && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || selectedTasks.length === 0}
              onClick={() => void go(selectedTasks, false)}
              className="h-9 gap-1.5 text-xs"
            >
              View cached
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="hero"
            disabled={busy || selectedTasks.length === 0}
            onClick={() => void go(selectedTasks, selectedHasCached)}
            className="h-9 gap-1.5 px-4 text-xs"
          >
            {busy && !busyRefine ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : selectedHasCached ? (
              <RefreshCw className="size-3.5" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            {busy && !busyRefine
              ? "Generating…"
              : selectedTasks.length === 0
                ? "Select items"
                : selectedHasCached
                  ? "Regenerate"
                  : selectedTasks.length > 1
                    ? `Generate custom pack (${selectedTasks.length})`
                    : `Generate ${taskLabel(selectedTasks[0]!)}`}
          </Button>
        </div>
      </div>

      {/* Generating indicator */}
      {busy && !out && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-3.5 py-4 text-sm text-foreground"
        >
          <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
          <span>Writing {activeTitle.toLowerCase()}…</span>
        </div>
      )}

      {/* Inline error state */}
      {genError && !busy && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5 text-xs"
        >
          <span className="text-destructive">{genError}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            disabled={selectedTasks.length === 0}
            onClick={() => void go(selectedTasks, true)}
          >
            <RefreshCw className="size-3" /> Try again
          </Button>
        </div>
      )}

      {/* Output / Editable Result Card */}
      {out && (
        <div
          ref={resultRef}
          className={cn(
            "grid gap-2.5 rounded-xl border border-border bg-background p-3.5 shadow-sm",
            busy && "opacity-75 transition-opacity",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-semibold text-foreground">{activeTitle}</span>
              {intel?.outreachPhaseLabel && scope === "record" && (
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-medium">
                  {intel.outreachPhaseLabel}
                </Badge>
              )}
              {scope === "record" && (
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                  {currentFrameworkMeta.label}
                </Badge>
              )}
              {scope === "record" && lastTasks.some((t) => isRecordOutreachTask(t)) && (
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
                  {currentStyleMeta.label}
                </Badge>
              )}
              {fromCache && (
                <Badge variant="outline" className="border-success/40 bg-success/10 px-1.5 py-0 text-[10px] font-normal text-success">
                  From cache · 0 extra credits
                </Badge>
              )}
              {busy && <Loader2 className="size-3.5 animate-spin text-primary" />}
            </div>
            <div className="flex items-center gap-2">
              {isStructuredPlaybook && (
                <div className="inline-flex rounded-lg border border-border bg-secondary/40 p-0.5 text-[11px]">
                  <button
                    type="button"
                    aria-pressed={resultView === "preview"}
                    onClick={() => setResultView("preview")}
                    className={cn(
                      "rounded-md px-2 py-0.5 font-medium transition-colors",
                      resultView === "preview" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    Cards
                  </button>
                  <button
                    type="button"
                    aria-pressed={resultView === "edit"}
                    onClick={() => setResultView("edit")}
                    className={cn(
                      "rounded-md px-2 py-0.5 font-medium transition-colors",
                      resultView === "edit" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
                    )}
                  >
                    Edit text
                  </button>
                </div>
              )}
              <span className="tabular-nums">
                {words} word{words === 1 ? "" : "s"} · {out.length} chars
              </span>
            </div>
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

          {isStructuredPlaybook && resultView === "preview" ? (
            <PlaybookPreview
              sections={playbookSections}
              waDigits={waDigits}
              recipientEmail={recipientEmail}
              doNotContact={isDoNotContact}
            />
          ) : (
            <Textarea
              aria-label="Editable AI draft"
              rows={Math.min(24, Math.max(6, out.split("\n").length + 1))}
              value={out}
              onChange={(e) => {
                setOut(e.target.value);
                setFromCache(false);
              }}
              className="resize-y bg-secondary/20 text-sm leading-relaxed"
            />
          )}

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
                  disabled={busy}
                  className="h-7 rounded-pill px-2.5 text-[11px]"
                  onClick={() => void refine(m.id)}
                >
                  {busyRefine === m.id && <Loader2 className="mr-1 size-3 animate-spin" />}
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
                {savingNote ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <BookmarkPlus className="size-3.5" />
                )}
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
                  mode: isStructuredPlaybook
                    ? "playbook"
                    : allLastWhatsapp && hasVisualDecor
                      ? "whatsapp"
                      : "plain",
                  maxBoldSpans: lastTasks.length > 1 ? Math.min(20, lastTasks.length * 3) : lastTasks[0] === "sequence" ? 8 : 3,
                });
                setOut(cleaned);
                toast.success("Cleaned extra stars & filler");
              }}
            >
              <Sparkles className="size-3.5" /> Clean text
            </Button>
            {!isDoNotContact && waDigits && (waSection || !isStructuredPlaybook) && (
              <Button
                asChild
                size="sm"
                variant={allLastWhatsapp || waSection ? "hero" : "outline"}
                className="h-8 text-xs"
              >
                <a
                  href={`https://wa.me/${waDigits}?text=${encodeURIComponent(waSection ? waSection.body : out)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle className="size-3.5" /> {waSection ? "Send WhatsApp section" : "Open in WhatsApp"}
                </a>
              </Button>
            )}
            {!isDoNotContact && recipientEmail?.trim() && (emailSection || singleEmailMode) && (() => {
              const parts = splitEmailDraft(emailSection ? emailSection.body : out);
              return (
                <Button asChild size="sm" variant="outline" className="h-8 text-xs">
                  <a
                    href={`mailto:${encodeURIComponent(recipientEmail.trim())}?subject=${encodeURIComponent(parts.subject)}&body=${encodeURIComponent(parts.body)}`}
                  >
                    <Mail className="size-3.5" /> Open in Email
                  </a>
                </Button>
              );
            })()}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              className="ml-auto h-8 text-xs text-muted-foreground hover:text-destructive"
              onClick={() => {
                setOut("");
                setGenError(null);
                setLastTasks([]);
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
