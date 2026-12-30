// Single Source of Truth: Database-driven Industry Capability & Module Visibility Engine.
// Shared between Sidebar navigation, Direct URL guards, Global search/shortcuts,
// Owner Setup UI, Master Admin Matrix, AND server-side API authorization.

export type CapabilityKey =
  | "food_kot"
  | "food_bot"
  | "food_tables"
  | "food_reservations"
  | "food_recipes"
  | "pos_billing"
  | "photo_studio"
  | "equipment_assets"
  | "bookings"
  | "projects"
  | "inventory"
  | "workforce_scheduling"
  | "contracts_vault";

export interface CapabilityDef {
  key: CapabilityKey;
  label: string;
  description: string;
  group: "Food & Hospitality" | "Studio & Assets" | "Core Operations";
  setupTab: string;
  foodOnly?: boolean;
}

export const CAPABILITY_DEFS: CapabilityDef[] = [
  {
    key: "food_kot",
    label: "Kitchen Order Tickets (KOT / KDS)",
    description: "Kitchen stations, food order routing, live KDS display & prep timers.",
    group: "Food & Hospitality",
    setupTab: "pos_floor",
    foodOnly: true,
  },
  {
    key: "food_bot",
    label: "Bar Order Tickets (BOT)",
    description: "Separate beverage/bar station routing and live BOT display.",
    group: "Food & Hospitality",
    setupTab: "kds_bot",
    foodOnly: true,
  },
  {
    key: "food_tables",
    label: "Restaurant Floors & Tables",
    description: "Dining areas, table layouts, QR table ordering & dining sessions.",
    group: "Food & Hospitality",
    setupTab: "pos_floor",
    foodOnly: true,
  },
  {
    key: "food_reservations",
    label: "Table Reservations & Waitlist",
    description: "Dining reservations, deposits & walk-in wait-time queue.",
    group: "Food & Hospitality",
    setupTab: "reservations",
    foodOnly: true,
  },
  {
    key: "food_recipes",
    label: "Recipes & Food Costing",
    description: "Ingredient recipes, wastage % costing & automatic stock deduction.",
    group: "Food & Hospitality",
    setupTab: "recipes_reports",
    foodOnly: true,
  },
  {
    key: "pos_billing",
    label: "POS Billing & Cash Drawer",
    description: "Fast counter billing, split payments, GST config & cash shifts.",
    group: "Core Operations",
    setupTab: "pos_billing",
  },
  {
    key: "photo_studio",
    label: "Photo Studio, Shoots & Galleries",
    description: "Photography packages, shoots, call sheets & private client galleries.",
    group: "Studio & Assets",
    setupTab: "shoots",
  },
  {
    key: "equipment_assets",
    label: "Equipment, Kits & Asset Tracking",
    description: "Cameras, lenses, drones, tools, vehicles & overlap-checked allocations.",
    group: "Studio & Assets",
    setupTab: "universal_workspace",
  },
  {
    key: "contracts_vault",
    label: "Contracts, Call Sheets & Documents",
    description: "Private document storage, approvals, versions & expiry reminders.",
    group: "Studio & Assets",
    setupTab: "universal_workspace",
  },
  {
    key: "bookings",
    label: "Appointments & Scheduling",
    description: "Online bookings, staff/room calendars & blocked times.",
    group: "Core Operations",
    setupTab: "appointments",
  },
  {
    key: "projects",
    label: "Projects & Milestones",
    description: "Multi-task projects, dependencies, timesheets & invoicing.",
    group: "Core Operations",
    setupTab: "projects",
  },
  {
    key: "inventory",
    label: "Inventory & Purchasing",
    description: "Products, stock ledger, warehouses, suppliers & purchase orders.",
    group: "Core Operations",
    setupTab: "products",
  },
  {
    key: "workforce_scheduling",
    label: "Workforce Shifts & Allocation",
    description: "Staff shifts, attendance rules, NFC check-in & role assignment.",
    group: "Core Operations",
    setupTab: "shifts",
  },
];

/** Business types that may enable food-preparation capabilities (KOT, BOT, Tables, Recipes). */
export const FOOD_CAPABLE_TYPES = new Set([
  "food_beverage",
  "travel_tourism", // Hotels/resorts with dining
  "events_entertainment", // Catering/banquets
]);

/** Every dashboard/module tab that requires a specific capability. */
export const MODULE_REQUIRED_CAPABILITY: Record<string, CapabilityKey> = {
  kds_kot: "food_kot",
  kds_bot: "food_bot",
  runner_pass: "food_tables",
  pos_floor: "food_tables",
  reservations: "food_reservations",
  recipes_reports: "food_recipes",
  pos_billing: "pos_billing",
  shoots: "photo_studio",
  universal_workspace: "equipment_assets",
};

