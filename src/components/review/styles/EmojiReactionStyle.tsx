// Style 6: Emoji & Reaction — expressive mood/reaction icon picker + contextual follow-ups.
// Uses lucide-react icons only (no raw emoji codepoints) so emoji-icon-audit.test.ts remains green.
import { useState } from "react";
import { Award, Check, Flame, Frown, Heart, Laugh, Meh, Smile, Sparkles, ThumbsUp, Zap } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { cardSurfaceClass } from "@/lib/review-page-styles";
import { cn } from "@/lib/utils";
import { chipBase, chipOff, chipOn, CompactOptionsBar, LanguagePillSelect, SelectedStaffDetails, StaffSpecialistToggle, WriteDraftButton } from "@/components/review/styles/shared";
import type { ReviewWriterState } from "@/components/review/useReviewWriterState";

const REACTIONS = [
  { id: "loved", label: "Loved it", icon: Heart, phrase: "Loved the overall experience" },
  { id: "awesome", label: "Awesome", icon: Laugh, phrase: "Had a genuinely awesome experience" },
  { id: "smooth", label: "Super smooth", icon: Zap, phrase: "Everything felt smooth and effortless" },
  { id: "quality", label: "Top quality", icon: Award, phrase: "Impressed by the quality" },
  { id: "standout", label: "Standout", icon: Flame, phrase: "Definitely stood out for me" },
  { id: "friendly", label: "So friendly", icon: ThumbsUp, phrase: "Very friendly and welcoming team" },
] as const;

const MOOD_META = [
  { score: 1, label: "Rough", icon: Frown },
  { score: 2, label: "Fair", icon: Meh },
  { score: 3, label: "Good", icon: Smile },
  { score: 4, label: "Great", icon: Laugh },
  { score: 5, label: "Loved it", icon: Heart },
] as const;

