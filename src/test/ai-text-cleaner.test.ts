import { describe, expect, it } from "vitest";
import { cleanAiOutput } from "@/lib/ai-text-cleaner";

describe("ai-text-cleaner", () => {
  it("strips preambles, trailing conversational filler, dividers, and wrapping quotes", () => {
    const messy = `Sure! Here is a warm, engaging WhatsApp draft tailored for your lead:
---
"Hi Sri Lakshmi Salon team! 👋

We'd love to share how ReviewGeniePro helps salons collect more reviews and repeat visits.

Let me know if you'd like any changes!
Note: Remember to replace [add demo link] before sending."`;

    const cleaned = cleanAiOutput(messy, { mode: "whatsapp" });
    expect(cleaned).not.toContain("Sure!");
    expect(cleaned).not.toContain("---");
    expect(cleaned).not.toContain("Let me know");
    expect(cleaned).not.toContain("Remember to replace");
    expect(cleaned.startsWith("Hi Sri Lakshmi Salon team!")).toBe(true);
    expect(cleaned.endsWith("repeat visits.")).toBe(true);
  });

  it("removes excessive stars and converts markdown bullets/headings cleanly for WhatsApp", () => {
    const starOverload = `Here's your WhatsApp message:
### **Welcome to ReviewGeniePro**
**Hi Team!** We help **local businesses** grow **reviews**, **loyalty**, and **repeat bookings**.
***How it works***
* Step one: **Scan QR**
* Step two: **Share review**
* Step three: **Come back again**
**Thanks so much for your time!**`;

    const cleaned = cleanAiOutput(starOverload, { mode: "whatsapp", maxBoldSpans: 3 });
    expect(cleaned).not.toContain("**");
    expect(cleaned).not.toContain("***");
    expect(cleaned).not.toContain("###");
    expect(cleaned).not.toMatch(/^\*\s/m);
    expect(cleaned).toContain("• Step one:");
    const starCount = (cleaned.match(/\*/g) ?? []).length;
    expect(starCount).toBeLessThanOrEqual(6); // max 3 short bold pairs
    expect(starCount % 2).toBe(0); // never unbalanced
  });

  it("never strips genuine greetings or Subject lines", () => {
    const email = `Subject: Quick introduction from ReviewGeniePro

Hi Sri Lakshmi Salon team,

We help local businesses grow repeat visits.

Warm regards,
Venkatesh`;
    const cleaned = cleanAiOutput(email, { mode: "email" });
    expect(cleaned.startsWith("Subject: Quick introduction")).toBe(true);
    expect(cleaned).toContain("Hi Sri Lakshmi Salon team,");
  });

  it("removes all markdown stars in plain/email mode while keeping multiplication intact", () => {
    const raw = `**Summary**\n* Good lead\n* Deal estimate: 5 * 3 months\n*Status:* Warm`;
    const cleaned = cleanAiOutput(raw, { mode: "plain" });
    expect(cleaned).not.toContain("**");
    expect(cleaned).not.toContain("*Status:*");
    expect(cleaned).toContain("• Good lead");
    expect(cleaned).toContain("5 * 3");
    expect(cleaned).toContain("Status: Warm");
  });

  it("unwraps triple-backtick code fences cleanly", () => {
    const fenced = "```markdown\nHi Ravi,\n\nQuick follow-up on your enquiry.\n```";
    expect(cleanAiOutput(fenced, { mode: "whatsapp" })).toBe("Hi Ravi,\n\nQuick follow-up on your enquiry.");
  });

  it("preserves ZWNJ and ZWJ needed by Indic, Malayalam, Bengali, and Arabic scripts", () => {
    const malayalamChillu = "അവൻ\u200D നല്ല സേവനം\u200C നൽകി";
    expect(cleanAiOutput(malayalamChillu, { mode: "plain" })).toBe(malayalamChillu);
  });

  it("normalizes headings cleanly in playbook mode while stripping preamble, filler, and extra stars", () => {
    const raw = `Sure! Here is your combined playbook:
### **Context & Strategy**
* **Fact** New lead with 0 prior calls.
=== 2. WhatsApp Message ===
Hi team! Ready to help.
Let me know if you need tweaks!`;
    const cleaned = cleanAiOutput(raw, { mode: "playbook" });
    expect(cleaned).not.toContain("Sure!");
    expect(cleaned).not.toContain("Let me know");
    expect(cleaned).not.toContain("**");
    expect(cleaned).toContain("## Context & Strategy");
    expect(cleaned).toContain("## WhatsApp Message");
    expect(cleaned).toContain("• Fact New lead");
  });
});
