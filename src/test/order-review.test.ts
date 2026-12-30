import { describe, expect, it } from "vitest";
import {
  cleanOrderKeyword,
  deriveOrderReviewSeed,
  matchOrderedDishesToServices,
  resolveOrderDiet,
  type PublicOrderReviewContext,
} from "@/lib/order-review";
import { DEFAULT_ORDER_REVIEW_CONFIG, parsePageDesign } from "@/lib/review-page-styles";
import { buildReviewPrompt } from "@/lib/review-prompt";
import { DEFAULT_REVIEW_SETTINGS, type ChecklistItem, type ServiceItem } from "@/lib/review-rules";

const services: ServiceItem[] = [
  {
    id: "svc-biryani",
    emoji: "🍛",
    name: "Biryani & Rice",
    description: "Dum biryani",
    service_type: "repeat",
    service_category: "Non-Veg",
    sub_services: ["Chicken Dum Biryani", "Mutton Haleem", "Veg Pulao"],
  },
  {
    id: "svc-chai",
    emoji: "☕",
    name: "Irani Chai",
    description: "Hot beverages",
    service_type: "repeat",
    service_category: "Veg",
    sub_services: [],
  },
];

const checklist: ChecklistItem[] = [
  { id: "ck-fresh", section: "Food", label: "Freshly prepared", service_id: null, enabled: true },
  { id: "ck-pack", section: "Packing", label: "Neat packaging", service_id: null, enabled: true },
];

const order: PublicOrderReviewContext = {
  orderId: "550e8400-e29b-41d4-a716-446655440000",
  orderNo: 108,
  mode: "delivery",
  tableLabel: "",
  createdAt: "2026-12-30T10:00:00Z",
  items: [
    { name: "Chicken Dum Biryani", qty: 2, diet: "non_veg", category: "Biryani" },
    { name: "Irani Chai", qty: 1, diet: "veg", category: "Beverages" },
    { name: "Special Double Ka Meetha", qty: 1, diet: "veg", category: "Desserts" },
  ],
};

