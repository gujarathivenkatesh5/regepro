import { describe, expect, it } from "vitest";
import { buildRecordPrompt, CRM_DRAFT_STYLES, CRM_TASKS, type RecordFacts } from "@/lib/crm-prompts";

const BASE_FACTS: RecordFacts = {
  business: {
    name: "ReviewGeniePro",
    category: "SaaS & Marketing",
    location: "Kurnool",
    description: "AI-powered reviews, CRM, QR design studio, and loyalty cards.",
    services: ["AI Review Writing", "CRM Pipeline", "Digital Loyalty Cards"],
  },
  kind: "lead",
  name: "Sri Lakshmi Salon",
  stage: "New",
  source: "Walk-in",
  currency: "INR",
  interest: "AI Assistant",
  consent: "not given",
  hasConsent: false,
  activities: [],
  quotations: [],
};

describe("crm-prompts", () => {
  it("exposes grouped insights and outreach drafts including WhatsApp intros and consent asks", () => {
    const ids = CRM_TASKS.map((t) => t.id);
    expect(ids).toContain("whatsapp_intro");
    expect(ids).toContain("whatsapp_how_it_works");
    expect(ids).toContain("whatsapp_value");
    expect(ids).toContain("whatsapp_consent");
    expect(ids).toContain("whatsapp_reengage");
    expect(ids).toContain("objections");
    expect(ids).toContain("call_script");
    expect(CRM_DRAFT_STYLES.map((s) => s.id)).toEqual(["decorative", "friendly", "clean"]);
  });

  it("builds a polite, opt-in friendly decorative WhatsApp intro even when consent is not yet recorded", () => {
    const prompt = buildRecordPrompt("whatsapp_intro", { ...BASE_FACTS, style: "decorative" }, "English");
    expect(prompt).toContain("Decorative and WhatsApp-ready");
    expect(prompt).toContain("*bold*");
    expect(prompt).toContain("How it helps your business");
    expect(prompt).toContain("How it works");
    expect(prompt).toContain("contact consent not yet recorded");
    expect(prompt).toContain("Never invent prices");
    expect(prompt).toContain("Never claim a message was sent");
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
