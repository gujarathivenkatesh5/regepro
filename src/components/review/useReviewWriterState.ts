// Single shared state & rules hook consumed by ALL 10 public review page styles.
// Guarantees zero duplicate logic, strict adherence to review-rules / review-page-config,
// and explicit click-only AI generation (src/components/review/AGENTS.md).
import { useEffect, useMemo, useRef, useState } from "react";
import {
  findRelatedAddOnServices,
  resolveDynamicAspects,
  reviewPageUiCopy,
} from "@/lib/review-page-config";
import {
  checklistForServices,
  filterStaffForServices,
  hasEnoughToWrite,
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
import type { BusinessTypeId } from "@/lib/business-types";
import type { WriterOptions } from "@/components/review/ReviewOptions";
import {
  DEFAULT_ORDER_REVIEW_CONFIG,
  DEFAULT_REVIEW_PAGE_STYLE,
  type ButtonStyle,
  type CardStyle,
  type OneClickConfig,
  type OrderReviewConfig,
  type ReviewForMode,
  type ReviewPageStyleId,
} from "@/lib/review-page-styles";
import {
  cleanOrderKeyword,
  deriveOrderReviewSeed,
  normalizeOrderLabel,
  type PublicOrderReviewContext,
} from "@/lib/order-review";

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
  /** Optional "Who is this review for?" context — sent only when enabled by the business owner. */
  reviewForMode?: ReviewForMode;
  reviewForRelation?: string;
  reviewForNote?: string;
  /** True when initiated from the owner-enabled One-Click Review page style. */
  oneClick?: boolean;
  /** Customer-confirmed ordered dishes from an order review link (never forced if removed). */
  orderedItems?: string[];
  /** Customer-confirmed additional keywords from an order review link. */
  orderKeywords?: string[];
  experience: string;
};

export type StaffGenderToggle = {
  hiddenCount: number;
  showingAll: boolean;
  onToggle: () => void;
  /** Label describing the active gender filter (e.g. "Men's" or "Women's"). */
  genderLabel?: string;
};

export type ReviewWriterProps = {
  services: ServiceItem[];
  staff: StaffMember[];
  /** Staff member chosen by scanning their QR; the customer can still change it. */
  initialStaffName?: string | null;
  businessType?: string | null;
  industryCategory?: string | null;
  industrySubcategory?: string | null;
  industryItem?: string | null;
  customSubcategory?: string | null;
  checklist: ChecklistItem[];
  settings: ReviewSettings;
  options: WriterOptions;
  onOptionsChange: (o: WriterOptions) => void;
  busy: boolean;
  onWrite: (v: WriterInput) => void;
  /** Active star rating (1–5 or 0 if unset) — used by reaction and adaptive styles. */
  rating?: number;
  /** Design overrides applied by the business owner. */
  buttonStyle?: ButtonStyle;
  cardStyle?: CardStyle;
  /** When false (default), language is auto-detected from owner settings/browser and never asked manually. */
  showLanguageChoice?: boolean;
  /** Controlled by business owner: when true, shows optional "Myself / Someone else" selector. */
  askReviewFor?: boolean;
  /** Optional gender-based staff safety filter status & toggle. */
  staffGenderToggle?: StaffGenderToggle;
  /** Incremented whenever an action requests opening & scrolling to the staff selection section. */
  focusStaffSignal?: number;
  /** Owner-managed settings for Style 10 (One-Click Review). */
  oneClickConfig?: OneClickConfig;
  /** Active review page style ID (used to adapt order keyword behavior cleanly). */
  styleId?: ReviewPageStyleId;
  /** Verified order loaded from ?order=<id>&t=<token> (absent on all standard QR/direct flows). */
  orderContext?: PublicOrderReviewContext | null;
  /** Owner-configured post-order auto-selection & keyword behavior. */
  orderReviewConfig?: OrderReviewConfig;
};

type QuickPromptSet = {
  placeholder: string;
  phrases: readonly string[];
};

