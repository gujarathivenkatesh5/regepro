// Pure shared helpers for CRM Lead soft-delete, DNC persistence keys, B2C/B2B input model,
// AI tab/recommendation mapping, draft history, saved mixes, and custom actions.
// Zero server/DB imports — safe in browser, server functions, and unit tests.

import { isOrgEntityType, phoneKey, type LeadEntityType } from "./crm-rules";

// ---------- Reserved internal JSON keys on leads.custom ----------
export const LEAD_DELETED_KEY = "_deleted";
export const LEAD_AI_PREFS_KEY = "_ai_prefs";
export const LEAD_DRAFT_HISTORY_KEY = "_draft_history";
export const LEAD_AMBIGUOUS_KEY = "_ambiguous";
export const LEAD_DNC_KEY = "_dnc";

export const CRM_LEAD_ASSISTANT_INTERNAL_KEYS = new Set<string>([
  LEAD_DELETED_KEY,
  LEAD_AI_PREFS_KEY,
  LEAD_DRAFT_HISTORY_KEY,
  LEAD_AMBIGUOUS_KEY,
  LEAD_DNC_KEY,
]);

export const MAX_LEAD_DRAFT_HISTORY = 50;
export const MAX_SAVED_MIXES = 30;
export const MAX_CUSTOM_ACTIONS = 25;
export const MAX_CUSTOM_ACTION_INSTRUCTION_LEN = 2000;
export const CRM_AI_HOURLY_LIMIT = 40;

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}

function asNonEmptyString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

// ---------- Soft Delete (C.1–C.9) ----------
export type LeadDeletedMeta = {
  at: string;
  by: string;
  byEmail: string;
  reason: string;
  fromStatus: string;
};

