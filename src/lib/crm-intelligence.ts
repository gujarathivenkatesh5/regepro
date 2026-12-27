// Deterministic CRM reasoning & diagnostics engine (zero AI tokens, 100% reproducible).
// Computes stage SLA health, engagement momentum, data completeness, vertical service matches,
// logical risks/contradictions, next-best-action, discovery questions, and placeholder checks.
import {
  detectRecipientKind,
  type RecordFacts,
} from "./crm-prompts";
import { quoteData } from "./review-safety";

const sanitizeInline = (s: string, max = 200) => quoteData(s, max).replace(/[\r\n]+/g, " ");

export type PriorityLevel = "urgent" | "high" | "medium" | "low";
export type SlaStatus = "on_track" | "due_soon" | "stalling" | "critical" | "closed";
export type Momentum = "rising" | "steady" | "silent" | "declining";
export type OutreachPhase =
  | "initial"
  | "followup"
  | "quote_followup"
  | "reengage"
  | "recovery"
  | "won_retention"
  | "do_not_contact";

export type MatchedService = {
  service: string;
  reason: string;
};

export type IntelligenceBrief = {
  recipientKind: "person" | "business" | "person_at_business";
  recipientLabel: string;
  detectedVertical: string;
  outreachPhase: OutreachPhase;
  outreachPhaseLabel: string;
  outreachPhaseRule: string;
  priority: PriorityLevel;
  priorityScore: number; // 0–100
  slaStatus: SlaStatus;
  slaLimitDays: number | null;
  momentum: Momentum;
  completenessPct: number;
  missingFields: string[];
  risks: string[];
  opportunities: string[];
  matchedServices: MatchedService[];
  nextBestAction: {
    action: string;
    channel: string;
    timing: string;
    recommendedStage: string | null;
    reasoning: string;
  };
  discoveryQuestions: string[];
};

function highValueThreshold(currency: string): number {
  const c = (currency || "").toUpperCase();
  if (c === "VND") return 25_000_000;
  if (c === "IDR") return 15_000_000;
  if (c === "CLP" || c === "KRW" || c === "COP" || c === "ARS" || c === "NGN") return 1_500_000;
  if (c === "JPY") return 250_000;
  if (
    c === "INR" || c === "PKR" || c === "LKR" || c === "NPR" || c === "BDT" ||
    c === "PHP" || c === "THB" || c === "TWD" || c === "ZAR" || c === "MXN" ||
    c === "TRY" || c === "EGP" || c === "KES"
  ) {
    return 50_000;
  }
  if (
    c === "AED" || c === "SAR" || c === "QAR" || c === "ILS" || c === "MYR" ||
    c === "BRL" || c === "PLN" || c === "SEK" || c === "NOK" || c === "DKK" ||
    c === "HKD" || c === "GHS"
  ) {
    return 10_000;
  }
  if (
    c === "USD" || c === "EUR" || c === "GBP" || c === "SGD" ||
    c === "AUD" || c === "CAD" || c === "NZD" || c === "CHF"
  ) {
    return 2_500;
  }
  if (c === "KWD" || c === "BHD" || c === "OMR") return 750;
  return 10_000;
}

function isRealCompletedActivity(a: RecordFacts["activities"][number]): boolean {
  return a.kind !== "note" && a.kind !== "system" && a.done !== false;
}

function effectiveLastActivityAt(f: RecordFacts): string | null {
  const realActs = f.activities.filter(isRealCompletedActivity);
  if (realActs.length === 0) {
    // Only trust precomputed lastActivityAt when the prompt timeline may have been truncated at 30 items.
    return f.activities.length >= 30 ? (f.lastActivityAt ?? null) : null;
  }
  let newestMs = -Infinity;
  let newestWhen: string | null = null;
  for (const a of realActs) {
    const ms = Date.parse(a.when);
    if (Number.isFinite(ms) && ms > newestMs) {
      newestMs = ms;
      newestWhen = a.when.slice(0, 10);
    }
  }
  if (!newestWhen) {
    return f.lastActivityAt ?? null;
  }
  if (f.lastActivityAt && Number.isFinite(Date.parse(f.lastActivityAt)) && f.lastActivityAt.slice(0, 10) === newestWhen) {
    return f.lastActivityAt;
  }
  return newestWhen;
}

