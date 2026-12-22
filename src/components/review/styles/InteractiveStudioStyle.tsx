// Style 0 (Previous upgraded layout): Interactive Studio — own-words & voice first,
// quick-jump step pills, 2-col service cards, progressive highlights and collapsible team credit.
import { useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  MessageSquareText,
  Plus,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { cardSurfaceClass } from "@/lib/review-page-styles";
import { joinList, MAX_SELECTED_STAFF } from "@/lib/review-rules";
import { cn } from "@/lib/utils";
import { chipBase, chipOff, chipOn, CompactOptionsBar, LanguagePillSelect, SelectedStaffDetails, StaffSpecialistToggle, WriteDraftButton } from "@/components/review/styles/shared";
import { staffInitials, type ReviewWriterState } from "@/components/review/useReviewWriterState";

const INITIAL_SERVICES_SHOWN = 6;
const INITIAL_CHECKLIST_SHOWN = 6;
const INITIAL_ASPECTS_SHOWN = 5;

function scrollToSection(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" });
}

export function InteractiveStudioStyle({ s }: { s: ReviewWriterState }) {
  const { services, staff, initialStaffName = null, options } = s.props;
  const surface = cardSurfaceClass(s.props.cardStyle ?? "glass");
  const [showAllServices, setShowAllServices] = useState(false);
  const [showAllChecklist, setShowAllChecklist] = useState(false);
  const [showAllAspects, setShowAllAspects] = useState(false);
  const [staffOpen, setStaffOpen] = useState(Boolean(initialStaffName));

  const visibleServiceCards = useMemo(() => {
    if (showAllServices || s.serviceQuery.trim() || s.matchingServices.length <= INITIAL_SERVICES_SHOWN) {
      return s.matchingServices;
    }
    const base = s.matchingServices.slice(0, INITIAL_SERVICES_SHOWN);
    const seen = new Set(base.map((x) => x.id));
    const pinned = s.matchingServices.filter((x) => s.serviceIds.includes(x.id) && !seen.has(x.id));
    return pinned.length ? [...base, ...pinned] : base;
  }, [s.matchingServices, showAllServices, s.serviceQuery, s.serviceIds]);

  const hiddenServicesCount = Math.max(0, s.matchingServices.length - visibleServiceCards.length);
  const shownChecklistItems = useMemo(() => {
    if (showAllChecklist || s.visibleChecklist.length <= INITIAL_CHECKLIST_SHOWN) return s.visibleChecklist;
    const base = s.visibleChecklist.slice(0, INITIAL_CHECKLIST_SHOWN);
    const seen = new Set(base.map((c) => c.id));
    const pinned = s.visibleChecklist.filter((c) => s.ticked.includes(c.id) && !seen.has(c.id));
    return pinned.length ? [...base, ...pinned] : base;
  }, [s.visibleChecklist, showAllChecklist, s.ticked]);
  const hiddenChecklistCount = Math.max(0, s.visibleChecklist.length - shownChecklistItems.length);

  const shownAspects = useMemo(() => {
    if (showAllAspects || s.dynamicAspects.length <= INITIAL_ASPECTS_SHOWN) return s.dynamicAspects;
    const base = s.dynamicAspects.slice(0, INITIAL_ASPECTS_SHOWN);
    const seen = new Set(base.map((a) => a.label));
    const pinned = s.dynamicAspects.filter((a) => s.activeAspects.includes(a.label) && !seen.has(a.label));
    return pinned.length ? [...base, ...pinned] : base;
  }, [s.dynamicAspects, showAllAspects, s.activeAspects]);
  const hiddenAspectsCount = Math.max(0, s.dynamicAspects.length - shownAspects.length);

  const steps = useMemo(() => {
    const items: { id: string; target: string; label: string; done: boolean }[] = [
      { id: "words", target: "rw-step-words", label: "Your words", done: s.hasWords },
    ];
    if (services.length > 0) {
      items.push({ id: "services", target: "rw-step-services", label: "What you got", done: s.serviceIds.length > 0 });
    }
    if (s.visibleChecklist.length > 0 || s.dynamicAspects.length > 0) {
      items.push({ id: "highlights", target: "rw-step-highlights", label: "Highlights", done: s.highlightCount > 0 });
    }
    if (staff.length > 0) {
      items.push({ id: "team", target: "rw-step-team", label: "Team", done: s.selectedStaff.length > 0 });
    }
    return items;
  }, [s.hasWords, services.length, s.serviceIds.length, s.visibleChecklist.length, s.dynamicAspects.length, s.highlightCount, staff.length, s.selectedStaff.length]);

  const summaryParts = useMemo(() => {
    const parts: string[] = [];
    if (s.chosen.length === 1) parts.push(s.chosen[0]!.name);
    else if (s.chosen.length > 1) parts.push(`${s.chosen.length} items`);
    if (s.subs.length > 0) parts.push(`${s.subs.length} detail${s.subs.length > 1 ? "s" : ""}`);
    if (s.highlightCount > 0) parts.push(`${s.highlightCount} highlight${s.highlightCount > 1 ? "s" : ""}`);
    if (s.selectedStaff.length > 0) parts.push(joinList(s.selectedStaff.slice(0, 2)));
    if (s.hasWords) parts.push("your words");
    return parts;
  }, [s.chosen, s.subs.length, s.highlightCount, s.selectedStaff, s.hasWords]);

  return (
    <section
      id="review-writer"
      className={cn(
        "relative mt-4 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-5 overflow-hidden rounded-3xl p-4 animate-float-in motion-reduce:animate-none sm:p-6",
        surface,
      )}
    >
      <div className="grid min-w-0 gap-3 border-b border-border/60 pb-4">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div className="relative">
              <span aria-hidden className="animate-breathe pointer-events-none absolute -inset-1 rounded-2xl bg-primary/25 blur-sm motion-reduce:hidden" />
              <div className="relative grid size-10 shrink-0 place-items-center rounded-2xl bg-brand text-primary-foreground shadow-sm">
                <Sparkles className="size-5" aria-hidden />
              </div>
            </div>
            <div className="min-w-0 space-y-0.5">
              <h2 className="text-lg font-semibold leading-tight tracking-tight">{s.copy.writerTitle}</h2>
              <p className="text-xs leading-relaxed text-muted-foreground sm:text-sm">{s.copy.writerSubtitle}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <LanguagePillSelect s={s} />
            <span
              className={cn(
                "hidden shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium sm:inline-flex",
                s.ready ? "border-success/40 bg-success/12 text-foreground" : "border-border/70 bg-secondary/40 text-muted-foreground",
              )}
            >
              {s.ready && <Check className="size-3 text-success" aria-hidden />}
              {s.ready ? "Ready" : "10 sec"}
            </span>
          </div>
        </div>

        <nav aria-label="Review steps" className="flex max-w-full gap-1.5 overflow-x-auto pb-0.5 overscroll-x-contain">
          {steps.map((step) => (
            <button
              key={step.id}
              type="button"
              onClick={() => {
                if (step.id === "team") setStaffOpen(true);
                scrollToSection(step.target);
              }}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                step.done ? "border-primary/40 bg-primary/12 text-foreground" : "border-border/60 bg-background/50 text-muted-foreground hover:border-primary/35",
              )}
            >
              <span className={cn("grid size-3.5 place-items-center rounded-full text-[9px]", step.done ? "bg-primary text-primary-foreground" : "bg-muted")} aria-hidden>
                {step.done ? <Check className="size-2.5" strokeWidth={3} /> : ""}
              </span>
              {step.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Own Words + Voice Input First */}
      <div id="rw-step-words" className="grid min-w-0 gap-3 rounded-2xl border border-primary/20 bg-surface-alt/70 p-3.5 sm:p-4">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <Label htmlFor="st-experience" className="flex items-center gap-2 text-sm font-semibold">
            <MessageSquareText className="size-4 text-primary" aria-hidden />
            <span>{s.copy.experiencePrompt}</span>
          </Label>
          <VoiceInput compact hideLangPicker={!s.props.showLanguageChoice} defaultLang={options.language} onText={s.handleVoiceText} />
        </div>
        <Textarea
          id="st-experience"
          rows={3}
          maxLength={1000}
          placeholder={s.quickPrompts.placeholder}
          value={s.experience}
          onChange={(e) => s.setExperience(e.target.value)}
          className="min-h-[5.5rem] resize-y rounded-xl bg-card text-sm leading-relaxed"
        />
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {s.quickPrompts.phrases.map((phrase) => {
              const active = s.experience.toLowerCase().includes(phrase.toLowerCase());
              return (
                <button key={phrase} type="button" aria-pressed={active} onClick={() => s.insertStarterPhrase(phrase)} className={cn(chipBase, "min-h-8 px-2.5 py-1 text-xs", active ? chipOn : chipOff)}>
                  {active ? <Check className="size-3 text-primary" aria-hidden /> : <Plus className="size-3 text-primary" aria-hidden />}
                  <span>{phrase}</span>
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-muted-foreground">{s.experience.length}/1000</span>
        </div>
      </div>

      {/* 2-Column Service Cards */}
      {services.length > 0 && (
        <fieldset id="rw-step-services" className="grid min-w-0 gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <legend className="text-sm font-semibold">{s.copy.servicesPrompt}</legend>
            {s.serviceIds.length > 0 && <span className="text-xs font-medium text-primary">{s.serviceIds.length} selected</span>}
          </div>
          {services.length >= 8 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input type="search" value={s.serviceQuery} onChange={(e) => s.setServiceQuery(e.target.value)} placeholder="Search services or items…" aria-label="Search services" maxLength={60} className="h-9 rounded-xl pl-9 text-sm" />
            </div>
          )}
          <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
            {visibleServiceCards.map((svc) => {
              const on = s.serviceIds.includes(svc.id);
              return (
                <button
                  key={svc.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => s.toggleService(svc.id)}
                  className={cn(
                    "grid min-h-[3.5rem] min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border p-3 text-left transition-all",
                    on ? "border-primary bg-primary/12 shadow-sm ring-1 ring-primary/30" : "border-border/75 bg-card/65 hover:border-primary/45",
                  )}
                >
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-xl", on ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary")} aria-hidden>
                    <ServiceIcon name={svc.name} className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-medium leading-snug text-foreground">{svc.name}</span>
                    {svc.sub_services.length > 0 ? (
                      <span className="block truncate text-[11px] text-muted-foreground">{svc.sub_services.length} option{svc.sub_services.length > 1 ? "s" : ""}</span>
                    ) : svc.description ? (
                      <span className="block truncate text-[11px] text-muted-foreground">{svc.description}</span>
                    ) : null}
                  </span>
                  <span className={cn("grid size-5 shrink-0 place-items-center rounded-full border", on ? "border-primary bg-primary text-primary-foreground" : "border-border/80")} aria-hidden>
                    {on && <Check className="size-3" strokeWidth={3} />}
                  </span>
                </button>
              );
            })}
          </div>
          {(hiddenServicesCount > 0 || (showAllServices && services.length > INITIAL_SERVICES_SHOWN && !s.serviceQuery.trim())) && (
            <button type="button" onClick={() => setShowAllServices((v) => !v)} className="inline-flex justify-self-start items-center gap-1.5 rounded-full border border-border/75 bg-secondary/40 px-3 py-1.5 text-xs font-medium text-foreground">
              {showAllServices ? <><ChevronUp className="size-3.5" aria-hidden /> Show fewer</> : <><ChevronDown className="size-3.5" aria-hidden /> Show all {s.matchingServices.length} (+{hiddenServicesCount})</>}
            </button>
          )}
        </fieldset>
      )}

      {s.withItems.map((svc) => (
        <fieldset key={svc.id} className="grid gap-2.5 rounded-2xl border border-primary/25 bg-primary/[0.04] p-3.5">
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

      {(s.visibleChecklist.length > 0 || s.dynamicAspects.length > 0) && (
        <div id="rw-step-highlights" className="grid min-w-0 gap-4">
          {s.visibleChecklist.length > 0 && (
            <fieldset className="grid gap-2.5">
              <legend className="text-sm font-semibold">How was it? (optional)</legend>
              {[...new Set(shownChecklistItems.map((c) => c.section))].map((sec) => (
                <div key={sec} className="grid gap-1.5">
                  <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{sec}</p>
                  <div className="flex flex-wrap gap-2">
                    {shownChecklistItems.filter((c) => c.section === sec).map((c) => {
                      const on = s.ticked.includes(c.id);
                      return (
                        <button key={c.id} type="button" aria-pressed={on} onClick={() => s.toggleChecklist(c.id)} className={cn(chipBase, on ? chipOn : chipOff)}>
                          {on && <Check className="size-3.5 text-primary" aria-hidden />}
                          <span>{c.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {(hiddenChecklistCount > 0 || (showAllChecklist && s.visibleChecklist.length > INITIAL_CHECKLIST_SHOWN)) && (
                <button type="button" onClick={() => setShowAllChecklist((v) => !v)} className="justify-self-start text-xs font-medium text-primary hover:underline">
                  {showAllChecklist ? "Fewer options" : `More details (+${hiddenChecklistCount})`}
                </button>
              )}
            </fieldset>
          )}
          {s.dynamicAspects.length > 0 && (
            <fieldset className="grid gap-2.5">
              <legend className="text-sm font-semibold">{s.copy.aspectsPrompt}</legend>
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
              {(hiddenAspectsCount > 0 || (showAllAspects && s.dynamicAspects.length > INITIAL_ASPECTS_SHOWN)) && (
                <button type="button" onClick={() => setShowAllAspects((v) => !v)} className="justify-self-start text-xs font-medium text-primary hover:underline">
                  {showAllAspects ? "Fewer highlights" : `More highlights (+${hiddenAspectsCount})`}
                </button>
              )}
            </fieldset>
          )}
        </div>
      )}

      {/* Collapsible Team Credit */}
      {staff.length > 0 && (
        <div id="rw-step-team" className="grid min-w-0 rounded-2xl border border-border/75 bg-card/60">
          <button type="button" aria-expanded={staffOpen} onClick={() => setStaffOpen((v) => !v)} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left hover:bg-secondary/40">
            <div className="flex min-w-0 items-center gap-2.5">
              <Users className="size-4 shrink-0 text-primary" aria-hidden />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{s.copy.staffPrompt}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {s.selectedStaff.length > 0 ? `Crediting ${joinList(s.selectedStaff)}` : `Optional · ${staff.length} team member${staff.length > 1 ? "s" : ""}`}
                </p>
              </div>
            </div>
            {staffOpen ? <ChevronUp className="size-4 text-muted-foreground" /> : <ChevronDown className="size-4 text-muted-foreground" />}
          </button>
          {staffOpen && (
            <div className="grid gap-3 border-t border-border/60 p-3.5">
              <StaffSpecialistToggle s={s} />
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={s.selectedStaff.length === 0} onClick={s.clearStaff} className={cn(chipBase, s.selectedStaff.length === 0 ? chipOn : chipOff)}>
                  {s.copy.skipStaff}
                </button>
                {s.visibleStaff.map((m) => {
                  const on = s.selectedStaff.includes(m.name);
                  const disabled = !on && s.selectedStaff.length >= MAX_SELECTED_STAFF;
                  return (
                    <button key={`${m.role}-${m.name}`} type="button" aria-pressed={on} disabled={disabled} onClick={() => s.toggleStaffMember(m.name)} className={cn(chipBase, on ? chipOn : chipOff, "pl-2 disabled:opacity-50")}>
                      <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-bold", on ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground")} aria-hidden>
                        {on ? <Check className="size-3" strokeWidth={3} /> : staffInitials(m.name)}
                      </span>
                      <span>{m.name}</span>
                    </button>
                  );
                })}
              </div>
              <SelectedStaffDetails s={s} idPrefix="st" />
            </div>
          )}
        </div>
      )}

      <CompactOptionsBar s={s} idPrefix="st" />

      <div className="grid gap-2.5 border-t border-border/60 pt-4">
        {summaryParts.length > 0 && (
          <p className="text-center text-xs text-muted-foreground" aria-live="polite">
            <span className="font-medium text-foreground">Including:</span> {summaryParts.join(" · ")}
          </p>
        )}
        <WriteDraftButton s={s} />
      </div>
    </section>
  );
}
