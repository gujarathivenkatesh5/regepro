import { describe, expect, it } from "vitest";
import { computeIntelligenceBrief } from "@/lib/crm-intelligence";
import {
  buildRecordAnalysis,
  buildRecordPrompt,
  buildRefinePrompt,
  CRM_DECORATIVE_ITEMS,
  CRM_DRAFT_STYLES,
  CRM_GOALS,
  CRM_LENGTHS,
  CRM_REFINE_MODES,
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
  contactChannels: ["Phone"],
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
  it("exposes advanced strategy tasks, length/goal controls, and refine modes", () => {
    const ids = CRM_TASKS.map((t) => t.id);
    expect(ids).toContain("full_analysis");
    expect(ids).toContain("battlecard");
    expect(ids).toContain("sequence");
    expect(ids).toContain("data_gaps");
    expect(ids).toContain("whatsapp_intro");
    expect(ids).toContain("whatsapp_how_it_works");
    expect(ids).toContain("whatsapp_value");
    expect(ids).toContain("whatsapp_consent");
    expect(ids).toContain("whatsapp_reengage");
    expect(ids).toContain("objections");
    expect(ids).toContain("call_script");
    expect(CRM_DRAFT_STYLES.map((s) => s.id)).not.toContain("decorative");
    expect(CRM_DRAFT_STYLES.length).toBeGreaterThanOrEqual(8);
    expect(CRM_DRAFT_STYLES.map((s) => s.id)).toEqual(
      expect.arrayContaining([
        "friendly",
        "clean",
        "consultative",
        "executive",
        "persuasive",
        "direct",
        "empathetic",
        "local_trust",
        "storytelling",
      ]),
    );
    expect(CRM_DECORATIVE_ITEMS.map((d) => d.id)).toEqual(
      expect.arrayContaining(["emojis", "headings", "bullets", "numbered_steps", "line_spacing", "opt_out_line"]),
    );
    expect(CRM_LENGTHS.map((l) => l.id)).toEqual(["short", "balanced", "detailed"]);
    expect(CRM_GOALS.map((g) => g.id)).toContain("book_demo");
    expect(CRM_REFINE_MODES.map((m) => m.id)).toEqual(expect.arrayContaining(["more_emojis", "simpler"]));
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

  it("injects pre-computed intelligence diagnostics, length, and goal into outreach prompts", () => {
    const intelligence = computeIntelligenceBrief(BASE_FACTS, Date.parse("2026-12-27T12:00:00Z"));
    const prompt = buildRecordPrompt(
      "whatsapp_intro",
      {
        ...BASE_FACTS,
        intelligence,
        style: "consultative",
        decorative: ["emojis", "headings", "bullets", "numbered_steps", "line_spacing", "opt_out_line"],
        length: "detailed",
        goal: "book_demo",
      },
      "English",
    );
    expect(prompt).toContain("Pre-computed CRM Diagnostics");
    expect(prompt).toContain("Detected vertical: Salon, Spa & Beauty");
    expect(prompt).toContain("Priority: URGENT");
    expect(prompt).toContain("MANDATORY PROCESS");
    expect(prompt).toContain("Venkatesh");
    expect(prompt).toContain("Business name");
    expect(prompt).toContain("quick call, visit, or walkthrough");
    expect(prompt).toContain("160–240 words");
    expect(prompt).toContain("Consultative and advisory");
    expect(prompt).toContain("Decorative formatting checklist");
    expect(prompt).toContain("Emojis: ON");
    expect(prompt).toContain("contact consent not yet recorded");
    expect(prompt).toContain("Never invent prices");
  });

  it("builds safe fenced refinement prompts preserving opt-in requirement when unconsented", () => {
    const prompt = buildRefinePrompt({
      currentDraft: 'Hi """team""" check this out',
      mode: "more_emojis",
      language: "English",
      hasConsent: false,
    });
    expect(prompt).toContain("'''team'''");
    expect(prompt).not.toContain('"""team"""');
    expect(prompt).toContain("opt-in / opt-out permission line");
    expect(prompt).toContain("tasteful emojis");
  });

  it("turns off emojis and headings cleanly when unchecked in the decorative checklist", () => {
    const prompt = buildRecordPrompt(
      "whatsapp_value",
      { ...BASE_FACTS, style: "executive", decorative: [], hasConsent: true },
      "English",
    );
    expect(prompt).toContain("Executive and formal");
    expect(prompt).toContain("Emojis: OFF");
    expect(prompt).toContain("Short headings: OFF");
    expect(prompt).not.toContain("contact consent not yet recorded");
  });

  it("includes fenced owner AI guidance without exposing raw instructions in analysis summary", () => {
    const facts: RecordFacts = {
      ...BASE_FACTS,
      business: {
        ...BASE_FACTS.business,
        brandVoice: "Consultative and warm",
        customInstructions: 'Always mention """free walkthrough""" and never offer discounts.',
      },
    };
    const prompt = buildRecordPrompt("whatsapp_intro", facts, "English");
    expect(prompt).toContain("Consultative and warm");
    expect(prompt).toContain("'''free walkthrough'''");
    expect(prompt).not.toContain('"""free walkthrough"""');
    expect(prompt).toContain("lower priority");

    const analysis = buildRecordAnalysis(facts);
    const bizContext = analysis.items.find((i) => i.label === "Business context");
    expect(bizContext?.value).toContain("custom AI guidance active");
    expect(bizContext?.value).not.toContain("free walkthrough");
  });

  it("respects customisable call script question modes and avoids unsuitable SaaS defaults", () => {
    const nonePrompt = buildRecordPrompt(
      "call_script",
      { ...BASE_FACTS, callQuestionMode: "none", callQuestionCount: 0 },
      "English",
    );
    expect(nonePrompt).toContain("Do NOT include any discovery or qualifying questions");

    const customPrompt = buildRecordPrompt(
      "call_script",
      {
        ...BASE_FACTS,
        callQuestionMode: "custom_only",
        callCustomQuestions: 'Which service date suits you?\nDo you prefer """morning""" slots?',
      },
      "English",
    );
    expect(customPrompt).toContain("Ask ONLY these exact custom questions");
    expect(customPrompt).toContain("Which service date suits you?");
    expect(customPrompt).toContain("'''morning'''");
    expect(customPrompt).not.toContain('"""morning"""');

    const intel = computeIntelligenceBrief(BASE_FACTS, Date.parse("2026-12-27T12:00:00Z"));
    expect(intel.discoveryQuestions.join(" ")).not.toContain("locations or team members");
    expect(intel.discoveryQuestions.join(" ")).not.toContain("more reviews, repeat visits");
  });

  it("includes new industry-aware sales, competitor, persuasion, ROI, coaching & closing playbooks with non-English spelling guards", () => {
    const ids = CRM_TASKS.map((t) => t.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        "competitor_analysis",
        "persuasion_playbook",
        "roi_value_case",
        "negotiation_closing",
        "retention_growth",
        "sales_coaching",
        "trust_social_proof",
        "closing_nudge",
        "marketing_angle",
      ]),
    );
    const roiPrompt = buildRecordPrompt(
      "roi_value_case",
      { ...BASE_FACTS, framework: "ethical_urgency" },
      "Telugu",
    );
    expect(roiPrompt).toContain("[Fact]");
    expect(roiPrompt).toContain("[Assumption]");
    expect(roiPrompt).toContain("[Estimate]");
    expect(roiPrompt).toContain("Ethical urgency & scarcity");
    expect(roiPrompt).toContain("STRICT SPELLING & NATIVE GRAMMAR CHECK");
    expect(roiPrompt).toContain("Indic Language Quality Rules (Telugu)");
  });
});