/** Reads soft-delete metadata stored in `leads.custom._deleted` (live-schema compatible). */
export function readLeadDeletedMeta(custom: unknown): LeadDeletedMeta | null {
  const obj = asRecord(custom);
  const raw = obj[LEAD_DELETED_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const meta = raw as Record<string, unknown>;
  const at = asNonEmptyString(meta["at"]);
  if (!at) return null;
  return {
    at,
    by: asNonEmptyString(meta["by"]),
    byEmail: asNonEmptyString(meta["by_email"] ?? meta["byEmail"]),
    reason: asNonEmptyString(meta["reason"]),
    fromStatus: asNonEmptyString(meta["from_status"] ?? meta["fromStatus"]),
  };
}

/** True when a lead has been soft-deleted (also checks optional native `deleted_at` column). */
export function isDeletedLead(
  lead: { custom?: unknown; deleted_at?: string | null } | null | undefined,
): boolean {
  if (!lead) return false;
  if (typeof lead.deleted_at === "string" && lead.deleted_at.trim().length > 0) return true;
  return readLeadDeletedMeta(lead.custom) !== null;
}

/** Filters out soft-deleted leads while preserving array element type. */
export function filterActiveLeads<T extends { custom?: unknown; deleted_at?: string | null }>(
  leads: readonly T[],
): T[] {
  return leads.filter((l) => !isDeletedLead(l));
}

export function markLeadDeletedCustom(
  custom: unknown,
  meta: LeadDeletedMeta,
): Record<string, unknown> {
  return {
    ...asRecord(custom),
    [LEAD_DELETED_KEY]: {
      at: meta.at,
      by: meta.by,
      by_email: meta.byEmail,
      reason: meta.reason.slice(0, 300),
      from_status: meta.fromStatus,
    },
  };
}

export function clearLeadDeletedCustom(custom: unknown): Record<string, unknown> {
  const next = { ...asRecord(custom) };
  delete next[LEAD_DELETED_KEY];
  return next;
}

/**
 * Strips lead-only internal keys (`_deleted`, `_draft_history`, `_ai_prefs`) when copying
 * `leads.custom` to a converted `customers.custom`, while preserving `_dnc`, `_ambiguous`,
 * contacts, ratings, hours, and all business intelligence fields.
 */
export function stripLeadInternalKeysForCustomer(custom: unknown): Record<string, unknown> {
  const next = { ...asRecord(custom) };
  delete next[LEAD_DELETED_KEY];
  delete next[LEAD_DRAFT_HISTORY_KEY];
  delete next[LEAD_AI_PREFS_KEY];
  return next;
}

// ---------- Do Not Contact persistence (C.8) ----------
/** Returns canonical DNC lookup keys (`p:<last10>` / `e:<lowerEmail>`) for hashing on the server. */
export function normalizeDncMatchKeys(
  phone: string | null | undefined,
  email: string | null | undefined,
): string[] {
  const keys = new Set<string>();
  const pk = phoneKey(phone ?? "");
  if (pk.length >= 7) keys.add(`p:${pk}`);
  const em = (email ?? "").trim().toLowerCase();
  if (em && em.includes("@")) keys.add(`e:${em}`);
  return [...keys];
}

export function readLeadDncFlag(custom: unknown): {
  active: boolean;
  reason?: string;
  at?: string;
} {
  const raw = asRecord(custom)[LEAD_DNC_KEY];
  if (raw === true) return { active: true };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { active: false };
  const obj = raw as Record<string, unknown>;
  const active = obj["active"] === true;
  if (!active) return { active: false };
  const reason = asNonEmptyString(obj["reason"]);
  const at = asNonEmptyString(obj["at"]);
  return {
    active: true,
    ...(reason ? { reason } : {}),
    ...(at ? { at } : {}),
  };
}

export function markLeadDncCustom(
  custom: unknown,
  reason = "Do Not Contact preserved from previous record",
): Record<string, unknown> {
  return {
    ...asRecord(custom),
    [LEAD_DNC_KEY]: {
      active: true,
      reason: reason.slice(0, 200),
      at: new Date().toISOString(),
    },
  };
}

// ---------- Ambiguous values persistence (D.9) ----------
export type AmbiguousFieldFlag = {
  field: string;
  reason: string;
  rawValue?: string;
};

const AMBIGUOUS_WARNING_RE =
  /likely swapped|looked like a review count|looked like a star rating|could not parse star rating|look like counts|phone-like value|pin\/zip code.*city|email.*found inside|url.*found inside|invalid email|incomplete email|incomplete phone|invalid deal value|invalid date|unusual year|look like email|look like urls|look like phone|ambiguous/i;

function classifyWarningField(msg: string): string {
  const m = msg.toLowerCase();
  if (m.includes("rating") && m.includes("review")) return "ratings";
  if (m.includes("review count") || m.includes("star rating") || m.includes("ratings")) return "ratings";
  if (m.includes("year established")) return "year_established";
  if (m.includes("city") || m.includes("pin/zip")) return "city";
  if (m.includes("address")) return "address";
  if (m.includes("phone") || m.includes("email") || m.includes("url")) return "contacts";
  if (m.includes("deal value")) return "value";
  if (m.includes("date")) return "expected_close";
  return "general";
}

/** Extracts persisted ambiguous field flags (explicit `custom._ambiguous` + `import_meta.warnings`). */
export function readLeadAmbiguousFlags(
  custom: unknown,
  resolvedFields: readonly string[] = [],
): AmbiguousFieldFlag[] {
  const obj = asRecord(custom);
  const resolvedSet = new Set(resolvedFields.map((x) => x.toLowerCase()));
  const out: AmbiguousFieldFlag[] = [];
  const seen = new Set<string>();

  const pushFlag = (flag: AmbiguousFieldFlag) => {
    const fieldKey = flag.field.toLowerCase();
    if (resolvedSet.has(fieldKey)) return;
    const sig = `${fieldKey}:${flag.reason.toLowerCase()}`;
    if (seen.has(sig)) return;
    seen.add(sig);
    out.push(flag);
  };

  const explicit = obj[LEAD_AMBIGUOUS_KEY];
  if (Array.isArray(explicit)) {
    for (const item of explicit) {
      const rec = asRecord(item);
      const field = asNonEmptyString(rec["field"]);
      const reason = asNonEmptyString(rec["reason"]);
      if (field && reason) {
        const rawValue = asNonEmptyString(rec["raw_value"] ?? rec["rawValue"]);
        pushFlag({ field, reason, ...(rawValue ? { rawValue } : {}) });
      }
    }
  }

  const meta = asRecord(obj["import_meta"]);
  const warnings = Array.isArray(meta["warnings"]) ? meta["warnings"] : [];
  for (const w of warnings) {
    if (typeof w !== "string" || !w.trim()) continue;
    if (!AMBIGUOUS_WARNING_RE.test(w)) continue;
    pushFlag({ field: classifyWarningField(w), reason: w.trim().slice(0, 260) });
  }
  return out;
}

/** Builds structured `_ambiguous` entries from import warning strings so the flag persists cleanly on `leads.custom`. */
export function buildAmbiguousFlagsFromWarnings(warnings: readonly string[]): AmbiguousFieldFlag[] {
  const out: AmbiguousFieldFlag[] = [];
  const seen = new Set<string>();
  for (const w of warnings) {
    const reason = w.trim();
    if (!reason || !AMBIGUOUS_WARNING_RE.test(reason)) continue;
    const field = classifyWarningField(reason);
    const sig = `${field}:${reason.toLowerCase()}`;
    if (seen.has(sig)) continue;
    seen.add(sig);
    out.push({ field, reason: reason.slice(0, 260) });
  }
  return out;
}

// ---------- Per-lead / per-customer AI prefs & draft history (E.4, F.5, F.8) ----------
export type LeadTypeChoice = "auto" | Exclude<LeadEntityType, "">;
export type ResolvedLeadType = "unclear" | Exclude<LeadEntityType, "">;

const VALID_LEAD_TYPE_CHOICES = new Set<string>([
  "auto",
  "individual",
  "business",
  "b2b2c",
  "d2c",
  "b2g",
  "b2e",
  "b2b2b",
]);

export function isOrgResolvedType(t: ResolvedLeadType | LeadEntityType | "" | null | undefined): boolean {
  return isOrgEntityType(t === "unclear" ? "" : t);
}

export function isConsumerResolvedType(t: ResolvedLeadType | LeadEntityType | "" | null | undefined): boolean {
  return t === "individual" || t === "d2c" || t === "b2e";
}

export type LeadAiPrefs = {
  leadTypeOverride?: LeadTypeChoice;
  customerLanguage?: string;
  strategyLanguage?: string;
  selectedPhone?: string;
  excludedCustomKeys?: string[];
  resolvedAmbiguousFields?: string[];
};

export function readLeadAiPrefs(custom: unknown): LeadAiPrefs {
  const raw = asRecord(asRecord(custom)[LEAD_AI_PREFS_KEY]);
  const lt = asNonEmptyString(raw["leadTypeOverride"]);
  const leadTypeOverride: LeadTypeChoice | undefined = VALID_LEAD_TYPE_CHOICES.has(lt)
    ? (lt as LeadTypeChoice)
    : undefined;
  const customerLanguage = asNonEmptyString(raw["customerLanguage"]);
  const strategyLanguage = asNonEmptyString(raw["strategyLanguage"]);
  const selectedPhone = asNonEmptyString(raw["selectedPhone"]);
  const excludedCustomKeys = Array.isArray(raw["excludedCustomKeys"])
    ? raw["excludedCustomKeys"].filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 100)
    : undefined;
  const resolvedAmbiguousFields = Array.isArray(raw["resolvedAmbiguousFields"])
    ? raw["resolvedAmbiguousFields"].filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 50)
    : undefined;
  return {
    ...(leadTypeOverride ? { leadTypeOverride } : {}),
    ...(customerLanguage ? { customerLanguage } : {}),
    ...(strategyLanguage ? { strategyLanguage } : {}),
    ...(selectedPhone ? { selectedPhone } : {}),
    ...(excludedCustomKeys ? { excludedCustomKeys } : {}),
    ...(resolvedAmbiguousFields ? { resolvedAmbiguousFields } : {}),
  };
}

