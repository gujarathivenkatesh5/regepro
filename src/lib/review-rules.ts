import { languageMode } from "./language-script";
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

const KIDS_WORDS = /\b(kids?|kiddie|kiddos?|child(?:ren)?'?s?|childrens|baby|babies|newborns?|infants?|toddlers?|preteens?|juniors?|teens?|tots?|little\s+ones?|pediatr\w*|paediatr\w*|pedodont\w*|boys?|girls?)\b/i;
const FEMALE_WORDS = /\b(women|woman|womens|female|ladies|lady|bridal|bride|saree|lehenga|mehendi|maternity|gynec\w*|gynae\w*|obstet\w*|womenswear|ladieswear|bikini|brazilian\s+wax|threading)\b/i;
const MALE_WORDS = /\b(men|man|mens|male|gents|gent|groom|beard|shav(?:e|ing)|moustache|mustache|menswear|barber\w*)\b/i;
const UNISEX_OVERRIDE = /\b(unisex|all\s+genders?|both\s+men\s+(?:and|&)\s+women|men\s+(?:and|&)\s+women|women\s+(?:and|&)\s+men|men\s*(?:and|&)\s*ladies|ladies\s*(?:and|&)\s*men|gents\s*(?:and|&)\s*ladies|ladies\s*(?:and|&)\s*gents|couples?|family|bridal\s*(?:and|&)\s*groom|groom\s*(?:and|&)\s*bridal)\b/i;
const NEUTRAL_SERVICE_CATEGORIES = new Set(["general", "veg", "non-veg"]);

export type ServiceGenderTag = "male" | "female" | "kids" | "unisex" | "general";

/** Classifies any service or sub-service text into male, female, kids, explicit unisex, or shared general. */
export function classifyTextGender(text: string): ServiceGenderTag {
  const clean = text.trim();
  if (!clean) return "general";
  if (UNISEX_OVERRIDE.test(clean)) return "unisex";
  const hasFemale = FEMALE_WORDS.test(clean);
  const hasMale = MALE_WORDS.test(clean);
  const hasKids = KIDS_WORDS.test(clean);
  // Men & Women together -> unisex (or kids if kids-focused).
  if (hasFemale && hasMale) return hasKids ? "kids" : "unisex";
  // Adult-specific words take precedence (e.g. "Men & Kids Cut" -> male, "Women & Kids" -> female).
  if (hasFemale) return "female";
  if (hasMale) return "male";
  // All kids services — including Kids, Children's, Baby, Newborn, Toddler, Boys, and Girls — show for both genders.
  if (hasKids) return "kids";
  return "general";
}

/** True when a service name or any of its sub-services belongs to kids/boys/girls/baby/pediatric. */
export function serviceIncludesKids(service: { name: string; service_category?: string | null; sub_services?: string[] | null }): boolean {
  if (classifyServiceGender(service) === "kids") return true;
  return (service.sub_services ?? []).some((sub) => classifyTextGender(sub) === "kids");
}

/** Returns "male", "female", "kids", "unisex" (explicitly shared), or "general" (untagged) without guessing. */
export function classifyServiceGender(service: { name: string; service_category?: string | null }): ServiceGenderTag {
  const cat = (service.service_category ?? "").trim();
  const catPart = cat && !NEUTRAL_SERVICE_CATEGORIES.has(cat.toLowerCase()) ? cat : "";
  return classifyTextGender(`${catPart} ${service.name}`);
}

/** Canonicalizes service billing/visit type to "repeat" or "one-time". */
export function normalizeServiceType(raw: unknown): "repeat" | "one-time" {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return s === "one-time" || s === "onetime" || s === "one time" || s === "single" ? "one-time" : "repeat";
}

/** Canonicalizes dietary/service category to "General", "Veg", or "Non-Veg". */
export function normalizeServiceCategory(raw: unknown): "General" | "Veg" | "Non-Veg" {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s === "veg" || s === "vegetarian") return "Veg";
  if (s === "non-veg" || s === "non veg" || s === "nonveg" || s === "non-vegetarian") return "Non-Veg";
  return "General";
}

