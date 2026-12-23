// Style 7: Voice Review — speech-first experience with editable transcript and seamless text fallback.
import { useEffect, useState } from "react";
import { Check, Keyboard, Mic, Plus, Sparkles } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { cardSurfaceClass } from "@/lib/review-page-styles";
import { cn } from "@/lib/utils";
import { chipBase, chipOff, chipOn, LanguagePillSelect, SelectedStaffDetails, StaffSpecialistToggle, StickyReviewFooter } from "@/components/review/styles/shared";
import type { ReviewWriterState } from "@/components/review/useReviewWriterState";

export function VoiceReviewStyle({ s }: { s: ReviewWriterState }) {
  const { services, staff, options } = s.props;
  const surface = cardSurfaceClass(s.props.cardStyle ?? "glass");
  const [micAvailable, setMicAvailable] = useState(true);

  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
    setMicAvailable(Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition));
  }, []);

  return (
    <section
      id="review-writer"
      className={cn(
        "mt-4 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-5 overflow-x-clip rounded-3xl p-4 animate-float-in motion-reduce:animate-none sm:p-6",
        surface,
      )}
    >
      <div className="relative flex flex-col items-center gap-3 rounded-3xl border border-primary/25 bg-gradient-to-b from-primary/[0.09] via-primary/[0.04] to-card p-5 text-center sm:p-6">
        <div className="self-end">
          <LanguagePillSelect s={s} />
        </div>
        <div className="relative">
          <span aria-hidden className="animate-breathe pointer-events-none absolute -inset-2 rounded-full bg-primary/25 blur-sm motion-reduce:hidden" />
          <span className="relative grid size-16 place-items-center rounded-full bg-brand text-primary-foreground shadow-glow ring-4 ring-primary/15 transition-transform duration-200 hover:scale-105" aria-hidden>
            {micAvailable ? <Mic className="size-8" /> : <Keyboard className="size-8" />}
          </span>
        </div>
        <div className="space-y-1">
          <h2 className="text-xl font-bold tracking-tight">
            {micAvailable ? "Just speak your experience!" : "Tell us in your own words"}
          </h2>
          <p className="mx-auto max-w-sm text-sm text-muted-foreground">
            {micAvailable
              ? "Tap Speak, talk naturally for a few seconds, then review or edit your words below before AI writes the draft."
              : "Voice typing isn't available in this browser — type a few words below and AI will shape it cleanly."}
          </p>
        </div>

        {micAvailable && (
          <div className="flex justify-center pt-1">
            <VoiceInput hideLangPicker={!s.props.showLanguageChoice} defaultLang={options.language} onText={s.handleVoiceText} />
          </div>
        )}
      </div>

      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="vr-transcript" className="text-sm font-semibold">
            Transcript / your words (editable)
          </Label>
          {s.experience && (
            <button type="button" onClick={() => s.setExperience("")} className="text-xs font-medium text-muted-foreground hover:text-foreground">
              Clear
            </button>
          )}
        </div>
        <Textarea
          id="vr-transcript"
          rows={4}
          maxLength={1000}
          placeholder={micAvailable ? "Your spoken words will appear here — you can also type or edit anytime…" : s.quickPrompts.placeholder}
          value={s.experience}
          onChange={(e) => s.setExperience(e.target.value)}
          className="rounded-2xl bg-card text-sm leading-relaxed"
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {s.quickPrompts.phrases.map((phrase) => {
              const active = s.experience.toLowerCase().includes(phrase.toLowerCase());
              return (
                <button key={phrase} type="button" aria-pressed={active} onClick={() => s.insertStarterPhrase(phrase)} className={cn(chipBase, "min-h-8 px-2.5 text-xs", active ? chipOn : chipOff)}>
                  {active && <Check className="size-3 text-primary" aria-hidden />}
                  <span>{phrase}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-muted-foreground">{s.experience.length}/1000</span>
        </div>
      </div>

      {services.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tag what it was for (optional)</legend>
          <div className="flex flex-wrap gap-1.5">
            {services.slice(0, 10).map((svc, idx) => {
              const on = s.serviceIds.includes(svc.id);
              return (
                <button key={svc.id} type="button" aria-pressed={on} onClick={() => s.toggleService(svc.id)} style={{ "--stagger-i": idx } as React.CSSProperties} className={cn(chipBase, "animate-stagger min-h-9 px-3 text-xs motion-reduce:animate-none", on ? chipOn : chipOff)}>
                  {on ? <Check className="size-3 text-primary" aria-hidden /> : <ServiceIcon name={svc.name} className="size-3" />}
                  <span>{svc.name}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {s.dynamicAspects.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {s.copy.aspectsPrompt}
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {s.dynamicAspects.map((a) => {
              const on = s.pickedAspects.includes(a.label);
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => s.toggleAspect(a.label)}
                  className={cn(chipBase, "min-h-9 px-3 text-xs", on ? chipOn : chipOff)}
                >
                  {on ? <Check className="size-3 text-primary" aria-hidden /> : <Plus className="size-3 text-primary/70" aria-hidden />}
                  <span>{a.label}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {staff.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Mention staff (optional)</legend>
          <StaffSpecialistToggle s={s} />
          <div className="flex flex-wrap gap-1.5">
            {s.visibleStaff.slice(0, 8).map((m) => {
              const on = s.selectedStaff.includes(m.name);
              return (
                <button key={m.name} type="button" aria-pressed={on} onClick={() => s.toggleStaffMember(m.name)} className={cn(chipBase, "min-h-9 px-3 text-xs", on ? chipOn : chipOff)}>
                  {on && <Sparkles className="size-3 text-primary" aria-hidden />}
                  <span>{m.name}</span>
                </button>
              );
            })}
          </div>
          <SelectedStaffDetails s={s} idPrefix="vr" />
        </fieldset>
      )}

      <StickyReviewFooter s={s} idPrefix="vr" label="Shape my words into a review" />
    </section>
  );
}
