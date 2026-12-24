import { describe, expect, it } from "vitest";
import { BUSINESS_TYPES, getDefaultServices } from "@/lib/business-types";
import {
  buildStaffList,
  businessAvailability,
  classifySetup,
  demoEndDateFrom,
  confirmedStaff,
  confirmedStaffList,
  contactDetailsOk,
  describeSelection,
  feedbackStats,
  filterServicesForDepartment,
  filterServicesForGender,
  filterStaffForGender,
  filterStaffForServices,
  formatStaffNames,
  hasEnoughToWrite,
  includeAllIndianLanguages,
  INDIAN_REVIEW_LANGUAGES,
  aiGatePassed,
  classifyServiceGender,
  classifyTextGender,
  serviceIncludesKids,
  resolveEffectiveServiceCategory,
  resolveEffectiveServiceType,
  normalizeServiceCategory,
  normalizeServiceType,
  isMixedLanguage,
  isPrivateFeedbackRating,
  languagesFor,
  respectfulTitle,
  reviewDestination,
  reviewDraftTextFits,
  toggleAllowedLanguage,
} from "@/lib/review-rules";
import { buildReviewPrompt, serviceDirectionRule } from "@/lib/review-prompt";

const today = new Date("2026-11-22T10:00:00Z");

describe("rating split", () => {
  it("shows the private feedback form first for 1 to 3 stars", () => {
    expect([1, 2, 3].every(isPrivateFeedbackRating)).toBe(true);
  });
  it("shows the review writer first for 4 and 5 stars", () => {
    expect(isPrivateFeedbackRating(4)).toBe(false);
    expect(isPrivateFeedbackRating(5)).toBe(false);
  });
});

describe("review draft character limit", () => {
  it("accepts exactly 4,000 Unicode characters and rejects 4,001", () => {
    expect(reviewDraftTextFits("a".repeat(4000))).toBe(true);
    expect(reviewDraftTextFits("a".repeat(4001))).toBe(false);
    expect(reviewDraftTextFits("🙂".repeat(4000))).toBe(true);
  });
});

describe("public AI access gates", () => {
  it("requires a confirmed true result and no database error", () => {
    expect(aiGatePassed(true, null)).toBe(true);
    expect(aiGatePassed(false, null)).toBe(false);
    expect(aiGatePassed(null, null)).toBe(false);
    expect(aiGatePassed(true, new Error("unavailable"))).toBe(false);
  });
});

describe("new business demo", () => {
  it("lasts 7 days from creation", () => {
    expect(demoEndDateFrom(today)).toBe("2026-11-29");
  });
});

describe("review page availability", () => {
  it("is open for active businesses regardless of demo date", () => {
    expect(businessAvailability("active", "2020-01-01", today).available).toBe(true);
  });
  it("keeps pending businesses paused until approved", () => {
    expect(businessAvailability("demo", "2026-12-30", today, "pending")).toEqual({ available: false, reason: "account_paused" });
  });
  it("is closed for expired and inactive businesses", () => {
    expect(businessAvailability("expired", null, today).available).toBe(false);
    expect(businessAvailability("inactive", null, today).available).toBe(false);
  });
  it("is open on the last demo day and closed the day after", () => {
    expect(businessAvailability("demo", "2026-11-22", today)).toEqual({ available: true, demoDaysLeft: 0 });
    expect(businessAvailability("demo", "2026-11-21", today).available).toBe(false);
  });
});

describe("default services", () => {
  it("gives food businesses the five food services", () => {
    expect(getDefaultServices("food_beverage").map((s) => s.name)).toEqual([
      "Dining Experience",
      "Food Quality",
      "Service",
      "Atmosphere",
      "Delivery/Takeout",
    ]);
  });
  it("falls back to Custom Business services for an unknown type", () => {
    expect(getDefaultServices("unknown").map((s) => s.name)).toEqual([
      "Overall Service",
      "Customer Service",
      "Quality",
      "Value",
    ]);
  });
  it("has all 28 categories from the original app", () => {
    expect(BUSINESS_TYPES).toHaveLength(28);
  });
});

describe("admin setup status", () => {
  it("classifies businesses like the original admin list", () => {
    expect(classifySetup({ name: "", setup_completed: false })).toBe("Un-setup / Empty");
    expect(classifySetup({ name: "Annapurna", setup_completed: false })).toBe("Partially Setup");
    expect(classifySetup({ name: "Annapurna", setup_completed: true })).toBe("Setup Completed");
  });
});