/** Deterministically determines the exact contact phase so AI never writes "following up on our last chat" to a brand-new lead. */
export function resolveOutreachPhase(f: RecordFacts, nowMs = Date.now()): {
  phase: OutreachPhase;
  label: string;
  rule: string;
} {
  const stageKey = (f.stage ?? "").trim().toLowerCase();
  const isDoNotContact =
    f.status === "do_not_contact" ||
    f.existingCustomerStatus === "do_not_contact" ||
    (f.consent ?? "").toLowerCase() === "do not contact";
  if (isDoNotContact) {
    return {
      phase: "do_not_contact",
      label: "Do not contact",
      rule: "Contact opted out / Do Not Contact. Do NOT draft promotional outreach — note compliance hold only.",
    };
  }
  const avgRating = parseAvgRating(f.feedbackSummary);
  if (avgRating !== null && avgRating < 3.5) {
    return {
      phase: "recovery",
      label: "Service recovery",
      rule: `Average feedback is ${avgRating.toFixed(1)}/5. Focus strictly on calm apology, listening, and fixing their issue first — ZERO sales pitch or upsell.`,
    };
  }
  if (f.quotations.some((q) => q.status === "sent")) {
    return {
      phase: "quote_followup",
      label: "Quote follow-up",
      rule: "An active sent quotation is awaiting decision. Reference the real quotation cleanly and answer questions with zero fake urgency.",
    };
  }
  const hasPriorOutbound = f.activities.some(isRealCompletedActivity);
  const lastRealAt = effectiveLastActivityAt(f);
  const lastActDays =
    lastRealAt && Number.isFinite(Date.parse(lastRealAt))
      ? Math.max(0, Math.floor((nowMs - Date.parse(lastRealAt)) / 86_400_000))
      : null;
  if (
    f.kind === "lead" &&
    (f.existingCustomerStatus || f.linkedCustomerSummary) &&
    stageKey !== "won" &&
    stageKey !== "lost" &&
    (!hasPriorOutbound || (stageKey === "new" && !hasPriorOutbound))
  ) {
    return {
      phase: "won_retention",
      label: "Existing customer · new enquiry",
      rule: "Returning existing customer submitting a new enquiry. Greet warmly as someone who already knows them — NEVER pitch them like a cold stranger, and never say 'following up on our last chat' about this new enquiry.",
    };
  }
  if (stageKey === "won" || (f.kind === "customer" && f.status !== "inactive")) {
    if (!hasPriorOutbound && stageKey === "won") {
      return {
        phase: "won_retention",
        label: "Won · onboarding",
        rule: "Lead was just marked won. Warmly welcome them and confirm next onboarding steps — do NOT pitch them like a stranger.",
      };
    }
    if (lastActDays !== null && lastActDays >= 30) {
      return {
        phase: "reengage",
        label: "Re-engagement",
        rule: `Customer has had no recorded activity for ${lastActDays} days. Write a warm, zero-pressure check-in referencing real past history.`,
      };
    }
    return {
      phase: "won_retention",
      label: "Customer retention",
      rule: "Existing customer relationship. Speak warmly as someone who already knows them — focus on care, repeat value, or honest check-in.",
    };
  }
  if (stageKey === "lost" || f.status === "inactive") {
    return {
      phase: "reengage",
      label: "Gentle re-engagement",
      rule: `Previously closed/inactive${f.lostReason ? ` ("""${sanitizeInline(f.lostReason, 200)}""")` : ""}. Keep it light, respectful, and completely pressure-free.`,
    };
  }
  if (!hasPriorOutbound && lastActDays === null) {
    return {
      phase: "initial",
      label: "Initial contact",
      rule: "FIRST-TIME outreach (no completed call/message logged yet). Introduce who we are clearly and reference their enquiry if any — NEVER say 'following up on our last chat', 'as discussed earlier', or 'checking back in' as if you already spoke!",
    };
  }
  if (lastActDays !== null && lastActDays >= 14) {
    return {
      phase: "reengage",
      label: "Re-engagement",
      rule: `Quiet for ${lastActDays} days since last recorded activity. Acknowledge the pause politely and keep it zero-pressure.`,
    };
  }
  return {
    phase: "followup",
    label: "Active follow-up",
    rule: "Continuing an ongoing conversation with prior activity logged. Build naturally on the real latest activity without repeating a cold stranger intro.",
  };
}

const STAGE_SLA_DAYS: Record<string, number> = {
  new: 1,
  contacted: 3,
  qualified: 5,
  "follow-up": 4,
  follow_up: 4,
  proposal: 7,
  negotiation: 10,
};