export function EmojiReactionStyle({ s }: { s: ReviewWriterState }) {
  const { services, staff, options, rating = 0 } = s.props;
  const surface = cardSurfaceClass(s.props.cardStyle ?? "glass");
  const [pickedReactions, setPickedReactions] = useState<string[]>([]);
  const mood = MOOD_META.find((m) => m.score === (rating > 0 ? rating : 5)) ?? MOOD_META[4]!;
  const MoodIcon = mood.icon;

  function toggleReaction(r: (typeof REACTIONS)[number]) {
    const active = pickedReactions.includes(r.id);
    setPickedReactions((cur) => (active ? cur.filter((x) => x !== r.id) : [...cur, r.id]));
    s.insertStarterPhrase(r.phrase);
  }

  return (
    <section
      id="review-writer"
      className={cn(
        "mt-4 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-5 overflow-hidden rounded-3xl p-4 animate-float-in motion-reduce:animate-none sm:p-6",
        surface,
      )}
    >
      <div className="flex flex-col items-center gap-2 text-center">
        <div className="relative">
          <span aria-hidden className="animate-breathe pointer-events-none absolute -inset-1.5 rounded-full bg-star/25 blur-sm motion-reduce:hidden" />
          <span key={mood.score} className="relative grid size-14 animate-pop-in place-items-center rounded-full bg-star/15 text-star ring-4 ring-star/10 motion-reduce:animate-none" aria-hidden>
            <MoodIcon className="size-7" />
          </span>
        </div>
        <div className="space-y-0.5">
          <h2 className="text-xl font-bold tracking-tight">React to your visit!</h2>
          <p className="text-sm text-muted-foreground">Tap any reactions below — we&apos;ll turn them into natural words.</p>
        </div>
        <LanguagePillSelect s={s} />
      </div>

      <fieldset className="grid gap-2.5">
        <legend className="sr-only">Quick reactions</legend>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {REACTIONS.map((r, idx) => {
            const Icon = r.icon;
            const on = pickedReactions.includes(r.id);
            return (
              <button
                key={r.id}
                type="button"
                aria-pressed={on}
                onClick={() => toggleReaction(r)}
                style={{ "--stagger-i": idx } as React.CSSProperties}
                className={cn(
                  "animate-stagger flex min-h-[5.5rem] flex-col items-center justify-center gap-2 rounded-2xl border p-3 text-center transition-[color,background-color,border-color,transform,box-shadow] duration-150 hover:-translate-y-0.5 active:scale-[0.95] motion-reduce:animate-none motion-reduce:transition-none motion-reduce:hover:translate-y-0",
                  on
                    ? "border-primary bg-primary/14 text-foreground shadow-sm ring-2 ring-primary/25 scale-[1.03] motion-reduce:scale-100"
                    : "border-border/75 bg-card/80 text-muted-foreground hover:border-primary/45 hover:text-foreground hover:shadow-xs",
                )}
              >
                <span className={cn("grid size-10 place-items-center rounded-full", on ? "bg-primary text-primary-foreground" : "bg-secondary text-primary")} aria-hidden>
                  <Icon className="size-5" />
                </span>
                <span className="text-xs font-semibold sm:text-sm">{r.label}</span>
              </button>
            );
          })}
        </div>
      </fieldset>

      {services.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            What was this for? (optional)
          </legend>
          <div className="flex flex-wrap gap-2">
            {services.slice(0, 10).map((svc) => {
              const on = s.serviceIds.includes(svc.id);
              return (
                <button key={svc.id} type="button" aria-pressed={on} onClick={() => s.toggleService(svc.id)} className={cn(chipBase, "text-xs sm:text-sm", on ? chipOn : chipOff)}>
                  {on ? <Check className="size-3.5 text-primary" aria-hidden /> : <ServiceIcon name={svc.name} className="size-3.5" />}
                  <span>{svc.name}</span>
                </button>
              );
            })}
          </div>
          <SelectedStaffDetails s={s} idPrefix="er" />
        </fieldset>
      )}

      {s.dynamicAspects.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Extra details (optional)
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {s.dynamicAspects.slice(0, 6).map((a) => {
              const on = s.pickedAspects.includes(a.label);
              return (
                <button key={a.id} type="button" aria-pressed={on} onClick={() => s.toggleAspect(a.label)} className={cn(chipBase, "min-h-9 px-3 text-xs", on ? chipOn : chipOff)}>
                  <Sparkles className={cn("size-3", on ? "text-primary" : "opacity-60")} aria-hidden />
                  <span>{a.label}</span>
                </button>
              );
            })}
          </div>
          <SelectedStaffDetails s={s} idPrefix="er" />
        </fieldset>
      )}

      {staff.length > 0 && (
        <fieldset className="grid gap-2">
          <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Send love to a team member (optional)
          </legend>
          <StaffSpecialistToggle s={s} />
          <div className="flex flex-wrap gap-1.5">
            {s.visibleStaff.slice(0, 8).map((m) => {
              const on = s.selectedStaff.includes(m.name);
              return (
                <button key={m.name} type="button" aria-pressed={on} onClick={() => s.toggleStaffMember(m.name)} className={cn(chipBase, "min-h-9 px-3 text-xs", on ? chipOn : chipOff)}>
                  <Heart className={cn("size-3", on ? "fill-primary text-primary" : "opacity-60")} aria-hidden />
                  <span>{m.name}</span>
                </button>
              );
            })}
          </div>
          <SelectedStaffDetails s={s} idPrefix="er" />
        </fieldset>
      )}

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="er-words" className="text-xs font-medium text-muted-foreground">
            Your note (edit anything you tapped)
          </Label>
          <VoiceInput compact hideLangPicker={!s.props.showLanguageChoice} defaultLang={options.language} onText={s.handleVoiceText} />
        </div>
        <Textarea
          id="er-words"
          rows={2}
          maxLength={1000}
          placeholder={s.quickPrompts.placeholder}
          value={s.experience}
          onChange={(e) => s.setExperience(e.target.value)}
          className="rounded-xl text-sm"
        />
      </div>

      <CompactOptionsBar s={s} idPrefix="er" />
      <WriteDraftButton s={s} label="Turn reactions into a review" />
    </section>
  );
}