describe("gender-specific services", () => {
  const services = [{ name: "Men's Haircut" }, { name: "Women's Haircut" }, { name: "Facial" }];
  it("hides only the opposite gender while keeping shared/general services for both", () => {
    expect(filterServicesForGender(services, "Male", true).map((s) => s.name)).toEqual(["Men's Haircut", "Facial"]);
    expect(filterServicesForGender(services, "Female", true).map((s) => s.name)).toEqual(["Women's Haircut", "Facial"]);
    expect(filterServicesForGender(services, "", true).map((s) => s.name)).toEqual(["Men's Haircut", "Women's Haircut", "Facial"]);
  });
  it("keeps all services when none are tagged yet", () => {
    const untagged = [{ name: "Consultation" }, { name: "Checkup" }];
    expect(filterServicesForGender(untagged, "Male", true).map((s) => s.name)).toEqual(["Consultation", "Checkup"]);
  });
  it("shows everything when the business is not gender specific", () => {
    expect(filterServicesForGender(services, "Male", false)).toHaveLength(3);
  });
  it("never re-introduces excluded services when all services are excluded", () => {
    expect(filterServicesForGender([{ name: "Women's Haircut" }], "Male", true)).toEqual([]);
  });
});

describe("gender-specific staff safety filter", () => {
  const team = [
    { name: "Arjun", gender: "Male", role: "Stylist" },
    { name: "Priya", gender: "Female", role: "Stylist" },
    { name: "Sam", gender: "Non-binary", role: "Stylist" },
    { name: "Alex", gender: "", role: "Receptionist" },
  ];

  it("shows only staff matching the selected gender for safety", () => {
    expect(filterStaffForGender(team, "Male", true).map((m) => m.name)).toEqual(["Arjun"]);
    expect(filterStaffForGender(team, "Female", true).map((m) => m.name)).toEqual(["Priya"]);
    expect(filterStaffForGender(team, "", true)).toHaveLength(4);
    expect(filterStaffForGender(team, "Female", false)).toHaveLength(4);
  });

  it("returns empty rather than leaking opposite-gender staff when no match exists", () => {
    expect(filterStaffForGender([{ name: "Arjun", gender: "Male", role: "Barber" }], "Female", true)).toEqual([]);
    expect(filterStaffForGender([{ name: "Alex", gender: "", role: "Helper" }], "Female", true)).toEqual([]);
  });
});

describe("department-scoped services", () => {
  const services = [
    { name: "Wedding Shoot", department_id: "dept-photo" },
    { name: "Video Editing", department_id: "dept-video" },
    { name: "General Consultation", department_id: null },
  ];
  it("returns only matching department services plus business-wide services", () => {
    expect(filterServicesForDepartment(services, "dept-photo").map((s) => s.name)).toEqual(["Wedding Shoot", "General Consultation"]);
  });
  it("returns all services when no department is specified", () => {
    expect(filterServicesForDepartment(services, null)).toHaveLength(3);
  });
});

describe("staff mentioned in the review", () => {
  const staff = [
    { name: "Ravi", gender: "Male", role: "Owner" },
    { name: "Lakshmi", gender: "Female", role: "Manager" },
  ];
  it("mentions nobody unless the customer confirms who helped", () => {
    expect(confirmedStaff(staff, null)).toBeNull();
  });
  it("only accepts a name from the business's own team", () => {
    expect(confirmedStaff(staff, "Lakshmi")?.role).toBe("Manager");
    expect(confirmedStaff(staff, "Someone Else")).toBeNull();
  });
  it("uses Dr. for doctors and Mr./Ms. otherwise", () => {
    expect(respectfulTitle({ name: "A", gender: "Female", role: "Dentist" })).toBe("Dr.");
    expect(respectfulTitle({ name: "B", gender: "Male", role: "Chef" })).toBe("Mr.");
    expect(respectfulTitle({ name: "C", gender: "Female", role: "Manager" })).toBe("Ms.");
  });
});