const VERTICAL_PATTERNS: { vertical: string; re: RegExp; csRe?: RegExp; keywords: string[] }[] = [
  {
    vertical: "Pets, Veterinary & Agriculture",
    re: /\b(pet|pets|vet|veterinary|pet grooming|kennel|nursery|florist|plant nursery|indoor plants|potted plants|garden|landscaping|farm|farms|agro|agri|dairy|seed|fertilizer)\b/gi,
    keywords: ["appointment", "booking", "care", "review", "reminder", "whatsapp", "loyalty", "supply"],
  },
  {
    vertical: "Salon, Spa & Beauty",
    re: /\b(salon|saloon|spa|parlour|parlor|beauty|bridal makeup|bridal salon|makeup|hair|skin|grooming|nail|mehendi)\b/gi,
    keywords: ["review", "booking", "appointment", "loyalty", "stamp", "whatsapp", "qr", "crm", "followup", "offer"],
  },
  {
    vertical: "Healthcare, Clinic & Dental",
    re: /\b(clinic|dental|dentist|hospital|doctor|health|diagnostic|diagnostics|lab|pharmacy|pharma|medical|physio|eye|optical|dermatolog|pediatric|ayurved|homeopath)\b/gi,
    keywords: ["appointment", "booking", "review", "reminder", "queue", "crm", "follow", "patient", "whatsapp"],
  },
  {
    vertical: "Restaurant, Cafe & Food",
    re: /\b(restaurant|cafe|café|coffee|roastery|bakery|kitchen|bistro|catering|food|foods|sweets|dhaba|bar|pub|dining|pastry|cloud kitchen)\b/gi,
    keywords: ["menu", "order", "qr", "table", "review", "loyalty", "stamp", "booking", "reservation", "offer"],
  },
  {
    vertical: "Hotel & Hospitality",
    re: /\b(hotel|resort|lodge|inn|stay|homestay|villa|hospitality|banquet|guest|hostel)\b/gi,
    keywords: ["room", "booking", "reservation", "review", "qr", "housekeeping", "whatsapp", "loyalty"],
  },
  {
    vertical: "Jewellery, Fashion & Apparel",
    re: /\b(jewellers|jewellery|jewelry|goldsmith|bridal wear|boutique|fashion|apparel|garments|textiles|tailor|saree|clothing)\b/gi,
    keywords: ["viewing", "custom", "design", "loyalty", "voucher", "review", "whatsapp", "offer", "qr"],
  },
  {
    vertical: "Retail & E-Commerce",
    re: /\b(mart|supermarket|store|stores|shop|electronics|mobile store|mobile shop|mobile accessories|mobile phone shop|smartphone store|hardware|furniture|ecommerce|e-commerce|grocery|stationery|bookshop)\b/gi,
    keywords: ["loyalty", "voucher", "coupon", "review", "qr", "pos", "inventory", "stock", "whatsapp", "offer"],
  },
  {
    vertical: "Education, Coaching & Schools",
    re: /\b(school|college|academy|institute|coaching|classes|tuition|training|education|preschool|daycare|montessori|university)\b/gi,
    keywords: ["lead", "crm", "enquiry", "review", "whatsapp", "follow", "attendance", "campaign", "landing", "admission"],
  },
  {
    vertical: "Fitness, Sports & Performing Arts",
    re: /\b(gym|fitness|yoga|crossfit|pilates|zumba|wellness|dance|music|martial|swimming|sports|badminton|cricket)\b/gi,
    keywords: ["membership", "loyalty", "booking", "attendance", "review", "whatsapp", "reminder", "offer", "trial"],
  },
  {
    vertical: "Photography, Events & Weddings",
    re: /\b(photo|photography|videography|studio|events|event|wedding|weddings|decor|video|production|dj|planner|entertainment)\b/gi,
    keywords: ["shoot", "gallery", "quote", "quotation", "booking", "review", "portfolio", "crm", "landing"],
  },
  {
    vertical: "Automotive, Garages & Dealers",
    re: /\b(motors|auto|car|cars|bike|bikes|garage|workshop|dealership|service center|service centre|tyre|car wash|bike wash|auto wash|vehicle wash|pressure wash|detailing|mechanic)\b/gi,
    keywords: ["service", "repair", "invoice", "crm", "reminder", "review", "booking", "whatsapp", "loyalty"],
  },
  {
    vertical: "Real Estate, Construction & Interiors",
    re: /\b(realty|real estate|property|properties|builder|builders|construction|architect|architecture|interior|interiors|tile|cement|civil)\b/gi,
    keywords: ["lead", "crm", "quote", "quotation", "follow", "review", "landing", "site", "whatsapp"],
  },
  {
    vertical: "Home Services, Repairs & Utilities",
    re: /\b(plumbing|plumber|electrical|electrician|carpenter|handyman|ac repair|appliance|pest control|cleaning|housekeeping|painting|solar|telecom|broadband|isp)\b/gi,
    keywords: ["booking", "visit", "quote", "repair", "review", "whatsapp", "reminder", "crm", "follow"],
  },
  {
    vertical: "Legal, Accounting, CA & Tax",
    re: /\b(advocate|lawyer|law firm|legal|notary|compliance|chartered accountant|accountant|accounting|tax|audit|auditor|company secretary|ca firm|cs firm)\b/gi,
    csRe: /\b(?:C\.?A\.?|C\.?S\.?)(?=\s+(?:firm|office|advisors|associates|services|practice)\b|\s*$)/g,
    keywords: ["consultation", "document", "crm", "follow", "reminder", "review", "appointment", "whatsapp"],
  },
  {
    vertical: "Finance, Banking & Insurance",
    re: /\b(bank|banking|finance|financial|loan|loans|insurance|wealth|investment|mutual fund|credit|fintech|nbfc|capital advisors|capital markets|capital management|venture capital|working capital)\b/gi,
    keywords: ["consultation", "lead", "crm", "follow", "review", "whatsapp", "document", "reminder"],
  },
  {
    vertical: "Travel, Tours & Visa",
    re: /\b(travel|travels|tour|tours|tourism|visa|flight|flights|ticketing|holiday|holidays|trip|cab|taxi|rental|rentals)\b/gi,
    keywords: ["booking", "quote", "itinerary", "whatsapp", "review", "follow", "crm", "offer"],
  },
  {
    vertical: "Manufacturing, Wholesale & Logistics",
    re: /\b(manufacturing|factory|industrial|manufacturing plant|industrial plant|processing plant|chemical plant|power plant|wholesale|distributor|distribution|supplier|traders|trading|logistics|cargo|freight|courier|warehouse|packaging|printing|signage|chemical)\b/gi,
    keywords: ["quote", "quotation", "bulk", "order", "crm", "follow", "invoice", "dispatch", "whatsapp"],
  },
  {
    vertical: "Therapy, Counselling & Care Services",
    re: /\b(therapy|therapist|counseling|counselling|psycholog|mental health|nutrition|dietitian|elder care|childcare|babysit|home care)\b/gi,
    keywords: ["appointment", "consultation", "reminder", "review", "whatsapp", "follow", "care"],
  },
  {
    vertical: "Nonprofit, Community & Spiritual",
    re: /\b(ngo|nonprofit|charity|foundation|charitable trust|public trust|welfare trust|educational trust|nonprofit trust|community|temple|church|mosque|spiritual|astrolog|vastu|pandit|volunteer)\b/gi,
    keywords: ["event", "schedule", "booking", "whatsapp", "donation", "review", "community", "follow"],
  },
  {
    vertical: "Agency, IT, HR & B2B Services",
    re: /\b(agency|digital|marketing|solutions|technologies|tech|software|saas|consulting|consultancy|associates|staffing|recruitment|hr|security|enterprise|enterprises)\b/gi,
    keywords: ["crm", "ai", "automation", "analytics", "review", "seo", "landing", "lead", "report", "white", "agency"],
  },
];

function normalizeTokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .normalize("NFKC")
      .split(/[^\p{L}\p{N}\p{M}]+/u)
      .filter((w) => w.length >= 3),
  );
}

function countUniqueMatches(re: RegExp, text: string): number {
  const seen = new Set<string>();
  const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
  const matcher = new RegExp(re.source, flags);
  for (const m of text.matchAll(matcher)) {
    const token = (m[0] ?? "").trim().toLowerCase();
    if (token) seen.add(token);
  }
  return seen.size;
}

export function detectVertical(f: RecordFacts): { vertical: string; keywords: string[] } {
  // Weighted fields: category > company > interest > name > tags/custom/form > message/notes
  const fields: { text: string; weight: number }[] = [
    { text: f.category ?? "", weight: 6 },
    { text: f.company ?? "", weight: 5 },
    { text: f.interest ?? "", weight: 4 },
    { text: f.name ?? "", weight: 3 },
    { text: (f.tags ?? []).join(" "), weight: 2 },
    {
      text: [
        ...Object.values(f.formAnswers ?? {}),
        ...Object.values(f.customAttributes ?? {}),
      ].join(" "),
      weight: 1.5,
    },
    { text: f.message ?? "", weight: 1 },
    { text: f.notes ?? "", weight: 1 },
  ].filter((item) => item.text.trim().length > 0);

  let best: { vertical: string; keywords: string[] } | null = null;
  let bestScore = 0;
  let bestMaxWeight = 0;

  for (const entry of VERTICAL_PATTERNS) {
    let score = 0;
    let maxWeight = 0;
    for (const field of fields) {
      const hits =
        countUniqueMatches(entry.re, field.text) +
        (entry.csRe ? countUniqueMatches(entry.csRe, field.text) : 0);
      if (hits > 0) {
        score += hits * field.weight;
        if (field.weight > maxWeight) maxWeight = field.weight;
      }
    }
    if (score > bestScore || (score > 0 && score === bestScore && maxWeight > bestMaxWeight)) {
      bestScore = score;
      bestMaxWeight = maxWeight;
      best = { vertical: entry.vertical, keywords: entry.keywords };
    }
  }

  if (best) return best;
  return {
    vertical: f.category ? sanitizeInline(f.category, 120) : "General business",
    keywords: ["review", "crm", "lead", "whatsapp", "qr", "booking", "loyalty", "ai"],
  };
}

