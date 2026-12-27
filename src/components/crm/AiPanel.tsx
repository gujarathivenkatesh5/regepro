import { useId, useMemo, useState, type ComponentType } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  CalendarClock,
  ChevronDown,
  Compass,
  Copy,
  FileText,
  Handshake,
  HelpCircle,
  Layers,
  Lightbulb,
  ListChecks,
  Loader2,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Rocket,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Target,
  TrendingUp,
  Undo2,
  Wand2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SimpleSelect } from "@/components/manage/shared";
import { analyzeCrmRecord, crmAssist } from "@/lib/crm.functions";
import { cleanAiOutput } from "@/lib/ai-text-cleaner";
import {
  extractDraftPlaceholders,
  type IntelligenceBrief,
  type PriorityLevel,
  type SlaStatus,
} from "@/lib/crm-intelligence";
import {
  CRM_DRAFT_STYLES,
  CRM_GOALS,
  CRM_LENGTHS,
  CRM_REFINE_MODES,
  CRM_TASKS,
  type CrmDraftGoal,
  type CrmDraftLength,
  type CrmDraftStyle,
  type CrmRefineMode,
  type CrmTask,
  type RecordAnalysisPayload,
} from "@/lib/crm-prompts";
import { phoneDigits } from "@/lib/growth-rules";
import { REVIEW_LANGUAGES } from "@/lib/review-rules";
import { errorText } from "@/components/people/usePeopleRefs";
import { cn } from "@/lib/utils";

type IconComp = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

const TASK_ICONS: Record<CrmTask, IconComp> = {
  full_analysis: ScanSearch,
  battlecard: Layers,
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
  email: Mail,
  proposal: FileText,
  call_script: Phone,
  pipeline: Target,
};

function normalizeWaPhone(raw: string): string {
  const d = phoneDigits(raw);
  if (!d) return "";
  return d.length === 10 ? `91${d}` : d;
}

const WHATSAPP_TASK_IDS = new Set<CrmTask>([
  "whatsapp_intro",
  "whatsapp_how_it_works",
  "whatsapp_value",
  "whatsapp_consent",
  "whatsapp",
  "whatsapp_reengage",
  "sequence",
]);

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

