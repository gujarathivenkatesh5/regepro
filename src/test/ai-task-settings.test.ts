import { describe, expect, it } from "vitest";
import { aiGenerationOverrides, applyAiTaskPreferences, isAiTaskEnabled } from "@/lib/ai-task-settings";

describe("business AI task settings", () => {
  it("leaves tasks enabled by default and respects an explicit off setting", () => {
    expect(isAiTaskEnabled(null)).toBe(true);
    expect(isAiTaskEnabled({ enabled: true })).toBe(true);
    expect(isAiTaskEnabled({ enabled: false })).toBe(false);
  });

  it("adds owner preferences without removing factual and safety limits", () => {
    const prompt = applyAiTaskPreferences("Main task: do not invent facts.", {
      tone: "friendly",
      language: "Telugu",
      output_format: "two short paragraphs",
      business_context: "Family-run shop in Kurnool",
      instructions: "Mention only services the customer selected.",
    });
    expect(prompt).toContain('Tone preference: "friendly"');
    expect(prompt).toContain('Language preference: "Telugu"');
    expect(prompt).toContain("Do not invent claims, ratings, guarantees, prices, awards, identities, or results.");
    expect(prompt).toContain("Main task: do not invent facts.");
  });

  it("preserves long CRM instructions and business context beyond the old 2000/1200 caps", () => {
    const longCtx = `CTX-${"b".repeat(1500)}-END`;
    const longIns = `INS-${"a".repeat(2500)}-END`;
    const prompt = applyAiTaskPreferences("Main task.", {
      business_context: longCtx,
      instructions: longIns,
    });
    expect(prompt).toContain(longCtx);
    expect(prompt).toContain(longIns);
  });

  it("keeps provider overrides within the stored temperature and token limits", () => {
    expect(aiGenerationOverrides({ temperature: 0, max_tokens: 1200 })).toEqual({ temperature: 0, maxTokens: 1200 });
    expect(aiGenerationOverrides({ temperature: 2.5, max_tokens: 0 })).toEqual({});
  });
});