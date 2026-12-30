import { useEffect, useState } from "react";
import { languageLabel } from "@/lib/language-script";
import { useSavedDraft } from "@/hooks/use-saved-draft";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, RotateCcw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ReviewOptions } from "@/components/review/ReviewOptions";
import { supabase } from "@/integrations/supabase/client";
import { invalidateBusinessConfig } from "@/lib/config-sync";
import { parseJourney } from "@/lib/review-journey";
import { parsePageDesign } from "@/lib/review-page-styles";
import type { Json } from "@/integrations/supabase/types";
import { REVIEW_ANGLES } from "@/lib/review-prompt";
import {
  DEFAULT_REVIEW_SETTINGS,
  includeAllIndianLanguages,
  INDIAN_REVIEW_LANGUAGES,
  INTERNATIONAL_LANGUAGES,
  isInternationalLanguage,
  isMixedLanguage,
  languagesFor,
  REVIEW_LENGTHS_OPTIONS,
  REVIEW_TONES,
  resolveWriterChoice,
  toggleAllowedLanguage,
  type ReviewSettings,
} from "@/lib/review-rules";

type Form = ReviewSettings & { customInstructions: string };
const DEFAULTS: Form = { ...DEFAULT_REVIEW_SETTINGS, customInstructions: "" };

const chip = "rounded-full border px-2.5 py-1 text-xs transition-colors";
const on = "border-primary bg-primary/15 text-foreground";
const off = "border-border text-muted-foreground hover:border-primary/50";