/** Advanced logical CRM AI Assistant: runs deterministic diagnostics first, then generates & refines grounded drafts. */
export function AiPanel({
  businessId,
  leadId,
  customerId,
  scope,
  phone,
  recipientName,
  hasConsent,
}: {
  businessId: string;
  leadId?: string;
  customerId?: string;
  scope: "record" | "business";
  phone?: string | null;
  recipientName?: string | null;
  hasConsent?: boolean;
}) {
  const uid = useId();
  const analyzeFn = useServerFn(analyzeCrmRecord);
  const run = useServerFn(crmAssist);

  const [busy, setBusy] = useState<string | null>(null);
  const [lastTask, setLastTask] = useState<CrmTask | null>(null);
  const [language, setLanguage] = useState<(typeof REVIEW_LANGUAGES)[number]>("English");
  const [style, setStyle] = useState<CrmDraftStyle>("decorative");
  const [length, setLength] = useState<CrmDraftLength>("balanced");
  const [goal, setGoal] = useState<CrmDraftGoal>("auto");
  const [focusNote, setFocusNote] = useState("");
  const [out, setOut] = useState("");
  const [analysisOverride, setAnalysisOverride] = useState<RecordAnalysisPayload | null>(null);
  const [intelOverride, setIntelOverride] = useState<IntelligenceBrief | null>(null);

  const hasRecord = scope === "record" && Boolean(leadId || customerId);
  const diagQ = useQuery({
    queryKey: ["crm-ai-diag", businessId, leadId ?? null, customerId ?? null],
    enabled: hasRecord,
    staleTime: 30_000,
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

  async function go(task: CrmTask) {
    setBusy(task);
    setLastTask(task);
    try {
      const r = await run({
        data: {
          businessId,
          task,
          language,
          style,
          length,
          goal,
          ...(focusNote.trim() ? { focusNote: focusNote.trim() } : {}),
          ...(leadId ? { leadId } : {}),
          ...(customerId ? { customerId } : {}),
        },
      });
      setOut(r.text);
      if (r.analysis) setAnalysisOverride(r.analysis);
      if (r.intelligence) setIntelOverride(r.intelligence);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  async function refine(mode: CrmRefineMode) {
    if (!out.trim() || !lastTask) return;
    setBusy(`refine:${mode}`);
    try {
      const r = await run({
        data: {
          businessId,
          task: lastTask,
          language,
          style,
          length,
          goal,
          refineMode: mode,
          currentDraft: out,
          ...(focusNote.trim() ? { focusNote: focusNote.trim() } : {}),
          ...(leadId ? { leadId } : {}),
          ...(customerId ? { customerId } : {}),
        },
      });
      setOut(r.text);
      if (r.analysis) setAnalysisOverride(r.analysis);
      if (r.intelligence) setIntelOverride(r.intelligence);
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  const scopedTasks = CRM_TASKS.filter((t) => t.scope === scope);
  const insightTasks = scopedTasks.filter((t) => t.group === "insights");
  const draftTasks = scopedTasks.filter((t) => t.group === "drafts");
  const waDigits = phone ? normalizeWaPhone(phone) : "";
  const isWhatsappDraft = lastTask !== null && WHATSAPP_TASK_IDS.has(lastTask);
  const showConsentWarning = scope === "record" && hasConsent === false;
  const openAnalysisByDefault =
    lastTask === "full_analysis" || lastTask === "battlecard" || lastTask === "data_gaps";

  const words = out.trim() ? out.trim().split(/\s+/).length : 0;
  const placeholders = useMemo(() => (out ? extractDraftPlaceholders(out) : []), [out]);

  return (
    <div className="grid min-w-0 gap-3.5 rounded-xl border border-dashed border-border bg-card/50 p-3.5 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-sm font-semibold text-foreground">
          <BrainCircuit className="size-4 shrink-0 text-primary" aria-hidden />
          <span>Smart CRM AI Assistant</span>
          <span className="text-xs font-normal text-muted-foreground">
            — diagnostics + strategy + tailored drafts
          </span>
        </p>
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
              No consent yet — polite intro draft
            </Badge>
          )
        )}
      </div>

      {/* Live zero-token intelligence snapshot */}
      {hasRecord && diagQ.isLoading && (
        <div className="h-24 animate-pulse rounded-xl bg-muted/40" />
      )}
      {hasRecord && intel && (
        <div className="grid gap-3 rounded-xl border border-border bg-background p-3">
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Badge variant="outline" className={cn("font-semibold uppercase tabular-nums", priorityClass(intel.priority))}>
              {intel.priority} · {intel.priorityScore}
            </Badge>
            <Badge variant="outline" className="gap-1">
              <Activity className="size-3 shrink-0 text-primary" aria-hidden />
              {slaLabel(intel.slaStatus)}
            </Badge>
            <Badge variant="outline" className="gap-1 capitalize">
              <TrendingUp className="size-3 shrink-0 text-primary" aria-hidden />
              {intel.momentum}
            </Badge>
            <Badge variant="secondary" className="tabular-nums">
              {intel.detectedVertical}
            </Badge>
            <Badge variant="outline" className="ml-auto tabular-nums">
              Data {intel.completenessPct}%
            </Badge>
          </div>

          <div className="h-1.5 overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full bg-primary transition-all duration-300"
              style={{ width: `${Math.min(100, Math.max(0, intel.completenessPct))}%` }}
            />
          </div>

          <div className="rounded-lg border border-primary/25 bg-primary/5 p-2.5 text-xs leading-relaxed">
            <p className="flex items-center gap-1.5 font-semibold text-foreground">
              <Compass className="size-3.5 shrink-0 text-primary" aria-hidden />
              Next best action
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

          {intel.matchedServices.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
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
        </div>
      )}

      {showConsentWarning && (
        <p className="rounded-lg border border-warning/35 bg-warning-container px-3 py-2 text-xs leading-relaxed text-foreground/90">
          You can still generate decorative <strong>introduction</strong>,{" "}
          <strong>how it works</strong>, and <strong>ask permission</strong> drafts for{" "}
          {recipientName || "this contact"}. Every draft includes a polite, low-pressure opt-in /
          opt-out line — verify permission before sending manually.
        </p>
      )}

      <div
        className={cn(
          "grid gap-2.5",
          scope === "record"
            ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
            : "grid-cols-1 sm:max-w-xs",
        )}
      >
        <SimpleSelect
          id={`${uid}-lang`}
          label="Language"
          value={language}
          onChange={(v) => setLanguage(v as (typeof REVIEW_LANGUAGES)[number])}
          options={REVIEW_LANGUAGES.map((l) => ({ value: l, label: l }))}
        />
        {scope === "record" && (
          <>
            <SimpleSelect
              id={`${uid}-style`}
              label="Draft style"
              value={style}
              onChange={(v) => setStyle(v as CrmDraftStyle)}
              options={CRM_DRAFT_STYLES.map((s) => ({ value: s.id, label: s.label }))}
            />
            <SimpleSelect
              id={`${uid}-length`}
              label="Length"
              value={length}
              onChange={(v) => setLength(v as CrmDraftLength)}
              options={CRM_LENGTHS.map((l) => ({ value: l.id, label: l.label }))}
            />
            <SimpleSelect
              id={`${uid}-goal`}
              label="Primary goal"
              value={goal}
              onChange={(v) => setGoal(v as CrmDraftGoal)}
              options={CRM_GOALS.map((g) => ({ value: g.id, label: g.label }))}
            />
            <div className="grid min-w-0 content-start gap-1.5 sm:col-span-2 lg:col-span-4">
              <Label htmlFor={`${uid}-focus`}>Extra context / instruction (optional)</Label>
              <Input
                id={`${uid}-focus`}
                maxLength={300}
                placeholder="e.g. Mention AI assistant, QR review cards, free 5-min demo..."
                value={focusNote}
                onChange={(e) => setFocusNote(e.target.value)}
                className="h-9"
              />
            </div>
          </>
        )}
      </div>

      {insightTasks.length > 0 && (
        <div className="grid gap-1.5">
          {scope === "record" && (
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Deep analysis, battlecard &amp; strategy
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {insightTasks.map((t) => {
              const Icon = TASK_ICONS[t.id];
              const isActive = lastTask === t.id && !!out;
              return (
                <Button
                  key={t.id}
                  size="sm"
                  variant={isActive ? "secondary" : "glass"}
                  disabled={!!busy}
                  onClick={() => void go(t.id)}
                  className="h-8 gap-1.5 text-xs"
                >
                  {busy === t.id ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Icon className="size-3.5 shrink-0 opacity-80" aria-hidden />
                  )}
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
            WhatsApp, introduction &amp; outreach drafts
          </p>
          <div className="flex flex-wrap gap-1.5">
            {draftTasks.map((t) => {
              const Icon = TASK_ICONS[t.id];
              const isActive = lastTask === t.id && !!out;
              const isIntroHighlight =
                showConsentWarning &&
                (t.id === "whatsapp_intro" || t.id === "whatsapp_consent");
              return (
                <Button
                  key={t.id}
                  size="sm"
                  variant={isActive ? "secondary" : isIntroHighlight ? "outline" : "glass"}
                  disabled={!!busy}
                  onClick={() => void go(t.id)}
                  className={cn(
                    "h-8 gap-1.5 text-xs",
                    isIntroHighlight && "border-primary/45 bg-primary/5 text-foreground hover:bg-primary/10",
                  )}
                >
                  {busy === t.id ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Icon className="size-3.5 shrink-0 text-primary" aria-hidden />
                  )}
                  <span>{t.label}</span>
                </Button>
              );
            })}
          </div>
        </div>
      )}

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

      {out && (
        <div className="grid gap-2.5 rounded-xl border border-border bg-background p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">
              {CRM_TASKS.find((t) => t.id === lastTask)?.label ?? "Draft"} — editable
            </span>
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
            rows={Math.min(16, Math.max(5, out.split("\n").length + 1))}
            value={out}
            onChange={(e) => setOut(e.target.value)}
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
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-xs"
              onClick={() => {
                const cleaned = cleanAiOutput(out, {
                  mode: isWhatsappDraft && style !== "clean" ? "whatsapp" : "plain",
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
                onClick={() => void go(lastTask)}
              >
                {busy === lastTask ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="size-3.5" />
                )}
                Regenerate
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
