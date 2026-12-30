// Pure helpers for post-order review links (?order=<uuid>&t=<token>):
// matches ordered dishes against review services, derives owner-style additional keywords,
// and prepares initial selections without ever overriding customer edits afterwards.
import type { ChecklistItem, ServiceItem } from "./review-rules";
import type { DynamicAspectOption } from "./review-page-config";
import { cleanOrderKeyword, type OrderReviewBehavior, type OrderReviewConfig, type ReviewPageStyleId } from "./review-page-styles";

export { cleanOrderKeyword };

export type VerifiedOrderItem = {
  name: string;
  qty: number;
  diet?: string;
  category?: string;
  spiceLevel?: string;
  menuWindow?: string;
};

export type PublicOrderReviewContext = {
  orderId: string;
  orderNo: number;
  mode: string;
  tableLabel: string;
  createdAt: string;
  items: VerifiedOrderItem[];
};

export type OrderReviewSeed = {
  serviceIds: string[];
  subServices: string[];
  orderedItems: string[];
  availableOrderItems: string[];
  checklistIds: string[];
  aspects: string[];
  keywords: string[];
  suggestedKeywords: string[];
};

export function normalizeOrderLabel(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function significantTokens(value: string): string[] {
  const stop = new Set(["and", "with", "the", "for", "veg", "non", "special", "combo", "regular", "large", "small", "half", "full", "plate", "pcs", "pc"]);
  return normalizeOrderLabel(value)
    .split(" ")
    .filter((t) => t.length >= 3 && !stop.has(t));
}

export function matchOrderedDishesToServices(
  orderItems: readonly VerifiedOrderItem[],
  services: readonly ServiceItem[],
): { serviceIds: string[]; subServices: string[]; orderedItems: string[] } {
  const serviceIds: string[] = [];
  const subServices: string[] = [];
  const orderedItems: string[] = [];
  const seenNames = new Set<string>();
  const addSvc = (id: string) => {
    if (!serviceIds.includes(id)) serviceIds.push(id);
  };
  const addSub = (label: string) => {
    if (!subServices.includes(label)) subServices.push(label);
  };

  for (const item of orderItems) {
    const cleanName = item.name.trim().slice(0, 100);
    if (!cleanName) continue;
    const normDish = normalizeOrderLabel(cleanName);
    if (!normDish || seenNames.has(normDish)) continue;
    seenNames.add(normDish);
    orderedItems.push(cleanName);
    if (orderedItems.length > 20) break;

    let matchedExact = false;
    for (const svc of services) {
      for (const sub of svc.sub_services) {
        if (normalizeOrderLabel(sub) === normDish) {
          addSvc(svc.id);
          addSub(sub);
          matchedExact = true;
        }
      }
      if (normalizeOrderLabel(svc.name) === normDish) {
        addSvc(svc.id);
        matchedExact = true;
      }
    }
    if (matchedExact) continue;

    // Secondary match: dish category matches service name or strong multi-token overlap
    const normCat = normalizeOrderLabel(item.category ?? "");
    const dishTokens = significantTokens(cleanName);
    let bestSvc: ServiceItem | null = null;
    let bestScore = 0;
    for (const svc of services) {
      const svcNorm = normalizeOrderLabel(svc.name);
      if (normCat && svcNorm && (svcNorm === normCat || (normCat.length >= 4 && (svcNorm.includes(normCat) || normCat.includes(svcNorm))))) {
        addSvc(svc.id);
        continue;
      }
      const svcTokens = new Set(significantTokens(`${svc.name} ${svc.sub_services.join(" ")}`));
      const hits = dishTokens.filter((t) => svcTokens.has(t)).length;
      if (hits > bestScore && (hits >= 2 || (hits === 1 && dishTokens.length === 1 && dishTokens[0]!.length >= 5))) {
        bestScore = hits;
        bestSvc = svc;
      }
    }
    if (bestSvc) addSvc(bestSvc.id);
  }

  return { serviceIds, subServices, orderedItems: orderedItems.slice(0, 20) };
}

export function orderKeywordQuota(style: ReviewPageStyleId, behavior: OrderReviewBehavior): number {
  if (behavior === "dishes_only") return 0;
  if (behavior === "match_style" && (style === "one_click" || style === "quick" || style === "emoji")) {
    return 3;
  }
  return 5;
}

const BEVERAGE_CAFE_RE =
  /\b(tea|chai|coffee|latte|espresso|cappuccino|americano|mocha|matcha|macchiato|cold brew|frappe|shake|milkshake|smoothie|juice|lemonade|mojito|mocktail|cocktail|beer|lager|ipa|whisky|whiskey|vodka|rum|gin|wine|sangria|spritz|cooler|lassi|falooda|boba|bubble tea|hot chocolate|bar|drinks|beverages|cafe|bakery|pastry|cake|brownie|croissant|muffin|donut|waffle)\b/i;

function defaultOrderModeKeywords(
  mode: string,
  items: readonly VerifiedOrderItem[],
  businessType?: string | null,
): string[] {
  const m = mode.trim().toLowerCase();
  const bt = (businessType ?? "").trim().toLowerCase();
  const isFood = bt ? bt === "food_beverage" || items.some((it) => Boolean(it.diet && it.diet.trim())) : true;
  const qtyTotal = items.reduce((n, it) => n + Math.max(1, it.qty || 1), 0);

  if (m === "quotation") {
    return [
      "Matched the agreed quote",
      "Clear communication",
      "Great quality & delivery",
      qtyTotal >= 3 ? "Smooth multi-session coordination" : "Great value for money",
    ];
  }
  if (m === "multi_day_project") {
    return [
      "Smooth multi-day coordination",
      "Coordinated team",
      "Delivered as promised",
      qtyTotal >= 3 ? "Consistent quality across sessions" : "Great overall execution",
    ];
  }
  if (m === "shoot") {
    return [
      "Comfortable coordination",
      "Creative quality",
      "Timely delivery",
      qtyTotal >= 3 ? "Captured every moment well" : "Great team effort",
    ];
  }

  if (!isFood) {
    const base: string[] = [];
    if (m === "delivery") {
      base.push("Neat packaging", "Timely delivery", "Matches description");
    } else if (m === "pickup" || m === "takeaway") {
      base.push("Easy pickup", "Ready on time", "Good product quality");
    } else {
      base.push("Good product quality", "Smooth checkout", "Helpful staff");
    }
    base.push(qtyTotal >= 3 ? "Consistent quality across items" : "Great value for money");
    return base;
  }

  const beverageMatches = items.filter((it) =>
    BEVERAGE_CAFE_RE.test(`${it.name} ${it.category ?? ""} ${it.menuWindow ?? ""}`),
  ).length;
  const hasBeverageCafe = beverageMatches > 0;
  const mostlyBeverageCafe = items.length > 0 && beverageMatches === items.length;

  const base: string[] = [];
  if (mostlyBeverageCafe) {
    if (m === "delivery") {
      base.push("Spill-proof packing", "Fresh & well-packed", "Timely delivery");
    } else if (m === "pickup" || m === "takeaway") {
      base.push("Quick pickup", "Freshly prepared", "Spill-proof packing");
    } else {
      base.push("Freshly prepared", "Refreshing taste", "Quick & polite service");
    }
  } else {
    if (m === "delivery") {
      base.push("Neat packaging", "Delivered warm & fresh", "Timely delivery");
    } else if (m === "pickup" || m === "takeaway") {
      base.push("Easy pickup", "Well-packed order", "Freshly packed");
    } else {
      base.push("Freshly prepared", "Quick & polite service", "Pleasant dining");
    }
    if (hasBeverageCafe) base.push("Great food & drinks");
  }

  const diet = resolveOrderDiet(items);
  if (diet === "Veg") base.push("Tasty vegetarian options");
  else if (diet === "Non-Veg") base.push("Rich & flavourful dishes");
  else if (diet === "Veg & Non-Veg") base.push("Great menu variety");

  if (qtyTotal >= 3) base.push("Consistent quality across items");
  else base.push(mostlyBeverageCafe ? "Good quality & value" : "Good portion & value");
  return base;
}

export function resolveOrderDiet(items: readonly VerifiedOrderItem[]): "" | "Veg" | "Non-Veg" | "Veg & Non-Veg" {
  let hasVeg = false;
  let hasNonVeg = false;
  for (const item of items) {
    const d = (item.diet ?? "").trim().toLowerCase();
    if (!d) continue;
    if (/non[\s_-]*veg|egg|chicken|mutton|fish|meat|prawn|seafood/.test(d)) hasNonVeg = true;
    else if (/veg|vegan|pure_veg/.test(d)) hasVeg = true;
  }
  if (hasVeg && hasNonVeg) return "Veg & Non-Veg";
  if (hasVeg) return "Veg";
  if (hasNonVeg) return "Non-Veg";
  return "";
}

export function deriveOrderReviewSeed(input: {
  order: PublicOrderReviewContext;
  services: readonly ServiceItem[];
  checklist: readonly ChecklistItem[];
  dynamicAspects: readonly DynamicAspectOption[];
  activeStyle: ReviewPageStyleId;
  config: OrderReviewConfig;
  oneClickQuickVibes?: readonly string[] | undefined;
  businessType?: string | null | undefined;
}): OrderReviewSeed {
  const matched = matchOrderedDishesToServices(input.order.items, input.services);
  const availableOrderItems = matched.orderedItems;
  const ownerKeywords = (input.config.additionalKeywords ?? []).map(cleanOrderKeyword).filter(Boolean);
  const vibeKeywords =
    input.activeStyle === "one_click"
      ? (input.oneClickQuickVibes ?? []).map(cleanOrderKeyword).filter(Boolean)
      : [];
  const contextKeywords = defaultOrderModeKeywords(input.order.mode, input.order.items, input.businessType)
    .map(cleanOrderKeyword)
    .filter(Boolean);

  const candidates: string[] = [];
  const seenCand = new Set<string>();
  const pushCand = (kw: string) => {
    const norm = normalizeOrderLabel(kw);
    if (!norm || seenCand.has(norm)) return;
    seenCand.add(norm);
    candidates.push(kw);
  };
  for (const k of ownerKeywords) pushCand(k);
  for (const k of vibeKeywords) pushCand(k);
  for (const k of contextKeywords) pushCand(k);

  if (!input.config.autoSelectOrderedItems) {
    return {
      serviceIds: [],
      subServices: [],
      orderedItems: [],
      availableOrderItems,
      checklistIds: [],
      aspects: [],
      keywords: [],
      suggestedKeywords: candidates.slice(0, 10),
    };
  }

  const quota = orderKeywordQuota(input.activeStyle, input.config.behavior);
  const pickedChecklistIds: string[] = [];
  const pickedAspects: string[] = [];
  const pickedKeywords: string[] = [];
  const usedNorms = new Set<string>();
  const checklistEligible = input.checklist.filter(
    (c) => c.enabled && (!c.service_id || matched.serviceIds.includes(c.service_id)),
  );

  for (const kw of candidates) {
    if (pickedChecklistIds.length + pickedAspects.length + pickedKeywords.length >= quota) break;
    const kwNorm = normalizeOrderLabel(kw);
    const ckMatch = checklistEligible.find((c) => {
      const n = normalizeOrderLabel(c.label);
      return n === kwNorm || (n.length >= 4 && (n.includes(kwNorm) || kwNorm.includes(n)));
    });
    if (ckMatch) {
      if (!pickedChecklistIds.includes(ckMatch.id)) pickedChecklistIds.push(ckMatch.id);
      usedNorms.add(kwNorm);
      continue;
    }
    const aspMatch = input.dynamicAspects.find((a) => {
      const n = normalizeOrderLabel(a.label);
      return n === kwNorm || (n.length >= 4 && (n.includes(kwNorm) || kwNorm.includes(n)));
    });
    if (aspMatch) {
      if (!pickedAspects.includes(aspMatch.label)) pickedAspects.push(aspMatch.label);
      usedNorms.add(kwNorm);
      continue;
    }
    pickedKeywords.push(kw);
    usedNorms.add(kwNorm);
  }

  const suggestedKeywords = candidates.filter((kw) => !usedNorms.has(normalizeOrderLabel(kw))).slice(0, 10);

  return {
    serviceIds: matched.serviceIds,
    subServices: matched.subServices,
    orderedItems: [...availableOrderItems],
    availableOrderItems,
    checklistIds: pickedChecklistIds,
    aspects: pickedAspects,
    keywords: pickedKeywords,
    suggestedKeywords,
  };
}
