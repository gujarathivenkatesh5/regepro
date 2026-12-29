// Shared UI primitives used across all 9 review page styles (zero duplication, 100% theme tokens).
import { useEffect, useRef, useState } from "react";
import { AlignLeft, Check, Globe, Plus, ShieldCheck, SlidersHorizontal, Sparkles, User, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LENGTH_HINT, ReviewOptions } from "@/components/review/ReviewOptions";
import { languageLabel } from "@/lib/language-script";
import {
  languagesFor,
  REVIEW_LENGTHS_OPTIONS,
  REVIEW_TONES,
  type ReviewLength,
  type ReviewTone,
} from "@/lib/review-rules";
import { buttonAppearanceClass, cardSurfaceClass, REVIEW_FOR_RELATIONS } from "@/lib/review-page-styles";
import { cn } from "@/lib/utils";
import type { ReviewWriterState } from "@/components/review/useReviewWriterState";

export const chipBase =
  "inline-flex min-h-10 min-w-0 max-w-full items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-left text-sm font-medium whitespace-normal break-words transition-[color,background-color,border-color,box-shadow,transform] duration-150 hover:-translate-y-[1px] active:scale-[0.96] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
export const chipOn = "border-primary bg-primary/14 text-foreground shadow-sm ring-1 ring-primary/35";
export const chipOff =
  "border-border/75 bg-card/75 text-muted-foreground hover:border-primary/45 hover:bg-secondary/60 hover:text-foreground";

