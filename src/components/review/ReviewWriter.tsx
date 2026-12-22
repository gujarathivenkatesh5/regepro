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
  SlidersHorizontal,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ReviewOptions, type WriterOptions } from "@/components/review/ReviewOptions";
import { VoiceInput } from "@/components/manage/VoiceInput";
import { ServiceIcon } from "@/components/icons/CategoryIcon";
import { languageLabel } from "@/lib/language-script";
import { cn } from "@/lib/utils";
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
  languagesFor,
  MAX_SELECTED_STAFF,
  MIN_EXPERIENCE_LENGTH,
  REVIEW_LENGTHS_OPTIONS,
  REVIEW_TONES,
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

type StepId = "services" | "highlights" | "team" | "express";

type QuickPromptSet = {
  placeholder: string;
  phrases: readonly string[];
};

const QUICK_PROMPTS_BY_TYPE: Readonly<Record<string, QuickPromptSet>> = {
  photography_videography: {
    placeholder: "e.g. Captured our event calmly, natural photos, smooth delivery…",
    phrases: ["Felt comfortable during the shoot", "Great coordination on time", "Loved the final photos"],
  },
  healthcare_wellness: {
    placeholder: "e.g. Doctor listened patiently, clear explanation, short wait…",
    phrases: ["Clear and reassuring explanation", "Clean and calm clinic", "Caring and polite staff"],
  },
  food_beverage: {
    placeholder: "e.g. Fresh taste, quick service, clean seating…",
    phrases: ["Fresh and tasty food", "Quick and polite service", "Comfortable atmosphere"],
  },
  beauty_personal_care: {
    placeholder: "e.g. Listened to my preference, hygienic space, loved the look…",
    phrases: ["Listened to what I wanted", "Neat and hygienic setup", "Loved the final result"],
  },
  jewelry_accessories: {
    placeholder: "e.g. Nice designs, patient staff, clear billing details…",
    phrases: ["Patient and helpful guidance", "Nice collection of designs", "Clear and honest billing"],
  },
  retail_ecommerce: {
    placeholder: "e.g. Good quality, helpful staff, easy checkout…",
    phrases: ["Helpful staff guidance", "Good product quality", "Smooth billing experience"],
  },
  automotive: {
    placeholder: "e.g. Explained work clearly, ready on time, clean handover…",
    phrases: ["Explained the work clearly", "Ready on promised time", "Transparent estimate"],
  },
  education_coaching: {
    placeholder: "e.g. Clear teaching, supportive guidance, helpful doubt clearing…",
    phrases: ["Easy-to-follow teaching", "Helpful doubt clearing", "Supportive faculty"],
  },
  travel_tourism: {
    placeholder: "e.g. Clean rooms, smooth check-in, warm hospitality…",
    phrases: ["Clean and comfortable stay", "Smooth check-in", "Warm and helpful staff"],
  },
  events_entertainment: {
    placeholder: "e.g. Well-coordinated schedule, polite crew, great setup…",
    phrases: ["Well-coordinated from start to finish", "Polite and responsive team", "Great overall setup"],
  },
  home_services_repairs: {
    placeholder: "e.g. Arrived on time, explained the fix, left things neat…",
    phrases: ["Arrived on time", "Fixed neatly and cleanly", "Fair and clear pricing"],
  },
};

const DEFAULT_QUICK_PROMPTS: QuickPromptSet = {
  placeholder: "e.g. Friendly team, smooth process, great quality…",
  phrases: ["Friendly and helpful team", "Smooth and easy experience", "Good quality and timely service"],
};

const chip =
  "inline-flex min-h-10 min-w-0 max-w-full items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-left text-sm font-medium whitespace-normal break-words transition-[color,background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const chipOn = "border-primary bg-primary/14 text-foreground shadow-sm ring-1 ring-primary/35";
const chipOff =
  "border-border/75 bg-card/75 text-muted-foreground hover:border-primary/45 hover:bg-secondary/60 hover:text-foreground";

const INITIAL_SERVICES_SHOWN = 8;
const INITIAL_CHECKLIST_SHOWN = 8;
const INITIAL_ASPECTS_SHOWN = 6;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

function appendPhrase(current: string, addition: string): string {
  const clean = addition.trim();
  if (!clean) return current;
  const trimmed = current.trim();
  if (!trimmed) return clean.slice(0, 1000);
  const sep = /[.!?,;:\n]$/.test(trimmed) ? " " : ", ";
  return `${trimmed}${sep}${clean}`.slice(0, 1000);
}

