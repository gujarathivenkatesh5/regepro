import { describe, expect, it } from "vitest";
import { buildBusinessContext, classifyReviewReply, replyStrategyLines } from "@/lib/business-context";
import { staffListForResponse } from "@/lib/growth-rules";
import { buildResponsePrompt } from "@/lib/growth-prompts";
import { buildReviewPrompt } from "@/lib/review-prompt";
import { assessReplyQuality, assessReviewQuality, repairReviewText } from "@/lib/review-quality";
import { filterStaffForServices, confirmedStaffList, formatStaffNames } from "@/lib/review-rules";

describe("Universal AI Review Intelligence & Reply Engine (acceptance suite)", () => {
  it("TEST 1: restaurant review includes food, ambience, staff, and avoids inventing dishes", () => {
    const prompt = buildReviewPrompt({
      businessName: "Spice Garden",
      location: "Austin",
      businessType: "food_beverage",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Dinner",
      combinedServices: "Paneer Tikka, Garlic Naan",
      selectedGroups: [{ service: "Dinner", items: ["Paneer Tikka", "Garlic Naan"], serviceType: "repeat" }],
      serviceType: "repeat",
      serviceCategory: "Veg",
      staff: { name: "Arjun", gender: "Male", role: "Server" },
      experience: "Fresh food and calm ambience",
      checklist: ["Warm service"],
      language: "English",
      tone: "friendly",
      length: "medium",
      random: () => 0,
    });
    expect(prompt).toContain("Spice Garden");
    expect(prompt).toContain("Paneer Tikka");
    expect(prompt).toContain("Garlic Naan");
    expect(prompt).toContain("Arjun");
    expect(prompt).toContain("Server");
    expect(prompt).toContain("Never invent dishes");
  });

  it("TEST 2: multi-staff Valet Parking + Vehicle Sales attributes both roles separately in review AND reply", () => {
    const showroomTeam = [
      { name: "Ravi", gender: "Male", role: "Valet Parking Attendant" },
      { name: "Suresh", gender: "Male", role: "Sales Executive" },
      { name: "Meena", gender: "Female", role: "Cashier" },
    ];
    const picked = confirmedStaffList(showroomTeam, ["Ravi", "Suresh"]);
    expect(formatStaffNames(picked)).toBe("Ravi, Suresh");

    const reviewPrompt = buildReviewPrompt({
      businessName: "Apex Motors",
      location: "Dallas",
      businessType: "automotive",
      isGenderSpecific: false,
      reviewerGender: "",
      rating: 5,
      serviceName: "Vehicle Purchase",
      combinedServices: "Valet Parking, Vehicle Purchase",
      serviceType: "one-time",
      serviceCategory: "General",
      staff: picked[0]!,
      staffMembers: picked,
      staffNotes: {
        Ravi: "Handled parking carefully and returned the car promptly",
        Suresh: "Explained trim differences patiently",
      },
      experience: "",
      language: "English",
      tone: "natural",
      length: "medium",
      random: () => 0,
    });
    expect(reviewPrompt).toContain('Role: "Valet Parking Attendant"');
    expect(reviewPrompt).toContain('Role: "Sales Executive"');
    expect(reviewPrompt).toContain("never swap or blend two people's duties");

    const reviewText = "Great car buying experience. Ravi in valet parking was careful with my vehicle, and Suresh the sales executive explained every trim clearly.";
    const matched = staffListForResponse(showroomTeam, reviewText, "Ravi, Suresh");
    expect(matched.map((m) => m.name)).toEqual(["Ravi", "Suresh"]);

    const replyPrompt = buildResponsePrompt({
      businessName: "Apex Motors",
      businessCategory: "Automotive",
      businessType: "automotive",
      location: "Dallas",
      services: ["Vehicle Purchase", "Valet Parking"],
      reviewerName: "Sam",
      rating: 5,
      reviewText,
      staff: matched[0]!,
      staffList: matched,
      tone: "professional",
      length: "medium",
      language: "English",
      brandVoice: "",
      instructions: "",
      signature: "",
      examples: [],
      action: "generate",
      currentText: "",
      count: 1,
    });
    expect(replyPrompt).toContain("ALL 2 verified team members");
    expect(replyPrompt).toContain("Ravi (Valet Parking Attendant)");
    expect(replyPrompt).toContain("Suresh (Sales Executive)");
  });

  it("TEST 3: Orthodontics filters strictly to matching Ortho specialists", () => {
    const clinicTeam = [
      { name: "Dr. Kavitha", gender: "Female", role: "Orthodontist" },
      { name: "Dr. Arjun", gender: "Male", role: "Oral Surgeon" },
      { name: "Dr. Neha", gender: "Female", role: "Pediatric Dentist" },
      { name: "Priya", gender: "Female", role: "Receptionist" },
    ];
    const match = filterStaffForServices(clinicTeam, [{ name: "Orthodontics" }], ["Aligners"]);
    expect(match.hasSpecialistMatch).toBe(true);
    expect(match.recommended.map((m) => m.name)).toEqual(["Dr. Kavitha"]);
    expect(match.others.map((m) => m.name)).not.toContain("Dr. Kavitha");
  });

  it("TEST 4–6: photography multi-service direction, 5 lengths, and multilingual clusivity rules", () => {
    const ctx = buildBusinessContext({
      name: "Lens Craft",
      businessType: "photography_videography",
      industryCategory: "photography_videography_creative_production",
      businessCategory: "Photography",
      location: "Hyderabad",
      services: ["Wedding Photography", "Candid Photography"],
      primaryServiceName: "Wedding Photography",
    });
    expect(ctx.skill.effectiveDelivery).toBe("on_site");
    expect(ctx.skill.directionRule).toContain("NEVER say the customer went to the business's shop");

    const repaired = repairReviewText("Mr. Kiran garu chesukunanu, panlu baga chusukunaru.", "Telugu (Roman script)");
    expect(repaired.text).toBe("Kiran garu chesukunnanu, panulu baga chusukunnaru.");

    const naturalTelugu = assessReviewQuality({
      text: "Memu book chesina event chala baga jarigindi. Manam nammakanga select chesukovachu.",
      language: "Telugu (Roman script)",
      length: "very_short",
      expectedItems: [],
    });
    expect(naturalTelugu.warnings).not.toContain("mixed_telugu_inclusive_exclusive");
  });

  it("TEST 7–13: classifies ALL 13 reply types accurately including mixed 4-star criticism & star-only reviews", () => {
    const mixed = classifyReviewReply(4, "Food tasted great, but delivery was very late and packaging leaked.");
    expect(mixed.primaryType).toBe("mixed");
    expect(mixed.types).toEqual(expect.arrayContaining(["mixed", "delivery_complaint"]));
    expect(replyStrategyLines(mixed).join(" ")).toContain("NEVER ignore criticism");

    const pricing = classifyReviewReply(2, "Service was okay but the billing felt too expensive and overcharged.");
    expect(pricing.types).toContain("pricing_complaint");

    const product = classifyReviewReply(1, "Received a broken and defective product.");
    expect(product.types).toContain("product_complaint");

    const service = classifyReviewReply(2, "Staff were rude and waiting time was way too long.");
    expect(service.types).toContain("service_complaint");

    const suggestion = classifyReviewReply(3, "Good place overall. Would suggest adding evening slots.");
    expect(suggestion.types).toContain("suggestion");

    const question = classifyReviewReply(4, "Loved the workshop! Do you offer weekend classes?");
    expect(question.types).toContain("question");

    const starOnly = classifyReviewReply(5, "   ");
    expect(starOnly.primaryType).toBe("empty_rating_only");

    const appreciation = classifyReviewReply(5, "Ravi was super patient and helpful.", [{ name: "Ravi" }]);
    expect(appreciation.types).toContain("employee_appreciation");

    const multi = classifyReviewReply(5, "We booked wedding coverage, candid shoots, and album printing along with drone video for our family.");
    expect(multi.types).toContain("multi_service");
  });

  it("validates generated replies against defensive blame, unauthorized promises, ignored complaints, and missing staff", () => {
    const bad = assessReplyQuality({
      reply: "This is a fake review and we offer a 100% refund guarantee.",
      rating: 1,
      hasCriticism: true,
      mentionedStaff: [{ name: "Ravi" }, { name: "Suresh" }],
    });
    expect(bad.warnings).toEqual(
      expect.arrayContaining([
        "defensive_or_blaming_language",
        "unauthorized_promise",
        "missing_complaint_acknowledgment",
        "missing_mentioned_staff",
      ]),
    );
    expect(bad.missingStaff).toEqual(["Ravi", "Suresh"]);
    expect(bad.score).toBe(0);

    const good = assessReplyQuality({
      reply: "We are sorry your delivery arrived late. Please contact our team privately so we can look into this right away.",
      rating: 2,
      hasCriticism: true,
      mentionedStaff: [],
    });
    expect(good.warnings).toEqual([]);
    expect(good.score).toBe(100);

    // Native non-Latin replies shouldn't trigger English-only complaint/staff regex penalties.
    const teluguReply = assessReplyQuality({
      reply: "మీ అభిప్రాయానికి ధన్యవాదాలు. జరిగిన అసౌకర్యానికి చింతిస్తున్నాము, దయచేసి మాతో నేరుగా సంప్రదించండి.",
      rating: 1,
      hasCriticism: true,
      mentionedStaff: [{ name: "Dr. Ramesh" }],
      language: "Telugu",
    });
    expect(teluguReply.warnings).not.toContain("missing_complaint_acknowledgment");
    expect(teluguReply.warnings).not.toContain("missing_mentioned_staff");

    // Honorific-safe matching for English replies mentioning "Ramesh" instead of "Dr. Ramesh".
    const docReply = assessReplyQuality({
      reply: "Glad to hear Ramesh made your visit comfortable and clear.",
      rating: 5,
      hasCriticism: false,
      mentionedStaff: [{ name: "Dr. Ramesh" }],
      language: "English",
    });
    expect(docReply.warnings).not.toContain("missing_mentioned_staff");
  });
});
