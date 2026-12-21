import { useMemo, useState } from "react";
import { Plus, Search, Sparkles, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ReviewOptions, type WriterOptions } from "@/components/review/ReviewOptions";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import {
  findRelatedAddOnServices,
  resolveDynamicAspects,
  reviewPageUiCopy,
} from "@/lib/review-page-config";
import {
  checklistForServices,
  filterStaffForServices,
  hasEnoughToWrite,
  joinList,
  MAX_SELECTED_STAFF,
  MIN_EXPERIENCE_LENGTH,
  type ChecklistItem,
  type ReviewSettings,
  type ServiceItem,
  type StaffMember,
} from "@/lib/review-rules";

export type WriterInput = {
  serviceIds: string[];
  subServices: string[];
  checklistIds: string[];
  /** Dynamic category/service experience aspect labels (whitelisted server-side). */
  experienceAspects?: string[];
  /** Primary confirmed staff name (first selected) — kept for backwards compatibility. */
  staffName: string | null;
  /** All selected staff names (1–6) when the customer credits multiple people. */
  staffNames?: string[];
  /** Optional customer note per selected staff member (key = exact staff name). */
  staffNotes?: Record<string, string>;
  /** Optional service attribution per selected staff member (key = staff name, value = service IDs). */
  staffServiceMap?: Record<string, string[]>;
  experience: string;
};

const chip =
  "inline-flex min-h-10 min-w-0 max-w-full items-center rounded-full border px-3.5 py-1.5 text-left text-sm font-medium whitespace-normal break-words transition-[color,background-color,border-color,box-shadow,transform] active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const chipOn = "border-primary bg-primary/15 text-foreground shadow-sm ring-1 ring-primary/25";
const chipOff = "border-border/80 bg-secondary/35 text-muted-foreground hover:border-primary/45 hover:bg-secondary/60 hover:text-foreground";

