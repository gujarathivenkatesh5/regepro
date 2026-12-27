import { useEffect, useId, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { BrainCircuit, ChevronDown, Loader2, Lock, RotateCcw, Save } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard } from "@/components/manage/shared";
import { errorText } from "@/components/people/usePeopleRefs";
import { getCrmCustomPrompt, saveCrmCustomPrompt } from "@/lib/crm.functions";

export const CRM_PROMPT_STARTERS = [
  "Keep messages short, polite, and easy to reply to.",
  "Write naturally in the selected language without slang.",
  "Never offer discounts or invent prices.",
  "Invite them to reply with a convenient time or question.",
  "Keep the tone warm, respectful, and pressure-free.",
  "Use only our saved description and listed services.",
  "Use clear placeholders whenever details are missing.",
] as const;

function toggleInstructionRule(current: string, rule: string, maxLen: number): { next: string; error?: string } {
  const escaped = rule.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const removeRe = new RegExp(`(?:^|\\s+)${escaped}(?=\\s|$)`, "i");
  if (removeRe.test(current)) {
    return { next: current.replace(removeRe, " ").replace(/\s{2,}/g, " ").trim() };
  }
  const base = current.trim();
  const next = base ? `${base} ${rule}` : rule;
  if (next.length > maxLen) {
    return { next: current, error: `Not enough space left (${current.length}/${maxLen} characters). Shorten the text first.` };
  }
  return { next };
}