export type EffectiveServiceType = "repeat" | "one-time" | "mixed" | "";

/** Order-independent effective service type across all selected services. */
export function resolveEffectiveServiceType(services: ReadonlyArray<{ service_type?: string | null }>): EffectiveServiceType {
  if (services.length === 0) return "";
  let hasOneTime = false;
  let hasRepeat = false;
  for (const s of services) {
    if (normalizeServiceType(s.service_type) === "one-time") hasOneTime = true;
    else hasRepeat = true;
  }
  if (hasOneTime && hasRepeat) return "mixed";
  return hasOneTime ? "one-time" : "repeat";
}

export type EffectiveServiceCategory = "General" | "Veg" | "Non-Veg" | "Veg & Non-Veg";

/** Order-independent effective dietary category across all selected services. */
export function resolveEffectiveServiceCategory(services: ReadonlyArray<{ service_category?: string | null }>): EffectiveServiceCategory {
  let hasVeg = false;
  let hasNonVeg = false;
  for (const s of services) {
    const c = normalizeServiceCategory(s.service_category);
    if (c === "Veg") hasVeg = true;
    else if (c === "Non-Veg") hasNonVeg = true;
  }
  if (hasVeg && hasNonVeg) return "Veg & Non-Veg";
  if (hasVeg) return "Veg";
  if (hasNonVeg) return "Non-Veg";
  return "General";
}

/**
 * For gender-specific businesses, hides ONLY services and sub-services exclusively meant for
 * the opposite adult gender. Shared/general services (e.g. Hair Spa, Facial, Lab Tests), explicit
 * Unisex services, and ALL kids services (Kids, Children's, Baby, Newborn, Boys, Girls, Pediatric)
 * stay visible for BOTH Men's and Women's. Never re-introduces excluded services.
 */
export function filterServicesForGender<
  T extends { name: string; service_category?: string | null; sub_services?: string[] | null },
>(
  services: T[],
  gender: Gender,
  isGenderSpecific: boolean,
): T[] {
  if (!isGenderSpecific || !gender) return services;
  const exclude: "male" | "female" = gender === "Male" ? "female" : "male";

  const out: T[] = [];
  for (const s of services) {
    if (classifyServiceGender(s) === exclude) continue;
    const rawSubs = Array.isArray(s.sub_services) ? s.sub_services : null;
    if (!rawSubs || rawSubs.length === 0) {
      out.push(s);
      continue;
    }
    const keptSubs = rawSubs.filter((sub) => classifyTextGender(sub) !== exclude);
    // If every sub-service belonged strictly to the opposite gender, hide the parent row too.
    if (keptSubs.length === 0) continue;
    out.push(keptSubs.length === rawSubs.length ? s : { ...s, sub_services: keptSubs });
  }
  return out;
}

/**
 * For gender-specific businesses, shows ONLY staff whose configured gender matches the
 * customer's selected gender (strict safety filter: hides opposite-gender, Non-binary,
 * and unrecorded-gender staff whenever a specific gender is selected). Returns all staff
 * when the business is not gender-specific or when the customer picks "Show all" ("").
 */
