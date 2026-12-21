import { describe, expect, it } from "vitest";
import {
  buildLeadPayloadFromFields,
  decodeEnquiryField,
  encodeEnquiryField,
  ENQUIRY_PRESETS,
  newEnquiryField,
  resolveEnquiryFields,
} from "@/lib/enquiry-fields";
import { newSection } from "@/lib/landing";

describe("dynamic enquiry fields engine", () => {
  it("round-trips custom fields cleanly inside SectionItem", () => {
    const original = newEnquiryField({
      id: "budget",
      label: "Estimated budget",
      type: "select",
      required: true,
      width: "half",
      placeholder: "Select range",
      helpText: "Approximate total budget",
      options: ["Under ₹25k", "₹25k – ₹75k", "₹75k+"],
      mapTo: "answer",
    });
    const decoded = decodeEnquiryField(encodeEnquiryField(original));
    expect(decoded).toEqual(original);
  });

  it("maps legacy lead_form settings seamlessly when no custom items exist", () => {
    const sec = newSection("lead_form", {
      settings: {
        interests: "Wedding, Birthday",
        askTime: "yes",
        question: "Guest count?",
        question2: "Venue city?",
      },
    });
    const fields = resolveEnquiryFields(sec);
    expect(fields.map((f) => f.label)).toContain("Guest count?");
    expect(fields.map((f) => f.label)).toContain("Venue city?");
    expect(fields.find((f) => f.mapTo === "interest")?.options).toEqual(["Wedding", "Birthday"]);
  });

  it("builds a complete CRM lead payload including custom answers", () => {
    const fields = ENQUIRY_PRESETS["photography"]!.fields();
    const payload = buildLeadPayloadFromFields(fields, {
      name: "Priya",
      phone: "9876543210",
      event_type: "Wedding",
      event_date: "2027-02-14",
      city: "Hyderabad",
      coverage: "Candid Photography, Drone Coverage",
      budget: "₹75,000 – ₹1,50,000",
      notes: "2-day wedding",
    });
    expect(payload.name).toBe("Priya");
    expect(payload.phone).toBe("9876543210");
    expect(payload.interest).toBe("Wedding");
    expect(payload.preferredTime).toBe("2027-02-14");
    expect(payload.message).toBe("2-day wedding");
    expect(payload.answers["Event city / venue"]).toBe("Hyderabad");
    expect(payload.answers["Coverage needed"]).toBe("Candid Photography, Drone Coverage");
    expect(payload.answers["Estimated budget"]).toBe("₹75,000 – ₹1,50,000");
  });

  it("ships 5 ready-to-edit industry presets", () => {
    expect(Object.keys(ENQUIRY_PRESETS)).toEqual([
      "general",
      "photography",
      "restaurant",
      "salon",
      "clinic",
    ]);
    for (const preset of Object.values(ENQUIRY_PRESETS)) {
      const list = preset.fields();
      expect(list.some((f) => f.mapTo === "name")).toBe(true);
      expect(list.some((f) => f.mapTo === "phone" || f.mapTo === "email")).toBe(true);
    }
  });
});
