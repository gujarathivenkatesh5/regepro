import { formatMoneyIntl } from "./world-locale";
// Stage 3 CRM rules: pipeline stages, lead score, duplicates, quotation totals, follow-up buckets and sales reports.
// The database applies the same quotation maths (quotations_calc) — change both together.
// Covered by src/test/crm-rules.test.ts.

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
  if (l.email.includes("@")) s += 10;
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
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
/** Same maths as the database: discount is spread over the lines, tax is charged after discount. */
export function quoteTotals(items: QuoteItem[], discount: number) {
  let subtotal = 0;
  let taxRaw = 0;
  for (const it of items) {
    const line = r2(it.qty * it.price);
    subtotal += line;
    taxRaw += (line * it.tax) / 100;
  }
  subtotal = r2(subtotal);
  const d = Math.min(Math.max(0, discount), subtotal);
  const tax = subtotal > 0 ? r2((taxRaw * (subtotal - d)) / subtotal) : 0;
  return { subtotal, discount: d, tax, total: r2(subtotal - d + tax), discountTooHigh: discount > subtotal };
}

export function formatMoney(n: number, currency = "INR"): string {
  return formatMoneyIntl(n, currency);
}

// ---------- Follow-ups ----------
export type FollowUp = { due_at: string | null; done_at: string | null };
/** overdue: due before now; today: later today (local date of `now`); upcoming: after today. Done items are ignored. */
export function followUpBucket(f: FollowUp, now: Date = new Date(), today: string = now.toISOString().slice(0, 10)): "overdue" | "today" | "upcoming" | null {
  if (!f.due_at || f.done_at) return null;
  const due = Date.parse(f.due_at);
  if (due < now.getTime()) return "overdue";
  return f.due_at.slice(0, 10) <= today ? "today" : "upcoming";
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
  return { open: r2(open), weighted: r2(weighted) };
}

/** Sum of won value per month ("YYYY-MM") using won_at. */
export function wonByMonth(leads: ReportLead[], months: string[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(months.map((m) => [m, 0]));
  for (const l of leads) {
    if (l.status !== "won" || !l.won_at) continue;
    const m = l.won_at.slice(0, 7);
    if (m in out) out[m] = r2((out[m] ?? 0) + l.value);
  }
  return out;
}

export type GroupRow = { key: string; leads: number; won: number; lost: number; wonValue: number; conversion: number };
export function groupLeads(leads: ReportLead[], by: (l: ReportLead) => string): GroupRow[] {
  const map = new Map<string, ReportLead[]>();
  for (const l of leads) {
    const k = by(l);
    map.set(k, [...(map.get(k) ?? []), l]);
  }
  return [...map.entries()]
    .map(([key, ls]) => ({
      key,
      leads: ls.length,
      won: ls.filter((l) => l.status === "won").length,
      lost: ls.filter((l) => l.status === "lost").length,
      wonValue: r2(ls.filter((l) => l.status === "won").reduce((a, l) => a + l.value, 0)),
      conversion: conversionRate(ls),
    }))
    .sort((a, b) => b.wonValue - a.wonValue || b.leads - a.leads);
}

export function lastMonths(n: number, from: Date = new Date()): string[] {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/** Percentage of a target reached (0 when no target). */
export function targetProgress(won: number, target: number): number {
  return target > 0 ? Math.min(999, Math.round((won / target) * 100)) : 0;
}

// ---------- CSV import ----------
/** Minimal CSV parser (auto-detects comma, semicolon or tab delimiter; supports quotes and newlines inside quotes). */
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, "");
  const firstLine = s.split(/\r?\n/, 1)[0] ?? "";
  let delimiter = ",";
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  let inQ = false;
  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i]!;
    if (ch === '"') inQ = !inQ;
    else if (!inQ) {
      if (ch === ",") commas++;
      else if (ch === ";") semis++;
      else if (ch === "\t") tabs++;
    }
  }
  if (tabs > commas && tabs > semis) delimiter = "\t";
  else if (semis > commas) delimiter = ";";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (q) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delimiter) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export type ImportedLead = { name: string; phone: string; email: string; interest: string; value: number; source: string };
/** Maps a CSV (first row = headers) to leads; recognises common name/business/contact/phone/mobile/email/interest/value/source headers. */
export function csvToLeads(text: string): { leads: ImportedLead[]; skipped: number; headers: string[] } {
  const [head, ...rows] = parseCsv(text);
  if (!head) return { leads: [], skipped: 0, headers: [] };
  const headers = head.map((x) => x.trim());
  const h = headers.map((x) => x.toLowerCase().replace(/[_-]+/g, " ").replace(/\s+/g, " "));
  const findCol = (exact: string[], partial: string[], exclude: string[] = []) => {
    const ok = (x: string) => !exclude.some((ex) => x.includes(ex));
    const ex = h.findIndex((x) => exact.includes(x));
    if (ex >= 0) return ex;
    return h.findIndex((x) => ok(x) && partial.some((p) => x.includes(p)));
  };
  const ci = {
    name: findCol(
      ["name", "full name", "business", "business name", "company", "company name", "shop", "shop name", "store", "store name", "client", "customer", "lead", "contact name", "contact person", "owner", "title", "organization", "org", "party"],
      ["business name", "company name", "contact name", "contact person", "shop name", "store name", "full name", "name", "business", "company", "client", "customer", "owner", "organization"],
      ["email", "phone", "mobile", "number", "whatsapp"],
    ),
    phone: findCol(
      ["phone", "phone number", "mobile", "mobile number", "whatsapp", "whatsapp number", "contact", "contact number", "contact no", "number", "phone no", "mob", "ph", "tel", "telephone", "cell"],
      ["whatsapp", "mobile", "phone", "telephone", "tel ", "cell", "contact number", "contact no", "number", "mob"],
      ["name", "person", "email", "mail"],
    ),
    email: findCol(["email", "e mail", "email address", "mail"], ["email", "e mail", "mail"]),
    interest: findCol(
      ["interest", "interested in", "requirement", "service", "category", "industry", "product", "plan"],
      ["interest", "requirement", "service", "category", "industry", "product"],
    ),
    value: findCol(["value", "deal value", "amount", "budget", "price"], ["value", "amount", "budget", "price"]),
    source: findCol(["source", "lead source", "channel", "origin"], ["source", "channel", "origin"]),
  };
  const leads: ImportedLead[] = [];
  let skipped = 0;
  for (const r of rows.slice(0, 2000)) {
    const get = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    const name = get(ci.name).slice(0, 120);
    let phone = get(ci.phone).slice(0, 30);
    let email = get(ci.email).slice(0, 255);
    // Support combined "contact" columns where some rows hold an email address instead of a phone number
    if (phone.includes("@") && !email) {
      email = phone.slice(0, 255);
      phone = "";
    }
    if (!name || (!phone && !email)) { skipped++; continue; }
    const v = Number(get(ci.value).replace(/[^\d.]/g, ""));
    leads.push({ name, phone, email, interest: get(ci.interest).slice(0, 200), value: Number.isFinite(v) ? v : 0, source: get(ci.source).slice(0, 60) || "csv_import" });
  }
  return { leads, skipped, headers };
}