describe("services in the review", () => {
  const biryani = { name: "Biryani", sub_services: ["Chicken Biryani", "Mutton Biryani"] };
  const said = (chosen: { name: string; sub_services: string[] }[], subs: string[]) =>
    describeSelection(chosen, subs).combined;
  it("uses only what the customer picked, never extra items", () => {
    expect(said([biryani], ["Mutton Biryani"])).toBe("Mutton Biryani");
  });
  it("names the chosen item instead of its main category, in any trade", () => {
    expect(said([{ name: "Necklace", sub_services: ["Long Necklace", "Choker"] }], ["Long Necklace"])).toBe("Long Necklace");
    expect(said([{ name: "Idli", sub_services: ["Ghee Idli", "Podi Idli"] }], ["Ghee Idli"])).toBe("Ghee Idli");
    expect(said([{ name: "Starters", sub_services: ["Paneer Tikka"] }], ["Paneer Tikka"])).toBe("Paneer Tikka");
    expect(said([{ name: "ఇడ్లీ", sub_services: ["నెయ్యి ఇడ్లీ"] }], ["నెయ్యి ఇడ్లీ"])).toBe("నెయ్యి ఇడ్లీ");
  });
  it("keeps a main service that has no item picked under it", () => {
    const haircut = { name: "Haircut", sub_services: ["Layer Cut"] };
    const spa = { name: "Hair Spa", sub_services: ["Keratin Spa"] };
    expect(said([{ name: "Necklace", sub_services: ["Long Necklace"] }], [])).toBe("Necklace");
    expect(said([haircut, spa], ["Layer Cut"])).toBe("Layer Cut and Hair Spa");
    expect(said([{ name: "Idli", sub_services: [] }, { name: "Vada", sub_services: ["Sambar Vada"] }], ["Sambar Vada"])).toBe("Idli and Sambar Vada");
  });
  it("never lists the same item twice and reports the first specific item as the main one", () => {
    const a = { name: "Tiffins", sub_services: ["Ghee Idli"] };
    const b = { name: "Specials", sub_services: ["ghee idli", "Ghee Idli"] };
    expect(said([a, b], ["Ghee Idli", "ghee idli"])).toBe("Ghee Idli");
    expect(describeSelection([biryani], ["Mutton Biryani"]).primary).toBe("Mutton Biryani");
    expect(describeSelection([biryani], []).primary).toBe("Biryani");
  });
  it("drops items that don't belong to a chosen service", () => {
    expect(describeSelection([biryani], ["Paneer Tikka"]).subServices).toEqual([]);
  });
  it("needs a chosen service or at least 10 characters of the customer's own words or staff note", () => {
    expect(hasEnoughToWrite(0, "good")).toBe(false);
    expect(hasEnoughToWrite(0, "Tasty and quick")).toBe(true);
    expect(hasEnoughToWrite(1, "")).toBe(true);
    expect(hasEnoughToWrite(0, "", 0, "explained purity patiently")).toBe(true);
    expect(hasEnoughToWrite(0, "nice", 0, "polite")).toBe(true);
    expect(hasEnoughToWrite(0, "good", 0, "ok")).toBe(false);
  });
});

