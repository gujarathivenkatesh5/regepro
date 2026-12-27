import { useEffect, useId, useMemo, useRef, useState, type ComponentType } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  Award,
  BadgeDollarSign,
  BookmarkPlus,
  BrainCircuit,
  CalendarClock,
  Check,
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
  ListChecks,
  Loader2,
  Mail,
  Megaphone,
  MessageCircle,
  Phone,
  PhoneCall,
  RefreshCw,
  Repeat,
  Rocket,
  Scale,
  ScanSearch,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Target,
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
import {
  copyTextSafely,
  MAX_OUTBOUND_URL_LEN,
  PlaybookPreview,
  splitEmailDraft,
} from "./PlaybookPreview";
import { useCrmRefs } from "./useCrmRefs";
import { analyzeCrmRecord, crmAssist } from "@/lib/crm.functions";
import { formatPhoneForWhatsApp } from "@/lib/world-locale";
import {
  extractDraftPlaceholders,
  type IntelligenceBrief,
} from "@/lib/crm-intelligence";
import {
  CRM_DECORATIVE_ITEMS,
  CRM_DRAFT_STYLES,
  CRM_GOALS,
  CRM_LENGTHS,
  CRM_REFINE_MODES,
  CRM_SALES_FRAMEWORKS,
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
  call_conversation_script: PhoneCall,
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

const MAX_UNSAVED_FOCUS_NOTE = 8000;
const MAX_REFINE_DRAFT_LEN = 8000;
const NO_SPACE_SCRIPT_RE =
  /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u0e00-\u0e7f\u0e80-\u0eff\u1780-\u17ff\u1000-\u109f]/g;

