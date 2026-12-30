// Unified Universal Feature Applicability & Business Intelligence Layer.
// Wraps (never duplicates) the existing registries:
//   - src/lib/module-catalog.ts       (MODULE_CATALOG — Master Admin registry & plan parents)
//   - src/lib/category-features.ts    (OPTIONAL_TOOLS, CATEGORY_MODULE_TOOLS, toolVisible, customerWord)
//   - src/lib/operations.ts           (CATEGORY_MODULES, moduleToolDefault, catalogueWord)
//   - src/lib/industry-capabilities.ts(CAPABILITY_DEFS, MODULE_REQUIRED_CAPABILITY, hasCapability)
//   - src/lib/industry-directory.ts   (50 INDUSTRY_CATEGORIES, 24 OPERATING_STRUCTURES)
//   - src/lib/business-types.ts       (28 BUSINESS_TYPES)
//
// Keeps three concerns strictly separated:
//   1. Applicability  — does this feature make sense for the business's type/category/structure/services?
//   2. Entitlement    — is it allowed by platform switch, account status & subscription plan?
//   3. Authorization  — does the signed-in user have permission?
// UI visibility is never a security boundary; database RLS and server guards enforce real access.

import { getBusinessType } from "./business-types";
import {
  CATEGORY_MODULE_TOOLS,
  OPTIONAL_TOOLS,
  cleanOverrides,
  customerWord,
  defaultHiddenTools,
  toolVisible,
} from "./category-features";
import { findCategory, findSubcategory, type OPERATING_STRUCTURES } from "./industry-directory";

type OperatingStructure = (typeof OPERATING_STRUCTURES)[number];
import {
  CAPABILITY_DEFS,
  MODULE_REQUIRED_CAPABILITY,
  hasCapability,
  type CapabilityKey,
} from "./industry-capabilities";
import { MODULE_CATALOG, sectionHidden, type CatalogModule } from "./module-catalog";
import { moduleToolDefault, type ModuleTool } from "./operations";

export type ApplicabilityType =
  | "UNIVERSAL"
  | "CATEGORY"
  | "SUBCATEGORY"
  | "SERVICE"
  | "PRODUCT"
  | "CONDITIONAL"
  | "OPTIONAL"
  | "DISABLED";

export type BusinessFeatureContext = {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
  industrySubcategory?: string | null | undefined;
  operatingStructures?: readonly (OperatingStructure | string)[] | null | undefined;
  services?: readonly { name?: string | null; service_category?: string | null }[] | null | undefined;
  productsCount?: number | null | undefined;
  toolOverrides?: unknown;
  capabilityOverrides?: Record<string, boolean> | null | undefined;
  industryCapabilityDefaults?: Record<string, boolean> | null | undefined;
  /** Result of `useModuleAccess()` from server (`has_feature_for` / platform switches / plan). */
  moduleAccess?: Record<string, boolean> | undefined;
  /** Optional user permission check; owners pass `() => true`. */
  hasPermission?: ((moduleKey: string) => boolean) | undefined;
  accountStatus?: string | null | undefined;
};

export type FeatureEvaluation = {
  key: string;
  label: string;
  area: CatalogModule["area"];
  status: CatalogModule["status"];
  core: boolean;
  applicabilityType: ApplicabilityType;
  /** True if the feature makes sense for this business's industry, category, structure, or services. */
  applicable: boolean;
  /** Default on/off before owner overrides. */
  defaultEnabled: boolean;
  /** Explicit owner override from `businesses.tool_overrides` or `business_capabilities`. */
  ownerOverride: boolean | null;
  /** Separate: platform switch / plan / account-status entitlement (true when unknown). */
  entitled: boolean;
  /** Separate: current user permission (true when unknown / owner). */
  permitted: boolean;
  /** Required industry capability key, if any. */
  requiredCapability: CapabilityKey | null;
  /** True when the feature should appear in the sidebar menu. */
  visibleInMenu: boolean;
  /** True when the business/user can open the screen directly (URL guard). */
  accessible: boolean;
  reason: string;
};

type CategoryOverrideRule = {
  /** Force specific tools ON by default for this 50-category industry (fixes coarse baseType mapping). */
  enableByDefault?: readonly string[];
  /** Force specific tools OFF by default for this 50-category industry. */
  disableByDefault?: readonly string[];
  /** Override the customer noun when baseType wording doesn't fit (e.g. gyms → Members). */
  customerWord?: { one: string; many: string };
  /** Override whether Veg/Non-Veg dietary tagging applies. */
  foodDietary?: boolean;
};

