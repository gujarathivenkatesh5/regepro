// Pure rules & data structures for Universal Multi-Day / Multi-Session Quotations,
// Estimations, Staff/Crew Assignments, Project Schedules, and Post-Service Review Mapping.
// Stored cleanly inside `quotations.items` (preserving standard `qty`, `price`, `tax`, `name`
// fields so PostgreSQL `quotations_calc`, `quote_public`, and `convert_quote_to_invoice` work seamlessly).
import { parseStrictDecimal, roundMoney } from "./crm-rules";

export type CategoryTeamAssignment = {
  category: string;
  staffIds: string[];
  staffNames: string[];
};

export type MultiSessionQuoteItem = {
  name: string;
  description?: string;
  qty: number;
  price: number;
  tax: number;
  unit?: string;
  product_id?: string | null;
  item_type?: "service" | "product" | "package";
  day_number?: number;
  day_label?: string;
  day_date?: string;
  day_end_date?: string;
  session_key?: string;
  session_name?: string;
  session_type?: string;
  session_date?: string;
  start_time?: string;
  end_time?: string;
  location?: string;
  service_role?: string;
  estimated_cost?: number;
  assigned_staff_ids?: string[];
  assigned_staff_names?: string[];
  resources?: string[];
};

export type MultiSessionDraftLine = {
  id: string;
  name: string;
  itemType?: "service" | "product" | "package";
  serviceRole: string;
  description: string;
  qty: string;
  unit: string;
  price: string;
  estimatedCost: string;
  tax: string;
  productId: string | null;
  assignedStaffIds: string[];
  assignedStaffNames: string[];
  resources: string[];
};

export type MultiSessionDraftSession = {
  id: string;
  sessionName: string;
  sessionType: string;
  sessionDate?: string;
  startTime: string;
  endTime: string;
  location: string;
  notes: string;
  lines: MultiSessionDraftLine[];
};

export type MultiSessionDraftDay = {
  id: string;
  dayNumber: number;
  dayLabel: string;
  dayDate: string;
  endDate?: string;
  location: string;
  sessions: MultiSessionDraftSession[];
};

export type SessionGroupSummary = {
  sessionKey: string;
  sessionName: string;
  sessionType: string;
  sessionDate?: string;
  startTime: string;
  endTime: string;
  location: string;
  items: MultiSessionQuoteItem[];
  clientSubtotal: number;
  taxTotal: number;
  estimatedCostTotal: number;
  staffIds: string[];
  staffNames: string[];
  resources: string[];
};

export type DayGroupSummary = {
  dayNumber: number;
  dayLabel: string;
  dayDate: string;
  endDate?: string;
  location: string;
  sessions: SessionGroupSummary[];
  clientSubtotal: number;
  taxTotal: number;
  estimatedCostTotal: number;
};

export type MultiSessionQuoteAnalysis = {
  isMultiSession: boolean;
  days: DayGroupSummary[];
  ungroupedItems: MultiSessionQuoteItem[];
  clientSubtotal: number;
  taxTotal: number;
  estimatedCostTotal: number;
  projectedMargin: number;
  projectedMarginPct: number;
  totalDays: number;
  totalSessions: number;
  allStaffIds: string[];
  allStaffNames: string[];
  allResources: string[];
};

export type UniversalMultiSessionBlueprint = {
  id: string;
  label: string;
  audience: string;
  defaultTitle: string;
  quickRoles: readonly string[];
  days: readonly {
    dayLabel: string;
    sessions: readonly {
      sessionName: string;
      sessionType: string;
      startTime: string;
      endTime: string;
      services: readonly {
        name: string;
        serviceRole: string;
        unit: string;
        qty: number;
      }[];
    }[];
  }[];
};

export const UNIVERSAL_SERVICE_ROLE_PRESETS: readonly { group: string; roles: readonly string[] }[] = [
  {
    group: "Photo, Video & Media",
    roles: [
      "Traditional Photography",
      "Traditional Videography",
      "Candid Photography",
      "Cinematic Videography",
      "Drone / Aerial Coverage",
      "Live Streaming / LED Wall",
      "Same-Day Edit",
      "Album & Deliverables",
    ],
  },
  {
    group: "Events, Decor & Catering",
    roles: [
      "Event Coordination",
      "Stage & Floral Decor",
      "Lighting & Sound",
      "Main Catering Service",
      "Live Food Counter",
      "Hospitality & Manpower",
    ],
  },
  {
    group: "Beauty, Bridal & Salon",
    roles: [
      "HD / Airbrush Bridal Makeup",
      "Hair Styling",
      "Draping & Jewellery Setting",
      "Family / Guest Makeover",
      "Pre-Bridal Care Session",
      "Touch-up Assistant",
    ],
  },
  {
    group: "Clinic, Dental & Wellness",
    roles: [
      "Consultation & Diagnostics",
      "Procedure / Treatment Sitting",
      "Specialist Clinician",
      "Therapy / Rehab Session",
      "Lab & Consumables",
      "Follow-up Review",
    ],
  },
  {
    group: "Construction, Interior & Trades",
    roles: [
      "Site Survey & Design",
      "Civil / Structural Crew",
      "Electrical & Lighting Team",
      "Plumbing & Sanitary",
      "Carpentry & Custom Joinery",
      "Painting & Finishing",
      "Handover & QC",
    ],
  },
  {
    group: "Training, Coaching & Field / IT",
    roles: [
      "Lead Trainer / Consultant",
      "Lab / Workshop Assistant",
      "Site Audit & Setup",
      "Installation / Rollout Crew",
      "Testing & UAT",
      "Post-Delivery Support",
    ],
  },
];

export const ALL_SUGGESTED_SERVICE_ROLES: readonly string[] = [
  ...new Set(UNIVERSAL_SERVICE_ROLE_PRESETS.flatMap((g) => g.roles)),
];

