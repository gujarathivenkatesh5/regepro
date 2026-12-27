import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  BrainCircuit,
  ChevronDown,
  Loader2,
  Lock,
  Phone,
  RotateCcw,
  Save,
  Sparkles,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { errorText } from "@/components/people/usePeopleRefs";
import { getCrmCustomPrompt, saveCrmCustomPrompt } from "@/lib/crm.functions";
import {
  CALL_SCRIPT_QUESTION_MODES,
  CRM_INDUSTRY_PACKS,
  CRM_PROMPT_MAX_LEN,
  formatCrmPromptBundle,
  type CallScriptQuestionMode,
} from "@/lib/crm-prompts";
import { cn } from "@/lib/utils";

export const CRM_PROMPT_STARTERS = [
  "Keep messages short, polite, and easy to reply to.",
  "Write naturally in the selected language without slang.",
  "Never offer discounts or invent prices.",
  "Invite them to reply with a convenient time or question.",
  "Keep the tone warm, respectful, and pressure-free.",
  "Use only our saved description and listed services.",
  "Use clear placeholders whenever details are missing.",
  "Confirm appointment or booking preferences politely.",
  "Keep wording clear and scannable for mobile readers.",
] as const;

export type CrmPromptDraft = {
  businessContext: string;
  instructions: string;
  callQuestionMode: CallScriptQuestionMode;
  callQuestionCount: number;
  callCustomQuestions: string;
};

const EMPTY_DRAFT: CrmPromptDraft = {
  businessContext: "",
  instructions: "",
  callQuestionMode: "auto",
  callQuestionCount: 2,
  callCustomQuestions: "",
};

function loadSavedIndustryPack(businessId: string): string {
  if (typeof window === "undefined") return "universal";
  try {
    const val = window.localStorage.getItem(`rgp.crm.industryPack.${businessId}`);
    if (val && CRM_INDUSTRY_PACKS.some((p) => p.id === val)) return val;
    return "universal";
  } catch {
    return "universal";
  }
}

function saveIndustryPack(businessId: string, packId: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`rgp.crm.industryPack.${businessId}`, packId);
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function toggleRuleInline(
  current: string,
  rule: string,
  maxLen: number,
): { next: string; error?: string } {
  const escaped = rule.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const removeRe = new RegExp(`(?:^|\\s+)${escaped}(?=\\s|$)`, "i");
  if (removeRe.test(current)) {
    return { next: current.replace(removeRe, " ").replace(/\s{2,}/g, " ").trim() };
  }
  const base = current.trim();
  const next = base ? `${base} ${rule}` : rule;
  if (next.length > maxLen) {
    return {
      next: current,
      error: `Not enough space left (${current.length}/${maxLen} characters). Shorten the text first.`,
    };
  }
  return { next };
}

function toggleQuestionLine(
  current: string,
  question: string,
  maxLen = 800,
): { next: string; error?: string } {
  const lines = current
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const idx = lines.findIndex((l) => l.toLowerCase() === question.toLowerCase());
  if (idx >= 0) {
    lines.splice(idx, 1);
    return { next: lines.join("\n") };
  }
  if (lines.length >= 6) {
    return { next: current, error: "Up to 6 custom call questions can be saved." };
  }
  const next = [...lines, question].join("\n");
  if (next.length > maxLen) {
    return {
      next: current,
      error: `Not enough space left (${current.length}/${maxLen} characters). Shorten a question first.`,
    };
  }
  return { next };
}

export type CrmCustomPromptState = {
  businessContext: string;
  instructions: string;
  callQuestionMode: CallScriptQuestionMode;
  callQuestionCount: number;
  callCustomQuestions: string;
  canEdit: boolean;
};