/** Safe built-in fallback defaults (matches seeded DB table `industry_capability_defaults`). */
export function defaultCapabilityEnabled(
  businessType: string | null | undefined,
  capability: CapabilityKey,
): boolean {
  const t = (businessType ?? "").trim().toLowerCase();
  if (t === "food_beverage") {
    return [
      "food_kot",
      "food_bot",
      "food_tables",
      "food_reservations",
      "food_recipes",
      "pos_billing",
      "inventory",
      "projects",
      "equipment_assets",
      "workforce_scheduling",
    ].includes(capability);
  }
  if (
    t === "photography_videography" ||
    t === "events_entertainment" ||
    t === "media_printing_advertising"
  ) {
    // STRICTLY NO KOT, BOT, TABLES, RESERVATIONS, OR RECIPES!
    return [
      "photo_studio",
      "equipment_assets",
      "contracts_vault",
      "projects",
      "bookings",
      "pos_billing",
      "inventory",
      "workforce_scheduling",
    ].includes(capability);
  }
  if (t === "travel_tourism") {
    return [
      "bookings",
      "equipment_assets",
      "contracts_vault",
      "projects",
      "pos_billing",
      "inventory",
      "workforce_scheduling",
    ].includes(capability);
  }
  if (
    [
      "retail_ecommerce",
      "jewelry_accessories",
      "fashion_lifestyle",
      "building_materials_hardware",
      "publishing_stationery",
      "chemical_pharma_distribution",
      "manufacturing_industrial",
      "farming_rural_agritech",
      "pets_agriculture_nature",
    ].includes(t)
  ) {
    return [
      "pos_billing",
      "inventory",
      "equipment_assets",
      "contracts_vault",
      "projects",
      "bookings",
      "workforce_scheduling",
    ].includes(capability);
  }
  if (
    [
      "healthcare_wellness",
      "beauty_personal_care",
      "automotive",
      "home_services_repairs",
      "real_estate_construction",
      "rentals_leasing",
      "technology_communication",
      "education_coaching",
      "custom",
    ].includes(t)
  ) {
    // STRICTLY NO food KOT/BOT/Tables/Recipes! Full bookings, projects, POS, inventory, equipment & contracts enabled.
    return [
      "bookings",
      "projects",
      "pos_billing",
      "inventory",
      "equipment_assets",
      "contracts_vault",
      "workforce_scheduling",
    ].includes(capability);
  }
  // Safe default for consulting, legal, finance, spiritual, government, or unrecognized types.
  // NEVER enables restaurant KOT/BOT/Tables by default!
  return [
    "bookings",
    "projects",
    "pos_billing",
    "contracts_vault",
    "workforce_scheduling",
  ].includes(capability);
}

/**
 * Evaluates whether a capability is active for a business.
 * Precedence:
 *   1. Hard guard: foodOnly capabilities are OFF for non-food industries unless DB explicitly enabled
 *      AND business is in FOOD_CAPABLE_TYPES.
 *   2. Explicit per-business DB override (`business_capabilities`).
 *   3. Industry DB default (`industry_capability_defaults`) or safe built-in default.
 */
export function hasCapability(
  businessType: string | null | undefined,
  capability: CapabilityKey,
  businessOverrides?: Record<string, boolean> | null,
  industryDefaults?: Record<string, boolean> | null,
): boolean {
  const def = CAPABILITY_DEFS.find((c) => c.key === capability);
  const t = (businessType ?? "").trim().toLowerCase();
  if (def?.foodOnly && !FOOD_CAPABLE_TYPES.has(t)) {
    return false;
  }
  if (businessOverrides && typeof businessOverrides[capability] === "boolean") {
    return businessOverrides[capability];
  }
  if (industryDefaults && typeof industryDefaults[capability] === "boolean") {
    return industryDefaults[capability];
  }
  return defaultCapabilityEnabled(t, capability);
}

/** Checks whether a dashboard module/tab ID is allowed for the business's industry capabilities. */
export function isModuleAllowedForIndustry(
  moduleId: string,
  businessType: string | null | undefined,
  businessOverrides?: Record<string, boolean> | null,
  industryDefaults?: Record<string, boolean> | null,
): boolean {
  const baseId = moduleId.split("#")[0] ?? moduleId;
  const reqCap = MODULE_REQUIRED_CAPABILITY[baseId];
  if (!reqCap) return true;
  return hasCapability(businessType, reqCap, businessOverrides, industryDefaults);
}

/** Explicit dependency graph between capabilities (enabling KOT requires POS billing & orders). */
export const CAPABILITY_DEPENDENCIES: Partial<Record<CapabilityKey, CapabilityKey[]>> = {
  food_kot: ["pos_billing"],
  food_bot: ["pos_billing"],
  food_tables: ["pos_billing"],
  food_recipes: ["inventory"],
  contracts_vault: [],
  equipment_assets: [],
};

/** Validates whether a capability can be safely enabled given industry compatibility & prerequisites. */
export function validateCapabilityActivation(
  businessType: string | null | undefined,
  capability: CapabilityKey,
  currentlyEnabled: Record<string, boolean>,
):
  | { ok: true; autoDependencies: CapabilityKey[] }
  | { ok: false; reason: string; missing: CapabilityKey[] } {
  const def = CAPABILITY_DEFS.find((c) => c.key === capability);
  const t = (businessType ?? "").trim().toLowerCase();
  if (def?.foodOnly && !FOOD_CAPABLE_TYPES.has(t)) {
    return {
      ok: false,
      reason: `${def.label} requires a food & hospitality business type (not "${t || "unknown"}").`,
      missing: [],
    };
  }
  const deps = CAPABILITY_DEPENDENCIES[capability] ?? [];
  const missing = deps.filter((d) => !currentlyEnabled[d]);
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `Enable required prerequisite(s) first: ${missing.join(", ")}.`,
      missing,
    };
  }
  return { ok: true, autoDependencies: deps };
}

/** Resolves the exact valid set of enabled module IDs for a business (deduplicated, zero irrelevant tools). */
export function resolveAllowedModules(
  candidateModuleIds: string[],
  businessType: string | null | undefined,
  businessOverrides?: Record<string, boolean> | null,
  industryDefaults?: Record<string, boolean> | null,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of candidateModuleIds) {
    if (seen.has(id)) continue;
    if (isModuleAllowedForIndustry(id, businessType, businessOverrides, industryDefaults)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}