export function mergeLeadAiPrefs(
  custom: unknown,
  patch: Partial<LeadAiPrefs>,
): Record<string, unknown> {
  const base = asRecord(custom);
  const current = readLeadAiPrefs(base);
  const next: LeadAiPrefs = { ...current, ...patch };
  return {
    ...base,
    [LEAD_AI_PREFS_KEY]: next,
  };
}

export type LeadDraftEntry = {
  id: string;
  tasks: string[];
  customActionId?: string;
  customActionName?: string;
  language: string;
  strategyLanguage?: string;
  text: string;
  fieldsUsed: string[];
  createdAt: string;
  recordUpdatedAt: string;
  authorId: string;
  authorEmail?: string;
  thumb?: "up" | "down" | null;
  isDnc?: boolean;
};

export function readLeadDraftHistory(custom: unknown): LeadDraftEntry[] {
  const raw = asRecord(custom)[LEAD_DRAFT_HISTORY_KEY];
  if (!Array.isArray(raw)) return [];
  const out: LeadDraftEntry[] = [];
  for (const item of raw) {
    const r = asRecord(item);
    const id = asNonEmptyString(r["id"]);
    const text = typeof r["text"] === "string" ? r["text"] : "";
    const createdAt = asNonEmptyString(r["createdAt"]);
    if (!id || !text || !createdAt) continue;
    const tasks = Array.isArray(r["tasks"])
      ? r["tasks"].filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];
    const fieldsUsed = Array.isArray(r["fieldsUsed"])
      ? r["fieldsUsed"].filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];
    const thumbRaw = r["thumb"];
    const thumb: "up" | "down" | null =
      thumbRaw === "up" || thumbRaw === "down" ? thumbRaw : null;
    out.push({
      id,
      tasks,
      ...(asNonEmptyString(r["customActionId"]) ? { customActionId: asNonEmptyString(r["customActionId"]) } : {}),
      ...(asNonEmptyString(r["customActionName"]) ? { customActionName: asNonEmptyString(r["customActionName"]) } : {}),
      language: asNonEmptyString(r["language"]) || "English",
      ...(asNonEmptyString(r["strategyLanguage"]) ? { strategyLanguage: asNonEmptyString(r["strategyLanguage"]) } : {}),
      text,
      fieldsUsed,
      createdAt,
      recordUpdatedAt: asNonEmptyString(r["recordUpdatedAt"]),
      authorId: asNonEmptyString(r["authorId"]),
      ...(asNonEmptyString(r["authorEmail"]) ? { authorEmail: asNonEmptyString(r["authorEmail"]) } : {}),
      thumb,
      ...(r["isDnc"] === true ? { isDnc: true } : {}),
    });
  }
  return out;
}

