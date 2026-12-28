import { formatMoneyIntl } from "./world-locale";
import { parseCsvRows } from "./csv-tools";
import { localDateYmd, roundMoney } from "./ops-rules";
export { localDateYmd, roundMoney };
// Stage 3 CRM rules: pipeline stages, lead score, duplicates, quotation totals, follow-up buckets and sales reports.
// The database applies the same quotation maths (quotations_calc) — change both together.
// Covered by src/test/crm-rules.test.ts.

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_LEAD_VALUE = 1e12;
export const MAX_CSV_LEAD_ROWS = 2000;

export const LEAD_STAGES = [
  { value: "new", label: "New", probability: 0.05 },
  { value: "contacted", label: "Contacted", probability: 0.1 },
  { value: "qualified", label: "Qualified", probability: 0.25 },
  { value: "follow_up", label: "Follow-up", probability: 0.35 },
  { value: "proposal", label: "Proposal", probability: 0.5 },
  { value: "negotiation", label: "Negotiation", probability: 0.75 },
  { value: "won", label: "Won", probability: 1 },
  { value: "lost", label: "Lost", probability: 0 },
] as const;
export type LeadStage = (typeof LEAD_STAGES)[number]["value"];
export const OPEN_STAGES: LeadStage[] = ["new", "contacted", "qualified", "follow_up", "proposal", "negotiation"];
export function stageLabel(s: string): string {
  return LEAD_STAGES.find((x) => x.value === s)?.label ?? s;
}
export function stageProbability(s: string): number {
  return LEAD_STAGES.find((x) => x.value === s)?.probability ?? 0;
}
export function isOpen(s: string): boolean {
  return (OPEN_STAGES as string[]).includes(s);
}

export const LEAD_SOURCES = [
  "manual", "landing_page", "website", "whatsapp", "phone_call", "qr_code", "social_media", "advertising",
  "referral", "walk_in", "csv_import", "directory", "campaign",
] as const;
export function sourceLabel(s: string): string {
  return s ? s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "Unknown";
}

export const LOST_REASONS = ["Price too high", "Chose a competitor", "No response", "Not interested any more", "Budget not available", "Wrong timing", "Other"];

