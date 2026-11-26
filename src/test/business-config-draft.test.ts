import { describe, expect, it } from "vitest";
import { parseStructuredAiOutput } from "@/lib/ai-output";
import { businessConfigDraftSchema } from "@/lib/business-config-draft";

const service = (name: string) => ({ emoji: "🍗", name, description: "x", serviceType: "repeat", serviceCategory: "Non-Veg", subServices: [] });

describe("AI Business Assistant draft", () => {
  it("accepts a draft that leaves out customBusinessType, phone and team", () => {
    const raw = JSON.stringify({ businessName: "Annapurna", location: "Wanaparthy", businessType: "food_beverage", isGenderSpecificBusiness: false, owner: { name: "Ramesh", gender: "Male" }, services: [service("Biryani")] });
    const out = parseStructuredAiOutput(raw, businessConfigDraftSchema);
    expect(out.customBusinessType).toBe("");
    expect(out.phone).toBe("");
    expect(out.team).toEqual([]);
    expect(out.businessType).toBe("food_beverage");
  });

  it("repairs near-miss values instead of failing", () => {
    const raw = JSON.stringify({ businessName: "X", businessType: "not_a_type", owner: { name: "A", gender: "unknown" }, phone: 9876543210, extra: 1,
      services: [{ ...service("Tea"), serviceType: "monthly", serviceCategory: "Drinks" }, service("tea"), service("Coffee")] });
    const out = parseStructuredAiOutput(raw, businessConfigDraftSchema);
    expect(out.businessType).toBe("custom");
    expect(out.owner.gender).toBe("Non-binary");
    expect(out.phone).toBe("9876543210");
    expect(out.services.map((s: { name: string }) => s.name)).toEqual(["Tea", "Coffee"]);
    expect(out.services[0]).toMatchObject({ serviceType: "repeat", serviceCategory: "General" });
  });

  it("still rejects a draft with no services", () => {
    expect(() => parseStructuredAiOutput(JSON.stringify({ businessName: "X", services: [] }), businessConfigDraftSchema)).toThrow(/incomplete/i);
  });
});