const QUICK_PROMPTS_BY_TYPE: Readonly<Partial<Record<BusinessTypeId, QuickPromptSet>>> = {
  photography_videography: {
    placeholder: "e.g. Calm coordination, natural photos, smooth delivery…",
    phrases: [
      "Felt comfortable during the shoot",
      "Great coordination on time",
      "Loved the final results",
      "Captured natural moments effortlessly",
      "Patient and easy to work with",
      "Smooth and timely delivery",
    ],
  },
  healthcare_wellness: {
    placeholder: "e.g. Clear explanation, polite staff, clean space…",
    phrases: [
      "Clear and reassuring explanation",
      "Clean and calm facility",
      "Caring and polite staff",
      "Felt listened to without being rushed",
      "Reasonable waiting time",
      "Smooth appointment and follow-up",
    ],
  },
  food_beverage: {
    placeholder: "e.g. Fresh taste, quick service, comfortable seating…",
    phrases: [
      "Fresh and tasty food",
      "Quick and polite service",
      "Comfortable atmosphere",
      "Good portion size for the price",
      "Clean tables and neat setup",
      "Would happily visit again",
    ],
  },
  beauty_personal_care: {
    placeholder: "e.g. Listened to my preference, hygienic setup, loved the look…",
    phrases: [
      "Listened to what I wanted",
      "Neat and hygienic setup",
      "Loved the final result",
      "Gentle and skilled handling",
      "Relaxing and welcoming vibe",
      "Started on time with no rush",
    ],
  },
  jewelry_accessories: {
    placeholder: "e.g. Nice designs, patient guidance, clear billing…",
    phrases: [
      "Patient and helpful guidance",
      "Nice collection of designs",
      "Clear and honest billing",
      "Transparent weight and pricing",
      "Felt comfortable asking questions",
      "Smooth and trustworthy experience",
    ],
  },
  retail_ecommerce: {
    placeholder: "e.g. Good quality, helpful staff, easy checkout…",
    phrases: [
      "Helpful staff guidance",
      "Good product quality",
      "Smooth billing experience",
      "Fair and transparent pricing",
      "Good variety and stock",
      "Neat packing and timely handover",
    ],
  },
  automotive: {
    placeholder: "e.g. Explained clearly, ready on time, clean handover…",
    phrases: [
      "Explained the work clearly",
      "Ready on promised time",
      "Transparent estimate",
      "Smooth and clean handover",
      "Courteous and responsive staff",
      "Runs noticeably smoother now",
    ],
  },
  education_coaching: {
    placeholder: "e.g. Clear teaching, supportive guidance, helpful doubt clearing…",
    phrases: [
      "Easy-to-follow teaching",
      "Helpful doubt clearing",
      "Supportive faculty",
      "Well-structured notes and practice",
      "Regular updates and guidance",
      "Focused learning environment",
    ],
  },
  travel_tourism: {
    placeholder: "e.g. Clean rooms, smooth check-in, warm hospitality…",
    phrases: [
      "Clean and comfortable stay",
      "Smooth check-in",
      "Warm and helpful staff",
      "Well-organized plan and timing",
      "Convenient location and access",
      "Felt relaxed throughout the trip",
    ],
  },
  events_entertainment: {
    placeholder: "e.g. Well-coordinated schedule, polite crew, great setup…",
    phrases: [
      "Well-coordinated from start to finish",
      "Polite and responsive team",
      "Great overall setup",
      "Everything ran right on time",
      "Handled last-minute changes smoothly",
      "Guests had a wonderful time",
    ],
  },
  home_services_repairs: {
    placeholder: "e.g. Arrived on time, explained the fix, left things neat…",
    phrases: [
      "Arrived on time",
      "Fixed neatly and cleanly",
      "Fair and clear pricing",
      "Explained the issue before starting",
      "Left the place tidy afterward",
      "Issue works properly now",
    ],
  },
  business_professional_services: {
    placeholder: "e.g. Clear advice, accurate paperwork, timely follow-up…",
    phrases: [
      "Clear and practical advice",
      "Accurate and neat documentation",
      "Transparent fees and process",
      "Responsive and timely updates",
      "Completed right on schedule",
      "Easy to reach and professional",
    ],
  },
  real_estate_construction: {
    placeholder: "e.g. Clear walkthrough, good finishing, timely updates…",
    phrases: [
      "Clear walkthrough and process",
      "Good build and finishing quality",
      "Honest and transparent updates",
      "Responsive team throughout",
      "Stayed close to promised timeline",
      "Smooth documentation and handover",
    ],
  },
  finance_banking: {
    placeholder: "e.g. Clear terms, smooth paperwork, quick assistance…",
    phrases: [
      "Clear terms explained simply",
      "Smooth documentation process",
      "No hidden charges or surprises",
      "Quick and polite assistance",
      "Timely status updates",
      "Trustworthy and secure handling",
    ],
  },
  legal_notary_compliance: {
    placeholder: "e.g. Clear explanation, accurate drafting, timely filing…",
    phrases: [
      "Explained every step clearly",
      "Accurate paperwork and drafting",
      "Transparent fee details",
      "Completed on promised time",
      "Respectful and confidential handling",
      "Helpful follow-up support",
    ],
  },
  technology_communication: {
    placeholder: "e.g. Reliable fix, clear explanation, quick response…",
    phrases: [
      "Clean and reliable solution",
      "Clear technical explanation",
      "Delivered or fixed on time",
      "Quick response and support",
      "Fair and transparent pricing",
      "Easy handover afterward",
    ],
  },
  media_printing_advertising: {
    placeholder: "e.g. Sharp print quality, accurate colours, quick turnaround…",
    phrases: [
      "Sharp print and design quality",
      "Accurate colours and finishing",
      "Understood the brief clearly",
      "Quick turnaround and delivery",
      "Open to small edits and feedback",
      "Good value for the quality",
    ],
  },
  fashion_lifestyle: {
    placeholder: "e.g. Nice fabric, good fit, timely delivery…",
    phrases: [
      "Great fabric and finishing",
      "Comfortable and accurate fit",
      "Nice collection of styles",
      "Helpful styling guidance",
      "Ready on promised date",
      "Worth the price",
    ],
  },
  pets_agriculture_nature: {
    placeholder: "e.g. Gentle handling, clean space, helpful guidance…",
    phrases: [
      "Gentle and caring handling",
      "Clean and safe environment",
      "Helpful care instructions",
      "Patient and friendly team",
      "Good quality supplies",
      "Smooth and easy visit",
    ],
  },
  rentals_leasing: {
    placeholder: "e.g. Clean condition, clear terms, easy pickup and return…",
    phrases: [
      "Clean and well-maintained condition",
      "Clear terms with no surprises",
      "Easy booking and pickup",
      "Smooth return process",
      "Punctual and helpful staff",
      "Fair rental pricing",
    ],
  },
  religious_astrological_spiritual: {
    placeholder: "e.g. Peaceful atmosphere, clear guidance, well arranged…",
    phrases: [
      "Calm and peaceful atmosphere",
      "Clear and respectful guidance",
      "Well-arranged timing and rituals",
      "Warm and welcoming support",
      "Clean and serene premises",
      "Felt reassured after visiting",
    ],
  },
};

