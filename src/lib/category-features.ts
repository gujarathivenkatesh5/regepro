// Which dashboard tools each business category sees by default, plus the owner's own menu choices
// (`businesses.tool_overrides`). Pure helpers, covered by src/test/category-features.test.ts.
// This only shapes the menu — data access is still decided by the database rules.
import { moduleToolDefault, type ModuleTool } from "./operations";

/** Tools that can be switched off. Every other dashboard section is always shown. */
export const OPTIONAL_TOOLS = [
  { id: "crm", label: "Sales dashboard" },
  { id: "quotes", label: "Quotations" },
  { id: "sales_reports", label: "Sales reports" },
  { id: "landing", label: "Landing pages" },
  { id: "content", label: "Content studio" },
  { id: "organisation", label: "Branches & departments" },
  { id: "attendance", label: "Attendance" },
  { id: "leave", label: "Leave requests" },
  { id: "shifts", label: "Shifts & time zone" },
  { id: "payroll", label: "Payroll" },
  { id: "hr_documents", label: "HR documents" },
  { id: "appreciation", label: "Appreciation dashboard" },
  { id: "appreciation_qr", label: "Employee QR codes" },
  { id: "awards", label: "Recognition & awards" },
] as const;
export type OptionalTool = (typeof OPTIONAL_TOOLS)[number]["id"];
const OPTIONAL_IDS = new Set<string>(OPTIONAL_TOOLS.map((t) => t.id));
export const CATEGORY_MODULE_TOOLS = [
  { id: "menu", label: "Menu & catalogue" },
  { id: "orders", label: "Table & online orders" },
  { id: "rooms", label: "Rooms & stays" },
  { id: "shoots", label: "Photo shoots & galleries" },
] as const;
type CategoryModuleTool = (typeof CATEGORY_MODULE_TOOLS)[number]["id"];
type CategoryTool = OptionalTool | CategoryModuleTool;
const CATEGORY_MODULE_IDS = new Set<string>(CATEGORY_MODULE_TOOLS.map((tool) => tool.id));
const CATEGORY_IDS = new Set<string>([...OPTIONAL_IDS, ...CATEGORY_MODULE_IDS]);

/** High-velocity counter businesses that hide formal quotations by default (can still be enabled in Choose tools or wholesale/catering overrides). */
const NO_QUOTES = new Set(["food_beverage", "retail_ecommerce"]);

/** Tools hidden by default for a business category (unknown categories hide nothing). */
export function defaultHiddenTools(businessType: string | null | undefined): OptionalTool[] {
  const t = businessType ?? "";
  if (NO_QUOTES.has(t)) return ["crm", "quotes", "sales_reports"];
  return [];
}

/** Keeps only `{ known tool id: boolean }` pairs from whatever is stored. */
export function cleanOverrides(raw: unknown): Partial<Record<CategoryTool, boolean>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Partial<Record<CategoryTool, boolean>> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (CATEGORY_IDS.has(k) && typeof v === "boolean") out[k as CategoryTool] = v;
  }
  return out;
}

/** Whether a dashboard section shows in the menu. Owner choice wins over the category default. */
export function toolVisible(businessType: string | null | undefined, tool: string, overrides: unknown): boolean {
  if (CATEGORY_MODULE_IDS.has(tool)) {
    const o = cleanOverrides(overrides)[tool as CategoryModuleTool];
    return o ?? moduleToolDefault(businessType, tool as ModuleTool);
  }
  if (!OPTIONAL_IDS.has(tool)) return true;
  const o = cleanOverrides(overrides)[tool as OptionalTool];
  if (o !== undefined) return o;
  return !defaultHiddenTools(businessType).includes(tool as OptionalTool);
}

/** Saves only choices that differ from the category default, so later default changes still apply. */
export function overridesFor(businessType: string | null | undefined, shown: Record<string, boolean>): Partial<Record<CategoryTool, boolean>> {
  const hidden = defaultHiddenTools(businessType);
  const out: Partial<Record<CategoryTool, boolean>> = {};
  for (const { id } of OPTIONAL_TOOLS) {
    const want = shown[id];
    if (typeof want !== "boolean") continue;
    const byDefault = !hidden.includes(id);
    if (want !== byDefault) out[id] = want;
  }
  for (const { id } of CATEGORY_MODULE_TOOLS) {
    const want = shown[id];
    if (typeof want !== "boolean") continue;
    const byDefault = moduleToolDefault(businessType, id);
    if (want !== byDefault) out[id] = want;
  }
  return out;
}

/**
 * Computes `businesses.tool_overrides` against contextual defaults (e.g. category & operating
 * structure refinements) while preserving non-tool metadata keys such as `universal_industries`.
 */
export function buildMenuToolOverrides(
  tools: readonly { id: string; suggested: boolean }[],
  shown: Record<string, boolean>,
  existingOverrides?: unknown,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (
    existingOverrides &&
    typeof existingOverrides === "object" &&
    !Array.isArray(existingOverrides)
  ) {
    for (const [k, v] of Object.entries(existingOverrides as Record<string, unknown>)) {
      if (!CATEGORY_IDS.has(k) && v !== undefined) {
        out[k] = v;
      }
    }
  }
  for (const t of tools) {
    if (!CATEGORY_IDS.has(t.id)) continue;
    const want = shown[t.id];
    if (typeof want !== "boolean") continue;
    if (want !== t.suggested) out[t.id] = want;
  }
  return out;
}

const WORDS: Record<string, { one: string; many: string }> = {
  healthcare_wellness: { one: "Patient", many: "Patients" },
  education_coaching: { one: "Student", many: "Students" },
  food_beverage: { one: "Guest", many: "Guests" },
  travel_tourism: { one: "Guest", many: "Guests" },
  business_professional_services: { one: "Client", many: "Clients" },
  legal_notary_compliance: { one: "Client", many: "Clients" },
  finance_banking: { one: "Client", many: "Clients" },
  technology_communication: { one: "Client", many: "Clients" },
  media_printing_advertising: { one: "Client", many: "Clients" },
  real_estate_construction: { one: "Client", many: "Clients" },
  photography_videography: { one: "Client", many: "Clients" },
  events_entertainment: { one: "Client", many: "Clients" },
  religious_astrological_spiritual: { one: "Visitor", many: "Visitors" },
  government_public_services: { one: "Citizen", many: "Citizens" },
};
/** What this kind of business calls the people it serves. */
export function customerWord(businessType: string | null | undefined): { one: string; many: string } {
  return WORDS[businessType ?? ""] ?? { one: "Customer", many: "Customers" };
}