describe("review prompt", () => {
  const base = {
    businessName: "Annapurna",
    location: "Wanaparthy",
    businessType: "food_beverage",
    isGenderSpecific: false,
    reviewerGender: "" as const,
    rating: 5,
    serviceName: "Biryani",
    combinedServices: "Biryani",
    serviceType: "repeat",
    serviceCategory: "Non-Veg",
    experience: "",
    language: "Telugu",
    tone: "natural" as const,
    length: "short" as const,
    random: () => 0.99,
  };
  it("tells the AI not to name staff when none was confirmed", () => {
    expect(buildReviewPrompt({ ...base, staff: null })).toContain("Do NOT mention any staff member by name");
  });
  it("writes in the customer's chosen language", () => {
    expect(buildReviewPrompt({ ...base, staff: null })).toContain("Write the whole text in Telugu using Telugu script only");
  });
  it("uses a neutral perspective unless the customer chose one", () => {
    expect(buildReviewPrompt({ ...base, staff: null })).toContain("Do not assume or reveal the reviewer's gender");
  });
  it("states the chosen length as a firm word range", () => {
    expect(buildReviewPrompt({ ...base, staff: null, length: "very_short" })).toContain("12-22 words");
    expect(buildReviewPrompt({ ...base, staff: null, length: "short" })).toContain("25-45 words");
    expect(buildReviewPrompt({ ...base, staff: null, length: "medium" })).toContain("55-85 words");
    const longPrompt = buildReviewPrompt({ ...base, staff: null, length: "long" });
    const veryLongPrompt = buildReviewPrompt({ ...base, staff: null, length: "very_long" });
    expect(longPrompt).toContain("110-160 words");
    expect(veryLongPrompt).toContain("175-240 words");
    for (const len of ["very_short", "short", "medium", "long", "very_long"] as const) {
      const prompt = buildReviewPrompt({ ...base, staff: null, length: len });
      expect(prompt).toContain("Paragraph layout:");
      expect(prompt).toContain("never locked");
      expect(prompt).not.toMatch(/ONE single paragraph|TWO separate paragraphs|THREE separate paragraphs|ONE sentence only|1, 2, or 3 paragraphs|around \d+-\d+ natural sentences|Single continuous paragraph|Two (?:short|balanced)|Three brief/i);
    }
  });
  it("repeats the customer's language, tone and length as required choices", () => {
    expect(buildReviewPrompt({ ...base, staff: null, tone: "professional", length: "long" }))
      .toContain("Language: Telugu. Tone: professional. Length: Long:");
  });
  it("does not shrink a chosen long review just because facts are few", () => {
    expect(buildReviewPrompt({ ...base, staff: null, length: "long" })).not.toContain("write a shorter, neutral review");
  });
  it("combines multiple selected services without splitting out the first as a separate main service", () => {
    const prompt = buildReviewPrompt({
      ...base,
      staff: null,
      serviceName: "Traditional Photography",
      mainItem: "Traditional Photography",
      combinedServices: "Traditional Photography, Cinematic Wedding Film and Pre-Wedding Shoot",
    });
    expect(prompt).toContain("ONE combined order/booking");
    expect(prompt).not.toContain("**Main Service Received:**");
    expect(prompt).toContain("NEVER say you chose them for just the first service");
  });
  it("sets logical who-went-to-whom rules across business categories and location types", () => {
    expect(serviceDirectionRule({ businessType: "photography_videography", serviceName: "Wedding Photography", combinedServices: "Traditional Photography", experienceLocation: null }))
      .toContain("NEVER say the customer went to the business's shop/studio");
    expect(serviceDirectionRule({ businessType: "photography_videography", serviceName: "Studio Portrait", combinedServices: "Passport Photo", experienceLocation: null }))
      .toContain("physical location");
    expect(serviceDirectionRule({ businessType: "home_services_repairs", serviceName: "AC Repair", combinedServices: "Gas Refill", experienceLocation: null }))
      .toContain("home, venue, or project site");
    expect(serviceDirectionRule({ businessType: "technology_communication", serviceName: "Web Design", combinedServices: "SEO", experienceLocation: { name: "Online", area: "", type: "online", typeLabel: "", coverage: [] } }))
      .toContain("online/remote");
    expect(serviceDirectionRule({ businessType: "food_beverage", serviceName: "Biryani", combinedServices: "Home Delivery", experienceLocation: null }))
      .toContain("delivered to the customer");
    expect(serviceDirectionRule({ businessType: "legal_notary_compliance", serviceName: "Agreement Review", combinedServices: "Contract Drafting", experienceLocation: null }))
      .toContain("neutral action verbs");
  });
});

describe("private feedback contact details", () => {
  it("are optional when the customer doesn't ask to be contacted", () => {
    expect(contactDetailsOk(false, "", "")).toBe(true);
  });
  it("need an email or phone when the customer asks to be contacted", () => {
    expect(contactDetailsOk(true, "", "")).toBe(false);
    expect(contactDetailsOk(true, "", "+91 98765 43210")).toBe(true);
  });
  it("reject an invalid email even when optional", () => {
    expect(contactDetailsOk(false, "not-an-email", "")).toBe(false);
  });
});

describe("owner dashboard numbers", () => {
  it("counts 4+ stars as high and 1-2 stars as low; 3 is neither", () => {
    expect(feedbackStats([5, 4, 3, 2, 1])).toEqual({ total: 5, average: 3, high: 2, low: 2 });
  });
});

