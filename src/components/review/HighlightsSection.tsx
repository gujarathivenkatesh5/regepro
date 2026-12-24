import { useMemo, useState } from "react";
import { Check, ChevronDown, ChevronUp, Plus, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { chipBase, chipOff, chipOn } from "@/components/review/styles/shared";
import type { ReviewWriterState } from "@/components/review/useReviewWriterState";
import { cn } from "@/lib/utils";

const INITIAL_HIGHLIGHTS_SHOWN = 10;

type HighlightsSectionProps = {
  s: ReviewWriterState;
  /** Optional callback fired when any highlight chip is toggled (e.g. advancing chat turns). */
  onPick?: () => void;
  /** Compact chip padding for dense styles (Quick, Voice, Chat, Emoji). */
  compact?: boolean;
  /** Hide the prompt heading when the parent already displays one (e.g. chat bubble). */
  hidePrompt?: boolean;
  /** Number of highlights visible before clicking "Show more". */
  initialCount?: number;
};

/**
 * Shared mobile-first "Quick highlights" picker used across all public review page styles.
 * - Shows ~8–12 highest-relevance highlights initially.
 * - Organizes expanded options into collapsible attribute groups.
 * - Supports multi-select, skip, and an optional customer-confirmed "Other" highlight.
 */
export function HighlightsSection({
  s,
  onPick,
  compact = false,
  hidePrompt = false,
  initialCount = INITIAL_HIGHLIGHTS_SHOWN,
}: HighlightsSectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [otherOpen, setOtherOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const visibleAspects = useMemo(() => {
    if (expanded || s.dynamicAspects.length <= initialCount) return s.dynamicAspects;
    const base = s.dynamicAspects.slice(0, initialCount);
    const seen = new Set(base.map((a) => a.label));
    // Always keep any already-selected highlight visible even when collapsed.
    const pinned = s.dynamicAspects.filter((a) => s.pickedAspects.includes(a.label) && !seen.has(a.label));
    return pinned.length ? [...base, ...pinned] : base;
  }, [s.dynamicAspects, expanded, initialCount, s.pickedAspects]);

  const hiddenCount = Math.max(0, s.dynamicAspects.length - visibleAspects.length);

  const grouped = useMemo(() => {
    const map = new Map<string, typeof visibleAspects>();
    for (const item of visibleAspects) {
      const list = map.get(item.section) ?? [];
      list.push(item);
      map.set(item.section, list);
    }
    return [...map.entries()];
  }, [visibleAspects]);

  if (s.dynamicAspects.length === 0) return null;

  const chipClass = compact ? "min-h-9 px-3 text-xs" : "";
  const toggleGroup = (sec: string) =>
    setCollapsedGroups((cur) => ({ ...cur, [sec]: !cur[sec] }));

  return (
    <fieldset className="grid min-w-0 gap-2.5">
      {!hidePrompt && (
        <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {s.copy.aspectsPrompt}
        </legend>
      )}

      {expanded && grouped.length > 1 ? (
        <div className="grid min-w-0 gap-2">
          {grouped.map(([sec, items]) => {
            const isClosed = Boolean(collapsedGroups[sec]);
            const selectedInGroup = items.filter((a) => s.pickedAspects.includes(a.label)).length;
            return (
              <div
                key={sec}
                className="min-w-0 rounded-xl border border-border/70 bg-card/50 px-3 py-2"
              >
                <button
                  type="button"
                  aria-expanded={!isClosed}
                  onClick={() => toggleGroup(sec)}
                  className="flex w-full min-w-0 items-center justify-between gap-2 text-left text-xs font-semibold text-foreground"
                >
                  <span className="truncate">{sec}</span>
                  <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                    {selectedInGroup > 0 && (
                      <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-primary">
                        {selectedInGroup}
                      </span>
                    )}
                    <span>{items.length}</span>
                    {isClosed ? (
                      <ChevronDown className="size-3.5" aria-hidden />
                    ) : (
                      <ChevronUp className="size-3.5" aria-hidden />
                    )}
                  </span>
                </button>
                {!isClosed && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {items.map((a) => {
                      const on = s.pickedAspects.includes(a.label);
                      return (
                        <button
                          key={a.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => {
                            s.toggleAspect(a.label);
                            onPick?.();
                          }}
                          className={cn(chipBase, chipClass, on ? chipOn : chipOff)}
                        >
                          {on ? (
                            <Check className="size-3.5 text-primary" aria-hidden />
                          ) : (
                            <Plus className="size-3.5 text-primary/70" aria-hidden />
                          )}
                          <span>{a.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {visibleAspects.map((a) => {
            const on = s.pickedAspects.includes(a.label);
            return (
              <button
                key={a.id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  s.toggleAspect(a.label);
                  onPick?.();
                }}
                className={cn(chipBase, chipClass, on ? chipOn : chipOff)}
              >
                {on ? (
                  <Check className="size-3.5 text-primary" aria-hidden />
                ) : (
                  <Plus className="size-3.5 text-primary/70" aria-hidden />
                )}
                <span>{a.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            aria-expanded={otherOpen}
            onClick={() => setOtherOpen((v) => !v)}
            className={cn(
              chipBase,
              chipClass,
              s.otherHighlight.trim() ? chipOn : "border-dashed border-border/80 bg-transparent text-muted-foreground hover:border-primary/45 hover:text-foreground",
            )}
          >
            {otherOpen ? (
              <X className="size-3.5" aria-hidden />
            ) : (
              <Plus className="size-3.5 text-primary/70" aria-hidden />
            )}
            <span>{s.otherHighlight.trim() ? `Other: ${s.otherHighlight.trim().slice(0, 22)}${s.otherHighlight.trim().length > 22 ? "…" : ""}` : "Other"}</span>
          </button>
        </div>
      )}

      {expanded && grouped.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-expanded={otherOpen}
            onClick={() => setOtherOpen((v) => !v)}
            className={cn(
              chipBase,
              chipClass,
              s.otherHighlight.trim() ? chipOn : "border-dashed border-border/80 bg-transparent text-muted-foreground hover:border-primary/45 hover:text-foreground",
            )}
          >
            {otherOpen ? (
              <X className="size-3.5" aria-hidden />
            ) : (
              <Plus className="size-3.5 text-primary/70" aria-hidden />
            )}
            <span>{s.otherHighlight.trim() ? `Other: ${s.otherHighlight.trim().slice(0, 22)}${s.otherHighlight.trim().length > 22 ? "…" : ""}` : "Other"}</span>
          </button>
        </div>
      )}

      {otherOpen && (
        <div className="flex min-w-0 items-center gap-2">
          <Input
            maxLength={80}
            value={s.otherHighlight}
            onChange={(e) => s.setOtherHighlight(e.target.value)}
            placeholder="Add your own highlight (optional)"
            aria-label="Other highlight"
            className="h-9 min-w-0 flex-1 text-sm"
          />
          {s.otherHighlight && (
            <button
              type="button"
              onClick={() => s.setOtherHighlight("")}
              aria-label="Clear custom highlight"
              className="grid size-9 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      )}

      {(hiddenCount > 0 || (expanded && s.dynamicAspects.length > initialCount)) && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="justify-self-start text-xs font-medium text-primary hover:underline"
        >
          {expanded ? "Show less" : `Show more (+${hiddenCount})`}
        </button>
      )}
    </fieldset>
  );
}