export const ACTIVITY_KINDS = [
  { value: "call", label: "Call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "Email" },
  { value: "sms", label: "SMS" },
  { value: "meeting", label: "Meeting" },
  { value: "site_visit", label: "Site visit" },
  { value: "callback", label: "Callback" },
  { value: "note", label: "Note" },
] as const;
export function activityLabel(k: string): string {
  return k === "system" ? "History" : ACTIVITY_KINDS.find((x) => x.value === k)?.label ?? k;
}

export const CUSTOMER_STATUSES = [
  { value: "active", label: "Active" },
  { value: "vip", label: "VIP" },
  { value: "inactive", label: "Inactive" },
  { value: "do_not_contact", label: "Do not contact" },
] as const;

// ---------- Contacts & duplicates ----------
/** Last 10 digits of a phone number (same as the database `phone_key`). */
export function phoneKey(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}

export type Contact = { id: string; name: string; phone: string; email: string };
/** Existing records sharing the phone (last 10 digits, at least 7 digits) or email (case-insensitive). */
export function findDuplicates<T extends Contact>(input: { phone: string; email: string; id?: string }, existing: T[]): T[] {
  const pk = phoneKey(input.phone);
  const em = input.email.trim().toLowerCase();
  return existing.filter((c) => c.id !== input.id && ((pk.length >= 7 && phoneKey(c.phone) === pk) || (!!em && c.email.trim().toLowerCase() === em)));
}

// ---------- Lead score (0–100) ----------
export type ScoredLead = { phone: string; email: string; consent: boolean; source: string; interest: string; message: string; value: number; status: string; created_at: string };
/** Simple, explainable score: contact details, consent, intent signals, value and freshness. */
export function leadScore(l: ScoredLead, now: Date = new Date()): number {
  if (l.status === "won") return 100;
  if (l.status === "lost") return 0;
  let s = 0;
  if (phoneKey(l.phone).length >= 7) s += 20;
  if (EMAIL_RE.test(l.email.trim())) s += 10;
  if (l.consent) s += 10;
  if (l.source === "referral" || l.source === "walk_in") s += 15;
  else if (l.source === "phone_call" || l.source === "whatsapp") s += 10;
  else if (l.source) s += 5;
  if (l.interest.trim()) s += 10;
  if (l.message.trim().length >= 20) s += 5;
  if (l.value > 0) s += 10;
  s += Math.round(stageProbability(l.status) * 20);
  const ageDays = (now.getTime() - Date.parse(l.created_at)) / 86_400_000;
  if (ageDays > 30) s -= 15;
  else if (ageDays > 7) s -= 5;
  return Math.max(0, Math.min(100, s));
}
export function scoreBand(score: number): "hot" | "warm" | "cold" {
  return score >= 60 ? "hot" : score >= 35 ? "warm" : "cold";
}

// ---------- Quotations ----------
export type QuoteItem = { name: string; description?: string; qty: number; price: number; tax: number };
/** Same maths as the database: discount is spread over the lines, tax is charged after discount. */
export function quoteTotals(items: QuoteItem[], discount: number) {
  let subtotal = 0;
  let taxRaw = 0;
  for (const it of items) {
    const qty = Number.isFinite(it.qty) ? Math.max(0, it.qty) : 0;
    const price = Number.isFinite(it.price) ? Math.max(0, it.price) : 0;
    const rate = Number.isFinite(it.tax) ? Math.max(0, it.tax) : 0;
    const line = roundMoney(qty * price);
    subtotal += line;
    taxRaw += (line * rate) / 100;
  }
  subtotal = roundMoney(subtotal);
  const rawDiscount = Number.isFinite(discount) ? Math.max(0, discount) : 0;
  const d = Math.min(rawDiscount, subtotal);
  const tax = subtotal > 0 ? roundMoney((taxRaw * (subtotal - d)) / subtotal) : 0;
  return { subtotal, discount: d, tax, total: roundMoney(subtotal - d + tax), discountTooHigh: rawDiscount > subtotal };
}

/** Parse a user-entered decimal strictly (strips US thousands commas; rejects NaN, negative, scientific or malformed values). */
export function parseStrictDecimal(raw: string): number | null {
  const s = raw.trim().replace(/,/g, "");
  if (!s) return null;
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function formatMoney(n: number, currency = "INR"): string {
  return formatMoneyIntl(n, currency);
}

// ---------- Follow-ups ----------
export type FollowUp = { due_at: string | null; done_at: string | null };
/** overdue: due before now; today: later today (local date of `now` or `today`); upcoming: after today. Done and invalid dates are ignored. */
export function followUpBucket(f: FollowUp, now: Date = new Date(), today?: string): "overdue" | "today" | "upcoming" | null {
  if (!f.due_at || f.done_at) return null;
  const due = Date.parse(f.due_at);
  if (Number.isNaN(due)) return null;
  if (due < now.getTime()) return "overdue";
  const todayStr = today ?? localDateYmd(now);
  return localDateYmd(new Date(due)) <= todayStr ? "today" : "upcoming";
}

// ---------- Reports ----------
export type ReportLead = { status: string; value: number; source: string; created_at: string; won_at: string | null; expected_close: string | null; assigned_staff_id: string | null; branch_id: string | null; lost_reason: string };

/** Won ÷ (won + lost); open leads are not counted yet. Returns 0–100. */
export function conversionRate(leads: { status: string }[]): number {
  const won = leads.filter((l) => l.status === "won").length;
  const closed = won + leads.filter((l) => l.status === "lost").length;
  return closed ? Math.round((won / closed) * 1000) / 10 : 0;
}

/** Open pipeline value and weighted forecast (value × stage probability). */
export function pipelineValue(leads: { status: string; value: number }[]) {
  let open = 0;
  let weighted = 0;
  for (const l of leads) {
    if (!isOpen(l.status)) continue;
    open += l.value;
    weighted += l.value * stageProbability(l.status);
  }
  return { open: roundMoney(open), weighted: roundMoney(weighted) };
}

/** Sum of won value per month ("YYYY-MM") using won_at. */
export function wonByMonth(leads: ReportLead[], months: string[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(months.map((m) => [m, 0]));
  for (const l of leads) {
    if (l.status !== "won" || !l.won_at) continue;
    const m = l.won_at.slice(0, 7);
    if (m in out) out[m] = roundMoney((out[m] ?? 0) + l.value);
  }
  return out;
}

export type GroupRow = { key: string; leads: number; won: number; lost: number; wonValue: number; conversion: number };
export function groupLeads(leads: ReportLead[], by: (l: ReportLead) => string): GroupRow[] {
  const map = new Map<string, { leads: number; won: number; lost: number; wonValue: number }>();
  for (const l of leads) {
    const k = by(l);
    let acc = map.get(k);
    if (!acc) {
      acc = { leads: 0, won: 0, lost: 0, wonValue: 0 };
      map.set(k, acc);
    }
    acc.leads += 1;
    if (l.status === "won") {
      acc.won += 1;
      acc.wonValue += l.value;
    } else if (l.status === "lost") {
      acc.lost += 1;
    }
  }
  return [...map.entries()]
    .map(([key, acc]) => {
      const closed = acc.won + acc.lost;
      return {
        key,
        leads: acc.leads,
        won: acc.won,
        lost: acc.lost,
        wonValue: roundMoney(acc.wonValue),
        conversion: closed ? Math.round((acc.won / closed) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.wonValue - a.wonValue || b.leads - a.leads);
}

export function lastMonths(n: number, from: Date = new Date(), timeZone?: string): string[] {
  let y = from.getFullYear();
  let m = from.getMonth();
  if (timeZone) {
    const ymd = localDateYmd(from, timeZone);
    const [yy, mm] = ymd.split("-").map(Number);
    if (yy && mm) {
      y = yy;
      m = mm - 1;
    }
  }
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/** Percentage of a target reached (0 when no target). */
export function targetProgress(won: number, target: number): number {
  if (!Number.isFinite(won) || !Number.isFinite(target) || target <= 0) return 0;
  return Math.min(999, Math.max(0, Math.round((won / target) * 100)));
}

// ---------- CSV import ----------
/** Minimal CSV parser (auto-detects comma, semicolon or tab delimiter; supports quotes and newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  return parseCsvRows(text).rows;
}

/** Parse a currency/numeric cell handling US thousands commas, European decimal commas, negatives and malformed values. */
function parseCsvMoney(raw: string): number | null {
  const s0 = raw.trim();
  if (!s0) return 0;
  // Parenthesised accounting negative e.g. "(500)"
  if (/^\(.*\)$/.test(s0)) return null;
  const stripped = s0
    .replace(/^(?:rs\.?|inr|usd|eur|gbp|aed|sgd|aud|cad|nzd|chf|jpy|myr|sar|qar|omr|kwd|bhd|[₹$€£¥])\s*/i, "")
    .replace(/\s*(?:rs\.?|inr|usd|eur|gbp|aed|sgd|aud|cad|nzd|chf|jpy|myr|sar|qar|omr|kwd|bhd|[₹$€£¥])$/i, "")
    .replace(/\s+/g, "");
  if (!stripped) return 0;
  if (/[^0-9.,+-]/.test(stripped)) return null;
  let s = stripped;
  if (s.startsWith("-")) return null;
  if (s.startsWith("+")) s = s.slice(1);
  if (!s || /[+-]/.test(s)) return null;
  const hasDot = s.includes(".");
  const hasComma = s.includes(",");
  let normalized = s;
  if (hasDot && hasComma) {
    const lastDot = s.lastIndexOf(".");
    const lastComma = s.lastIndexOf(",");
    if (lastComma > lastDot) {
      // European format: 1.000,50 -> 1000.50
      if (!/^\d{1,3}(\.\d{3})*,\d+$/.test(s)) return null;
      normalized = s.replace(/\./g, "").replace(",", ".");
    } else {
      // US/UK or Indian format: 1,200.50 / 12,34,567.89 -> 1200.50 / 1234567.89
      if (!/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(s) && !/^\d{1,2}(,\d{2})*,\d{3}(\.\d+)?$/.test(s)) return null;
      normalized = s.replace(/,/g, "");
    }
  } else if (hasComma) {
    const commas = s.match(/,/g)?.length ?? 0;
    if (commas === 1) {
      const [intPart = "", decPart = ""] = s.split(",");
      if (!intPart && !decPart) return null;
      normalized = decPart.length === 3 && intPart.length >= 1 && intPart.length <= 3
        ? `${intPart}${decPart}`
        : `${intPart}.${decPart}`;
    } else {
      if (!/^\d{1,3}(,\d{3})+$/.test(s) && !/^\d{1,2}(,\d{2})*,\d{3}$/.test(s)) return null;
      normalized = s.replace(/,/g, "");
    }
  } else if (hasDot) {
    if ((s.match(/\./g)?.length ?? 0) > 1) return null;
  }
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(normalized)) return null;
  const n = Number(normalized);
  if (!Number.isFinite(n) || n < 0 || n >= MAX_LEAD_VALUE) return null;
  return n;
}

function normalizeLeadSource(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_")
    .replace(/[^a-z0-9_]/g, "")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 60);
  return cleaned || "csv_import";
}

function parseLeadDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (iso) {
    const [, y, m, d] = iso;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    return dt.getUTCFullYear() === Number(y) && dt.getUTCMonth() === Number(m) - 1 && dt.getUTCDate() === Number(d)
      ? `${y}-${m}-${d}`
      : null;
  }
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (dmy) {
    const d = dmy[1]!.padStart(2, "0");
    const m = dmy[2]!.padStart(2, "0");
    const y = dmy[3]!;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    return dt.getUTCFullYear() === Number(y) && dt.getUTCMonth() === Number(m) - 1 && dt.getUTCDate() === Number(d)
      ? `${y}-${m}-${d}`
      : null;
  }
  return null;
}

export type LeadEntityType =
  | ""
  | "individual"
  | "business"
  | "b2b2c"
  | "d2c"
  | "b2g"
  | "b2e"
  | "b2b2b";

export type CrmEntityModelMeta = {
  id: Exclude<LeadEntityType, "">;
  code: string;
  label: string;
  shortLabel: string;
  group: "consumer" | "org";
  description: string;
};

/**
 * Single source of truth for CRM relationship models suitable for ReviewGeniePro.
 * Keeps stored "individual" (B2C) and "business" (B2B) IDs backwards-compatible.
 * C2C is intentionally excluded as unsuitable for this business Growth OS platform.
 */
export const CRM_ENTITY_MODELS: readonly CrmEntityModelMeta[] = [
  {
    id: "individual",
    code: "B2C",
    label: "B2C – End customer (Consumer)",
    shortLabel: "B2C",
    group: "consumer",
    description: "Selling directly to individual consumers (walk-in, online, appointment, repeat).",
  },
  {
    id: "business",
    code: "B2B",
    label: "B2B – Business / Organization",
    shortLabel: "B2B",
    group: "org",
    description: "Selling products or services to other businesses, clinics, stores, or agencies.",
  },
  {
    id: "b2b2c",
    code: "B2B2C",
    label: "B2B2C – Partner serving consumers",
    shortLabel: "B2B2C",
    group: "org",
    description: "Serving end customers through another business, franchise, agency, or intermediary.",
  },
  {
    id: "d2c",
    code: "D2C",
    label: "D2C – Direct-to-Consumer brand",
    shortLabel: "D2C",
    group: "consumer",
    description: "Brand or manufacturer selling straight to end buyers online, WhatsApp, or store.",
  },
  {
    id: "b2g",
    code: "B2G",
    label: "B2G – Government / Public sector",
    shortLabel: "B2G",
    group: "org",
    description: "Government departments, municipalities, public agencies, tenders, and compliance.",
  },
  {
    id: "b2e",
    code: "B2E",
    label: "B2E – Employee / Internal program",
    shortLabel: "B2E",
    group: "consumer",
    description: "Products, services, HR benefits, or wellness provided to employees/staff.",
  },
  {
    id: "b2b2b",
    code: "B2B2B",
    label: "B2B2B – Distributor / Reseller network",
    shortLabel: "B2B2B",
    group: "org",
    description: "Distributors, wholesalers, resellers, stockists, and multi-tier channel partners.",
  },
] as const;

export const ENTITY_TYPE_SELECT_OPTIONS: readonly { value: string; label: string }[] = [
  { value: "__none__", label: "Auto-detect" },
  ...CRM_ENTITY_MODELS.map((m) => ({ value: m.id, label: m.label })),
];

export const VALID_ENTITY_TYPE_IDS = new Set<string>(CRM_ENTITY_MODELS.map((m) => m.id));

export function getEntityModelMeta(t: LeadEntityType | string | null | undefined): CrmEntityModelMeta | null {
  if (!t) return null;
  return CRM_ENTITY_MODELS.find((m) => m.id === t) ?? null;
}

export function entityTypeShortLabel(t: LeadEntityType | string | null | undefined): string {
  return getEntityModelMeta(t)?.shortLabel ?? "";
}

export function entityTypeLabel(t: LeadEntityType | string | null | undefined): string {
  return getEntityModelMeta(t)?.label ?? "Auto-detect";
}

export function isOrgEntityType(t: LeadEntityType | string | null | undefined): boolean {
  return getEntityModelMeta(t)?.group === "org";
}

export function isConsumerEntityType(t: LeadEntityType | string | null | undefined): boolean {
  return getEntityModelMeta(t)?.group === "consumer";
}

export function parseEntityType(raw: string): LeadEntityType {
  const s = raw.trim().toLowerCase().replace(/[\s_-]+/g, " ");
  if (!s) return "";
  // Check specific multi-letter models BEFORE broad B2B/B2C tokens!
  if (/\bb2b2c\b|business to business to consumer|intermediary|marketplace partner|agency client/.test(s)) {
    return "b2b2c";
  }
  if (/\bb2b2b\b|business to business to business|distributor|wholesaler|wholesale|reseller|channel partner|stockist|super stockist/.test(s)) {
    return "b2b2b";
  }
  if (/\bb2g\b|business to government|government|public sector|ministry|municipality|panchayat|collectorate|tender|\bpsu\b/.test(s)) {
    return "b2g";
  }
  if (/\bb2e\b|business to employee|employee benefit|employee program|internal staff|\bhr\b program|corporate wellness/.test(s)) {
    return "b2e";
  }
  if (/\bd2c\b|direct to consumer|direct brand|brand direct|ecommerce buyer/.test(s)) {
    return "d2c";
  }
  // C2C is intentionally unsupported for this business Growth OS CRM.
  if (/\bc2c\b|consumer to consumer|peer to peer|\bp2p\b/.test(s)) {
    return "";
  }
  if (/\b(individual|end customer|consumer|personal|person|b2c|retail customer|patient|student|walk in customer)\b/.test(s)) {
    return "individual";
  }
  if (/\b(business|company|org|organisation|organization|b2b|corporate|enterprise|vendor|agency|clinic|shop|store|studio|firm|salon|restaurant|hotel)\b/.test(s)) {
    return "business";
  }
  return "";
}

function parseBoolYes(raw: string): boolean {
  return /^(yes|y|true|1|agreed|opted in|opt in)$/i.test(raw.trim());
}

export type ImportedLead = {
  name: string;
  phone: string;
  email: string;
  interest: string;
  value: number;
  source: string;
  notes?: string;
  expected_close?: string | null;
  consent?: boolean;
  entityType?: LeadEntityType;
  businessCategory?: string;
  contactPerson?: string;
};
export type ParsedLeadsCsv = { leads: ImportedLead[]; skipped: number; skippedInvalid: number; truncated: boolean; headers: string[] };

/** Maps a CSV (first row = headers) to leads with BOM handling, entity support, truncation and invalid-row reporting. */
export function parseLeadsCsv(text: string): ParsedLeadsCsv {
  const [head, ...rows] = parseCsv(text.replace(/^\uFEFF/, ""));
  if (!head) return { leads: [], skipped: 0, skippedInvalid: 0, truncated: false, headers: [] };
  const headers = head.map((x) => x.trim());
  const h = headers.map((x) => x.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " "));
  const findCol = (exact: string[], partial: string[], exclude: string[] = []) => {
    const ok = (x: string) => !exclude.some((ex) => x.includes(ex));
    const ex = h.findIndex((x) => exact.includes(x));
    if (ex >= 0) return ex;
    return h.findIndex((x) => ok(x) && partial.some((p) => x.includes(p)));
  };
  const nameCol = findCol(
    ["name", "full name", "business", "business name", "company", "company name", "shop", "shop name", "store", "store name", "client", "customer", "lead", "contact name", "contact person", "owner", "title", "organization", "org", "party"],
    ["business name", "company name", "contact name", "contact person", "shop name", "store name", "full name", "name", "business", "company", "client", "customer", "owner", "organization"],
    ["email", "phone", "mobile", "number", "whatsapp", "category", "type"],
  );
  const categoryCol = findCol(
    ["business category", "business type", "category", "industry", "vertical", "sector", "segment", "niche"],
    ["business category", "business type", "category", "industry", "vertical", "sector", "niche"],
    ["lead type", "entity type", "contact type", "customer type"],
  );
  const interestCol = findCol(
    ["interest", "interested in", "requirement", "service", "product", "plan", "enquiry", "inquiry"],
    ["interest", "requirement", "service", "product", "enquiry", "inquiry"],
  );
  const contactPersonCol = findCol(
    ["contact person", "owner", "owner name", "decision maker", "primary contact", "attn", "representative"],
    ["contact person", "owner name", "decision maker", "primary contact", "representative"],
  );
  const ci = {
    name: nameCol,
    phone: findCol(
      ["phone", "phone number", "mobile", "mobile number", "whatsapp", "whatsapp number", "contact", "contact number", "contact no", "number", "phone no", "mob", "ph", "tel", "telephone", "cell"],
      ["whatsapp", "mobile", "phone", "telephone", "tel ", "cell", "contact number", "contact no", "number", "mob"],
      ["name", "person", "email", "mail"],
    ),
    email: findCol(["email", "e mail", "email address", "mail"], ["email", "e mail", "mail"]),
    // Keep separate Business Category & Interested In columns distinct; fall back to category only when no interest column exists.
    interest: interestCol >= 0 ? interestCol : categoryCol,
    category: categoryCol >= 0 && categoryCol !== interestCol ? categoryCol : -1,
    contactPerson: contactPersonCol >= 0 && contactPersonCol !== nameCol ? contactPersonCol : -1,
    entityType: findCol(
      ["type", "lead type", "entity type", "contact type", "customer type", "segment type", "b2b b2c"],
      ["lead type", "entity type", "contact type", "customer type", "b2b"],
      ["business type", "category"],
    ),
    value: findCol(["value", "deal value", "amount", "budget", "price"], ["value", "amount", "budget", "price"]),
    source: findCol(["source", "lead source", "channel", "origin"], ["source", "channel", "origin"]),
    notes: findCol(["notes", "note", "remarks", "comments", "description"], ["notes", "remark", "comment"]),
    expectedClose: findCol(["expected close", "close date", "target date", "follow up date"], ["expected close", "close date"]),
    consent: findCol(["consent", "agreed", "agreed to be contacted", "opt in", "opted in", "permission"], ["consent", "agreed", "opt in", "permission"]),
  };
  const truncated = rows.length > MAX_CSV_LEAD_ROWS;
  const leads: ImportedLead[] = [];
  let skipped = 0;
  let skippedInvalid = 0;
  for (const r of rows.slice(0, MAX_CSV_LEAD_ROWS)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const name = get(ci.name).slice(0, 120);
    let phone = get(ci.phone).slice(0, 30);
    let email = get(ci.email).trim().toLowerCase().slice(0, 255);
    // Support combined "contact" columns where some rows hold an email address instead of a phone number
    if (phone.includes("@") && !email) {
      email = phone.trim().toLowerCase().slice(0, 255);
      phone = "";
    }
    const hadInvalidEmail = !!email && !EMAIL_RE.test(email);
    if (hadInvalidEmail) email = "";
    if (!name || (!phone && !email)) {
      skipped++;
      if (hadInvalidEmail && name && !phone) skippedInvalid++;
      continue;
    }
    const parsedValue = parseCsvMoney(get(ci.value));
    if (parsedValue === null) {
      skipped++;
      skippedInvalid++;
      continue;
    }
    const entityType = parseEntityType(get(ci.entityType));
    const businessCategory = get(ci.category).slice(0, LEAD_BUSINESS_CATEGORY_MAX_LEN);
    const contactPerson = get(ci.contactPerson).slice(0, 120);
    const notes = get(ci.notes).slice(0, 2000);
    const expectedClose = parseLeadDate(get(ci.expectedClose));
    const consent = ci.consent >= 0 ? parseBoolYes(get(ci.consent)) : undefined;
    leads.push({
      name,
      phone,
      email,
      interest: get(ci.interest).slice(0, 200),
      value: parsedValue,
      source: normalizeLeadSource(get(ci.source)),
      ...(notes ? { notes } : {}),
      ...(expectedClose ? { expected_close: expectedClose } : {}),
      ...(consent !== undefined ? { consent } : {}),
      ...(entityType ? { entityType } : {}),
      ...(businessCategory ? { businessCategory } : {}),
      ...(contactPerson ? { contactPerson } : {}),
    });
  }
  return { leads, skipped, skippedInvalid, truncated, headers };
}

/** Backwards-compatible wrapper over `parseLeadsCsv`. */
export function csvToLeads(text: string): { leads: ImportedLead[]; skipped: number; headers: string[] } {
  const { leads, skipped, headers } = parseLeadsCsv(text);
  return { leads, skipped, headers };
}

export const LEAD_BUSINESS_NAME_MAX_LEN = 120;
export const LEAD_BUSINESS_CATEGORY_MAX_LEN = 60;
export const LEAD_CONTACT_PERSON_MAX_LEN = 120;
export const LEAD_ENTITY_CUSTOM_KEYS = new Set([
  "entity_type",
  "entitytype",
  "recipient_type",
  "contact_type",
  "contact_person",
  "contactperson",
  "business_name",
  "business_category",
  "company",
  "category",
  "businessname",
  "businesscategory",
  "business_type",
  "businesstype",
]);

function readCustomString(obj: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

/** Reads optional unified entity metadata (`entity_type`, `business_name`, `business_category`, `contact_person`) stored in `custom`. */
export function readLeadEntityInfo(custom: unknown): {
  entityType: LeadEntityType;
  businessName: string;
  businessCategory: string;
  contactPerson: string;
} {
  if (!custom || typeof custom !== "object" || Array.isArray(custom)) {
    return { entityType: "", businessName: "", businessCategory: "", contactPerson: "" };
  }
  const obj = custom as Record<string, unknown>;
  return {
    entityType: parseEntityType(
      readCustomString(obj, ["entity_type", "entityType", "recipient_type", "contact_type"]),
    ),
    businessName: readCustomString(obj, ["business_name", "company", "businessName"]).slice(
      0,
      LEAD_BUSINESS_NAME_MAX_LEN,
    ),
    businessCategory: readCustomString(obj, [
      "business_category",
      "category",
      "businessCategory",
      "business_type",
      "businessType",
    ]).slice(0, LEAD_BUSINESS_CATEGORY_MAX_LEN),
    contactPerson: readCustomString(obj, ["contact_person", "contactPerson"]).slice(
      0,
      LEAD_CONTACT_PERSON_MAX_LEN,
    ),
  };
}

/** Merges unified entity metadata into `leads.custom`/`customers.custom` while preserving unrelated keys. */
export function mergeLeadEntityCustom(
  existing: unknown,
  info: {
    entityType?: LeadEntityType;
    businessName?: string;
    businessCategory?: string;
    contactPerson?: string;
  },
): Record<string, string | number | boolean | null> {
  const base: Record<string, unknown> =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {};
  // Normalize away alias keys so clearing/updating never leaves stale values behind.
  for (const k of Object.keys(base)) {
    if (LEAD_ENTITY_CUSTOM_KEYS.has(k.toLowerCase())) delete base[k];
  }
  const et = info.entityType && VALID_ENTITY_TYPE_IDS.has(info.entityType) ? info.entityType : "";
  const bn = (info.businessName ?? "").trim().slice(0, LEAD_BUSINESS_NAME_MAX_LEN);
  const bc = (info.businessCategory ?? "").trim().slice(0, LEAD_BUSINESS_CATEGORY_MAX_LEN);
  const cp = (info.contactPerson ?? "").trim().slice(0, LEAD_CONTACT_PERSON_MAX_LEN);
  if (et) base["entity_type"] = et;
  if (bn) base["business_name"] = bn;
  if (bc) base["business_category"] = bc;
  if (cp) base["contact_person"] = cp;
  return base as Record<string, string | number | boolean | null>;
}
