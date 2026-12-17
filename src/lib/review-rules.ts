// Business rules for the customer review flow and dashboards. Pure functions so they can be tested.

export type Gender = "Male" | "Female" | "";

export const REVIEW_DRAFT_MAX_CHARS = 4000;

/** Matches PostgreSQL char_length so emoji and other supplementary characters count as one character. */
export function reviewDraftTextFits(text: string): boolean {
  return Array.from(text).length <= REVIEW_DRAFT_MAX_CHARS;
}

/** AI access is allowed only when its rate or quota check explicitly returns true without an error. */
export function aiGatePassed(result: unknown, error: unknown): boolean {
  return error == null && result === true;
}

export type StaffMember = { name: string; gender: string; role: string };

export type ServiceItem = {
  id: string;
  emoji: string;
  name: string;
  description: string;
  service_type: string;
  service_category: string;
  sub_services: string[];
  department_id?: string | null;
};

export type SubscriptionStatus = "active" | "demo" | "expired" | "inactive";

/** Platform account status set by the admin. Only "active" businesses show their public review page. */
export const ACCOUNT_STATUSES = ["active", "pending", "suspended", "inactive", "archived"] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

/**
 * Ratings of 1–3 show the private feedback form first; 4–5 show the review writer first.
 * No review gating: every rating still gets the public Google review link and may use the writer.
 */
export const PRIVATE_FEEDBACK_MAX_RATING = 3;

export function isPrivateFeedbackRating(rating: number): boolean {
  return rating >= 1 && rating <= PRIVATE_FEEDBACK_MAX_RATING;
}

/** Days a new business can collect reviews before an admin activates it. */
export const DEMO_LENGTH_DAYS = 7;