/**
 * Targeted overrides for the 50 `INDUSTRY_CATEGORIES` where the coarse 28-item `baseType`
 * would otherwise hide relevant modules or show misleading defaults.
 */
export const INDUSTRY_CATEGORY_OVERRIDES: Readonly<Record<string, CategoryOverrideRule>> = {
  electronics_technology_retail: {
    // baseType is technology_communication (booking-centric), but this is retail!
    enableByDefault: ["menu", "orders", "shop", "products", "stock", "pos_billing"],
  },
  wholesale_distribution_supply: {
    // baseType is retail_ecommerce (hides B2B quotes/CRM by default), but wholesale needs them!
    enableByDefault: ["crm", "quotes", "sales_reports", "purchase_orders", "suppliers", "warehouses"],
  },
  furniture_home_decor_lifestyle: {
    // Custom furniture/interiors regularly quote and track pipelines.
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "menu", "shop", "products", "stock"],
  },
  construction_building_infrastructure: {
    // baseType is building_materials_hardware, but construction needs project, quote & equipment tracking.
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "purchase_orders", "suppliers", "universal_workspace"],
  },
  transport_logistics_delivery: {
    // baseType is rentals_leasing; logistics primarily needs dispatch/work orders.
    enableByDefault: ["dispatch_board", "service_jobs", "crm", "quotes", "projects", "universal_workspace"],
  },
  marine_shipping_aviation: {
    // baseType is travel_tourism; marine/freight is NOT a hotel by default.
    disableByDefault: ["rooms", "housekeeping"],
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "universal_workspace"],
  },
  online_professionals_creator_economy: {
    // Digital creators don't necessarily manage physical equipment fleets by default.
    disableByDefault: ["equipment_assets"],
    enableByDefault: ["landing", "content", "booking_page", "crm", "quotes", "projects"],
  },
  art_crafts_handmade_businesses: {
    enableByDefault: ["menu", "shop", "products", "crm", "quotes"],
  },
  sports_fitness_wellness: {
    // baseType is healthcare_wellness ("Patients"); gyms/studios serve "Members".
    customerWord: { one: "Member", many: "Members" },
    enableByDefault: ["appointments", "queue", "pos_billing", "loyalty", "projects"],
  },
  senior_care_accessibility: {
    customerWord: { one: "Resident", many: "Residents" },
    enableByDefault: ["appointments", "projects", "universal_workspace", "pos_billing"],
  },
  children_baby_family_services: {
    customerWord: { one: "Family", many: "Families" },
    enableByDefault: ["appointments", "projects", "loyalty", "pos_billing"],
  },
  e_commerce_online_businesses: {
    enableByDefault: ["shop", "menu", "orders", "stock", "suppliers", "dispatch_board"],
  },
  energy_power_renewables: {
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "service_jobs", "universal_workspace"],
  },
  science_engineering_technical_services: {
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "universal_workspace"],
  },
  industrial_commercial_specialized_services: {
    enableByDefault: ["crm", "quotes", "sales_reports", "service_jobs", "projects"],
  },
  security_safety_services: {
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "service_jobs", "universal_workspace"],
  },
  wedding_special_occasion_businesses: {
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "shoots", "appointments", "universal_workspace"],
  },
  it_software_digital_technology: {
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "universal_workspace", "service_jobs"],
  },
  startups_innovation_emerging_businesses: {
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "landing", "content"],
  },
  import_export_international_trade: {
    enableByDefault: ["crm", "quotes", "sales_reports", "purchase_orders", "suppliers", "warehouses", "universal_workspace"],
  },
  human_resources_employment: {
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "universal_workspace"],
  },
  mining_minerals_natural_resources: {
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "universal_workspace", "warehouses", "suppliers"],
  },
  environment_waste_recycling: {
    enableByDefault: ["crm", "quotes", "sales_reports", "projects", "service_jobs", "universal_workspace"],
  },
};