export function appendLeadDraftHistory(
  custom: unknown,
  entry: LeadDraftEntry,
): Record<string, unknown> {
  const existing = readLeadDraftHistory(custom).filter((d) => d.id !== entry.id);
  const next = [entry, ...existing].slice(0, MAX_LEAD_DRAFT_HISTORY);
  return {
    ...asRecord(custom),
    [LEAD_DRAFT_HISTORY_KEY]: next,
  };
}

export function updateLeadDraftThumb(
  custom: unknown,
  draftId: string,
  thumb: "up" | "down" | null,
): Record<string, unknown> {
  const next = readLeadDraftHistory(custom).map((d) =>
    d.id === draftId ? { ...d, thumb } : d,
  );
  return {
    ...asRecord(custom),
    [LEAD_DRAFT_HISTORY_KEY]: next,
  };
}

/** True when a draft was generated against an older record revision (B.3). */
export function isDraftOutOfDate(
  draftRecordUpdatedAt: string | null | undefined,
  currentRecordUpdatedAt: string | null | undefined,
): boolean {
  const d = (draftRecordUpdatedAt ?? "").trim();
  const c = (currentRecordUpdatedAt ?? "").trim();
  if (!d || !c) return false;
  return d !== c;
}

/**
 * Computes a deterministic content revision hash over substantive lead fields
 * (excluding `_draft_history`, `_ai_prefs`, and `_deleted`), so rating or saving a
 * draft never falsely marks existing drafts as "Out of date", while editing name,
 * stage, phone, email, value, notes, or entity metadata immediately does.
 */
export function computeLeadContentRevision(lead: {
  name?: string | null;
  phone?: string | null;
  email?: string | null;
  status?: string | null;
  interest?: string | null;
  message?: string | null;
  notes?: string | null;
  value?: number | string | null;
  expected_close?: string | null;
  source?: string | null;
  assigned_staff_id?: string | null;
  branch_id?: string | null;
  preferred_contact?: string | null;
  preferred_time?: string | null;
  lost_reason?: string | null;
  customer_id?: string | null;
  custom?: unknown;
}): string {
  const customClean: Record<string, unknown> = {};
  if (lead.custom && typeof lead.custom === "object" && !Array.isArray(lead.custom)) {
    for (const [k, v] of Object.entries(lead.custom as Record<string, unknown>).sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      if (CRM_LEAD_ASSISTANT_INTERNAL_KEYS.has(k)) continue;
      customClean[k] = v;
    }
  }
  const payload = JSON.stringify([
    lead.name ?? "",
    lead.phone ?? "",
    lead.email ?? "",
    lead.status ?? "",
    lead.interest ?? "",
    lead.message ?? "",
    lead.notes ?? "",
    String(lead.value ?? ""),
    lead.expected_close ?? "",
    lead.source ?? "",
    lead.assigned_staff_id ?? "",
    lead.branch_id ?? "",
    lead.preferred_contact ?? "",
    lead.preferred_time ?? "",
    lead.lost_reason ?? "",
    lead.customer_id ?? "",
    customClean,
  ]);
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i += 1) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `rev_${(h >>> 0).toString(16).padStart(8, "0")}`;
}

// ---------- B2C / B2B lead type resolution (D.1–D.5, D.7) ----------
export const B2C_BUSINESS_HINTS_RE =
  /\b(salon|saloon|spa|parlour|parlor|beauty|clinic|dental|hospital|diagnostic|diagnostics|lab|labs|pharmacy|pharma|medical|optical|therapy|counselling|counseling|physio|hotel|resort|lodge|inn|homestay|cafe|café|coffee|roastery|restaurant|bistro|bakery|kitchen|catering|foods|sweets|dhaba|studio|photo|photography|events|weddings|decor|mart|supermarket|store|stores|shop|boutique|garments|textiles|fashion|jewellers|jewellery|motors|auto|garage|dealership|service|services|enterprises|enterprise|traders|trading|wholesale|distributor|distributors|industries|industrial|manufacturing|factory|logistics|cargo|freight|courier|solutions|technologies|tech|digital|agency|media|printing|packaging|signage|consulting|consultancy|associates|architect|architects|interiors|builders|constructions|realty|properties|travels|tours|visa|school|college|academy|institute|coaching|classes|tuition|preschool|daycare|gym|fitness|yoga|sports|club|centre|center|hub|point|plaza|mall|emporium|advocate|advocates|lawyer|law|legal|notary|chartered|accountant|accountants|tax|finance|insurance|bank|capital|vet|veterinary|pet|pets|nursery|florist|farms|agro|solar|telecom|security|staffing|recruitment|ngo|foundation|trust|charity|pvt\.?|ltd\.?|llp|inc\.?|corp\.?|co\.?)\b/i;

