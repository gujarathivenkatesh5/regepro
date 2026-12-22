import { Globe } from "lucide-react";
import { Label } from "@/components/ui/label";
import { languageLabel } from "@/lib/language-script";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LENGTH_WORD_RANGE } from "@/lib/review-prompt";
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

export type WriterOptions = { language: string; tone: ReviewTone; length: ReviewLength };

export const DEFAULT_WRITER_OPTIONS: WriterOptions = { language: "English", tone: "natural", length: "medium" };

/** Starting choices for a business: the owner's defaults. */
export function writerDefaults(settings: ReviewSettings = DEFAULT_REVIEW_SETTINGS): WriterOptions {
  return resolveWriterChoice(settings, { language: settings.defaultLanguage, tone: settings.defaultTone, length: settings.defaultLength });
}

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

  const topCols = showLength ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1";

  return (
    <div className="grid min-w-0 gap-3">
      <div className={`grid min-w-0 gap-3 ${topCols}`}>
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor={canPickLang ? `${idPrefix}-lang` : undefined}>Language</Label>
          {canPickLang ? (
            <Select value={value.language} onValueChange={(language) => onChange({ ...value, language })}>
              <SelectTrigger id={`${idPrefix}-lang`} className="w-full">
                <SelectValue />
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
            <div className="flex h-10 min-w-0 items-center justify-between gap-2 rounded-md border border-input bg-secondary/35 px-3 text-sm">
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
        {showLength && (
          <div className="grid min-w-0 gap-1.5">
            <Label htmlFor={`${idPrefix}-len`}>Length</Label>
            <Select value={value.length} onValueChange={(l) => onChange({ ...value, length: l as ReviewLength })}>
              <SelectTrigger id={`${idPrefix}-len`} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REVIEW_LENGTHS_OPTIONS.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    {l.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
      </div>
      {showTone && (
        <div className="grid min-w-0 gap-1.5">
          <Label htmlFor={`${idPrefix}-tone`}>Tone &amp; Style</Label>
          <Select value={value.tone} onValueChange={(t) => onChange({ ...value, tone: t as ReviewTone })}>
            <SelectTrigger id={`${idPrefix}-tone`} className="w-full">
              <SelectValue />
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