const OPTIONAL_TOOL_IDS = new Set<string>(OPTIONAL_TOOLS.map((t) => t.id));
const CATEGORY_MODULE_TOOL_IDS = new Set<string>(CATEGORY_MODULE_TOOLS.map((t) => t.id));
const MULTI_LOCATION_STRUCTURES = new Set<string>([
  "Multi-branch business",
  "Chain business",
  "Franchise business",
  "Franchise owner",
  "Franchise operator",
  "Enterprise group",
]);
const ONLINE_OR_OMNI_STRUCTURES = new Set<string>([
  "Online-only business",
  "Omnichannel business",
  "Marketplace seller",
]);
const FIELD_SERVICE_STRUCTURES = new Set<string>([
  "Field-service business",
  "Mobile business",
  "Service-area business",
]);
const INVENTORY_STRUCTURES = new Set<string>([
  "Warehouse-based business",
  "Manufacturing facility",
]);
const STAY_STRUCTURES = new Set<string>([
  "Hotel / resort / homestay",
  "Accommodation & stays",
]);
const ORDER_DISPATCH_TYPES = new Set<string>([
  "food_beverage",
  "retail_ecommerce",
  "jewelry_accessories",
  "fashion_lifestyle",
  "building_materials_hardware",
  "publishing_stationery",
  "chemical_pharma_distribution",
  "manufacturing_industrial",
  "farming_rural_agritech",
  "pets_agriculture_nature",
  "rentals_leasing",
]);

const FOOD_WORD_RE =
  /\b(food|dish|biryani|dosa|idli|thali|curry|pizza|burger|pasta|bakery|cake|dessert|beverage|coffee|tea|juice|cafe|dining|catering|kitchen|tiffin|snack|meal)\b/i;

/**
 * Single authoritative check for whether a business uses food/dietary (Veg / Non-Veg)
 * service categories and kitchen terminology (replaces raw `business_type === "food_beverage"`).
 */
export function usesFoodDietaryCategory(ctx: {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
  services?: readonly { service_category?: string | null }[] | null | undefined;
}): boolean {
  const override = ctx.industryCategory ? INDUSTRY_CATEGORY_OVERRIDES[ctx.industryCategory] : undefined;
  if (override?.foodDietary !== undefined) return override.foodDietary;
  if (ctx.businessType === "food_beverage") return true;
  if (ctx.industryCategory === "food_restaurants_beverages") return true;
  return Boolean(
    ctx.services?.some((s) => s.service_category === "Veg" || s.service_category === "Non-Veg"),
  );
}

/** Label target for customer order notes ("kitchen" vs "shop"). */
export function foodOrderNoteTarget(ctx: {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
}): "kitchen" | "shop" {
  return usesFoodDietaryCategory(ctx) ? "kitchen" : "shop";
}

/** Customer noun refined by both 50-category industry and 28-type baseType. */
export function customerWordForContext(ctx: {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
}): { one: string; many: string } {
  const override = ctx.industryCategory ? INDUSTRY_CATEGORY_OVERRIDES[ctx.industryCategory] : undefined;
  if (override?.customerWord) return override.customerWord;
  return customerWord(ctx.businessType);
}

function effectiveBaseType(ctx: BusinessFeatureContext): string {
  const cat = findCategory(ctx.industryCategory);
  return ctx.businessType || cat?.baseType || "custom";
}

function hasFoodServiceHint(ctx: BusinessFeatureContext): boolean {
  return Boolean(
    ctx.services?.some(
      (s) =>
        s.service_category === "Veg" ||
        s.service_category === "Non-Veg" ||
        FOOD_WORD_RE.test(s.name ?? ""),
    ),
  );
}