const B2G_HINTS_RE =
  /\b(gov\.in|nic\.in|government|govt\.?|ministry|department|dept\.?|municipality|municipal|corporation|panchayat|collectorate|public sector|psu|tender|gem portal|zilla|tehsil|commissionerate|directorate|authority|board of|state transport)\b/i;
const B2E_HINTS_RE =
  /\b(employee|employees|staff benefit|staff program|hr benefit|payroll program|corporate wellness|internal team|team perk|workforce)\b/i;
const B2B2B_HINTS_RE =
  /\b(distributor|distributors|distribution|wholesaler|wholesale|reseller|resellers|channel partner|channel partners|stockist|super stockist|c&f agent|authorized dealer|multi[- ]tier|sub[- ]dealer|supply chain partner)\b/i;
const B2B2C_HINTS_RE =
  /\b(b2b2c|franchise|franchisee|aggregator|marketplace partner|intermediary|brokerage|reseller serving|partner salon|partner clinic|affiliate partner)\b/i;
const D2C_HINTS_RE =
  /\b(d2c|direct[- ]to[- ]consumer|online shop order|brand direct|direct order|e[- ]commerce order|shopify|checkout order)\b/i;

/**
 * Resolves effective relationship type across all 7 ReviewGeniePro-suitable models
 * (B2C/individual, B2B/business, B2B2C, D2C, B2G, B2E, B2B2B) without EVER overwriting
 * an explicit user override. Unclear records return "unclear" ("Lead type not confirmed").
 */
export function resolveEffectiveLeadType(input: {
  override?: LeadTypeChoice | "" | null;
  storedEntityType?: LeadEntityType | null;
  name?: string | null;
  company?: string | null;
  category?: string | null;
  website?: string | null;
  listingUrl?: string | null;
  hasRatings?: boolean;
  hasOpeningHours?: boolean;
  contactPerson?: string | null;
  hasVisitsOrLoyalty?: boolean;
}): { type: ResolvedLeadType; confirmed: boolean; source: "override" | "stored" | "inferred" | "unclear" } {
  if (input.override && input.override !== "auto" && VALID_LEAD_TYPE_CHOICES.has(input.override)) {
    return { type: input.override as ResolvedLeadType, confirmed: true, source: "override" };
  }
  if (input.storedEntityType && VALID_LEAD_TYPE_CHOICES.has(input.storedEntityType)) {
    return { type: input.storedEntityType as ResolvedLeadType, confirmed: true, source: "stored" };
  }
  const haystack = [input.name, input.company, input.category, input.website, input.listingUrl]
    .filter(Boolean)
    .join(" ");
  if (haystack && B2G_HINTS_RE.test(haystack)) {
    return { type: "b2g", confirmed: false, source: "inferred" };
  }
  if (haystack && B2E_HINTS_RE.test(haystack)) {
    return { type: "b2e", confirmed: false, source: "inferred" };
  }
  if (haystack && B2B2B_HINTS_RE.test(haystack)) {
    return { type: "b2b2b", confirmed: false, source: "inferred" };
  }
  if (haystack && B2B2C_HINTS_RE.test(haystack)) {
    return { type: "b2b2c", confirmed: false, source: "inferred" };
  }
  if (haystack && D2C_HINTS_RE.test(haystack)) {
    return { type: "d2c", confirmed: false, source: "inferred" };
  }
  const hasStrongB2b = Boolean(
    (input.company && input.company.trim()) ||
      (input.listingUrl && input.listingUrl.trim()) ||
      (input.website && input.website.trim()) ||
      input.hasRatings ||
      input.hasOpeningHours ||
      (input.contactPerson && input.contactPerson.trim()) ||
      (input.category && input.category.trim()) ||
      (input.name && B2C_BUSINESS_HINTS_RE.test(input.name)),
  );
  if (hasStrongB2b) {
    return { type: "business", confirmed: false, source: "inferred" };
  }
  if (input.hasVisitsOrLoyalty) {
    return { type: "individual", confirmed: false, source: "inferred" };
  }
  return { type: "unclear", confirmed: false, source: "unclear" };
}