export function filterStaffForGender<T extends Pick<StaffMember, "gender">>(
  staff: T[],
  gender: Gender,
  isGenderSpecific: boolean,
): T[] {
  if (!isGenderSpecific || !gender) return staff;
  const target = gender.toLowerCase();
  return staff.filter((m) => (m.gender ?? "").trim().toLowerCase() === target);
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
 * Builds the selectable staff list for a business. If the primary person (`ownerName`) already appears
 * in `team` (case-insensitive), their team row and custom role are used without prepending a duplicate
 * hardcoded "Owner" entry.
 */
export function buildStaffList(
  ownerName: string | null | undefined,
  ownerGender: string | null | undefined,
  team: StaffMember[],
): StaffMember[] {
  const cleanTeam: StaffMember[] = [];
  const indexByKey = new Map<string, number>();
  for (const raw of team) {
    const name = raw.name.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const gender = raw.gender.trim();
    const role = raw.role.trim();
    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      const existing = cleanTeam[existingIdx]!;
      cleanTeam[existingIdx] = {
        name: existing.name,
        gender: existing.gender || gender,
        role: existing.role || role,
      };
      continue;
    }
    indexByKey.set(key, cleanTeam.length);
    cleanTeam.push({ name, gender, role });
  }
  const owner = (ownerName ?? "").trim();
  if (!owner) return cleanTeam;
  const ownerKey = owner.toLowerCase();
  const cleanOwnerGender = (ownerGender ?? "").trim();
  const ownerIdx = indexByKey.get(ownerKey);
  if (ownerIdx !== undefined) {
    const match = cleanTeam[ownerIdx]!;
    if (!match.gender && cleanOwnerGender) {
      cleanTeam[ownerIdx] = { ...match, gender: cleanOwnerGender };
    }
    return cleanTeam;
  }
  return [{ name: owner, gender: cleanOwnerGender, role: "Owner" }, ...cleanTeam];
}

/**
 * Staff is only mentioned when the customer confirms who helped them. Returns that person from the
 * business's own team list (so the name and configured gender are real), or null.
 */
export function confirmedStaff(staff: StaffMember[], confirmedName: string | null | undefined): StaffMember | null {
  const target = (confirmedName ?? "").trim().toLowerCase();
  if (!target) return null;
  return staff.find((m) => m.name.trim().toLowerCase() === target) ?? null;
}

/** Maximum staff members a customer may credit in one review draft. */
export const MAX_SELECTED_STAFF = 6;

/** Validates multiple confirmed staff names against the business's real team list (deduplicated). */
export function confirmedStaffList(
  staff: StaffMember[],
  confirmedNames: ReadonlyArray<string | null | undefined>,
  max = MAX_SELECTED_STAFF,
): StaffMember[] {
  const out: StaffMember[] = [];
  const seen = new Set<string>();
  for (const raw of confirmedNames) {
    const clean = (raw ?? "").trim().toLowerCase();
    if (!clean) continue;
    const hit = staff.find((m) => m.name.trim().toLowerCase() === clean);
    if (!hit) continue;
    const key = hit.name.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
    if (out.length >= max) break;
  }
  return out;
}

/** Formats confirmed staff names for the existing single `staff_name` database text column. */
export function formatStaffNames(members: ReadonlyArray<Pick<StaffMember, "name">>, maxChars = 100): string {
  const joined = [...new Set(members.map((m) => m.name.trim()).filter(Boolean))].join(", ");
  return joined.length <= maxChars ? joined : joined.slice(0, maxChars).replace(/,\s*[^,]*$/, "").trim();
}

const DOCTOR_ROLE_RE =
  /\b(dr\.?|doctor|dentist|orthodontist|endodontist|periodontist|prosthodontist|pedodontist|implantologist|oral\s+surgeon|bds|mds|mbbs|dnb|surgeon|physician|pediatrician|gynecologist|dermatologist|cardiologist|neurologist|orthopedic|ophthalmologist|psychiatrist|radiologist|pathologist|ent\s+specialist|ayurvedic|homeopathy|veterinarian)\b/i;
const CLINICAL_DEGREE_RE =
  /\b(mbbs|bds|mds|dnb|surgeon|doctor|clinic|hospital|dental|ortho\w*|endo\w*|perio\w*|prostho\w*|physician|dentist|pediatr\w*|gynec\w*|cardio\w*|derma\w*)\b/i;
