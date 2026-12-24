// Style 10: One-Click Review — ultra-fast single-tap AI draft generation managed by the business owner.
// Supports owner-configured headline/subtitle, CTA label, one-click vibe presets, compact options bar,
// and an optional collapsible drawer for services, highlights, staff and custom notes.
import { useState } from "react";
import { Check, ChevronDown, ChevronUp, Loader2, Sparkles, Users, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { buttonAppearanceClass, cardSurfaceClass, DEFAULT_ONE_CLICK_CONFIG } from "@/lib/review-page-styles";
import { MAX_SELECTED_STAFF } from "@/lib/review-rules";
import { cn } from "@/lib/utils";
import {
  chipBase,
  chipOff,
  chipOn,
  LanguagePillSelect,
  QuickOptionsStrip,
  SelectedStaffDetails,
  StaffGenderBanner,
  StaffSpecialistToggle,
  useStaffFocus,
} from "@/components/review/styles/shared";
import { HighlightsSection } from "@/components/review/HighlightsSection";
import type { ReviewWriterState } from "@/components/review/useReviewWriterState";

export function OneClickReviewStyle({ s }: { s: ReviewWriterState }) {
  const { services, options, busy } = s.props;
  const cfg = s.props.oneClickConfig ?? DEFAULT_ONE_CLICK_CONFIG;
  const surface = cardSurfaceClass(s.props.cardStyle ?? "glass");
  const btnShape = buttonAppearanceClass(s.props.buttonStyle ?? "rounded");
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [expandServices, setExpandServices] = useState(false);
  const staffHighlighted = useStaffFocus(s.props.focusStaffSignal, () => setDetailsOpen(true));
  const showDetailsToggle = cfg.showOptionalDetails || s.hasTeamSection;

  return (
    <section
      id="review-writer"
      className={cn(
        "mt-4 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-4 overflow-x-clip rounded-3xl p-4 animate-float-in motion-reduce:animate-none sm:p-6",
        surface,
      )}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative shrink-0">
            <span
              aria-hidden
              className="animate-breathe pointer-events-none absolute -inset-1.5 rounded-2xl bg-primary/25 blur-sm motion-reduce:hidden"
            />
            <span className="relative grid size-11 place-items-center rounded-2xl bg-brand text-primary-foreground shadow-sm">
              <Zap className="size-5" aria-hidden />
            </span>
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-bold leading-snug tracking-tight sm:text-xl">
              {cfg.headline || DEFAULT_ONE_CLICK_CONFIG.headline}
            </h2>
            {cfg.subtitle && (
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                {cfg.subtitle}
              </p>
            )}
          </div>
        </div>
        <LanguagePillSelect s={s} />
      </div>

      {/* Primary One-Click Generate Action */}
      <div className="grid gap-3 rounded-2xl border border-primary/25 bg-primary/[0.04] p-3.5 sm:p-4">
        <Button
          type="button"
          variant="hero"
          size="lg"
          disabled={busy}
          onClick={() => s.submitOneClick()}
          className={cn(
            "btn-shimmer min-h-13 w-full text-base font-bold shadow-md transition-transform active:scale-[0.98] motion-reduce:transition-none",
            btnShape,
          )}
        >
          {busy ? (
            <>
              <Loader2 className="size-5 animate-spin" aria-hidden />
              <span>Writing your review…</span>
            </>
          ) : (
            <>
              <Sparkles className="size-5" aria-hidden />
              <span>{cfg.buttonLabel || DEFAULT_ONE_CLICK_CONFIG.buttonLabel}</span>
            </>
          )}
        </Button>

        {cfg.quickVibes.length > 0 && (
          <div className="grid gap-2">
            <p className="text-center text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Or tap a vibe for instant generation
            </p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {cfg.quickVibes.map((vibe, idx) => (
                <button
                  key={`${idx}-${vibe}`}
                  type="button"
                  disabled={busy}
                  onClick={() => s.submitOneClick(vibe)}
                  style={{ "--stagger-i": idx } as React.CSSProperties}
                  className={cn(
                    chipBase,
                    chipOff,
                    "animate-stagger min-h-9 px-3 text-xs font-medium hover:border-primary hover:bg-primary/10 hover:text-foreground disabled:opacity-50 motion-reduce:animate-none",
                  )}
                >
                  <Zap className="size-3 shrink-0 text-primary" aria-hidden />
                  <span>{vibe}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <p className="text-center text-[11px] text-muted-foreground">
          You can read, edit or rewrite the draft before choosing whether to post it.
        </p>
      </div>

      {/* Optional Compact Language / Length / Tone Bar */}
      {cfg.showOptionsBar && (
        <div className="grid gap-2 rounded-2xl border border-border/65 bg-card/65 p-3">
          <QuickOptionsStrip s={s} idPrefix="oc" />
        </div>
      )}

      {/* Optional Expandable Details Drawer */}
      {showDetailsToggle && (
        <button
          type="button"
          aria-expanded={detailsOpen}
          onClick={() => setDetailsOpen((v) => !v)}
          className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-border/75 bg-card/70 px-3.5 text-xs font-semibold text-primary transition-colors hover:border-primary/45 hover:bg-primary/5"
        >
          {detailsOpen ? <ChevronUp className="size-3.5" aria-hidden /> : <ChevronDown className="size-3.5" aria-hidden />}
          <span>
            {detailsOpen
              ? "Hide optional details"
              : "Want to add a service, highlight, staff or note? (optional)"}
          </span>
        </button>
      )}

      {detailsOpen && (
        <div className="grid min-w-0 gap-4 rounded-2xl border border-border/70 bg-secondary/20 p-3.5 animate-pop-in motion-reduce:animate-none sm:p-4">
          {services.length > 0 && (
            <fieldset className="grid gap-2">
              <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                What did you visit for? (optional)
              </legend>
              <div className="flex flex-wrap gap-1.5">
                {(expandServices ? services : services.slice(0, 14)).map((svc) => {
                  const on = s.serviceIds.includes(svc.id);
                  return (
                    <button
                      key={svc.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => s.toggleService(svc.id)}
                      className={cn(chipBase, "min-h-9 px-3 text-xs", on ? chipOn : chipOff)}
                    >
                      {on ? <Check className="size-3 text-primary" aria-hidden /> : <ServiceIcon name={svc.name} className="size-3" />}
                      <span>{svc.name}</span>
                    </button>
                  );
                })}
                {services.length > 14 && (
                  <button
                    type="button"
                    onClick={() => setExpandServices((v) => !v)}
                    className={cn(chipBase, chipOff, "min-h-9 px-3 text-xs text-primary")}
                  >
                    {expandServices ? "Show fewer" : `Show all (${services.length})`}
                  </button>
                )}
              </div>
            </fieldset>
          )}

          <HighlightsSection s={s} compact initialCount={8} />

          {s.hasTeamSection && (
            <fieldset
              id="rw-step-team"
              className={cn(
                "grid gap-2 rounded-2xl transition-all",
                staffHighlighted && "ring-2 ring-primary/45 ring-offset-2 ring-offset-background",
              )}
            >
              <legend className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                <Users className="size-3.5 text-primary" aria-hidden /> Mention staff (optional)
              </legend>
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
                        className={cn(chipBase, "min-h-9 px-3 text-xs disabled:opacity-50", on ? chipOn : chipOff)}
                      >
                        {on && <Check className="size-3 text-primary" aria-hidden />}
                        <span>{m.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              <SelectedStaffDetails s={s} idPrefix="oc" />
            </fieldset>
          )}

          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="oc-note" className="text-xs font-medium text-muted-foreground">
                Own words (optional)
              </Label>
              <VoiceInput
                compact
                hideLangPicker={!s.props.showLanguageChoice}
                defaultLang={options.language}
                onText={s.handleVoiceText}
              />
            </div>
            <Input
              id="oc-note"
              maxLength={1000}
              placeholder={s.quickPrompts.placeholder}
              value={s.experience}
              onChange={(e) => s.setExperience(e.target.value)}
              className="h-10 rounded-xl text-sm"
            />
          </div>

          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => s.submitOneClick()}
            className={cn("min-h-10 w-full font-semibold border-primary/40", btnShape)}
          >
            <Sparkles className="size-4 text-primary" aria-hidden />
            <span>Generate with my selections</span>
          </Button>
        </div>
      )}
    </section>
  );
}