/** True when a name looks like a business/org listing rather than an individual person (D.7). */
export function looksLikeBusinessListingName(
  name: string,
  company?: string | null,
  entityType?: ResolvedLeadType,
): boolean {
  const n = (name ?? "").trim();
  if (!n) return false;
  if (isOrgResolvedType(entityType)) return true;
  if (company && company.trim().toLowerCase() === n.toLowerCase()) return true;
  return B2C_BUSINESS_HINTS_RE.test(n) || B2G_HINTS_RE.test(n) || B2B2B_HINTS_RE.test(n);
}

// ---------- B2C / B2B optional input overrides passed to AI (D.2–D.6) ----------
export type LeadAiB2cExtras = {
  need?: string;
  preferredTime?: string;
  budget?: string;
  pastPurchases?: string;
  visits?: string;
  loyalty?: string;
};

export type LeadAiB2bExtras = {
  businessName?: string;
  category?: string;
  subcategory?: string;
  products?: string;
  services?: string;
  contactPerson?: string;
  role?: string;
  decisionMaker?: string;
  website?: string;
  yearEstablished?: string;
  openingHours?: string;
  ratingsByPlatform?: string;
  companySize?: string;
  budget?: string;
  buyingTimeline?: string;
  currentSolution?: string;
};

export type LeadAiDraftInputs = {
  leadTypeOverride?: LeadTypeChoice;
  selectedPhone?: string;
  excludedCustomKeys?: string[];
  b2c?: LeadAiB2cExtras;
  b2b?: LeadAiB2bExtras;
  customRequestOnce?: string;
  gentleCheckIn?: boolean;
  shortSummary?: boolean;
};

export type SelectablePhone = {
  id: string;
  label: string;
  number: string;
  source: string;
  isPrimary: boolean;
  isWhatsapp: boolean;
};

/** Extracts all unique phone/WhatsApp numbers on a lead/customer so the user can pick one without changing primary (D.8). */
export function extractSelectablePhones(
  primaryPhone: string | null | undefined,
  custom: unknown,
): SelectablePhone[] {
  const out: SelectablePhone[] = [];
  const seen = new Set<string>();
  const push = (item: SelectablePhone) => {
    const cleaned = item.number.trim();
    if (!cleaned) return;
    const pk = phoneKey(cleaned);
    const sig = pk.length >= 7 ? pk : cleaned.replace(/\s+/g, "").toLowerCase();
    if (seen.has(sig)) {
      // Promote WhatsApp badge if another source verified WhatsApp for the same digits.
      if (item.isWhatsapp) {
        const hit = out.find((x) => {
          const xk = phoneKey(x.number);
          return (xk.length >= 7 ? xk : x.number.replace(/\s+/g, "").toLowerCase()) === sig;
        });
        if (hit) hit.isWhatsapp = true;
      }
      return;
    }
    seen.add(sig);
    out.push({ ...item, number: cleaned });
  };

  if (primaryPhone && primaryPhone.trim()) {
    push({
      id: "primary",
      label: "Primary",
      number: primaryPhone.trim(),
      source: "CRM",
      isPrimary: true,
      isWhatsapp: false,
    });
  }

  const contactsRaw = asRecord(custom)["contacts"];
  if (Array.isArray(contactsRaw)) {
    contactsRaw.forEach((entry, idx) => {
      const c = asRecord(entry);
      const ch = asNonEmptyString(c["channel"]);
      if (ch === "email") return;
      const val = asNonEmptyString(c["value"]);
      if (!val) return;
      push({
        id: `contact-${idx}`,
        label: asNonEmptyString(c["label"]) || (ch === "whatsapp" ? "WhatsApp" : "Alternate"),
        number: val,
        source: asNonEmptyString(c["source"]) || "import",
        isPrimary: false,
        isWhatsapp: ch === "whatsapp" && c["whatsapp_verified"] === true,
      });
    });
  }
  return out;
}

// ---------- Tabs & Recommendations (E.1–E.3) ----------
export type AiTabId = "message" | "call" | "plan" | "analyse";