/** Pure applicability evaluation for one feature/module key, keeping entitlement & permissions separate. */
export function evaluateFeatureApplicability(
  featureKey: string,
  ctx: BusinessFeatureContext,
): FeatureEvaluation {
  const baseKey = featureKey.split("#")[0] ?? featureKey;
  const entry = MODULE_CATALOG.find((m) => m.key === baseKey);
  const bt = effectiveBaseType(ctx);
  const catOverride = ctx.industryCategory
    ? INDUSTRY_CATEGORY_OVERRIDES[ctx.industryCategory]
    : undefined;
  const sub = findSubcategory(ctx.industryCategory, ctx.industrySubcategory);
  const structures = ctx.operatingStructures ?? [];
  const toolOv = cleanOverrides(ctx.toolOverrides);
  const reqCap = MODULE_REQUIRED_CAPABILITY[baseKey] ?? null;

  const accountActive =
    ctx.accountStatus !== "suspended" && ctx.accountStatus !== "archived";
  const entitled = accountActive && !sectionHidden(baseKey, ctx.moduleAccess);
  const permitted = ctx.hasPermission ? ctx.hasPermission(baseKey) : true;

  if (!entry) {
    return {
      key: baseKey,
      label: baseKey,
      area: "Business Management",
      status: "live",
      core: false,
      applicabilityType: "DISABLED",
      applicable: false,
      defaultEnabled: false,
      ownerOverride: null,
      entitled: false,
      permitted,
      requiredCapability: reqCap,
      visibleInMenu: false,
      accessible: false,
      reason: "Unknown module key (not in MODULE_CATALOG).",
    };
  }

  if (entry.status === "planned") {
    return {
      key: entry.key,
      label: entry.label,
      area: entry.area,
      status: entry.status,
      core: false,
      applicabilityType: "DISABLED",
      applicable: false,
      defaultEnabled: false,
      ownerOverride: null,
      entitled: false,
      permitted: false,
      requiredCapability: reqCap,
      visibleInMenu: false,
      accessible: false,
      reason: entry.missing ?? "Planned — not built yet.",
    };
  }

  // 1. Core modules are always universal & enabled.
  if (entry.core) {
    return {
      key: entry.key,
      label: entry.label,
      area: entry.area,
      status: entry.status,
      core: true,
      applicabilityType: "UNIVERSAL",
      applicable: true,
      defaultEnabled: true,
      ownerOverride: null,
      entitled: accountActive,
      permitted,
      requiredCapability: reqCap,
      visibleInMenu: accountActive && permitted,
      accessible: accountActive && permitted,
      reason: "Core platform feature available to all businesses.",
    };
  }

  // 2. Hard capability gate (e.g., food-only KOT/BOT/Tables/Recipes never leak to non-food businesses).
  const capAllowed = reqCap
    ? hasCapability(bt, reqCap, ctx.capabilityOverrides, ctx.industryCapabilityDefaults)
    : true;
  if (reqCap && !capAllowed) {
    const capDef = CAPABILITY_DEFS.find((c) => c.key === reqCap);
    const isFoodLock = Boolean(capDef?.foodOnly);
    return {
      key: entry.key,
      label: entry.label,
      area: entry.area,
      status: entry.status,
      core: false,
      applicabilityType: isFoodLock ? "CATEGORY" : "CONDITIONAL",
      applicable: false,
      defaultEnabled: false,
      ownerOverride:
        typeof ctx.capabilityOverrides?.[reqCap] === "boolean"
          ? ctx.capabilityOverrides[reqCap]!
          : null,
      entitled,
      permitted,
      requiredCapability: reqCap,
      visibleInMenu: false,
      accessible: false,
      reason: isFoodLock
        ? `${capDef?.label ?? reqCap} is reserved for food & hospitality businesses.`
        : `Requires the "${capDef?.label ?? reqCap}" capability to be enabled.`,
    };
  }

  // 3. Determine ApplicabilityType, defaultEnabled & owner override across baseType + 50-category + 24-structure + services.
  let applicabilityType: ApplicabilityType = "UNIVERSAL";
  let defaultEnabled = true;
  let ownerOverride: boolean | null = null;
  let reason = "Available across all business types.";

  if (CATEGORY_MODULE_TOOL_IDS.has(baseKey)) {
    applicabilityType = "CATEGORY";
    defaultEnabled = moduleToolDefault(bt, baseKey as ModuleTool);
    reason = `Default for ${getBusinessType(bt).label}.`;
    if (catOverride?.enableByDefault?.includes(baseKey)) {
      defaultEnabled = true;
      reason = `Recommended for ${findCategory(ctx.industryCategory)?.label ?? ctx.industryCategory}.`;
    } else if (catOverride?.disableByDefault?.includes(baseKey)) {
      defaultEnabled = false;
      reason = `Not enabled by default for ${findCategory(ctx.industryCategory)?.label ?? ctx.industryCategory}.`;
    }
    if (baseKey === "menu" && !defaultEnabled && hasFoodServiceHint(ctx)) {
      applicabilityType = "SERVICE";
      defaultEnabled = true;
      reason = "Suggested from your configured food/menu services.";
    }
    const ov = toolOv[baseKey as keyof typeof toolOv];
    if (typeof ov === "boolean") {
      ownerOverride = ov;
      reason = ov ? "Enabled by business owner." : "Hidden by business owner.";
    }
  } else if (OPTIONAL_TOOL_IDS.has(baseKey)) {
    applicabilityType = "OPTIONAL";
    const hidden = defaultHiddenTools(bt);
    defaultEnabled = !hidden.includes(baseKey as (typeof OPTIONAL_TOOLS)[number]["id"]);
    reason = defaultEnabled
      ? `Suggested for ${getBusinessType(bt).label}.`
      : `Optional for ${getBusinessType(bt).label} (hidden by default).`;
    if (catOverride?.enableByDefault?.includes(baseKey)) {
      applicabilityType = "CATEGORY";
      defaultEnabled = true;
      reason = `Recommended for ${findCategory(ctx.industryCategory)?.label ?? ctx.industryCategory}.`;
    } else if (catOverride?.disableByDefault?.includes(baseKey)) {
      applicabilityType = "CATEGORY";
      defaultEnabled = false;
      reason = `Optional for ${findCategory(ctx.industryCategory)?.label ?? ctx.industryCategory}.`;
    }
    if (baseKey === "organisation" && structures.some((s) => MULTI_LOCATION_STRUCTURES.has(s))) {
      applicabilityType = "CONDITIONAL";
      defaultEnabled = true;
      reason = "Recommended for multi-branch/franchise operating structures.";
    }
    const ov = toolOv[baseKey as keyof typeof toolOv];
    if (typeof ov === "boolean") {
      ownerOverride = ov;
      reason = ov ? "Enabled by business owner." : "Hidden by business owner.";
    }
  } else if (reqCap) {
    applicabilityType = "CONDITIONAL";
    defaultEnabled = true;
    const capDef = CAPABILITY_DEFS.find((c) => c.key === reqCap);
    reason = `Enabled via ${capDef?.label ?? reqCap}.`;
    if (catOverride?.disableByDefault?.includes(baseKey)) {
      defaultEnabled = false;
      reason = `Not enabled by default for ${findCategory(ctx.industryCategory)?.label ?? ctx.industryCategory}.`;
    } else if (sub && catOverride?.enableByDefault?.includes(baseKey)) {
      applicabilityType = "CATEGORY";
      defaultEnabled = true;
      reason = `Recommended for ${sub.label}.`;
    }
  } else if (baseKey === "shop" && structures.some((s) => ONLINE_OR_OMNI_STRUCTURES.has(s))) {
    applicabilityType = "CONDITIONAL";
    defaultEnabled = true;
    reason = "Recommended for online/omnichannel operating structures.";
  } else if (baseKey === "service_jobs" && structures.some((s) => FIELD_SERVICE_STRUCTURES.has(s))) {
    applicabilityType = "CONDITIONAL";
    defaultEnabled = true;
    reason = "Recommended for field-service / mobile / service-area structures.";
  } else if (
    (baseKey === "warehouses" || baseKey === "stock" || baseKey === "purchase_orders") &&
    structures.some((s) => INVENTORY_STRUCTURES.has(s))
  ) {
    applicabilityType = "CONDITIONAL";
    defaultEnabled = true;
    reason = "Recommended for warehouse/manufacturing operations.";
  } else if (
    baseKey === "products" &&
    typeof ctx.productsCount === "number" &&
    ctx.productsCount > 0
  ) {
    applicabilityType = "PRODUCT";
    defaultEnabled = true;
    reason = `Active with ${ctx.productsCount} product${ctx.productsCount === 1 ? "" : "s"}.`;
  } else if (catOverride?.enableByDefault?.includes(baseKey)) {
    applicabilityType = "CATEGORY";
    defaultEnabled = true;
    reason = `Recommended for ${findCategory(ctx.industryCategory)?.label ?? ctx.industryCategory}.`;
  } else if (catOverride?.disableByDefault?.includes(baseKey)) {
    applicabilityType = "CATEGORY";
    defaultEnabled = false;
    reason = `Hidden by default for ${findCategory(ctx.industryCategory)?.label ?? ctx.industryCategory}.`;
  }

  const effectiveEnabled = ownerOverride ?? defaultEnabled;
  // Rooms & stays and Housekeeping belong only to accommodation/hospitality unless owner enables Rooms.
  if (baseKey === "housekeeping") {
    const roomsOn =
      toolOv["rooms" as keyof typeof toolOv] === true ||
      ((bt === "travel_tourism" || structures.some((s) => STAY_STRUCTURES.has(s))) &&
        catOverride?.disableByDefault?.includes("rooms") !== true &&
        catOverride?.disableByDefault?.includes("housekeeping") !== true);
    if (!roomsOn) {
      return {
        key: entry.key,
        label: entry.label,
        area: entry.area,
        status: entry.status,
        core: false,
        applicabilityType: "CATEGORY",
        applicable: false,
        defaultEnabled: false,
        ownerOverride: null,
        entitled,
        permitted,
        requiredCapability: reqCap,
        visibleInMenu: false,
        accessible: false,
        reason: "Housekeeping applies to hotels, resorts & stays (enable Rooms & stays first).",
      };
    }
  }
  // Pickup/Delivery Dispatch applies to commerce/logistics/food types or businesses that explicitly enable Dispatch / Orders / Online structures.
  if (baseKey === "dispatch_board") {
    const dispatchDefault =
      ORDER_DISPATCH_TYPES.has(bt) ||
      Boolean(catOverride?.enableByDefault?.includes("dispatch_board")) ||
      structures.some((s) => ONLINE_OR_OMNI_STRUCTURES.has(s) || s === "Delivery / dispatch") ||
      toolOv["orders" as keyof typeof toolOv] === true ||
      (typeof ctx.productsCount === "number" && ctx.productsCount > 0 && toolOv["orders" as keyof typeof toolOv] !== false);
    const dispatchExplicitOff =
      catOverride?.disableByDefault?.includes("dispatch_board") ||
      toolOv["orders" as keyof typeof toolOv] === false;
    const finalDispatch = Boolean(dispatchDefault && !dispatchExplicitOff);
    return {
      key: entry.key,
      label: entry.label,
      area: entry.area,
      status: entry.status,
      core: false,
      applicabilityType: "CATEGORY",
      applicable: finalDispatch || toolOv["orders" as keyof typeof toolOv] === true,
      defaultEnabled: finalDispatch,
      ownerOverride:
        typeof toolOv["orders" as keyof typeof toolOv] === "boolean"
          ? toolOv["orders" as keyof typeof toolOv]!
          : null,
      entitled,
      permitted,
      requiredCapability: reqCap,
      visibleInMenu: entitled && permitted && finalDispatch,
      accessible: entitled && permitted && finalDispatch,
      reason: finalDispatch
        ? "Enabled for delivery, pickup & dispatch workflows."
        : "Available when Table & online orders or Online shop is enabled.",
    };
  }

  const visibleInMenu = entitled && permitted && effectiveEnabled;
  // Direct URL access remains open when applicable & entitled & permitted, even if tucked out of sidebar menu.
  // (Only ownerOverride === false or hard capability lock blocks it in the menu helper.)
  const accessible = entitled && permitted && (!reqCap || capAllowed);

  return {
    key: entry.key,
    label: entry.label,
    area: entry.area,
    status: entry.status,
    core: false,
    applicabilityType,
    applicable: Boolean(!reqCap || capAllowed),
    defaultEnabled,
    ownerOverride,
    entitled,
    permitted,
    requiredCapability: reqCap,
    visibleInMenu,
    accessible,
    reason,
  };
}