export function demoEndDateFrom(today: Date, days = DEMO_LENGTH_DAYS): string {
  const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type Availability =
  | { available: true; demoDaysLeft: number | null }
  | { available: false; reason: "expired" | "inactive" | "demo_ended" | "account_paused" };

/**
 * Whether a business's customer page is open. Active always works; demo works until the end
 * date (inclusive); expired and inactive never work. Warn when a demo has 7 days or less left.
 */
export function businessAvailability(
  status: SubscriptionStatus,
  demoEndDate: string | null,
  today: Date,
  accountStatus: AccountStatus = "active",
): Availability {
  if (accountStatus !== "active") return { available: false, reason: "account_paused" };
  if (status === "active") return { available: true, demoDaysLeft: null };
  if (status === "expired") return { available: false, reason: "expired" };
  if (status === "inactive") return { available: false, reason: "inactive" };
  if (!demoEndDate) return { available: true, demoDaysLeft: null };
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const end = Date.parse(`${demoEndDate}T00:00:00Z`);
  const daysLeft = Math.round((end - todayUtc) / 86_400_000);
  if (daysLeft < 0) return { available: false, reason: "demo_ended" };
  return { available: true, demoDaysLeft: daysLeft };
}

export type SetupStatus = "Setup Completed" | "Partially Setup" | "Un-setup / Empty";

/** Admin list classification. A business with no name yet counts as un-setup. */
export function classifySetup(b: { name: string; setup_completed: boolean }): SetupStatus {
  if (b.setup_completed) return "Setup Completed";
  if (!b.name.trim()) return "Un-setup / Empty";
  return "Partially Setup";
}

const FEMALE_WORDS = /\b(women|woman|womens|female|ladies|lady)\b/i;
const MALE_WORDS = /\b(men|man|mens|male|gents|gent)\b/i;

/**
 * For gender-specific businesses, hide services clearly meant for the other gender.
 * Uses whole words so "women" is never mistaken for "men". Never re-introduces excluded services.
 */
export function filterServicesForGender<T extends { name: string }>(
  services: T[],
  gender: Gender,
  isGenderSpecific: boolean,
): T[] {
  if (!isGenderSpecific || !gender) return services;
  const exclude = gender === "Male" ? FEMALE_WORDS : MALE_WORDS;
  return services.filter((s) => !exclude.test(s.name));
}

/**
 * When a scanned staff member belongs to a department, show only services assigned to that
 * department (plus business-wide services with no department set).
 */
export function filterServicesForDepartment<T extends { department_id?: string | null }>(
  services: T[],
  departmentId: string | null | undefined,
): T[] {
  if (!departmentId) return services;
  return services.filter((s) => !s.department_id || s.department_id === departmentId);
}

/**
 * Staff is only mentioned when the customer confirms who helped them. Returns that person from the
 * business's own team list (so the name and configured gender are real), or null.
 */
export function confirmedStaff(staff: StaffMember[], confirmedName: string | null | undefined): StaffMember | null {
  if (!confirmedName) return null;
  return staff.find((m) => m.name.trim() && m.name === confirmedName) ?? null;
}

export function respectfulTitle(m: StaffMember): string {
  const role = m.role.toLowerCase();
  if (role.includes("dr.") || role.includes("doctor") || role.includes("dentist")) return "Dr.";
  if (m.gender.toLowerCase() === "male") return "Mr.";
  if (m.gender.toLowerCase() === "female") return "Ms.";
  return "";
}

export function joinList(items: string[]): string {
  const u = [...new Set(items.map((x) => x.trim()).filter(Boolean))];
  if (u.length <= 1) return u[0] ?? "";
  return `${u.slice(0, -1).join(", ")} and ${u[u.length - 1]}`;
}

const selectionKey = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase();

/**
 * The names a review may mention: for each chosen service, the specific items picked under it replace
 * the service's own name (the main category is never named next to its item); a service with no item
 * picked keeps its name. Works on the owner's own hierarchy, so it holds for any trade and language.
 */
export function specificSelection(
  chosen: Pick<ServiceItem, "name" | "sub_services">[],
  chosenSubs: string[],
): string[] {
  const picked = new Set(chosenSubs);
  const seen = new Set<string>();
  const names: string[] = [];
  for (const service of chosen) {
    const own = service.sub_services.filter((x) => picked.has(x));
    for (const raw of own.length ? own : [service.name]) {
      const name = raw.trim().replace(/\s+/g, " ");
      const key = selectionKey(name);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      names.push(name);
    }
  }
  return names;
}

/**
 * The "services experienced" phrase: only the services and items the customer picked, never extras.
 * Sub-services are kept only when they belong to one of the chosen services, and a chosen item
 * stands in for its main category instead of being listed beside it.
 */
export function describeSelection(
  chosen: Pick<ServiceItem, "name" | "sub_services">[],
  chosenSubs: string[],
): { combined: string; subServices: string[]; primary: string } {
  const allowed = new Set(chosen.flatMap((s) => s.sub_services));
  const subs = [...new Set(chosenSubs.filter((x) => allowed.has(x)))];
  const names = specificSelection(chosen, subs);
  return { combined: joinList(names), subServices: subs, primary: names[0] ?? "" };
}

/** Owner dashboard numbers: 4+ star count, 1–2 star "low" count, average to one decimal. */
export function feedbackStats(ratings: number[]) {
  const total = ratings.length;
  const avg = total ? Math.round((ratings.reduce((a, b) => a + b, 0) / total) * 10) / 10 : 0;
  return {
    total,
    average: avg,
    high: ratings.filter((r) => r >= 4).length,
    low: ratings.filter((r) => r <= 2).length,
  };
}

export type ReviewDestination = { url: string; kind: "google_review" | "manual" | "maps_search" };

/** Place ID → official write-review page; else the owner's manual link; else a labelled Maps search. */
export function reviewDestination(
  placeId: string,
  manualUrl: string,
  name: string,
  location: string,
): ReviewDestination {
  if (placeId.trim()) {
    return {
      url: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId.trim())}`,
      kind: "google_review",
    };
  }
  if (/^https:\/\/\S+$/i.test(manualUrl.trim())) return { url: manualUrl.trim(), kind: "manual" };
  return {
    url: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${location}`.trim())}`,
    kind: "maps_search",
  };
}

/** Stored language IDs (never rename one); people see `languageLabel(id)` from `language-script.ts`. */
export const REVIEW_LANGUAGES = [
  "English", "Indian English",
  "Telugu", "Telugu (Roman script)", "Telugu + English",
  "Hindi", "Hindi (Roman script)", "Hinglish (Hindi + English)",
  "Tamil", "Tamil (Roman script)", "Tanglish (Tamil + English)",
  "Kannada", "Kannada (Roman script)", "Kannada + English",
  "Malayalam", "Malayalam (Roman script)", "Malayalam + English",
  "Bengali", "Marathi", "Gujarati", "Punjabi", "Odia", "Assamese", "Urdu", "Konkani", "Sanskrit", "Nepali",
] as const;

/** Mixed-language and Romanized styles can be switched off by the owner as one group. */
export function isMixedLanguage(language: string): boolean {
  return language.includes("+") || language.includes("Roman") || language.startsWith("Hinglish");
}

export type ReviewSettings = {
  defaultLanguage: string;
  allowedLanguages: string[];
  allowMixed: boolean;
  defaultTone: string;
  allowToneChoice: boolean;
  defaultLength: string;
  allowLengthChoice: boolean;
  angles: string[];
};

export const DEFAULT_REVIEW_SETTINGS: ReviewSettings = {
  defaultLanguage: "English",
  allowedLanguages: [],
  allowMixed: true,
  defaultTone: "natural",
  allowToneChoice: true,
  defaultLength: "medium",
  allowLengthChoice: true,
  angles: [],
};

/** Languages a customer may pick: the owner's list (empty = all), minus mixed styles if switched off. Never empty. */
export function languagesFor(s: Pick<ReviewSettings, "allowedLanguages" | "allowMixed" | "defaultLanguage">): string[] {
  let list: string[] = [...REVIEW_LANGUAGES];
  if (s.allowedLanguages.length) list = list.filter((l) => s.allowedLanguages.includes(l));
  if (!s.allowMixed) list = list.filter((l) => !isMixedLanguage(l));
  if (!list.length) list = ["English"];
  if (list.includes(s.defaultLanguage)) list = [s.defaultLanguage, ...list.filter((l) => l !== s.defaultLanguage)];
  return list;
}

/** What the server actually uses: the customer's choice only where the owner allows it, otherwise the defaults. */
export function resolveWriterChoice(
  s: ReviewSettings,
  requested: { language: string; tone: string; length: string },
): { language: string; tone: ReviewTone; length: ReviewLength } {
  const langs = languagesFor(s);
  const toneIds = REVIEW_TONES.map((t) => t.id as string);
  const lengthIds = REVIEW_LENGTHS_OPTIONS.map((l) => l.id as string);
  const defTone = (toneIds.includes(s.defaultTone) ? s.defaultTone : "natural") as ReviewTone;
  const defLength = (lengthIds.includes(s.defaultLength) ? s.defaultLength : "medium") as ReviewLength;
  return {
    language: langs.includes(requested.language) ? requested.language : langs[0]!,
    tone: s.allowToneChoice && toneIds.includes(requested.tone) ? (requested.tone as ReviewTone) : defTone,
    length: s.allowLengthChoice && lengthIds.includes(requested.length) ? (requested.length as ReviewLength) : defLength,
  };
}

export type ChecklistItem = { id: string; section: string; label: string; service_id: string | null; enabled: boolean };

/** Checklist options shown for the chosen services: general ones plus ones linked to a chosen service. */
export function checklistForServices<T extends Pick<ChecklistItem, "service_id" | "enabled">>(items: T[], chosenServiceIds: string[]): T[] {
  return items.filter((i) => i.enabled && (!i.service_id || chosenServiceIds.includes(i.service_id)));
}

/** Labels of the options the customer really ticked, checked against the business's own list. */
export function pickedChecklistLabels(items: ChecklistItem[], pickedIds: string[], chosenServiceIds: string[]): string[] {
  const visible = checklistForServices(items, chosenServiceIds);
  return [...new Set(visible.filter((i) => pickedIds.includes(i.id)).map((i) => i.label))];
}

const PROFILE_FIELDS = ["name", "description", "address", "city", "state", "postal_code", "phone", "business_email", "logo_url"] as const;
/** Business profile completion in percent, plus the labels of what is still missing. */
export function profileCompletion(b: Record<(typeof PROFILE_FIELDS)[number], string> & { google_place_id: string; manual_review_url: string }) {
  const missing: string[] = PROFILE_FIELDS.filter((f) => !String(b[f] ?? "").trim()).map((f) => f.replace("_", " "));
  if (!b.google_place_id.trim() && !b.manual_review_url.trim()) missing.push("google review link");
  const total = PROFILE_FIELDS.length + 1;
  return { percent: Math.round(((total - missing.length) / total) * 100), missing };
}

export const REVIEW_TONES = [
  { id: "natural", label: "Natural & conversational" },
  { id: "friendly", label: "Friendly" },
  { id: "professional", label: "Professional" },
  { id: "simple", label: "Simple" },
  { id: "detailed", label: "Detailed" },
  { id: "short_impactful", label: "Short & impactful" },
  { id: "emotional", label: "Emotional but authentic" },
  { id: "formal", label: "Formal" },
] as const;

export const REVIEW_LENGTHS_OPTIONS = [
  { id: "short", label: "Short" },
  { id: "medium", label: "Medium" },
  { id: "long", label: "Long" },
] as const;

export type ReviewLength = (typeof REVIEW_LENGTHS_OPTIONS)[number]["id"];
export type ReviewTone = (typeof REVIEW_TONES)[number]["id"];

/** A draft needs something real to go on: at least one chosen service or the customer's own words. */
export const MIN_EXPERIENCE_LENGTH = 10;
export function hasEnoughToWrite(serviceCount: number, experience: string, checklistCount = 0): boolean {
  return serviceCount > 0 || checklistCount > 0 || experience.trim().length >= MIN_EXPERIENCE_LENGTH;
}

/** Private feedback contact details are optional, but required (one valid email or phone) when the customer asks to be contacted. */
export function contactDetailsOk(consent: boolean, email: string, phone: string): boolean {
  const e = email.trim();
  const p = phone.trim();
  if (e && !EMAIL_RE.test(e)) return false;
  if (p && !PHONE_RE.test(p)) return false;
  return !consent || !!(e || p);
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^\+?[\d\s\-()]{8,20}$/;
export const MIN_COMMENT_LENGTH = 10;