export const AI_TABS: readonly {
  id: AiTabId;
  label: string;
  tasks: readonly { id: string; label: string; hint: string }[];
}[] = [
  {
    id: "message",
    label: "Message",
    tasks: [
      { id: "marketing_intro", label: "Marketing intro", hint: "From-scratch broad-range marketing intro in 6 formats (overview, broadcast, social, ad/flyer, cold, SMS)." },
      { id: "whatsapp_intro", label: "Lead intro", hint: "Warm 1-to-1 introduction with value points, how it works, and CTA." },
      { id: "whatsapp_how_it_works", label: "How it works", hint: "Simple step-by-step explanation tied to your real services." },
      { id: "whatsapp_value", label: "How it helps", hint: "Outcome-focused message matched to their need or business." },
      { id: "whatsapp_consent", label: "Ask permission", hint: "Optional respectful opt-in message with easy opt-out." },
      { id: "whatsapp", label: "Follow-up", hint: "Stage-aware follow-up (includes Gentle check-in option)." },
      { id: "trust_social_proof", label: "Trust & proof", hint: "Credibility draft using verified proof or placeholders." },
      { id: "closing_nudge", label: "Closing nudge", hint: "Respectful nudge for open quotes or stalling deals." },
      { id: "marketing_angle", label: "Campaign hooks", hint: "5 multi-channel marketing hooks (WhatsApp, social, ads, local search, email/SMS)." },
      { id: "email", label: "Email", hint: "Subject line + tailored email body + sender sign-off." },
      { id: "proposal", label: "Proposal", hint: "Structured proposal outline with [add price] placeholders." },
    ],
  },
  {
    id: "call",
    label: "Call",
    tasks: [
      { id: "call_script", label: "Opening script", hint: "Opening, 1-line intro, customisable questions, and wrap-up." },
      { id: "call_conversation_script", label: "Full call script", hint: "Full voice call talk-track, objections, closing, and voicemail." },
      { id: "sales_coaching", label: "Call coaching", hint: "Objective coaching on cadence, tone, and next-call tips." },
    ],
  },
  {
    id: "plan",
    label: "Plan",
    tasks: [
      { id: "battlecard", label: "Deal plan", hint: "Winning strategy, buyer drivers, objections, and exit criteria." },
      { id: "competitor_analysis", label: "Competitors", hint: "Honest differentiation vs alternatives without invented claims." },
      { id: "persuasion_playbook", label: "Build trust", hint: "Ethical urgency, scarcity, social proof, and trust-building levers." },
      { id: "roi_value_case", label: "ROI & value", hint: "Verified facts, assumptions, and editable ROI framework." },
      { id: "negotiation_closing", label: "Negotiate & close", hint: "Value anchoring, concession rules, and closing questions." },
      { id: "retention_growth", label: "Retention & upsell", hint: "Repeat-visit, cross-sell, referral, or recovery playbook." },
      { id: "sequence", label: "Follow-up plan", hint: "Logical Day 0/2/5/10 multi-touch plan with stop rules." },
      { id: "next_step", label: "Next step", hint: "Single best next move, timing, channel, and backup options." },
      { id: "objections", label: "Objections", hint: "Likeliest hesitations paired with calm, fact-based replies." },
    ],
  },
  {
    id: "analyse",
    label: "Analyse",
    tasks: [
      { id: "full_analysis", label: "Full analysis", hint: "Executive diagnostic across attributes (includes Short summary option)." },
      { id: "intent", label: "Qualify & intent", hint: "Intent label, 0–100 qualification estimate, and open questions." },
      { id: "data_gaps", label: "Missing info", hint: "Missing CRM fields, why each matters, and polite questions." },
    ],
  },
] as const;

export function tabForTaskId(taskId: string): AiTabId {
  if (taskId === "whatsapp_reengage") return "message";
  if (taskId === "summary") return "analyse";
  for (const tab of AI_TABS) {
    if (tab.tasks.some((t) => t.id === taskId)) return tab.id;
  }
  return "message";
}

/** Deterministic 3 recommended actions (E.1) covering every stage, quiet leads, low feedback; empty for DNC. */
export function recommendTopActions(input: {
  stage?: string | null | undefined;
  outreachPhase?: string | null | undefined;
  overdueFollowUps?: number | undefined;
  hasSentQuote?: boolean | undefined;
  isQuiet?: boolean | undefined;
  avgRating?: number | null | undefined;
  isDnc?: boolean | undefined;
  kind?: "lead" | "customer" | undefined;
}): string[] {
  if (input.isDnc || input.outreachPhase === "do_not_contact") return [];
  if ((input.avgRating !== null && input.avgRating !== undefined && input.avgRating < 3.5) || input.outreachPhase === "recovery") {
    return ["whatsapp", "call_script", "next_step"];
  }
  if (input.hasSentQuote || input.outreachPhase === "quote_followup") {
    return ["closing_nudge", "objections", "negotiation_closing"];
  }
  if ((input.overdueFollowUps ?? 0) > 0) {
    return ["whatsapp", "call_script", "next_step"];
  }
  if (input.isQuiet || input.outreachPhase === "reengage") {
    return ["whatsapp", "whatsapp_value", "sequence"];
  }

  const stage = (input.stage ?? "").trim().toLowerCase();
  if (input.kind === "customer" && !stage) {
    return ["retention_growth", "whatsapp", "trust_social_proof"];
  }
  switch (stage) {
    case "new":
      return ["whatsapp_intro", "call_script", "intent"];
    case "contacted":
      return ["whatsapp_how_it_works", "intent", "sequence"];
    case "qualified":
      return ["whatsapp_value", "proposal", "battlecard"];
    case "follow_up":
    case "follow-up":
      return ["whatsapp", "objections", "next_step"];
    case "proposal":
      return ["closing_nudge", "roi_value_case", "objections"];
    case "negotiation":
      return ["negotiation_closing", "roi_value_case", "closing_nudge"];
    case "won":
      return ["retention_growth", "whatsapp", "trust_social_proof"];
    case "lost":
      return ["whatsapp", "objections", "full_analysis"];
    default:
      return ["whatsapp_intro", "next_step", "full_analysis"];
  }
}