export function matchRelevantServices(
  services: string[],
  f: RecordFacts,
  verticalKeywords: string[],
): MatchedService[] {
  if (!services.length) return [];
  const contextText = [
    f.interest,
    f.message,
    f.notes,
    f.category,
    ...(f.tags ?? []),
    ...Object.values(f.formAnswers ?? {}),
    ...Object.values(f.customAttributes ?? {}),
  ]
    .filter(Boolean)
    .join(" ");
  const contextTokens = normalizeTokens(contextText);
  const verticalSet = new Set(verticalKeywords);

  const scored = services.map((service) => {
    const sTokens = [...normalizeTokens(service)];
    const directHits = sTokens.filter((t) => contextTokens.has(t));
    const verticalHits = sTokens.filter((t) => verticalSet.has(t));
    const score = directHits.length * 3 + verticalHits.length;
    const reason = directHits.length
      ? `Matches their note/interest (${directHits.slice(0, 2).join(", ")})`
      : verticalHits.length
        ? `Strong fit for their industry (${verticalHits.slice(0, 2).join(", ")})`
        : "Available offering";
    return { service, reason, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const strong = scored.filter((s) => s.score > 0).slice(0, 5);
  return (strong.length ? strong : scored.slice(0, 3)).map(({ service, reason }) => ({
    service,
    reason,
  }));
}

function parseAvgRating(feedbackSummary: string | undefined): number | null {
  if (!feedbackSummary) return null;
  const m = /avg\s+([\d.]+)\s*\/\s*5/i.exec(feedbackSummary);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) ? val : null;
}

/** Extracts unfinished template placeholders like `[add price]` or `[add demo link]` from a draft. */
export function extractDraftPlaceholders(text: string): string[] {
  const seen = new Set<string>();
  const re = /\[([^\[\]\n]{2,60})\]/g;
  for (const m of text.matchAll(re)) {
    const token = m[0].trim();
    if (/add|insert|your|link|price|date|time|name|phone|email|discount|offer|amount|url|schedule|slot|testimonial|deadline|rating/i.test(m[1] ?? "")) {
      seen.add(token);
    }
  }
  return [...seen].slice(0, 12);
}

/** Computes a complete, deterministic CRM intelligence brief before calling any AI model. */
export function computeIntelligenceBrief(f: RecordFacts, nowMs = Date.now()): IntelligenceBrief {
  const recipient = detectRecipientKind(f.name, f.company, f.entityType, f.contactPerson);
  const { vertical, keywords } = detectVertical(f);
  const stageKey = (f.stage ?? "").trim().toLowerCase();
  const isClosed = stageKey === "won" || stageKey === "lost";
  const isDoNotContact =
    f.status === "do_not_contact" ||
    f.existingCustomerStatus === "do_not_contact" ||
    (f.consent ?? "").toLowerCase() === "do not contact";

  // 1) Stage SLA status
  const slaLimitDays =
    f.kind === "lead" && !isClosed ? (STAGE_SLA_DAYS[stageKey] ?? 5) : null;
  let slaStatus: SlaStatus = isClosed ? "closed" : "on_track";
  if (slaLimitDays !== null && typeof f.daysInStage === "number") {
    if (f.daysInStage >= slaLimitDays * 3) slaStatus = "critical";
    else if (f.daysInStage > slaLimitDays) slaStatus = "stalling";
    else if (f.daysInStage >= Math.max(1, slaLimitDays - 1)) slaStatus = "due_soon";
  }

  // 2) Engagement momentum (real completed interactions only — ignores notes, system logs, and uncompleted tasks)
  const realActivities = f.activities.filter(isRealCompletedActivity);
  const lastRealAt = effectiveLastActivityAt(f);
  const lastActDays =
    lastRealAt && Number.isFinite(Date.parse(lastRealAt))
      ? Math.max(0, Math.floor((nowMs - Date.parse(lastRealAt)) / 86_400_000))
      : null;
  const avgRating = parseAvgRating(f.feedbackSummary);
  let momentum: Momentum = "steady";
  if (stageKey === "lost" || (avgRating !== null && avgRating < 3.5)) {
    momentum = "declining";
  } else if (
    (lastActDays !== null && lastActDays <= 3 && realActivities.length >= 2) ||
    f.quotations.some((q) => q.status === "accepted")
  ) {
    momentum = "rising";
  } else if (
    (lastActDays === null && (f.ageDays ?? 0) >= 3) ||
    (lastActDays !== null && lastActDays >= 10)
  ) {
    momentum = "silent";
  }

  // 3) Data completeness
  const checks: { label: string; ok: boolean }[] =
    f.kind === "lead"
      ? [
          { label: "Contact name", ok: Boolean(f.name.trim()) },
          { label: "Phone or email", ok: Boolean(f.contactChannels?.length) },
          ...(f.entityType === "individual"
            ? []
            : [{ label: "Company / business name", ok: Boolean(f.company?.trim() || recipient.kind === "business" || recipient.kind === "person_at_business") }]),
          { label: "Interest / need", ok: Boolean(f.interest?.trim() || f.message?.trim()) },
          { label: "Deal value", ok: Boolean(f.value && f.value > 0) },
          { label: "Expected close date", ok: Boolean(f.expectedClose) },
          { label: "Assigned owner", ok: Boolean(f.assignedStaff?.name) },
          { label: "Contact consent", ok: f.hasConsent === true },
          { label: "Preferred contact / time", ok: Boolean(f.preferredContact || f.preferredTime) },
          { label: "Scheduled follow-up / history", ok: f.activities.length > 0 || (f.openFollowUps ?? 0) > 0 },
        ]
      : [
          { label: "Customer name", ok: Boolean(f.name.trim()) },
          { label: "Phone or email", ok: Boolean(f.contactChannels?.length) },
          ...(f.entityType === "individual"
            ? []
            : [{ label: "Company / business name", ok: Boolean(f.company?.trim() || recipient.kind === "business" || recipient.kind === "person_at_business") }]),
          { label: "Category / industry", ok: Boolean(f.category?.trim()) },
          { label: "Address / location", ok: Boolean(f.address?.trim()) },
          { label: "Tags / segmentation", ok: Boolean(f.tags?.length) },
          { label: "Assigned owner", ok: Boolean(f.assignedStaff?.name) },
          { label: "Marketing consent", ok: f.hasConsent === true },
          { label: "Activity history", ok: f.activities.length > 0 },
        ];
  const completeCount = checks.filter((c) => c.ok).length;
  const completenessPct = Math.round((completeCount / checks.length) * 100);
  const missingFields = checks.filter((c) => !c.ok).map((c) => c.label);

  // 4) Logical risks & contradictions
  const risks: string[] = [];
  if (isDoNotContact) {
    risks.push("Marked Do Not Contact — do NOT send promotional outreach.");
  } else if (f.hasConsent === false) {
    risks.push("No contact consent recorded yet — use a polite permission-seeking intro draft and verify manually.");
  }
  if ((f.overdueFollowUps ?? 0) > 0) {
    risks.push(`${f.overdueFollowUps} overdue follow-up(s) need attention before adding new sequences.`);
  }
  if (slaStatus === "critical" && slaLimitDays !== null) {
    risks.push(`Stuck in """${sanitizeInline(f.stage ?? "", 80)}""" for ${f.daysInStage} days (SLA target: ${slaLimitDays}d).`);
  } else if (slaStatus === "stalling" && slaLimitDays !== null) {
    risks.push(`Past SLA in """${sanitizeInline(f.stage ?? "", 80)}""" (${f.daysInStage}d vs ${slaLimitDays}d target).`);
  }
  if (f.kind === "lead" && stageKey === "won" && !f.linkedCustomerSummary) {
    risks.push('Lead is marked "Won" but not linked to a customer record yet.');
  }
  if (f.kind === "lead" && !isClosed && f.expectedClose) {
    const closeMs = Date.parse(f.expectedClose);
    if (Number.isFinite(closeMs) && closeMs < nowMs - 86_400_000) {
      risks.push(`Expected close date ("""${sanitizeInline(f.expectedClose, 40)}""") has already passed.`);
    }
  }
  if (f.kind === "lead" && (f.value ?? 0) >= highValueThreshold(f.currency) && (!f.assignedStaff?.name || !f.expectedClose)) {
    risks.push("High-value deal is missing an assigned owner or expected close date.");
  }
  if (stageKey === "lost" && f.lostReason) {
    risks.push(`Previously lost ("""${sanitizeInline(f.lostReason, 200)}""") — avoid generic sales pitches.`);
  }
  if (avgRating !== null && avgRating < 3.5) {
    risks.push(`Low average feedback (${avgRating.toFixed(1)}/5) — handle service recovery before pitching upsells.`);
  }
  if (!f.contactChannels?.length) {
    risks.push("No phone or email on file — collect contact details first.");
  }

  // 5) Opportunities (gated to empty on Do Not Contact records)
  const opportunities: string[] = [];
  if (!isDoNotContact) {
    if (f.quotations.some((q) => q.status === "sent")) {
      opportunities.push("Active quotation awaiting decision — follow up with clarity and next steps.");
    }
    if (f.quotations.some((q) => q.status === "accepted")) {
      opportunities.push("Accepted quotation on file — confirm onboarding / convert to customer.");
    }
    if ((f.leadScore ?? 0) >= 70 && !isClosed) {
      opportunities.push(`Strong lead score (${f.leadScore}/100) — high-intent candidate for a quick walkthrough/demo.`);
    }
    if (avgRating !== null && avgRating >= 4.5) {
      opportunities.push(`Happy customer (avg ${avgRating.toFixed(1)}/5) — strong fit for referral or loyalty check-in.`);
    }
    if (f.preferredTime) {
      opportunities.push(`Preferred time recorded ("""${sanitizeInline(f.preferredTime, 80)}""") — schedule outreach then for higher reply rate.`);
    }
    if (f.message?.trim() || Object.keys(f.formAnswers ?? {}).length > 0) {
      opportunities.push("Explicit enquiry / form answers on file — personalize opening directly to their words.");
    }
    if (f.kind === "customer" && f.status === "vip") {
      opportunities.push("VIP customer — prioritize white-glove, personal tone.");
    }
  }

  // 6) Priority score & level
  let priorityScore = f.kind === "lead" ? (f.leadScore ?? 45) : 50;
  if ((f.overdueFollowUps ?? 0) > 0) priorityScore += 20;
  if (slaStatus === "critical") priorityScore += 18;
  else if (slaStatus === "stalling") priorityScore += 10;
  if (f.quotations.some((q) => q.status === "sent")) priorityScore += 12;
  if (avgRating !== null && avgRating < 3.5) priorityScore += 15;
  if (isClosed || isDoNotContact) priorityScore = Math.min(priorityScore, 20);
  priorityScore = Math.max(0, Math.min(100, Math.round(priorityScore)));

  const priority: PriorityLevel =
    priorityScore >= 78
      ? "urgent"
      : priorityScore >= 60
        ? "high"
        : priorityScore >= 40
          ? "medium"
          : "low";

  // 7) Matched services
  const matchedServices = matchRelevantServices(f.business.services, f, keywords);

  // 8) Next Best Action
  const hasPhone = Boolean(f.contactChannels?.includes("Phone"));
  const hasEmail = Boolean(f.contactChannels?.includes("Email"));
  const safePreferredContact = f.preferredContact ? sanitizeInline(f.preferredContact, 80) : "";
  const safePreferredTime = f.preferredTime ? sanitizeInline(f.preferredTime, 80) : "";
  const safeStage = sanitizeInline(f.stage ?? "", 80);
  const safeLostReason = f.lostReason ? sanitizeInline(f.lostReason, 200) : "";
  const fallbackChannel = (phoneLabel: string, emailLabel = "Email") =>
    hasPhone ? phoneLabel : hasEmail ? emailLabel : "Collect contact details first";
  const defaultChannel = safePreferredContact || fallbackChannel("WhatsApp");

  let action = "Send a concise, personalized introduction highlighting how you help.";
  let channel = defaultChannel;
  let timing = safePreferredTime ? `Next ${safePreferredTime}` : "Today";
  let recommendedStage: string | null = null;
  let reasoning = "Based on current CRM stage, consent, activity history, and SLA targets.";

  if (isDoNotContact) {
    action = "Pause all outreach and honor Do Not Contact status.";
    channel = "None";
    timing = "Hold";
    reasoning = "Customer opted out / is flagged Do Not Contact.";
  } else if (avgRating !== null && avgRating < 3.5) {
    action =
      f.hasConsent === false
        ? "Verify contact permission first, then reach out calmly for service recovery and resolve their concern."
        : "Reach out calmly for service recovery and resolve their concern first.";
    channel = safePreferredContact || fallbackChannel("Phone call");
    timing = f.hasConsent === false ? "Today (after verifying permission)" : "Today (priority)";
    reasoning = `Average feedback is ${avgRating.toFixed(1)}/5 — fix experience before any pitch.${
      f.hasConsent === false ? " No contact consent recorded yet — confirm permission manually before outreach." : ""
    }`;
  } else if (f.kind === "lead" && stageKey === "won" && !f.linkedCustomerSummary) {
    action = "Convert / link this won lead to a customer record and schedule onboarding.";
    channel = "Internal CRM action";
    timing = "Today";
    reasoning = "Closing the loop prevents missed follow-ups and broken lifetime tracking.";
  } else if (f.kind === "lead" && stageKey === "won" && f.linkedCustomerSummary) {
    action = "Review the linked customer record and confirm onboarding or follow-up care is complete.";
    channel = f.hasConsent ? defaultChannel : "Internal CRM action";
    timing = "As scheduled";
    reasoning = "Lead is already won and linked to a customer record — manage ongoing care from the customer profile.";
  } else if (stageKey === "lost") {
    action = `Leave as closed or schedule a gentle future check-in${safeLostReason ? ` addressing "${safeLostReason}"` : ""}.`;
    channel = f.hasConsent ? defaultChannel : "None (respect consent)";
    timing = "30–60 days later (if appropriate)";
    reasoning = "Lost leads should never receive hard-sell follow-ups.";
  } else if (f.hasConsent === false) {
    action = "Review and send a polite permission-seeking introduction asking if they'd like details.";
    channel = safePreferredContact || fallbackChannel("WhatsApp (manual review)");
    timing = safePreferredTime ? `Next ${safePreferredTime} (after verifying permission)` : "After verifying permission";
    reasoning = "No consent is recorded yet — start with transparency and an easy opt-out line.";
  } else if ((f.overdueFollowUps ?? 0) > 0) {
    action = "Complete the overdue follow-up first, log the outcome, and set the next date.";
    channel = safePreferredContact || fallbackChannel("WhatsApp / Call");
    timing = "Immediately";
    reasoning = `${f.overdueFollowUps} overdue follow-up(s) are already past due.`;
  } else if (f.quotations.some((q) => q.status === "sent")) {
    action = "Follow up on the open quotation to answer questions and clarify next steps.";
    channel = safePreferredContact || fallbackChannel("Call or WhatsApp");
    timing = safePreferredTime ? `Next ${safePreferredTime}` : "Within 24 hours";
    recommendedStage = stageKey === "proposal" ? "Negotiation (once pricing confirmed)" : null;
    reasoning = "Open sent quotation indicates active evaluation.";
  } else if (f.kind === "lead" && stageKey === "new") {
    action = hasPhone
      ? "Send a tailored WhatsApp introduction showing how it helps their business & how it works."
      : hasEmail
        ? "Send a tailored email introduction showing how it helps their business & how it works."
        : "Collect a phone number or email address first, then send a tailored introduction.";
    channel = defaultChannel;
    timing = safePreferredTime ? `Next ${safePreferredTime}` : "Within 2 hours (new lead SLA)";
    recommendedStage = "Contacted (after reaching out)";
    reasoning = "Fast, tailored first responses significantly lift reply rates.";
  } else if (slaStatus === "critical" || slaStatus === "stalling") {
    action = "Send a gentle value-first check-in and confirm whether timing or requirements changed.";
    channel = defaultChannel;
    timing = "Today";
    reasoning = `Record has been in "${safeStage}" for ${f.daysInStage} days (past ${slaLimitDays}d SLA).`;
  } else if (f.kind === "customer" && momentum === "silent") {
    action = "Send a warm, zero-pressure check-in referencing their past history or service.";
    channel = f.hasConsent ? defaultChannel : "Manual review";
    timing = "This week";
    reasoning = "Customer has gone quiet — a helpful check-in reopens the relationship.";
  }

  // 9) Business-agnostic discovery questions grounded only in our real services & timing (no SaaS assumptions)
  const discoveryQuestions: string[] = [];
  if (!f.interest?.trim() && !f.message?.trim()) {
    discoveryQuestions.push(
      f.business.services.length
        ? "Which of our services or offerings are you most interested in right now?"
        : "What are you hoping we can help you with right now?",
    );
  }
  if (f.kind === "lead" && !f.expectedClose) {
    discoveryQuestions.push("Do you have a preferred date or timeframe in mind?");
  }
  if (!f.preferredTime) {
    discoveryQuestions.push("When is the most convenient time and way to stay in touch?");
  }
  if (!f.notes?.trim() && !f.message?.trim()) {
    discoveryQuestions.push("Is there anything specific you'd like us to keep in mind before we share options?");
  }

  const outreachPhaseInfo = resolveOutreachPhase(f, nowMs);
  return {
    recipientKind: recipient.kind,
    recipientLabel: recipient.label,
    detectedVertical: vertical,
    outreachPhase: outreachPhaseInfo.phase,
    outreachPhaseLabel: outreachPhaseInfo.label,
    outreachPhaseRule: outreachPhaseInfo.rule,
    priority,
    priorityScore,
    slaStatus,
    slaLimitDays,
    momentum,
    completenessPct,
    missingFields,
    risks,
    opportunities,
    matchedServices,
    nextBestAction: {
      action,
      channel,
      timing,
      recommendedStage,
      reasoning,
    },
    discoveryQuestions: discoveryQuestions.slice(0, 5),
  };
}