describe("google review link", () => {
  it("uses the write-review page when a Place ID is set", () => {
    expect(reviewDestination("ChIJabc", "", "X", "Y").url).toBe(
      "https://search.google.com/local/writereview?placeid=ChIJabc",
    );
  });
  it("uses the owner's manual link when there is no Place ID", () => {
    expect(reviewDestination("", "https://g.page/r/abc/review", "X", "Y")).toEqual({
      url: "https://g.page/r/abc/review",
      kind: "manual",
    });
  });
  it("falls back to a labelled Maps search for name and location", () => {
    expect(reviewDestination("", "", "Annapurna", "Wanaparthy")).toEqual({
      url: "https://www.google.com/maps/search/?api=1&query=Annapurna%20Wanaparthy",
      kind: "maps_search",
    });
  });
});

describe("owner role & multi-staff selection & specialty auto-matching", () => {
  it("keeps the owner's custom role from team without duplicating a hardcoded Owner row", () => {
    const team = [
      { name: "Dr. Rao", gender: "Male", role: "Chief Dentist" },
      { name: "Anita", gender: "Female", role: "Receptionist" },
    ];
    expect(buildStaffList("dr. rao", "Male", team)).toEqual(team);
    expect(buildStaffList("Ravi", "Male", team)).toEqual([
      { name: "Ravi", gender: "Male", role: "Owner" },
      ...team,
    ]);
    // Inherits ownerGender when the matching team row left gender blank, and deduplicates team rows case-insensitively.
    const merged = buildStaffList("Dr. Rao", "Male", [
      { name: "  dr. rao ", gender: "", role: "Chief Dentist" },
      { name: "Anita", gender: "", role: "Receptionist" },
      { name: "anita ", gender: "Female", role: "" },
    ]);
    expect(merged).toEqual([
      { name: "dr. rao", gender: "Male", role: "Chief Dentist" },
      { name: "Anita", gender: "Female", role: "Receptionist" },
    ]);
    expect(confirmedStaffList(merged, ["  DR. RAO ", "anita"]).map((m) => m.name)).toEqual(["dr. rao", "Anita"]);
  });

  const clinicTeam = [
    { name: "Dr. Kiran", gender: "Male", role: "Orthodontist" },
    { name: "Dr. Meena", gender: "Female", role: "Ortho Specialist" },
    { name: "Dr. Suresh", gender: "Male", role: "Endodontist" },
    { name: "Dr. Priya", gender: "Female", role: "Pediatric Dentist" },
    { name: "Kavya", gender: "Female", role: "Receptionist" },
  ];

  it("recognizes specialist doctor titles accurately", () => {
    expect(respectfulTitle(clinicTeam[0]!)).toBe("Dr.");
    expect(respectfulTitle(clinicTeam[2]!)).toBe("Dr.");
    expect(respectfulTitle({ name: "Dr. Anu", gender: "Female", role: "Cardiologist" })).toBe("Dr.");
    expect(respectfulTitle({ name: "Dr. Rao", gender: "Male", role: "MBBS, MD" })).toBe("Dr.");
    expect(respectfulTitle({ name: "Rajesh", gender: "Male", role: "MD & CEO" })).toBe("Mr.");
    expect(respectfulTitle(clinicTeam[4]!)).toBe("Ms.");
  });

  it("filters Orthodontics to ONLY matching Ortho doctors (moving others out of default view)", () => {
    const match = filterStaffForServices(clinicTeam, [{ name: "Orthodontics" }], ["Aligners"]);
    expect(match.hasSpecialistMatch).toBe(true);
    expect(match.matchedLabels).toEqual(["Orthodontics"]);
    expect(match.recommended.map((m) => m.name)).toEqual(["Dr. Kiran", "Dr. Meena"]);
    expect(match.others.map((m) => m.name)).toEqual(["Dr. Suresh", "Dr. Priya", "Kavya"]);
  });

  it("keeps all staff visible when no specialist role matches the chosen service", () => {
    const match = filterStaffForServices(clinicTeam, [{ name: "General Checkup" }], []);
    expect(match.hasSpecialistMatch).toBe(false);
    expect(match.recommended.length).toBe(clinicTeam.length);
  });

  it("validates multiple confirmed staff members, deduplicates, and formats for DB storage", () => {
    const salesTeam = [
      { name: "Ravi", gender: "Male", role: "Salesman" },
      { name: "Kumar", gender: "Male", role: "Valet Parking" },
      { name: "Sneha", gender: "Female", role: "Cashier" },
    ];
    const picked = confirmedStaffList(salesTeam, ["Ravi", "Kumar", "Ravi", "Fake Person"]);
    expect(picked.map((m) => m.name)).toEqual(["Ravi", "Kumar"]);
    expect(formatStaffNames(picked)).toBe("Ravi, Kumar");
  });

  it("writes distinct role-specific experiences and pronouns when multiple staff are selected", () => {
    const staffMembers = [
      { name: "Ravi", gender: "Male", role: "Salesman" },
      { name: "Kumar", gender: "Male", role: "Valet Parking" },
    ];
    const prompt = buildReviewPrompt({
      businessName: "Metro Motors",
      location: "Hyderabad",
      businessType: "automotive",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Car Showroom",
      combinedServices: "SUV Test Drive",
      serviceType: "one-time",
      serviceCategory: "General",
      staff: staffMembers[0]!,
      staffMembers,
      staffNotes: {
        Ravi: "Explained variants patiently",
        Kumar: "Parked safely and brought the car quickly",
      },
      experience: "",
      language: "English",
      tone: "natural",
      length: "medium",
      random: () => 0,
    });
    expect(prompt).toContain("ALL 2 people below");
    expect(prompt).toContain('Role: "Salesman"');
    expect(prompt).toContain('Role: "Valet Parking"');
    expect(prompt).toContain("Explained variants patiently");
    expect(prompt).toContain("Parked safely and brought the car quickly");
    expect(prompt).toContain("never swap or blend two people's duties");
    expect(prompt).toContain("Specific Customer Notes About Staff (HIGHEST PRIORITY");
  });

  it("elevates staff notes (case-insensitive) and Journey answers into prompt context", () => {
    const prompt = buildReviewPrompt({
      businessName: "Sri Balaji Gold",
      location: "Kurnool",
      businessType: "retail_shopping",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Gold Appraisal",
      combinedServices: "Gold Appraisal",
      serviceType: "one-time",
      serviceCategory: "General",
      staff: { name: "Dr. Ramesh", gender: "Male", role: "Valuer" },
      staffNotes: { "  dr. ramesh ": "checked karat purity right in front of us" },
      journeyAnswers: [{ question: "What stood out?", answer: "Transparent weighing machine" }],
      experience: "",
      language: "English",
      tone: "natural",
      length: "medium",
      random: () => 0,
    });
    expect(prompt).toContain("Specific Customer Notes About Staff (HIGHEST PRIORITY");
    expect(prompt).toContain("About Dr. Ramesh: \"checked karat purity right in front of us\"");
    expect(prompt).toContain("Customer's note about Dr. Ramesh");
    expect(prompt).toContain("Customer's Additional Answers");
    expect(prompt).toContain("Transparent weighing machine");
  });
});

