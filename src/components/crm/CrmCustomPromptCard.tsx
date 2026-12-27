import { useCallback, useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from "react";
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
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, SimpleSelect } from "@/components/manage/shared";
import { errorText } from "@/components/people/usePeopleRefs";
import { getCrmCustomPrompt, saveCrmCustomPrompt } from "@/lib/crm.functions";
import {
  CALL_SCRIPT_QUESTION_MODES,
  CRM_CALL_QUESTIONS_MAX_LEN,
  CRM_CONTEXT_MAX_LEN,
  CRM_MAX_CALL_QUESTION_COUNT,
  CRM_MAX_CUSTOM_QUESTIONS,
  CRM_PROMPT_MAX_LEN,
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

const CALL_QUESTION_STARTERS = [
  "Which service or option are you most interested in?",
  "What date, time, or timeframe works best for you?",
  "Is there anything specific you'd like us to keep in mind?",
  "Would you like us to share options or arrange a visit/call?",
  "What is the best time and way to keep in touch?",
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

function parseCustomQuestionLines(raw: string): string[] {
  return raw
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim().replace(/^[-•]\s*/, ""))
    .filter(Boolean);
}

function findRuleRange(current: string, rule: string): { start: number; end: number } | null {
  const idx = current.toLowerCase().indexOf(rule.toLowerCase());
  if (idx < 0) return null;
  return { start: idx, end: idx + rule.length };
}

function toggleRuleInline(
  current: string,
  rule: string,
  maxLen: number,
): { next: string; error?: string } {
  const match = findRuleRange(current, rule);
  if (match) {
    const before = current.slice(0, match.start);
    const after = current.slice(match.end);
    const trimBefore = before.replace(/[ \t]+$/, "");
    const trimAfter = after.replace(/^[ \t]+/, "");
    let joined: string;
    if (!trimBefore) {
      joined = trimAfter;
    } else if (!trimAfter) {
      joined = trimBefore;
    } else if (before.endsWith("\n") || after.startsWith("\n")) {
      joined = `${trimBefore}${trimAfter}`;
    } else if (/^[,.;:!?\])]/.test(trimAfter)) {
      joined = `${trimBefore}${trimAfter}`;
    } else {
      joined = `${trimBefore} ${trimAfter}`;
    }
    return { next: joined.replace(/\n{3,}/g, "\n\n").trim() };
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
  maxLen = CRM_CALL_QUESTIONS_MAX_LEN,
): { next: string; error?: string } {
  const lines = current
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const idx = lines.findIndex(
    (l) => l.replace(/^[-•]\s*/, "").toLowerCase() === question.toLowerCase(),
  );
  if (idx >= 0) {
    lines.splice(idx, 1);
    return { next: lines.join("\n") };
  }
  if (lines.length >= CRM_MAX_CUSTOM_QUESTIONS) {
    return {
      next: current,
      error: `Up to ${CRM_MAX_CUSTOM_QUESTIONS} custom call questions can be saved.`,
    };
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

  const [draft, setDraftState] = useState<CrmPromptDraft>(EMPTY_DRAFT);
  const [baseline, setBaseline] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const bizRef = useRef(businessId);
  const latestDraftRef = useRef<CrmPromptDraft>(EMPTY_DRAFT);
  const baselineRef = useRef("");
  const loadedRef = useRef(false);

  const setDraft = useCallback<Dispatch<SetStateAction<CrmPromptDraft>>>((action) => {
    setDraftState((prev) => {
      const next = typeof action === "function" ? action(prev) : action;
      latestDraftRef.current = next;
      return next;
    });
  }, []);

  useEffect(() => {
    if (bizRef.current !== businessId) {
      bizRef.current = businessId;
      latestDraftRef.current = EMPTY_DRAFT;
      baselineRef.current = "";
      loadedRef.current = false;
      setDraftState(EMPTY_DRAFT);
      setBaseline("");
      setLoaded(false);
      setSaving(false);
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
    const isClean =
      !loadedRef.current || JSON.stringify(latestDraftRef.current) === baselineRef.current;
    if (isClean) {
      if (
        !loadedRef.current ||
        snap !== baselineRef.current ||
        snap !== JSON.stringify(latestDraftRef.current)
      ) {
        latestDraftRef.current = next;
        baselineRef.current = snap;
        loadedRef.current = true;
        setDraftState(next);
        setBaseline(snap);
        setLoaded(true);
      }
    }
  }, [query.data]);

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

  async function save(next: CrmPromptDraft = latestDraftRef.current): Promise<boolean> {
    const sentDraft: CrmPromptDraft = { ...next };
    const questionLines = parseCustomQuestionLines(sentDraft.callCustomQuestions);
    if (questionLines.length > CRM_MAX_CUSTOM_QUESTIONS) {
      toast.error(
        `Up to ${CRM_MAX_CUSTOM_QUESTIONS} custom call questions can be saved (${questionLines.length} entered). Remove ${questionLines.length - CRM_MAX_CUSTOM_QUESTIONS} line(s) first.`,
      );
      return false;
    }

    const sentSnap = JSON.stringify(sentDraft);
    const targetBusinessId = businessId;
    setSaving(true);
    try {
      const saved = await saveFn({
        data: {
          businessId: targetBusinessId,
          businessContext: sentDraft.businessContext.trim().slice(0, CRM_CONTEXT_MAX_LEN),
          instructions: sentDraft.instructions.trim().slice(0, CRM_PROMPT_MAX_LEN),
          callQuestionMode: sentDraft.callQuestionMode,
          callQuestionCount: sentDraft.callQuestionCount,
          callCustomQuestions: sentDraft.callCustomQuestions
            .trim()
            .slice(0, CRM_CALL_QUESTIONS_MAX_LEN),
        },
      });
      if (bizRef.current === targetBusinessId) {
        const savedSnap = JSON.stringify(saved);
        baselineRef.current = savedSnap;
        loadedRef.current = true;
        setBaseline(savedSnap);
        setLoaded(true);
        if (JSON.stringify(latestDraftRef.current) === sentSnap) {
          latestDraftRef.current = saved;
          setDraftState(saved);
        }
      }
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["crm-custom-prompt", targetBusinessId] }),
        qc.invalidateQueries({ queryKey: ["business-ai-task-settings", targetBusinessId] }),
      ]);
      toast.success("Shared CRM AI instructions & call questions saved");
      return true;
    } catch (e) {
      toast.error(errorText(e));
      return false;
    } finally {
      if (bizRef.current === targetBusinessId) setSaving(false);
    }
  }

  return {
    query,
    draft,
    setDraft,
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
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const customLineCount = parseCustomQuestionLines(state.draft.callCustomQuestions).length;
  const tooManyQuestions = customLineCount > CRM_MAX_CUSTOM_QUESTIONS;
  const zeroMaxWarning =
    state.draft.callQuestionCount === 0 &&
    state.draft.callQuestionMode !== "none" &&
    state.draft.callQuestionMode !== "custom_only";
  const visibleStarters = compact ? CRM_PROMPT_STARTERS.slice(0, 6) : CRM_PROMPT_STARTERS;

  return (
    <div className={cn("grid min-w-0 gap-3.5", !compact && "gap-4")}>
      <p className="text-xs text-muted-foreground">
        Works automatically for any business — adapts to your saved description, category, services, and each contact&apos;s CRM history.
      </p>

      {/* Main 2-column merged layout on desktop */}
      <div className={cn("grid min-w-0 gap-3.5", compact ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-2")}>
        {/* Left: Shared CRM Prompt & Context */}
        <div className="grid min-w-0 content-start gap-3">
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`${uid}-ins`} className={compact ? "text-xs" : undefined}>
                Shared CRM custom prompt / instructions
              </Label>
              {state.draft.instructions.length > 0 && (
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {state.draft.instructions.length} chars
                </span>
              )}
            </div>
            <Textarea
              id={`${uid}-ins`}
              rows={compact ? 3 : 4}
              maxLength={CRM_PROMPT_MAX_LEN}
              placeholder="Tone, sales focus, preferred CTA, what to mention, and what never to say across every lead, customer & report..."
              value={state.draft.instructions}
              onChange={(e) =>
                state.setDraft((d) => ({ ...d, instructions: e.target.value }))
              }
              className="bg-background text-xs sm:text-sm"
            />
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {visibleStarters.map((chip) => {
                const present = findRuleRange(state.draft.instructions, chip) !== null;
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
                        CRM_PROMPT_MAX_LEN,
                      );
                      if (res.error) toast.warning(res.error);
                      else state.setDraft((d) => ({ ...d, instructions: res.next }));
                    }}
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-left text-[11px] leading-tight transition-colors disabled:opacity-50",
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
          </div>

          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`${uid}-ctx`} className={compact ? "text-xs" : undefined}>
                Shared extra context (optional)
              </Label>
              {state.draft.businessContext.length > 0 && (
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {state.draft.businessContext.length} chars
                </span>
              )}
            </div>
            <Textarea
              id={`${uid}-ctx`}
              rows={compact ? 2 : 3}
              maxLength={CRM_CONTEXT_MAX_LEN}
              placeholder="Offerings, timings, branches, service areas, policies, booking links, or key FAQs..."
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
              options={Array.from({ length: CRM_MAX_CALL_QUESTION_COUNT + 1 }, (_, i) => ({
                value: String(i),
                label: i === 0 ? "0 (none)" : String(i),
              }))}
            />
          </div>

          {zeroMaxWarning && (
            <p
              role="status"
              className="rounded-lg border border-warning/50 bg-warning-container/60 px-2.5 py-2 text-[11px] text-foreground"
            >
              Max questions is 0, so custom questions won&apos;t be asked unless you set Max questions to 1 or more, or switch Question focus to &ldquo;Only my custom questions&rdquo;.
            </p>
          )}

          {state.draft.callQuestionMode !== "none" && (
            <div className="grid gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={`${uid}-call-qs`} className="text-xs">
                  Custom questions (optional, one per line
                  {customLineCount > 0 ? ` · ${customLineCount}/${CRM_MAX_CUSTOM_QUESTIONS}` : ""})
                </Label>
                {state.draft.callCustomQuestions.length > 0 && (
                  <span className="text-[10px] tabular-nums text-muted-foreground">
                    {state.draft.callCustomQuestions.length} chars
                  </span>
                )}
              </div>
              <Textarea
                id={`${uid}-call-qs`}
                rows={compact ? 3 : 4}
                maxLength={CRM_CALL_QUESTIONS_MAX_LEN}
                aria-invalid={tooManyQuestions || undefined}
                placeholder="Write only questions relevant to your business & customers (one per line)."
                value={state.draft.callCustomQuestions}
                onChange={(e) =>
                  state.setDraft((d) => ({ ...d, callCustomQuestions: e.target.value }))
                }
                className={cn("bg-background text-xs", tooManyQuestions && "border-destructive")}
              />
              {tooManyQuestions && (
                <p role="alert" className="text-[11px] text-destructive">
                  You entered {customLineCount} questions. Keep up to {CRM_MAX_CUSTOM_QUESTIONS} lines before saving (remove {customLineCount - CRM_MAX_CUSTOM_QUESTIONS}).
                </p>
              )}
              <div className="flex flex-wrap gap-1.5">
                {CALL_QUESTION_STARTERS.map((q) => {
                  const present = parseCustomQuestionLines(state.draft.callCustomQuestions).some(
                    (l) => l.toLowerCase() === q.toLowerCase(),
                  );
                  return (
                    <button
                      key={q}
                      type="button"
                      disabled={state.saving}
                      aria-pressed={present}
                      onClick={() => {
                        const res = toggleQuestionLine(
                          state.draft.callCustomQuestions,
                          q,
                          CRM_CALL_QUESTIONS_MAX_LEN,
                        );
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

      {/* Save actions */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border/60 pt-2.5">
        <Button
          type="button"
          size={compact ? "sm" : "default"}
          variant="hero"
          disabled={state.saving || !state.dirty || tooManyQuestions}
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
            onClick={() => setConfirmResetOpen(true)}
          >
            <RotateCcw className="size-3.5" /> Reset all
          </Button>
        )}
        {state.dirty && (
          <span className="text-xs text-muted-foreground">Unsaved edits apply on your next run</span>
        )}
      </div>

      <ConfirmActionDialog
        open={confirmResetOpen}
        onOpenChange={setConfirmResetOpen}
        title="Reset all shared CRM AI settings?"
        description="This will clear the shared custom prompt, extra context, and all custom call script questions for everyone in this business."
        confirmLabel="Reset all"
        destructive
        busy={state.saving}
        onConfirm={async () => {
          const ok = await state.save(EMPTY_DRAFT);
          if (ok) setConfirmResetOpen(false);
        }}
      />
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
        description="One shared workspace for your CRM custom prompt and call script discovery questions."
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
        No shared CRM instructions or custom call questions set yet. Ask your business owner or CRM manager to update these settings (in CRM Dashboard → CRM AI Instructions &amp; Call Questions, if enabled).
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
}: {
  state: ReturnType<typeof useCrmCustomPrompt>;
}) {
  const [open, setOpen] = useState(false);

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
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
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
