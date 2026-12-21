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
}: {
  value: WriterOptions;
  onChange: (v: WriterOptions) => void;
  idPrefix: string;
  settings?: ReviewSettings;
}) {
  const langs = languagesFor(settings);
  const showLang = langs.length > 1;
  const showLength = settings.allowLengthChoice;
  const showTone = settings.allowToneChoice;
  if (!showLang && !showLength && !showTone) return null;

  const topCols = showLang && showLength ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1";

  return (
    <div className="grid min-w-0 gap-3">
      {(showLang || showLength) && (
        <div className={`grid min-w-0 gap-3 ${topCols}`}>
          {showLang && (
            <div className="grid min-w-0 gap-1.5">
              <Label htmlFor={`${idPrefix}-lang`}>Language</Label>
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
            </div>
          )}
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
      )}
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