/** True when a task produces customer-facing copy where internal notes/score/deal value/risk analysis must be excluded (D.13). */
export function isCustomerFacingMessageTask(taskId: string): boolean {
  return new Set([
    "marketing_intro",
    "whatsapp_intro",
    "whatsapp_how_it_works",
    "whatsapp_value",
    "whatsapp_consent",
    "whatsapp",
    "whatsapp_reengage",
    "trust_social_proof",
    "closing_nudge",
    "marketing_angle",
    "email",
    "proposal",
    "call_script",
    "call_conversation_script",
    "sequence",
  ]).has(taskId);
}

/** Maps a single draft task to the right formatting mode for Refine (B.4). */
export function draftFormatModeForTask(
  taskId: string,
  isPlaybook: boolean,
  marketingIntroFormat?: string,
): "playbook" | "whatsapp" | "email" | "call" | "plain" {
  if (isPlaybook) return "playbook";
  if (taskId === "email") return "email";
  if (taskId === "call_script" || taskId === "call_conversation_script") return "call";
  if (taskId === "marketing_intro") {
    return marketingIntroFormat === "social" || marketingIntroFormat === "ad_flyer" || marketingIntroFormat === "sms"
      ? "plain"
      : "whatsapp";
  }
  if (
    taskId === "whatsapp_intro" ||
    taskId === "whatsapp_how_it_works" ||
    taskId === "whatsapp_value" ||
    taskId === "whatsapp_consent" ||
    taskId === "whatsapp" ||
    taskId === "whatsapp_reengage" ||
    taskId === "trust_social_proof" ||
    taskId === "closing_nudge"
  ) {
    return "whatsapp";
  }
  return "plain";
}

// ---------- Saved Mixes & Custom Actions (F.2–F.3) ----------
export type CrmSavedMix = {
  id: string;
  name: string;
  tasks: string[];
  updatedAt: string;
};

export type CrmCustomActionKind = "message" | "call" | "plan" | "analyse";

export type CrmCustomAction = {
  id: string;
  name: string;
  instruction: string;
  kind: CrmCustomActionKind;
  updatedAt: string;
  createdBy: string;
};

export function sanitizeCustomActionInstruction(raw: string): string {
  // Remove non-printable control characters while keeping normal newlines/tabs.
  return raw
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim()
    .slice(0, MAX_CUSTOM_ACTION_INSTRUCTION_LEN);
}

export function parseSavedMixesJson(raw: string | null | undefined): CrmSavedMix[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((x) => asRecord(x))
      .filter(
        (x) =>
          asNonEmptyString(x["id"]) &&
          asNonEmptyString(x["name"]) &&
          Array.isArray(x["tasks"]),
      )
      .map((x) => ({
        id: asNonEmptyString(x["id"]),
        name: asNonEmptyString(x["name"]).slice(0, 60),
        tasks: (x["tasks"] as unknown[])
          .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          .slice(0, 10),
        updatedAt: asNonEmptyString(x["updatedAt"]) || new Date().toISOString(),
      }))
      .slice(0, MAX_SAVED_MIXES);
  } catch {
    return [];
  }
}

export function parseCustomActionsJson(raw: string | null | undefined): CrmCustomAction[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((x) => asRecord(x))
      .filter(
        (x) =>
          asNonEmptyString(x["id"]) &&
          asNonEmptyString(x["name"]) &&
          asNonEmptyString(x["instruction"]),
      )
      .map((x) => {
        const k = asNonEmptyString(x["kind"]);
        const kind: CrmCustomActionKind =
          k === "message" || k === "call" || k === "plan" || k === "analyse" ? k : "message";
        return {
          id: asNonEmptyString(x["id"]),
          name: asNonEmptyString(x["name"]).slice(0, 60),
          instruction: sanitizeCustomActionInstruction(asNonEmptyString(x["instruction"])),
          kind,
          updatedAt: asNonEmptyString(x["updatedAt"]) || new Date().toISOString(),
          createdBy: asNonEmptyString(x["createdBy"]),
        };
      })
      .slice(0, MAX_CUSTOM_ACTIONS);
  } catch {
    return [];
  }
}