const STANDALONE_MD_MS_RE = /\b(md|ms)\b/i;
const CORPORATE_MD_RE = /\b(managing\s+director|ceo|founder|director|executive|partner|chairman|proprietor|manager)\b/i;

export function respectfulTitle(m: StaffMember): string {
  const role = m.role.toLowerCase();
  if (
    DOCTOR_ROLE_RE.test(role) ||
    (STANDALONE_MD_MS_RE.test(role) && CLINICAL_DEGREE_RE.test(role) && !CORPORATE_MD_RE.test(role))
  ) {
    return "Dr.";
  }
  if (m.gender.toLowerCase() === "male") return "Mr.";
  if (m.gender.toLowerCase() === "female") return "Ms.";
  return "";
}

// Universal cross-industry specialty root matching (works for dental/medical, salons, automotive,
// hospitality, photography, legal, fitness, tech, food, retail — zero single-business hardcoding).
const SPECIALTY_RULES: ReadonlyArray<{ serviceRe: RegExp; roleRe: RegExp; label: string }> = [
  { serviceRe: /\b(ortho\w*|braces|aligner\w*|invisalign|retainer\w*|bite\s+correction)\b/i, roleRe: /\b(ortho\w*|braces|aligner\w*)\b/i, label: "Orthodontics" },
  { serviceRe: /\b(root\s*canal|endo\w*|rct|pulp)\b/i, roleRe: /\b(endo\w*|root\s*canal)\b/i, label: "Endodontics" },
  { serviceRe: /\b(gum\w*|perio\w*|scaling|flapping|gingiv\w*)\b/i, roleRe: /\b(perio\w*|gum\w*)\b/i, label: "Periodontics" },
  { serviceRe: /\b(crown\w*|bridge\w*|denture\w*|prostho\w*|veneer\w*)\b/i, roleRe: /\b(prostho\w*|crown\w*|denture\w*)\b/i, label: "Prosthodontics" },
  { serviceRe: /\b(implant\w*)\b/i, roleRe: /\b(implant\w*)\b/i, label: "Implantology" },
  { serviceRe: /\b(oral\s+surg\w*|wisdom\s+tooth|extraction|maxillo\w*)\b/i, roleRe: /\b(oral\s+surg\w*|maxillo\w*|surgeon)\b/i, label: "Oral Surgery" },
  { serviceRe: /\b(pediatric|paediatric|kids?\s+dent\w*|child\w*|pedo\w*)\b/i, roleRe: /\b(pediatric\w*|paediatric\w*|pedo\w*|child\w*)\b/i, label: "Pediatric" },
  { serviceRe: /\b(derma\w*|skin\s+care|acne|eczema|laser\s+skin)\b/i, roleRe: /\b(derma\w*|skin\s+specialist)\b/i, label: "Dermatology" },
  { serviceRe: /\b(cardio\w*|heart|ecg|echo)\b/i, roleRe: /\b(cardio\w*|heart)\b/i, label: "Cardiology" },
  { serviceRe: /\b(gyne\w*|gynae\w*|maternity|pregnancy|obstet\w*)\b/i, roleRe: /\b(gyne\w*|gynae\w*|obstet\w*)\b/i, label: "Gynecology" },
  { serviceRe: /\b(eye|ophthalm\w*|cataract|lasik|vision|optometr\w*)\b/i, roleRe: /\b(ophthalm\w*|eye\s+specialist|optometr\w*)\b/i, label: "Eye Care" },
  { serviceRe: /\b(physio\w*|rehab\w*|sports\s+injury)\b/i, roleRe: /\b(physio\w*|rehab\w*)\b/i, label: "Physiotherapy" },
  { serviceRe: /\b(ent|ear|nose|throat|sinus)\b/i, roleRe: /\b(ent\b|ear|nose|throat)\b/i, label: "ENT" },
  { serviceRe: /\b(bridal|wedding\s+makeup|mehendi|henna)\b/i, roleRe: /\b(bridal|makeup|mehendi|henna)\b/i, label: "Bridal" },
  { serviceRe: /\b(drone|aerial)\b/i, roleRe: /\b(drone|aerial)\b/i, label: "Drone" },
  { serviceRe: /\b(album|print\s+design)\b/i, roleRe: /\b(album|designer)\b/i, label: "Album Design" },
  { serviceRe: /\b(tandoor|kebabs?|tikka|naan)\b/i, roleRe: /\b(tandoor|chef|cook)\b/i, label: "Tandoor" },
  { serviceRe: /\b(valet|parking)\b/i, roleRe: /\b(valet|parking)\b/i, label: "Valet Parking" },
  { serviceRe: /\b(ac\s+repair|air\s+condition\w*|cooling|gas\s+refill)\b/i, roleRe: /\b(ac\b|hvac|cooling|technician)\b/i, label: "AC / HVAC" },
  { serviceRe: /\b(plumb\w*|pipe|leak|drain)\b/i, roleRe: /\b(plumb\w*)\b/i, label: "Plumbing" },
  { serviceRe: /\b(electr\w*|wiring|breaker)\b/i, roleRe: /\b(electr\w*)\b/i, label: "Electrical" },
  { serviceRe: /\b(nail|manicure|pedicure)\b/i, roleRe: /\b(nail)\b/i, label: "Nail Care" },
  { serviceRe: /\b(massage|spa|therapy)\b/i, roleRe: /\b(spa|therapist|massage)\b/i, label: "Spa" },
  { serviceRe: /\b(tax|gst|audit|filing)\b/i, roleRe: /\b(tax|ca\b|chartered|auditor|accountant)\b/i, label: "Tax & Audit" },
  { serviceRe: /\b(vet|veterinar\w*|pet\s+check|vaccin\w*)\b/i, roleRe: /\b(vet|veterinar\w*)\b/i, label: "Veterinary" },
];