export function useCrmCustomPrompt(businessId: string) {
  const qc = useQueryClient();
  const loadFn = useServerFn(getCrmCustomPrompt);
  const saveFn = useServerFn(saveCrmCustomPrompt);

  const query = useQuery({
    queryKey: ["crm-custom-prompt", businessId],
    staleTime: 30_000,
    queryFn: () => loadFn({ data: { businessId } }),
  });

  const [draft, setDraft] = useState<CrmPromptDraft>(EMPTY_DRAFT);
  const [baseline, setBaseline] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [packId, setPackIdState] = useState<string>(() => loadSavedIndustryPack(businessId));
  const bizRef = useRef(businessId);

  useEffect(() => {
    if (bizRef.current !== businessId) {
      bizRef.current = businessId;
      setDraft(EMPTY_DRAFT);
      setBaseline("");
      setLoaded(false);
      setPackIdState(loadSavedIndustryPack(businessId));
    }
  }, [businessId]);

  useEffect(() => {
    if (!query.data) return;
    const next: CrmPromptDraft = {
      businessContext: query.data.businessContext,
      instructions: query.data.instructions,
      callQuestionMode: query.data.callQuestionMode,
      callQuestionCount: query.data.callQuestionCount,
      callCustomQuestions: query.data.callCustomQuestions,
    };
    const snap = JSON.stringify(next);
    if (!loaded || JSON.stringify(draft) === baseline) {
      setDraft(next);
      setBaseline(snap);
      setLoaded(true);
    }
  }, [query.data, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  function setPackId(next: string) {
    setPackIdState(next);
    saveIndustryPack(businessId, next);
  }

  const budget = useMemo(
    () =>
      formatCrmPromptBundle({
        instructions: draft.instructions,
        callQuestionMode: draft.callQuestionMode,
        callQuestionCount: draft.callQuestionCount,
        callCustomQuestions: draft.callCustomQuestions,
      }),
    [draft.instructions, draft.callQuestionMode, draft.callQuestionCount, draft.callCustomQuestions],
  );

  const dirty = loaded && JSON.stringify(draft) !== baseline;
  const canEdit = query.data?.canEdit === true;
  const hasCustomCall =
    draft.callQuestionMode !== "auto" ||
    draft.callQuestionCount !== 2 ||
    Boolean(draft.callCustomQuestions.trim());
  const hasSavedPrompt = Boolean(
    query.data?.instructions.trim() ||
      query.data?.businessContext.trim() ||
      (query.data &&
        (query.data.callQuestionMode !== "auto" ||
          query.data.callQuestionCount !== 2 ||
          query.data.callCustomQuestions.trim())),
  );

  async function save(next: CrmPromptDraft = draft) {
    const check = formatCrmPromptBundle({
      instructions: next.instructions,
      callQuestionMode: next.callQuestionMode,
      callQuestionCount: next.callQuestionCount,
      callCustomQuestions: next.callCustomQuestions,
    });
    if (check.tooLong) {
      toast.error(
        `Combined instructions & call questions are ${check.serialized.length}/${check.maxLen} characters. Shorten them first.`,
      );
      return;
    }
    const targetBusinessId = businessId;
    setSaving(true);
    try {
      const saved = await saveFn({
        data: {
          businessId: targetBusinessId,
          businessContext: next.businessContext.trim().slice(0, 1200),
          instructions: next.instructions.trim().slice(0, CRM_PROMPT_MAX_LEN),
          callQuestionMode: next.callQuestionMode,
          callQuestionCount: next.callQuestionCount,
          callCustomQuestions: next.callCustomQuestions.trim().slice(0, 800),
        },
      });
      if (bizRef.current === targetBusinessId) {
        setDraft(saved);
        setBaseline(JSON.stringify(saved));
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["crm-custom-prompt", targetBusinessId] }),
        qc.invalidateQueries({ queryKey: ["business-ai-task-settings", targetBusinessId] }),
      ]);
      toast.success("Shared CRM AI instructions & call questions saved");
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      if (bizRef.current === targetBusinessId) setSaving(false);
    }
  }

  return {
    query,
    draft,
    setDraft,
    budget,
    packId,
    setPackId,
    loaded,
    dirty,
    saving,
    canEdit,
    hasSavedPrompt,
    hasCustomCall,
    save,
  };
}

function callSummaryLabel(draft: CrmPromptDraft): string {
  if (draft.callQuestionMode === "none") return "No questions";
  const count = draft.callCustomQuestions
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean).length;
  if (draft.callQuestionMode === "custom_only") {
    return count ? `Custom (${count})` : "Custom (empty)";
  }
  if (count > 0) return `${count} custom · max ${draft.callQuestionCount}`;
  if (draft.callQuestionMode === "auto" && draft.callQuestionCount === 2) return "Auto";
  const mode = CALL_SCRIPT_QUESTION_MODES.find((m) => m.id === draft.callQuestionMode);
  return `${mode?.label.split(" ")[0] ?? "Custom"} · max ${draft.callQuestionCount}`;
}