function hashText(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function formatDraftLength(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "0 chars";
  const chars = Array.from(trimmed).length;
  const noSpaceCount = trimmed.match(NO_SPACE_SCRIPT_RE)?.length ?? 0;
  if (noSpaceCount > 0 && noSpaceCount >= chars * 0.25) {
    return `${chars} chars`;
  }
  const words = trimmed.split(/\s+/).length;
  return `${words} ${words === 1 ? "word" : "words"} · ${chars} chars`;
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
 * Clean Smart CRM AI Assistant matching the minimal pill layout:
 * - Two clean pill groups with icons (Strategy & Analysis / WhatsApp, Intro & Outreach).
 * - Optional "Custom" multi-select toggle to combine up to 10 pills into one cohesive playbook.
 * - Strictly on-demand: zero AI calls on load, selection, or option changes.
 * - Shared prompt & call questions + Attributes analysed tucked cleanly in collapsible rows.
 * - High-contrast, large, comfortable generated text box across mobile, tablet, and desktop.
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
  linkedCustomerDnc,
  recordUpdatedAt,
  canEdit = false,
}: {
  businessId: string;
  leadId?: string;
  customerId?: string;
  scope: "record" | "business";
  phone?: string | null;
  recipientEmail?: string | null;
  recipientName?: string | null;
  hasConsent?: boolean | undefined;
  linkedCustomerDnc?: boolean | undefined;
  recordUpdatedAt?: string | undefined;
  canEdit?: boolean | undefined;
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
  const recordKey = `${businessId}:${leadId ?? ""}:${customerId ?? ""}:${scope}`;
  const recordKeyRef = useRef(recordKey);
  recordKeyRef.current = recordKey;

  const defaultSelected: CrmTask[] = scope === "business" ? ["pipeline"] : ["whatsapp_intro"];
  const [selectedTasks, setSelectedTasks] = useState<CrmTask[]>(defaultSelected);
  const [customMode, setCustomMode] = useState(false);
  const [resultView, setResultView] = useState<"preview" | "edit">("preview");
  const [busy, setBusy] = useState(false);
  const [busyRefine, setBusyRefine] = useState<CrmRefineMode | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [loggingWa, setLoggingWa] = useState(false);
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

  useEffect(() => {
    reqIdRef.current += 1;
    inFlightKeyRef.current = null;
    setBusy(false);
    setBusyRefine(null);
    setSavingNote(false);
    setOut("");
    setLastTasks([]);
    setFromCache(false);
    setGenError(null);
    setSelectedTasks(scope === "business" ? ["pipeline"] : ["whatsapp_intro"]);
    setCustomMode(false);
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
  const rawUnsavedNote = promptTextChanged
    ? [draftInstructions, draftContext].filter(Boolean).join("\n")
    : "";
  const unsavedNoteTruncated = rawUnsavedNote.length > MAX_UNSAVED_FOCUS_NOTE;
  const unsavedNote = unsavedNoteTruncated
    ? rawUnsavedNote.slice(0, MAX_UNSAVED_FOCUS_NOTE)
    : rawUnsavedNote;

  const hasRecord = scope === "record" && Boolean(leadId || customerId);
  const prevRecordSyncRef = useRef({ key: recordKey, updatedAt: recordUpdatedAt });
  useEffect(() => {
    const prev = prevRecordSyncRef.current;
    prevRecordSyncRef.current = { key: recordKey, updatedAt: recordUpdatedAt };
    if (prev.key === recordKey && prev.updatedAt !== recordUpdatedAt && hasRecord) {
      setAnalysisOverride(null);
      setIntelOverride(null);
      void qc.invalidateQueries({
        queryKey: ["crm-ai-diag", businessId, leadId ?? null, customerId ?? null],
      });
    }
  }, [recordKey, recordUpdatedAt, hasRecord, qc, businessId, leadId, customerId]);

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
  const isDoNotContact = Boolean(linkedCustomerDnc) || intel?.outreachPhase === "do_not_contact";
  const dncCheckPending = scope === "record" && (diagQ.isLoading || Boolean(diagQ.error));
  const outboundBlocked = isDoNotContact || dncCheckPending;

  const sortedLastKey = [...lastTasks].sort().join(",");

  function buildCacheKey(tasks: readonly CrmTask[]): string {
    const usesOutreach = tasks.some((t) => isRecordOutreachTask(t));
    const usesCall = tasks.includes("call_script") || tasks.includes("call_conversation_script");
    return JSON.stringify([
      businessId,
      leadId ?? "",
      customerId ?? "",
      recordUpdatedAt ?? "",
      hasConsent === true ? "1" : hasConsent === false ? "0" : "",
      isDoNotContact ? "dnc" : "",
      intel?.outreachPhase ?? "",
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
      draftInstructions,
      draftContext,
    ]);
  }

  function handlePillClick(task: CrmTask) {
    if (scope === "business") return;
    setGenError(null);
    if (!customMode) {
      setSelectedTasks([task]);
      const cached = cacheRef.current.get(buildCacheKey([task]));
      if (cached) {
        setLastTasks([...cached.tasks]);
        setOut(cached.text);
        setResultView(/^##\s+/m.test(cached.text) ? "preview" : "edit");
        setFromCache(true);
      }
      return;
    }
    setSelectedTasks((prev) => {
      if (prev.includes(task)) return prev.filter((t) => t !== task);
      if (prev.length >= MAX_COMBINED_TASKS) {
        toast.warning(`You can combine up to ${MAX_COMBINED_TASKS} items in one playbook.`);
        return prev;
      }
      return [...prev, task];
    });
  }

  async function go(tasksToRun: readonly CrmTask[], forceRegenerate = false) {
    if (!tasksToRun.length) {
      toast.error("Select at least one option first.");
      return;
    }
    const cacheKey = buildCacheKey(tasksToRun);
    if (!forceRegenerate) {
      const cached = cacheRef.current.get(cacheKey);
      if (cached) {
        setLastTasks([...cached.tasks]);
        setOut(cached.text);
        setResultView(/^##\s+/m.test(cached.text) ? "preview" : "edit");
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
    if (isDoNotContact) {
      toast.error("Do Not Contact is active — outreach drafts cannot be refined.");
      return;
    }
    if (!out.trim() || !lastTasks.length) return;
    if (out.length > MAX_REFINE_DRAFT_LEN) {
      toast.error(
        `Draft is ${out.length.toLocaleString()} characters — trim it below ${MAX_REFINE_DRAFT_LEN.toLocaleString()} characters before refining.`,
      );
      return;
    }
    const dedupeKey = `refine:${sortedLastKey}:${mode}:${out.length}:${hashText(out)}`;
    if (inFlightKeyRef.current === dedupeKey) return;
    inFlightKeyRef.current = dedupeKey;

    const targetCacheKey = buildCacheKey(lastTasks);
    const recordList =
      scope === "record"
        ? (lastTasks.filter((t): t is RecordTask => t !== "pipeline") as RecordTask[])
        : undefined;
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
      cacheRef.current.set(targetCacheKey, {
        text: r.text,
        tasks: [...lastTasks],
        ...(r.analysis ? { analysis: r.analysis } : {}),
        ...(r.intelligence ? { intelligence: r.intelligence } : {}),
      });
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

  async function sendAndLogWhatsApp(waBody: string, waUrl: string) {
    if (!waDigits || loggingWa) return;
    window.open(waUrl, "_blank", "noopener,noreferrer");
    if (!leadId && !customerId) return;
    setLoggingWa(true);
    try {
      const codePoints = Array.from(waBody.trim());
      const summary =
        codePoints.length > 1960
          ? `${codePoints.slice(0, 1960).join("")}\n… [trimmed]`
          : waBody.trim();
      const { error } = await supabase.from("crm_activities").insert({
        business_id: businessId,
        lead_id: leadId ?? null,
        customer_id: customerId ?? null,
        kind: "whatsapp",
        summary,
        outcome: "Opened in WhatsApp from AI Assistant",
        done_at: new Date().toISOString(),
      });
      if (error) {
        toast.error(`Opened WhatsApp, but couldn't log activity: ${error.message}`);
        return;
      }
      void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-ai-diag", businessId] });
      toast.success("Opened WhatsApp & logged activity");
    } finally {
      setLoggingWa(false);
    }
  }

  async function saveDraftAsNote() {
    if (!out.trim() || (!leadId && !customerId) || savingNote) return;
    const reqRecordKey = recordKey;
    setSavingNote(true);
    try {
      const title =
        lastTasks.length > 1
          ? `Custom Playbook (${lastTasks.length}): ${lastTasks.map((t) => taskLabel(t)).join(", ")}`
          : taskLabel(lastTasks[0] ?? "whatsapp_intro");
      const rawNote = `[AI Draft · ${title} · ${language}]\n${out.trim()}`;
      const codePoints = Array.from(rawNote);
      const truncated = codePoints.length > 2000;
      const summary = truncated
        ? (() => {
            const head = codePoints.slice(0, 1960).join("");
            const lastNl = head.lastIndexOf("\n");
            const trimmed = lastNl > 1200 ? head.slice(0, lastNl).trim() : head.trim();
            return `${trimmed}\n… [trimmed to 2,000 chars]`;
          })()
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
      if (recordKeyRef.current === reqRecordKey) {
        setAnalysisOverride(null);
        setIntelOverride(null);
      }
      void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-ai-diag", businessId] });
      if (truncated) {
        toast.info("Saved trimmed note (2,000 char CRM limit) — use Copy for the full text.");
      } else {
        toast.success("Saved draft to CRM history");
      }
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      if (recordKeyRef.current === reqRecordKey) setSavingNote(false);
    }
  }

  const scopedTasks = useMemo(() => CRM_TASKS.filter((t) => t.scope === scope), [scope]);
  const insightTasks = useMemo(() => scopedTasks.filter((t) => t.group === "insights"), [scopedTasks]);
  const draftTasks = useMemo(() => scopedTasks.filter((t) => t.group === "drafts"), [scopedTasks]);

  const waDigits = phone ? formatPhoneForWhatsApp(phone, refs.data?.country) : "";
  const playbookSections = useMemo(() => parsePlaybookSections(out), [out]);
  const isStructuredPlaybook = playbookSections.length > 0;
  const waSection = playbookSections.find((s) => s.kind === "whatsapp");
  const emailSection = playbookSections.find((s) => s.kind === "email");
  const singleEmailMode = !isStructuredPlaybook && lastTasks.length === 1 && lastTasks[0] === "email";
  const allLastWhatsapp =
    lastTasks.length > 0 && lastTasks.every((t) => t !== "sequence" && isRecordWhatsappTask(t));
  const selectedUsesOutreach = selectedTasks.some((t) => isRecordOutreachTask(t));
  const isNonEnglish = language !== "English" && language !== "Indian English";

  const selectedKeySorted = [...selectedTasks].sort().join(",");
  const selectedCacheKey = selectedTasks.length ? buildCacheKey(selectedTasks) : "";
  const selectedHasCached = Boolean(selectedCacheKey && cacheRef.current.has(selectedCacheKey));
  const selectedAlreadyShowing = Boolean(
    out &&
      selectedTasks.length > 0 &&
      lastTasks.length > 0 &&
      selectedKeySorted === sortedLastKey,
  );
  const canRestoreCached = selectedHasCached && !selectedAlreadyShowing;
  const viewingDifferentTask = Boolean(
    out && lastTasks.length > 0 && selectedTasks.length > 0 && selectedKeySorted !== sortedLastKey,
  );
  const retryTasks = lastTasks.length > 0 ? lastTasks : selectedTasks;
  const activeTitle =
    selectedTasks.length > 1
      ? `Custom playbook (${selectedTasks.length})`
      : selectedTasks.length === 1
        ? taskLabel(selectedTasks[0]!)
        : "AI Assistant";
  const resultTitle =
    lastTasks.length > 1
      ? `Custom playbook (${lastTasks.length})`
      : lastTasks.length === 1
        ? taskLabel(lastTasks[0]!)
        : activeTitle;

  const sanityAdvisory = useMemo(() => {
    if (scope !== "record") return null;
    if (isDoNotContact && selectedUsesOutreach) {
      return {
        tone: "destructive" as const,
        text: "Do Not Contact is active — outreach drafts are replaced with a compliance hold note.",
      };
    }
    if (selectedTasks.includes("whatsapp_consent") && hasConsent === true) {
      return {
        tone: "info" as const,
        text: "Consent is already recorded — opt-in wording will stay minimal.",
      };
    }
    if (selectedTasks.includes("closing_nudge") && intel?.outreachPhase === "initial") {
      return {
        tone: "info" as const,
        text: "Initial contact with no active quote yet — closing nudge will stay gentle and intro-first.",
      };
    }
    if (selectedTasks.includes("retention_growth") && intel?.outreachPhase === "recovery") {
      return {
        tone: "warning" as const,
        text: "Low feedback detected — draft will lead with calm service recovery first.",
      };
    }
    return null;
  }, [scope, isDoNotContact, selectedUsesOutreach, selectedTasks, hasConsent, intel]);

  const placeholders = useMemo(() => (out ? extractDraftPlaceholders(out) : []), [out]);
  const lengthLabel = useMemo(() => formatDraftLength(out), [out]);
  const lineCount = out.split("\n").length;

  return (
    <div className="grid min-w-0 gap-3.5 rounded-xl border border-dashed border-border bg-card/50 p-3.5 sm:p-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Sparkles className="size-4 shrink-0 text-primary" aria-hidden />
          <span className="text-sm font-semibold text-foreground">
            {scope === "business" ? "Pipeline AI Insights" : "AI assistant"}
          </span>
          <span className="text-xs text-muted-foreground">
            — drafts only, check before using
          </span>
          {intel?.outreachPhaseLabel && scope === "record" && (
            <Badge
              variant="outline"
              className={cn(
                "px-1.5 py-0 text-[10px] font-medium",
                intel.outreachPhase === "do_not_contact" || intel.outreachPhase === "recovery"
                  ? "border-destructive/45 bg-destructive-container text-destructive"
                  : "border-primary/35 bg-primary/10 text-primary",
              )}
            >
              {intel.outreachPhaseLabel}
            </Badge>
          )}
          {isNonEnglish && (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal text-primary">
              {language} spelling guard
            </Badge>
          )}
        </div>
        {scope === "record" && (
          <Button
            type="button"
            size="sm"
            variant={customMode ? "default" : "outline"}
            aria-pressed={customMode}
            disabled={busy}
            onClick={() => {
              setCustomMode((prev) => {
                const next = !prev;
                if (!next && selectedTasks.length > 1) {
                  setSelectedTasks([selectedTasks[0]!]);
                }
                return next;
              });
            }}
            className="h-8 gap-1.5 rounded-lg px-2.5 text-xs"
          >
            <Check className={cn("size-3.5", !customMode && "opacity-50")} />
            Custom mix
            {customMode && selectedTasks.length > 0 && (
              <span className="ml-0.5 rounded bg-primary-foreground/20 px-1.5 py-0 text-[10px] tabular-nums">
                {selectedTasks.length}
              </span>
            )}
          </Button>
        )}
      </div>

      {/* Group 1: Strategy & Analysis */}
      {insightTasks.length > 0 && (
        <div className="grid gap-1.5">
          {scope === "record" && (
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Deep analysis, battlecard &amp; strategy
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {insightTasks.map((t) => {
              const Icon = TASK_ICONS[t.id];
              const isSelected = selectedTasks.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  role={customMode ? "checkbox" : undefined}
                  aria-checked={customMode ? isSelected : undefined}
                  aria-pressed={!customMode ? isSelected : undefined}
                  disabled={busy}
                  title={t.hint}
                  onClick={() => handlePillClick(t.id)}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors disabled:opacity-50 sm:text-[13px]",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground shadow-sm"
                      : "border-border bg-background text-foreground hover:border-primary/45 hover:bg-primary/5",
                  )}
                >
                  {customMode && isSelected ? (
                    <Check className="size-3.5 shrink-0" aria-hidden />
                  ) : (
                    <Icon
                      className={cn("size-3.5 shrink-0", !isSelected && "text-muted-foreground")}
                      aria-hidden
                    />
                  )}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Group 2: WhatsApp, Introduction & Outreach Drafts */}
      {draftTasks.length > 0 && (
        <div className="grid gap-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            WhatsApp, introduction &amp; outreach drafts
          </p>
          <div className="flex flex-wrap gap-2">
            {draftTasks.map((t) => {
              const Icon = TASK_ICONS[t.id];
              const isSelected = selectedTasks.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  role={customMode ? "checkbox" : undefined}
                  aria-checked={customMode ? isSelected : undefined}
                  aria-pressed={!customMode ? isSelected : undefined}
                  disabled={busy}
                  title={t.hint}
                  onClick={() => handlePillClick(t.id)}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors disabled:opacity-50 sm:text-[13px]",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground shadow-sm"
                      : "border-border bg-background text-foreground hover:border-primary/45 hover:bg-primary/5",
                  )}
                >
                  {customMode && isSelected ? (
                    <Check className="size-3.5 shrink-0" aria-hidden />
                  ) : (
                    <Icon
                      className={cn("size-3.5 shrink-0", !isSelected && "text-primary")}
                      aria-hidden
                    />
                  )}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Inline Custom selection strip (visible only when Custom mix is ON and multiple selected) */}
      {customMode && selectedTasks.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-medium text-muted-foreground tabular-nums">
            Selected ({selectedTasks.length}/{MAX_COMBINED_TASKS}):
          </span>
          {selectedTasks.map((id) => (
            <button
              key={id}
              type="button"
              disabled={busy}
              onClick={() => handlePillClick(id)}
              className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/10 px-2 py-0.5 font-medium text-primary hover:bg-primary/20"
            >
              <span>{taskLabel(id)}</span>
              <X className="size-3" aria-hidden />
            </button>
          ))}
          {selectedTasks.length > 1 && (
            <button
              type="button"
              onClick={() => setSelectedTasks([])}
              className="ml-1 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Clear
            </button>
          )}
        </div>
      )}

      {/* Clean Single Generate Bar (strict on-demand) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground sm:text-[13px]">
            <span>{activeTitle}</span>
            {selectedHasCached && (
              <Badge variant="outline" className="border-success/40 bg-success/10 px-1.5 py-0 text-[10px] font-normal text-success">
                Cached · 0 credits
              </Badge>
            )}
          </div>
          {sanityAdvisory ? (
            <p
              role="status"
              className={cn(
                "mt-0.5 flex items-center gap-1 text-[11px]",
                sanityAdvisory.tone === "destructive" ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {sanityAdvisory.tone === "destructive" ? (
                <ShieldAlert className="size-3 shrink-0" aria-hidden />
              ) : (
                <Info className="size-3 shrink-0 text-primary" aria-hidden />
              )}
              <span>{sanityAdvisory.text}</span>
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {selectedTasks.length > 1
                ? "Combines all selected items into one cohesive playbook (1 AI call)."
                : "Runs only when you click Generate."}
            </p>
          )}
          {promptTextChanged && (
            <p role="status" className="mt-1 flex items-center gap-1 text-[11px] text-foreground/85">
              <AlertTriangle className="size-3 shrink-0 text-warning" aria-hidden />
              <span>
                {!rawUnsavedNote
                  ? "Unsaved shared prompt cleared — your previously saved prompt still applies until you click Save."
                  : unsavedNoteTruncated
                    ? "Unsaved shared prompt edits exceed 8,000 chars — only the first 8,000 chars are sent until saved."
                    : "Unsaved shared prompt edits will be sent with this run alongside saved settings."}
              </span>
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="hero"
            disabled={busy || selectedTasks.length === 0}
            onClick={() => void go(selectedTasks, selectedHasCached && selectedAlreadyShowing)}
            className="h-9 shrink-0 gap-1.5 px-4 text-xs font-semibold sm:text-[13px]"
          >
            {busy && !busyRefine ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : selectedAlreadyShowing && selectedHasCached ? (
              <RefreshCw className="size-3.5" />
            ) : (
              <Sparkles className="size-3.5" />
            )}
            {busy && !busyRefine
              ? "Generating…"
              : canRestoreCached
                ? "Load cached"
                : selectedHasCached
                  ? "Regenerate"
                  : selectedTasks.length > 1
                    ? `Generate playbook (${selectedTasks.length})`
                    : "Generate"}
          </Button>
          {canRestoreCached && !busy && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={selectedTasks.length === 0}
              onClick={() => void go(selectedTasks, true)}
              className="h-8 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="size-3" />
              Regenerate
            </Button>
          )}
        </div>
      </div>

      {/* Collapsible Row 1: Language, Style & Formatting Options */}
      <details className="group overflow-hidden rounded-xl border border-border bg-background/80">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/40 [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <SlidersHorizontal className="size-3.5 shrink-0 text-primary" aria-hidden />
            <span>Language &amp; style options</span>
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal text-muted-foreground">
              {language}
              {scope === "record" && selectedUsesOutreach
                ? ` · ${(CRM_DRAFT_STYLES.find((s) => s.id === style)?.label ?? style).split(" ")[0]}`
                : ""}
            </Badge>
          </span>
          <ChevronDown
            className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0"
            aria-hidden
          />
        </summary>
        <div className="grid gap-3 border-t border-border/70 p-3">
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
              <SimpleSelect
                id={`${uid}-framework`}
                label="Sales lens"
                value={framework}
                onChange={(v) => updatePrefs({ framework: v as CrmSalesFramework })}
                options={CRM_SALES_FRAMEWORKS.map((f) => ({ value: f.id, label: f.label }))}
              />
            )}
            {scope === "record" && selectedUsesOutreach && (
              <>
                <SimpleSelect
                  id={`${uid}-style`}
                  label="Draft style"
                  value={style}
                  onChange={(v) => updatePrefs({ style: v as CrmDraftStyle })}
                  options={CRM_DRAFT_STYLES.map((s) => ({ value: s.id, label: s.label }))}
                />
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
          {scope === "record" && selectedUsesOutreach && (
            <div className="grid gap-2 border-t border-border/60 pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-foreground">
                  Formatting checklist ({effectiveDecorative.length}/{CRM_DECORATIVE_ITEMS.length})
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
                        "flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs",
                        checked ? "border-primary/40 bg-primary/5 text-foreground" : "border-border bg-background text-muted-foreground",
                        locked && "cursor-not-allowed opacity-90",
                      )}
                    >
                      <Checkbox
                        id={cid}
                        checked={checked}
                        disabled={locked}
                        onCheckedChange={() => toggleDecorative(item.id)}
                      />
                      <span className="truncate font-medium">
                        {item.label}
                        {locked ? " (required)" : ""}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </details>

      {/* Collapsible Row 2: Shared prompt & call questions */}
      <CrmCustomPromptInline state={sharedPrompt} />

      {/* Collapsible Row 3: Attributes analysed (matches screenshot) */}
      {hasRecord && (diagQ.isLoading || analysis?.items.length || intel || diagQ.error) ? (
        <details className="group overflow-hidden rounded-xl border border-border bg-background/80">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/40 [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 items-center gap-1.5">
              {diagQ.isLoading && !analysis && !intel ? (
                <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" aria-hidden />
              ) : (
                <ScanSearch className="size-3.5 shrink-0 text-primary" aria-hidden />
              )}
              <span className="truncate">
                {diagQ.isLoading && !analysis && !intel
                  ? "Attributes analysed (loading…)"
                  : diagQ.error
                    ? "Attributes analysed (retry needed)"
                    : `Attributes analysed (${analysis?.items.length ?? 0})${analysis?.recipient.label ? ` · ${analysis.recipient.label}` : ""}`}
              </span>
            </span>
            <ChevronDown
              className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0"
              aria-hidden
            />
          </summary>
          <div className="grid gap-3 border-t border-border/70 p-3 text-xs">
            {diagQ.isLoading && !analysis && !intel ? (
              <p className="text-muted-foreground">Analysing record attributes…</p>
            ) : null}
            {diagQ.error && !intel ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-destructive">
                <span>{errorText(diagQ.error)}</span>
                <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void diagQ.refetch()}>
                  Retry
                </Button>
              </div>
            ) : null}
            {intel && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <Badge variant="secondary">{intel.detectedVertical}</Badge>
                <Badge variant="outline">Priority: {intel.priority} ({intel.priorityScore})</Badge>
                <Badge variant="outline">SLA: {intel.slaStatus.replace("_", " ")}</Badge>
                <Badge variant="outline">Momentum: {intel.momentum}</Badge>
                <Badge variant="outline">Data: {intel.completenessPct}%</Badge>
              </div>
            )}
            {intel?.risks.length ? (
              <ul className="list-disc space-y-0.5 pl-4 text-foreground/90">
                {intel.risks.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            ) : null}
            {analysis && analysis.items.length > 0 && (
              <dl className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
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
        </details>
      ) : null}

      {/* Generating indicator */}
      {busy && !out && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-4 py-5 text-sm text-foreground"
        >
          <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
          <span>Writing {resultTitle.toLowerCase()}…</span>
        </div>
      )}

      {/* Inline error */}
      {genError && !busy && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive"
        >
          <span className="break-words">{genError}</span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 shrink-0 text-xs"
            disabled={retryTasks.length === 0}
            onClick={() => void go(retryTasks, true)}
          >
            Try again
          </Button>
        </div>
      )}

      {/* Generated Text Box — large, high-contrast, clearly readable on every device */}
      {out && (
        <div
          ref={resultRef}
          className={cn(
            "grid min-w-0 gap-3 rounded-2xl border-2 border-border bg-background p-4 shadow-sm sm:p-5",
            busy && "opacity-75 transition-opacity",
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-semibold text-foreground">{resultTitle}</span>
              {fromCache && (
                <Badge variant="outline" className="border-success/40 bg-success/10 px-1.5 py-0 text-[10px] font-normal text-success">
                  Cached
                </Badge>
              )}
              {busy && <Loader2 className="size-3.5 animate-spin text-primary" />}
            </div>
            <div className="flex items-center gap-2">
              {isStructuredPlaybook && (
                <div className="inline-flex rounded-lg border border-border bg-secondary/40 p-0.5 text-xs">
                  <button
                    type="button"
                    aria-pressed={resultView === "preview"}
                    onClick={() => setResultView("preview")}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-medium transition-colors",
                      resultView === "preview"
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Readable
                  </button>
                  <button
                    type="button"
                    aria-pressed={resultView === "edit"}
                    onClick={() => setResultView("edit")}
                    className={cn(
                      "rounded-md px-2.5 py-1 font-medium transition-colors",
                      resultView === "edit"
                        ? "bg-background text-foreground shadow-sm"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    Edit
                  </button>
                </div>
              )}
              <span className="text-xs tabular-nums text-muted-foreground">
                {lengthLabel}
              </span>
            </div>
          </div>

          {viewingDifferentTask && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-1.5 rounded-lg border border-warning/45 bg-warning-container/60 px-3 py-2 text-xs text-foreground"
            >
              <Info className="size-3.5 shrink-0 text-warning" aria-hidden />
              <span>
                Showing draft for <strong>{resultTitle}</strong> — click{" "}
                <strong>{canRestoreCached ? "Load cached" : "Generate"}</strong> above to switch to{" "}
                <strong>{activeTitle}</strong>.
              </span>
            </div>
          )}

          {placeholders.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-warning/45 bg-warning-container/70 px-3 py-2 text-xs text-foreground">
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
              doNotContact={outboundBlocked}
              isDoNotContact={isDoNotContact}
            />
          ) : (
            <Textarea
              aria-label="Generated AI draft"
              rows={Math.min(28, Math.max(8, lineCount + 2))}
              value={out}
              onChange={(e) => {
                setOut(e.target.value);
                setFromCache(false);
              }}
              className="min-h-[220px] w-full resize-y rounded-xl border border-border bg-card p-3.5 text-[15px] leading-7 tracking-[0.005em] text-foreground break-words focus-visible:ring-2 focus-visible:ring-primary sm:min-h-[260px] sm:p-4 sm:text-[15.5px]"
            />
          )}

          {scope === "record" && !isDoNotContact && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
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
                  className="h-7 rounded-full px-2.5 text-xs"
                  onClick={() => void refine(m.id)}
                >
                  {busyRefine === m.id && <Loader2 className="mr-1 size-3 animate-spin" />}
                  {m.label}
                </Button>
              ))}
            </div>
          )}

          {/* Clean minimal action bar */}
          <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="h-9 text-xs font-medium"
              onClick={() => copyTextSafely(out, "Copied", "Could not copy")}
            >
              <Copy className="size-3.5" /> Copy
            </Button>
            {scope === "record" && canEdit && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingNote}
                className="h-9 text-xs font-medium"
                onClick={() => void saveDraftAsNote()}
              >
                {savingNote ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <BookmarkPlus className="size-3.5" />
                )}
                Save note
              </Button>
            )}
            {!outboundBlocked &&
              waDigits &&
              (waSection || (!isStructuredPlaybook && allLastWhatsapp)) &&
              (() => {
                const waBody = waSection ? waSection.body : out;
                const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(waBody)}`;
                if (waUrl.length > MAX_OUTBOUND_URL_LEN) {
                  return (
                    <Button
                      type="button"
                      size="sm"
                      variant={allLastWhatsapp || waSection ? "hero" : "outline"}
                      className="h-9 text-xs font-medium"
                      onClick={() =>
                        toast.warning(
                          "This message is too long for a direct WhatsApp link (over 2,000 characters encoded). Click Copy and paste it into WhatsApp.",
                        )
                      }
                    >
                      <MessageCircle className="size-3.5" /> WhatsApp
                    </Button>
                  );
                }
                return (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      asChild
                      size="sm"
                      variant={allLastWhatsapp || waSection ? "hero" : "outline"}
                      className="h-9 text-xs font-medium"
                    >
                      <a href={waUrl} target="_blank" rel="noopener noreferrer">
                        <MessageCircle className="size-3.5" /> WhatsApp
                      </a>
                    </Button>
                    {scope === "record" && canEdit && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={loggingWa}
                        className="h-9 text-xs font-medium"
                        onClick={() => void sendAndLogWhatsApp(waBody, waUrl)}
                      >
                        {loggingWa ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Check className="size-3.5" />
                        )}
                        Send &amp; log
                      </Button>
                    )}
                  </div>
                );
              })()}
            {!outboundBlocked &&
              recipientEmail?.trim() &&
              (emailSection || singleEmailMode) &&
              (() => {
                const parts = splitEmailDraft(emailSection ? emailSection.body : out);
                const mailUrl = `mailto:${encodeURIComponent(recipientEmail.trim())}?subject=${encodeURIComponent(parts.subject)}&body=${encodeURIComponent(parts.body)}`;
                if (mailUrl.length > MAX_OUTBOUND_URL_LEN) {
                  return (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9 text-xs font-medium"
                      onClick={() =>
                        toast.warning(
                          "This email is too long for a direct email link (over 2,000 characters encoded). Click Copy and paste it into your email app.",
                        )
                      }
                    >
                      <Mail className="size-3.5" /> Email
                    </Button>
                  );
                }
                return (
                  <Button asChild size="sm" variant="outline" className="h-9 text-xs font-medium">
                    <a href={mailUrl}>
                      <Mail className="size-3.5" /> Email
                    </a>
                  </Button>
                );
              })()}
            {!isDoNotContact && dncCheckPending && (waSection || (!isStructuredPlaybook && allLastWhatsapp) || emailSection || singleEmailMode) && (
              <span className="text-[11px] text-muted-foreground">
                {diagQ.error ? "Contact status check failed — retry above before sending" : "Checking contact status…"}
              </span>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              className="ml-auto h-9 text-xs text-muted-foreground hover:text-destructive"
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