export type StaffMatchResult = {
  /** Staff matching the selected service(s) / sub-service(s) — shown first (or exclusively for specialists). */
  recommended: StaffMember[];
  /** Other team members not specifically matched (hidden by default only when `hasSpecialistMatch` is true). */
  others: StaffMember[];
  /** True when the selected service triggered a specialist role filter (e.g. Orthodontics → Ortho Dr. only). */
  hasSpecialistMatch: boolean;
  /** Human labels of the matched specialty filter(s) for clear UI copy. */
  matchedLabels: string[];
};

const SUPPORT_ROLE_RE = /\b(reception\w*|valet|parking|coordinator|front\s*desk|helper|assistant|billing|cashier|sales\w*|manager|host\w*|waiter|server|captain|steward|driver|security|concierge)\b/i;

/**
 * Matches staff members to the customer's selected services/sub-services using universal specialty
 * rules plus generic shared-stem matching (works for any future custom role or service name).
 * When a patient selects e.g. "Orthodontics" and matching Ortho doctors exist, ONLY matching
 * specialist doctors appear under `recommended` (unrelated doctors move to `others`, accessible
 * via "Show all staff").
 */
export function filterStaffForServices(
  staff: StaffMember[],
  selectedServices: ReadonlyArray<{ name: string }>,
  selectedSubServices: ReadonlyArray<string> = [],
): StaffMatchResult {
  const cleanStaff = staff.filter((m) => m.name.trim());
  const text = [...selectedServices.map((s) => s.name), ...selectedSubServices].join(" ").trim();
  if (!text || cleanStaff.length <= 1) {
    return { recommended: cleanStaff, others: [], hasSpecialistMatch: false, matchedLabels: [] };
  }

  const activeRules = SPECIALTY_RULES.filter((r) => r.serviceRe.test(text));
  const matchedLabels: string[] = [];
  const matchedSet = new Set<StaffMember>();

  if (activeRules.length > 0) {
    for (const rule of activeRules) {
      const hits = cleanStaff.filter((m) => rule.roleRe.test(m.role));
      if (hits.length > 0) {
        matchedLabels.push(rule.label);
        for (const h of hits) matchedSet.add(h);
      }
    }
  }

  // Generic token-stem fallback: catches any custom role/service pair not in SPECIALTY_RULES
  // (e.g. service "Hair Coloring" ↔ role "Colorist", service "Laser" ↔ role "Laser Specialist").
  if (matchedSet.size === 0) {
    const STOP = new Set(["service", "services", "general", "package", "packages", "work", "works", "care", "shop", "store", "home", "full", "basic", "premium", "standard", "other", "with", "from", "and", "the", "for"]);
    const svcTokens = [...new Set(text.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 5 && !STOP.has(w)))];
    for (const m of cleanStaff) {
      if (SUPPORT_ROLE_RE.test(m.role) && !DOCTOR_ROLE_RE.test(m.role)) continue;
      const roleTokens = m.role.toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 5 && !STOP.has(w));
      if (roleTokens.some((rt) => svcTokens.some((st) => st.slice(0, 5) === rt.slice(0, 5)))) {
        matchedSet.add(m);
      }
    }
  }

  if (matchedSet.size === 0) {
    return { recommended: cleanStaff, others: [], hasSpecialistMatch: false, matchedLabels: [] };
  }

  const recommended = cleanStaff.filter((m) => matchedSet.has(m));
  const others = cleanStaff.filter((m) => !matchedSet.has(m));
  // Treat as specialist-restricted whenever unrelated staff exist (especially doctors/specialists).
  return {
    recommended,
    others,
    hasSpecialistMatch: others.length > 0,
    matchedLabels: [...new Set(matchedLabels)],
  };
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
  // Worldwide languages — follow the exact same spoken-register, diversity & clusivity standards as India.
  "Spanish", "French", "German", "Portuguese", "Italian", "Dutch",
  "Russian", "Arabic", "Turkish", "Indonesian", "Malay", "Vietnamese",
  "Thai", "Japanese", "Korean", "Chinese (Simplified)", "Filipino", "Swahili", "Sinhala",
] as const;