function MergedPromptFields({
  state,
  compact = false,
}: {
  state: ReturnType<typeof useCrmCustomPrompt>;
  compact?: boolean;
}) {
  const uid = useId();
  const activePack =
    CRM_INDUSTRY_PACKS.find((p) => p.id === state.packId) ?? CRM_INDUSTRY_PACKS[0]!;
  const pct = Math.min(100, Math.round((state.budget.serialized.length / state.budget.maxLen) * 100));
  const customLineCount = state.draft.callCustomQuestions
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean).length;

  return (
    <div className={cn("grid min-w-0 gap-3.5", !compact && "gap-4")}>
      {/* Industry quick-start pack */}
      <div className="grid gap-2 rounded-xl border border-border bg-secondary/20 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Sparkles className="size-3.5 shrink-0 text-primary" aria-hidden />
            <span>Industry starter pack</span>
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal text-muted-foreground">
              {CRM_INDUSTRY_PACKS.length} industries
            </Badge>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Click chips below to toggle — never overwrites your text
          </span>
        </div>
        <div className={cn("grid gap-2", compact ? "grid-cols-1 sm:grid-cols-[220px_1fr]" : "grid-cols-1 md:grid-cols-[260px_1fr]")}>
          <SimpleSelect
            id={`${uid}-pack`}
            label="Pick industry"
            value={state.packId}
            onChange={(v) => state.setPackId(v)}
            options={CRM_INDUSTRY_PACKS.map((p) => ({ value: p.id, label: p.label }))}
          />
          <div className="grid content-end gap-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              Rule starters ({activePack.label})
            </p>
            <div className="flex flex-wrap gap-1.5">
              {activePack.rules.map((rule) => {
                const present = state.draft.instructions.toLowerCase().includes(rule.toLowerCase());
                return (
                  <button
                    key={rule}
                    type="button"
                    disabled={state.saving}
                    aria-pressed={present}
                    onClick={() => {
                      const res = toggleRuleInline(
                        state.draft.instructions,
                        rule,
                        state.budget.maxLen,
                      );
                      if (res.error) toast.warning(res.error);
                      else state.setDraft((d) => ({ ...d, instructions: res.next }));
                    }}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-left text-[11px] leading-tight transition-colors disabled:opacity-50",
                      present
                        ? "border-primary/50 bg-primary/15 text-primary hover:bg-primary/20"
                        : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground",
                    )}
                  >
                    {present ? "✓ " : "+ "}
                    {rule}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-column merged layout on desktop */}
      <div className={cn("grid min-w-0 gap-3.5", compact ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-2")}>
        {/* Left: Shared CRM Prompt & Context */}
        <div className="grid min-w-0 content-start gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor={`${uid}-ins`} className={compact ? "text-xs" : undefined}>
              Shared CRM custom prompt / instructions
            </Label>
            <Textarea
              id={`${uid}-ins`}
              rows={compact ? 3 : 4}
              maxLength={CRM_PROMPT_MAX_LEN}
              placeholder="Tone, sales focus, booking CTA, what to mention, and what never to say across every lead, customer & report..."
              value={state.draft.instructions}
              onChange={(e) =>
                state.setDraft((d) => ({ ...d, instructions: e.target.value }))
              }
              className="bg-background text-xs sm:text-sm"
            />
            {!compact && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {CRM_PROMPT_STARTERS.slice(0, 6).map((chip) => {
                  const present = state.draft.instructions.toLowerCase().includes(chip.toLowerCase());
                  return (
                    <button
                      key={chip}
                      type="button"
                      disabled={state.saving}
                      aria-pressed={present}
                      onClick={() => {
                        const res = toggleRuleInline(
                          state.draft.instructions,
                          chip,
                          state.budget.maxLen,
                        );
                        if (res.error) toast.warning(res.error);
                        else state.setDraft((d) => ({ ...d, instructions: res.next }));
                      }}
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[11px] transition-colors disabled:opacity-50",
                        present
                          ? "border-primary/50 bg-primary/15 text-primary"
                          : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground",
                      )}
                    >
                      {present ? "✓ " : "+ "}
                      {chip}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`${uid}-ctx`} className={compact ? "text-xs" : undefined}>
                Shared extra context (optional)
              </Label>
              <span className="text-[10px] tabular-nums text-muted-foreground">
                {state.draft.businessContext.length}/1200
              </span>
            </div>
            <Textarea
              id={`${uid}-ctx`}
              rows={compact ? 2 : 3}
              maxLength={1200}
              placeholder="Packages, timings, branches, service areas, policies, booking links, or key FAQs..."
              value={state.draft.businessContext}
              onChange={(e) =>
                state.setDraft((d) => ({ ...d, businessContext: e.target.value }))
              }
              className="bg-background text-xs sm:text-sm"
            />
          </div>
        </div>

        {/* Right: Merged Call Script Questions (synced everywhere!) */}
        <div className="grid min-w-0 content-start gap-2.5 rounded-xl border border-border bg-secondary/15 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
              <Phone className="size-3.5 shrink-0 text-primary" aria-hidden />
              Call script questions (shared across team)
            </span>
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal">
              {callSummaryLabel(state.draft)}
            </Badge>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_130px]">
            <SimpleSelect
              id={`${uid}-call-mode`}
              label="Question focus"
              value={state.draft.callQuestionMode}
              onChange={(v) =>
                state.setDraft((d) => ({
                  ...d,
                  callQuestionMode: v as CallScriptQuestionMode,
                }))
              }
              options={CALL_SCRIPT_QUESTION_MODES.map((m) => ({
                value: m.id,
                label: m.label,
              }))}
            />
            <SimpleSelect
              id={`${uid}-call-count`}
              label="Max questions"
              value={String(state.draft.callQuestionCount)}
              onChange={(v) =>
                state.setDraft((d) => ({
                  ...d,
                  callQuestionCount: Number(v),
                }))
              }
              options={["0", "1", "2", "3", "4", "5"].map((n) => ({
                value: n,
                label: n === "0" ? "0 (none)" : n,
              }))}
            />
          </div>

          {state.draft.callQuestionMode !== "none" && (
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={`${uid}-call-qs`} className="text-xs">
                  Custom questions (optional, one per line · {customLineCount}/6)
                </Label>
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {state.draft.callCustomQuestions.length}/800
                </span>
              </div>
              <Textarea
                id={`${uid}-call-qs`}
                rows={compact ? 3 : 4}
                maxLength={800}
                placeholder="Write only questions relevant to your real business & customers (one per line)."
                value={state.draft.callCustomQuestions}
                onChange={(e) =>
                  state.setDraft((d) => ({ ...d, callCustomQuestions: e.target.value }))
                }
                className="bg-background text-xs"
              />
              <div className="flex flex-wrap gap-1.5">
                {activePack.callQuestions.map((q) => {
                  const present = state.draft.callCustomQuestions
                    .split(/\r?\n/)
                    .some((l) => l.trim().toLowerCase() === q.toLowerCase());
                  return (
                    <button
                      key={q}
                      type="button"
                      disabled={state.saving}
                      aria-pressed={present}
                      onClick={() => {
                        const res = toggleQuestionLine(state.draft.callCustomQuestions, q, 800);
                        if (res.error) toast.warning(res.error);
                        else state.setDraft((d) => ({ ...d, callCustomQuestions: res.next }));
                      }}
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-left text-[11px] leading-tight transition-colors disabled:opacity-50",
                        present
                          ? "border-primary/50 bg-primary/15 text-primary"
                          : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground",
                      )}
                    >
                      {present ? "✓ " : "+ "}
                      {q}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Combined budget bar + Save actions */}
      <div className="grid gap-2 border-t border-border/60 pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span
            className={cn(
              "tabular-nums",
              state.budget.tooLong ? "font-semibold text-destructive" : "text-muted-foreground",
            )}
          >
            Combined budget: {state.budget.serialized.length}/{state.budget.maxLen} chars
            {state.budget.tooLong
              ? ` (shorten by ${state.budget.serialized.length - state.budget.maxLen})`
              : " · Saved once, synced across all leads, customers & devices"}
          </span>
          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-secondary">
            <div
              className={cn(
                "h-full transition-all duration-200",
                state.budget.tooLong ? "bg-destructive" : pct > 85 ? "bg-warning" : "bg-primary",
              )}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size={compact ? "sm" : "default"}
            variant="hero"
            disabled={state.saving || !state.dirty || state.budget.tooLong}
            onClick={() => void state.save()}
          >
            {state.saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
            {compact ? "Save for all CRM" : "Save CRM AI settings"}
          </Button>
          {state.hasSavedPrompt && (
            <Button
              type="button"
              size={compact ? "sm" : "default"}
              variant="outline"
              disabled={state.saving}
              onClick={() => void state.save(EMPTY_DRAFT)}
            >
              <RotateCcw className="size-3.5" /> Reset all
            </Button>
          )}
          {state.dirty && !state.budget.tooLong && (
            <span className="text-xs text-muted-foreground">Unsaved edits apply on your next run</span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Dedicated full-width merged Shared CRM Custom Prompt & Call Script editor on the CRM Dashboard. */
export function CrmCustomPromptCard({ businessId }: { businessId: string }) {
  const state = useCrmCustomPrompt(businessId);

  if (state.query.isLoading && !state.loaded) {
    return (
      <SectionCard
        title="CRM AI Instructions & Call Questions"
        description="One shared workspace for your CRM custom prompt, industry starters, and call script discovery questions."
      >
        <div className="h-28 animate-pulse rounded-xl bg-muted/40" />
      </SectionCard>
    );
  }

  if (state.query.error) {
    return (
      <SectionCard title="CRM AI Instructions & Call Questions">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className="text-destructive">Shared CRM AI settings couldn&apos;t be loaded.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void state.query.refetch()}>
            Retry
          </Button>
        </div>
      </SectionCard>
    );
  }

  if (!state.canEdit && !state.hasSavedPrompt) return null;

  return (
    <SectionCard
      title="CRM AI Instructions & Call Questions"
      description="Shared across every lead, customer, WhatsApp/email draft, call script, and pipeline report — synced with AI Task Settings → CRM."
    >
      {!state.canEdit ? (
        <ReadOnlyPromptView state={state} />
      ) : (
        <MergedPromptFields state={state} />
      )}
    </SectionCard>
  );
}

function ReadOnlyPromptView({ state }: { state: ReturnType<typeof useCrmCustomPrompt> }) {
  const hasAnything =
    state.draft.instructions.trim() ||
    state.draft.businessContext.trim() ||
    state.hasCustomCall;
  if (!hasAnything) {
    return (
      <p className="text-xs text-muted-foreground">
        No shared CRM instructions or custom call questions set yet. A business owner or CRM manager can configure them in CRM Dashboard → CRM AI Instructions &amp; Call Questions.
      </p>
    );
  }
  return (
    <div className="space-y-3 rounded-xl border border-border bg-secondary/20 p-3 text-xs">
      <p className="flex items-center gap-1.5 font-medium text-muted-foreground">
        <Lock className="size-3.5 shrink-0" aria-hidden />
        Managed by your business owner or CRM manager (applied automatically to all CRM AI drafts).
      </p>
      {state.draft.instructions.trim() && (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Custom prompt / instructions
          </p>
          <p className="mt-1 whitespace-pre-wrap text-foreground/90">{state.draft.instructions}</p>
        </div>
      )}
      {state.draft.businessContext.trim() && (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Shared extra context
          </p>
          <p className="mt-1 whitespace-pre-wrap text-foreground/90">{state.draft.businessContext}</p>
        </div>
      )}
      {state.hasCustomCall && (
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            Call script questions ({callSummaryLabel(state.draft)})
          </p>
          {state.draft.callCustomQuestions.trim() && (
            <p className="mt-1 whitespace-pre-wrap text-foreground/90">
              {state.draft.callCustomQuestions}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Compact unified CRM Custom Prompt + Call Script Questions panel embedded inside every CRM AI Assistant. */
export function CrmCustomPromptInline({
  state,
  defaultOpen = false,
}: {
  state: ReturnType<typeof useCrmCustomPrompt>;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);

  if (state.query.error) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs"
      >
        <span className="text-destructive">Shared CRM instructions couldn&apos;t load.</span>
        <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => void state.query.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  if (!state.loaded) {
    return <div className="h-10 animate-pulse rounded-lg bg-muted/40" />;
  }

  return (
    <details
      open={open || state.dirty || defaultOpen}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      className="group overflow-hidden rounded-xl border border-border bg-secondary/15"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 text-xs font-medium text-foreground hover:bg-secondary/35 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <BrainCircuit className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span className="truncate font-semibold">Shared prompt &amp; call questions</span>
          {state.dirty ? (
            <Badge variant="outline" className="border-warning/50 bg-warning-container px-1.5 py-0 text-[10px] text-foreground">
              Unsaved
            </Badge>
          ) : state.hasSavedPrompt ? (
            <Badge variant="outline" className="border-primary/40 bg-primary/10 px-1.5 py-0 text-[10px] text-primary">
              Active
            </Badge>
          ) : null}
          <Badge variant="outline" className="px-1.5 py-0 text-[10px] font-normal text-muted-foreground">
            Call: {callSummaryLabel(state.draft)}
          </Badge>
        </span>
        <ChevronDown
          className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0"
          aria-hidden
        />
      </summary>
      <div className="border-t border-border/70 p-3 text-xs">
        {!state.canEdit ? (
          <ReadOnlyPromptView state={state} />
        ) : (
          <MergedPromptFields state={state} compact />
        )}
      </div>
    </details>
  );
}
