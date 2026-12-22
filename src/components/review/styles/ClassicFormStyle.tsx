// Style 1: Classic Form — clean, familiar single-scroll page with all relevant fields together.
import { Check, Plus, Search, Sparkles, Users, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { ReviewOptions } from "@/components/review/ReviewOptions";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { cardSurfaceClass } from "@/lib/review-page-styles";
import { joinList, MAX_SELECTED_STAFF } from "@/lib/review-rules";
import { cn } from "@/lib/utils";
import { chipBase, chipOff, chipOn, LanguagePillSelect, WriteDraftButton } from "@/components/review/styles/shared";
import { staffInitials, type ReviewWriterState } from "@/components/review/useReviewWriterState";

export function ClassicFormStyle({ s }: { s: ReviewWriterState }) {
  const { services, staff, settings, options, onOptionsChange } = s.props;
  const surface = cardSurfaceClass(s.props.cardStyle ?? "glass");

  return (
    <section
      id="review-writer"
      className={cn(
        "mt-4 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-6 overflow-hidden rounded-3xl p-4 animate-rise motion-reduce:animate-none sm:p-6",
        surface,
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/60 pb-4">
        <div className="flex min-w-0 items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/14 text-primary">
            <Sparkles className="size-5" aria-hidden />
          </div>
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-lg font-semibold tracking-tight">{s.copy.writerTitle}</h2>
            <p className="text-sm text-muted-foreground">{s.copy.writerSubtitle}</p>
          </div>
        </div>
        <LanguagePillSelect s={s} />
      </div>

      {services.length > 0 && (
        <fieldset className="grid min-w-0 gap-2.5">
          <legend className="text-sm font-semibold">{s.copy.servicesPrompt}</legend>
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
                className="h-9 pl-9 text-sm"
              />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {s.matchingServices.map((svc) => {
              const on = s.serviceIds.includes(svc.id);
              return (
                <button
                  key={svc.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => s.toggleService(svc.id)}
                  className={cn(chipBase, on ? chipOn : chipOff)}
                >
                  {on ? <Check className="size-3.5 text-primary" aria-hidden /> : <ServiceIcon name={svc.name} className="size-3.5" />}
                  <span>{svc.name}</span>
                </button>
              );
            })}
            {!s.matchingServices.length && (
              <p className="text-xs text-muted-foreground">No services match “{s.serviceQuery.trim()}”.</p>
            )}
          </div>
        </fieldset>
      )}

      {s.withItems.map((svc) => {
        const picked = svc.sub_services.filter((x) => s.subs.includes(x));
        return (
          <fieldset key={svc.id} className="grid gap-2 rounded-2xl border border-border/60 bg-secondary/20 p-3">
            <legend className="px-1 text-sm font-medium">Which {svc.name}? (optional)</legend>
            <div className="flex flex-wrap gap-2">
              {[...new Set(svc.sub_services)].map((x) => {
                const on = s.subs.includes(x);
                return (
                  <button
                    key={x}
                    type="button"
                    aria-pressed={on}
                    onClick={() => s.toggleSub(x)}
                    className={cn(chipBase, on ? chipOn : chipOff)}
                  >
                    <ServiceIcon name={x} className="size-3.5" />
                    <span>{x}</span>
                  </button>
                );
              })}
            </div>
            <p className="px-1 text-xs text-muted-foreground" aria-live="polite">
              {picked.length ? `Will mention ${joinList(picked)}.` : `Will mention ${svc.name}.`}
            </p>
          </fieldset>
        );
      })}

      {s.relatedAddOns.length > 0 && (
        <fieldset className="grid gap-2 rounded-2xl border border-dashed border-primary/35 bg-primary/5 p-3">
          <legend className="px-1 text-xs font-medium text-muted-foreground">{s.copy.addonsPrompt}</legend>
          <div className="flex flex-wrap gap-2">
            {s.relatedAddOns.map((svc) => (
              <button key={svc.id} type="button" onClick={() => s.toggleService(svc.id)} className={cn(chipBase, chipOff)}>
                <Plus className="size-3 text-primary" aria-hidden />
                <span>{svc.name}</span>
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {s.visibleChecklist.length > 0 && (
        <fieldset className="grid gap-3">
          <legend className="text-sm font-semibold">How was it? (optional)</legend>
          {[...new Set(s.visibleChecklist.map((c) => c.section))].map((sec) => (
            <div key={sec} className="grid gap-2">
              <p className="text-xs font-medium text-muted-foreground">{sec}</p>
              <div className="flex flex-wrap gap-2">
                {s.visibleChecklist
                  .filter((c) => c.section === sec)
                  .map((c) => {
                    const on = s.ticked.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => s.toggleChecklist(c.id)}
                        className={cn(chipBase, on ? chipOn : chipOff)}
                      >
                        {on && <Check className="size-3.5 text-primary" aria-hidden />}
                        <span>{c.label}</span>
                      </button>
                    );
                  })}
              </div>
            </div>
          ))}
        </fieldset>
      )}

      {s.dynamicAspects.length > 0 && (
        <fieldset className="grid gap-2.5">
          <legend className="text-sm font-semibold">{s.copy.aspectsPrompt}</legend>
          <div className="flex flex-wrap gap-2">
            {s.dynamicAspects.map((a) => {
              const on = s.pickedAspects.includes(a.label);
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => s.toggleAspect(a.label)}
                  className={cn(chipBase, on ? chipOn : chipOff)}
                >
                  {on && <Check className="size-3.5 text-primary" aria-hidden />}
                  <span>{a.label}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {staff.length > 0 && (
        <fieldset className="grid gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <legend className="flex items-center gap-1.5 text-sm font-semibold">
              <Users className="size-4 text-primary" aria-hidden />
              {s.copy.staffPrompt}
            </legend>
            {s.staffMatch.hasSpecialistMatch && (
              <button
                type="button"
                onClick={() => s.setShowAllStaff((v) => !v)}
                className="text-xs font-medium text-primary hover:underline"
              >
                {s.showAllStaff ? "Matching only" : `Show all (${staff.length})`}
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={s.selectedStaff.length === 0}
              onClick={s.clearStaff}
              className={cn(chipBase, s.selectedStaff.length === 0 ? chipOn : chipOff)}
            >
              {s.copy.skipStaff}
            </button>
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
                  className={cn(chipBase, on ? chipOn : chipOff, "pl-2 disabled:opacity-50")}
                >
                  <span className={cn("grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-bold", on ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground")} aria-hidden>
                    {staffInitials(m.name)}
                  </span>
                  <span>
                    {m.name}
                    {m.role && <span className="ml-1 text-xs opacity-70">· {m.role}</span>}
                  </span>
                </button>
              );
            })}
          </div>
          {s.selectedStaffObjects.length > 0 && (
            <div className="grid gap-2 rounded-2xl border border-border/60 bg-secondary/20 p-3">
              {s.selectedStaffObjects.map((m) => (
                <div key={m.name} className="grid gap-1.5">
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`cf-note-${m.name}`} className="sr-only">Note for {m.name}</Label>
                    <Input
                      id={`cf-note-${m.name}`}
                      maxLength={240}
                      placeholder={`${m.name} — optional note`}
                      value={s.staffNotes[m.name] ?? ""}
                      onChange={(e) => s.setStaffNote(m.name, e.target.value)}
                      className="h-9 text-sm"
                    />
                    <button
                      type="button"
                      aria-label={`Remove ${m.name}`}
                      onClick={() => s.toggleStaffMember(m.name)}
                      className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                  {s.chosen.length > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {s.chosen.map((svc) => {
                        const mapped = (s.staffServiceMap[m.name] ?? []).includes(svc.id);
                        return (
                          <button
                            key={`${m.name}-${svc.id}`}
                            type="button"
                            aria-pressed={mapped}
                            onClick={() => s.toggleStaffService(m.name, svc.id)}
                            className={cn("rounded-full border px-2.5 py-0.5 text-[11px] font-medium", mapped ? chipOn : "border-border bg-background text-muted-foreground")}
                          >
                            {svc.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </fieldset>
      )}

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="rw-experience" className="text-sm font-semibold">{s.copy.experiencePrompt}</Label>
          <VoiceInput compact hideLangPicker={!s.props.showLanguageChoice} defaultLang={options.language} onText={s.handleVoiceText} />
        </div>
        <Textarea
          id="rw-experience"
          rows={3}
          maxLength={1000}
          placeholder={s.quickPrompts.placeholder}
          value={s.experience}
          onChange={(e) => s.setExperience(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">{s.experience.length}/1000</p>
      </div>

      <div className="border-t border-border/60 pt-4">
        <ReviewOptions value={options} onChange={onOptionsChange} idPrefix="cf" settings={settings} showLanguageChoice={Boolean(s.props.showLanguageChoice)} />
      </div>

      <WriteDraftButton s={s} />
    </section>
  );
}