/** Menu helper that upgrades `toolVisible()` with 50-category & 24-structure intelligence. */
export function isToolVisibleForContext(
  ctx: BusinessFeatureContext,
  toolId: string,
): boolean {
  const baseKey = toolId.split("#")[0] ?? toolId;
  const hasRichContext =
    Boolean(ctx.industryCategory) ||
    Boolean(ctx.operatingStructures?.length) ||
    Boolean(ctx.services?.length) ||
    baseKey === "housekeeping" ||
    baseKey === "dispatch_board";
  if (!hasRichContext) {
    return toolVisible(ctx.businessType, baseKey, ctx.toolOverrides);
  }
  const ev = evaluateFeatureApplicability(baseKey, ctx);
  if (!ev.applicable) return false;
  return ev.ownerOverride ?? ev.defaultEnabled;
}

/**
 * Shared guard for Owner sidebar/search AND Staff "My work" view visibility:
 * hides food-only, hotel/housekeeping, studio, or order-dispatch modules when irrelevant
 * to the active business type/category unless explicitly turned on.
 */
export function isContextualModuleAllowed(
  moduleId: string,
  ctx: BusinessFeatureContext,
): boolean {
  const baseKey = moduleId.split("#")[0] ?? moduleId;
  const bt = effectiveBaseType(ctx);
  if (!hasCapabilityMatch(baseKey, bt, ctx)) return false;
  if (sectionHidden(baseKey, ctx.moduleAccess)) return false;
  if (baseKey === "housekeeping" || baseKey === "rooms") {
    return isToolVisibleForContext(ctx, "rooms");
  }
  if (baseKey === "dispatch_board") {
    return evaluateFeatureApplicability("dispatch_board", ctx).accessible;
  }
  return true;
}