describe("post-order review matching & owner custom design rules", () => {
  it("matches ordered dishes against sub_services, service names, and retains unmatched dishes", () => {
    const res = matchOrderedDishesToServices(order.items, services);
    expect(res.serviceIds).toEqual(["svc-biryani", "svc-chai"]);
    expect(res.subServices).toEqual(["Chicken Dum Biryani"]);
    expect(res.orderedItems).toEqual(["Chicken Dum Biryani", "Irani Chai", "Special Double Ka Meetha"]);
  });

  it("adapts keyword count and prioritizes owner additionalKeywords based on selected style & behavior", () => {
    const oneClickSeed = deriveOrderReviewSeed({
      order,
      services,
      checklist,
      dynamicAspects: [],
      activeStyle: "one_click",
      config: {
        autoSelectOrderedItems: true,
        behavior: "match_style",
        additionalKeywords: ["Authentic taste", "Generous portions", "Hot & spicy", "Value for money"],
      },
      oneClickQuickVibes: ["Loved it"],
    });
    expect(oneClickSeed.orderedItems).toHaveLength(3);
    expect(oneClickSeed.keywords.length + oneClickSeed.checklistIds.length).toBeLessThanOrEqual(3);
    expect(oneClickSeed.keywords[0]).toBe("Authentic taste");

    const classicSeed = deriveOrderReviewSeed({
      order,
      services,
      checklist,
      dynamicAspects: [],
      activeStyle: "classic",
      config: {
        autoSelectOrderedItems: true,
        behavior: "match_style",
        additionalKeywords: ["Authentic taste", "Generous portions", "Neat packaging", "Hot & spicy"],
      },
    });
    expect(classicSeed.checklistIds).toContain("ck-pack");
    expect(classicSeed.keywords.length + classicSeed.checklistIds.length).toBe(5);

    const dishesOnlySeed = deriveOrderReviewSeed({
      order,
      services,
      checklist,
      dynamicAspects: [],
      activeStyle: "classic",
      config: { autoSelectOrderedItems: true, behavior: "dishes_only", additionalKeywords: ["Authentic taste"] },
    });
    expect(dishesOnlySeed.orderedItems).toHaveLength(3);
    expect(dishesOnlySeed.keywords).toEqual([]);
    expect(dishesOnlySeed.checklistIds).toEqual([]);
    expect(dishesOnlySeed.suggestedKeywords).toContain("Authentic taste");
  });

  it("sanitizes unsafe keywords, parses orderReview pageDesign defaults, and computes kept diet", () => {
    expect(cleanOrderKeyword("Fresh <script>")).toBe("Fresh script");
    expect(cleanOrderKeyword("https://evil.test/x")).toBe("");
    expect(resolveOrderDiet([{ name: "Irani Chai", qty: 1, diet: "veg" }])).toBe("Veg");
    expect(resolveOrderDiet(order.items)).toBe("Veg & Non-Veg");

    const parsed = parsePageDesign({
      style: "one_click",
      orderReview: {
        autoSelectOrderedItems: true,
        behavior: "dishes_and_keywords",
        additionalKeywords: ["Freshly baked", "Freshly baked", "https://bad.url"],
      },
    });
    expect(parsed.orderReview).toEqual({
      autoSelectOrderedItems: true,
      behavior: "dishes_and_keywords",
      additionalKeywords: ["Freshly baked"],
    });
    expect(parsePageDesign({}).orderReview).toEqual(DEFAULT_ORDER_REVIEW_CONFIG);
  });

  it("feeds ordered items, mode, and keywords into buildReviewPrompt and leaves sparse one-click off when ordered items exist", () => {
    const prompt = buildReviewPrompt({
      businessName: "Pista House",
      location: "Kurnool",
      businessType: "food_beverage",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Biryani & Rice",
      combinedServices: "Chicken Dum Biryani",
      serviceType: "repeat",
      serviceCategory: "Veg & Non-Veg",
      staff: null,
      experience: "",
      language: DEFAULT_REVIEW_SETTINGS.defaultLanguage,
      tone: "natural",
      length: "medium",
      orderedItems: ["Mutton Haleem"],
      orderMode: "delivery",
      orderKeywords: ["Authentic taste", "Neat packaging"],
      oneClick: true,
    });
    expect(prompt).toContain("Mutton Haleem");
    expect(prompt).toContain("Authentic taste, Neat packaging");
    expect(prompt).toContain("delivery order");
    expect(prompt).not.toContain("ONE-CLICK GENERAL VISIT MODE");
  });

  it("adapts post-order keywords and prompt wording for BOT cafes and non-food online stores", () => {
    const cafeOrder: PublicOrderReviewContext = {
      orderId: "550e8400-e29b-41d4-a716-446655440001",
      orderNo: 42,
      mode: "delivery",
      tableLabel: "",
      createdAt: "2026-12-30T11:00:00Z",
      items: [
        { name: "Cold Brew Coffee", qty: 1, category: "Beverages" },
        { name: "Belgian Chocolate Brownie", qty: 1, category: "Bakery" },
      ],
    };
    const cafeSeed = deriveOrderReviewSeed({
      order: cafeOrder,
      services: [],
      checklist: [],
      dynamicAspects: [],
      activeStyle: "classic",
      config: { autoSelectOrderedItems: true, behavior: "match_style", additionalKeywords: [] },
      businessType: "food_beverage",
    });
    expect(cafeSeed.orderedItems).toEqual(["Cold Brew Coffee", "Belgian Chocolate Brownie"]);
    expect(cafeSeed.keywords).toContain("Spill-proof packing");

    const shopOrder: PublicOrderReviewContext = {
      orderId: "550e8400-e29b-41d4-a716-446655440002",
      orderNo: 7,
      mode: "delivery",
      tableLabel: "",
      createdAt: "2026-12-30T12:00:00Z",
      items: [
        { name: "Ceramic Pour-Over Dripper", qty: 1, category: "Brew Gear" },
        { name: "Cotton Tote Bag", qty: 2, category: "Accessories" },
      ],
    };
    const shopSeed = deriveOrderReviewSeed({
      order: shopOrder,
      services: [],
      checklist: [],
      dynamicAspects: [],
      activeStyle: "classic",
      config: { autoSelectOrderedItems: true, behavior: "match_style", additionalKeywords: [] },
      businessType: "retail_ecommerce",
    });
    expect(shopSeed.orderedItems).toEqual(["Ceramic Pour-Over Dripper", "Cotton Tote Bag"]);
    expect(shopSeed.keywords).toContain("Matches description");
    expect(shopSeed.keywords).not.toContain("Delivered warm & fresh");
    expect(shopSeed.keywords).not.toContain("Pleasant dining");

    const retailPrompt = buildReviewPrompt({
      businessName: "Urban Craft Store",
      location: "Bengaluru",
      businessType: "retail_ecommerce",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Brew Gear",
      combinedServices: "Ceramic Pour-Over Dripper",
      serviceType: "repeat",
      serviceCategory: "General",
      staff: null,
      experience: "",
      language: DEFAULT_REVIEW_SETTINGS.defaultLanguage,
      tone: "natural",
      length: "medium",
      orderedItems: ["Ceramic Pour-Over Dripper"],
      orderMode: "dine_in",
      orderKeywords: ["Good product quality", "Smooth checkout"],
    });
    expect(retailPrompt).toContain("in-store / counter order");
    expect(retailPrompt).not.toContain("at the restaurant");

    const invoicePrompt = buildReviewPrompt({
      businessName: "Aura Salon & Studio",
      location: "Hyderabad",
      businessType: "beauty_personal_care",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Hair Care",
      combinedServices: "Keratin Hair Treatment",
      serviceType: "repeat",
      serviceCategory: "General",
      staff: null,
      experience: "",
      language: DEFAULT_REVIEW_SETTINGS.defaultLanguage,
      tone: "natural",
      length: "medium",
      orderedItems: ["Keratin Hair Treatment"],
      orderMode: "invoice",
      orderKeywords: ["Good product quality", "Helpful staff"],
    });
    expect(invoicePrompt).toContain("verified billed purchase / service invoice");

    const weddingQuoteOrder: PublicOrderReviewContext = {
      orderId: "550e8400-e29b-41d4-a716-446655440009",
      orderNo: 302,
      mode: "quotation",
      tableLabel: "",
      createdAt: "2026-12-30T13:00:00Z",
      items: [
        { name: "Traditional Photography", qty: 2, category: "Wedding Ceremony" },
        { name: "Candid Photography", qty: 2, category: "Sangeet" },
        { name: "Drone / Aerial Coverage", qty: 1, category: "Wedding Ceremony" },
      ],
    };
    const quoteSeed = deriveOrderReviewSeed({
      order: weddingQuoteOrder,
      services: [],
      checklist: [],
      dynamicAspects: [],
      activeStyle: "classic",
      config: { autoSelectOrderedItems: true, behavior: "match_style", additionalKeywords: [] },
      businessType: "photography_videography",
    });
    expect(quoteSeed.orderedItems).toEqual([
      "Traditional Photography",
      "Candid Photography",
      "Drone / Aerial Coverage",
    ]);
    expect(quoteSeed.keywords).toContain("Matched the agreed quote");

    const projectSeed = deriveOrderReviewSeed({
      order: { ...weddingQuoteOrder, mode: "multi_day_project" },
      services: [],
      checklist: [],
      dynamicAspects: [],
      activeStyle: "classic",
      config: { autoSelectOrderedItems: true, behavior: "match_style", additionalKeywords: [] },
      businessType: "events_entertainment",
    });
    expect(projectSeed.keywords).toContain("Smooth multi-day coordination");

    const multiPrompt = buildReviewPrompt({
      businessName: "Lumiere Weddings",
      location: "Hyderabad",
      businessType: "photography_videography",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Wedding Coverage",
      combinedServices: "Traditional Photography, Candid Photography",
      serviceType: "one-time",
      serviceCategory: "General",
      staff: null,
      experience: "",
      language: DEFAULT_REVIEW_SETTINGS.defaultLanguage,
      tone: "natural",
      length: "medium",
      orderedItems: ["Traditional Photography", "Candid Photography", "Drone / Aerial Coverage"],
      orderMode: "multi_day_project",
      orderKeywords: ["Smooth multi-day coordination", "Coordinated team"],
    });
    expect(multiPrompt).toContain("multi-day / multi-session project");
    expect(multiPrompt).toContain("Drone / Aerial Coverage");
  });
});
