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
  Globe,
  GraduationCap,
  Handshake,
  HelpCircle,
  History,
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
  ThumbsDown,
  ThumbsUp,
  Undo2,
  UserCog,
  Wand2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { SimpleSelect } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { CrmCustomPromptInline, useCrmCustomPrompt } from "./CrmCustomPromptCard";
import {
  DidYouSendItBanner,
  DraftHistorySection,
  LeadTypeInputsSection,
  SavedMixesAndCustomActions,
} from "./AiExtras";
import {
  copyTextSafely,
  MAX_OUTBOUND_URL_LEN,
  PlaybookPreview,
  splitEmailDraft,
} from "./PlaybookPreview";
import { useCrmRefs } from "./useCrmRefs";
import { analyzeCrmRecord, crmAssist } from "@/lib/crm.functions";
import {
  deleteCrmCustomAction,
  deleteCrmSavedMix,
  listCrmCustomActions,
  listCrmSavedMixes,
  listLeadDrafts,
  rateLeadDraft,
  saveCrmCustomAction,
  saveCrmSavedMix,
  saveLeadAiPrefs,
  saveLeadEntityConfirm,
} from "@/lib/crm-leads.functions";
import {
  AI_TABS,
  CRM_AI_HOURLY_LIMIT,
  isConsumerResolvedType,
  isDraftOutOfDate,
  isOrgResolvedType,
  recommendTopActions,
  tabForTaskId,
  type AiTabId,
  type CrmCustomAction,
  type CrmCustomActionKind,
  type CrmSavedMix,
  type LeadAiB2bExtras,
  type LeadAiB2cExtras,
  type LeadDraftEntry,
  type LeadTypeChoice,
  type ResolvedLeadType,
} from "@/lib/crm-lead-assistant";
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
  CRM_MARKETING_INTRO_FORMATS,
  CRM_REFINE_MODES,
  CRM_SALES_FRAMEWORKS,
  CRM_TASKS,
  DEFAULT_CRM_DECORATIVE,
  isRecordOutreachTask,
  MAX_COMBINED_TASKS,
  parsePlaybookSections,
  type CrmDecorativeOption,
  type CrmDraftGoal,
  type CrmDraftLength,
  type CrmDraftStyle,
  type CrmMarketingIntroFormat,
  type CrmRefineMode,
  type CrmSalesFramework,
  type CrmTask,
  type RecordAnalysisPayload,
} from "@/lib/crm-prompts";
import { languageLabel } from "@/lib/language-script";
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
  marketing_intro: Globe,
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
const DIRECT_WA_SAFE_TASKS = new Set<CrmTask>([
  "whatsapp_intro",
  "whatsapp_how_it_works",
  "whatsapp_value",
  "whatsapp_consent",
  "whatsapp",
  "whatsapp_reengage",
  "trust_social_proof",
  "closing_nudge",
  "marketing_intro",
  "proposal",
]);
const DIRECT_EMAIL_SAFE_TASKS = new Set<CrmTask>([
  "email",
  "proposal",
  "marketing_intro",
  "whatsapp_intro",
  "whatsapp_how_it_works",
  "whatsapp_value",
  "whatsapp_consent",
  "whatsapp",
  "whatsapp_reengage",
  "trust_social_proof",
  "closing_nudge",
]);
const WHATSAPP_PRESET: readonly CrmDecorativeOption[] = [
  "emojis",
  "headings",
  "bullets",
  "numbered_steps",
  "line_spacing",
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

type LangId = (typeof REVIEW_LANGUAGES)[number];
type SavedAiPrefs = {
  language: LangId;
  strategyLanguage: LangId;
  style: CrmDraftStyle;
  length: CrmDraftLength;
  goal: CrmDraftGoal;
  framework: CrmSalesFramework;
};

const DEFAULT_AI_PREFS: SavedAiPrefs = {
  language: "English",
  strategyLanguage: "English",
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
          ? (p.language as LangId)
          : "English",
      strategyLanguage:
        typeof p.strategyLanguage === "string" && VALID_LANGS.has(p.strategyLanguage)
          ? (p.strategyLanguage as LangId)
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
    // ignore storage errors
  }
}

function saveDecorative(businessId: string, items: readonly CrmDecorativeOption[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`rgp.crm.decorative.${businessId}`, JSON.stringify(items));
  } catch {
    // ignore storage errors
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
  customActionKind?: CrmCustomActionKind | null;
  analysis?: RecordAnalysisPayload;
  intelligence?: IntelligenceBrief;
  fieldsUsed?: string[];
  recordUpdatedAt?: string;
  draftId?: string;
  isDnc?: boolean;
};

type UndoSnapshot = {
  text: string;
  tasks: CrmTask[];
  customActionName: string | null;
  customActionKind: CrmCustomActionKind | null;
  fieldsUsed: string[];
  draftId: string | null;
  recordUpdatedAt: string;
  isManuallyEdited: boolean;
};

type PendingReplaceAction =
  | { kind: "generate"; tasks: readonly CrmTask[]; force: boolean; customAction?: CrmCustomAction }
  | { kind: "refine"; mode: CrmRefineMode }
  | { kind: "loadDraft"; draft: LeadDraftEntry };