function hasCapabilityMatch(
  moduleKey: string,
  businessType: string,
  ctx: BusinessFeatureContext,
): boolean {
  const reqCap = MODULE_REQUIRED_CAPABILITY[moduleKey];
  if (!reqCap) return true;
  return hasCapability(
    businessType,
    reqCap,
    ctx.capabilityOverrides,
    ctx.industryCapabilityDefaults,
  );
}

/** Full applicability matrix across every registered module in `MODULE_CATALOG`. */
export function applicabilityMatrixForBusiness(ctx: BusinessFeatureContext): FeatureEvaluation[] {
  return MODULE_CATALOG.map((m) => evaluateFeatureApplicability(m.key, ctx));
}

/** Prioritized operational & growth tools recommended for this exact business configuration. */
export function discoverOperationalModules(
  ctx: BusinessFeatureContext,
  limit = 12,
): FeatureEvaluation[] {
  const matrix = applicabilityMatrixForBusiness(ctx);
  const priorityAreas = new Set<CatalogModule["area"]>([
    "Operations",
    "Online Store",
    "Inventory & Purchasing",
    "CRM & Leads",
    "Finance",
    "Customer Engagement",
    "Website & Marketing",
    "AI & Integrations",
    "Sales & Recruitment",
  ]);
  return matrix
    .filter(
      (e) =>
        !e.core &&
        e.status !== "planned" &&
        e.applicable &&
        e.entitled &&
        e.permitted &&
        e.visibleInMenu &&
        priorityAreas.has(e.area),
    )
    .sort((a, b) => {
      const rank = (x: FeatureEvaluation) =>
        x.applicabilityType === "CATEGORY" || x.applicabilityType === "SUBCATEGORY"
          ? 0
          : x.applicabilityType === "SERVICE" || x.applicabilityType === "CONDITIONAL"
            ? 1
            : 2;
      return rank(a) - rank(b) || a.label.localeCompare(b.label);
    })
    .slice(0, limit);
}

