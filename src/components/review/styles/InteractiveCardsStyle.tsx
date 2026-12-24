// Style 5: Interactive Cards — rich visual tile showcase for thumb-friendly multi-selection.
import { useState } from "react";
import { Check, ChevronDown, ChevronUp, LayoutGrid, Plus, Search, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { cardSurfaceClass } from "@/lib/review-page-styles";
import { MAX_SELECTED_STAFF } from "@/lib/review-rules";
import { cn } from "@/lib/utils";
import { chipBase, chipOff, chipOn, LanguagePillSelect, QuickPhraseChips, SelectedStaffDetails, StaffGenderBanner, StaffSpecialistToggle, StickyReviewFooter, useStaffFocus } from "@/components/review/styles/shared";
import { HighlightsSection } from "@/components/review/HighlightsSection";
import { staffInitials, type ReviewWriterState } from "@/components/review/useReviewWriterState";

export function InteractiveCardsStyle({ s }: { s: ReviewWriterState }) {
  const { services, options } = s.props;
  const [expandChecklist, setExpandChecklist] = useState(false);
  const surface = cardSurfaceClass(s.props.cardStyle ?? "glass");
  const staffHighlighted = useStaffFocus(s.props.focusStaffSignal);

  return (
    <section
      id="review-writer"
      className={cn(
        "mt-4 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-5 overflow-x-clip rounded-3xl p-4 animate-float-in motion-reduce:animate-none sm:p-6",
        surface,
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-2xl bg-brand text-primary-foreground shadow-sm" aria-hidden>
            <LayoutGrid className="size-4.5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-lg font-bold tracking-tight">Build your review with cards</h2>
            <p className="text-xs text-muted-foreground">Tap any cards that match your experience</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <LanguagePillSelect s={s} />
          {(s.serviceIds.length + s.highlightCount + s.visibleSelectedStaff.length) > 0 && (
            <span className="hidden shrink-0 animate-pop-in rounded-full border border-primary/35 bg-primary/12 px-2.5 py-1 text-xs font-semibold text-foreground tabular-nums motion-reduce:animate-none sm:inline-flex">
              {s.serviceIds.length + s.highlightCount + s.visibleSelectedStaff.length} picked
            </span>
          )}
        </div>
      </div>

      {services.length > 0 && (
        <fieldset className="grid gap-3">
          <legend className="text-sm font-semibold">{s.copy.servicesPrompt}</legend>
          {services.length >= 8 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                value={s.serviceQuery}
                onChange={(e) => s.setServiceQuery(e.target.value)}
                placeholder="Filter cards…"
                aria-label="Filter services"
                maxLength={60}
                className="h-9 rounded-xl pl-9 text-sm"
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {s.matchingServices.map((svc, idx) => {
              const on = s.serviceIds.includes(svc.id);
              return (
                <button
                  key={svc.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => s.toggleService(svc.id)}
                  style={{ "--stagger-i": idx } as React.CSSProperties}
                  className={cn(
                    "animate-stagger relative flex min-h-[6.5rem] flex-col items-center justify-center gap-2 rounded-2xl border p-3 text-center transition-[color,background-color,border-color,transform,box-shadow] duration-150 active:scale-[0.96] motion-reduce:animate-none motion-reduce:transition-none",
                    on
                      ? "border-primary bg-primary/14 shadow-md ring-2 ring-primary/25"
                      : "border-border/75 bg-card/85 hover:-translate-y-1 hover:border-primary/45 hover:shadow-md motion-reduce:hover:translate-y-0",
                  )}
                >
                  {on && (
                    <span className="absolute right-2 top-2 grid size-5 animate-pop-in place-items-center rounded-full bg-primary text-primary-foreground motion-reduce:animate-none" aria-hidden>
                      <Check className="size-3" strokeWidth={3} />
                    </span>
                  )}
                  <span className={cn("grid size-11 place-items-center rounded-2xl transition-colors", on ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary")} aria-hidden>
                    <ServiceIcon name={svc.name} className="size-5" />
                  </span>
                  <span className="line-clamp-2 text-xs font-semibold leading-snug text-foreground sm:text-sm">
                    {svc.name}
                  </span>
                </button>
              );
            })}
            {!s.matchingServices.length && (
              <p className="col-span-full py-2 text-xs text-muted-foreground">No services match &ldquo;{s.serviceQuery.trim()}&rdquo;.</p>
            )}
          </div>
        </fieldset>
      )}

      {s.withItems.map((svc) => (
        <fieldset key={svc.id} className="grid gap-2 rounded-2xl border border-primary/25 bg-primary/[0.04] p-3.5 animate-rise motion-reduce:animate-none">
          <legend className="px-1 text-xs font-semibold uppercase tracking-wider text-primary">
            Pick {svc.name} options
          </legend>
          <div className="flex flex-wrap gap-2">
            {[...new Set(svc.sub_services)].map((x) => {
              const on = s.subs.includes(x);
              return (
                <button key={x} type="button" aria-pressed={on} onClick={() => s.toggleSub(x)} className={cn(chipBase, "text-xs", on ? chipOn : chipOff)}>
                  {on && <Check className="size-3 text-primary" aria-hidden />}
                  <span>{x}</span>
                </button>
              );
            })}
            {!s.matchingServices.length && (
              <p className="col-span-full py-2 text-xs text-muted-foreground">No services match &ldquo;{s.serviceQuery.trim()}&rdquo;.</p>
            )}
          </div>
        </fieldset>
      ))}

      {(s.visibleChecklist.length > 0 || s.dynamicAspects.length > 0) && (
        <div className="grid gap-3">
          {s.visibleChecklist.length > 0 && (
            <fieldset className="grid gap-2.5">
              <legend className="text-sm font-semibold">Highlight cards (optional)</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(expandChecklist ? s.visibleChecklist : s.visibleChecklist.slice(0, 6)).map((c) => {
                  const on = s.ticked.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => s.toggleChecklist(c.id)}
                      className={cn(
                        "flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left text-sm font-medium transition-colors",
                        on ? "border-primary bg-primary/14 text-foreground" : "border-border/70 bg-card/70 text-muted-foreground hover:border-primary/45 hover:text-foreground",
                      )}
                    >
                      <span className="min-w-0 break-words">{c.label}</span>
                      {on ? <Check className="size-4 shrink-0 text-primary" aria-hidden /> : <Plus className="size-4 shrink-0 opacity-60" aria-hidden />}
                    </button>
                  );
                })}
              </div>
              {s.visibleChecklist.length > 6 && (
                <button
                  type="button"
                  onClick={() => setExpandChecklist((v) => !v)}
                  className="inline-flex justify-self-start items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  {expandChecklist ? <><ChevronUp className="size-3.5" aria-hidden /> Show fewer</> : <><ChevronDown className="size-3.5" aria-hidden /> Show all ({s.visibleChecklist.length})</>}
                </button>
              )}
            </fieldset>
          )}
          <HighlightsSection s={s} initialCount={10} />
        </div>
      )}

      {s.hasTeamSection && (
        <fieldset
          id="rw-step-team"
          className={cn(
            "grid gap-2.5 rounded-2xl transition-all",
            staffHighlighted && "ring-2 ring-primary/45 ring-offset-4 ring-offset-background",
          )}
        >
          <legend className="flex items-center gap-1.5 text-sm font-semibold">
            <Users className="size-4 text-primary" aria-hidden /> Credit the team (optional)
          </legend>
          <StaffGenderBanner s={s} />
          <StaffSpecialistToggle s={s} />
          {s.visibleStaff.length > 0 && (
            <div className="flex flex-wrap gap-2">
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
                    className={cn(
                      "flex min-h-11 items-center gap-2 rounded-2xl border px-3 py-1.5 text-sm font-medium transition-all disabled:opacity-50",
                      on ? "border-primary bg-primary/14 text-foreground shadow-xs" : "border-border/75 bg-card/75 text-muted-foreground hover:border-primary/45",
                    )}
                  >
                    <span className={cn("grid size-7 shrink-0 place-items-center rounded-full text-[10px] font-bold", on ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground")} aria-hidden>
                      {staffInitials(m.name)}
                    </span>
                    <span>{m.name}</span>
                  </button>
                );
              })}
            </div>
          )}
          <SelectedStaffDetails s={s} idPrefix="ic" />
        </fieldset>
      )}

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="ic-words" className="text-sm font-semibold">Add a personal note (optional)</Label>
          <VoiceInput compact hideLangPicker={!s.props.showLanguageChoice} defaultLang={options.language} onText={s.handleVoiceText} />
        </div>
        <Textarea
          id="ic-words"
          rows={2}
          maxLength={1000}
          placeholder={s.quickPrompts.placeholder}
          value={s.experience}
          onChange={(e) => s.setExperience(e.target.value)}
          className="rounded-xl"
        />
        <QuickPhraseChips s={s} />
      </div>

      <StickyReviewFooter s={s} idPrefix="ic" label="Write from selected cards" />
    </section>
  );
}
