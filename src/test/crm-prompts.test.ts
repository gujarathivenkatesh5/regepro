import { describe, expect, it } from "vitest";
import {
  buildRecordAnalysis,
  buildRecordPrompt,
  CRM_DRAFT_STYLES,
  CRM_TASKS,
  detectRecipientKind,
  flattenRecordJson,
  type RecordFacts,
} from "@/lib/crm-prompts";

const BASE_FACTS: RecordFacts = {
  business: {
    name: "ReviewGeniePro",
    category: "SaaS & Marketing",
    location: "Kurnool",
    description: "AI-powered reviews, CRM, QR design studio, and loyalty cards.",
    services: ["AI Review Writing", "CRM Pipeline", "Digital Loyalty Cards"],
  },
  actor: { name: "Venkatesh", role: "Business owner", isOwner: true },
  kind: "lead",
  name: "Sri Lakshmi Salon",
  stage: "New",
  source: "Walk-in",
  campaign: "Q4 Local Push",
  landingPageTitle: "Salon Growth Offer",
  branchName: "Main Branch",
  assignedStaff: { name: "Ravi", title: "Sales Executive" },
  currency: "INR",
  interest: "AI Assistant",
  consent: "not given",
  hasConsent: false,
  preferredContact: "WhatsApp",
  preferredTime: "Evening",
  leadScore: 68,
  scoreBand: "warm",
  daysInStage: 4,
  ageDays: 4,
  overdueFollowUps: 1,
  openFollowUps: 1,
  formAnswers: { branches: "2" },
  customAttributes: { city: "Hyderabad", budget_tier: "Standard" },
  activities: [],
  quotations: [],
};

describe("crm-prompts", () => {
  it("exposes grouped insights and outreach drafts including full analysis, WhatsApp intros, and consent asks", () => {
    const ids = CRM_TASKS.map((t) => t.id);
    expect(ids).toContain("full_analysis");
    expect(ids).toContain("whatsapp_intro");
    expect(ids).toContain("whatsapp_how_it_works");
    expect(ids).toContain("whatsapp_value");
    expect(ids).toContain("whatsapp_consent");
    expect(ids).toContain("whatsapp_reengage");
    expect(ids).toContain("objections");
    expect(ids).toContain("call_script");
    expect(CRM_DRAFT_STYLES.map((s) => s.id)).toEqual(["decorative", "friendly", "clean"]);
  });

  it("detects business names, person names, and person-at-business accurately", () => {
    expect(detectRecipientKind("Sri Lakshmi Salon").kind).toBe("business");
    expect(detectRecipientKind("Sri Lakshmi Salon").greetingHint).toContain("NEVER split");
    expect(detectRecipientKind("Ananya Sharma").kind).toBe("person");
    expect(detectRecipientKind("Ramesh", "Apex Dental Clinic").kind).toBe("person_at_business");
    expect(detectRecipientKind("Ramesh", "Apex Dental Clinic").greetingHint).toContain("Apex Dental Clinic");
  });

  it("flattens custom JSONB attributes safely while skipping empties", () => {
    const out = flattenRecordJson({
      city: " Kurnool ",
      empty: "   ",
      nil: null,
      services: ["Reviews", "Loyalty", ""],
      count: 3,
    });
    expect(out).toEqual({ city: "Kurnool", services: "Reviews, Loyalty", count: "3" });
  });

  it("builds deterministic attribute analysis including sender, pipeline score, and custom fields", () => {
    const analysis = buildRecordAnalysis(BASE_FACTS);
    expect(analysis.recipient.kind).toBe("business");
    const labels = analysis.items.map((i) => i.label);
    expect(labels).toContain("Current CRM user");
    expect(labels).toContain("Pipeline stage");
    expect(labels).toContain("Acquisition");
    expect(labels).toContain("Owner / branch");
    expect(labels).toContain("Consent & contact");
    expect(labels.some((l) => l.startsWith("Extra fields"))).toBe(true);
  });

  it("passes all analysed attributes and mandatory analysis-before-writing rule into outreach drafts", () => {
    const prompt = buildRecordPrompt("whatsapp_intro", { ...BASE_FACTS, style: "decorative" }, "English");
    expect(prompt).toContain("MANDATORY PROCESS");
    expect(prompt).toContain("Venkatesh");
    expect(prompt).toContain("Business name");
    expect(prompt).toContain("Q4 Local Push");
    expect(prompt).toContain("Salon Growth Offer");
    expect(prompt).toContain("68/100 (warm)");
    expect(prompt).toContain("Overdue follow-ups: 1");
    expect(prompt).toContain("branches: \"\"\"2\"\"\"");
    expect(prompt).toContain("city: \"\"\"Hyderabad\"\"\"");
    expect(prompt).toContain("Decorative and WhatsApp-ready");
    expect(prompt).toContain("contact consent not yet recorded");
    expect(prompt).toContain("Never invent prices");
    expect(prompt).not.toContain("max 1");
  });

  it("removes emojis when clean professional style is selected", () => {
    const prompt = buildRecordPrompt("whatsapp_value", { ...BASE_FACTS, style: "clean", hasConsent: true }, "English");
    expect(prompt).toContain("Do NOT use any emojis");
    expect(prompt).not.toContain("contact consent not yet recorded");
  });

  it("safely escapes triple quotes inside team focus hints", () => {
    const prompt = buildRecordPrompt(
      "whatsapp_how_it_works",
      { ...BASE_FACTS, focusNote: 'Mention """demo""" link' },
      "English",
    );
    expect(prompt).toContain("'''demo'''");
    expect(prompt).not.toContain('"""demo"""');
  });
});