/** Unified Business Setup readiness check (reusable across Setup, Overview, and Onboarding). */
export function evaluateSetupReadiness(input: {
  name?: string | null;
  location?: string | null;
  ownerName?: string | null;
  ownerGender?: string | null;
  businessType?: string | null;
  customBusinessTypeName?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  teamCount: number;
  servicesCount: number;
  hasGoogleDestination?: boolean;
}) {
  const needsCustomType = input.businessType === "custom";
  const missingEssentials = [
    !input.name?.trim() && "business name",
    !input.location?.trim() && "location",
    !input.ownerName?.trim() && "owner name",
    !input.ownerGender?.trim() && "owner gender",
    needsCustomType && !input.customBusinessTypeName?.trim() && "custom business type",
  ].filter(Boolean) as string[];
  const essentialsOk = missingEssentials.length === 0;
  const contactOk = Boolean(input.phone?.trim() || input.whatsapp?.trim());
  const teamOk = input.teamCount > 0;
  const servicesOk = input.servicesCount > 0;
  const completedSteps = [essentialsOk, teamOk, servicesOk, contactOk].filter(Boolean).length;
  return {
    essentialsOk,
    teamOk,
    servicesOk,
    contactOk,
    googleDestinationOk: Boolean(input.hasGoogleDestination),
    missingEssentials,
    completedSteps,
    totalSteps: 4,
    percent: Math.round((completedSteps / 4) * 100),
  };
}
