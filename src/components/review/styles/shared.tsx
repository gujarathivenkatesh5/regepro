// Shared UI primitives used across all 9 review page styles (zero duplication, 100% theme tokens).
import { Globe, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ReviewOptions } from "@/components/review/ReviewOptions";
import { languageLabel } from "@/lib/language-script";
import { languagesFor } from "@/lib/review-rules";
import { buttonAppearanceClass } from "@/lib/review-page-styles";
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
        size="lg"
        className={cn(
          "min-h-12 w-full text-base font-semibold shadow-glow transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.98] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100",
          s.ready && !s.props.busy && "btn-shimmer",
          btnRadius,
          className,
        )}
        disabled={!s.ready || s.props.busy}
        onClick={s.submit}
      >
        <Sparkles className={s.props.busy ? "animate-spin motion-reduce:animate-none" : "animate-pop-in motion-reduce:animate-none"} aria-hidden />
        {s.props.busy ? "Crafting your review…" : (label ?? s.copy.writeButton)}
      </Button>
      {!s.ready && (
        <p className="text-center text-xs text-muted-foreground">{s.copy.notSureHint}</p>
      )}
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