export const MULTI_SESSION_BLUEPRINTS: readonly UniversalMultiSessionBlueprint[] = [
  {
    id: "wedding_photo_video",
    label: "3-Day Wedding Coverage (Photo & Video)",
    audience: "Studios, photographers & cinematographers",
    defaultTitle: "3-Day Wedding Photo & Video Package",
    quickRoles: UNIVERSAL_SERVICE_ROLE_PRESETS[0]!.roles,
    days: [
      {
        dayLabel: "Day 1 — Haldi & Mehendi",
        sessions: [
          {
            sessionName: "Morning Haldi",
            sessionType: "Daytime Ceremony",
            startTime: "09:00",
            endTime: "13:00",
            services: [
              { name: "Traditional Photography", serviceRole: "Traditional Photography", unit: "crew", qty: 1 },
              { name: "Candid Photography", serviceRole: "Candid Photography", unit: "crew", qty: 1 },
            ],
          },
          {
            sessionName: "Afternoon / Evening Mehendi",
            sessionType: "Ceremony",
            startTime: "16:00",
            endTime: "21:00",
            services: [
              { name: "Candid Photography", serviceRole: "Candid Photography", unit: "crew", qty: 1 },
              { name: "Cinematic Videography", serviceRole: "Cinematic Videography", unit: "crew", qty: 1 },
            ],
          },
        ],
      },
      {
        dayLabel: "Day 2 — Sangeet & Engagement",
        sessions: [
          {
            sessionName: "Evening Sangeet & Performances",
            sessionType: "Stage Event",
            startTime: "18:00",
            endTime: "23:30",
            services: [
              { name: "Traditional Photography", serviceRole: "Traditional Photography", unit: "crew", qty: 1 },
              { name: "Traditional Videography", serviceRole: "Traditional Videography", unit: "crew", qty: 1 },
              { name: "Candid Photography", serviceRole: "Candid Photography", unit: "crew", qty: 2 },
              { name: "Cinematic Videography", serviceRole: "Cinematic Videography", unit: "crew", qty: 1 },
              { name: "Drone / Aerial Coverage", serviceRole: "Drone / Aerial Coverage", unit: "unit", qty: 1 },
            ],
          },
        ],
      },
      {
        dayLabel: "Day 3 — Wedding & Reception",
        sessions: [
          {
            sessionName: "Main Wedding Ceremony",
            sessionType: "Wedding",
            startTime: "08:00",
            endTime: "15:00",
            services: [
              { name: "Traditional Photography", serviceRole: "Traditional Photography", unit: "crew", qty: 2 },
              { name: "Traditional Videography", serviceRole: "Traditional Videography", unit: "crew", qty: 2 },
              { name: "Candid Photography", serviceRole: "Candid Photography", unit: "crew", qty: 2 },
              { name: "Cinematic Videography", serviceRole: "Cinematic Videography", unit: "crew", qty: 2 },
              { name: "Drone / Aerial Coverage", serviceRole: "Drone / Aerial Coverage", unit: "unit", qty: 1 },
            ],
          },
          {
            sessionName: "Evening Reception",
            sessionType: "Reception",
            startTime: "19:00",
            endTime: "23:00",
            services: [
              { name: "Traditional Photography", serviceRole: "Traditional Photography", unit: "crew", qty: 2 },
              { name: "Candid Photography", serviceRole: "Candid Photography", unit: "crew", qty: 1 },
              { name: "Cinematic Videography", serviceRole: "Cinematic Videography", unit: "crew", qty: 1 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "events_catering",
    label: "Multi-Day Event, Decor & Catering",
    audience: "Event planners, caterers, AV & venues",
    defaultTitle: "Multi-Day Event Decor & Catering Estimate",
    quickRoles: UNIVERSAL_SERVICE_ROLE_PRESETS[1]!.roles,
    days: [
      {
        dayLabel: "Day 1 — Welcome & Networking",
        sessions: [
          {
            sessionName: "High Tea & Welcome Setup",
            sessionType: "Hospitality",
            startTime: "15:00",
            endTime: "19:00",
            services: [
              { name: "Stage & Floral Decor", serviceRole: "Stage & Floral Decor", unit: "setup", qty: 1 },
              { name: "Live Food Counter", serviceRole: "Live Food Counter", unit: "counter", qty: 2 },
            ],
          },
        ],
      },
      {
        dayLabel: "Day 2 — Main Event & Gala Dinner",
        sessions: [
          {
            sessionName: "Main Ceremony / Conference",
            sessionType: "Main Event",
            startTime: "09:30",
            endTime: "16:30",
            services: [
              { name: "Lighting & Sound", serviceRole: "Lighting & Sound", unit: "rig", qty: 1 },
              { name: "Event Coordination", serviceRole: "Event Coordination", unit: "coordinator", qty: 2 },
            ],
          },
          {
            sessionName: "Gala Dinner",
            sessionType: "Dinner",
            startTime: "19:30",
            endTime: "23:00",
            services: [
              { name: "Main Catering Service", serviceRole: "Main Catering Service", unit: "plates", qty: 200 },
              { name: "Hospitality & Manpower", serviceRole: "Hospitality & Manpower", unit: "staff", qty: 8 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "beauty_bridal_course",
    label: "Multi-Session Bridal / Beauty Package",
    audience: "Salons, makeup artists & aesthetics",
    defaultTitle: "Custom Bridal & Family Makeup Plan",
    quickRoles: UNIVERSAL_SERVICE_ROLE_PRESETS[2]!.roles,
    days: [
      {
        dayLabel: "Day 1 — Consultation & Pre-Bridal",
        sessions: [
          {
            sessionName: "Makeup Trial & Skin Prep",
            sessionType: "Trial Session",
            startTime: "11:00",
            endTime: "13:30",
            services: [
              { name: "Pre-Bridal Care Session", serviceRole: "Pre-Bridal Care Session", unit: "session", qty: 1 },
            ],
          },
        ],
      },
      {
        dayLabel: "Day 2 — Ceremony & Reception Looks",
        sessions: [
          {
            sessionName: "Morning Muhurtham Bridal Look",
            sessionType: "Bridal Service",
            startTime: "05:30",
            endTime: "08:30",
            services: [
              { name: "HD / Airbrush Bridal Makeup", serviceRole: "HD / Airbrush Bridal Makeup", unit: "look", qty: 1 },
              { name: "Hair Styling", serviceRole: "Hair Styling", unit: "session", qty: 1 },
              { name: "Draping & Jewellery Setting", serviceRole: "Draping & Jewellery Setting", unit: "session", qty: 1 },
            ],
          },
          {
            sessionName: "Reception Look Changeover",
            sessionType: "Evening Makeover",
            startTime: "17:00",
            endTime: "19:00",
            services: [
              { name: "HD / Airbrush Bridal Makeup", serviceRole: "HD / Airbrush Bridal Makeup", unit: "look", qty: 1 },
              { name: "Family / Guest Makeover", serviceRole: "Family / Guest Makeover", unit: "person", qty: 3 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "clinic_treatment_plan",
    label: "Multi-Visit Treatment / Care Plan",
    audience: "Clinics, dental, physio & wellness centers",
    defaultTitle: "Multi-Session Clinical Treatment Estimate",
    quickRoles: UNIVERSAL_SERVICE_ROLE_PRESETS[3]!.roles,
    days: [
      {
        dayLabel: "Phase 1 — Diagnostics & First Sitting",
        sessions: [
          {
            sessionName: "Initial Evaluation & Scan",
            sessionType: "Diagnostics",
            startTime: "10:00",
            endTime: "11:00",
            services: [
              { name: "Consultation & Diagnostics", serviceRole: "Consultation & Diagnostics", unit: "visit", qty: 1 },
            ],
          },
        ],
      },
      {
        dayLabel: "Phase 2 — Core Procedure & Therapy",
        sessions: [
          {
            sessionName: "Treatment Sitting 1",
            sessionType: "Procedure",
            startTime: "10:00",
            endTime: "11:30",
            services: [
              { name: "Procedure / Treatment Sitting", serviceRole: "Procedure / Treatment Sitting", unit: "sitting", qty: 1 },
              { name: "Lab & Consumables", serviceRole: "Lab & Consumables", unit: "kit", qty: 1 },
            ],
          },
        ],
      },
      {
        dayLabel: "Phase 3 — Follow-up & Review",
        sessions: [
          {
            sessionName: "Post-Care Check & Maintenance",
            sessionType: "Follow-up",
            startTime: "11:00",
            endTime: "11:45",
            services: [
              { name: "Follow-up Review", serviceRole: "Follow-up Review", unit: "visit", qty: 1 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "construction_interior",
    label: "Phased Interior / Construction Estimate",
    audience: "Contractors, interior designers & trades",
    defaultTitle: "Multi-Phase Site Work & Interior Quotation",
    quickRoles: UNIVERSAL_SERVICE_ROLE_PRESETS[4]!.roles,
    days: [
      {
        dayLabel: "Phase 1 — Civil, Electrical & Plumbing",
        sessions: [
          {
            sessionName: "First-Fix Rough-In",
            sessionType: "Site Phase",
            startTime: "09:00",
            endTime: "18:00",
            services: [
              { name: "Civil / Structural Crew", serviceRole: "Civil / Structural Crew", unit: "phase", qty: 1 },
              { name: "Electrical & Lighting Team", serviceRole: "Electrical & Lighting Team", unit: "phase", qty: 1 },
            ],
          },
        ],
      },
      {
        dayLabel: "Phase 2 — Carpentry & Finishing",
        sessions: [
          {
            sessionName: "Modular Install & Paint",
            sessionType: "Finishing",
            startTime: "09:00",
            endTime: "18:00",
            services: [
              { name: "Carpentry & Custom Joinery", serviceRole: "Carpentry & Custom Joinery", unit: "phase", qty: 1 },
              { name: "Painting & Finishing", serviceRole: "Painting & Finishing", unit: "phase", qty: 1 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "training_field_rollout",
    label: "Multi-Day Workshop / Field Deployment",
    audience: "Coaching, IT rollouts, repairs & B2B services",
    defaultTitle: "Multi-Stage Deployment & Training Proposal",
    quickRoles: UNIVERSAL_SERVICE_ROLE_PRESETS[5]!.roles,
    days: [
      {
        dayLabel: "Day 1 — Kickoff & Setup",
        sessions: [
          {
            sessionName: "Site Survey / Foundations",
            sessionType: "Kickoff",
            startTime: "10:00",
            endTime: "13:00",
            services: [
              { name: "Site Audit & Setup", serviceRole: "Site Audit & Setup", unit: "session", qty: 1 },
            ],
          },
        ],
      },
      {
        dayLabel: "Day 2 — Rollout & Handover",
        sessions: [
          {
            sessionName: "Execution & UAT Sign-off",
            sessionType: "Delivery",
            startTime: "10:00",
            endTime: "16:00",
            services: [
              { name: "Installation / Rollout Crew", serviceRole: "Installation / Rollout Crew", unit: "team", qty: 1 },
              { name: "Testing & UAT", serviceRole: "Testing & UAT", unit: "session", qty: 1 },
            ],
          },
        ],
      },
    ],
  },
  {
    id: "custom_schedule",
    label: "Blank Custom Multi-Day Schedule",
    audience: "Any business — start clean and customize freely",
    defaultTitle: "Custom Multi-Day / Multi-Session Quotation",
    quickRoles: [],
    days: [
      {
        dayLabel: "Day 1",
        sessions: [
          {
            sessionName: "Session 1",
            sessionType: "Custom Session",
            startTime: "09:00",
            endTime: "12:00",
            services: [{ name: "", serviceRole: "", unit: "service", qty: 1 }],
          },
        ],
      },
    ],
  },
];

let draftUidCounter = 1;
export function nextDraftUid(prefix = "ms"): string {
  draftUidCounter = (draftUidCounter + 1) % 1_000_000;
  return `${prefix}-${Date.now().toString(36)}-${draftUidCounter}`;
}

export function cleanStringArray(raw: unknown, max = 30, itemMax = 100): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of raw) {
    const clean = String(val ?? "").trim().slice(0, itemMax);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

export function hasSessionMetadata(item: Partial<MultiSessionQuoteItem> | null | undefined): boolean {
  if (!item) return false;
  return Boolean(
    (typeof item.day_number === "number" && item.day_number > 0) ||
      (item.day_label && item.day_label.trim()) ||
      (item.session_name && item.session_name.trim()),
  );
}

export function isMultiSessionQuote(items: unknown): boolean {
  if (!Array.isArray(items)) return false;
  return items.some((it) => hasSessionMetadata(it as Partial<MultiSessionQuoteItem>));
}

export function createDraftDaysFromBlueprint(
  blueprintId: string,
  startDate?: string,
): MultiSessionDraftDay[] {
  const bp =
    MULTI_SESSION_BLUEPRINTS.find((b) => b.id === blueprintId) ??
    MULTI_SESSION_BLUEPRINTS[MULTI_SESSION_BLUEPRINTS.length - 1]!;
  const startMs = startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? Date.parse(`${startDate}T00:00:00Z`) : NaN;
  return bp.days.map((d, dIdx) => {
    const dayDate = Number.isFinite(startMs)
      ? new Date(startMs + dIdx * 86_400_000).toISOString().slice(0, 10)
      : "";
    return {
      id: nextDraftUid("day"),
      dayNumber: dIdx + 1,
      dayLabel: d.dayLabel,
      dayDate,
      location: "",
      sessions: d.sessions.map((s) => ({
        id: nextDraftUid("ses"),
        sessionName: s.sessionName,
        sessionType: s.sessionType,
        startTime: s.startTime,
        endTime: s.endTime,
        location: "",
        notes: "",
        lines: s.services.map((svc) => ({
          id: nextDraftUid("ln"),
          name: svc.name,
          serviceRole: svc.serviceRole,
          description: "",
          qty: String(svc.qty),
          unit: svc.unit,
          price: "",
          estimatedCost: "",
          tax: "18",
          productId: null,
          assignedStaffIds: [],
          assignedStaffNames: [],
          resources: [],
        })),
      })),
    };
  });
}

export function draftDaysFromSavedItems(savedItems: readonly MultiSessionQuoteItem[]): MultiSessionDraftDay[] {
  const dayMap = new Map<string, MultiSessionDraftDay>();
  let fallbackDayNo = 1;

  for (const it of savedItems) {
    const dayNo = typeof it.day_number === "number" && it.day_number > 0 ? Math.floor(it.day_number) : fallbackDayNo;
    const dayLabel = (it.day_label ?? "").trim() || `Day ${dayNo}`;
    const dayDate = (it.day_date ?? "").trim();
    const endDate = (it.day_end_date ?? "").trim();
    const dayKey = `${dayNo}::${dayLabel.toLowerCase()}::${dayDate}::${endDate}`;
    let day = dayMap.get(dayKey);
    if (!day) {
      day = {
        id: nextDraftUid("day"),
        dayNumber: dayNo,
        dayLabel,
        dayDate,
        ...(endDate ? { endDate } : {}),
        location: (it.location ?? "").trim(),
        sessions: [],
      };
      dayMap.set(dayKey, day);
    }

    const sesName = (it.session_name ?? "").trim() || "Session 1";
    const sesDate = (it.session_date ?? "").trim();
    const startTime = (it.start_time ?? "").trim();
    const endTime = (it.end_time ?? "").trim();
    const sesLoc = (it.location ?? "").trim();
    let ses = day.sessions.find(
      (s) =>
        s.sessionName.toLowerCase() === sesName.toLowerCase() &&
        (s.sessionDate ?? "") === sesDate &&
        s.startTime === startTime &&
        s.endTime === endTime,
    );
    if (!ses) {
      ses = {
        id: nextDraftUid("ses"),
        sessionName: sesName,
        sessionType: (it.session_type ?? "").trim(),
        ...(sesDate ? { sessionDate: sesDate } : {}),
        startTime,
        endTime,
        location: sesLoc,
        notes: "",
        lines: [],
      };
      day.sessions.push(ses);
    }

    ses.lines.push({
      id: nextDraftUid("ln"),
      name: it.name,
      ...(it.item_type ? { itemType: it.item_type } : {}),
      serviceRole: (it.service_role ?? "").trim(),
      description: it.description ?? "",
      qty: String(it.qty ?? 1),
      unit: it.unit ?? "",
      price: String(it.price ?? 0),
      estimatedCost: it.estimated_cost != null ? String(it.estimated_cost) : "",
      tax: String(it.tax ?? 0),
      productId: it.product_id ?? null,
      assignedStaffIds: cleanStringArray(it.assigned_staff_ids, 20, 64),
      assignedStaffNames: cleanStringArray(it.assigned_staff_names, 20, 80),
      resources: cleanStringArray(it.resources, 20, 80),
    });
    if (!it.day_number && day.sessions.length > 1) {
      fallbackDayNo = dayNo;
    }
  }

  return [...dayMap.values()].sort((a, b) => a.dayNumber - b.dayNumber);
}

/** Groups saved quotation items by Day -> Session, computing financial totals + cost margin + assignments. */
export function groupQuoteItemsBySession(rawItems: unknown): MultiSessionQuoteAnalysis {
  const items = Array.isArray(rawItems) ? (rawItems as MultiSessionQuoteItem[]) : [];
  const dayMap = new Map<string, DayGroupSummary>();
  const ungroupedItems: MultiSessionQuoteItem[] = [];
  const allStaffIds = new Set<string>();
  const allStaffNames = new Set<string>();
  const allResources = new Set<string>();

  let clientSubtotal = 0;
  let taxTotal = 0;
  let estimatedCostTotal = 0;

  for (const it of items) {
    if (!it || typeof it !== "object" || !String(it.name ?? "").trim()) continue;
    const qty = Number.isFinite(Number(it.qty)) ? Math.max(0, Number(it.qty)) : 0;
    const price = Number.isFinite(Number(it.price)) ? Math.max(0, Number(it.price)) : 0;
    const taxRate = Number.isFinite(Number(it.tax)) ? Math.max(0, Number(it.tax)) : 0;
    const estUnit = Number.isFinite(Number(it.estimated_cost)) ? Math.max(0, Number(it.estimated_cost)) : 0;

    const lineSubtotal = roundMoney(qty * price);
    const lineTax = roundMoney((lineSubtotal * taxRate) / 100);
    const lineCost = roundMoney(qty * estUnit);

    clientSubtotal = roundMoney(clientSubtotal + lineSubtotal);
    taxTotal = roundMoney(taxTotal + lineTax);
    estimatedCostTotal = roundMoney(estimatedCostTotal + lineCost);

    const staffIds = cleanStringArray(it.assigned_staff_ids, 20, 64);
    const staffNames = cleanStringArray(it.assigned_staff_names, 20, 80);
    const resources = cleanStringArray(it.resources, 20, 80);
    for (const id of staffIds) allStaffIds.add(id);
    for (const name of staffNames) allStaffNames.add(name);
    for (const res of resources) allResources.add(res);

    if (!hasSessionMetadata(it)) {
      ungroupedItems.push(it);
      continue;
    }

    const dayNo = typeof it.day_number === "number" && it.day_number > 0 ? Math.floor(it.day_number) : 1;
    const dayLabel = String(it.day_label ?? "").trim() || `Day ${dayNo}`;
    const dayDate = String(it.day_date ?? "").trim();
    const dayEndDate = String(it.day_end_date ?? "").trim();
    const dayKey = `${dayNo}::${dayLabel.toLowerCase()}::${dayDate}::${dayEndDate}`;
    let day = dayMap.get(dayKey);
    if (!day) {
      day = {
        dayNumber: dayNo,
        dayLabel,
        dayDate,
        ...(dayEndDate ? { endDate: dayEndDate } : {}),
        location: String(it.location ?? "").trim(),
        sessions: [],
        clientSubtotal: 0,
        taxTotal: 0,
        estimatedCostTotal: 0,
      };
      dayMap.set(dayKey, day);
    }

    const sessionName = String(it.session_name ?? "").trim() || "Session";
    const sessionDate = String(it.session_date ?? "").trim();
    const startTime = String(it.start_time ?? "").trim();
    const endTime = String(it.end_time ?? "").trim();
    const sessionKey = `${dayKey}::${sessionName.toLowerCase()}::${sessionDate}::${startTime}::${endTime}`;
    let ses = day.sessions.find((s) => s.sessionKey === sessionKey);
    if (!ses) {
      ses = {
        sessionKey,
        sessionName,
        sessionType: String(it.session_type ?? "").trim(),
        ...(sessionDate ? { sessionDate } : {}),
        startTime,
        endTime,
        location: String(it.location ?? "").trim(),
        items: [],
        clientSubtotal: 0,
        taxTotal: 0,
        estimatedCostTotal: 0,
        staffIds: [],
        staffNames: [],
        resources: [],
      };
      day.sessions.push(ses);
    }

    ses.items.push(it);
    ses.clientSubtotal = roundMoney(ses.clientSubtotal + lineSubtotal);
    ses.taxTotal = roundMoney(ses.taxTotal + lineTax);
    ses.estimatedCostTotal = roundMoney(ses.estimatedCostTotal + lineCost);
    for (const id of staffIds) if (!ses.staffIds.includes(id)) ses.staffIds.push(id);
    for (const name of staffNames) if (!ses.staffNames.includes(name)) ses.staffNames.push(name);
    for (const res of resources) if (!ses.resources.includes(res)) ses.resources.push(res);

    day.clientSubtotal = roundMoney(day.clientSubtotal + lineSubtotal);
    day.taxTotal = roundMoney(day.taxTotal + lineTax);
    day.estimatedCostTotal = roundMoney(day.estimatedCostTotal + lineCost);
  }

  const days = [...dayMap.values()].sort((a, b) => a.dayNumber - b.dayNumber);
  const totalSessions = days.reduce((sum, d) => sum + d.sessions.length, 0);
  const projectedMargin = roundMoney(clientSubtotal - estimatedCostTotal);
  const projectedMarginPct =
    clientSubtotal > 0 ? Math.round((projectedMargin / clientSubtotal) * 1000) / 10 : 0;

  return {
    isMultiSession: days.length > 0,
    days,
    ungroupedItems,
    clientSubtotal,
    taxTotal,
    estimatedCostTotal,
    projectedMargin,
    projectedMarginPct,
    totalDays: days.length,
    totalSessions,
    allStaffIds: [...allStaffIds],
    allStaffNames: [...allStaffNames],
    allResources: [...allResources],
  };
}

/** Strips internal-only estimation fields before sending quote items to customer-facing pages. */
export function sanitizePublicQuoteItems(items: readonly MultiSessionQuoteItem[]): MultiSessionQuoteItem[] {
  return items.map((it) => {
    const out: MultiSessionQuoteItem = {
      name: it.name,
      qty: it.qty,
      price: it.price,
      tax: it.tax,
      ...(it.description ? { description: it.description } : {}),
      ...(it.unit ? { unit: it.unit } : {}),
      ...(typeof it.day_number === "number" ? { day_number: it.day_number } : {}),
      ...(it.day_label ? { day_label: it.day_label } : {}),
      ...(it.day_date ? { day_date: it.day_date } : {}),
      ...(it.day_end_date ? { day_end_date: it.day_end_date } : {}),
      ...(it.session_name ? { session_name: it.session_name } : {}),
      ...(it.session_type ? { session_type: it.session_type } : {}),
      ...(it.session_date ? { session_date: it.session_date } : {}),
      ...(it.start_time ? { start_time: it.start_time } : {}),
      ...(it.end_time ? { end_time: it.end_time } : {}),
      ...(it.location ? { location: it.location } : {}),
      ...(it.service_role ? { service_role: it.service_role } : {}),
      ...(it.item_type ? { item_type: it.item_type } : {}),
    };
    return out;
  });
}

const MS_MAX_QTY = 100_000;
const MS_MAX_PRICE = 1e10;

/** Validates multi-day draft rows and returns a readable error or null when valid. */
export function validateMultiSessionDays(days: readonly MultiSessionDraftDay[]): string | null {
  let count = 0;
  for (let dIdx = 0; dIdx < days.length; dIdx++) {
    const day = days[dIdx]!;
    const dayLabel = day.dayLabel.trim() || `Day ${dIdx + 1}`;
    const startD = (day.dayDate ?? "").trim();
    const endD = (day.endDate ?? "").trim();
    if (
      startD &&
      endD &&
      /^\d{4}-\d{2}-\d{2}$/.test(startD) &&
      /^\d{4}-\d{2}-\d{2}$/.test(endD) &&
      endD < startD
    ) {
      return `${dayLabel}: End date cannot be earlier than start date.`;
    }
    for (const ses of day.sessions) {
      const sesLabel = ses.sessionName.trim() || "Session";
      for (const line of ses.lines) {
        if (!line.name.trim()) continue;
        count += 1;
        const qty = parseStrictDecimal(line.qty);
        if (qty === null || qty <= 0 || qty > MS_MAX_QTY) {
          return `${dayLabel} · ${sesLabel} · "${line.name.trim()}": enter a valid quantity > 0.`;
        }
        const price = line.price.trim() === "" ? 0 : parseStrictDecimal(line.price);
        if (price === null || price < 0 || price >= MS_MAX_PRICE) {
          return `${dayLabel} · ${sesLabel} · "${line.name.trim()}": enter a valid non-negative price.`;
        }
        const est = line.estimatedCost.trim() === "" ? 0 : parseStrictDecimal(line.estimatedCost);
        if (est === null || est < 0 || est >= MS_MAX_PRICE) {
          return `${dayLabel} · ${sesLabel} · "${line.name.trim()}": estimated cost must be a valid non-negative number.`;
        }
        const tax = line.tax.trim() === "" ? 0 : parseStrictDecimal(line.tax);
        if (tax === null || tax < 0 || tax > 100) {
          return `${dayLabel} · ${sesLabel} · "${line.name.trim()}": tax % must be between 0 and 100.`;
        }
      }
    }
  }
  if (count === 0) return "Add at least one deliverable or service line to a session.";
  return null;
}

/** Converts grouped multi-day draft rows into flat items compatible with PostgreSQL `quotations_calc`. */
export function flattenDraftDaysToSavedItems(
  days: readonly MultiSessionDraftDay[],
  opts?: { teamNameById?: ReadonlyMap<string, string> },
): MultiSessionQuoteItem[] {
  const out: MultiSessionQuoteItem[] = [];
  for (let dIdx = 0; dIdx < days.length; dIdx++) {
    const day = days[dIdx]!;
    const dayNumber = dIdx + 1;
    const dayLabel = (day.dayLabel.trim() || `Day ${dayNumber}`).slice(0, 100);
    const dayDate = day.dayDate.trim().slice(0, 20);
    const dayEndDate = (day.endDate ?? "").trim().slice(0, 20);
    const dayLocation = day.location.trim().slice(0, 160);

    for (const ses of day.sessions) {
      const sessionName = (ses.sessionName.trim() || "Session").slice(0, 120);
      const sessionType = ses.sessionType.trim().slice(0, 80);
      const sessionDate = (ses.sessionDate ?? "").trim().slice(0, 20);
      const startTime = ses.startTime.trim().slice(0, 16);
      const endTime = ses.endTime.trim().slice(0, 16);
      const sessionLocation = (ses.location.trim() || dayLocation).slice(0, 160);

      for (const line of ses.lines) {
        const cleanName = line.name.trim().slice(0, 160);
        if (!cleanName) continue;
        const qty = parseStrictDecimal(line.qty) ?? 1;
        const price = (line.price.trim() === "" ? 0 : parseStrictDecimal(line.price)) ?? 0;
        const tax = (line.tax.trim() === "" ? 0 : parseStrictDecimal(line.tax)) ?? 0;
        const estCost = line.estimatedCost.trim() === "" ? undefined : (parseStrictDecimal(line.estimatedCost) ?? 0);

        const resolvedNames = cleanStringArray(
          line.assignedStaffIds.map((id, i) => opts?.teamNameById?.get(id) || line.assignedStaffNames[i] || ""),
          20,
          80,
        );
        const fallbackNames =
          resolvedNames.length > 0 ? resolvedNames : cleanStringArray(line.assignedStaffNames, 20, 80);

        out.push({
          name: cleanName,
          description: line.description.trim().slice(0, 300),
          qty,
          price,
          tax,
          unit: line.unit.trim().slice(0, 20),
          product_id: line.productId,
          ...(line.itemType && line.itemType !== "service" ? { item_type: line.itemType } : {}),
          day_number: dayNumber,
          day_label: dayLabel,
          ...(dayDate ? { day_date: dayDate } : {}),
          ...(dayEndDate ? { day_end_date: dayEndDate } : {}),
          session_name: sessionName,
          ...(sessionType ? { session_type: sessionType } : {}),
          ...(sessionDate ? { session_date: sessionDate } : {}),
          ...(startTime ? { start_time: startTime } : {}),
          ...(endTime ? { end_time: endTime } : {}),
          ...(sessionLocation ? { location: sessionLocation } : {}),
          ...(line.serviceRole.trim() ? { service_role: line.serviceRole.trim().slice(0, 80) } : {}),
          ...(estCost !== undefined ? { estimated_cost: estCost } : {}),
          ...(line.assignedStaffIds.length > 0 ? { assigned_staff_ids: [...line.assignedStaffIds] } : {}),
          ...(fallbackNames.length > 0 ? { assigned_staff_names: fallbackNames } : {}),
          ...(line.resources.length > 0 ? { resources: [...line.resources] } : {}),
        });
      }
    }
  }
  return out;
}

export type DerivedProjectDay = {
  day_number: number;
  day_date: string | null;
  day_end_date?: string | null;
  label: string;
  location: string;
};

export type SessionLineItem = {
  name: string;
  description?: string;
  qty: number;
  unit?: string;
  price: number;
  estimated_cost?: number;
  item_type?: "service" | "product" | "package";
  product_id?: string | null;
  service_role?: string;
};

export type DerivedProjectSession = {
  day_number: number;
  session_number: number;
  session_name: string;
  session_type: string;
  start_time: string | null;
  end_time: string | null;
  location: string;
  budget: number;
  estimated_cost: number;
  categories: string[];
  assigned_staff: string[];
  assigned_resources: string[];
  deliverables: string[];
  day_date: string | null;
  category_teams: CategoryTeamAssignment[];
  line_items: SessionLineItem[];
};

const UUID_LIKE_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeCategoryTeams(raw: unknown): CategoryTeamAssignment[] {
  if (!Array.isArray(raw)) return [];
  const byCategory = new Map<string, CategoryTeamAssignment>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const rec = entry as Record<string, unknown>;
    const cat = String(rec["category"] ?? rec["role"] ?? "").trim().slice(0, 80);
    if (!cat) continue;
    const idsRaw = Array.isArray(rec["staffIds"])
      ? rec["staffIds"]
      : Array.isArray(rec["staff_ids"])
        ? rec["staff_ids"]
        : [];
    const namesRaw = Array.isArray(rec["staffNames"])
      ? rec["staffNames"]
      : Array.isArray(rec["staff_names"])
        ? rec["staff_names"]
        : [];
    const existing = byCategory.get(cat.toLowerCase()) ?? {
      category: cat,
      staffIds: [],
      staffNames: [],
    };
    for (const id of idsRaw) {
      const cleanId = String(id ?? "").trim().slice(0, 80);
      if (cleanId && !existing.staffIds.includes(cleanId)) {
        existing.staffIds.push(cleanId);
      }
    }
    for (const nm of namesRaw) {
      const cleanNm = String(nm ?? "").trim().slice(0, 80);
      if (cleanNm && !existing.staffNames.includes(cleanNm)) {
        existing.staffNames.push(cleanNm);
      }
    }
    byCategory.set(cat.toLowerCase(), existing);
  }
  return [...byCategory.values()];
}

export function mergeCategoryTeamsIntoSessionFields(opts: {
  categoryTeams?: readonly CategoryTeamAssignment[] | undefined;
  categories?: readonly string[] | undefined;
  assignedStaff?: readonly string[] | undefined;
  extraStaff?: readonly string[] | undefined;
}): {
  categories: string[];
  assignedStaff: string[];
  categoryTeams: CategoryTeamAssignment[];
} {
  const cleanTeams = normalizeCategoryTeams(opts.categoryTeams ?? []);
  const catList: string[] = [];
  const seenCats = new Set<string>();
  const pushCat = (raw: string) => {
    const clean = raw.trim().slice(0, 80);
    const key = clean.toLowerCase();
    if (!clean || seenCats.has(key) || catList.length >= 30) return;
    seenCats.add(key);
    catList.push(clean);
  };

  for (const row of cleanTeams) pushCat(row.category);
  for (const c of opts.categories ?? []) pushCat(String(c ?? ""));

  const staffList: string[] = [];
  const seenStaff = new Set<string>();
  const pushStaff = (raw: string) => {
    const clean = raw.trim().slice(0, 80);
    const key = clean.toLowerCase();
    if (!clean || seenStaff.has(key) || staffList.length >= 40) return;
    seenStaff.add(key);
    staffList.push(clean);
  };

  for (const row of cleanTeams) {
    for (const id of row.staffIds) pushStaff(id);
    if (row.staffIds.length === 0) {
      for (const nm of row.staffNames) pushStaff(nm);
    } else {
      for (const nm of row.staffNames) {
        if (!UUID_LIKE_RE.test(nm) && !staffList.some((x) => x.toLowerCase() === nm.toLowerCase())) {
          // Keep UUID tokens as canonical IDs, and retain any external non-staff crew names.
          if (!row.staffIds.some((id) => UUID_LIKE_RE.test(id))) pushStaff(nm);
        }
      }
    }
  }
  for (const s of opts.assignedStaff ?? []) pushStaff(String(s ?? ""));
  for (const s of opts.extraStaff ?? []) pushStaff(String(s ?? ""));

  return {
    categories: catList,
    assignedStaff: staffList,
    categoryTeams: cleanTeams,
  };
}

export function extractSessionCategoryTeams(session: {
  categories?: unknown;
  assigned_staff?: unknown;
  custom_values?: unknown;
}): CategoryTeamAssignment[] {
  const cv =
    session.custom_values && typeof session.custom_values === "object" && !Array.isArray(session.custom_values)
      ? (session.custom_values as Record<string, unknown>)
      : null;
  const fromCustom = normalizeCategoryTeams(cv?.["category_teams"]);
  if (fromCustom.length > 0) return fromCustom;

  const cats = Array.isArray(session.categories)
    ? session.categories.map((c) => String(c ?? "").trim()).filter(Boolean)
    : [];
  const staff = Array.isArray(session.assigned_staff)
    ? session.assigned_staff.map((s) => String(s ?? "").trim()).filter(Boolean)
    : [];
  if (cats.length === 0) return [];
  return cats.map((category) => ({
    category,
    staffIds: staff.filter((s) => UUID_LIKE_RE.test(s)),
    staffNames: staff.filter((s) => !UUID_LIKE_RE.test(s)),
  }));
}

export function aggregateProjectTeamFromSessions(
  sessions: readonly {
    assigned_staff?: unknown;
    categories?: unknown;
    custom_values?: unknown;
  }[],
  existingCustom?: unknown,
): { teamIds: string[]; teamNames: string[]; categoryTeams: CategoryTeamAssignment[] } {
  const existingObj =
    existingCustom && typeof existingCustom === "object" && !Array.isArray(existingCustom)
      ? (existingCustom as Record<string, unknown>)
      : {};
  const existingCategoryTeams = normalizeCategoryTeams(existingObj["category_teams"]);
  const allRows: CategoryTeamAssignment[] = [...existingCategoryTeams];

  const teamIdSet = new Set<string>(
    Array.isArray(existingObj["team_ids"])
      ? existingObj["team_ids"].map((x) => String(x ?? "").trim()).filter((x) => UUID_LIKE_RE.test(x))
      : [],
  );
  const teamNameSet = new Set<string>(
    Array.isArray(existingObj["team_names"])
      ? existingObj["team_names"].map((x) => String(x ?? "").trim()).filter(Boolean)
      : [],
  );

  for (const s of sessions) {
    const sesTeams = extractSessionCategoryTeams(s);
    allRows.push(...sesTeams);
    if (Array.isArray(s.assigned_staff)) {
      for (const raw of s.assigned_staff) {
        const clean = String(raw ?? "").trim();
        if (!clean) continue;
        if (UUID_LIKE_RE.test(clean)) teamIdSet.add(clean);
        else teamNameSet.add(clean);
      }
    }
  }

  const mergedTeams = normalizeCategoryTeams(allRows);
  for (const row of mergedTeams) {
    for (const id of row.staffIds) {
      if (UUID_LIKE_RE.test(id)) teamIdSet.add(id);
    }
    for (const nm of row.staffNames) {
      if (nm.trim()) teamNameSet.add(nm.trim());
    }
  }

  return {
    teamIds: [...teamIdSet],
    teamNames: [...teamNameSet],
    categoryTeams: mergedTeams,
  };
}

/** Converts multi-day quotation items into universal_project_days & universal_project_sessions payloads. */
export function buildProjectScheduleFromQuote(rawItems: unknown): {
  days: DerivedProjectDay[];
  sessions: DerivedProjectSession[];
  startDate: string | null;
  dueDate: string | null;
  totalBudget: number;
  teamIds: string[];
  teamNames: string[];
  projectCategoryTeams: CategoryTeamAssignment[];
} {
  const analysis = groupQuoteItemsBySession(rawItems);
  const days: DerivedProjectDay[] = [];
  const sessions: DerivedProjectSession[] = [];
  let sessionCounter = 1;
  const dates: string[] = [];

  for (const day of analysis.days) {
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(day.dayDate) ? day.dayDate : null;
    const cleanEndDate =
      day.endDate && /^\d{4}-\d{2}-\d{2}$/.test(day.endDate) ? day.endDate : null;
    if (cleanDate) dates.push(cleanDate);
    if (cleanEndDate) dates.push(cleanEndDate);
    days.push({
      day_number: day.dayNumber,
      day_date: cleanDate,
      ...(cleanEndDate ? { day_end_date: cleanEndDate } : {}),
      label: day.dayLabel.slice(0, 120),
      location: day.location.slice(0, 200),
    });

    for (const ses of day.sessions) {
      const sesCustomDate =
        ses.sessionDate && /^\d{4}-\d{2}-\d{2}$/.test(ses.sessionDate)
          ? ses.sessionDate
          : cleanDate;
      if (sesCustomDate) dates.push(sesCustomDate);
      const catTeamRows: CategoryTeamAssignment[] = [];
      const lineItems: SessionLineItem[] = [];
      for (const it of ses.items) {
        lineItems.push({
          name: it.name,
          ...(it.description ? { description: it.description } : {}),
          qty: Number(it.qty ?? 1),
          ...(it.unit ? { unit: it.unit } : {}),
          price: Number(it.price ?? 0),
          ...(it.estimated_cost != null ? { estimated_cost: Number(it.estimated_cost) } : {}),
          ...(it.item_type ? { item_type: it.item_type } : {}),
          ...(it.product_id ? { product_id: it.product_id } : {}),
          ...(it.service_role ? { service_role: it.service_role } : {}),
        });
        const category = (it.service_role || ses.sessionType || it.name).trim();
        if (!category) continue;
        catTeamRows.push({
          category,
          staffIds: [...(it.assigned_staff_ids ?? [])],
          staffNames: [...(it.assigned_staff_names ?? [])],
        });
      }
      const mergedSession = mergeCategoryTeamsIntoSessionFields({
        categoryTeams: catTeamRows,
        categories: ses.items.map((it) => (it.service_role || ses.sessionType || it.name).trim()),
        assignedStaff: ses.staffIds.length > 0 ? ses.staffIds : ses.staffNames,
      });
      const deliverables = cleanStringArray(
        ses.items.map((it) => (it.qty > 1 ? `${it.qty}× ${it.name}` : it.name)),
        30,
        120,
      );

      sessions.push({
        day_number: day.dayNumber,
        session_number: sessionCounter++,
        session_name: `${day.dayLabel}: ${ses.sessionName}`.slice(0, 160),
        session_type: (ses.sessionType || mergedSession.categories[0] || "Session").slice(0, 80),
        start_time: ses.startTime || null,
        end_time: ses.endTime || null,
        location: (ses.location || day.location).slice(0, 200),
        budget: ses.clientSubtotal,
        estimated_cost: ses.estimatedCostTotal,
        categories: mergedSession.categories,
        assigned_staff: mergedSession.assignedStaff.slice(0, 30),
        assigned_resources: ses.resources.slice(0, 30),
        deliverables,
        day_date: sesCustomDate,
        category_teams: mergedSession.categoryTeams,
        line_items: lineItems,
      });
    }
  }

  dates.sort();
  const projectAgg = aggregateProjectTeamFromSessions(
    sessions.map((s) => ({
      assigned_staff: s.assigned_staff,
      categories: s.categories,
      custom_values: { category_teams: s.category_teams },
    })),
  );
  return {
    days,
    sessions,
    startDate: dates[0] ?? null,
    dueDate: dates[dates.length - 1] ?? null,
    totalBudget: analysis.clientSubtotal,
    teamIds: projectAgg.teamIds,
    teamNames: projectAgg.teamNames,
    projectCategoryTeams: projectAgg.categoryTeams,
  };
}

/** Concise digest used by CRM intelligence, AI Studio Chat, and Print/Quote views. */
export function formatQuoteScheduleDigest(rawItems: unknown): string {
  const analysis = groupQuoteItemsBySession(rawItems);
  if (!analysis.isMultiSession) {
    const arr = Array.isArray(rawItems) ? (rawItems as { name?: string; qty?: number }[]) : [];
    return arr
      .filter((x) => x.name?.trim())
      .slice(0, 8)
      .map((x) => `${Number(x.qty ?? 1)}× ${x.name!.trim()}`)
      .join(", ");
  }
  const dayParts = analysis.days.slice(0, 5).map((d) => {
    const sesList = d.sessions
      .slice(0, 4)
      .map((s) => {
        const items = s.items.map((it) => `${it.qty}× ${it.name}`).join(" + ");
        const timeStr = s.startTime ? ` ${s.startTime}${s.endTime ? `-${s.endTime}` : ""}` : "";
        return `${s.sessionName}${timeStr}${items ? ` [${items}]` : ""}`;
      })
      .join("; ");
    return `${d.dayLabel}${d.dayDate ? ` (${d.dayDate})` : ""}: ${sesList}`;
  });
  return `${analysis.totalDays} day(s), ${analysis.totalSessions} session(s) — ${dayParts.join(" | ")}`;
}

/** Extracts ordered / booked services & session tags for post-quote or post-project customer review auto-selection. */
export function extractSessionReviewItems(input: {
  quoteItems?: unknown;
  projectSessions?: readonly {
    session_name?: string | null;
    session_type?: string | null;
    categories?: readonly (string | null)[] | null;
    deliverables?: readonly (string | null)[] | null;
  }[];
  shootTitle?: string | null;
  shootCategory?: string | null;
  shootDeliverables?: string | null;
  crewRoles?: readonly (string | null)[];
}): { name: string; qty: number; category?: string }[] {
  const seen = new Set<string>();
  const out: { name: string; qty: number; category?: string }[] = [];
  const pushItem = (rawName: string, qty = 1, category?: string) => {
    const clean = rawName.trim().slice(0, 100);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key) || out.length >= 20) return;
    seen.add(key);
    out.push({
      name: clean,
      qty: Math.max(1, Math.round(qty) || 1),
      ...(category?.trim() ? { category: category.trim().slice(0, 80) } : {}),
    });
  };

  if (Array.isArray(input.quoteItems)) {
    for (const raw of input.quoteItems as Partial<MultiSessionQuoteItem>[]) {
      if (!raw || typeof raw !== "object") continue;
      const itemName = String(raw.name ?? raw.service_role ?? "").trim();
      const cat = String(raw.session_name || raw.day_label || raw.service_role || "").trim();
      if (itemName) pushItem(itemName, Number(raw.qty ?? 1) || 1, cat);
    }
  }

  for (const s of input.projectSessions ?? []) {
    const sesName = String(s.session_name ?? "").trim();
    const sesType = String(s.session_type ?? "").trim();
    for (const deliv of s.deliverables ?? []) {
      const clean = String(deliv ?? "").replace(/^\d+\s*[×x]\s*/i, "").trim();
      if (clean) pushItem(clean, 1, sesType || sesName);
    }
    for (const cat of s.categories ?? []) {
      if (cat?.trim()) pushItem(cat.trim(), 1, sesName);
    }
    if ((s.deliverables ?? []).length === 0 && (s.categories ?? []).length === 0 && sesName) {
      pushItem(sesName, 1, sesType);
    }
  }

  if (input.shootTitle?.trim()) {
    pushItem(input.shootTitle.trim(), 1, input.shootCategory ?? undefined);
  }
  for (const role of input.crewRoles ?? []) {
    if (role?.trim()) pushItem(role.trim(), 1, input.shootCategory ?? "Shoot Coverage");
  }
  if (input.shootDeliverables?.trim()) {
    for (const part of input.shootDeliverables.split(/[,;\n·]+/)) {
      if (part.trim()) pushItem(part.trim(), 1, input.shootCategory ?? undefined);
    }
  }

  return out;
}
