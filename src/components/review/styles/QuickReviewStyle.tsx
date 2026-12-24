// Style 2: Quick Review — ultra-fast one-screen sprint for busy counters and walk-ins.
import { useState } from "react";
import { Check, ChevronDown, ChevronUp, Plus, Zap } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { cardSurfaceClass } from "@/lib/review-page-styles";
import { MAX_SELECTED_STAFF } from "@/lib/review-rules";
import { cn } from "@/lib/utils";
import { chipBase, chipOff, chipOn, LanguagePillSelect, QuickPhraseChips, SelectedStaffDetails, StaffGenderBanner, StaffSpecialistToggle, StickyReviewFooter, useStaffFocus } from "@/components/review/styles/shared";
import { HighlightsSection } from "@/components/review/HighlightsSection";
import type { ReviewWriterState } from "@/components/review/useReviewWriterState";

export function QuickReviewStyle({ s }: { s: ReviewWriterState }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [expandChecklist, setExpandChecklist] = useState(false);
  const staffHighlighted = useStaffFocus(s.props.focusStaffSignal, () => setMoreOpen(true));
  const { services, options } = s.props;
  const surface = cardSurfaceClass(s.props.cardStyle ?? "glass");
  const topServices = services.slice(0, 6);

  return (
    <section
      id="review-writer"
      className={cn(
        "mt-4 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-4 overflow-x-clip rounded-3xl p-4 animate-float-in motion-reduce:animate-none sm:p-5",
        surface,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand text-primary-foreground">
            <Zap className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-bold tracking-tight sm:text-lg">Quick 10-second review</h2>
            <p className="text-xs text-muted-foreground">Tap 1–2 items or say a line, then hit Write.</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <LanguagePillSelect s={s} />
          {s.ready && (
            <span className="hidden shrink-0 animate-pop-in rounded-full border border-success/40 bg-success/12 px-2.5 py-0.5 text-[11px] font-semibold text-foreground motion-reduce:animate-none sm:inline-flex">
              Ready
            </span>
          )}
        </div>
      </div>

      {topServices.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {topServices.map((svc, idx) => {
            const on = s.serviceIds.includes(svc.id);
            return (
              <button
                key={svc.id}
                type="button"
                aria-pressed={on}
                onClick={() => s.toggleService(svc.id)}
                style={{ "--stagger-i": idx } as React.CSSProperties}
                className={cn(chipBase, "animate-stagger min-h-9 px-3 text-xs motion-reduce:animate-none sm:text-sm", on ? chipOn : chipOff)}
              >
                {on ? <Check className="size-3.5 text-primary" aria-hidden /> : <ServiceIcon name={svc.name} className="size-3.5" />}
                <span>{svc.name}</span>
              </button>
            );
          })}
        </div>
      )}

      {s.withItems.map((svc) => (
        <fieldset key={svc.id} className="grid gap-2 rounded-2xl border border-primary/25 bg-primary/[0.04] p-3">
          <legend className="px-1 text-xs font-semibold text-primary">
            Which {svc.name}? (optional)
          </legend>
          <div className="flex flex-wrap gap-1.5">
            {[...new Set(svc.sub_services)].map((x) => {
              const on = s.subs.includes(x);
              return (
                <button key={x} type="button" aria-pressed={on} onClick={() => s.toggleSub(x)} className={cn(chipBase, "min-h-8 px-2.5 text-xs", on ? chipOn : chipOff)}>
                  {on && <Check className="size-3 text-primary" aria-hidden />}
                  <span>{x}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}

      <HighlightsSection s={s} compact initialCount={8} />

      <div className="grid gap-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="qr-words" className="text-xs font-medium text-muted-foreground">
            Quick note (optional)
          </Label>
          <VoiceInput compact hideLangPicker={!s.props.showLanguageChoice} defaultLang={options.language} onText={s.handleVoiceText} />
        </div>
        <Input
          id="qr-words"
          maxLength={1000}
          placeholder={s.quickPrompts.placeholder}
          value={s.experience}
          onChange={(e) => s.setExperience(e.target.value)}
          className="h-11 rounded-xl text-sm"
        />
        <QuickPhraseChips s={s} />
      </div>

      {(services.length > 6 || s.hasTeamSection || s.visibleChecklist.length > 0) && (
        <button
          type="button"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen((v) => !v)}
          className="inline-flex justify-self-start items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          {moreOpen ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
          {moreOpen ? "Hide extra details" : "Add more details or credit staff"}
        </button>
      )}

      {moreOpen && (
        <div className="grid gap-3 rounded-2xl border border-border/60 bg-secondary/20 p-3 animate-pop-in motion-reduce:animate-none">
          {services.length > 6 && (
            <div className="flex flex-wrap gap-1.5">
              {services.slice(6).map((svc) => {
                const on = s.serviceIds.includes(svc.id);
                return (
                  <button
                    key={svc.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => s.toggleService(svc.id)}
                    className={cn(chipBase, "min-h-8 px-2.5 text-xs", on ? chipOn : chipOff)}
                  >
                    {svc.name}
                  </button>
                );
              })}
            </div>
          )}
          {s.visibleChecklist.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {(expandChecklist ? s.visibleChecklist : s.visibleChecklist.slice(0, 8)).map((c) => {
                const on = s.ticked.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => s.toggleChecklist(c.id)}
                    className={cn(chipBase, "min-h-8 px-2.5 text-xs", on ? chipOn : chipOff)}
                  >
                    {c.label}
                  </button>
                );
              })}
              {s.visibleChecklist.length > 8 && (
                <button
                  type="button"
                  onClick={() => setExpandChecklist((v) => !v)}
                  className={cn(chipBase, chipOff, "min-h-8 px-2.5 text-xs text-primary")}
                >
                  <Plus className="size-3" aria-hidden /> {expandChecklist ? "Show fewer" : `Show all (${s.visibleChecklist.length})`}
                </button>
              )}
            </div>
          )}
          {s.hasTeamSection && (
            <div
              id="rw-step-team"
              className={cn(
                "grid gap-2 rounded-2xl transition-all",
                staffHighlighted && "ring-2 ring-primary/45 ring-offset-2 ring-offset-background",
              )}
            >
              <StaffGenderBanner s={s} />
              <StaffSpecialistToggle s={s} />
              {s.visibleStaff.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {s.visibleStaff.map((m) => {
                    const on = s.selectedStaff.includes(m.name);
                    const disabled = !on && s.selectedStaff.length >= MAX_SELECTED_STAFF;
                    return (
                      <button
                        key={`${m.role}-${m.name}`}
                        type="button"
                        aria-pressed={on}
                        disabled={disabled}
                        onClick={() => s.toggleStaffMember(m.name)}
                        className={cn(chipBase, "min-h-8 px-2.5 text-xs disabled:opacity-50", on ? chipOn : chipOff)}
                      >
                        {m.name}
                      </button>
                    );
                  })}
                </div>
              )}
              <SelectedStaffDetails s={s} idPrefix="qr" />
            </div>
          )}
        </div>
      )}

      <StickyReviewFooter s={s} idPrefix="qr" label="Write quick review" compactPadding />
    </section>
  );
}
