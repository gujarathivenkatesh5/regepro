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
    expect(out.industryCategory).toBe("");
    expect(out.customLinks).toEqual([]);
    expect(out.locations).toEqual([]);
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

  it("extracts and normalises full business profile, industry, socials, links and locations", () => {
    const raw = JSON.stringify({
      businessName: "Apex Auto Hub",
      location: "Austin, TX",
      industryCategory: "Automotive & Vehicles",
      industrySubcategory: "Car Showrooms",
      industryItem: "Electric Car Dealers",
      businessModels: ["b2c", "Dealership"],
      operatingStructures: ["multi-branch business", "Omnichannel business"],
      description: "Full-service EV showroom and service center in Austin.",
      website: "apexauto.example.com",
      businessEmail: "hello@apexauto.example.com",
      address: "400 Congress Ave",
      city: "Austin",
      state: "TX",
      postalCode: "78701",
      country: "United States",
      googlePlaceId: "ChIJ_test_123",
      manualReviewUrl: "https://g.page/r/test/review",
      owner: { name: "Sam", gender: "Male", role: "Managing Partner" },
      phone: "+1 512 555 0100",
      phone2: "+1 512 555 0101",
      whatsapp: "+15125550100",
      instagram: "https://instagram.com/apexauto",
      facebook: "javascript:alert(1)",
      customLinks: [
        { title: "Book test drive", url: "https://apexauto.example.com/book", linkType: "booking" },
        { title: "Duplicate booking", url: "https://apexauto.example.com/book", linkType: "booking" },
        { title: "Bad link", url: "javascript:void(0)", linkType: "other" },
      ],
      locations: [
        { name: "Downtown Showroom", locationType: "store", city: "Austin", country: "United States" },
        { name: "downtown showroom", locationType: "branch", city: "Austin" },
        { name: "East Austin Service Area", locationType: "service_area", coverage: ["East Austin", "Round Rock"] },
      ],
      services: [service("EV Sales")],
    });
    const out = parseStructuredAiOutput(raw, businessConfigDraftSchema);
    expect(out.industryCategory).toBe("automotive_vehicles");
    expect(out.owner.role).toBe("Managing Partner");
    expect(out.industrySubcategory).toBe("car_showrooms");
    expect(out.businessType).toBe("automotive");
    expect(out.businessModels).toEqual(["B2C – Business to Consumer", "Dealership"]);
    expect(out.operatingStructures).toEqual(["Multi-branch business", "Omnichannel business"]);
    expect(out.website).toBe("https://apexauto.example.com/");
    expect(out.businessEmail).toBe("hello@apexauto.example.com");
    expect(out.facebook).toBe("");
    expect(out.instagram).toBe("https://instagram.com/apexauto");
    expect(out.whatsapp).toBe("+15125550100");
    expect(out.customLinks).toHaveLength(1);
    expect(out.customLinks[0]).toMatchObject({ title: "Book test drive", linkType: "booking" });
    expect(out.locations).toHaveLength(2);
    expect(out.locations[1]).toMatchObject({ name: "East Austin Service Area", locationType: "service_area", coverage: ["East Austin", "Round Rock"] });
  });

  it("normalises subServices from snake_case, items, comma strings and objects", () => {
    const raw = JSON.stringify({
      business_name: "Studio Nova",
      business_type: "photography",
      owner: { name: "Maya", gender: "Female", role: "Lead Photographer" },
      services: [
        { name: "Wedding Photography", service_type: "one time", service_category: "general", sub_services: ["Candid", "Traditional", "candid"] },
        { name: "Pre-Wedding Shoot", items: "Outdoor, Studio; Drone Shots" },
        { name: "Album Design", variants: [{ name: "Flush Mount" }, { title: "Mini Album" }] },
      ],
    });
    const out = parseStructuredAiOutput(raw, businessConfigDraftSchema);
    expect(out.businessName).toBe("Studio Nova");
    expect(out.owner.role).toBe("Lead Photographer");
    expect(out.services[0]).toMatchObject({ serviceType: "one-time", serviceCategory: "General", subServices: ["Candid", "Traditional"] });
    expect(out.services[1]?.subServices).toEqual(["Outdoor", "Studio", "Drone Shots"]);
    expect(out.services[2]?.subServices).toEqual(["Flush Mount", "Mini Album"]);
  });

  it("still rejects a draft with no services", () => {
    expect(() => parseStructuredAiOutput(JSON.stringify({ businessName: "X", services: [] }), businessConfigDraftSchema)).toThrow(/incomplete/i);
  });
});