export const INTERNATIONAL_LANGUAGES = [
  "Spanish", "French", "German", "Portuguese", "Italian", "Dutch",
  "Russian", "Arabic", "Turkish", "Indonesian", "Malay", "Vietnamese",
  "Thai", "Japanese", "Korean", "Chinese (Simplified)", "Filipino", "Swahili", "Sinhala",
] as const;

export const INDIAN_REVIEW_LANGUAGES = [
  "English", "Indian English",
  "Telugu", "Telugu (Roman script)", "Telugu + English",
  "Hindi", "Hindi (Roman script)", "Hinglish (Hindi + English)",
  "Tamil", "Tamil (Roman script)", "Tanglish (Tamil + English)",
  "Kannada", "Kannada (Roman script)", "Kannada + English",
  "Malayalam", "Malayalam (Roman script)", "Malayalam + English",
  "Bengali", "Marathi", "Gujarati", "Punjabi", "Odia", "Assamese", "Urdu", "Konkani", "Sanskrit", "Nepali",
] as const;

const INTERNATIONAL_SET = new Set<string>(INTERNATIONAL_LANGUAGES);

export function isInternationalLanguage(language: string): boolean {
  return INTERNATIONAL_SET.has(language);
}

/**
 * Toggles a language inside `allowedLanguages` without wiping out Indian defaults when an owner
 * opts into one or more international languages from the default (`[]` = all Indian languages) state.
 */