export type CrmCustomPromptState = {
  businessContext: string;
  instructions: string;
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

  const [draft, setDraft] = useState({ businessContext: "", instructions: "" });
  const [baseline, setBaseline] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const bizRef = useRef(businessId);

  useEffect(() => {
    if (bizRef.current !== businessId) {
      bizRef.current = businessId;
      setDraft({ businessContext: "", instructions: "" });
      setBaseline("");
      setLoaded(false);
    }
  }, [businessId]);

  useEffect(() => {
    if (!query.data) return;
    const next = {
      businessContext: query.data.businessContext,
      instructions: query.data.instructions,
    };
    const snap = JSON.stringify(next);
    if (!loaded || JSON.stringify(draft) === baseline) {
      setDraft(next);
      setBaseline(snap);
      setLoaded(true);
    }
  }, [query.data, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = loaded && JSON.stringify(draft) !== baseline;
  const canEdit = query.data?.canEdit === true;
  const hasSavedPrompt = Boolean(
    query.data?.instructions.trim() || query.data?.businessContext.trim(),
  );

  async function save(next: { businessContext: string; instructions: string } = draft) {
    const targetBusinessId = businessId;
    setSaving(true);
    try {
      const saved = await saveFn({
        data: {
          businessId: targetBusinessId,
          businessContext: next.businessContext.trim().slice(0, 1200),
          instructions: next.instructions.trim().slice(0, 2000),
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
      toast.success("Shared CRM custom prompt saved for all leads, customers & reports");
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
    loaded,
    dirty,
    saving,
    canEdit,
    hasSavedPrompt,
    save,
  };
}

function StarterChips({
  disabled,
  current,
  maxLen,
  onChange,
}: {
  disabled: boolean;
  current: string;
  maxLen: number;
  onChange: (next: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="mr-0.5 text-[11px] font-medium text-muted-foreground">Quick toggle:</span>
      {CRM_PROMPT_STARTERS.map((chip) => {
        const present = current.toLowerCase().includes(chip.toLowerCase());
        return (
          <button
            key={chip}
            type="button"
            disabled={disabled}
            aria-pressed={present}
            onClick={() => {
              const res = toggleInstructionRule(current, chip, maxLen);
              if (res.error) toast.warning(res.error);
              else onChange(res.next);
            }}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-colors disabled:opacity-50 ${
              present
                ? "border-primary/50 bg-primary/15 text-primary hover:bg-primary/20"
                : "border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground"
            }`}
          >
            {present ? "✓ " : "+ "}
            {chip}
          </button>
        );
      })}
    </div>
  );
}

/** Dedicated full-width Shared CRM Custom Prompt editor on the CRM Dashboard. */
export function CrmCustomPromptCard({ businessId }: { businessId: string }) {
  const uid = useId();
  const state = useCrmCustomPrompt(businessId);

  if (state.query.isLoading && !state.loaded) {
    return (
      <SectionCard
        title="CRM Custom Prompt"
        description="One shared instruction area applied to every lead, customer, outreach draft, and pipeline report."
      >
        <div className="h-24 animate-pulse rounded-xl bg-muted/40" />
      </SectionCard>
    );
  }

  if (state.query.error) {
    return (
      <SectionCard title="CRM Custom Prompt">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className="text-destructive">Shared CRM custom prompt couldn&apos;t be loaded.</p>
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
      title="CRM Custom Prompt (shared across all CRM)"
      description="Applies automatically to every lead, customer, WhatsApp/email draft, proposal, refinement, and pipeline insight. Synced with AI Task Settings → CRM."
    >
      {!state.canEdit ? (
        <div className="space-y-3 rounded-xl border border-border bg-secondary/25 p-3.5 text-sm">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <Lock className="size-3.5 shrink-0" aria-hidden />
            Managed by your business owner or CRM manager (applied automatically to all CRM AI drafts).
          </p>
          {state.draft.instructions.trim() && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Custom prompt / instructions
              </p>
              <p className="mt-1 whitespace-pre-wrap text-foreground/90">{state.draft.instructions}</p>
            </div>
          )}
          {state.draft.businessContext.trim() && (
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Shared extra context
              </p>
              <p className="mt-1 whitespace-pre-wrap text-foreground/90">{state.draft.businessContext}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor={`${uid}-instructions`}>Custom CRM instructions / prompt</Label>
            <Textarea
              id={`${uid}-instructions`}
              rows={4}
              maxLength={2000}
              placeholder="Tell the CRM AI Assistant how to talk to leads and customers — e.g. tone, sales pitch focus, CTA style, what to mention, and what never to say..."
              value={state.draft.instructions}
              onChange={(e) =>
                state.setDraft((d) => ({ ...d, instructions: e.target.value }))
              }
            />
            <p className="text-xs text-muted-foreground">
              {state.draft.instructions.length}/2000 · Applies to all CRM leads, customers, drafts, and pipeline insights. Never overrides honesty, facts-only, or consent rules.
            </p>
            <StarterChips
              disabled={state.saving}
              current={state.draft.instructions}
              maxLen={2000}
              onChange={(next) =>
                state.setDraft((d) => ({ ...d, instructions: next }))
              }
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor={`${uid}-context`}>Shared CRM extra context (optional)</Label>
            <Textarea
              id={`${uid}-context`}
              rows={3}
              maxLength={1200}
              placeholder="e.g. Key packages, timings, service areas, links, booking process, or FAQs every CRM draft should know..."
              value={state.draft.businessContext}
              onChange={(e) =>
                state.setDraft((d) => ({ ...d, businessContext: e.target.value }))
              }
            />
            <p className="text-xs text-muted-foreground">
              {state.draft.businessContext.length}/1200 · Shared background facts used alongside your Business Setup description and services.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="hero"
              disabled={state.saving || !state.dirty}
              onClick={() => void state.save()}
            >
              {state.saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              Save CRM prompt
            </Button>
            {state.hasSavedPrompt && (
              <Button
                type="button"
                variant="outline"
                disabled={state.saving}
                onClick={() => void state.save({ businessContext: "", instructions: "" })}
              >
                <RotateCcw className="size-4" /> Clear
              </Button>
            )}
            {state.dirty && (
              <span className="text-xs text-muted-foreground">Unsaved changes</span>
            )}
          </div>
        </div>
      )}
    </SectionCard>
  );
}

/** Compact shared CRM Custom Prompt block embedded inside every CRM AI Assistant panel. */
export function CrmCustomPromptInline({
  state,
}: {
  state: ReturnType<typeof useCrmCustomPrompt>;
}) {
  const uid = useId();
  const [open, setOpen] = useState(false);

  if (state.query.error) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs">
        <span className="text-destructive">Shared CRM custom prompt couldn&apos;t load.</span>
        <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => void state.query.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  if (!state.loaded) {
    return <div className="h-10 animate-pulse rounded-lg bg-muted/40" />;
  }

  const combinedPreview =
    state.draft.instructions.trim() || state.draft.businessContext.trim();

  return (
    <details
      open={open || state.dirty}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      className="group overflow-hidden rounded-xl border border-border bg-secondary/20"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-xs font-medium text-foreground hover:bg-secondary/40 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-1.5">
          <BrainCircuit className="size-3.5 shrink-0 text-primary" aria-hidden />
          <span className="truncate">CRM custom prompt (same for all CRM)</span>
          {state.dirty ? (
            <Badge variant="outline" className="border-warning/50 bg-warning-container px-1.5 py-0 text-[10px] text-foreground">
              Unsaved
            </Badge>
          ) : state.hasSavedPrompt ? (
            <Badge variant="outline" className="border-primary/40 bg-primary/10 px-1.5 py-0 text-[10px] text-primary">
              Active
            </Badge>
          ) : (
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] text-muted-foreground">
              Optional
            </Badge>
          )}
        </span>
        <ChevronDown
          className="size-3.5 shrink-0 -rotate-90 text-muted-foreground transition-transform duration-150 group-open:rotate-0"
          aria-hidden
        />
      </summary>
      <div className="grid gap-2.5 border-t border-border/70 p-3 text-xs">
        {!state.canEdit ? (
          combinedPreview ? (
            <div className="space-y-2">
              <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <Lock className="size-3 shrink-0" aria-hidden />
                Managed by owner / CRM manager — applied to all leads, customers &amp; reports.
              </p>
              {state.draft.instructions.trim() && (
                <p className="whitespace-pre-wrap rounded-lg border border-border bg-background px-2.5 py-2 text-foreground/90">
                  {state.draft.instructions}
                </p>
              )}
              {state.draft.businessContext.trim() && (
                <p className="whitespace-pre-wrap rounded-lg border border-border bg-background px-2.5 py-2 text-foreground/90">
                  {state.draft.businessContext}
                </p>
              )}
            </div>
          ) : (
            <p className="text-muted-foreground">
              No shared CRM custom prompt set yet. An owner or CRM manager can set it in CRM Dashboard → CRM Custom Prompt.
            </p>
          )
        ) : (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor={`${uid}-ins`} className="text-xs">
                Shared CRM instructions / prompt (all leads, customers &amp; reports)
              </Label>
              <Textarea
                id={`${uid}-ins`}
                rows={3}
                maxLength={2000}
                placeholder="e.g. Your tone, key points to mention, how to follow up, what never to promise, and preferred call to action..."
                value={state.draft.instructions}
                onChange={(e) =>
                  state.setDraft((d) => ({ ...d, instructions: e.target.value }))
                }
                className="bg-background text-xs"
              />
              <StarterChips
                disabled={state.saving}
                current={state.draft.instructions}
                maxLen={2000}
                onChange={(next) =>
                  state.setDraft((d) => ({ ...d, instructions: next }))
                }
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor={`${uid}-ctx`} className="text-xs">
                Shared extra context (optional)
              </Label>
              <Textarea
                id={`${uid}-ctx`}
                rows={2}
                maxLength={1200}
                placeholder="Shared background facts for every CRM draft (packages, turnaround times, target verticals)..."
                value={state.draft.businessContext}
                onChange={(e) =>
                  state.setDraft((d) => ({ ...d, businessContext: e.target.value }))
                }
                className="bg-background text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-muted-foreground">
                {state.dirty
                  ? "Unsaved edits apply to your next run — click Save for all CRM to keep everywhere."
                  : `${state.draft.instructions.length}/2000 instructions · ${state.draft.businessContext.length}/1200 context`}
              </span>
              <div className="flex items-center gap-1.5">
                {state.hasSavedPrompt && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs"
                    disabled={state.saving}
                    onClick={() => void state.save({ businessContext: "", instructions: "" })}
                  >
                    Clear
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="hero"
                  className="h-7 text-xs"
                  disabled={state.saving || !state.dirty}
                  onClick={() => void state.save()}
                >
                  {state.saving ? <Loader2 className="size-3 animate-spin" /> : <Save className="size-3" />}
                  Save for all CRM
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
