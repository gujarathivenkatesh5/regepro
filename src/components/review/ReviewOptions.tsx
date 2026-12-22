import { Globe } from "lucide-react";
import { Label } from "@/components/ui/label";
import { languageLabel } from "@/lib/language-script";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LENGTH_WORD_RANGE } from "@/lib/review-prompt";
import { cn } from "@/lib/utils";
import {
  DEFAULT_REVIEW_SETTINGS,
  languagesFor,
  REVIEW_LENGTHS_OPTIONS,
  REVIEW_TONES,
  resolveWriterChoice,
  type ReviewLength,
  type ReviewSettings,
  type ReviewTone,
} from "@/lib/review-rules";

export const LENGTH_HINT: Record<ReviewLength, string> = {
  very_short: `${LENGTH_WORD_RANGE.very_short[0]}–${LENGTH_WORD_RANGE.very_short[1]} words`,
  short: `${LENGTH_WORD_RANGE.short[0]}–${LENGTH_WORD_RANGE.short[1]} words`,
  medium: `${LENGTH_WORD_RANGE.medium[0]}–${LENGTH_WORD_RANGE.medium[1]} words`,
  long: `${LENGTH_WORD_RANGE.long[0]}–${LENGTH_WORD_RANGE.long[1]} words · 2 paragraphs`,
  very_long: `${LENGTH_WORD_RANGE.very_long[0]}–${LENGTH_WORD_RANGE.very_long[1]} words · 3 paragraphs`,
};

const COMPACT_TONE_LABEL: Partial<Record<ReviewTone, string>> = {
  natural: "Natural",
  emotional: "Emotional",
};

export type WriterOptions = { language: string; tone: ReviewTone; length: ReviewLength };

export const DEFAULT_WRITER_OPTIONS: WriterOptions = { language: "English", tone: "natural", length: "medium" };

/** Starting choices for a business: the owner's defaults. */
export function writerDefaults(settings: ReviewSettings = DEFAULT_REVIEW_SETTINGS): WriterOptions {
  return resolveWriterChoice(settings, {
    language: settings.defaultLanguage,
    tone: settings.defaultTone,
    length: settings.defaultLength,
  });
}

const pill =
  "inline-flex min-h-9 min-w-0 items-center justify-center rounded-full border px-3 py-1.5 text-xs font-medium transition-[color,background-color,border-color,box-shadow,transform] duration-150 hover:-translate-y-[1px] active:scale-[0.96] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const pillOn = "border-primary bg-primary/14 text-foreground shadow-xs ring-1 ring-primary/35";
const pillOff =
  "border-border/75 bg-card/85 text-muted-foreground hover:border-primary/45 hover:bg-secondary/60 hover:text-foreground";

export function ReviewOptions({
  value,
  onChange,
  idPrefix,
  settings = DEFAULT_REVIEW_SETTINGS,
  showLanguageChoice = true,
}: {
  value: WriterOptions;
  onChange: (v: WriterOptions) => void;
  idPrefix: string;
  settings?: ReviewSettings;
  /** Controlled by business owner: shows a read-only detected badge when manual choice is off. */
  showLanguageChoice?: boolean;
}) {
  const langs = languagesFor(settings);
  const canPickLang = showLanguageChoice && langs.length > 1;
  const showLength = settings.allowLengthChoice;
  const showTone = settings.allowToneChoice;
  const activeLengthHint = LENGTH_HINT[value.length] ?? "";

  return (
    <div className="grid min-w-0 gap-3.5">
      {/* Language */}
      <div className="grid min-w-0 gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <Label htmlFor={canPickLang ? `${idPrefix}-lang` : undefined} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Language
          </Label>
          {canPickLang && (
            <span className="text-[11px] text-muted-foreground">{langs.length} available</span>
          )}
        </div>
        {canPickLang ? (
          <Select value={value.language} onValueChange={(language) => onChange({ ...value, language })}>
            <SelectTrigger id={`${idPrefix}-lang`} className="h-10 w-full rounded-xl bg-card">
              <span className="flex min-w-0 items-center gap-2 truncate">
                <Globe className="size-4 shrink-0 text-primary" aria-hidden />
                <SelectValue />
              </span>
            </SelectTrigger>
            <SelectContent>
              {langs.map((l) => (
                <SelectItem key={l} value={l}>
                  {languageLabel(l)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <div className="flex h-10 min-w-0 items-center justify-between gap-2 rounded-xl border border-input bg-card/70 px-3 text-sm">
            <span className="flex min-w-0 items-center gap-2 truncate font-medium text-foreground">
              <Globe className="size-4 shrink-0 text-primary" aria-hidden />
              <span className="truncate">{languageLabel(value.language)}</span>
            </span>
            <span className="shrink-0 rounded-full bg-primary/12 px-2 py-0.5 text-[10px] font-medium text-primary">
              {langs.length <= 1 ? "Business default" : "Auto"}
            </span>
          </div>
        )}
      </div>

      {/* Length — 1-tap pills */}
      {showLength && (
        <fieldset className="grid min-w-0 gap-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Length
            </legend>
            {activeLengthHint && (
              <span key={value.length} className="animate-pop-in text-[11px] text-muted-foreground motion-reduce:animate-none" aria-live="polite">
                {activeLengthHint}
              </span>
            )}
          </div>
          <div role="radiogroup" aria-label="Review length" className="flex flex-wrap gap-1.5">
            {REVIEW_LENGTHS_OPTIONS.map((l) => {
              const on = value.length === l.id;
              return (
                <button
                  key={l.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => onChange({ ...value, length: l.id as ReviewLength })}
                  className={cn(pill, "whitespace-nowrap", on ? pillOn : pillOff)}
                >
                  {l.label}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {/* Tone & Style — 1-tap pills */}
      {showTone && (
        <fieldset className="grid min-w-0 gap-1.5">
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Tone &amp; Style
          </legend>
          <div role="radiogroup" aria-label="Review tone and style" className="flex flex-wrap gap-1.5">
            {REVIEW_TONES.map((t) => {
              const on = value.tone === t.id;
              const shortLabel = COMPACT_TONE_LABEL[t.id] ?? t.label;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  title={t.label}
                  onClick={() => onChange({ ...value, tone: t.id as ReviewTone })}
                  className={cn(pill, "whitespace-normal text-left", on ? pillOn : pillOff)}
                >
                  {shortLabel}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}
    </div>
  );
}