const DEFAULT_QUICK_PROMPTS: QuickPromptSet = {
  placeholder: "e.g. Friendly team, smooth process, great quality…",
  phrases: [
    "Friendly and helpful team",
    "Smooth and easy experience",
    "Good quality and timely service",
    "Clear and honest communication",
    "Fair value for the price",
    "Would gladly recommend them",
  ],
};

export function staffInitials(name: string): string {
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

export function useReviewWriterState(props: ReviewWriterProps) {
  const {
    services,
    staff,
    initialStaffName = null,
    businessType,
    industryCategory,
    industrySubcategory,
    industryItem,
    customSubcategory,
    checklist,
    settings,
    options,
    onWrite,
  } = props;

  const [serviceIds, setServiceIds] = useState<string[]>([]);
  const [serviceQuery, setServiceQuery] = useState("");
  const [subs, setSubs] = useState<string[]>([]);
  const [selectedStaff, setSelectedStaff] = useState<string[]>(initialStaffName ? [initialStaffName] : []);
  useEffect(() => {
    if (!initialStaffName) return;
    setSelectedStaff((cur) => (cur.includes(initialStaffName) ? cur : [initialStaffName, ...cur].slice(0, MAX_SELECTED_STAFF)));
  }, [initialStaffName]);
  const [staffNotes, setStaffNotes] = useState<Record<string, string>>({});
  const [staffServiceMap, setStaffServiceMap] = useState<Record<string, string[]>>({});
  const [showAllStaff, setShowAllStaff] = useState(false);
  const [ticked, setTicked] = useState<string[]>([]);
  const [pickedAspects, setPickedAspects] = useState<string[]>([]);
  const [otherHighlight, setOtherHighlight] = useState("");
  const [experience, setExperience] = useState("");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [reviewForMode, setReviewForMode] = useState<ReviewForMode>("");
  const [reviewForRelation, setReviewForRelation] = useState("");
  const [reviewForNote, setReviewForNote] = useState("");
  const [orderedDishes, setOrderedDishes] = useState<string[]>([]);
  const [availableOrderDishes, setAvailableOrderDishes] = useState<string[]>([]);
  const [orderKeywords, setOrderKeywords] = useState<string[]>([]);
  const [orderSuggestedKeywords, setOrderSuggestedKeywords] = useState<string[]>([]);
  const seededOrderIdRef = useRef<string | null>(null);

  // Seed initial ordered dishes & style-aware keywords ONCE per order link.
  // Customers can freely add or remove items afterward without any effect overwriting them.
  useEffect(() => {
    const order = props.orderContext;
    if (!order) return;
    if (seededOrderIdRef.current === order.orderId) return;
    seededOrderIdRef.current = order.orderId;
    const cfg = props.orderReviewConfig ?? DEFAULT_ORDER_REVIEW_CONFIG;
    const initialAspects = resolveDynamicAspects({
      businessType,
      industryCategory,
      industrySubcategory,
      industryItem,
      customSubcategory,
      selectedServices: [],
      selectedSubServices: [],
      ownerChecklist: checklist,
      maxItems: 24,
    });
    const seed = deriveOrderReviewSeed({
      order,
      services,
      checklist,
      dynamicAspects: initialAspects,
      activeStyle: props.styleId ?? DEFAULT_REVIEW_PAGE_STYLE,
      config: cfg,
      oneClickQuickVibes: props.oneClickConfig?.quickVibes ?? [],
      businessType: businessType ?? null,
    });
    setAvailableOrderDishes(seed.availableOrderItems);
    setOrderSuggestedKeywords(seed.suggestedKeywords);
    if (seed.serviceIds.length > 0) setServiceIds(seed.serviceIds);
    if (seed.subServices.length > 0) setSubs(seed.subServices);
    if (seed.orderedItems.length > 0) setOrderedDishes(seed.orderedItems);
    if (seed.checklistIds.length > 0) setTicked(seed.checklistIds);
    if (seed.aspects.length > 0) setPickedAspects(seed.aspects);
    if (seed.keywords.length > 0) setOrderKeywords(seed.keywords);
  }, [
    props.orderContext,
    props.orderReviewConfig,
    props.styleId,
    props.oneClickConfig?.quickVibes,
    services,
    checklist,
    businessType,
    industryCategory,
    industrySubcategory,
    industryItem,
    customSubcategory,
  ]);

  const copy = useMemo(() => reviewPageUiCopy(options.language), [options.language]);
  const quickPrompts = useMemo<QuickPromptSet>(() => {
    const key = (businessType ?? "").trim().toLowerCase();
    return QUICK_PROMPTS_BY_TYPE[key as BusinessTypeId] ?? DEFAULT_QUICK_PROMPTS;
  }, [businessType]);

  const chosen = useMemo(() => services.filter((s) => serviceIds.includes(s.id)), [services, serviceIds]);
  const withItems = useMemo(() => chosen.filter((s) => s.sub_services.length > 0), [chosen]);
  const relatedAddOns = useMemo(
    () => findRelatedAddOnServices(services, serviceIds, 6),
    [services, serviceIds],
  );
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
        industrySubcategory,
        industryItem,
        customSubcategory,
        selectedServices: chosen,
        selectedSubServices: subs,
        ownerChecklist: visibleChecklist,
        maxItems: 24,
      }),
    [businessType, industryCategory, industrySubcategory, industryItem, customSubcategory, chosen, subs, visibleChecklist],
  );
  const activeAspects = useMemo(
    () => pickedAspects.filter((label) => dynamicAspects.some((a) => a.label === label)),
    [pickedAspects, dynamicAspects],
  );

  const visibleSelectedStaff = useMemo(
    () => selectedStaff.filter((name) => staff.some((m) => m.name === name)),
    [selectedStaff, staff],
  );
  const staffNotesText = useMemo(
    () =>
      visibleSelectedStaff
        .map((name) => (staffNotes[name] ?? "").trim())
        .filter(Boolean)
        .join(" "),
    [visibleSelectedStaff, staffNotes],
  );
  const combinedExperience = [experience.trim(), otherHighlight.trim()].filter(Boolean).join(". ").slice(0, 1000);
  const hasWords =
    combinedExperience.length >= MIN_EXPERIENCE_LENGTH ||
    staffNotesText.length >= MIN_EXPERIENCE_LENGTH;
  const highlightCount =
    tickedVisible.length + activeAspects.length + orderKeywords.length + (otherHighlight.trim().length >= 3 ? 1 : 0);
  const ready = hasEnoughToWrite(
    chosen.length + orderedDishes.length,
    combinedExperience,
    tickedVisible.length + activeAspects.length + orderKeywords.length,
    staffNotesText,
  );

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
      visibleSelectedStaff
        .map((name) => staff.find((m) => m.name === name))
        .filter((m): m is StaffMember => Boolean(m)),
    [visibleSelectedStaff, staff],
  );

  const canConfigureOptions =
    (Boolean(props.showLanguageChoice) && languagesFor(settings).length > 1) ||
    settings.allowLengthChoice ||
    settings.allowToneChoice;
  const lengthLabel = REVIEW_LENGTHS_OPTIONS.find((l) => l.id === options.length)?.label ?? options.length;
  const toneLabel = REVIEW_TONES.find((t) => t.id === options.tone)?.label ?? options.tone;

  function toggleService(id: string) {
    setServiceIds((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
      const allowed = new Set(services.filter((s) => next.includes(s.id)).flatMap((s) => s.sub_services));
      setSubs((sc) => sc.filter((x) => allowed.has(x)));
      return next;
    });
    setShowAllStaff(false);
  }

  function toggleSub(label: string) {
    setSubs((c) => (c.includes(label) ? c.filter((y) => y !== label) : [...c, label]));
  }

  function toggleChecklist(id: string) {
    setTicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  function toggleAspect(label: string) {
    setPickedAspects((cur) => (cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label]));
  }

  function toggleOrderedDish(dishName: string) {
    const clean = dishName.trim().slice(0, 100);
    if (!clean) return;
    const norm = normalizeOrderLabel(clean);
    setOrderedDishes((cur) =>
      cur.some((d) => normalizeOrderLabel(d) === norm)
        ? cur.filter((d) => normalizeOrderLabel(d) !== norm)
        : [...cur, clean].slice(0, 20),
    );
  }

  function addCustomOrderDish(raw: string): boolean {
    const clean = raw.replace(/[\r\n\t<>`{}[\]\\|"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    if (clean.length < 2) return false;
    const norm = normalizeOrderLabel(clean);
    setAvailableOrderDishes((cur) =>
      cur.some((d) => normalizeOrderLabel(d) === norm) ? cur : [...cur, clean].slice(0, 25),
    );
    setOrderedDishes((cur) =>
      cur.some((d) => normalizeOrderLabel(d) === norm) ? cur : [...cur, clean].slice(0, 20),
    );
    return true;
  }

  function toggleOrderKeyword(raw: string) {
    const kw = cleanOrderKeyword(raw);
    if (!kw) return;
    const norm = normalizeOrderLabel(kw);
    const isActive = orderKeywords.some((k) => normalizeOrderLabel(k) === norm);
    if (isActive) {
      setOrderKeywords((cur) => cur.filter((k) => normalizeOrderLabel(k) !== norm));
      setOrderSuggestedKeywords((cur) =>
        cur.some((k) => normalizeOrderLabel(k) === norm) ? cur : [...cur, kw].slice(0, 14),
      );
    } else {
      setOrderKeywords((cur) => (cur.length >= 16 ? cur : [...cur, kw]));
      setOrderSuggestedKeywords((cur) => cur.filter((k) => normalizeOrderLabel(k) !== norm));
    }
  }

  function addCustomOrderKeyword(raw: string): boolean {
    const kw = cleanOrderKeyword(raw);
    if (!kw) return false;
    const norm = normalizeOrderLabel(kw);
    setOrderKeywords((cur) =>
      cur.some((k) => normalizeOrderLabel(k) === norm) ? cur : [...cur, kw].slice(0, 16),
    );
    setOrderSuggestedKeywords((cur) => cur.filter((k) => normalizeOrderLabel(k) !== norm));
    return true;
  }

  function clearOrderSelections() {
    const allKw = [...orderKeywords, ...orderSuggestedKeywords];
    const dedup: string[] = [];
    const seen = new Set<string>();
    for (const k of allKw) {
      const n = normalizeOrderLabel(k);
      if (!n || seen.has(n)) continue;
      seen.add(n);
      dedup.push(k);
    }
    setOrderedDishes([]);
    setOrderKeywords([]);
    setOrderSuggestedKeywords(dedup.slice(0, 14));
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

  function setStaffNote(name: string, note: string) {
    setStaffNotes((prev) => ({ ...prev, [name]: note }));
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
    setOtherHighlight("");
    setSelectedStaff(initialStaffName ? [initialStaffName] : []);
    setStaffNotes({});
    setStaffServiceMap({});
    setExperience("");
    setServiceQuery("");
    setReviewForMode("");
    setReviewForRelation("");
    setReviewForNote("");
  }

  function buildPayload(overrides?: { oneClick?: boolean; quickVibe?: string }): WriterInput {
    const visibleServiceIds = serviceIds.filter((id) => services.some((s) => s.id === id));
    const visibleIdSet = new Set(visibleServiceIds);
    const allowedSubs = new Set(
      services.filter((s) => visibleIdSet.has(s.id)).flatMap((s) => s.sub_services),
    );
    const cleanSubs = subs.filter((label) => allowedSubs.has(label));
    const cleanNotes: Record<string, string> = {};
    const cleanMap: Record<string, string[]> = {};
    for (const name of visibleSelectedStaff) {
      const note = (staffNotes[name] ?? "").trim();
      if (note) cleanNotes[name] = note;
      const mapped = (staffServiceMap[name] ?? []).filter((id) => visibleIdSet.has(id));
      if (mapped.length > 0) cleanMap[name] = mapped;
    }
    const includeReviewFor = Boolean(props.askReviewFor) && reviewForMode !== "";
    const vibe = overrides?.quickVibe?.trim() ?? "";
    const combinedText = [vibe, experience.trim(), otherHighlight.trim()].filter(Boolean).join(". ").slice(0, 1000);
    return {
      serviceIds: visibleServiceIds,
      subServices: cleanSubs,
      checklistIds: tickedVisible,
      ...(activeAspects.length > 0 ? { experienceAspects: activeAspects } : {}),
      staffName: visibleSelectedStaff[0] ?? null,
      ...(visibleSelectedStaff.length > 0 ? { staffNames: visibleSelectedStaff } : {}),
      ...(Object.keys(cleanNotes).length > 0 ? { staffNotes: cleanNotes } : {}),
      ...(Object.keys(cleanMap).length > 0 ? { staffServiceMap: cleanMap } : {}),
      ...(includeReviewFor
        ? {
            reviewForMode,
            ...(reviewForMode === "someone" && reviewForRelation
              ? { reviewForRelation }
              : {}),
            ...(reviewForMode === "someone" && reviewForRelation === "Other" && reviewForNote.trim()
              ? { reviewForNote: reviewForNote.trim() }
              : {}),
          }
        : {}),
      ...(orderedDishes.length > 0 ? { orderedItems: orderedDishes } : {}),
      ...(orderKeywords.length > 0 ? { orderKeywords } : {}),
      ...(overrides?.oneClick ? { oneClick: true } : {}),
      experience: combinedText,
    };
  }

  function submit() {
    if (!ready) return;
    onWrite(buildPayload());
  }

  function submitOneClick(quickVibe?: string) {
    if (props.busy) return;
    if (quickVibe) {
      onWrite(buildPayload({ oneClick: true, quickVibe }));
      return;
    }
    onWrite(buildPayload({ oneClick: true }));
  }

  const hasTeamSection = staff.length > 0 || (props.staffGenderToggle?.hiddenCount ?? 0) > 0;

  return {
    props,
    hasTeamSection,
    serviceIds,
    serviceQuery,
    setServiceQuery,
    subs,
    selectedStaff,
    visibleSelectedStaff,
    staffNotes,
    staffNotesText,
    staffServiceMap,
    showAllStaff,
    setShowAllStaff,
    ticked,
    pickedAspects,
    otherHighlight,
    setOtherHighlight,
    experience,
    setExperience,
    reviewForMode,
    setReviewForMode,
    reviewForRelation,
    setReviewForRelation,
    reviewForNote,
    setReviewForNote,
    optionsOpen,
    setOptionsOpen,
    copy,
    quickPrompts,
    chosen,
    withItems,
    relatedAddOns,
    matchingServices,
    visibleChecklist,
    tickedVisible,
    dynamicAspects,
    activeAspects,
    hasWords,
    highlightCount,
    ready,
    staffMatch,
    visibleStaff,
    selectedStaffObjects,
    canConfigureOptions,
    lengthLabel,
    toneLabel,
    toggleService,
    toggleSub,
    toggleChecklist,
    toggleAspect,
    toggleStaffMember,
    clearStaff,
    setStaffNote,
    toggleStaffService,
    insertStarterPhrase,
    handleVoiceText,
    resetSelections,
    orderedDishes,
    availableOrderDishes,
    orderKeywords,
    orderSuggestedKeywords,
    toggleOrderedDish,
    addCustomOrderDish,
    toggleOrderKeyword,
    addCustomOrderKeyword,
    clearOrderSelections,
    submit,
    submitOneClick,
  };
}

export type ReviewWriterState = ReturnType<typeof useReviewWriterState>;