describe("international language opt-in preserves Indian languages", () => {
  it("adds an international language on top of all active Indian languages when starting from default []", () => {
    const next = toggleAllowedLanguage([], "Arabic", true);
    expect(next).toContain("Arabic");
    for (const l of INDIAN_REVIEW_LANGUAGES) expect(next).toContain(l);
    expect(
      languagesFor({ allowedLanguages: next, allowMixed: true, defaultLanguage: "English" }),
    ).toEqual(expect.arrayContaining(["English", "Telugu", "Hindi", "Arabic"]));

    // Adding a second international language preserves both Indian defaults and Arabic.
    const next2 = toggleAllowedLanguage(next, "French", true);
    expect(next2).toEqual(expect.arrayContaining(["Telugu", "Hindi", "Arabic", "French"]));

    // Removing the only international language collapses cleanly back to default [].
    const back = toggleAllowedLanguage(next, "Arabic", true);
    expect(back).toEqual([]);
  });

  it("respects allowMixed=false when adding an international language from default []", () => {
    const next = toggleAllowedLanguage([], "Spanish", false);
    expect(next).toContain("Spanish");
    expect(next).toContain("Telugu");
    expect(next.some((l) => isMixedLanguage(l))).toBe(false);
  });

  it("keeps explicit Indian subset intact and restores all Indian languages via includeAllIndianLanguages", () => {
    const subset = toggleAllowedLanguage(["English", "Telugu"], "French", true);
    expect(subset).toEqual(["English", "Telugu", "French"]);

    const restored = includeAllIndianLanguages(["Arabic"], true);
    expect(restored).toContain("Arabic");
    for (const l of INDIAN_REVIEW_LANGUAGES) expect(restored).toContain(l);
    expect(includeAllIndianLanguages(["English", "Telugu"], true)).toEqual([]);
  });
});