export function toggleAllowedLanguage(
  current: string[],
  language: string,
  allowMixed: boolean,
): string[] {
  const activeIndian = INDIAN_REVIEW_LANGUAGES.filter((l) => allowMixed || !isMixedLanguage(l));
  // Starting from default ("all Indian languages") and tapping an international language adds it
  // ON TOP of all active Indian languages instead of replacing them with only that one language.
  if (current.length === 0 && isInternationalLanguage(language)) {
    return [...activeIndian, language];
  }
  const next = current.includes(language)
    ? current.filter((x) => x !== language)
    : [...current, language];
  // If every active Indian language is selected and no international language remains,
  // collapse back to [] (the canonical "all Indian languages" default).
  const hasIntl = next.some((l) => isInternationalLanguage(l));
  if (!hasIntl && activeIndian.length > 0 && activeIndian.every((l) => next.includes(l))) {
    return [];
  }
  return next;
}

/** Adds all active Indian languages while preserving any selected international languages. */
export function includeAllIndianLanguages(current: string[], allowMixed: boolean): string[] {
  const selectedIntl = current.filter((l) => isInternationalLanguage(l));
  if (selectedIntl.length === 0) return [];
  const activeIndian = INDIAN_REVIEW_LANGUAGES.filter((l) => allowMixed || !isMixedLanguage(l));
  return [...activeIndian, ...selectedIntl];
}

/** Mixed-language and Romanized styles can be switched off by the owner as one group. */
export function isMixedLanguage(language: string): boolean {
  const mode = languageMode(language);
  return mode === "mixed" || mode === "roman";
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

/**
 * Languages a customer may pick:
 * - If the owner configured `allowedLanguages`, use that exact opt-in list (so owners can manually enable international languages).
 * - Otherwise (empty = default), show only Indian languages unless `includeInternational: true` is passed for non-Indian businesses.
 * - Minus mixed/Romanized styles if switched off. Never empty.
 */
export function languagesFor(
  s: Pick<ReviewSettings, "allowedLanguages" | "allowMixed" | "defaultLanguage">,
  opts?: { includeInternational?: boolean },
): string[] {
  let list: string[] = s.allowedLanguages.length
    ? REVIEW_LANGUAGES.filter((l) => s.allowedLanguages.includes(l))
    : opts?.includeInternational
      ? [...REVIEW_LANGUAGES]
      : [...INDIAN_REVIEW_LANGUAGES];
  if (!s.allowMixed) list = list.filter((l) => !isMixedLanguage(l));
  if (isInternationalLanguage(s.defaultLanguage) && !list.includes(s.defaultLanguage)) {
    list = [s.defaultLanguage, ...list];
  }
  if (!list.length) list = ["English"];
  if (list.includes(s.defaultLanguage)) list = [s.defaultLanguage, ...list.filter((l) => l !== s.defaultLanguage)];
  return list;
}

/** What the server actually uses: the customer's choice only where the owner allows it, otherwise the defaults. */
export function resolveWriterChoice(
  s: ReviewSettings,
  requested: { language: string; tone: string; length: string },
  opts?: { includeInternational?: boolean },
): { language: string; tone: ReviewTone; length: ReviewLength } {
  const langs = languagesFor(s, opts);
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
  { id: "very_short", label: "Very short" },
  { id: "short", label: "Short" },
  { id: "medium", label: "Medium" },
  { id: "long", label: "Long" },
  { id: "very_long", label: "Very long" },
] as const;

export type ReviewLength = (typeof REVIEW_LENGTHS_OPTIONS)[number]["id"];
export type ReviewTone = (typeof REVIEW_TONES)[number]["id"];

/** A draft needs something real to go on: a chosen service, highlight/checklist, experience text, or a staff note. */
export const MIN_EXPERIENCE_LENGTH = 10;
export function hasEnoughToWrite(
  serviceCount: number,
  experience: string,
  checklistCount = 0,
  staffNotesText = "",
): boolean {
  const combinedWords = [experience.trim(), staffNotesText.trim()].filter(Boolean).join(" ");
  return serviceCount > 0 || checklistCount > 0 || combinedWords.length >= MIN_EXPERIENCE_LENGTH;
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
