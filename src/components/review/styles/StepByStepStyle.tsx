// Style 3: Step-by-Step Interactive — focused guided cards with progress bar, Back/Next/Skip and review recipe.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  MessageSquareText,
  Mic,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { cardSurfaceClass } from "@/lib/review-page-styles";
import { joinList, MAX_SELECTED_STAFF } from "@/lib/review-rules";
import { cn } from "@/lib/utils";
import { chipBase, chipOff, chipOn, LanguagePillSelect, QuickOptionsStrip, SelectedStaffDetails, StaffSpecialistToggle, WriteDraftButton } from "@/components/review/styles/shared";
import { staffInitials, type ReviewWriterState } from "@/components/review/useReviewWriterState";

type StepId = "services" | "highlights" | "team" | "express";

function highlightEncouragement(count: number): string {
  if (count === 0) return "Tap every vibe that fits — or skip straight ahead!";
  if (count === 1) return "Great pick! Tap another or hit Next.";
  if (count === 2) return "Nice! One more detail or let's keep rolling.";
  return "Awesome picks — your review will feel super real!";
}

export function StepByStepStyle({ s }: { s: ReviewWriterState }) {
  const { services, staff, options } = s.props;
  const surface = cardSurfaceClass(s.props.cardStyle ?? "glass");
  const cardTopRef = useRef<HTMLDivElement>(null);
  const [showAllServices, setShowAllServices] = useState(false);
  const [showAllChecklist, setShowAllChecklist] = useState(false);
  const [showAllAspects, setShowAllAspects] = useState(false);

  const stepOrder = useMemo<StepId[]>(() => {
    const list: StepId[] = [];
    if (services.length > 0) list.push("services");
    if (s.visibleChecklist.length > 0 || s.dynamicAspects.length > 0) list.push("highlights");
    if (staff.length > 0) list.push("team");
    list.push("express");
    return list;
  }, [services.length, s.visibleChecklist.length, s.dynamicAspects.length, staff.length]);

  const [activeStep, setActiveStep] = useState<StepId>(stepOrder[0] ?? "express");
  const [stepDir, setStepDir] = useState<"next" | "back">("next");

  useEffect(() => {
    if (!stepOrder.includes(activeStep)) setActiveStep(stepOrder[0] ?? "express");
  }, [stepOrder, activeStep]);

  const stepIndex = Math.max(0, stepOrder.indexOf(activeStep));
  const totalSteps = stepOrder.length;
  const progressPct = Math.round(((stepIndex + 1) / Math.max(1, totalSteps)) * 100);

  function goToStep(next: StepId) {
    const nextIdx = stepOrder.indexOf(next);
    setStepDir(nextIdx >= stepIndex ? "next" : "back");
    setActiveStep(next);
    requestAnimationFrame(() => {
      cardTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  const goNext = () => {
    const next = stepOrder[stepIndex + 1];
    if (next) goToStep(next);
  };
  const goBack = () => {
    const prev = stepOrder[stepIndex - 1];
    if (prev) goToStep(prev);
  };

  const visibleServiceCards = useMemo(() => {
    if (showAllServices || s.serviceQuery.trim() || s.matchingServices.length <= 8) return s.matchingServices;
    const base = s.matchingServices.slice(0, 8);
    const seen = new Set(base.map((x) => x.id));
    const pinned = s.matchingServices.filter((x) => s.serviceIds.includes(x.id) && !seen.has(x.id));
    return pinned.length ? [...base, ...pinned] : base;
  }, [s.matchingServices, showAllServices, s.serviceQuery, s.serviceIds]);

  const hiddenServicesCount = Math.max(0, s.matchingServices.length - visibleServiceCards.length);
  const shownChecklistItems = showAllChecklist ? s.visibleChecklist : s.visibleChecklist.slice(0, 8);
  const hiddenChecklistCount = Math.max(0, s.visibleChecklist.length - shownChecklistItems.length);
  const shownAspects = showAllAspects ? s.dynamicAspects : s.dynamicAspects.slice(0, 6);
  const hiddenAspectsCount = Math.max(0, s.dynamicAspects.length - shownAspects.length);

  const stepMeta: Record<StepId, { label: string; done: boolean }> = {
    services: { label: "What you got", done: s.serviceIds.length > 0 },
    highlights: { label: "Vibe", done: s.highlightCount > 0 },
    team: { label: "Team", done: s.selectedStaff.length > 0 },
    express: { label: "Write", done: s.hasWords },
  };

  return (
    <section
      id="review-writer"
      ref={cardTopRef}
      className={cn(
        "relative mt-4 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-5 overflow-x-clip rounded-3xl p-4 animate-float-in motion-reduce:animate-none sm:p-6",
        surface,
      )}
    >
      <div className="grid min-w-0 gap-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand text-primary-foreground shadow-sm">
              <Sparkles className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="whitespace-nowrap text-xs font-semibold uppercase tracking-wider text-primary">
                Step {stepIndex + 1} of {totalSteps}
              </p>
              <p className="hidden truncate text-xs text-muted-foreground sm:block">{s.copy.writerTitle}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {activeStep !== "express" && <LanguagePillSelect s={s} />}
            {s.ready && activeStep !== "express" ? (
              <button
                type="button"
                disabled={s.props.busy}
                onClick={s.submit}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/40 bg-primary/14 px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap text-foreground shadow-xs hover:bg-primary/20"
              >
                <Sparkles className="size-3.5 text-primary" aria-hidden />
                Write now
              </button>
            ) : (
              <span className="shrink-0 rounded-full border border-border/70 bg-secondary/40 px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
                {progressPct}%
              </span>
            )}
          </div>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary" aria-hidden>
          <div
            className="progress-sheen h-full rounded-full bg-brand transition-[width] duration-300 ease-out motion-reduce:transition-none"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {totalSteps > 1 && (
          <nav aria-label="Review steps" className="flex max-w-full gap-1.5 overflow-x-auto pb-0.5 overscroll-x-contain">
            {stepOrder.map((id, i) => {
              const current = id === activeStep;
              const meta = stepMeta[id];
              return (
                <button
                  key={id}
                  type="button"
                  aria-current={current ? "step" : undefined}
                  onClick={() => goToStep(id)}
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    current
                      ? "border-primary bg-primary text-primary-foreground shadow-xs"
                      : meta.done
                        ? "border-primary/40 bg-primary/12 text-foreground"
                        : "border-border/60 bg-background/60 text-muted-foreground hover:border-primary/35",
                  )}
                >
                  {meta.done && !current ? <Check className="size-3" strokeWidth={3} aria-hidden /> : <span className="text-[10px] opacity-80">{i + 1}</span>}
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>

      <div
        key={activeStep}
        className={cn(
          "grid min-w-0 gap-4 motion-reduce:animate-none",
          stepDir === "back" ? "animate-step-back" : "animate-step-in",
        )}
      >
        {activeStep === "services" && (
          <>
            <div className="space-y-1">
              <h2 className="text-xl font-bold leading-snug tracking-tight sm:text-2xl">{s.copy.servicesPrompt}</h2>
              <p className="text-sm text-muted-foreground">Tap one or more — it only takes a couple of seconds!</p>
            </div>

            {services.length >= 8 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input
                  type="search"
                  value={s.serviceQuery}
                  onChange={(e) => s.setServiceQuery(e.target.value)}
                  placeholder="Search services or items…"
                  aria-label="Search services"
                  maxLength={60}
                  className="h-10 rounded-xl pl-9 text-sm"
                />
              </div>
            )}

            <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2">
              {visibleServiceCards.map((svc, idx) => {
                const on = s.serviceIds.includes(svc.id);
                return (
                  <button
                    key={svc.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => s.toggleService(svc.id)}
                    style={{ "--stagger-i": idx } as React.CSSProperties}
                    className={cn(
                      "animate-stagger group grid min-h-[3.75rem] min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border p-3 text-left transition-[color,background-color,border-color,transform,box-shadow] duration-150 hover:-translate-y-0.5 active:scale-[0.98] motion-reduce:animate-none motion-reduce:transition-none motion-reduce:hover:translate-y-0",
                      on ? "border-primary bg-primary/12 shadow-sm ring-2 ring-primary/25" : "border-border/75 bg-card/80 hover:border-primary/45 hover:shadow-xs",
                    )}
                  >
                    <span className={cn("grid size-10 shrink-0 place-items-center rounded-xl", on ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary")} aria-hidden>
                      <ServiceIcon name={svc.name} className="size-4.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-semibold leading-snug text-foreground">{svc.name}</span>
                      {svc.sub_services.length > 0 ? (
                        <span className="block truncate text-xs text-muted-foreground">{svc.sub_services.length} option{svc.sub_services.length > 1 ? "s" : ""}</span>
                      ) : svc.description ? (
                        <span className="block truncate text-xs text-muted-foreground">{svc.description}</span>
                      ) : null}
                    </span>
                    <span className={cn("grid size-5 shrink-0 place-items-center rounded-full border", on ? "border-primary bg-primary text-primary-foreground" : "border-border/80 bg-background/60")} aria-hidden>
                      {on && <Check className="size-3" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>

            {hiddenServicesCount > 0 || (showAllServices && services.length > 8 && !s.serviceQuery.trim()) ? (
              <button
                type="button"
                onClick={() => setShowAllServices((v) => !v)}
                className="inline-flex justify-self-start items-center gap-1.5 rounded-full border border-border/75 bg-secondary/45 px-3.5 py-1.5 text-xs font-medium text-foreground"
              >
                {showAllServices ? <><ChevronUp className="size-3.5" aria-hidden /> Show fewer</> : <><ChevronDown className="size-3.5" aria-hidden /> Show all {s.matchingServices.length} (+{hiddenServicesCount})</>}
              </button>
            ) : null}

            {s.withItems.map((svc) => (
              <fieldset key={svc.id} className="grid gap-2.5 rounded-2xl border border-primary/25 bg-primary/[0.05] p-3.5">
                <legend className="px-1 text-sm font-semibold">Which {svc.name}? (optional)</legend>
                <div className="flex flex-wrap gap-2">
                  {[...new Set(svc.sub_services)].map((x) => {
                    const on = s.subs.includes(x);
                    return (
                      <button key={x} type="button" aria-pressed={on} onClick={() => s.toggleSub(x)} className={cn(chipBase, on ? chipOn : chipOff)}>
                        {on ? <Check className="size-3.5 text-primary" aria-hidden /> : <ServiceIcon name={x} className="size-3.5" />}
                        <span>{x}</span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ))}

            {s.relatedAddOns.length > 0 && (
              <fieldset className="grid gap-2 rounded-2xl border border-dashed border-primary/35 bg-primary/[0.04] p-3.5">
                <legend className="px-1 text-xs font-medium text-muted-foreground">{s.copy.addonsPrompt}</legend>
                <div className="flex flex-wrap gap-2">
                  {s.relatedAddOns.map((svc) => (
                    <button key={svc.id} type="button" onClick={() => s.toggleService(svc.id)} className={cn(chipBase, chipOff)}>
                      <Plus className="size-3.5 text-primary" aria-hidden />
                      <span>{svc.name}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

          </>
        )}

        {activeStep === "highlights" && (
          <>
            <div className="space-y-1">
              <h2 className="text-xl font-bold leading-snug tracking-tight sm:text-2xl">What stood out?</h2>
              <p className="text-sm text-muted-foreground" aria-live="polite">{highlightEncouragement(s.highlightCount)}</p>
            </div>

            {s.visibleChecklist.length > 0 && (
              <div className="grid gap-3">
                {[...new Set(shownChecklistItems.map((c) => c.section))].map((sec) => (
                  <div key={sec} className="grid gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{sec}</p>
                    <div className="flex flex-wrap gap-2">
                      {shownChecklistItems.filter((c) => c.section === sec).map((c) => {
                        const on = s.ticked.includes(c.id);
                        return (
                          <button key={c.id} type="button" aria-pressed={on} onClick={() => s.toggleChecklist(c.id)} className={cn(chipBase, on ? chipOn : chipOff)}>
                            {on ? <Check className="size-3.5 text-primary" aria-hidden /> : <Plus className="size-3.5 text-primary/70" aria-hidden />}
                            <span>{c.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {(hiddenChecklistCount > 0 || showAllChecklist) && s.visibleChecklist.length > 8 && (
                  <button type="button" onClick={() => setShowAllChecklist((v) => !v)} className="justify-self-start text-xs font-medium text-primary hover:underline">
                    {showAllChecklist ? "Fewer details" : `More details (+${hiddenChecklistCount})`}
                  </button>
                )}
              </div>
            )}

            {s.dynamicAspects.length > 0 && (
              <div className="grid gap-2.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{s.copy.aspectsPrompt}</p>
                <div className="flex flex-wrap gap-2">
                  {shownAspects.map((a) => {
                    const on = s.pickedAspects.includes(a.label);
                    return (
                      <button key={a.id} type="button" aria-pressed={on} onClick={() => s.toggleAspect(a.label)} className={cn(chipBase, on ? chipOn : chipOff)}>
                        {on ? <Check className="size-3.5 text-primary" aria-hidden /> : <Plus className="size-3.5 text-primary/70" aria-hidden />}
                        <span>{a.label}</span>
                      </button>
                    );
                  })}
                </div>
                {(hiddenAspectsCount > 0 || showAllAspects) && s.dynamicAspects.length > 6 && (
                  <button type="button" onClick={() => setShowAllAspects((v) => !v)} className="justify-self-start text-xs font-medium text-primary hover:underline">
                    {showAllAspects ? "Fewer highlights" : `More highlights (+${hiddenAspectsCount})`}
                  </button>
                )}
              </div>
            )}

          </>
        )}

        {activeStep === "team" && (
          <>
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-xl font-bold leading-snug tracking-tight sm:text-2xl">
                <Users className="size-5 text-primary" aria-hidden /> Want to shout out anyone?
              </h2>
              <p className="text-sm text-muted-foreground">{s.copy.staffPrompt}</p>
            </div>

            <StaffSpecialistToggle s={s} />

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
                      "grid min-h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border p-3 text-left transition-all disabled:opacity-50",
                      on ? "border-primary bg-primary/12 ring-2 ring-primary/25" : "border-border/75 bg-card/80 hover:border-primary/45",
                    )}
                  >
                    <span className={cn("grid size-10 shrink-0 place-items-center rounded-full text-xs font-bold", on ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground")} aria-hidden>
                      {on ? <Check className="size-4" strokeWidth={3} /> : staffInitials(m.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground">{m.name}</span>
                      {m.role && <span className="block truncate text-xs text-muted-foreground">{m.role}</span>}
                    </span>
                    <span className={cn("grid size-5 shrink-0 place-items-center rounded-full border", on ? "border-primary bg-primary text-primary-foreground" : "border-border/80")} aria-hidden>
                      {on && <Check className="size-3" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                s.clearStaff();
                goNext();
              }}
              className="inline-flex min-h-10 justify-self-start items-center gap-1.5 rounded-full border border-dashed border-border px-3.5 text-xs font-medium text-muted-foreground hover:border-primary/45 hover:text-foreground"
            >
              {s.copy.skipStaff} — continue <ArrowRight className="size-3.5" aria-hidden />
            </button>

            <SelectedStaffDetails s={s} idPrefix="sbs" />
          </>
        )}

        {activeStep === "express" && (
          <>
            <div className="space-y-1">
              <h2 className="text-xl font-bold leading-snug tracking-tight sm:text-2xl">
                {s.ready ? "Almost done! Want to add a line?" : "Tell us in your own words!"}
              </h2>
              <p className="text-sm text-muted-foreground">Speak, tap a quick phrase, or just hit Write — we&apos;ll craft it naturally.</p>
            </div>

            <div className="grid min-w-0 gap-3 rounded-2xl border border-primary/20 bg-surface-alt/70 p-3.5 sm:p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="rw-experience" className="flex items-center gap-2 text-sm font-semibold">
                  <MessageSquareText className="size-4 text-primary" aria-hidden />
                  <span>{s.copy.experiencePrompt}</span>
                </Label>
                <VoiceInput compact hideLangPicker={!s.props.showLanguageChoice} defaultLang={options.language} onText={s.handleVoiceText} />
              </div>
              <Textarea
                id="rw-experience"
                rows={3}
                maxLength={1000}
                placeholder={s.quickPrompts.placeholder}
                value={s.experience}
                onChange={(e) => s.setExperience(e.target.value)}
                className="min-h-[6rem] resize-y rounded-xl bg-card text-sm leading-relaxed"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1.5">
                  {s.quickPrompts.phrases.map((phrase) => {
                    const active = s.experience.toLowerCase().includes(phrase.toLowerCase());
                    return (
                      <button
                        key={phrase}
                        type="button"
                        aria-pressed={active}
                        onClick={() => s.insertStarterPhrase(phrase)}
                        className={cn(chipBase, "min-h-8 px-2.5 py-1 text-xs", active ? chipOn : chipOff)}
                      >
                        {active ? <Check className="size-3 text-primary" aria-hidden /> : <Plus className="size-3 text-primary" aria-hidden />}
                        <span>{phrase}</span>
                      </button>
                    );
                  })}
                </div>
                <span className="text-[11px] text-muted-foreground">{s.experience.length}/1000</span>
              </div>
            </div>

            {(s.chosen.length > 0 || s.highlightCount > 0 || s.selectedStaff.length > 0 || s.hasWords) && (
              <div className="grid gap-2 rounded-2xl border border-border/70 bg-card/70 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Ready in your review</p>
                <div className="flex flex-wrap gap-1.5">
                  {s.chosen.map((svc) => (
                    <button key={svc.id} type="button" onClick={() => goToStep("services")} className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-foreground">
                      <ServiceIcon name={svc.name} className="size-3 text-primary" /> {svc.name}
                    </button>
                  ))}
                  {s.highlightCount > 0 && (
                    <button type="button" onClick={() => goToStep("highlights")} className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-foreground">
                      <Check className="size-3 text-primary" aria-hidden /> {s.highlightCount} highlight{s.highlightCount > 1 ? "s" : ""}
                    </button>
                  )}
                  {s.selectedStaff.map((name) => {
                    const note = (s.staffNotes[name] ?? "").trim();
                    return (
                      <button key={name} type="button" onClick={() => goToStep("team")} className="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-foreground">
                        <Users className="size-3 shrink-0 text-primary" aria-hidden />
                        <span className="truncate">{note ? `${name}: "${note.slice(0, 32)}${note.length > 32 ? "…" : ""}"` : name}</span>
                      </button>
                    );
                  })}
                  {s.hasWords && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-success/12 px-2.5 py-1 text-xs font-medium text-foreground">
                      <Check className="size-3 text-success" aria-hidden /> Your words
                    </span>
                  )}
                </div>
              </div>
            )}

          </>
        )}
      </div>

      <div className="sticky bottom-0 z-20 -mx-4 -mb-4 grid min-w-0 max-w-[calc(100%+2rem)] gap-2.5 overflow-hidden rounded-b-3xl border-t border-border/75 bg-background/95 px-3.5 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:-mx-6 sm:-mb-6 sm:max-w-[calc(100%+3rem)] sm:px-6 sm:pt-3 sm:pb-4">
        {activeStep === "services" && (
          <div className="flex min-w-0 flex-col-reverse gap-1.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
            <button
              type="button"
              onClick={() => goToStep("express")}
              className="inline-flex min-h-9 min-w-0 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
            >
              <Mic className="size-3.5 shrink-0 text-primary" aria-hidden />
              <span className="truncate">Just speak or type instead</span>
            </button>
            <Button
              type="button"
              variant="hero"
              className={cn(
                "min-h-11 w-full min-w-0 max-w-full rounded-2xl px-4 text-sm font-semibold shadow-glow sm:min-h-12 sm:w-auto sm:min-w-[10rem] sm:px-6 sm:text-base",
                s.serviceIds.length > 0 && "btn-shimmer",
              )}
              onClick={goNext}
            >
              <span className="truncate">
                {s.serviceIds.length > 0 ? `Next (${s.serviceIds.length} picked)` : "Skip & continue"}
              </span>
              <ArrowRight className="size-4 shrink-0" aria-hidden />
            </Button>
          </div>
        )}

        {activeStep === "highlights" && (
          <div className="flex min-w-0 items-center justify-between gap-2">
            <Button
              type="button"
              variant="glass"
              className="min-h-11 shrink-0 rounded-2xl px-3.5 text-sm sm:min-h-12 sm:px-5"
              onClick={goBack}
            >
              <ArrowLeft className="size-4 shrink-0" aria-hidden /> Back
            </Button>
            <Button
              type="button"
              variant="hero"
              className={cn(
                "min-h-11 min-w-0 flex-1 rounded-2xl px-3.5 text-sm font-semibold shadow-glow sm:min-h-12 sm:flex-none sm:min-w-[10.5rem] sm:px-6 sm:text-base",
                s.highlightCount > 0 && "btn-shimmer",
              )}
              onClick={goNext}
            >
              <span className="truncate">
                {s.highlightCount > 0 ? `Next (${s.highlightCount} picked)` : "Skip & continue"}
              </span>
              <ArrowRight className="size-4 shrink-0" aria-hidden />
            </Button>
          </div>
        )}

        {activeStep === "team" && (
          <div className="flex min-w-0 items-center justify-between gap-2">
            <Button
              type="button"
              variant="glass"
              className="min-h-11 shrink-0 rounded-2xl px-3.5 text-sm sm:min-h-12 sm:px-5"
              onClick={goBack}
            >
              <ArrowLeft className="size-4 shrink-0" aria-hidden /> Back
            </Button>
            <Button
              type="button"
              variant="hero"
              className={cn(
                "min-h-11 min-w-0 flex-1 rounded-2xl px-3.5 text-sm font-semibold shadow-glow sm:min-h-12 sm:flex-none sm:min-w-[10.5rem] sm:px-6 sm:text-base",
                s.selectedStaff.length > 0 && "btn-shimmer",
              )}
              onClick={goNext}
            >
              {s.selectedStaff.length > 0 ? (
                <>
                  <span className="truncate sm:hidden">Next · almost done</span>
                  <span className="hidden truncate sm:inline">Next — almost done!</span>
                </>
              ) : (
                <span className="truncate">Skip &amp; finish</span>
              )}
              <ArrowRight className="size-4 shrink-0" aria-hidden />
            </Button>
          </div>
        )}

        {activeStep === "express" && (
          <>
            <QuickOptionsStrip s={s} idPrefix="sbs-bar" />
            <WriteDraftButton s={s} />
            <div className="flex items-center justify-between gap-2">
              {stepIndex > 0 ? (
                <button type="button" onClick={goBack} className="inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-muted-foreground hover:bg-secondary/50 hover:text-foreground">
                  <ArrowLeft className="size-3.5" aria-hidden /> Back
                </button>
              ) : <span />}
              <button
                type="button"
                onClick={() => {
                  s.resetSelections();
                  goToStep(stepOrder[0] ?? "express");
                }}
                className="inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
              >
                <RotateCcw className="size-3" aria-hidden /> Start over
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
