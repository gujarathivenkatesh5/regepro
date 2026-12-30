import { describe, expect, it } from "vitest";
import {
  averageResponseHours,
  conversionRate,
  countByDay,
  ctaHref,
  dayKeys,
  inviteMessage,
  inviteShareHref,
  isOptedOut,
  needsEscalation,
  recommendedTools,
  responseGuidance,
  sentimentFor,
  slugify,
  staffForResponse,
  cleanSource,
  LEAD_CONTACT_METHODS,
  leadPreferredContact,
} from "@/lib/growth-rules";
import { buildContentPrompt, buildRefinePrompt, buildResponsePrompt, parseJsonAnswer } from "@/lib/growth-prompts";
import { duplicateSection, getTemplate, moveSection, moveSectionTo, newSection, parseSections, templatesFor, youtubeEmbed } from "@/lib/landing";

const biz = { id: "123456", phone: "98765 43210", whatsapp: "", maps_direction_link: "", name: "Annapurna", location: "Kurnool" };

describe("review replies", () => {
  it("maps ratings to sentiment: 4-5 positive, 3 neutral, 1-2 negative", () => {
    expect([5, 4, 3, 2, 1].map(sentimentFor)).toEqual(["positive", "positive", "neutral", "negative", "negative"]);
  });
  it("gives each rating its own reply guidance", () => {
    expect(responseGuidance(4).join(" ")).toMatch(/visit again/i);
    expect(responseGuidance(2).join(" ")).toMatch(/defensive/i);
    expect(responseGuidance(1).join(" ")).toMatch(/fake/i);
    expect(responseGuidance(1).join(" ")).toMatch(/private/i);
  });
  it("escalates 1-star and safety/legal complaints to a human", () => {
    expect(needsEscalation(1, "bad")).toBe(true);
    expect(needsEscalation(3, "I got food poisoning")).toBe(true);
    expect(needsEscalation(4, "Nice biryani")).toBe(false);
  });
  it("names staff only when the review mentions them", () => {
    const staff = [{ name: "Ravi Kumar", role: "Waiter" }, { name: "Sita", role: "Chef" }];
    expect(staffForResponse(staff, "Ravi served us quickly", "")?.name).toBe("Ravi Kumar");
    expect(staffForResponse(staff, "Great food, quick service", "")).toBeNull();
    expect(staffForResponse(staff, "Visited Sitapur branch", "")).toBeNull();
    expect(staffForResponse(staff, "Good", "Sita")?.name).toBe("Sita");
    expect(staffForResponse([{ name: "Dr. Ramesh Kumar", role: "Dentist" }], "Ramesh was very calm", "")?.name).toBe("Dr. Ramesh Kumar");
    expect(staffForResponse([{ name: "Dr. Ramesh Kumar", role: "Dentist" }], "Great care", "Ramesh")?.name).toBe("Dr. Ramesh Kumar");
  });
  it("tells the AI not to name anyone when no staff is mentioned", () => {
    const p = buildResponsePrompt({
      businessName: "A", businessCategory: "Food", location: "Kurnool", services: [], reviewerName: "", rating: 2,
      reviewText: "Cold food", staff: null, tone: "empathetic", length: "short", language: "match", brandVoice: "",
      instructions: "", signature: "", examples: [], action: "generate", currentText: "", count: 1,
    });
    expect(p).toContain("Do NOT name any staff member");
    expect(p).toContain("Never claim the review is fake");
    expect(p).toContain("Geographic context:");

    const withDoctor = buildResponsePrompt({
      businessName: "Smile Clinic", businessCategory: "Dental", location: "Kurnool", services: [], reviewerName: "", rating: 5,
      reviewText: "Dr. Ramesh explained everything", staff: { name: "Dr. Ramesh", role: "Dentist", gender: "Male" },
      tone: "warm", length: "short", language: "English", brandVoice: "",
      instructions: "", signature: "", examples: [], action: "generate", currentText: "", count: 1,
    });
    expect(withDoctor).toContain("respectful name");
    expect(withDoctor).not.toContain("by first name");
  });
  it("customer rewrite never allows new facts", () => {
    expect(buildRefinePrompt({ businessName: "A", text: "Good food", action: "detailed", language: "Telugu", rating: 5 })).toContain("Do NOT add any new facts");
    const content = buildContentPrompt({
      tool: "business_description", businessName: "A", category: "Food", location: "Kurnool",
      description: "", services: [], topic: "", audience: "", offer: "", language: "English", tone: "friendly", length: "medium", count: 1,
    });
    expect(content).toContain("never lock to a fixed paragraph count");
  });
  it("reads JSON answers inside code fences", () => {
    expect(parseJsonAnswer('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe("landing pages and buttons", () => {
  it("maps public inquiry phone and email choices to accepted lead values", () => {
    expect(leadPreferredContact(true)).toBe("call");
    expect(leadPreferredContact(false)).toBe("email");
    expect(LEAD_CONTACT_METHODS).toContain(leadPreferredContact(true));
  });

  it("makes clean slugs", () => {
    expect(slugify("Gold Buying — Kurnool!")).toBe("gold-buying-kurnool");
    expect(slugify("  Special   Offer ")).toBe("special-offer");
  });
  it("builds call and WhatsApp links from a 10-digit Indian number", () => {
    expect(ctaHref({ kind: "call", label: "" }, biz)).toBe("tel:+919876543210");
    expect(ctaHref({ kind: "whatsapp", label: "" }, biz)).toBe("https://wa.me/919876543210");
  });
  it("hides a button when the detail is missing or unsafe", () => {
    expect(ctaHref({ kind: "call", label: "" }, { ...biz, phone: "" })).toBe("");
    expect(ctaHref({ kind: "link", label: "", url: "javascript:alert(1)" }, biz)).toBe("");
    expect(ctaHref({ kind: "form", label: "" }, biz)).toBe("#enquiry");
  });
  it("shows templates for the business type first", () => {
    expect(templatesFor("jewelry_accessories")[0]?.types).toContain("jewelry_accessories");
    expect(templatesFor("unknown_type")[0]?.types).toEqual([]);
  });
  it("gold buying template keeps loan release and selling pledged gold separate", () => {
    const s = getTemplate("gold_buying").build({ name: "X", location: "", description: "" }, []);
    const items = s.find((x) => x.type === "services")!.items.map((i) => i.text).join(" ");
    expect(items).toMatch(/ornaments are returned/);
    expect(items).toMatch(/gold is not returned/);
  });
  it("moves sections and drops broken stored data", () => {
    const a = newSection("hero"), b = newSection("faq");
    expect(moveSection([a, b], b.id, -1).map((x) => x.type)).toEqual(["faq", "hero"]);
    expect(parseSections([a, { type: "nope" }, null])).toHaveLength(1);
  });
  it("drag ordering preserves every section and handles invalid targets safely", () => {
    const a = newSection("hero"), b = newSection("faq"), c = newSection("contact");
    expect(moveSectionTo([a, b, c], a.id, c.id).map((section) => section.id)).toEqual([b.id, c.id, a.id]);
    expect(moveSectionTo([a, b, c], "missing", c.id)).toEqual([a, b, c]);
  });
  it("duplicates section content with a new ID and independent editable values", () => {
    const original = newSection("services", { items: [{ title: "Cleaning", text: "Deep clean", extra: "100" }], settings: { button: "Book" } });
    const copy = duplicateSection([original], original.id)[1];
    expect(copy?.id).not.toBe(original.id);
    expect(copy?.items).toEqual(original.items);
    expect(copy?.items).not.toBe(original.items);
    expect(copy?.settings).not.toBe(original.settings);
  });
  it("only embeds YouTube videos", () => {
    expect(youtubeEmbed("https://youtu.be/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(youtubeEmbed("https://evil.example/video")).toBe("");
  });
});

describe("invitations", () => {
  it("are neutral: no star requests or rewards", () => {
    for (const lang of ["English", "Telugu", "Hindi"] as const) {
      const m = inviteMessage(lang, "Annapurna", "https://x.test/r/123456");
      expect(m).toContain("https://x.test/r/123456");
      expect(m).not.toMatch(/5\s*star|discount|reward|free/i);
    }
  });
  it("respect opt-outs regardless of phone formatting", () => {
    expect(isOptedOut(["+91 98765 43210"], "9876543210")).toBe(true);
    expect(isOptedOut(["a@b.com"], "A@B.com ")).toBe(true);
    expect(isOptedOut([], "9876543210")).toBe(false);
  });
  it("open WhatsApp with the message prefilled (nothing is sent automatically)", () => {
    expect(inviteShareHref("whatsapp", "9876543210", "hi there", "")).toBe("https://wa.me/919876543210?text=hi%20there");
  });
  it("accept only safe QR source codes", () => {
    expect(cleanSource("staff-ravi")).toBe("staff-ravi");
    expect(cleanSource("<script>")).toBe("");
  });
});

describe("analytics", () => {
  it("never invents a conversion rate without visits", () => {
    expect(conversionRate(0, 3)).toBeNull();
    expect(conversionRate(200, 7)).toBe(3.5);
  });
  it("counts events per day", () => {
    const keys = dayKeys(new Date("2026-11-01T10:00:00Z"), new Date("2026-11-03T01:00:00Z"));
    expect(keys).toEqual(["2026-11-01", "2026-11-02", "2026-11-03"]);
    expect(countByDay(["2026-11-02T05:00:00Z", "2026-11-02T09:00:00Z", "2026-10-01T00:00:00Z"], keys)).toEqual([0, 2, 0]);
  });
  it("averages reply time only over answered reviews", () => {
    expect(averageResponseHours([{ review_date: "2026-11-01", approved_at: "2026-11-02T00:00:00Z", posted_at: null }, { review_date: "2026-11-01", approved_at: null, posted_at: null }])).toBe(24);
    expect(averageResponseHours([])).toBeNull();
  });
});

describe("industry-relevant tools", () => {
  it("restaurants and gold buyers see different tools in a different order", () => {
    const food = recommendedTools("food_beverage").map((r) => r.template ?? r.tool);
    const gold = recommendedTools("jewelry_accessories").map((r) => r.template ?? r.tool);
    expect(food).toContain("restaurant_promo");
    expect(gold).toContain("gold_buying");
    expect(food).not.toEqual(gold);
  });
  it("every business gets the review reply studio first", () => {
    expect(recommendedTools("custom")[0]?.tool).toBe("responses");
  });
  it("maps every supported business type without generic gaps", async () => {
    const { BUSINESS_TYPE_IDS } = await import("@/lib/business-types");
    for (const id of BUSINESS_TYPE_IDS) {
      const recs = recommendedTools(id);
      expect(recs[0]?.tool, id).toBe("responses");
      expect(recs.length, id).toBeGreaterThanOrEqual(5);
    }
  });
});

describe("landing customization helpers", () => {
  it("allows only safe https links or anchor jumps and supports stats/banner_cta sections", async () => {
    const { safeExternalLink, SECTION_TYPES, newSection } = await import("@/lib/landing");
    expect(safeExternalLink("https://example.com/offer")).toBe("https://example.com/offer");
    expect(safeExternalLink("#enquiry")).toBe("#enquiry");
    expect(safeExternalLink("javascript:alert(1)")).toBe("");
    expect(safeExternalLink("http://insecure.example")).toBe("");
    expect(SECTION_TYPES).toContain("stats");
    expect(SECTION_TYPES).toContain("banner_cta");
    const stat = newSection("stats");
    expect(stat.type).toBe("stats");
    expect(stat.visible).toBe(true);
  });

  it("hardens safeImage against CSS injection, credentials, whitespace, and non-https URLs", async () => {
    const { safeImage } = await import("@/lib/landing");
    expect(safeImage("https://cdn.example.com/hero.jpg")).toBe("https://cdn.example.com/hero.jpg");
    expect(safeImage("/api/media/12345678-1234-1234-1234-123456789abc?variant=card")).toBe("/api/media/12345678-1234-1234-1234-123456789abc?variant=card");
    expect(safeImage("https://cdn.example.com/a.jpg);background:red")).toBe("");
    expect(safeImage("https://cdn.example.com/a'b.jpg")).toBe("");
    expect(safeImage('https://cdn.example.com/a"b.jpg')).toBe("");
    expect(safeImage("https://cdn.example.com/a\\b.jpg")).toBe("");
    expect(safeImage("https://cdn.example.com/a b.jpg")).toBe("");
    expect(safeImage("https://user:pass@cdn.example.com/a.jpg")).toBe("");
    expect(safeImage("http://cdn.example.com/a.jpg")).toBe("");
    expect(safeImage("javascript:alert(1)")).toBe("");
    expect(safeImage("https://cdn.example.com/a\n.jpg")).toBe("");
  });
});