/** Compact top-corner interactive language switcher shared across all review page styles. */
export function LanguagePillSelect({
  s,
  className,
}: {
  s: ReviewWriterState;
  className?: string;
}) {
  const { options, onOptionsChange, settings, showLanguageChoice = false } = s.props;
  const availableLangs = languagesFor(settings);
  const canPickLang = showLanguageChoice && availableLangs.length > 1;
  if (canPickLang) {
    return (
      <Select value={options.language} onValueChange={(language) => onOptionsChange({ ...options, language })}>
        <SelectTrigger
          aria-label="Review language"
          className={cn(
            "h-8 w-auto max-w-[9.75rem] gap-1 rounded-full border-primary/35 bg-card px-2.5 text-[11px] font-medium shadow-xs sm:max-w-[11.5rem]",
            className,
          )}
        >
          <Globe className="size-3 shrink-0 text-primary" aria-hidden />
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {availableLangs.map((l) => (
            <SelectItem key={l} value={l}>
              {languageLabel(l)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  return (
    <span
      className={cn(
        "inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-border/70 bg-card/85 px-2.5 text-[11px] font-medium text-foreground",
        className,
      )}
      title="Auto-detected review language"
    >
      <Globe className="size-3 shrink-0 text-primary" aria-hidden />
      <span className="max-w-[6rem] truncate sm:max-w-[7.5rem]">{languageLabel(options.language)}</span>
    </span>
  );
}

const STICKY_TONE_LABEL: Partial<Record<ReviewTone, string>> = {
  natural: "Natural",
  short_impactful: "Impactful",
  emotional: "Emotional",
};

/** Compact, always-visible 1-row Language / Length / Tone & Style strip for sticky action bars. */
export function QuickOptionsStrip({
  s,
  idPrefix,
}: {
  s: ReviewWriterState;
  idPrefix: string;
}) {
  const { options, onOptionsChange, settings, showLanguageChoice = false } = s.props;
  const availableLangs = languagesFor(settings);
  const canPickLang = showLanguageChoice && availableLangs.length > 1;
  const showLength = settings.allowLengthChoice;
  const showTone = settings.allowToneChoice;
  const colCount = 1 + (showLength ? 1 : 0) + (showTone ? 1 : 0);
  const gridCols =
    colCount === 3
      ? "grid-cols-2 sm:grid-cols-3"
      : colCount === 2
        ? "grid-cols-2"
        : "grid-cols-1";
  const currentTone = REVIEW_TONES.find((t) => t.id === options.tone);
  const toneText = currentTone ? (STICKY_TONE_LABEL[currentTone.id] ?? currentTone.label) : options.tone;
  const triggerCls =
    "h-9 w-full min-w-0 gap-1 rounded-xl border-border/80 bg-card/90 px-2.5 text-xs font-medium text-foreground shadow-xs hover:border-primary/45";

  return (
    <div className={cn("grid min-w-0 max-w-full gap-1.5", gridCols)}>
      {/* Language */}
      <div className={cn("grid min-w-0 gap-0.5", colCount === 3 && "col-span-2 sm:col-span-1")}>
        <label
          htmlFor={canPickLang ? `${idPrefix}-lang` : undefined}
          className="truncate px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Language
        </label>
        {canPickLang ? (
          <Select value={options.language} onValueChange={(language) => onOptionsChange({ ...options, language })}>
            <SelectTrigger id={`${idPrefix}-lang`} aria-label="Review language" className={triggerCls}>
              <span className="flex min-w-0 items-center gap-1 truncate">
                <Globe className="size-3 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{languageLabel(options.language)}</span>
              </span>
            </SelectTrigger>
            <SelectContent>
              {availableLangs.map((l) => (
                <SelectItem key={l} value={l}>
                  {languageLabel(l)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <div
            className="flex h-9 min-w-0 items-center gap-1 rounded-xl border border-border/75 bg-card/70 px-2 text-xs font-medium text-foreground"
            title={availableLangs.length <= 1 ? "Business default" : "Auto-detected review language"}
          >
            <Globe className="size-3 shrink-0 text-primary" aria-hidden />
            <span className="truncate">{languageLabel(options.language)}</span>
          </div>
        )}
      </div>

      {/* Length */}
      {showLength && (
        <div className="grid min-w-0 gap-0.5">
          <label
            htmlFor={`${idPrefix}-length`}
            className="truncate px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Length
          </label>
          <Select
            value={options.length}
            onValueChange={(length) => onOptionsChange({ ...options, length: length as ReviewLength })}
          >
            <SelectTrigger id={`${idPrefix}-length`} aria-label="Review length" className={triggerCls}>
              <span className="flex min-w-0 items-center gap-1 truncate">
                <AlignLeft className="size-3 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{s.lengthLabel}</span>
              </span>
            </SelectTrigger>
            <SelectContent>
              {REVIEW_LENGTHS_OPTIONS.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  <span>{l.label}</span>
                  <span className="ml-1.5 text-[11px] text-muted-foreground">· {LENGTH_HINT[l.id]}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Tone & Style */}
      {showTone && (
        <div className="grid min-w-0 gap-0.5">
          <label
            htmlFor={`${idPrefix}-tone`}
            className="truncate px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
          >
            Tone &amp; Style
          </label>
          <Select
            value={options.tone}
            onValueChange={(tone) => onOptionsChange({ ...options, tone: tone as ReviewTone })}
          >
            <SelectTrigger id={`${idPrefix}-tone`} aria-label="Review tone and style" className={triggerCls}>
              <span className="flex min-w-0 items-center gap-1 truncate">
                <SlidersHorizontal className="size-3 shrink-0 text-primary" aria-hidden />
                <span className="truncate">{toneText}</span>
              </span>
            </SelectTrigger>
            <SelectContent>
              {REVIEW_TONES.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
    </div>
  );
}

/** Compact 1-tap starter phrase pills under own-words inputs (shared across all 9 styles). */
export function QuickPhraseChips({
  s,
  className,
}: {
  s: ReviewWriterState;
  className?: string;
}) {
  if (!s.quickPrompts.phrases.length) return null;
  return (
    <div className={cn("flex min-w-0 flex-wrap gap-1.5", className)}>
      {s.quickPrompts.phrases.map((phrase) => {
        const active = s.experience.toLowerCase().includes(phrase.toLowerCase());
        return (
          <button
            key={phrase}
            type="button"
            aria-pressed={active}
            onClick={() => s.insertStarterPhrase(phrase)}
            className={cn(chipBase, "min-h-8 px-2.5 py-1 text-xs", active ? chipOn : chipOff)}
          >
            {active ? (
              <Check className="size-3 shrink-0 text-primary" aria-hidden />
            ) : (
              <Plus className="size-3 shrink-0 text-primary" aria-hidden />
            )}
            <span>{phrase}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Always-visible sticky bottom bar with Language / Length / Tone & Style + Write button (all devices). */
export function StickyReviewFooter({
  s,
  idPrefix,
  label,
  summary,
  compactPadding = false,
}: {
  s: ReviewWriterState;
  idPrefix: string;
  label?: string;
  summary?: string;
  /** Matches `sm:p-5` cards (`Quick`, `Conversational`) instead of `sm:p-6`. */
  compactPadding?: boolean;
}) {
  return (
    <div
      className={cn(
        "sticky bottom-0 z-20 -mx-4 -mb-4 grid min-w-0 max-w-[calc(100%+2rem)] gap-2 overflow-hidden rounded-b-3xl border-t border-border/75 bg-background/95 px-3.5 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md",
        compactPadding
          ? "sm:-mx-5 sm:-mb-5 sm:max-w-[calc(100%+2.5rem)] sm:px-5 sm:pt-3 sm:pb-4"
          : "sm:-mx-6 sm:-mb-6 sm:max-w-[calc(100%+3rem)] sm:px-6 sm:pt-3 sm:pb-4",
      )}
    >
      {summary && (
        <p className="truncate text-center text-[11px] text-muted-foreground" aria-live="polite">
          <span className="font-medium text-foreground">Including:</span> {summary}
        </p>
      )}
      <QuickOptionsStrip s={s} idPrefix={idPrefix} />
      <WriteDraftButton s={s} {...(label ? { label } : {})} />
    </div>
  );
}

/** Always-visible, clearly labelled Language / Length / Tone controls across review styles. */
export function CompactOptionsBar({
  s,
  idPrefix,
}: {
  s: ReviewWriterState;
  idPrefix: string;
}) {
  const { options, onOptionsChange, settings, showLanguageChoice = false } = s.props;
  return (
    <div className="grid min-w-0 gap-2.5 rounded-2xl border border-primary/20 bg-secondary/25 p-3.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
        <Globe className="size-3.5 shrink-0 text-primary" aria-hidden />
        <span>Review style settings</span>
      </div>
      <ReviewOptions
        value={options}
        onChange={onOptionsChange}
        idPrefix={idPrefix}
        settings={settings}
        showLanguageChoice={showLanguageChoice}
      />
    </div>
  );
}

export function WriteDraftButton({
  s,
  label,
  className,
}: {
  s: ReviewWriterState;
  label?: string;
  className?: string;
}) {
  const btnRadius = buttonAppearanceClass(s.props.buttonStyle ?? "rounded");
  return (
    <div className="grid min-w-0 gap-2">
      <Button
        type="button"
        variant="hero"
        className={cn(
          "min-h-11 w-full min-w-0 max-w-full px-4 text-sm font-semibold shadow-glow transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100 sm:min-h-12 sm:px-6 sm:text-base",
          s.ready && !s.props.busy && "btn-shimmer",
          btnRadius,
          className,
        )}
        disabled={!s.ready || s.props.busy}
        onClick={s.submit}
      >
        <Sparkles className={cn("size-4 shrink-0", s.props.busy ? "animate-spin motion-reduce:animate-none" : "animate-pop-in motion-reduce:animate-none")} aria-hidden />
        <span className="truncate">
          {s.props.busy ? "Crafting your review…" : (label ?? s.copy.writeButton)}
        </span>
      </Button>
      {!s.ready && (
        <p className="text-center text-xs text-muted-foreground">{s.copy.notSureHint}</p>
      )}
    </div>
  );
}

/** Optional owner-enabled "Who is this review for?" selector (Myself / Someone else + relation). */
export function ReviewForCard({ s }: { s: ReviewWriterState }) {
  if (!s.props.askReviewFor) return null;
  const surface = cardSurfaceClass(s.props.cardStyle ?? "glass");
  const isSelf = s.reviewForMode === "self";
  const isSomeone = s.reviewForMode === "someone";

  return (
    <div
      className={cn(
        "mt-4 grid min-w-0 gap-2.5 rounded-2xl border border-border/75 p-3.5 animate-float-in motion-reduce:animate-none sm:p-4",
        surface,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-foreground">Who is this review for?</p>
        <span className="text-[11px] text-muted-foreground">Optional</span>
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Who is this review for?">
        <button
          type="button"
          aria-pressed={isSelf}
          onClick={() => {
            if (isSelf) {
              s.setReviewForMode("");
            } else {
              s.setReviewForMode("self");
              s.setReviewForRelation("");
              s.setReviewForNote("");
            }
          }}
          className={cn(chipBase, "min-h-9 px-3 py-1.5 text-xs", isSelf ? chipOn : chipOff)}
        >
          {isSelf ? <Check className="size-3.5 text-primary" aria-hidden /> : <User className="size-3.5 text-primary/80" aria-hidden />}
          <span>Myself</span>
        </button>
        <button
          type="button"
          aria-pressed={isSomeone}
          onClick={() => {
            if (isSomeone) {
              s.setReviewForMode("");
              s.setReviewForRelation("");
              s.setReviewForNote("");
            } else {
              s.setReviewForMode("someone");
            }
          }}
          className={cn(chipBase, "min-h-9 px-3 py-1.5 text-xs", isSomeone ? chipOn : chipOff)}
        >
          {isSomeone ? <Check className="size-3.5 text-primary" aria-hidden /> : <Users className="size-3.5 text-primary/80" aria-hidden />}
          <span>Someone else</span>
        </button>
      </div>

      {isSomeone && (
        <div className="grid min-w-0 gap-2 pt-0.5 animate-pop-in motion-reduce:animate-none">
          <p className="text-xs text-muted-foreground">Who did you visit or book for?</p>
          <div className="flex flex-wrap gap-1.5">
            {REVIEW_FOR_RELATIONS.map((rel) => {
              const on = s.reviewForRelation === rel;
              return (
                <button
                  key={rel}
                  type="button"
                  aria-pressed={on}
                  onClick={() => {
                    s.setReviewForRelation(on ? "" : rel);
                    if (rel !== "Other") s.setReviewForNote("");
                  }}
                  className={cn(chipBase, "min-h-8 px-2.5 py-1 text-xs", on ? chipOn : chipOff)}
                >
                  {on && <Check className="size-3 text-primary" aria-hidden />}
                  <span>{rel}</span>
                </button>
              );
            })}
          </div>
          {s.reviewForRelation === "Other" && (
            <div className="grid gap-1 pt-0.5">
              <Label htmlFor="review-for-note" className="text-xs text-muted-foreground">
                Relationship (optional)
              </Label>
              <Input
                id="review-for-note"
                maxLength={80}
                placeholder="e.g. my grandmother, our client"
                value={s.reviewForNote}
                onChange={(e) => s.setReviewForNote(e.target.value)}
                className="h-9 rounded-xl bg-card text-xs"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Handles jumping to the staff selection section across all 9 review page styles:
 * opens any collapsed section/step, scrolls smoothly to `#rw-step-team`, and applies a brief focus ring.
 */
/** Smoothly scrolls an element into view only when it is off-screen or tucked under the top edge. */
export function scrollElementSmart(target: Element | null | undefined, offset = 72, force = false) {
  if (!target || typeof window === "undefined") return;
  const rect = target.getBoundingClientRect();
  const vh = window.innerHeight || document.documentElement.clientHeight || 800;
  if (!force && rect.top >= offset - 8 && rect.top <= Math.min(vh * 0.62, vh - 120)) return;
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const top = Math.max(0, rect.top + window.scrollY - offset);
  window.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
}

export function useStaffFocus(
  signal: number | undefined,
  onReveal?: () => void,
  targetId = "rw-step-team",
): boolean {
  const [highlighted, setHighlighted] = useState(false);
  const lastSignalRef = useRef(signal ?? 0);
  const onRevealRef = useRef(onReveal);
  onRevealRef.current = onReveal;

  useEffect(() => {
    const next = signal ?? 0;
    if (next <= 0 || next === lastSignalRef.current) return;
    lastSignalRef.current = next;
    onRevealRef.current?.();
    setHighlighted(true);
    const scrollTimer = window.setTimeout(() => {
      scrollElementSmart(document.getElementById(targetId), 76, true);
    }, 100);
    const ringTimer = window.setTimeout(() => setHighlighted(false), 1800);
    return () => {
      window.clearTimeout(scrollTimer);
      window.clearTimeout(ringTimer);
    };
  }, [signal, targetId]);

  return highlighted;
}

/** Clearly visible gender-safety staff filter notice rendered inside the Team section of all 9 styles. */
export function StaffGenderBanner({ s }: { s: ReviewWriterState }) {
  const toggle = s.props.staffGenderToggle;
  if (!toggle || toggle.hiddenCount <= 0) return null;
  const matchedCount = s.props.staff.length;
  const filterName = toggle.genderLabel ? `${toggle.genderLabel} ` : "";

  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center justify-between gap-2.5 rounded-2xl border px-3 py-2.5 transition-colors",
        toggle.showingAll
          ? "border-border/75 bg-secondary/45"
          : "border-primary/25 bg-primary/[0.06]",
      )}
      aria-live="polite"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          className={cn(
            "grid size-8 shrink-0 place-items-center rounded-xl",
            toggle.showingAll ? "bg-background text-foreground" : "bg-primary/14 text-primary",
          )}
          aria-hidden
        >
          {toggle.showingAll ? <Users className="size-4" /> : <ShieldCheck className="size-4" />}
        </span>
        <div className="min-w-0">
          <p className="text-xs font-semibold leading-snug text-foreground sm:text-sm">
            {toggle.showingAll
              ? "Showing all team members"
              : matchedCount > 0
                ? `Showing ${filterName}matched staff only`
                : `No ${filterName}matched staff listed`}
          </p>
          <p className="text-[11px] leading-snug text-muted-foreground sm:text-xs">
            {toggle.showingAll
              ? "Includes staff outside your selected gender filter."
              : `${toggle.hiddenCount} other team member${toggle.hiddenCount === 1 ? "" : "s"} hidden for safety.`}
          </p>
        </div>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-8 shrink-0 rounded-full border-primary/35 bg-background/85 px-3 text-xs font-semibold hover:bg-primary/10"
        onClick={toggle.onToggle}
      >
        {toggle.showingAll ? (
          <>
            <ShieldCheck className="size-3.5 text-primary" aria-hidden />
            <span>Matched only</span>
          </>
        ) : (
          <>
            <Users className="size-3.5 text-primary" aria-hidden />
            <span>Show all (+{toggle.hiddenCount})</span>
          </>
        )}
      </Button>
    </div>
  );
}

/** Shared specialist-match toggle so every style honors specialty filtering + support-staff access. */
export function StaffSpecialistToggle({ s }: { s: ReviewWriterState }) {
  if (!s.staffMatch.hasSpecialistMatch) return null;
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl bg-secondary/35 px-3 py-2">
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {s.showAllStaff
          ? "Showing the full team."
          : `Showing matching ${s.staffMatch.matchedLabels.length ? `${s.staffMatch.matchedLabels.join(" & ")} ` : ""}team members.`}
      </p>
      <button
        type="button"
        onClick={() => s.setShowAllStaff((v) => !v)}
        className="text-xs font-semibold text-primary underline-offset-4 hover:underline"
      >
        {s.showAllStaff ? "Matching only" : `Show all (${s.props.staff.length})`}
      </button>
    </div>
  );
}

/** Shared per-staff note & service attribution panel (`staffServiceMap`) used across styles. */
export function SelectedStaffDetails({
  s,
  idPrefix,
}: {
  s: ReviewWriterState;
  idPrefix: string;
}) {
  if (!s.selectedStaffObjects.length) return null;
  return (
    <div className="grid min-w-0 gap-2 rounded-2xl border border-primary/20 bg-primary/[0.04] p-3 animate-pop-in motion-reduce:animate-none">
      <p className="text-[11px] font-medium text-muted-foreground">
        Optional note — anything you write here about them will be included in your review.
      </p>
      {s.selectedStaffObjects.map((m) => (
        <div key={m.name} className="grid min-w-0 gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <Label htmlFor={`${idPrefix}-note-${m.name}`} className="sr-only">
              Note for {m.name}
            </Label>
            <Input
              id={`${idPrefix}-note-${m.name}`}
              maxLength={240}
              placeholder={`${m.name}${m.role ? ` · ${m.role}` : ""} — optional note`}
              value={s.staffNotes[m.name] ?? ""}
              onChange={(e) => s.setStaffNote(m.name, e.target.value)}
              className="h-9 min-w-0 flex-1 rounded-xl text-sm"
            />
            <button
              type="button"
              aria-label={`Remove ${m.name}`}
              onClick={() => s.toggleStaffMember(m.name)}
              className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>
          {s.chosen.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
              <span className="text-[11px] text-muted-foreground">Helped with:</span>
              {s.chosen.map((svc) => {
                const mapped = (s.staffServiceMap[m.name] ?? []).includes(svc.id);
                return (
                  <button
                    key={`${m.name}-${svc.id}`}
                    type="button"
                    aria-pressed={mapped}
                    onClick={() => s.toggleStaffService(m.name, svc.id)}
                    className={cn(
                      "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                      mapped
                        ? chipOn
                        : "border-border/70 bg-background text-muted-foreground hover:border-primary/40",
                    )}
                  >
                    {svc.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
