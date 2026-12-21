import { describe, expect, it } from "vitest";
import { reviewGenerationInputSchema } from "@/lib/review-generation-schema";

describe("public review generation input", () => {
  it("accepts the existing customer flow and defaults optional answer collections", () => {
    const parsed = reviewGenerationInputSchema.parse({
      requestKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      businessId: "AB23CD45EF",
      rating: 5,
      gender: "",
      serviceIds: [],
      subServices: [],
      staffName: null,
      experience: "The service was helpful.",
      language: "English",
      tone: "natural",
      length: "short",
    });

    expect(parsed.checklistIds).toEqual([]);
    expect(parsed.answers).toEqual({});
  });

  it("accepts optional multi-staff selection and per-staff personal notes", () => {
    const parsed = reviewGenerationInputSchema.parse({
      requestKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      businessId: "AB23CD45EF",
      rating: 5,
      gender: "",
      serviceIds: [],
      subServices: [],
      staffName: "Ravi",
      staffNames: ["Ravi", "Kumar"],
      staffNotes: { Ravi: "Helpful salesman", Kumar: "Fast valet parking" },
      experience: "",
      language: "English",
      tone: "natural",
      length: "medium",
    });

    expect(parsed.staffNames).toEqual(["Ravi", "Kumar"]);
    expect(parsed.staffNotes?.["Kumar"]).toBe("Fast valet parking");
  });

  it("rejects a request with an invalid business identifier", () => {
    expect(reviewGenerationInputSchema.safeParse({
      requestKey: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      businessId: "not-a-business",
      rating: 5,
      gender: "",
      serviceIds: [],
      subServices: [],
      staffName: null,
      experience: "The service was helpful.",
      language: "English",
      tone: "natural",
      length: "short",
    }).success).toBe(false);
  });
});