export function ReviewWriter({
  services,
  staff,
  initialStaffName = null,
  businessType,
  industryCategory,
  checklist,
  settings,
  options,
  onOptionsChange,
  busy,
  onWrite,
}: {
  services: ServiceItem[];
  staff: StaffMember[];
  /** Staff member chosen by scanning their QR; the customer can still change it. */
  initialStaffName?: string | null;
  businessType?: string | null;
  industryCategory?: string | null;
  checklist: ChecklistItem[];
  settings: ReviewSettings;
  options: WriterOptions;
  onOptionsChange: (o: WriterOptions) => void;
  busy: boolean;
  onWrite: (v: WriterInput) => void;
}) {
  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [serviceQuery, setServiceQuery] = useState("");
  const [subs, setSubs] = useState<string[]>([]);
  const [selectedStaff, setSelectedStaff] = useState<string[]>(initialStaffName ? [initialStaffName] : []);
  const [staffNotes, setStaffNotes] = useState<Record<string, string>>({});
  const [staffServiceMap, setStaffServiceMap] = useState<Record<string, string[]>>({});
  const [showAllStaff, setShowAllStaff] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]);
  const [pickedAspects, setPickedAspects] = useState<string[]>([]);
  const [experience, setExperience] = useState("");

  const copy = useMemo(() => reviewPageUiCopy(options.language), [options.language]);
  const chosen = services.filter((s) => serviceIds.includes(s.id));
  const withItems = chosen.filter((s) => s.sub_services.length > 0);
  const relatedAddOns = useMemo(
    () => findRelatedAddOnServices(services, serviceIds, 6),
    [services, serviceIds],
  );
  const displayedServices = useMemo(() => {
    const q = serviceQuery.trim().toLowerCase();
    if (!q) return services;
    return services.filter(
      (s) =>
        serviceIds.includes(s.id) ||
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.sub_services.some((x) => x.toLowerCase().includes(q)),
    );
  }, [services, serviceQuery, serviceIds]);
  const visibleChecklist = checklistForServices(checklist, serviceIds);
  const tickedVisible = ticked.filter((id) => visibleChecklist.some((c) => c.id === id));
  const dynamicAspects = useMemo(
    () =>
      resolveDynamicAspects({
        businessType,
        industryCategory,
        selectedServices: chosen,
        selectedSubServices: subs,
        ownerChecklist: visibleChecklist,
        maxItems: 9,
      }),
    [businessType, industryCategory, chosen, subs, visibleChecklist],
  );
  const activeAspects = pickedAspects.filter((label) =>
    dynamicAspects.some((a) => a.label === label),
  );
  const ready = hasEnoughToWrite(
    serviceIds.length,
    experience,
    tickedVisible.length + activeAspects.length,
  );

  // Universal smart specialty filter (e.g. Orthodontics → Ortho Dr. only, Drone → Drone Operator, etc.).
  const staffMatch = useMemo(
    () => filterStaffForServices(staff, chosen, subs),
    [staff, chosen, subs],
  );
  const visibleStaff = useMemo(() => {
    const base = showAllStaff || !staffMatch.hasSpecialistMatch ? staff : staffMatch.recommended;
    // Always keep already-selected staff visible so a customer never loses track of who they picked.
    const seen = new Set(base.map((m) => m.name));
    const pinned = staff.filter((m) => selectedStaff.includes(m.name) && !seen.has(m.name));
    return pinned.length ? [...base, ...pinned] : base;
  }, [showAllStaff, staffMatch, staff, selectedStaff]);

  const selectedStaffObjects = useMemo(
    () => selectedStaff.map((name) => staff.find((m) => m.name === name)).filter((m): m is StaffMember => Boolean(m)),
    [selectedStaff, staff],
  );

  function toggleService(id: string) {
    setServiceIds((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      const allowed = new Set(services.filter((s) => next.includes(s.id)).flatMap((s) => s.sub_services));
      setSubs((sc) => sc.filter((x) => allowed.has(x)));
      return next;
    });
    setShowAllStaff(false);
  }

  function toggleStaffMember(name: string) {
    setSelectedStaff((cur) => {
      if (cur.includes(name)) return cur.filter((x) => x !== name);
      if (cur.length >= MAX_SELECTED_STAFF) return cur;
      return [...cur, name];
    });
  }

  function clearStaff() {
    setSelectedStaff([]);
    setStaffNotes({});
    setStaffServiceMap({});
  }

  function toggleStaffService(staffName: string, serviceId: string) {
    setStaffServiceMap((prev) => {
      const cur = prev[staffName] ?? [];
      const next = cur.includes(serviceId) ? cur.filter((x) => x !== serviceId) : [...cur, serviceId];
      if (!next.length) {
        const copyMap = { ...prev };
        delete copyMap[staffName];
        return copyMap;
      }
      return { ...prev, [staffName]: next };
    });
  }

  function submit() {
    const cleanNotes: Record<string, string> = {};
    const cleanMap: Record<string, string[]> = {};
    for (const name of selectedStaff) {
      const note = (staffNotes[name] ?? "").trim();
      if (note) cleanNotes[name] = note;
      const mapped = (staffServiceMap[name] ?? []).filter((id) => serviceIds.includes(id));
      if (mapped.length > 0) cleanMap[name] = mapped;
    }
    onWrite({
      serviceIds,
      subServices: subs,
      checklistIds: tickedVisible,
      ...(activeAspects.length > 0 ? { experienceAspects: activeAspects } : {}),
      staffName: selectedStaff[0] ?? null,
      ...(selectedStaff.length > 0 ? { staffNames: selectedStaff } : {}),
      ...(Object.keys(cleanNotes).length > 0 ? { staffNotes: cleanNotes } : {}),
      ...(Object.keys(cleanMap).length > 0 ? { staffServiceMap: cleanMap } : {}),
      experience: experience.trim(),
    });
  }

  return (
    <section id="review-writer" className="glass mt-4 grid min-w-0 overflow-hidden animate-rise gap-6 rounded-2xl border border-border/70 p-4 sm:p-6">
      <div className="space-y-1 border-b border-border/60 pb-4">
        <h2 className="text-lg font-semibold tracking-tight">{copy.writerTitle}</h2>
        <p className="text-sm text-muted-foreground">{copy.writerSubtitle}</p>
      </div>

      {services.length > 0 && (
        <fieldset className="grid gap-2.5">
          <legend className="mb-1 text-sm font-medium">{copy.servicesPrompt}</legend>
          {services.length >= 10 && (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                value={serviceQuery}
                onChange={(e) => setServiceQuery(e.target.value)}
                placeholder="Search services or items…"
                aria-label="Search services"
                maxLength={60}
                className="h-9 pl-9 text-sm"
              />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {displayedServices.map((s) => {
              const on = serviceIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleService(s.id)}
                  className={`${chip} ${on ? chipOn : chipOff}`}
                >
                  <ServiceIcon name={s.name} className="mr-1 size-3.5" />
                  {s.name}
                </button>
              );
            })}
            {!displayedServices.length && (
              <p className="text-xs text-muted-foreground">No services match “{serviceQuery.trim()}”.</p>
            )}
          </div>
        </fieldset>
      )}

      {withItems.map((s) => {
        const picked = s.sub_services.filter((x) => subs.includes(x));
        return (
          <fieldset key={s.id} className="grid gap-2 rounded-xl border border-border/60 bg-secondary/20 p-3">
            <legend className="px-1 text-sm font-medium">Which {s.name}? (optional)</legend>
            <div className="flex flex-wrap gap-2">
              {[...new Set(s.sub_services)].map((x) => {
                const on = subs.includes(x);
                return (
                  <button
                    key={x}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSubs((c) => (on ? c.filter((y) => y !== x) : [...c, x]))}
                    className={`${chip} ${on ? chipOn : chipOff}`}
                  >
                    <ServiceIcon name={x} className="mr-1 size-3.5" />
                    {x}
                  </button>
                );
              })}
            </div>
            <p className="px-1 text-xs text-muted-foreground" aria-live="polite">
              {picked.length
                ? `Your review will mention ${joinList(picked)}.`
                : `Your review will mention ${s.name}. Pick one for more detail.`}
            </p>
          </fieldset>
        );
      })}

      {relatedAddOns.length > 0 && (
        <fieldset className="grid gap-2 rounded-xl border border-dashed border-primary/35 bg-primary/5 p-3">
          <legend className="px-1 text-xs font-medium text-muted-foreground">
            {copy.addonsPrompt}
          </legend>
          <div className="flex flex-wrap gap-2">
            {relatedAddOns.map((s) => (
              <button
                key={`addon-${s.id}`}
                type="button"
                onClick={() => toggleService(s.id)}
                className={`${chip} ${chipOff}`}
              >
                <Plus className="mr-1 size-3 text-primary" />
                {s.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {visibleChecklist.length > 0 && (
        <fieldset className="grid gap-3">
          <legend className="mb-1 text-sm font-medium">How was it? Tick what's true for you (optional)</legend>
          {[...new Set(visibleChecklist.map((c) => c.section))].map((sec) => (
            <div key={sec} className="grid gap-2">
              <p className="text-xs text-muted-foreground">{sec}</p>
              <div className="flex flex-wrap gap-2">
                {visibleChecklist.filter((c) => c.section === sec).map((c) => {
                  const on = ticked.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setTicked((cur) => (on ? cur.filter((x) => x !== c.id) : [...cur, c.id]))}
                      className={`${chip} ${on ? chipOn : chipOff}`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </fieldset>
      )}

      {dynamicAspects.length > 0 && (
        <fieldset className="grid gap-2.5">
          <legend className="mb-1 text-sm font-medium">{copy.aspectsPrompt}</legend>
          <div className="flex flex-wrap gap-2">
            {dynamicAspects.map((a) => {
              const on = pickedAspects.includes(a.label);
              return (
                <button
                  key={a.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setPickedAspects((cur) =>
                      on ? cur.filter((x) => x !== a.label) : [...cur, a.label],
                    )
                  }
                  className={`${chip} ${on ? chipOn : chipOff}`}
                >
                  {a.label}
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {staff.length > 0 && (
        <fieldset className="grid gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <legend className="flex items-center gap-1.5 text-sm font-medium">
              <Users className="size-4 text-primary" />
              {copy.staffPrompt}
            </legend>
            {staffMatch.hasSpecialistMatch && (
              <button
                type="button"
                onClick={() => setShowAllStaff((v) => !v)}
                className="text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                {showAllStaff ? "Show matching specialists only" : `Show all team (${staff.length})`}
              </button>
            )}
          </div>
          {staffMatch.hasSpecialistMatch && !showAllStaff && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              Showing matching {staffMatch.matchedLabels.length ? `${staffMatch.matchedLabels.join(" & ")} ` : ""}team members for your selection. Tap “Show all team” to also credit support staff (e.g. valet, reception, or sales).
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              aria-pressed={selectedStaff.length === 0}
              onClick={clearStaff}
              className={`${chip} ${selectedStaff.length === 0 ? chipOn : chipOff}`}
            >
              {copy.skipStaff}
            </button>
            {visibleStaff.map((m) => {
              const on = selectedStaff.includes(m.name);
              const disabled = !on && selectedStaff.length >= MAX_SELECTED_STAFF;
              return (
                <button
                  key={`${m.role}-${m.name}`}
                  type="button"
                  aria-pressed={on}
                  disabled={disabled}
                  onClick={() => toggleStaffMember(m.name)}
                  className={`${chip} ${on ? chipOn : chipOff} disabled:opacity-50`}
                >
                  {m.name}
                  {m.role && <span className="ml-1 text-xs opacity-70">· {m.role}</span>}
                </button>
              );
            })}
          </div>
          {selectedStaffObjects.length > 0 && (
            <div className="grid gap-2 rounded-xl border border-border/60 bg-secondary/20 p-3">
              <p className="text-xs text-muted-foreground">
                {selectedStaffObjects.length > 1
                  ? `Your review will mention ${joinList(selectedStaffObjects.map((m) => m.name))} with their own roles. Add a quick note for each if you'd like (optional).`
                  : `Add a quick note about ${selectedStaffObjects[0]!.name}${selectedStaffObjects[0]!.role ? ` (${selectedStaffObjects[0]!.role})` : ""} if you'd like (optional).`}
              </p>
              {selectedStaffObjects.map((m) => (
                <div key={`note-${m.name}`} className="grid gap-1.5">
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`rw-staff-note-${m.name}`} className="sr-only">
                      Note for {m.name}
                    </Label>
                    <Input
                      id={`rw-staff-note-${m.name}`}
                      maxLength={240}
                      placeholder={`${m.name}${m.role ? ` · ${m.role}` : ""} — e.g. what they helped with (optional)`}
                      value={staffNotes[m.name] ?? ""}
                      onChange={(e) => setStaffNotes((prev) => ({ ...prev, [m.name]: e.target.value }))}
                      className="h-9 text-sm"
                    />
                    <button
                      type="button"
                      aria-label={`Remove ${m.name}`}
                      onClick={() => toggleStaffMember(m.name)}
                      className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
                    >
                      <X className="size-4" />
                    </button>
                  </div>
                  {chosen.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5 pl-0.5">
                      <span className="text-[11px] text-muted-foreground">Helped with:</span>
                      {chosen.map((s) => {
                        const mapped = (staffServiceMap[m.name] ?? []).includes(s.id);
                        return (
                          <button
                            key={`${m.name}-${s.id}`}
                            type="button"
                            aria-pressed={mapped}
                            onClick={() => toggleStaffService(m.name, s.id)}
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                              mapped ? chipOn : "border-border/70 bg-background text-muted-foreground hover:border-primary/40"
                            }`}
                          >
                            {s.name}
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

      <div className="grid gap-1.5">
        <Label htmlFor="rw-experience">{copy.experiencePrompt}</Label>
        <Textarea
          id="rw-experience"
          rows={3}
          maxLength={1000}
          placeholder="e.g. Friendly staff, quick service, great quality, easy experience"
          value={experience}
          onChange={(e) => setExperience(e.target.value)}
        />
        <p className="text-xs text-muted-foreground">{experience.length}/1000</p>
      </div>

      <div className="border-t border-border/60 pt-4">
        <ReviewOptions value={options} onChange={onOptionsChange} idPrefix="rw" settings={settings} />
      </div>

      <Button
        variant="hero"
        size="lg"
        className="w-full"
        disabled={!ready || busy}
        onClick={submit}
      >
        <Sparkles /> {busy ? "Writing…" : copy.writeButton}
      </Button>
      {!ready && (
        <p className="-mt-3 text-center text-xs text-muted-foreground">
          {copy.notSureHint}
        </p>
      )}
    </section>
  );
}
