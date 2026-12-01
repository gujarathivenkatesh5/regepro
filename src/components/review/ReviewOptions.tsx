import { Label } from "@/components/ui/label";
import { languageLabel } from "@/lib/language-script";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
  const cols = 1 + (settings.allowToneChoice ? 1 : 0) + (settings.allowLengthChoice ? 1 : 0);
  return (
    <div className={`grid gap-3 ${cols === 3 ? "sm:grid-cols-3" : cols === 2 ? "sm:grid-cols-2" : ""}`}>
      {langs.length > 1 && (
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-lang`}>Language</Label>
          <Select value={value.language} onValueChange={(language) => onChange({ ...value, language })}>
            <SelectTrigger id={`${idPrefix}-lang`}>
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
      {settings.allowToneChoice && (
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-tone`}>Style</Label>
          <Select value={value.tone} onValueChange={(t) => onChange({ ...value, tone: t as ReviewTone })}>
            <SelectTrigger id={`${idPrefix}-tone`}>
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
      {settings.allowLengthChoice && (
        <div className="grid gap-1.5">
          <Label htmlFor={`${idPrefix}-len`}>Length</Label>
          <Select value={value.length} onValueChange={(l) => onChange({ ...value, length: l as ReviewLength })}>
            <SelectTrigger id={`${idPrefix}-len`}>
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
  );
}