function highlightEncouragement(count: number): string {
  if (count === 0) return "Tap every vibe that fits — or skip straight ahead!";
  if (count === 1) return "Great pick! Tap another or hit Next.";
  if (count === 2) return "Nice! One more detail or let's keep rolling.";
  return "Awesome picks — your review will feel super real!";
}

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
  const [showAllServices, setShowAllServices] = useState(false);
  const [subs, setSubs] = useState<string[]>([]);
  const [selectedStaff, setSelectedStaff] = useState<string[]>(initialStaffName ? [initialStaffName] : []);
  const [staffNotes, setStaffNotes] = useState<Record<string, string>>({});
  const [staffServiceMap, setStaffServiceMap] = useState<Record<string, string[]>>({});
  const [showAllStaff, setShowAllStaff] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]);
  const [showAllChecklist, setShowAllChecklist] = useState(false);
  const [pickedAspects, setPickedAspects] = useState<string[]>([]);
  const [showAllAspects, setShowAllAspects] = useState(false);
  const [experience, setExperience] = useState("");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const cardTopRef = useRef<HTMLDivElement>(null);

  const copy = useMemo(() => reviewPageUiCopy(options.language), [options.language]);
  const quickPrompts = useMemo(() => {
    const key = (businessType ?? "").trim().toLowerCase();
    return QUICK_PROMPTS_BY_TYPE[key] ?? DEFAULT_QUICK_PROMPTS;
  }, [businessType]);

  const chosen = useMemo(() => services.filter((s) => serviceIds.includes(s.id)), [services, serviceIds]);
  const withItems = useMemo(() => chosen.filter((s) => s.sub_services.length > 0), [chosen]);
  const relatedAddOns = useMemo(
    () => findRelatedAddOnServices(services, serviceIds, 6),
    [services, serviceIds],
  );
  const visibleChecklist = useMemo(() => checklistForServices(checklist, serviceIds), [checklist, serviceIds]);
  const tickedVisible = useMemo(
    () => ticked.filter((id) => visibleChecklist.some((c) => c.id === id)),
    [ticked, visibleChecklist],
  );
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
  const activeAspects = useMemo(
    () => pickedAspects.filter((label) => dynamicAspects.some((a) => a.label === label)),
    [pickedAspects, dynamicAspects],
  );

  // Build only the steps that actually have content for this business.
  const stepOrder = useMemo<StepId[]>(() => {
    const list: StepId[] = [];
    if (services.length > 0) list.push("services");
    if (visibleChecklist.length > 0 || dynamicAspects.length > 0) list.push("highlights");
    if (staff.length > 0) list.push("team");
    list.push("express");
    return list;
  }, [services.length, visibleChecklist.length, dynamicAspects.length, staff.length]);

  const [activeStep, setActiveStep] = useState<StepId>(() => {
    if (services.length > 0) return "services";
    if (checklist.length > 0 || dynamicAspects.length > 0) return "highlights";
    if (staff.length > 0) return "team";
    return "express";
  });

  // Ensure activeStep always exists if dynamic lists change.
  useEffect(() => {
    if (!stepOrder.includes(activeStep)) {
      setActiveStep(stepOrder[0] ?? "express");
    }
  }, [stepOrder, activeStep]);

  const stepIndex = Math.max(0, stepOrder.indexOf(activeStep));
  const totalSteps = stepOrder.length;
  const progressPct = Math.round(((stepIndex + 1) / Math.max(1, totalSteps)) * 100);

  function goToStep(next: StepId) {
    setActiveStep(next);
    requestAnimationFrame(() => {
      cardTopRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  function goNext() {
    const next = stepOrder[stepIndex + 1];
    if (next) goToStep(next);
  }

  function goBack() {
    const prev = stepOrder[stepIndex - 1];
    if (prev) goToStep(prev);
  }

  const matchingServices = useMemo(() => {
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

  const visibleServiceCards = useMemo(() => {
    if (showAllServices || serviceQuery.trim() || matchingServices.length <= INITIAL_SERVICES_SHOWN) {
      return matchingServices;
    }
    const base = matchingServices.slice(0, INITIAL_SERVICES_SHOWN);
    const seen = new Set(base.map((s) => s.id));
    const pinned = matchingServices.filter((s) => serviceIds.includes(s.id) && !seen.has(s.id));
    return pinned.length ? [...base, ...pinned] : base;
  }, [matchingServices, showAllServices, serviceQuery, serviceIds]);

  const hiddenServicesCount = Math.max(0, matchingServices.length - visibleServiceCards.length);

  const shownChecklistItems = useMemo(() => {
    if (showAllChecklist || visibleChecklist.length <= INITIAL_CHECKLIST_SHOWN) return visibleChecklist;
    const base = visibleChecklist.slice(0, INITIAL_CHECKLIST_SHOWN);
    const seen = new Set(base.map((c) => c.id));
    const pinned = visibleChecklist.filter((c) => ticked.includes(c.id) && !seen.has(c.id));
    return pinned.length ? [...base, ...pinned] : base;
  }, [visibleChecklist, showAllChecklist, ticked]);
  const hiddenChecklistCount = Math.max(0, visibleChecklist.length - shownChecklistItems.length);

  const shownAspects = useMemo(() => {
    if (showAllAspects || dynamicAspects.length <= INITIAL_ASPECTS_SHOWN) return dynamicAspects;
    const base = dynamicAspects.slice(0, INITIAL_ASPECTS_SHOWN);
    const seen = new Set(base.map((a) => a.label));
    const pinned = dynamicAspects.filter((a) => activeAspects.includes(a.label) && !seen.has(a.label));
    return pinned.length ? [...base, ...pinned] : base;
  }, [dynamicAspects, showAllAspects, activeAspects]);
  const hiddenAspectsCount = Math.max(0, dynamicAspects.length - shownAspects.length);

  const hasWords = experience.trim().length >= MIN_EXPERIENCE_LENGTH;
  const highlightCount = tickedVisible.length + activeAspects.length;
  const ready = hasEnoughToWrite(serviceIds.length, experience, highlightCount);

  const staffMatch = useMemo(
    () => filterStaffForServices(staff, chosen, subs),
    [staff, chosen, subs],
  );
  const visibleStaff = useMemo(() => {
    const base = showAllStaff || !staffMatch.hasSpecialistMatch ? staff : staffMatch.recommended;
    const seen = new Set(base.map((m) => m.name));
    const pinned = staff.filter((m) => selectedStaff.includes(m.name) && !seen.has(m.name));
    return pinned.length ? [...base, ...pinned] : base;
  }, [showAllStaff, staffMatch, staff, selectedStaff]);

  const selectedStaffObjects = useMemo(
    () =>
      selectedStaff
        .map((name) => staff.find((m) => m.name === name))
        .filter((m): m is StaffMember => Boolean(m)),
    [selectedStaff, staff],
  );

  const canConfigureOptions =
    languagesFor(settings).length > 1 || settings.allowLengthChoice || settings.allowToneChoice;
  const lengthLabel = REVIEW_LENGTHS_OPTIONS.find((l) => l.id === options.length)?.label ?? options.length;
  const toneLabel = REVIEW_TONES.find((t) => t.id === options.tone)?.label ?? options.tone;

  const stepMeta: Record<StepId, { label: string; done: boolean }> = {
    services: { label: "What you got", done: serviceIds.length > 0 },
    highlights: { label: "Vibe", done: highlightCount > 0 },
    team: { label: "Team", done: selectedStaff.length > 0 },
    express: { label: "Write", done: hasWords },
  };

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

  function clearStaffAndAdvance() {
    setSelectedStaff([]);
    setStaffNotes({});
    setStaffServiceMap({});
    goNext();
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

  function insertStarterPhrase(phrase: string) {
    setExperience((cur) => {
      const lower = cur.toLowerCase();
      const target = phrase.toLowerCase();
      if (lower.includes(target)) {
        const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        return cur
          .replace(new RegExp(`(^|,\\s*|\\.\\s*)${escaped}(,\\s*|\\.\\s*|$)`, "i"), (_m, before: string, after: string) =>
            before && after ? before : "",
          )
          .replace(/^[,.\s]+|[,.\s]+$/g, "");
      }
      return appendPhrase(cur, phrase);
    });
  }

  function handleVoiceText(spoken: string) {
    setExperience((cur) => {
      const trimmed = cur.trim();
      if (!trimmed) return spoken.slice(0, 1000);
      return `${trimmed} ${spoken}`.slice(0, 1000);
    });
  }

  function resetSelections() {
    setServiceIds([]);
    setSubs([]);
    setTicked([]);
    setPickedAspects([]);
    setSelectedStaff(initialStaffName ? [initialStaffName] : []);
    setStaffNotes({});
    setStaffServiceMap({});
    setExperience("");
    setServiceQuery("");
    goToStep(stepOrder[0] ?? "express");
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
    <section
      id="review-writer"
      ref={cardTopRef}
      className="glass relative mt-4 grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)] gap-5 overflow-hidden rounded-3xl border border-primary/25 bg-gradient-to-b from-primary/[0.07] via-card/95 to-card p-4 shadow-sm animate-rise motion-reduce:animate-none sm:p-6"
    >
      {/* Top Progress Header */}
      <div className="grid min-w-0 gap-3">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand text-primary-foreground shadow-sm">
              <Sparkles className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold uppercase tracking-wider text-primary">
                Step {stepIndex + 1} of {totalSteps}
              </p>
              <p className="truncate text-xs text-muted-foreground">{copy.writerTitle}</p>
            </div>
          </div>
          {ready && activeStep !== "express" ? (
            <button
              type="button"
              disabled={busy}
              onClick={submit}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-primary/40 bg-primary/14 px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs transition-[transform,background-color] hover:bg-primary/20 active:scale-[0.97] motion-reduce:active:scale-100"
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

        {/* Smooth Energy Progress Bar */}
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary" aria-hidden>
          <div
            className="h-full rounded-full bg-brand transition-[width] duration-300 ease-out motion-reduce:transition-none"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Interactive Step Pills */}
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
                    "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    current
                      ? "border-primary bg-primary text-primary-foreground shadow-xs"
                      : meta.done
                        ? "border-primary/40 bg-primary/12 text-foreground hover:bg-primary/18"
                        : "border-border/60 bg-background/60 text-muted-foreground hover:border-primary/35 hover:text-foreground",
                  )}
                >
                  {meta.done && !current ? (
                    <Check className="size-3" strokeWidth={3} aria-hidden />
                  ) : (
                    <span className="text-[10px] opacity-80">{i + 1}</span>
                  )}
                  <span>{meta.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>

      {/* Active Interactive Card */}
      <div key={activeStep} className="grid min-w-0 gap-4 animate-rise motion-reduce:animate-none">
        {activeStep === "services" && (
          <>
            <div className="space-y-1">
              <h2 className="text-xl font-bold leading-snug tracking-tight sm:text-2xl">
                {copy.servicesPrompt}
              </h2>
              <p className="text-sm text-muted-foreground">
                Tap one or more — it only takes a couple of seconds!
              </p>
            </div>

            {services.length >= 8 && (
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden
                />
                <Input
                  type="search"
                  value={serviceQuery}
                  onChange={(e) => setServiceQuery(e.target.value)}
                  placeholder="Search services or items…"
                  aria-label="Search services"
                  maxLength={60}
                  className="h-10 rounded-xl pl-9 text-sm"
                />
              </div>
            )}

            <div className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2">
              {visibleServiceCards.map((s) => {
                const on = serviceIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleService(s.id)}
                    className={cn(
                      "group grid min-h-[3.75rem] min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border p-3 text-left transition-[color,background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on
                        ? "border-primary bg-primary/12 shadow-sm ring-2 ring-primary/25"
                        : "border-border/75 bg-card/80 hover:border-primary/45 hover:bg-secondary/45",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-xl transition-colors",
                        on
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "bg-primary/10 text-primary group-hover:bg-primary/15",
                      )}
                      aria-hidden
                    >
                      <ServiceIcon name={s.name} className="size-4.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-semibold leading-snug text-foreground">
                        {s.name}
                      </span>
                      {s.sub_services.length > 0 ? (
                        <span className="block truncate text-xs text-muted-foreground">
                          {s.sub_services.length} option{s.sub_services.length > 1 ? "s" : ""}
                        </span>
                      ) : s.description ? (
                        <span className="block truncate text-xs text-muted-foreground">{s.description}</span>
                      ) : null}
                    </span>
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border transition-all",
                        on
                          ? "scale-105 border-primary bg-primary text-primary-foreground motion-reduce:scale-100"
                          : "border-border/80 bg-background/60",
                      )}
                      aria-hidden
                    >
                      {on && <Check className="size-3" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>

            {!matchingServices.length && (
              <p className="text-sm text-muted-foreground">No services match “{serviceQuery.trim()}”.</p>
            )}

            {(hiddenServicesCount > 0 || (showAllServices && services.length > INITIAL_SERVICES_SHOWN && !serviceQuery.trim())) && (
              <button
                type="button"
                onClick={() => setShowAllServices((v) => !v)}
                className="inline-flex justify-self-start items-center gap-1.5 rounded-full border border-border/75 bg-secondary/45 px-3.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-primary/45 hover:bg-secondary/70"
              >
                {showAllServices ? (
                  <>
                    <ChevronUp className="size-3.5" aria-hidden /> Show fewer
                  </>
                ) : (
                  <>
                    <ChevronDown className="size-3.5" aria-hidden /> Show all {matchingServices.length} (+{hiddenServicesCount})
                  </>
                )}
              </button>
            )}

            {withItems.map((s) => {
              const picked = s.sub_services.filter((x) => subs.includes(x));
              return (
                <fieldset
                  key={s.id}
                  className="grid min-w-0 gap-2.5 rounded-2xl border border-primary/25 bg-primary/[0.05] p-3.5 animate-rise motion-reduce:animate-none"
                >
                  <legend className="px-1 text-sm font-semibold">Which {s.name}? (optional)</legend>
                  <div className="flex flex-wrap gap-2">
                    {[...new Set(s.sub_services)].map((x) => {
                      const on = subs.includes(x);
                      return (
                        <button
                          key={x}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setSubs((c) => (on ? c.filter((y) => y !== x) : [...c, x]))}
                          className={cn(chip, on ? chipOn : chipOff)}
                        >
                          {on ? (
                            <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
                          ) : (
                            <ServiceIcon name={x} className="size-3.5 shrink-0" />
                          )}
                          <span>{x}</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="px-1 text-xs text-muted-foreground" aria-live="polite">
                    {picked.length
                      ? `Including ${joinList(picked)}.`
                      : `We'll mention ${s.name} — tap any option for extra detail.`}
                  </p>
                </fieldset>
              );
            })}

            {relatedAddOns.length > 0 && (
              <fieldset className="grid min-w-0 gap-2 rounded-2xl border border-dashed border-primary/35 bg-primary/[0.04] p-3.5 animate-rise motion-reduce:animate-none">
                <legend className="px-1 text-xs font-medium text-muted-foreground">{copy.addonsPrompt}</legend>
                <div className="flex flex-wrap gap-2">
                  {relatedAddOns.map((s) => (
                    <button
                      key={`addon-${s.id}`}
                      type="button"
                      onClick={() => toggleService(s.id)}
                      className={cn(chip, chipOff)}
                    >
                      <Plus className="size-3.5 shrink-0 text-primary" aria-hidden />
                      <span>{s.name}</span>
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            <div className="flex flex-col gap-2.5 border-t border-border/60 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => goToStep("express")}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary/50 hover:text-foreground"
              >
                <Mic className="size-3.5 text-primary" aria-hidden />
                Just speak or type instead
              </button>
              <Button
                type="button"
                variant="hero"
                size="lg"
                className="min-h-12 w-full rounded-2xl font-semibold sm:w-auto sm:min-w-[10rem]"
                onClick={goNext}
              >
                {serviceIds.length > 0 ? `Next (${serviceIds.length} picked)` : "Skip & continue"}
                <ArrowRight className="size-4" aria-hidden />
              </Button>
            </div>
          </>
        )}

        {activeStep === "highlights" && (
          <>
            <div className="space-y-1">
              <h2 className="text-xl font-bold leading-snug tracking-tight sm:text-2xl">
                What stood out?
              </h2>
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {highlightEncouragement(highlightCount)}
              </p>
            </div>

            {visibleChecklist.length > 0 && (
              <fieldset className="grid min-w-0 gap-3">
                <legend className="sr-only">How was it?</legend>
                {[...new Set(shownChecklistItems.map((c) => c.section))].map((sec) => (
                  <div key={sec} className="grid min-w-0 gap-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {sec}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {shownChecklistItems
                        .filter((c) => c.section === sec)
                        .map((c) => {
                          const on = ticked.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              aria-pressed={on}
                              onClick={() =>
                                setTicked((cur) => (on ? cur.filter((x) => x !== c.id) : [...cur, c.id]))
                              }
                              className={cn(chip, on ? chipOn : chipOff)}
                            >
                              {on ? (
                                <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
                              ) : (
                                <Plus className="size-3.5 shrink-0 text-primary/70" aria-hidden />
                              )}
                              <span>{c.label}</span>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                ))}
                {(hiddenChecklistCount > 0 || (showAllChecklist && visibleChecklist.length > INITIAL_CHECKLIST_SHOWN)) && (
                  <button
                    type="button"
                    onClick={() => setShowAllChecklist((v) => !v)}
                    className="inline-flex justify-self-start items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {showAllChecklist ? (
                      <>
                        <ChevronUp className="size-3.5" aria-hidden /> Fewer details
                      </>
                    ) : (
                      <>
                        <ChevronDown className="size-3.5" aria-hidden /> More details (+{hiddenChecklistCount})
                      </>
                    )}
                  </button>
                )}
              </fieldset>
            )}

            {dynamicAspects.length > 0 && (
              <fieldset className="grid min-w-0 gap-2.5">
                <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {copy.aspectsPrompt}
                </legend>
                <div className="flex flex-wrap gap-2">
                  {shownAspects.map((a) => {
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
                        className={cn(chip, on ? chipOn : chipOff)}
                      >
                        {on ? (
                          <Check className="size-3.5 shrink-0 text-primary" aria-hidden />
                        ) : (
                          <Plus className="size-3.5 shrink-0 text-primary/70" aria-hidden />
                        )}
                        <span>{a.label}</span>
                      </button>
                    );
                  })}
                </div>
                {(hiddenAspectsCount > 0 || (showAllAspects && dynamicAspects.length > INITIAL_ASPECTS_SHOWN)) && (
                  <button
                    type="button"
                    onClick={() => setShowAllAspects((v) => !v)}
                    className="inline-flex justify-self-start items-center gap-1 text-xs font-medium text-primary underline-offset-4 hover:underline"
                  >
                    {showAllAspects ? (
                      <>
                        <ChevronUp className="size-3.5" aria-hidden /> Fewer highlights
                      </>
                    ) : (
                      <>
                        <ChevronDown className="size-3.5" aria-hidden /> More highlights (+{hiddenAspectsCount})
                      </>
                    )}
                  </button>
                )}
              </fieldset>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-4">
              <Button type="button" variant="glass" size="lg" className="min-h-12 rounded-2xl" onClick={goBack}>
                <ArrowLeft className="size-4" aria-hidden />
                Back
              </Button>
              <Button
                type="button"
                variant="hero"
                size="lg"
                className="min-h-12 flex-1 rounded-2xl font-semibold sm:flex-none sm:min-w-[10.5rem]"
                onClick={goNext}
              >
                {highlightCount > 0 ? `Next (${highlightCount} picked)` : "Skip & continue"}
                <ArrowRight className="size-4" aria-hidden />
              </Button>
            </div>
          </>
        )}

        {activeStep === "team" && (
          <>
            <div className="space-y-1">
              <h2 className="flex items-center gap-2 text-xl font-bold leading-snug tracking-tight sm:text-2xl">
                <Users className="size-5 shrink-0 text-primary" aria-hidden />
                <span>Want to shout out anyone?</span>
              </h2>
              <p className="text-sm text-muted-foreground">{copy.staffPrompt}</p>
            </div>

            {staffMatch.hasSpecialistMatch && (
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl bg-secondary/35 px-3 py-2">
                <p className="text-xs text-muted-foreground" aria-live="polite">
                  {showAllStaff
                    ? "Showing everyone on the team."
                    : `Matching ${staffMatch.matchedLabels.length ? `${staffMatch.matchedLabels.join(" & ")} ` : ""}team members shown first.`}
                </p>
                <button
                  type="button"
                  onClick={() => setShowAllStaff((v) => !v)}
                  className="text-xs font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {showAllStaff ? "Matching only" : `Show all (${staff.length})`}
                </button>
              </div>
            )}

            <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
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
                    className={cn(
                      "grid min-h-14 min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl border p-3 text-left transition-[color,background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.98] disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      on
                        ? "border-primary bg-primary/12 shadow-sm ring-2 ring-primary/25"
                        : "border-border/75 bg-card/80 hover:border-primary/45 hover:bg-secondary/45",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-10 shrink-0 place-items-center rounded-full text-xs font-bold",
                        on ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground",
                      )}
                      aria-hidden
                    >
                      {on ? <Check className="size-4" strokeWidth={3} /> : initials(m.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-foreground">{m.name}</span>
                      {m.role && <span className="block truncate text-xs text-muted-foreground">{m.role}</span>}
                    </span>
                    <span
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-full border",
                        on ? "border-primary bg-primary text-primary-foreground" : "border-border/80 bg-background/60",
                      )}
                      aria-hidden
                    >
                      {on && <Check className="size-3" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={clearStaffAndAdvance}
              className="inline-flex min-h-10 justify-self-start items-center gap-1.5 rounded-full border border-dashed border-border px-3.5 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/45 hover:text-foreground"
            >
              {copy.skipStaff} — continue
              <ArrowRight className="size-3.5" aria-hidden />
            </button>

            {selectedStaffObjects.length > 0 && (
              <div className="grid min-w-0 gap-2 rounded-2xl border border-primary/20 bg-primary/[0.04] p-3.5 animate-rise motion-reduce:animate-none">
                <p className="text-xs text-muted-foreground">
                  {selectedStaffObjects.length > 1
                    ? `Shouting out ${joinList(selectedStaffObjects.map((m) => m.name))}. Add a quick note if you'd like (optional).`
                    : `Add a quick note about ${selectedStaffObjects[0]!.name} if you'd like (optional).`}
                </p>
                {selectedStaffObjects.map((m) => (
                  <div key={`note-${m.name}`} className="grid min-w-0 gap-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <Label htmlFor={`rw-staff-note-${m.name}`} className="sr-only">
                        Note for {m.name}
                      </Label>
                      <Input
                        id={`rw-staff-note-${m.name}`}
                        maxLength={240}
                        placeholder={`${m.name}${m.role ? ` · ${m.role}` : ""} — what they helped with`}
                        value={staffNotes[m.name] ?? ""}
                        onChange={(e) => setStaffNotes((prev) => ({ ...prev, [m.name]: e.target.value }))}
                        className="h-9 min-w-0 flex-1 rounded-xl text-sm"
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
                              className={cn(
                                "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                                mapped
                                  ? chipOn
                                  : "border-border/70 bg-background text-muted-foreground hover:border-primary/40",
                              )}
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

            <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-4">
              <Button type="button" variant="glass" size="lg" className="min-h-12 rounded-2xl" onClick={goBack}>
                <ArrowLeft className="size-4" aria-hidden />
                Back
              </Button>
              <Button
                type="button"
                variant="hero"
                size="lg"
                className="min-h-12 flex-1 rounded-2xl font-semibold sm:flex-none sm:min-w-[10.5rem]"
                onClick={goNext}
              >
                {selectedStaff.length > 0 ? "Next — almost done!" : "Skip & finish"}
                <ArrowRight className="size-4" aria-hidden />
              </Button>
            </div>
          </>
        )}

        {activeStep === "express" && (
          <>
            <div className="space-y-1">
              <h2 className="text-xl font-bold leading-snug tracking-tight sm:text-2xl">
                {ready ? "Almost done! Want to add a line?" : "Tell us in your own words!"}
              </h2>
              <p className="text-sm text-muted-foreground">
                {ready
                  ? "Speak, type a quick note, or jump straight to creating your draft."
                  : "Type a few words or tap Speak — we'll craft it naturally for you."}
              </p>
            </div>

            <div className="grid min-w-0 gap-3 rounded-2xl border border-primary/20 bg-surface-alt/70 p-3.5 sm:p-4">
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <Label htmlFor="rw-experience" className="flex items-center gap-2 text-sm font-semibold">
                  <MessageSquareText className="size-4 text-primary" aria-hidden />
                  <span>{copy.experiencePrompt}</span>
                </Label>
                <VoiceInput compact defaultLang={options.language} onText={handleVoiceText} />
              </div>

              <Textarea
                id="rw-experience"
                rows={3}
                maxLength={1000}
                placeholder={quickPrompts.placeholder}
                value={experience}
                onChange={(e) => setExperience(e.target.value)}
                className="min-h-[6rem] resize-y rounded-xl border-border/80 bg-card text-sm leading-relaxed focus-visible:ring-primary/40"
              />

              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap gap-1.5">
                  {quickPrompts.phrases.map((phrase) => {
                    const active = experience.toLowerCase().includes(phrase.toLowerCase());
                    return (
                      <button
                        key={phrase}
                        type="button"
                        aria-pressed={active}
                        onClick={() => insertStarterPhrase(phrase)}
                        className={cn(
                          "inline-flex min-h-8 max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-left text-xs font-medium whitespace-normal break-words transition-colors active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                          active
                            ? "border-primary/50 bg-primary/14 text-foreground"
                            : "border-border/70 bg-card/85 text-muted-foreground hover:border-primary/40 hover:text-foreground",
                        )}
                      >
                        {active ? (
                          <Check className="size-3 shrink-0 text-primary" aria-hidden />
                        ) : (
                          <Plus className="size-3 shrink-0 text-primary" aria-hidden />
                        )}
                        <span>{phrase}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground">
                  {experience && (
                    <button
                      type="button"
                      onClick={() => setExperience("")}
                      className="font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    >
                      Clear
                    </button>
                  )}
                  <span>{experience.length}/1000</span>
                </div>
              </div>
            </div>

            {/* Interactive Review Recipe (click any pill to jump back and tweak) */}
            {(chosen.length > 0 || highlightCount > 0 || selectedStaff.length > 0 || hasWords) && (
              <div className="grid min-w-0 gap-2 rounded-2xl border border-border/70 bg-card/70 p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Ready in your review
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {chosen.map((s) => (
                    <button
                      key={`rec-svc-${s.id}`}
                      type="button"
                      onClick={() => goToStep("services")}
                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-primary/16"
                    >
                      <ServiceIcon name={s.name} className="size-3 shrink-0 text-primary" />
                      <span className="truncate">{s.name}</span>
                    </button>
                  ))}
                  {subs.slice(0, 3).map((sub) => (
                    <button
                      key={`rec-sub-${sub}`}
                      type="button"
                      onClick={() => goToStep("services")}
                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-border/75 bg-secondary/45 px-2.5 py-1 text-xs text-foreground"
                    >
                      <span className="truncate">{sub}</span>
                    </button>
                  ))}
                  {highlightCount > 0 && (
                    <button
                      type="button"
                      onClick={() => goToStep("highlights")}
                      className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-primary/16"
                    >
                      <Check className="size-3 text-primary" aria-hidden />
                      {highlightCount} highlight{highlightCount > 1 ? "s" : ""}
                    </button>
                  )}
                  {selectedStaff.map((name) => (
                    <button
                      key={`rec-st-${name}`}
                      type="button"
                      onClick={() => goToStep("team")}
                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-primary/16"
                    >
                      <Users className="size-3 shrink-0 text-primary" aria-hidden />
                      <span className="truncate">{name}</span>
                    </button>
                  ))}
                  {hasWords && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-success/40 bg-success/12 px-2.5 py-1 text-xs font-medium text-foreground">
                      <Check className="size-3 text-success" aria-hidden />
                      Your words
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Compact Language / Length / Style Picker */}
            {canConfigureOptions && (
              <div className="grid min-w-0 gap-3 rounded-2xl border border-border/70 bg-secondary/20 p-3">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                    <span className="inline-flex max-w-full items-center rounded-full border border-border/70 bg-card px-2.5 py-1 font-medium text-foreground">
                      {languageLabel(options.language)}
                    </span>
                    {settings.allowLengthChoice && (
                      <span className="inline-flex items-center rounded-full border border-border/70 bg-card px-2.5 py-1 text-muted-foreground">
                        {lengthLabel}
                      </span>
                    )}
                    {settings.allowToneChoice && (
                      <span className="inline-flex max-w-full items-center truncate rounded-full border border-border/70 bg-card px-2.5 py-1 text-muted-foreground">
                        {toneLabel}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-expanded={optionsOpen}
                    onClick={() => setOptionsOpen((v) => !v)}
                    className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-full border border-border/80 bg-card px-3 text-xs font-medium text-foreground transition-colors hover:border-primary/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <SlidersHorizontal className="size-3.5 text-primary" aria-hidden />
                    {optionsOpen ? "Done" : "Change"}
                  </button>
                </div>
                {optionsOpen && (
                  <div className="border-t border-border/60 pt-3 animate-rise motion-reduce:animate-none">
                    <ReviewOptions value={options} onChange={onOptionsChange} idPrefix="rw" settings={settings} />
                  </div>
                )}
              </div>
            )}

            {/* Grand Finale CTA */}
            <div className="grid min-w-0 gap-2.5 border-t border-border/60 pt-4">
              <Button
                variant="hero"
                size="lg"
                className="min-h-13 w-full rounded-2xl text-base font-semibold shadow-glow transition-transform active:scale-[0.98] motion-reduce:active:scale-100"
                disabled={!ready || busy}
                onClick={submit}
              >
                <Sparkles className={busy ? "animate-pulse motion-reduce:animate-none" : undefined} aria-hidden />
                {busy ? "Crafting your review…" : copy.writeButton}
              </Button>
              {!ready && (
                <p className="text-center text-xs text-muted-foreground">{copy.notSureHint}</p>
              )}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                {stepIndex > 0 ? (
                  <button
                    type="button"
                    onClick={goBack}
                    className="inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
                  >
                    <ArrowLeft className="size-3.5" aria-hidden />
                    Back
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={resetSelections}
                  className="inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
                >
                  <RotateCcw className="size-3" aria-hidden />
                  Start over
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
