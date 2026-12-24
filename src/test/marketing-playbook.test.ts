import { describe, expect, it } from "vitest";
import {
  AUDIENCE_PLAYBOOKS,
  CHANNEL_COMPARISON,
  LAUNCH_CHECKLIST,
  MARKETING_FUNDAMENTALS,
  MARKETING_GUIDE_FAQS,
  MESSAGE_TEMPLATES,
  MESSAGING_CHANNELS,
} from "@/lib/marketing-playbook";

describe("marketing playbook public guide", () => {
  it("covers email, sms, and whatsapp with complete non-empty content", () => {
    expect(MESSAGING_CHANNELS.map((c) => c.id)).toEqual(["email", "sms", "whatsapp"]);
    for (const c of MESSAGING_CHANNELS) {
      expect(c.basics.length).toBeGreaterThanOrEqual(3);
      expect(c.builtInToday.length).toBeGreaterThanOrEqual(3);
      expect(c.providerSetup.length).toBeGreaterThanOrEqual(2);
      expect(c.inDepthTopics.length).toBeGreaterThanOrEqual(3);
      expect(c.keyMetrics.length).toBeGreaterThanOrEqual(3);
    }
    expect(CHANNEL_COMPARISON.length).toBeGreaterThanOrEqual(5);
  });

  it("includes every audience playbook and keeps student ambassadors honestly marked planned", () => {
    const ids = AUDIENCE_PLAYBOOKS.map((a) => a.id);
    expect(ids).toEqual(["businesses", "agencies", "affiliates", "student_ambassadors", "marketers"]);
    for (const a of AUDIENCE_PLAYBOOKS) {
      expect(a.roughQuickStart.length).toBeGreaterThanOrEqual(4);
      expect(a.channelMix.length).toBe(3);
      expect(a.primaryCta.to.startsWith("/")).toBe(true);
      expect(a.secondaryCta.to.startsWith("/")).toBe(true);
    }
    const student = AUDIENCE_PLAYBOOKS.find((a) => a.id === "student_ambassadors")!;
    expect(student.statusTone).toBe("planned");
    expect(student.badge.toLowerCase()).toContain("planned");
  });

  it("has unique template IDs, checklist items, fundamentals, and FAQs without emojis", () => {
    expect(new Set(MESSAGE_TEMPLATES.map((t) => t.id)).size).toBe(MESSAGE_TEMPLATES.length);
    expect(new Set(LAUNCH_CHECKLIST.map((c) => c.id)).size).toBe(LAUNCH_CHECKLIST.length);
    expect(MARKETING_FUNDAMENTALS.length).toBeGreaterThanOrEqual(6);
    expect(MARKETING_GUIDE_FAQS.length).toBeGreaterThanOrEqual(6);

    const emojiRe = /\p{Extended_Pictographic}/u;
    for (const t of MESSAGE_TEMPLATES) {
      expect(emojiRe.test(t.body), `emoji in ${t.id}`).toBe(false);
    }
  });
});