export function AiPanel({
  businessId,
  leadId,
  customerId,
  scope,
  phone,
  recipientEmail,
  hasConsent: _hasConsent,
  linkedCustomerDnc,
  recordUpdatedAt,
  canEdit = false,
  canManage = false,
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
  canManage?: boolean | undefined;
}) {
  const uid = useId();
  const qc = useQueryClient();
  const refs = useCrmRefs(businessId);
  const analyzeFn = useServerFn(analyzeCrmRecord);
  const run = useServerFn(crmAssist);
  const savePrefsFn = useServerFn(saveLeadAiPrefs);
  const saveEntityConfirmFn = useServerFn(saveLeadEntityConfirm);
  const listDraftsFn = useServerFn(listLeadDrafts);
  const rateDraftFn = useServerFn(rateLeadDraft);
  const listMixesFn = useServerFn(listCrmSavedMixes);
  const saveMixFn = useServerFn(saveCrmSavedMix);
  const deleteMixFn = useServerFn(deleteCrmSavedMix);
  const listCustomActionsFn = useServerFn(listCrmCustomActions);
  const saveCustomActionFn = useServerFn(saveCrmCustomAction);
  const deleteCustomActionFn = useServerFn(deleteCrmCustomAction);

  const resultRef = useRef<HTMLDivElement | null>(null);
  const reqIdRef = useRef(0);
  const inFlightKeyRef = useRef<string | null>(null);
  const cacheRef = useRef<Map<string, CachedResult>>(new Map());
  const recordKey = `${businessId}:${leadId ?? ""}:${customerId ?? ""}:${scope}`;
  const recordKeyRef = useRef(recordKey);
  recordKeyRef.current = recordKey;

  const defaultSelected: CrmTask[] = scope === "business" ? ["pipeline"] : ["whatsapp_intro"];
  const [activeTab, setActiveTab] = useState<AiTabId>("message");
  const [selectedTasks, setSelectedTasks] = useState<CrmTask[]>(defaultSelected);
  const [activeCustomAction, setActiveCustomAction] = useState<CrmCustomAction | null>(null);
  const [customMode, setCustomMode] = useState(false);
  const [gentleCheckIn, setGentleCheckIn] = useState(false);
  const [shortSummary, setShortSummary] = useState(false);
  const [marketingIntroFormat, setMarketingIntroFormat] = useState<CrmMarketingIntroFormat>("broad");
  const [customRequestOnce, setCustomRequestOnce] = useState("");
  const [resultView, setResultView] = useState<"preview" | "edit">("preview");
  const [busy, setBusy] = useState(false);
  const [busyRefine, setBusyRefine] = useState<CrmRefineMode | null>(null);
  const [savingNote, setSavingNote] = useState(false);
  const [savingConfirm, setSavingConfirm] = useState(false);
  const [loggingWa, setLoggingWa] = useState(false);
  const [loggingEmail, setLoggingEmail] = useState(false);
  const [pendingWaConfirm, setPendingWaConfirm] = useState<{ body: string } | null>(null);
  const [pendingEmailConfirm, setPendingEmailConfirm] = useState<{ subject: string; body: string } | null>(null);
  const [lastTasks, setLastTasks] = useState<CrmTask[]>([]);
  const [lastCustomActionName, setLastCustomActionName] = useState<string | null>(null);
  const [lastCustomActionKind, setLastCustomActionKind] = useState<CrmCustomActionKind | null>(null);
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<SavedAiPrefs>(() => loadSavedAiPrefs(businessId));
  const { language, strategyLanguage, style, length, goal, framework } = prefs;
  const [decorative, setDecorative] = useState<CrmDecorativeOption[]>(() =>
    loadSavedDecorative(businessId),
  );
  const sharedPrompt = useCrmCustomPrompt(businessId);
  const [out, setOut] = useState("");
  const [isManuallyEdited, setIsManuallyEdited] = useState(false);
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [pendingReplace, setPendingReplace] = useState<PendingReplaceAction | null>(null);
  const [fieldsUsed, setFieldsUsed] = useState<string[]>([]);
  const [draftRecordUpdatedAt, setDraftRecordUpdatedAt] = useState<string>("");
  const [currentDraftId, setCurrentDraftId] = useState<string | null>(null);
  const [currentThumb, setCurrentThumb] = useState<"up" | "down" | null>(null);
  const [remainingQuota, setRemainingQuota] = useState<number | null>(null);
  const [analysisOverride, setAnalysisOverride] = useState<RecordAnalysisPayload | null>(null);
  const [intelOverride, setIntelOverride] = useState<IntelligenceBrief | null>(null);

  // Per-lead B2C/B2B editable overrides (switching type NEVER deletes typed fields!)
  const [leadTypeChoice, setLeadTypeChoice] = useState<LeadTypeChoice>("auto");
  const [b2cInputs, setB2cInputs] = useState<LeadAiB2cExtras>({});
  const [b2bInputs, setB2bInputs] = useState<LeadAiB2bExtras>({});
  const [selectedPhone, setSelectedPhone] = useState<string>("");
  const [excludedCustomKeys, setExcludedCustomKeys] = useState<string[]>([]);
  const [resolvedAmbiguous, setResolvedAmbiguous] = useState<string[]>([]);
  const [loadedPrefsFor, setLoadedPrefsFor] = useState<string>("");

  const recordTarget = leadId ? { leadId } : customerId ? { customerId } : null;
  const recordDraftKey = ["crm-lead-drafts", businessId, leadId ?? customerId ?? null] as const;

  function updatePrefs(patch: Partial<SavedAiPrefs>, persistRecord = false) {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveAiPrefs(businessId, next);
      return next;
    });
    if (persistRecord && recordTarget && canEdit && scope === "record") {
      void savePrefsFn({
        data: {
          businessId,
          ...recordTarget,
          ...(patch.language ? { customerLanguage: patch.language } : {}),
          ...(patch.strategyLanguage ? { strategyLanguage: patch.strategyLanguage } : {}),
        },
      }).catch((e) => toast.error(`Couldn't save language preference: ${errorText(e)}`));
    }
  }

  useEffect(() => {
    reqIdRef.current += 1;
    inFlightKeyRef.current = null;
    setBusy(false);
    setBusyRefine(null);
    setSavingNote(false);
    setPendingWaConfirm(null);
    setPendingEmailConfirm(null);
    setOut("");
    setIsManuallyEdited(false);
    setUndoStack([]);
    setPendingReplace(null);
    setFieldsUsed([]);
    setDraftRecordUpdatedAt("");
    setCurrentDraftId(null);
    setCurrentThumb(null);
    setLastTasks([]);
    setLastCustomActionName(null);
    setLastCustomActionKind(null);
    setDraftNotice(null);
    setQuotaError(null);
    setFromCache(false);
    setGenError(null);
    setActiveTab("message");
    setSelectedTasks(scope === "business" ? ["pipeline"] : ["whatsapp_intro"]);
    setActiveCustomAction(null);
    setCustomMode(false);
    setGentleCheckIn(false);
    setShortSummary(false);
    setMarketingIntroFormat("broad");
    setCustomRequestOnce("");
    setResultView("preview");
    setAnalysisOverride(null);
    setIntelOverride(null);
    setLoadedPrefsFor("");
  }, [businessId, leadId, customerId, scope]);

  useEffect(() => {
    cacheRef.current.clear();
    setDecorative(loadSavedDecorative(businessId));
    setPrefs(loadSavedAiPrefs(businessId));
  }, [businessId]);

  const isCallOnly =
    !activeCustomAction &&
    selectedTasks.length > 0 &&
    selectedTasks.every(
      (t) => t === "call_script" || t === "call_conversation_script" || t === "sales_coaching",
    );
  const effectiveDecorative = isCallOnly
    ? decorative.filter((d) => d === "opt_out_line")
    : decorative;

  function updateDecorative(next: CrmDecorativeOption[]) {
    setDecorative(next);
    saveDecorative(businessId, next);
  }

  function toggleDecorative(id: CrmDecorativeOption) {
    const next = decorative.includes(id)
      ? decorative.filter((x) => x !== id)
      : [...decorative, id];
    updateDecorative(next);
  }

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

  const savedMixesQ = useQuery({
    queryKey: ["crm-saved-mixes", businessId],
    enabled: scope === "record",
    staleTime: 60_000,
    queryFn: () => listMixesFn({ data: { businessId } }),
  });

  const customActionsQ = useQuery({
    queryKey: ["crm-custom-actions", businessId],
    enabled: scope === "record",
    staleTime: 60_000,
    queryFn: () => listCustomActionsFn({ data: { businessId } }),
  });

  const draftsQ = useQuery({
    queryKey: recordDraftKey,
    enabled: scope === "record" && Boolean(recordTarget),
    staleTime: 30_000,
    queryFn: () => listDraftsFn({ data: { businessId, ...recordTarget! } }),
  });

  // Hydrate per-lead saved prefs & B2C/B2B pre-filled defaults ONCE per record load.
  useEffect(() => {
    if (!diagQ.data || loadedPrefsFor === recordKey) return;
    setLoadedPrefsFor(recordKey);
    const p = diagQ.data.aiPrefs ?? {};
    setLeadTypeChoice(p.leadTypeOverride ?? "auto");
    setB2cInputs(diagQ.data.b2cDefaults ?? {});
    setB2bInputs(diagQ.data.b2bDefaults ?? {});
    setSelectedPhone(p.selectedPhone ?? "");
    setExcludedCustomKeys(p.excludedCustomKeys ?? []);
    setResolvedAmbiguous(p.resolvedAmbiguousFields ?? []);
    if (diagQ.data.quota) {
      setRemainingQuota(diagQ.data.quota.remaining);
      setQuotaError(null);
    } else {
      setRemainingQuota(null);
      setQuotaError(diagQ.data.quotaError ?? null);
    }
    const savedBizPrefs = loadSavedAiPrefs(businessId);
    setPrefs((prev) => ({
      ...prev,
      language:
        p.customerLanguage && VALID_LANGS.has(p.customerLanguage)
          ? (p.customerLanguage as LangId)
          : savedBizPrefs.language,
      strategyLanguage:
        p.strategyLanguage && VALID_LANGS.has(p.strategyLanguage)
          ? (p.strategyLanguage as LangId)
          : savedBizPrefs.strategyLanguage,
    }));
  }, [diagQ.data, loadedPrefsFor, recordKey]);

  const intel = intelOverride ?? diagQ.data?.intelligence ?? null;
  const analysis = analysisOverride ?? diagQ.data?.analysis ?? null;
  const effectiveUpdatedAt = recordUpdatedAt || diagQ.data?.recordUpdatedAt || "";
  const isDoNotContact =
    Boolean(linkedCustomerDnc) ||
    Boolean(diagQ.data?.isDnc) ||
    intel?.outreachPhase === "do_not_contact";
  const dncCheckPending = scope === "record" && (diagQ.isLoading || Boolean(diagQ.error));

  const resolvedLeadType: ResolvedLeadType =
    leadTypeChoice !== "auto"
      ? leadTypeChoice
      : diagQ.data?.resolvedLeadType ?? "unclear";
  const leadTypeConfirmed =
    leadTypeChoice !== "auto" || Boolean(diagQ.data?.leadTypeConfirmed);
  const selectablePhones = diagQ.data?.selectablePhones ?? [];
  const activePhone = selectedPhone || phone || selectablePhones[0]?.number || "";
  const waDigits = activePhone ? formatPhoneForWhatsApp(activePhone, refs.data?.country) : "";
  const ambiguousFlags = useMemo(
    () =>
      (diagQ.data?.ambiguousFlags ?? []).filter(
        (f) => !resolvedAmbiguous.includes(f.field.toLowerCase()),
      ),
    [diagQ.data?.ambiguousFlags, resolvedAmbiguous],
  );
  const removableCustomKeys = diagQ.data?.removableCustomFields ?? [];

  const sortedLastKey = [...lastTasks].sort().join(",");
  const isStrategySelection =
    !activeCustomAction &&
    selectedTasks.length === 1 &&
    (tabForTaskId(selectedTasks[0]!) === "plan" || tabForTaskId(selectedTasks[0]!) === "analyse");
  const activeLanguage = isStrategySelection ? strategyLanguage : language;
  const isNonEnglish = activeLanguage !== "English" && activeLanguage !== "Indian English";

  const recommendations = useMemo(() => {
    if (scope !== "record" || isDoNotContact) return [];
    const feedbackValue = analysis?.items.find((i) => i.label === "Feedback")?.value ?? "";
    const avgMatchRaw = /avg\s+([\d.]+)\s*\/\s*5/i.exec(feedbackValue)?.[1];
    const parsedAvg = avgMatchRaw ? Number(avgMatchRaw) : NaN;
    const avgRating = Number.isFinite(parsedAvg) ? parsedAvg : null;
    return recommendTopActions({
      stage: analysis?.items.find((i) => i.label === "Pipeline stage")?.value.split(" · ")[0],
      outreachPhase: intel?.outreachPhase,
      overdueFollowUps: intel?.risks.some((r) => r.includes("overdue")) ? 1 : 0,
      hasSentQuote: intel?.outreachPhase === "quote_followup",
      isQuiet: intel?.momentum === "silent",
      avgRating,
      isDnc: isDoNotContact,
      kind: leadId ? "lead" : "customer",
    });
  }, [scope, isDoNotContact, intel, analysis, leadId]);

  function buildCacheKey(tasks: readonly CrmTask[], customAct?: CrmCustomAction | null): string {
    const usesOutreach = !customAct && tasks.some((t) => isRecordOutreachTask(t));
    const usesCall =
      customAct?.kind === "call" ||
      tasks.includes("call_script") ||
      tasks.includes("call_conversation_script");
    return JSON.stringify([
      businessId,
      leadId ?? "",
      customerId ?? "",
      effectiveUpdatedAt,
      isDoNotContact ? "dnc" : "",
      leadTypeChoice,
      selectedPhone,
      [...excludedCustomKeys].sort().join(","),
      [...resolvedAmbiguous].sort().join(","),
      JSON.stringify(b2cInputs),
      JSON.stringify(b2bInputs),
      customAct?.id ?? "",
      gentleCheckIn ? "g" : "",
      shortSummary ? "s" : "",
      tasks.includes("marketing_intro") ? marketingIntroFormat : "",
      customRequestOnce.trim(),
      [...tasks].sort().join(","),
      language,
      strategyLanguage,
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

  function pushUndoSnapshot() {
    if (!out) return;
    setUndoStack((prev) => [
      {
        text: out,
        tasks: [...lastTasks],
        customActionName: lastCustomActionName,
        customActionKind: lastCustomActionKind,
        fieldsUsed: [...fieldsUsed],
        draftId: currentDraftId,
        recordUpdatedAt: draftRecordUpdatedAt,
        isManuallyEdited,
      },
      ...prev.slice(0, 9),
    ]);
  }

  function handleUndo() {
    const [top, ...rest] = undoStack;
    if (!top) return;
    setOut(top.text);
    setLastTasks(top.tasks);
    setLastCustomActionName(top.customActionName);
    setLastCustomActionKind(top.customActionKind);
    setFieldsUsed(top.fieldsUsed);
    setCurrentDraftId(top.draftId);
    setDraftRecordUpdatedAt(top.recordUpdatedAt);
    setIsManuallyEdited(top.isManuallyEdited);
    setUndoStack(rest);
    setFromCache(false);
    toast.info("Restored previous draft.");
  }

  function handlePillClick(task: CrmTask, switchTab = false) {
    if (scope === "business") return;
    setGenError(null);
    setActiveCustomAction(null);
    if (switchTab) setActiveTab(tabForTaskId(task));
    if (!customMode) {
      setSelectedTasks([task]);
      setActiveTab(tabForTaskId(task));
      // B.2: Keep manual edits when switching actions — never auto-replace edited text!
      if (!isManuallyEdited) {
        const cached = cacheRef.current.get(buildCacheKey([task]));
        if (cached) {
          setLastTasks([...cached.tasks]);
          setLastCustomActionName(null);
          setLastCustomActionKind(null);
          setOut(cached.text);
          setFieldsUsed(cached.fieldsUsed ?? []);
          setDraftRecordUpdatedAt(cached.recordUpdatedAt ?? "");
          setCurrentDraftId(cached.draftId ?? null);
          setResultView(/^##\s+/m.test(cached.text) ? "preview" : "edit");
          setFromCache(true);
        }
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

  function requestGenerate(
    tasksToRun: readonly CrmTask[],
    forceRegenerate = false,
    customAct?: CrmCustomAction,
  ) {
    if (isManuallyEdited && out.trim()) {
      setPendingReplace({
        kind: "generate",
        tasks: tasksToRun,
        force: forceRegenerate,
        ...(customAct ? { customAction: customAct } : {}),
      });
      return;
    }
    void go(tasksToRun, forceRegenerate, customAct);
  }

  function requestRefine(mode: CrmRefineMode) {
    if (isManuallyEdited && out.trim()) {
      setPendingReplace({ kind: "refine", mode });
      return;
    }
    void refine(mode);
  }

  function requestLoadDraft(draft: LeadDraftEntry) {
    if (isManuallyEdited && out.trim()) {
      setPendingReplace({ kind: "loadDraft", draft });
      return;
    }
    applyLoadedDraft(draft);
  }

  function applyLoadedDraft(draft: LeadDraftEntry) {
    pushUndoSnapshot();
    const matchedAction = draft.customActionId
      ? customActionsQ.data?.find((a) => a.id === draft.customActionId)
      : undefined;
    setOut(draft.text);
    setLastTasks(draft.tasks as CrmTask[]);
    setLastCustomActionName(draft.customActionName ?? null);
    setLastCustomActionKind(matchedAction?.kind ?? null);
    setDraftNotice(null);
    setFieldsUsed(draft.fieldsUsed ?? []);
    setDraftRecordUpdatedAt(draft.recordUpdatedAt ?? "");
    setCurrentDraftId(draft.id);
    setCurrentThumb(draft.thumb ?? null);
    setIsManuallyEdited(false);
    setFromCache(false);
    setResultView(/^##\s+/m.test(draft.text) ? "preview" : "edit");
    requestAnimationFrame(() =>
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
    );
  }

  async function go(
    tasksToRun: readonly CrmTask[],
    forceRegenerate = false,
    customAct?: CrmCustomAction,
  ) {
    const useCustom = customAct ?? activeCustomAction;
    if (!useCustom && !tasksToRun.length) {
      toast.error("Select at least one option first.");
      return;
    }
    const cacheKey = buildCacheKey(tasksToRun, useCustom);
    if (!forceRegenerate) {
      const cached = cacheRef.current.get(cacheKey);
      if (cached) {
        pushUndoSnapshot();
        setLastTasks([...cached.tasks]);
        setLastCustomActionName(useCustom?.name ?? null);
        setLastCustomActionKind(useCustom?.kind ?? cached.customActionKind ?? null);
        setOut(cached.text);
        setFieldsUsed(cached.fieldsUsed ?? []);
        setDraftRecordUpdatedAt(cached.recordUpdatedAt ?? "");
        setCurrentDraftId(cached.draftId ?? null);
        setIsManuallyEdited(false);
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
    setGenError(null);
    const primaryTask = tasksToRun[0] ?? ("whatsapp_intro" as CrmTask);
    const recordList =
      scope === "record" && !useCustom
        ? (tasksToRun.filter((t): t is RecordTask => t !== "pipeline") as RecordTask[])
        : undefined;
    try {
      const r = await run({
        data: {
          businessId,
          task: primaryTask,
          ...(recordList && recordList.length > 0 ? { selectedTasks: recordList } : {}),
          ...(useCustom ? { customActionId: useCustom.id } : {}),
          language,
          strategyLanguage,
          leadTypeOverride: leadTypeChoice,
          ...(selectedPhone ? { selectedPhone } : {}),
          ...(excludedCustomKeys.length ? { excludedCustomKeys } : {}),
          ...(isConsumerResolvedType(resolvedLeadType) ? { b2cExtras: b2cInputs } : {}),
          ...(isOrgResolvedType(resolvedLeadType) ? { b2bExtras: b2bInputs } : {}),
          ...(customRequestOnce.trim() ? { customRequestOnce: customRequestOnce.trim() } : {}),
          ...(gentleCheckIn ? { gentleCheckIn: true } : {}),
          ...(shortSummary ? { shortSummary: true } : {}),
          ...(tasksToRun.includes("marketing_intro") ? { marketingIntroFormat } : {}),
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
      pushUndoSnapshot();
      setLastTasks(useCustom ? [primaryTask] : [...tasksToRun]);
      setLastCustomActionName(useCustom?.name ?? null);
      setLastCustomActionKind(useCustom?.kind ?? null);
      setOut(r.text);
      setFieldsUsed(r.fieldsUsed ?? []);
      setDraftRecordUpdatedAt(r.recordUpdatedAt ?? effectiveUpdatedAt);
      setCurrentDraftId(r.draftSaved === false ? null : (r.draftId ?? null));
      setCurrentThumb(null);
      setIsManuallyEdited(false);
      setFromCache(false);
      if (r.viewAsReadOnly) {
        setDraftNotice("View-As is active — draft was not saved to record history or logged.");
      } else if (r.draftSaved === false && r.draftError) {
        setDraftNotice(`Draft wasn't saved to history: ${r.draftError}`);
        toast.warning(`Draft generated, but couldn't save to history: ${r.draftError}`);
      } else {
        setDraftNotice(null);
      }
      if (typeof r.remainingQuota === "number") {
        setRemainingQuota(r.remainingQuota);
        setQuotaError(null);
      } else if (r.quotaError) {
        setQuotaError(r.quotaError);
      }
      setResultView(/^##\s+/m.test(r.text) ? "preview" : "edit");
      if (r.analysis) setAnalysisOverride(r.analysis);
      if (r.intelligence) setIntelOverride(r.intelligence);
      cacheRef.current.set(cacheKey, {
        text: r.text,
        tasks: useCustom ? [primaryTask] : [...tasksToRun],
        customActionKind: useCustom?.kind ?? null,
        ...(r.analysis ? { analysis: r.analysis } : {}),
        ...(r.intelligence ? { intelligence: r.intelligence } : {}),
        ...(r.fieldsUsed ? { fieldsUsed: r.fieldsUsed } : {}),
        ...(r.recordUpdatedAt ? { recordUpdatedAt: r.recordUpdatedAt } : {}),
        ...(r.draftSaved !== false && r.draftId ? { draftId: r.draftId } : {}),
        ...(r.isDnc !== undefined ? { isDnc: r.isDnc } : {}),
      });
      if (recordTarget) {
        void qc.invalidateQueries({ queryKey: recordDraftKey });
      }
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
          ...(activeCustomAction && lastCustomActionName === activeCustomAction.name
            ? { customActionId: activeCustomAction.id }
            : {}),
          language,
          strategyLanguage,
          leadTypeOverride: leadTypeChoice,
          ...(selectedPhone ? { selectedPhone } : {}),
          ...(excludedCustomKeys.length ? { excludedCustomKeys } : {}),
          ...(isConsumerResolvedType(resolvedLeadType) ? { b2cExtras: b2cInputs } : {}),
          ...(isOrgResolvedType(resolvedLeadType) ? { b2bExtras: b2bInputs } : {}),
          ...(gentleCheckIn ? { gentleCheckIn: true } : {}),
          ...(shortSummary ? { shortSummary: true } : {}),
          ...(lastTasks.includes("marketing_intro") ? { marketingIntroFormat } : {}),
          ...(customRequestOnce.trim() ? { customRequestOnce: customRequestOnce.trim() } : {}),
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
      pushUndoSnapshot();
      setOut(r.text);
      setFieldsUsed(r.fieldsUsed ?? fieldsUsed);
      setDraftRecordUpdatedAt(r.recordUpdatedAt ?? effectiveUpdatedAt);
      setCurrentDraftId(r.draftSaved === false ? null : (r.draftId ?? null));
      setCurrentThumb(null);
      setIsManuallyEdited(false);
      if (r.viewAsReadOnly) {
        setDraftNotice("View-As is active — draft was not saved to record history or logged.");
      } else if (r.draftSaved === false && r.draftError) {
        setDraftNotice(`Draft wasn't saved to history: ${r.draftError}`);
        toast.warning(`Draft generated, but couldn't save to history: ${r.draftError}`);
      } else {
        setDraftNotice(null);
      }
      if (typeof r.remainingQuota === "number") {
        setRemainingQuota(r.remainingQuota);
        setQuotaError(null);
      } else if (r.quotaError) {
        setQuotaError(r.quotaError);
      }
      setResultView(/^##\s+/m.test(r.text) ? "preview" : "edit");
      if (r.analysis) setAnalysisOverride(r.analysis);
      if (r.intelligence) setIntelOverride(r.intelligence);
      if (recordTarget) {
        void qc.invalidateQueries({ queryKey: recordDraftKey });
      }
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

  function handleOpenWhatsApp(waBody: string, waUrl: string) {
    if (!waDigits) return;
    window.open(waUrl, "_blank", "noopener,noreferrer");
    // B.1: Never log WhatsApp as sent on click — ask "Did you send it?" first!
    if (leadId || customerId) {
      setPendingWaConfirm({ body: waBody });
    }
  }

  function handleOpenEmail(subject: string, body: string, mailUrl: string) {
    if (!recipientEmail?.trim()) return;
    const link = document.createElement("a");
    link.href = mailUrl;
    document.body.appendChild(link);
    link.click();
    link.remove();
    if (leadId || customerId) {
      setPendingEmailConfirm({ subject, body });
    }
  }

  async function confirmEmailSent() {
    if (!pendingEmailConfirm || loggingEmail) return;
    setLoggingEmail(true);
    try {
      const combined = pendingEmailConfirm.subject.trim()
        ? `Subject: ${pendingEmailConfirm.subject.trim()}\n\n${pendingEmailConfirm.body.trim()}`
        : pendingEmailConfirm.body.trim();
      const codePoints = Array.from(combined);
      const summary =
        codePoints.length > 1960
          ? `${codePoints.slice(0, 1960).join("")}\n… [trimmed]`
          : combined;
      const { error } = await supabase.from("crm_activities").insert({
        business_id: businessId,
        lead_id: leadId ?? null,
        customer_id: customerId ?? null,
        kind: "email",
        summary,
        outcome: "Sent via Email (confirmed by user)",
        done_at: new Date().toISOString(),
      });
      if (error) {
        toast.error(`Couldn't log email activity: ${error.message}`);
        return;
      }
      setPendingEmailConfirm(null);
      void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-ai-diag", businessId] });
      toast.success("Logged email.");
    } finally {
      setLoggingEmail(false);
    }
  }

  async function confirmWhatsAppSent() {
    if (!pendingWaConfirm || loggingWa) return;
    setLoggingWa(true);
    try {
      const codePoints = Array.from(pendingWaConfirm.body.trim());
      const summary =
        codePoints.length > 1960
          ? `${codePoints.slice(0, 1960).join("")}\n… [trimmed]`
          : pendingWaConfirm.body.trim();
      const { error } = await supabase.from("crm_activities").insert({
        business_id: businessId,
        lead_id: leadId ?? null,
        customer_id: customerId ?? null,
        kind: "whatsapp",
        summary,
        outcome: "Sent via WhatsApp (confirmed by user)",
        done_at: new Date().toISOString(),
      });
      if (error) {
        toast.error(`Couldn't log WhatsApp activity: ${error.message}`);
        return;
      }
      setPendingWaConfirm(null);
      void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-ai-diag", businessId] });
      toast.success("Logged WhatsApp message.");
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
        lastCustomActionName ??
        (lastTasks.length > 1
          ? `Custom Playbook (${lastTasks.length}): ${lastTasks.map((t) => taskLabel(t)).join(", ")}`
          : taskLabel(lastTasks[0] ?? "whatsapp_intro"));
      const rawNote = `[AI Draft · ${title} · ${languageLabel(activeLanguage)}]\n${out.trim()}`;
      const codePoints = Array.from(rawNote);
      const truncated = codePoints.length > 2000;
      const summary = truncated
        ? `${codePoints.slice(0, 1960).join("").trim()}\n… [trimmed to 2,000 chars]`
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
      toast.success(
        truncated
          ? "Saved trimmed note (2,000 char CRM limit) — use Copy for the full text."
          : "Saved draft to CRM history",
      );
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      if (recordKeyRef.current === reqRecordKey) setSavingNote(false);
    }
  }

  async function handleSaveEntityToCrm() {
    if (!recordTarget || !canEdit || savingConfirm) return;
    setSavingConfirm(true);
    try {
      await saveEntityConfirmFn({
        data: {
          businessId,
          ...recordTarget,
          ...(b2bInputs.businessName !== undefined ? { businessName: b2bInputs.businessName } : {}),
          ...(b2bInputs.category !== undefined ? { businessCategory: b2bInputs.category } : {}),
          ...(b2bInputs.contactPerson !== undefined ? { contactPerson: b2bInputs.contactPerson } : {}),
          ...(b2cInputs.need !== undefined ? { interest: b2cInputs.need } : {}),
          ...(b2cInputs.preferredTime !== undefined ? { preferredTime: b2cInputs.preferredTime } : {}),
          ...(isConsumerResolvedType(resolvedLeadType) ? { b2cExtras: b2cInputs } : {}),
          ...(isOrgResolvedType(resolvedLeadType) ? { b2bExtras: b2bInputs } : {}),
        },
      });
      void qc.invalidateQueries({ queryKey: leadId ? ["leads", businessId] : ["customers", businessId] });
      void qc.invalidateQueries({ queryKey: ["crm-ai-diag", businessId, leadId ?? null, customerId ?? null] });
      toast.success("Saved confirmed fields to CRM.");
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setSavingConfirm(false);
    }
  }

  async function handleRateDraft(draftId: string, thumb: "up" | "down" | null) {
    if (!recordTarget || !canEdit) return;
    try {
      await rateDraftFn({ data: { businessId, ...recordTarget, draftId, thumb } });
      if (currentDraftId === draftId) setCurrentThumb(thumb);
      void qc.invalidateQueries({ queryKey: recordDraftKey });
    } catch (e) {
      toast.error(errorText(e));
    }
  }

  const playbookSections = useMemo(() => parsePlaybookSections(out), [out]);
  const isStructuredPlaybook = playbookSections.length > 0;
  const waSection = playbookSections.find((s) => s.kind === "whatsapp");
  const emailSection = playbookSections.find((s) => s.kind === "email");
  const canDirectWaFromOut =
    !isStructuredPlaybook &&
    ((lastCustomActionName !== null && lastCustomActionKind === "message") ||
      (!lastCustomActionName &&
        lastTasks.length === 1 &&
        DIRECT_WA_SAFE_TASKS.has(lastTasks[0]!)));
  const canDirectEmailFromOut =
    !isStructuredPlaybook &&
    ((lastCustomActionName !== null && lastCustomActionKind === "message") ||
      (!lastCustomActionName &&
        lastTasks.length === 1 &&
        DIRECT_EMAIL_SAFE_TASKS.has(lastTasks[0]!)));
  const selectedUsesOutreach =
    activeCustomAction
      ? activeCustomAction.kind === "message" || activeCustomAction.kind === "call"
      : selectedTasks.some((t) => isRecordOutreachTask(t));
  const placeholders = useMemo(() => (out ? extractDraftPlaceholders(out) : []), [out]);
  const hasPlaceholders = placeholders.length > 0;
  const outboundBlocked = isDoNotContact || dncCheckPending || hasPlaceholders;
  const draftOutOfDate = isDraftOutOfDate(draftRecordUpdatedAt, effectiveUpdatedAt);

  const selectedKeySorted = [...selectedTasks].sort().join(",");
  const selectedCacheKey = activeCustomAction
    ? buildCacheKey([], activeCustomAction)
    : selectedTasks.length
      ? buildCacheKey(selectedTasks)
      : "";
  const selectedHasCached = Boolean(selectedCacheKey && cacheRef.current.has(selectedCacheKey));
  const selectedAlreadyShowing = Boolean(
    out &&
      ((activeCustomAction && lastCustomActionName === activeCustomAction.name) ||
        (!activeCustomAction &&
          !lastCustomActionName &&
          selectedTasks.length > 0 &&
          lastTasks.length > 0 &&
          selectedKeySorted === sortedLastKey)),
  );
  const canRestoreCached = selectedHasCached && !selectedAlreadyShowing && !isManuallyEdited;
  const viewingDifferentTask = Boolean(
    out &&
      !activeCustomAction &&
      lastTasks.length > 0 &&
      selectedTasks.length > 0 &&
      selectedKeySorted !== sortedLastKey,
  );
  const retryTasks = lastTasks.length > 0 ? lastTasks : selectedTasks;
  const activeTitle = activeCustomAction
    ? activeCustomAction.name
    : selectedTasks.length > 1
      ? `Custom mix (${selectedTasks.length})`
      : selectedTasks.length === 1
        ? taskLabel(selectedTasks[0]!)
        : "AI Assistant";
  const resultTitle =
    lastCustomActionName ??
    (lastTasks.length > 1
      ? `Custom playbook (${lastTasks.length})`
      : lastTasks.length === 1
        ? taskLabel(lastTasks[0]!)
        : activeTitle);

  const customActions = customActionsQ.data ?? [];
  const savedMixes = savedMixesQ.data ?? [];
  const draftHistory = draftsQ.data?.drafts ?? [];
  const missingCount = intel?.missingFields.length ?? 0;
  const lengthLabel = useMemo(() => formatDraftLength(out), [out]);
  const lineCount = out.split("\n").length;

  // Keep Pipeline AI Insights (scope === "business") clean & unchanged.
  if (scope === "business") {
    return (
      <div className="grid min-w-0 gap-3.5 rounded-xl border border-dashed border-border bg-card/50 p-3.5 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Sparkles className="size-4 shrink-0 text-primary" aria-hidden />
            <span className="text-sm font-semibold text-foreground">Pipeline AI Insights</span>
            <span className="text-xs text-muted-foreground">— drafts only, check before using</span>
            {isNonEnglish && (
              <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal text-primary">
                Check spelling before sending
              </Badge>
            )}
          </div>
          {remainingQuota !== null && (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] tabular-nums text-muted-foreground">
              {remainingQuota}/{CRM_AI_HOURLY_LIMIT} left
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-foreground sm:text-[13px]">Pipeline insights</p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Runs only when you click Generate.</p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="hero"
            disabled={busy}
            onClick={() => void go(["pipeline"], true)}
            className="min-h-9 shrink-0 gap-1.5 px-4 text-xs font-semibold"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
            {busy ? "Generating…" : "Generate"}
          </Button>
        </div>
        <details className="group overflow-hidden rounded-xl border border-border bg-background/80">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/40 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-1.5">
              <SlidersHorizontal className="size-3.5 text-primary" aria-hidden />
              Language ({languageLabel(language)})
            </span>
            <ChevronDown className="size-3.5 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0" />
          </summary>
          <div className="border-t border-border/70 p-3 sm:max-w-xs">
            <SimpleSelect
              id={`${uid}-biz-lang`}
              label="Language"
              value={language}
              onChange={(v) => updatePrefs({ language: v as LangId })}
              options={REVIEW_LANGUAGES.map((l) => ({ value: l, label: languageLabel(l) }))}
            />
          </div>
        </details>
        <CrmCustomPromptInline state={sharedPrompt} />
        {genError && !busy && (
          <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive">
            {genError}
          </div>
        )}
        {out && (
          <div ref={resultRef} className="grid gap-2 rounded-2xl border-2 border-border bg-background p-4">
            <Textarea
              aria-label="Pipeline AI insights output"
              rows={Math.min(24, Math.max(8, lineCount + 2))}
              value={out}
              onChange={(e) => setOut(e.target.value)}
              className="min-h-[200px] w-full resize-y text-sm leading-6"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" size="sm" variant="secondary" onClick={() => copyTextSafely(out, "Copied", "Could not copy")}>
                <Copy className="size-3.5" /> Copy
              </Button>
              <Button type="button" size="sm" variant="ghost" className="ml-auto text-muted-foreground" onClick={() => setOut("")}>
                <X className="size-3.5" /> Clear
              </Button>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="grid min-w-0 gap-3.5 rounded-xl border border-dashed border-border bg-card/50 p-3.5 sm:p-4">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Sparkles className="size-4 shrink-0 text-primary" aria-hidden />
          <span className="text-sm font-semibold text-foreground">AI assistant</span>
          <span className="text-xs text-muted-foreground">— drafts only, check before using</span>
          {intel?.outreachPhaseLabel && (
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
          {resolvedLeadType === "unclear" && hasRecord && (
            <Badge variant="outline" className="border-warning/50 bg-warning-container/60 px-1.5 py-0 text-[10px] text-foreground">
              Lead type not confirmed
            </Badge>
          )}
          {isNonEnglish && (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal text-primary">
              Check spelling before sending
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {remainingQuota !== null ? (
            <Badge
              variant="outline"
              className="px-2 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground"
              title="Hourly CRM AI requests remaining for your user account"
            >
              {remainingQuota}/{CRM_AI_HOURLY_LIMIT} left
            </Badge>
          ) : quotaError ? (
            <Badge
              variant="outline"
              className="border-warning/50 px-2 py-0.5 text-[10px] font-medium text-foreground"
              title={quotaError}
            >
              Quota unavailable
            </Badge>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant={customMode ? "default" : "outline"}
            aria-pressed={customMode}
            disabled={busy}
            onClick={() => {
              setActiveCustomAction(null);
              setCustomMode((prev) => {
                const next = !prev;
                if (!next && selectedTasks.length > 0) {
                  const first = selectedTasks[0]!;
                  if (selectedTasks.length > 1) setSelectedTasks([first]);
                  setActiveTab(tabForTaskId(first));
                }
                return next;
              });
            }}
            className="min-h-8 gap-1.5 rounded-lg px-2.5 text-xs"
          >
            <Check className={cn("size-3.5", !customMode && "opacity-50")} />
            Custom mix
            {customMode && selectedTasks.length > 0 && (
              <span className="ml-0.5 rounded bg-primary-foreground/20 px-1.5 py-0 text-[10px] tabular-nums">
                {selectedTasks.length}
              </span>
            )}
          </Button>
        </div>
      </div>

      {/* E.1: Top row — 3 recommended actions (none for Do Not Contact); deduped from tab rows below */}
      {recommendations.length > 0 && (
        <div className="grid gap-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Recommended
          </p>
          <div className="flex flex-wrap gap-2">
            {recommendations.map((recId) => {
              const id = recId as CrmTask;
              const Icon = TASK_ICONS[id] ?? Sparkles;
              const isSelected = !activeCustomAction && selectedTasks.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  disabled={busy}
                  aria-pressed={isSelected}
                  onClick={() => handlePillClick(id, true)}
                  className={cn(
                    "inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition-colors disabled:opacity-50",
                    isSelected
                      ? "border-primary bg-primary text-primary-foreground shadow-sm"
                      : "border-primary/35 bg-primary/5 text-foreground hover:bg-primary/10",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden />
                  <span>{taskLabel(id)}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* E.2: Four clean tabs with cross-tab Custom mix (no duplicates with Recommended above) */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as AiTabId)} className="min-w-0">
        <TabsList className="inline-flex h-auto w-full max-w-full justify-start overflow-x-auto sm:w-auto">
          {AI_TABS.map((tab) => {
            const countInTab = activeCustomAction
              ? activeCustomAction.kind === tab.id ? 1 : 0
              : tab.tasks.filter((t) => selectedTasks.includes(t.id as CrmTask)).length;
            return (
              <TabsTrigger key={tab.id} value={tab.id} className="gap-1.5 text-xs">
                <span>{tab.label}</span>
                {customMode && countInTab > 0 ? (
                  <span className="rounded bg-primary/15 px-1 text-[10px] font-semibold tabular-nums text-primary">
                    {countInTab}
                  </span>
                ) : !customMode && countInTab > 0 && activeTab !== tab.id ? (
                  <span className="size-1.5 rounded-full bg-primary" aria-label="Has selected action" />
                ) : null}
              </TabsTrigger>
            );
          })}
        </TabsList>

        {AI_TABS.map((tab) => {
          const visibleTasks = tab.tasks;
          const tabCustomActions = customActions.filter((a) => a.kind === tab.id);
          return (
            <TabsContent key={tab.id} value={tab.id} className="mt-2.5">
              <div className="flex flex-wrap gap-2">
                {visibleTasks.map((t) => {
                  const taskId = t.id as CrmTask;
                  const Icon = TASK_ICONS[taskId] ?? Sparkles;
                  const isSelected = !activeCustomAction && selectedTasks.includes(taskId);
                  return (
                    <button
                      key={taskId}
                      type="button"
                      role={customMode ? "checkbox" : undefined}
                      aria-checked={customMode ? isSelected : undefined}
                      aria-pressed={!customMode ? isSelected : undefined}
                      disabled={busy}
                      title={t.hint}
                      onClick={() => handlePillClick(taskId)}
                      className={cn(
                        "inline-flex min-h-9 h-auto items-center gap-1.5 rounded-xl border px-3 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                        isSelected
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : "border-border bg-background text-foreground hover:border-primary/45 hover:bg-primary/5",
                      )}
                    >
                      {customMode && isSelected ? (
                        <Check className="size-3.5 shrink-0" aria-hidden />
                      ) : (
                        <Icon
                          className={cn("size-3.5 shrink-0", !isSelected && "text-primary/80")}
                          aria-hidden
                        />
                      )}
                      <span>{t.label}</span>
                    </button>
                  );
                })}
                {tabCustomActions.map((act) => {
                  const isSelected = activeCustomAction?.id === act.id;
                  return (
                    <button
                      key={act.id}
                      type="button"
                      disabled={busy}
                      aria-pressed={isSelected}
                      title={act.instruction}
                      onClick={() => {
                        setCustomMode(false);
                        setActiveCustomAction(act);
                      }}
                      className={cn(
                        "inline-flex min-h-9 h-auto items-center gap-1.5 rounded-xl border border-dashed px-3 py-1.5 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                        isSelected
                          ? "border-primary bg-primary text-primary-foreground shadow-sm"
                          : "border-primary/45 bg-background text-foreground hover:bg-primary/5",
                      )}
                    >
                      <Sparkles className="size-3.5 shrink-0" aria-hidden />
                      <span>{act.name}</span>
                    </button>
                  );
                })}
              </div>
              {/* E.3: Contextual sub-options inside tab */}
              {tab.id === "message" && !activeCustomAction && selectedTasks.includes("marketing_intro") && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  <span className="mr-0.5 text-[11px] font-medium text-muted-foreground">
                    Marketing intro format:
                  </span>
                  {CRM_MARKETING_INTRO_FORMATS.map((fmt) => {
                    const active = marketingIntroFormat === fmt.id;
                    return (
                      <button
                        key={fmt.id}
                        type="button"
                        disabled={busy}
                        title={fmt.hint}
                        aria-pressed={active}
                        onClick={() => setMarketingIntroFormat(fmt.id)}
                        className={cn(
                          "inline-flex min-h-8 items-center rounded-lg border px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50",
                          active
                            ? "border-primary bg-primary/15 text-primary"
                            : "border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground",
                        )}
                      >
                        {fmt.label}
                      </button>
                    );
                  })}
                </div>
              )}
              {tab.id === "message" && selectedTasks.includes("whatsapp") && (
                <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox
                    checked={gentleCheckIn}
                    onCheckedChange={(c) => setGentleCheckIn(!!c)}
                  />
                  <span>Gentle check-in mode (zero-pressure reconnect)</span>
                </label>
              )}
              {tab.id === "analyse" && selectedTasks.includes("full_analysis") && (
                <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                  <Checkbox
                    checked={shortSummary}
                    onCheckedChange={(c) => setShortSummary(!!c)}
                  />
                  <span>Summarise (short 6-bullet view)</span>
                </label>
              )}
            </TabsContent>
          );
        })}
      </Tabs>

      {/* Inline Custom Mix strip */}
      {customMode && selectedTasks.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="font-medium text-muted-foreground tabular-nums">
            Mix ({selectedTasks.length}/{MAX_COMBINED_TASKS}):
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

      {/* F.4: One-shot custom request for this draft (never saved) */}
      <div className="grid gap-1">
        <Label htmlFor={`${uid}-once`} className="text-[11px] font-medium text-muted-foreground">
          Extra note (one-time)
        </Label>
        <Input
          id={`${uid}-once`}
          maxLength={2000}
          value={customRequestOnce}
          onChange={(e) => setCustomRequestOnce(e.target.value)}
          placeholder="e.g. Mention weekend slots, under 60 words…"
          className="h-9 bg-background text-base sm:text-xs"
        />
      </div>

      {/* Single Generate Bar + Non-blocking missing info hint (E.5) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2.5">
        <div className="min-w-[180px] flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground sm:text-[13px]">
            <span>{activeTitle}</span>
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal text-muted-foreground">
              {languageLabel(activeLanguage)}
            </Badge>
            {selectedHasCached && (
              <Badge variant="outline" className="border-success/40 bg-success/10 px-1.5 py-0 text-[10px] font-normal text-success">
                Cached · 0 credits
              </Badge>
            )}
          </div>
          {isDoNotContact && selectedUsesOutreach ? (
            <p role="status" className="mt-0.5 flex items-center gap-1 text-[11px] text-destructive">
              <ShieldAlert className="size-3 shrink-0" aria-hidden />
              <span>Do Not Contact is active — outreach drafts are replaced with a compliance hold note.</span>
            </p>
          ) : (
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
              <span>
                {activeCustomAction
                  ? "Custom action — runs only when you click Generate."
                  : selectedTasks.length > 1
                    ? "Combines all selected items into one playbook (1 AI call)."
                    : (CRM_TASKS.find((t) => t.id === selectedTasks[0])?.hint ?? "Runs only when you click Generate.")}
              </span>
              {missingCount > 0 && (
                <span
                  className="inline-flex items-center gap-1 text-foreground/80"
                  title={`Missing: ${intel!.missingFields.join(", ")}`}
                >
                  <Info className="size-3 shrink-0 text-primary" aria-hidden />
                  Missing {missingCount} fields
                </span>
              )}
            </p>
          )}
          {promptTextChanged && (
            <p role="status" className="mt-1 flex items-center gap-1 text-[11px] text-foreground/85">
              <AlertTriangle className="size-3 shrink-0 text-warning" aria-hidden />
              <span>
                {!rawUnsavedNote
                  ? "Unsaved shared prompt cleared — saved prompt still applies until saved."
                  : unsavedNoteTruncated
                    ? "Unsaved shared prompt exceeds 8,000 chars — first 8,000 chars are sent."
                    : "Unsaved shared prompt edits will be included in this run."}
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="hero"
            disabled={busy || (!activeCustomAction && selectedTasks.length === 0)}
            onClick={() =>
              requestGenerate(selectedTasks, selectedHasCached && selectedAlreadyShowing)
            }
            className="min-h-9 shrink-0 gap-1.5 px-4 text-xs font-semibold sm:text-[13px]"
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
                  : selectedTasks.length > 1 && !activeCustomAction
                    ? `Generate mix (${selectedTasks.length})`
                    : "Generate"}
          </Button>
          {canRestoreCached && !busy && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => requestGenerate(selectedTasks, true)}
              className="min-h-8 gap-1 px-2 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <RefreshCw className="size-3" />
              Regenerate
            </Button>
          )}
        </div>
      </div>

      {/* Collapsible Row 1: Language, tone & formatting */}
      {(() => {
        const visibleDecorItems = isCallOnly
          ? CRM_DECORATIVE_ITEMS.filter((item) => item.id === "opt_out_line")
          : CRM_DECORATIVE_ITEMS;
        const isWaPresetActive =
          effectiveDecorative.length === WHATSAPP_PRESET.length &&
          WHATSAPP_PRESET.every((p) => effectiveDecorative.includes(p));
        const isPlainActive = effectiveDecorative.length === 0;
        return (
          <details className="group overflow-hidden rounded-xl border border-border bg-background/80">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/40 [&::-webkit-details-marker]:hidden">
              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <SlidersHorizontal className="size-3.5 shrink-0 text-primary" aria-hidden />
                <span>Options</span>
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal text-muted-foreground">
                  {languageLabel(language)} · {languageLabel(strategyLanguage)}
                </Badge>
              </span>
              <ChevronDown className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0" />
            </summary>
            <div className="grid gap-3 border-t border-border/70 p-3">
              <div className="grid grid-cols-1 items-end gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <SimpleSelect
                  id={`${uid}-lang`}
                  label="Language"
                  value={language}
                  onChange={(v) => updatePrefs({ language: v as LangId }, true)}
                  options={REVIEW_LANGUAGES.map((l) => ({ value: l, label: languageLabel(l) }))}
                />
                <SimpleSelect
                  id={`${uid}-strat-lang`}
                  label="Plan language"
                  value={strategyLanguage}
                  onChange={(v) => updatePrefs({ strategyLanguage: v as LangId }, true)}
                  options={REVIEW_LANGUAGES.map((l) => ({ value: l, label: languageLabel(l) }))}
                />
                <SimpleSelect
                  id={`${uid}-framework`}
                  label="Angle"
                  value={framework}
                  onChange={(v) => updatePrefs({ framework: v as CrmSalesFramework })}
                  options={CRM_SALES_FRAMEWORKS.map((f) => ({ value: f.id, label: f.label }))}
                />
                {selectedUsesOutreach && (
                  <>
                    <SimpleSelect
                      id={`${uid}-style`}
                      label="Tone"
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
                      label="Goal"
                      value={goal}
                      onChange={(v) => updatePrefs({ goal: v as CrmDraftGoal })}
                      options={CRM_GOALS.map((g) => ({ value: g.id, label: g.label }))}
                    />
                  </>
                )}
              </div>
              {selectedUsesOutreach && (
                <div className="grid gap-2 border-t border-border/60 pt-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-foreground">
                      Formatting ({visibleDecorItems.filter((i) => effectiveDecorative.includes(i.id)).length}/{visibleDecorItems.length})
                    </span>
                    {!isCallOnly && (
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant={isWaPresetActive ? "secondary" : "outline"}
                          aria-pressed={isWaPresetActive}
                          className="min-h-6 px-2 text-[11px]"
                          onClick={() => updateDecorative([...WHATSAPP_PRESET])}
                        >
                          WhatsApp
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={isPlainActive ? "secondary" : "ghost"}
                          aria-pressed={isPlainActive}
                          className="min-h-6 px-2 text-[11px]"
                          onClick={() => updateDecorative([])}
                        >
                          Plain
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2 sm:grid-cols-3">
                    {visibleDecorItems.map((item) => {
                      const checked = effectiveDecorative.includes(item.id);
                      const cid = `${uid}-dec-${item.id}`;
                      return (
                        <label
                          key={item.id}
                          htmlFor={cid}
                          title={item.hint}
                          className={cn(
                            "flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors",
                            checked
                              ? "border-primary/40 bg-primary/5 text-foreground"
                              : "border-border bg-background text-muted-foreground hover:border-primary/30",
                          )}
                        >
                          <Checkbox
                            id={cid}
                            checked={checked}
                            onCheckedChange={() => toggleDecorative(item.id)}
                          />
                          <span className="truncate font-medium">{item.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </details>
        );
      })()}

      {/* Collapsible Row 2: Shared prompt & call questions (strictly collapsed by default!) */}
      <CrmCustomPromptInline state={sharedPrompt} />

      {/* Collapsible Row 3: Draft inputs (optional overrides for Details type, multi-phone & custom fields) */}
      {hasRecord && (
        <details className="group overflow-hidden rounded-xl border border-border bg-background/80">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/40 [&::-webkit-details-marker]:hidden">
            <span className="flex min-w-0 flex-wrap items-center gap-1.5">
              <UserCog className="size-3.5 shrink-0 text-primary" aria-hidden />
              <span>Inputs</span>
              {ambiguousFlags.length > 0 && (
                <Badge variant="outline" className="border-warning/50 bg-warning-container/60 px-1.5 py-0 text-[10px] text-foreground">
                  {ambiguousFlags.length} ambiguous
                </Badge>
              )}
              {selectablePhones.length > 1 && (
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] text-muted-foreground">
                  {selectablePhones.length} phones
                </Badge>
              )}
            </span>
            <ChevronDown className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0" />
          </summary>
          <div className="border-t border-border/70 p-3">
            <LeadTypeInputsSection
              recordKind={leadId ? "lead" : "customer"}
              resolvedType={resolvedLeadType}
              leadTypeConfirmed={leadTypeConfirmed}
              b2c={b2cInputs}
              b2b={b2bInputs}
              phones={selectablePhones}
              selectedPhone={selectedPhone}
              ambiguousFlags={ambiguousFlags}
              customFieldKeys={removableCustomKeys}
              excludedCustomKeys={excludedCustomKeys}
              canEdit={canEdit}
              savingConfirm={savingConfirm}
              onChangeB2c={(patch) => setB2cInputs((prev) => ({ ...prev, ...patch }))}
              onChangeB2b={(patch) => setB2bInputs((prev) => ({ ...prev, ...patch }))}
              onSelectPhone={(num) => {
                const prev = selectedPhone;
                setSelectedPhone(num);
                if (recordTarget && canEdit) {
                  void savePrefsFn({
                    data: { businessId, ...recordTarget, selectedPhone: num },
                  }).catch((e) => {
                    setSelectedPhone(prev);
                    toast.error(`Couldn't save selected phone: ${errorText(e)}`);
                  });
                }
              }}
              onResolveAmbiguous={(field) => {
                if (!recordTarget || !canEdit) return;
                const next = [...new Set([...resolvedAmbiguous, field.toLowerCase()])];
                void savePrefsFn({
                  data: { businessId, ...recordTarget, resolvedAmbiguousFields: next },
                })
                  .then(() => {
                    setResolvedAmbiguous(next);
                    void qc.invalidateQueries({ queryKey: ["crm-ai-diag", businessId, leadId ?? null, customerId ?? null] });
                  })
                  .catch((e) => toast.error(`Couldn't mark field corrected: ${errorText(e)}`));
              }}
              onToggleCustomKey={(key) => {
                const prev = excludedCustomKeys;
                const next = excludedCustomKeys.includes(key)
                  ? excludedCustomKeys.filter((x) => x !== key)
                  : [...excludedCustomKeys, key];
                setExcludedCustomKeys(next);
                if (recordTarget && canEdit) {
                  void savePrefsFn({
                    data: { businessId, ...recordTarget, excludedCustomKeys: next },
                  }).catch((e) => {
                    setExcludedCustomKeys(prev);
                    toast.error(`Couldn't save custom field toggle: ${errorText(e)}`);
                  });
                }
              }}
              onSaveToCrm={() => void handleSaveEntityToCrm()}
            />
          </div>
        </details>
      )}

      {/* Collapsible Row 4: Attributes analysed */}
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
                  ? "Details used (loading…)"
                  : diagQ.error
                    ? "Details used (retry)"
                    : `Details used (${analysis?.items.length ?? 0})${analysis?.recipient.label ? ` · ${analysis.recipient.label}` : ""}`}
              </span>
            </span>
            <ChevronDown className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0" />
          </summary>
          <div className="grid gap-3 border-t border-border/70 p-3 text-xs">
            {diagQ.error && !intel ? (
              <div className="flex flex-wrap items-center justify-between gap-2 text-destructive">
                <span>{errorText(diagQ.error)}</span>
                <Button type="button" size="sm" variant="outline" className="min-h-7 text-xs" onClick={() => void diagQ.refetch()}>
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

      {/* Collapsible Row 5: Saved mixes & custom actions */}
      <details className="group overflow-hidden rounded-xl border border-border bg-background/80">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/40 [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-1.5">
            <Layers className="size-3.5 shrink-0 text-primary" aria-hidden />
            <span>Mixes</span>
            {(savedMixes.length > 0 || customActions.length > 0) && (
              <Badge variant="outline" className="px-1.5 py-0 text-[10px] tabular-nums text-muted-foreground">
                {savedMixes.length + customActions.length}
              </Badge>
            )}
          </span>
          <ChevronDown className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0" />
        </summary>
        <div className="border-t border-border/70 p-3">
          {(savedMixesQ.isError || customActionsQ.isError) && (
            <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
              <span>
                Couldn&apos;t load saved mixes or custom actions: {errorText(savedMixesQ.error ?? customActionsQ.error)}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="min-h-6 text-[11px]"
                onClick={() => {
                  if (savedMixesQ.isError) void savedMixesQ.refetch();
                  if (customActionsQ.isError) void customActionsQ.refetch();
                }}
              >
                Retry
              </Button>
            </div>
          )}
          <SavedMixesAndCustomActions
            savedMixes={savedMixes}
            customActions={customActions}
            selectedTasks={selectedTasks}
            canManage={canManage}
            onApplyMix={(mix) => {
              setActiveCustomAction(null);
              setCustomMode(mix.tasks.length > 1);
              setSelectedTasks(mix.tasks as CrmTask[]);
              toast.success(`Loaded mix "${mix.name}"`);
            }}
            onSaveMix={async (name) => {
              try {
                await saveMixFn({ data: { businessId, name, tasks: selectedTasks } });
                void qc.invalidateQueries({ queryKey: ["crm-saved-mixes", businessId] });
                toast.success(`Saved mix "${name}"`);
              } catch (e) {
                toast.error(`Couldn't save mix: ${errorText(e)}`);
                throw e;
              }
            }}
            onRenameMix={async (mix, name) => {
              try {
                await saveMixFn({ data: { businessId, id: mix.id, name, tasks: mix.tasks } });
                void qc.invalidateQueries({ queryKey: ["crm-saved-mixes", businessId] });
                toast.success(`Renamed mix to "${name}"`);
              } catch (e) {
                toast.error(`Couldn't rename mix: ${errorText(e)}`);
                throw e;
              }
            }}
            onDeleteMix={async (id) => {
              try {
                await deleteMixFn({ data: { businessId, id } });
                void qc.invalidateQueries({ queryKey: ["crm-saved-mixes", businessId] });
                toast.success("Mix deleted");
              } catch (e) {
                toast.error(`Couldn't delete mix: ${errorText(e)}`);
                throw e;
              }
            }}
            onSaveCustomAction={async (input) => {
              try {
                await saveCustomActionFn({ data: { businessId, ...input } });
                void qc.invalidateQueries({ queryKey: ["crm-custom-actions", businessId] });
                toast.success(`Saved custom action "${input.name}"`);
              } catch (e) {
                toast.error(`Couldn't save custom action: ${errorText(e)}`);
                throw e;
              }
            }}
            onDeleteCustomAction={async (id) => {
              try {
                await deleteCustomActionFn({ data: { businessId, id } });
                if (activeCustomAction?.id === id) setActiveCustomAction(null);
                void qc.invalidateQueries({ queryKey: ["crm-custom-actions", businessId] });
                toast.success("Custom action deleted");
              } catch (e) {
                toast.error(`Couldn't delete custom action: ${errorText(e)}`);
                throw e;
              }
            }}
          />
        </div>
      </details>

      {/* Collapsible Row 6: Full draft history per lead or customer */}
      {hasRecord && (
        <details className="group overflow-hidden rounded-xl border border-border bg-background/80">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/40 [&::-webkit-details-marker]:hidden">
            <span className="flex items-center gap-1.5">
              <History className="size-3.5 shrink-0 text-primary" aria-hidden />
              <span>History</span>
              <Badge variant="outline" className="px-1.5 py-0 text-[10px] tabular-nums text-muted-foreground">
                {draftHistory.length}
              </Badge>
            </span>
            <ChevronDown className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0" />
          </summary>
          <div className="border-t border-border/70 p-3">
            {draftsQ.isError && (
              <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-2.5 py-2 text-xs text-destructive">
                <span>Couldn&apos;t load draft history: {errorText(draftsQ.error)}</span>
                <Button type="button" size="sm" variant="outline" className="min-h-6 text-[11px]" onClick={() => void draftsQ.refetch()}>
                  Retry
                </Button>
              </div>
            )}
            <DraftHistorySection
              drafts={draftHistory}
              currentRecordUpdatedAt={effectiveUpdatedAt}
              isDnc={isDoNotContact}
              canEdit={canEdit}
              onLoadDraft={requestLoadDraft}
              onRateDraft={(id, thumb) => void handleRateDraft(id, thumb)}
            />
          </div>
        </details>
      )}

      {/* Progress indicator (F.7: honest safety/script post-check before displaying text) */}
      {busy && !out && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-4 py-5 text-sm text-foreground"
        >
          <Loader2 className="size-4 shrink-0 animate-spin text-primary" />
          <span>Writing &amp; checking {resultTitle.toLowerCase()} (safety &amp; script checks run before display)…</span>
        </div>
      )}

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
            className="min-h-7 shrink-0 text-xs"
            disabled={!activeCustomAction && retryTasks.length === 0}
            onClick={() =>
              requestGenerate(
                activeCustomAction ? [] : retryTasks,
                true,
                activeCustomAction ?? undefined,
              )
            }
          >
            Try again
          </Button>
        </div>
      )}

      {/* Generated Draft Card */}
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
              {draftOutOfDate && (
                <Badge variant="outline" className="border-warning/50 bg-warning-container/60 px-1.5 py-0 text-[10px] text-foreground">
                  Out of date
                </Badge>
              )}
              {isManuallyEdited && (
                <Badge variant="outline" className="px-1.5 py-0 text-[10px] text-primary">
                  Edited
                </Badge>
              )}
              {isDoNotContact && (
                <Badge variant="destructive" className="px-1.5 py-0 text-[10px]">
                  Sending disabled (DNC)
                </Badge>
              )}
              {busy && <Loader2 className="size-3.5 animate-spin text-primary" />}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {undoStack.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-7 gap-1 px-2 text-xs"
                  onClick={handleUndo}
                >
                  <Undo2 className="size-3" /> Undo
                </Button>
              )}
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
              <span className="text-xs tabular-nums text-muted-foreground">{lengthLabel}</span>
            </div>
          </div>

          {viewingDifferentTask && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-1.5 rounded-lg border border-warning/45 bg-warning-container/60 px-3 py-2 text-xs text-foreground"
            >
              <Info className="size-3.5 shrink-0 text-warning" aria-hidden />
              <span>
                Showing draft for <strong>{resultTitle}</strong>
                {isManuallyEdited ? " (your edits are kept)" : ""} — click <strong>Generate</strong> to switch to{" "}
                <strong>{activeTitle}</strong>.
              </span>
            </div>
          )}

          {placeholders.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-warning/45 bg-warning-container/70 px-3 py-2 text-xs text-foreground">
              <AlertTriangle className="size-3.5 shrink-0 text-warning" aria-hidden />
              <span className="font-medium">Fill before sending (sending blocked):</span>
              {placeholders.map((p) => (
                <Badge key={p} variant="outline" className="bg-background font-mono text-[11px]">
                  {p}
                </Badge>
              ))}
            </div>
          )}

          {draftNotice && (
            <div
              role="status"
              className="flex flex-wrap items-center gap-1.5 rounded-lg border border-warning/45 bg-warning-container/60 px-3 py-2 text-xs text-foreground"
            >
              <Info className="size-3.5 shrink-0 text-warning" aria-hidden />
              <span>{draftNotice}</span>
            </div>
          )}

          {pendingWaConfirm && (
            <DidYouSendItBanner
              busy={loggingWa}
              onYes={() => void confirmWhatsAppSent()}
              onNo={() => setPendingWaConfirm(null)}
            />
          )}

          {pendingEmailConfirm && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/40 bg-primary/5 px-3 py-2.5 text-xs"
            >
              <span className="font-medium text-foreground">
                Did you send it in your email app?
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="hero"
                  disabled={loggingEmail}
                  className="min-h-7 px-2.5 text-xs"
                  onClick={() => void confirmEmailSent()}
                >
                  {loggingEmail ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
                  Yes, log it
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={loggingEmail}
                  className="min-h-7 px-2.5 text-xs"
                  onClick={() => setPendingEmailConfirm(null)}
                >
                  No
                </Button>
              </div>
            </div>
          )}

          {isStructuredPlaybook && resultView === "preview" ? (
            <PlaybookPreview
              sections={playbookSections}
              waDigits={waDigits}
              recipientEmail={recipientEmail}
              doNotContact={outboundBlocked}
              isDoNotContact={isDoNotContact}
              onOpenWhatsApp={handleOpenWhatsApp}
              onOpenEmail={handleOpenEmail}
            />
          ) : (
            <Textarea
              aria-label="Generated AI draft"
              rows={Math.min(28, Math.max(8, lineCount + 2))}
              value={out}
              onChange={(e) => {
                setOut(e.target.value);
                setIsManuallyEdited(true);
                setFromCache(false);
              }}
              className="min-h-[220px] w-full resize-y rounded-xl border border-border bg-card p-3.5 text-[15px] leading-7 tracking-[0.005em] text-foreground break-words focus-visible:ring-2 focus-visible:ring-primary sm:min-h-[260px] sm:p-4 sm:text-[15.5px]"
            />
          )}

          {/* D.15: Fields used (returned directly by the server) */}
          {fieldsUsed.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-medium text-muted-foreground">Fields used:</span>
              {fieldsUsed.map((field) => (
                <Badge key={field} variant="outline" className="px-1.5 py-0 text-[10px] font-normal text-muted-foreground">
                  {field}
                </Badge>
              ))}
            </div>
          )}

          {!isDoNotContact && (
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
                  className="min-h-7 rounded-full px-2.5 text-xs"
                  onClick={() => requestRefine(m.id)}
                >
                  {busyRefine === m.id && <Loader2 className="mr-1 size-3 animate-spin" />}
                  {m.label}
                </Button>
              ))}
            </div>
          )}

          {/* Clean action bar */}
          <div className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="min-h-9 text-xs font-medium"
              onClick={() => copyTextSafely(out, "Copied", "Could not copy")}
            >
              <Copy className="size-3.5" /> Copy
            </Button>
            {canEdit && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={savingNote}
                className="min-h-9 text-xs font-medium"
                onClick={() => void saveDraftAsNote()}
              >
                {savingNote ? <Loader2 className="size-3.5 animate-spin" /> : <BookmarkPlus className="size-3.5" />}
                Save note
              </Button>
            )}
            {!isDoNotContact &&
              !dncCheckPending &&
              waDigits &&
              (waSection || canDirectWaFromOut) &&
              out.trim() &&
              (() => {
                const waBody = (waSection ? waSection.body : out).trim();
                if (!waBody) return null;
                const waUrl = `https://wa.me/${waDigits}?text=${encodeURIComponent(waBody)}`;
                if (hasPlaceholders) {
                  return (
                    <Button
                      type="button"
                      size="sm"
                      variant="hero"
                      disabled
                      title="Remove placeholder brackets (e.g. [add link]) before sending"
                      className="min-h-9 text-xs font-medium"
                    >
                      <MessageCircle className="size-3.5" /> Open WhatsApp
                    </Button>
                  );
                }
                if (waUrl.length > MAX_OUTBOUND_URL_LEN) {
                  return (
                    <Button
                      type="button"
                      size="sm"
                      variant="hero"
                      className="min-h-9 text-xs font-medium"
                      onClick={() =>
                        toast.warning("This message is too long for a direct WhatsApp link. Click Copy and paste it into WhatsApp.")
                      }
                    >
                      <MessageCircle className="size-3.5" /> Open WhatsApp
                    </Button>
                  );
                }
                return (
                  <Button
                    type="button"
                    size="sm"
                    variant="hero"
                    className="min-h-9 text-xs font-medium"
                    onClick={() => handleOpenWhatsApp(waBody, waUrl)}
                  >
                    <MessageCircle className="size-3.5" /> Open WhatsApp
                  </Button>
                );
              })()}
            {!isDoNotContact &&
              !dncCheckPending &&
              recipientEmail?.trim() &&
              (emailSection || canDirectEmailFromOut) &&
              out.trim() &&
              (() => {
                const parts = splitEmailDraft(emailSection ? emailSection.body : out);
                const subject = parts.subject || resultTitle;
                if (!parts.body.trim()) return null;
                const mailUrl = `mailto:${encodeURIComponent(recipientEmail.trim())}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(parts.body)}`;
                if (hasPlaceholders) {
                  return (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled
                      title="Remove placeholder brackets (e.g. [add link]) before sending"
                      className="min-h-9 text-xs font-medium"
                    >
                      <Mail className="size-3.5" /> Email
                    </Button>
                  );
                }
                if (mailUrl.length > MAX_OUTBOUND_URL_LEN) {
                  return (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="min-h-9 text-xs font-medium"
                      onClick={() =>
                        toast.warning("This email is too long for a direct email link. Click Copy and paste it into your email app.")
                      }
                    >
                      <Mail className="size-3.5" /> Email
                    </Button>
                  );
                }
                return (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="min-h-9 text-xs font-medium"
                    onClick={() => handleOpenEmail(subject, parts.body, mailUrl)}
                  >
                    <Mail className="size-3.5" /> Email
                  </Button>
                );
              })()}
            {recordTarget && currentDraftId && (
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant={currentThumb === "up" ? "secondary" : "ghost"}
                  aria-label="Rate draft helpful"
                  aria-pressed={currentThumb === "up"}
                  disabled={!canEdit}
                  className="h-8 w-8 p-0"
                  onClick={() =>
                    void handleRateDraft(currentDraftId, currentThumb === "up" ? null : "up")
                  }
                >
                  <ThumbsUp className="size-3.5" />
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={currentThumb === "down" ? "secondary" : "ghost"}
                  aria-label="Rate draft needs work"
                  aria-pressed={currentThumb === "down"}
                  disabled={!canEdit}
                  className="h-8 w-8 p-0"
                  onClick={() =>
                    void handleRateDraft(currentDraftId, currentThumb === "down" ? null : "down")
                  }
                >
                  <ThumbsDown className="size-3.5" />
                </Button>
              </div>
            )}
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={busy}
              className="min-h-9 text-xs text-muted-foreground hover:text-destructive sm:ml-auto"
              onClick={() => {
                setOut("");
                setIsManuallyEdited(false);
                setPendingWaConfirm(null);
                setPendingEmailConfirm(null);
                setGenError(null);
                setLastTasks([]);
                setLastCustomActionName(null);
                setLastCustomActionKind(null);
                setDraftNotice(null);
                setFromCache(false);
                setFieldsUsed([]);
                setCurrentDraftId(null);
                setCurrentThumb(null);
                setDraftRecordUpdatedAt("");
              }}
            >
              <X className="size-3.5" /> Clear
            </Button>
          </div>
        </div>
      )}

      {/* B.2: Confirm before replacing manually edited text */}
      <ConfirmActionDialog
        open={!!pendingReplace}
        onOpenChange={(o) => !o && setPendingReplace(null)}
        title="Replace your edited draft?"
        description="You edited the current draft manually. Replacing it will overwrite your text (you can still click Undo afterward)."
        confirmLabel="Replace draft"
        destructive={false}
        onConfirm={() => {
          const act = pendingReplace;
          setPendingReplace(null);
          if (!act) return;
          if (act.kind === "generate") void go(act.tasks, act.force, act.customAction);
          else if (act.kind === "refine") void refine(act.mode);
          else if (act.kind === "loadDraft") applyLoadedDraft(act.draft);
        }}
      />
    </div>
  );
}