describe("gender-specific service classification, kids & sub-service filtering", () => {
  const catalog = [
    { id: "1", name: "Men's Haircut", sub_services: ["Fade", "Classic"] },
    { id: "2", name: "Beard Trim", sub_services: [] },
    { id: "3", name: "Women's Haircut", sub_services: ["Layer Cut"] },
    { id: "4", name: "Bridal Makeup", sub_services: [] },
    { id: "5", name: "Kids Haircut", sub_services: ["Boys Fade", "Girls Trim", "Toddler Cut"] },
    { id: "6", name: "Boys Haircut", sub_services: [] },
    { id: "7", name: "Girls Haircut", sub_services: [] },
    { id: "8", name: "Hair Spa", sub_services: [] },
    { id: "9", name: "Unisex Facial", sub_services: [] },
    { id: "10", name: "Men & Women Facial", sub_services: [] },
    { id: "11", name: "Bridal & Groom Package", sub_services: [] },
    { id: "12", name: "Hair Services", sub_services: ["Men's Styling", "Women's Blowdry", "Kids Trim", "Head Massage"] },
  ];

  it("classifies male, female, kids, explicit unisex, and untagged general services accurately", () => {
    expect(classifyServiceGender({ name: "Men's Haircut" })).toBe("male");
    expect(classifyServiceGender({ name: "Beard Trim" })).toBe("male");
    expect(classifyServiceGender({ name: "Boys Haircut" })).toBe("kids");
    expect(classifyServiceGender({ name: "Men & Kids Cut" })).toBe("male");
    expect(classifyServiceGender({ name: "Women's Haircut" })).toBe("female");
    expect(classifyServiceGender({ name: "Bridal Makeup" })).toBe("female");
    expect(classifyServiceGender({ name: "Girls Haircut" })).toBe("kids");
    expect(classifyServiceGender({ name: "Women & Kids Styling" })).toBe("female");
    expect(classifyServiceGender({ name: "Kids Haircut" })).toBe("kids");
    expect(classifyServiceGender({ name: "Kids (Boys & Girls) Cut" })).toBe("kids");
    expect(classifyServiceGender({ name: "Childrens Dental Care" })).toBe("kids");
    expect(classifyServiceGender({ name: "Newborn Shoot" })).toBe("kids");
    expect(classifyServiceGender({ name: "Hair Spa" })).toBe("general");
    expect(classifyServiceGender({ name: "Unisex Facial" })).toBe("unisex");
    expect(classifyServiceGender({ name: "Men & Women Facial" })).toBe("unisex");
    expect(classifyServiceGender({ name: "Bridal & Groom Package" })).toBe("unisex");
    expect(classifyTextGender("Boys Fade")).toBe("kids");
    expect(classifyTextGender("Girls Trim")).toBe("kids");
    expect(classifyTextGender("Toddler Cut")).toBe("kids");
    expect(serviceIncludesKids({ name: "Hair Services", sub_services: ["Kids Trim"] })).toBe(true);
    expect(serviceIncludesKids({ name: "Men's Haircut", sub_services: ["Fade"] })).toBe(false);
  });

  it("keeps shared, unisex, and ALL kids/boys/girls services for both genders while hiding opposite-gender items", () => {
    const male = filterServicesForGender(catalog, "Male", true);
    expect(male.map((s) => s.name)).toEqual([
      "Men's Haircut",
      "Beard Trim",
      "Kids Haircut",
      "Boys Haircut",
      "Girls Haircut",
      "Hair Spa",
      "Unisex Facial",
      "Men & Women Facial",
      "Bridal & Groom Package",
      "Hair Services",
    ]);
    expect(male.find((s) => s.name === "Kids Haircut")?.sub_services).toEqual(["Boys Fade", "Girls Trim", "Toddler Cut"]);
    expect(male.find((s) => s.name === "Hair Services")?.sub_services).toEqual(["Men's Styling", "Kids Trim", "Head Massage"]);
    expect(male.find((s) => s.name === "Men's Haircut")?.sub_services).toEqual(["Fade", "Classic"]);

    const female = filterServicesForGender(catalog, "Female", true);
    expect(female.map((s) => s.name)).toEqual([
      "Women's Haircut",
      "Bridal Makeup",
      "Kids Haircut",
      "Boys Haircut",
      "Girls Haircut",
      "Hair Spa",
      "Unisex Facial",
      "Men & Women Facial",
      "Bridal & Groom Package",
      "Hair Services",
    ]);
    expect(female.find((s) => s.name === "Kids Haircut")?.sub_services).toEqual(["Boys Fade", "Girls Trim", "Toddler Cut"]);
    expect(female.find((s) => s.name === "Hair Services")?.sub_services).toEqual(["Women's Blowdry", "Kids Trim", "Head Massage"]);

    // Parent whose sub-services are ALL strictly opposite-gender is hidden.
    expect(
      filterServicesForGender(
        [{ name: "Special Package", sub_services: ["Bridal Makeup", "Saree Draping"] }],
        "Male",
        true,
      ),
    ).toEqual([]);
  });

  it("normalizes and resolves service_type (repeat/one-time/mixed) and service_category (Veg/Non-Veg) deterministically", () => {
    expect(normalizeServiceType("one time")).toBe("one-time");
    expect(normalizeServiceType("Single")).toBe("one-time");
    expect(normalizeServiceType("monthly")).toBe("repeat");
    expect(normalizeServiceCategory("vegetarian")).toBe("Veg");
    expect(normalizeServiceCategory("non veg")).toBe("Non-Veg");
    expect(normalizeServiceCategory("drinks")).toBe("General");

    expect(resolveEffectiveServiceType([])).toBe("");
    expect(resolveEffectiveServiceType([{ service_type: "one-time" }])).toBe("one-time");
    expect(resolveEffectiveServiceType([{ service_type: "repeat" }])).toBe("repeat");
    expect(resolveEffectiveServiceType([{ service_type: "one-time" }, { service_type: "repeat" }])).toBe("mixed");
    expect(resolveEffectiveServiceType([{ service_type: "repeat" }, { service_type: "one-time" }])).toBe("mixed");

    expect(resolveEffectiveServiceCategory([{ service_category: "General" }])).toBe("General");
    expect(resolveEffectiveServiceCategory([{ service_category: "Veg" }, { service_category: "General" }])).toBe("Veg");
    expect(resolveEffectiveServiceCategory([{ service_category: "Non-Veg" }])).toBe("Non-Veg");
    expect(resolveEffectiveServiceCategory([{ service_category: "Veg" }, { service_category: "Non-Veg" }])).toBe("Veg & Non-Veg");
    expect(resolveEffectiveServiceCategory([{ service_category: "Non-Veg" }, { service_category: "Veg" }])).toBe("Veg & Non-Veg");
  });

  it("handles mixed repeat+one-time and Veg/Non-Veg rules cleanly in buildReviewPrompt", () => {
    const promptBase = {
      businessName: "Grand Spice",
      location: "Hyderabad",
      businessType: "food_beverage",
      isGenderSpecific: false,
      reviewerGender: "" as const,
      rating: 5,
      staff: null,
      serviceName: "Starters",
      combinedServices: "Paneer Tikka and Chicken Biryani",
      experience: "",
      language: "English",
      tone: "natural" as const,
      length: "medium" as const,
      random: () => 0.5,
    };
    const mixedPrompt = buildReviewPrompt({
      ...promptBase,
      serviceType: "mixed",
      serviceCategory: "Veg & Non-Veg",
      selectedGroups: [
        { service: "Starters", items: ["Paneer Tikka"], serviceType: "repeat", serviceCategory: "Veg" },
        { service: "Wedding Catering", items: ["Chicken Biryani"], serviceType: "one-time", serviceCategory: "Non-Veg" },
      ],
    });
    expect(mixedPrompt).toContain("Dietary Accuracy (STRICT)");
    expect(mixedPrompt).toContain("both Veg and Non-Veg");
    expect(mixedPrompt).toContain("For 'mixed' selections");
    expect(mixedPrompt).toContain("background: Veg, repeat");
    expect(mixedPrompt).toContain("background: Non-Veg, one-time");

    const vegPrompt = buildReviewPrompt({ ...promptBase, serviceType: "repeat", serviceCategory: "Veg" });
    expect(vegPrompt).toContain("Selected items are vegetarian (Veg)");

    const nonVegPrompt = buildReviewPrompt({ ...promptBase, serviceType: "one-time", serviceCategory: "Non-Veg" });
    expect(nonVegPrompt).toContain("Selected items are non-vegetarian (Non-Veg)");
  });
});