/** Per-business AI review settings. They only affect this business and never override the platform's honesty rules. */
export function AiSettingsTab({ businessId }: { businessId: string }) {
  const qc = useQueryClient();
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["ai-settings", businessId],
    queryFn: async (): Promise<Form> => {
      const { data, error } = await supabase
        .from("business_review_settings")
        .select("*")
        .eq("business_id", businessId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return DEFAULTS;
      return {
        defaultLanguage: data.default_language,
        allowedLanguages: data.allowed_languages,
        allowMixed: data.allow_mixed,
        defaultTone: data.default_tone,
        allowToneChoice: data.allow_tone_choice,
        defaultLength: data.default_length,
        allowLengthChoice: data.allow_length_choice,
        angles: data.angles,
        customInstructions: data.custom_instructions,
      };
    },
  });
  const designQuery = useQuery({
    queryKey: ["journey", businessId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("review_journeys")
        .select("config")
        .eq("business_id", businessId)
        .maybeSingle();
      if (error) throw error;
      return parseJourney(data?.config);
    },
  });
  const [f, setF, markSaved] = useSavedDraft<Form>(businessId, DEFAULTS, data);
  const [allowLangChoice, setAllowLangChoice] = useState(true);
  useEffect(() => {
    setAllowLangChoice(true);
  }, [businessId]);
  useEffect(() => {
    if (designQuery.data?.pageDesign) {
      setAllowLangChoice(designQuery.data.pageDesign.custom.allowCustomerLanguageChoice);
    }
  }, [designQuery.data]);
  const [busy, setBusy] = useState(false);
  const [previewChoice, setPreviewChoice] = useState<{
    language?: string;
    tone?: string;
    length?: string;
  }>({});

  const toggle = (list: string[], v: string) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];
  const langs = languagesFor(f);
  const preview = resolveWriterChoice(f, {
    language: previewChoice.language ?? f.defaultLanguage,
    tone: previewChoice.tone ?? f.defaultTone,
    length: previewChoice.length ?? f.defaultLength,
  });

  async function save(next: Form = f, nextAllowLang: boolean = allowLangChoice) {
    if (!languagesFor(next).includes(next.defaultLanguage)) {
      toast.error("The default language must be one of the allowed languages");
      return;
    }
    setBusy(true);
    const { error } = await supabase.from("business_review_settings").upsert({
      business_id: businessId,
      default_language: next.defaultLanguage,
      allowed_languages: next.allowedLanguages,
      allow_mixed: next.allowMixed,
      default_tone: next.defaultTone,
      allow_tone_choice: next.allowToneChoice,
      default_length: next.defaultLength,
      allow_length_choice: next.allowLengthChoice,
      angles: next.angles,
      custom_instructions: next.customInstructions.trim().slice(0, 500),
      updated_at: new Date().toISOString(),
    });
    if (error) {
      setBusy(false);
      toast.error("Couldn't save the settings");
      return;
    }
    // Sync customer language-switch toggle with review_journeys.config.pageDesign without clobbering star rules/style.
    const { data: latestJourney, error: jReadErr } = await supabase
      .from("review_journeys")
      .select("config")
      .eq("business_id", businessId)
      .maybeSingle();
    if (jReadErr) {
      setBusy(false);
      toast.error("AI settings saved, but couldn't read journey settings to sync the language picker toggle.");
      markSaved(next);
      void invalidateBusinessConfig(qc, businessId, ["ai_settings"]);
      return;
    }
    const baseJourney = parseJourney(latestJourney?.config);
    const currentDesign = parsePageDesign(baseJourney.pageDesign);
    if (designQuery.data?.pageDesign && !designQuery.error && currentDesign.custom.allowCustomerLanguageChoice !== nextAllowLang) {
      const merged = {
        ...baseJourney,
        pageDesign: {
          ...currentDesign,
          custom: { ...currentDesign.custom, allowCustomerLanguageChoice: nextAllowLang },
        },
      };
      const { error: jSaveErr } = await supabase.from("review_journeys").upsert({
        business_id: businessId,
        config: merged as unknown as NonNullable<Json>,
        updated_at: new Date().toISOString(),
      });
      if (jSaveErr) {
        setBusy(false);
        toast.error("AI settings saved, but couldn't sync the language picker toggle.");
        markSaved(next);
        void invalidateBusinessConfig(qc, businessId, ["ai_settings"]);
        return;
      }
    }
    setBusy(false);
    toast.success("AI settings saved");
    markSaved(next);
    void invalidateBusinessConfig(qc, businessId, ["ai_settings", "journey"]);
    void qc.invalidateQueries({ queryKey: ["setup-ai-guidance", businessId] });
  }

  if (error)
    return (
      <div role="alert">
        <p className="text-destructive">AI settings could not be loaded.</p>
        <Button variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  if (isLoading) return <div className="glass h-40 animate-pulse rounded-2xl" />;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="glass grid min-w-0 gap-5 rounded-2xl p-5">
        <div>
          <h2 className="text-lg font-semibold">AI review settings</h2>
          <p className="text-sm text-muted-foreground">
            Only for this business. Reviews always stay based on what the customer chose or wrote.
          </p>
        </div>

        <fieldset className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <legend className="text-sm font-medium">
              Languages customers can pick{" "}
              <span className="font-normal text-muted-foreground">
                {f.allowedLanguages.length === 0
                  ? "(all Indian languages enabled by default)"
                  : `(${f.allowedLanguages.filter((l) => !isInternationalLanguage(l)).length} Indian · ${f.allowedLanguages.filter((l) => isInternationalLanguage(l)).length} international selected)`}
              </span>
            </legend>
            {f.allowedLanguages.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-7 px-2.5 text-xs"
                  onClick={() =>
                    setF({
                      ...f,
                      allowedLanguages: includeAllIndianLanguages(f.allowedLanguages, f.allowMixed),
                    })
                  }
                >
                  + All Indian
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="min-h-7 px-2.5 text-xs"
                  onClick={() =>
                    setF({
                      ...f,
                      allowedLanguages: [],
                      defaultLanguage: isInternationalLanguage(f.defaultLanguage)
                        ? "English"
                        : f.defaultLanguage,
                    })
                  }
                >
                  Indian only (default)
                </Button>
              </div>
            )}
          </div>
          {f.allowedLanguages.length === 0 && (
            <p className="text-xs text-muted-foreground">
              All Indian languages stay enabled automatically. Tap any international language below to add it alongside them, or tap specific Indian languages to restrict the list.
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {INDIAN_REVIEW_LANGUAGES.filter((l) => f.allowMixed || !isMixedLanguage(l)).map((l) => (
              <button
                key={l}
                type="button"
                aria-pressed={f.allowedLanguages.includes(l)}
                className={`${chip} ${f.allowedLanguages.includes(l) ? on : off}`}
                onClick={() =>
                  setF({
                    ...f,
                    allowedLanguages: toggleAllowedLanguage(f.allowedLanguages, l, f.allowMixed),
                  })
                }
              >
                {languageLabel(l)}
              </button>
            ))}
          </div>
          <div className="border-t border-border/60 pt-3">
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              International languages (optional — tap to add alongside your Indian languages)
            </p>
            <div className="flex flex-wrap gap-1.5">
              {INTERNATIONAL_LANGUAGES.map((l) => (
                <button
                  key={l}
                  type="button"
                  aria-pressed={f.allowedLanguages.includes(l)}
                  className={`${chip} ${f.allowedLanguages.includes(l) ? on : off}`}
                  onClick={() =>
                    setF({
                      ...f,
                      allowedLanguages: toggleAllowedLanguage(f.allowedLanguages, l, f.allowMixed),
                    })
                  }
                >
                  {languageLabel(l)}
                </button>
              ))}
            </div>
          </div>
          <label className="mt-1 flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
            Allow mixed languages & English-letter styles (e.g. Tenglish, Hinglish)
            <Switch className="shrink-0" checked={f.allowMixed} onCheckedChange={(v) => setF({ ...f, allowMixed: v })} />
          </label>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="grid gap-1.5">
            <Label>Default language</Label>
            <Select
              value={f.defaultLanguage}
              onValueChange={(v) => setF({ ...f, defaultLanguage: v })}
            >
              <SelectTrigger>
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
          <div className="grid gap-1.5">
            <Label>Default style</Label>
            <Select value={f.defaultTone} onValueChange={(v) => setF({ ...f, defaultTone: v })}>
              <SelectTrigger>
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
          <div className="grid gap-1.5">
            <Label>Default length</Label>
            <Select value={f.defaultLength} onValueChange={(v) => setF({ ...f, defaultLength: v })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {REVIEW_LENGTHS_OPTIONS.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
            Customers may change language{" "}
            <Switch
              className="shrink-0"
              checked={allowLangChoice}
              onCheckedChange={setAllowLangChoice}
            />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
            Customers may change the style{" "}
            <Switch
              className="shrink-0"
              checked={f.allowToneChoice}
              onCheckedChange={(v) => setF({ ...f, allowToneChoice: v })}
            />
          </label>
          <label className="flex items-center justify-between gap-2 rounded-xl border border-border p-3 text-sm">
            Customers may change the length{" "}
            <Switch
              className="shrink-0"
              checked={f.allowLengthChoice}
              onCheckedChange={(v) => setF({ ...f, allowLengthChoice: v })}
            />
          </label>
        </div>

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">
            Review angles{" "}
            <span className="font-normal text-muted-foreground">
              (none selected = all; an angle is only used when the customer's choices support it)
            </span>
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {REVIEW_ANGLES.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={f.angles.includes(a.id)}
                className={`${chip} ${f.angles.includes(a.id) ? on : off}`}
                onClick={() => setF({ ...f, angles: toggle(f.angles, a.id) })}
              >
                {a.title.replace(/^The '|' Angle$/g, "")}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-1.5">
          <Label htmlFor="ai-custom">Custom instructions (optional)</Label>
          <Textarea
            id="ai-custom"
            rows={3}
            maxLength={500}
            placeholder="e.g. We are a family-run shop since 1985; keep the language simple."
            value={f.customInstructions}
            onChange={(e) => setF({ ...f, customInstructions: e.target.value })}
          />
          <p className="text-xs text-muted-foreground">
            {f.customInstructions.length}/500 · Used as style notes only. They can't make the AI
            invent facts or skip honesty rules. Customers never see them.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="hero" onClick={() => save()} disabled={busy}>
            {busy ? <Loader2 className="animate-spin" /> : <Save />} Save settings
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              setF(DEFAULTS);
              setAllowLangChoice(true);
              void save(DEFAULTS, true);
            }}
            disabled={busy}
          >
            <RotateCcw /> Reset to defaults
          </Button>
        </div>
      </div>

      <aside className="glass grid content-start gap-3 rounded-2xl p-5">
        <h3 className="font-semibold">What customers see</h3>
        <ReviewOptions
          value={preview}
          onChange={setPreviewChoice}
          idPrefix="pv"
          settings={f}
          showLanguageChoice={allowLangChoice}
        />
        <p className="text-xs text-muted-foreground">
          Save to apply. Open your review page to try it.
        </p>
      </aside>
    </div>
  );
}
