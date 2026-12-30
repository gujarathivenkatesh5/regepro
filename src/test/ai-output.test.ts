import { describe, expect, it } from "vitest";
import { hasDuplicateAiText, parseAiJson, parseStructuredAiOutput, uniqueAiTextList } from "@/lib/ai-output";
import { z } from "zod";

describe("structured AI output", () => {
  it("accepts JSON, BOM or <think> prefix, and a single JSON code fence, but rejects malformed JSON or extra prose", () => {
    expect(parseAiJson('{"options":["one"]}')).toEqual({ options: ["one"] });
    expect(parseAiJson('\uFEFF<think>reasoning step</think>\n{"options":["one"]}')).toEqual({ options: ["one"] });
    expect(parseAiJson('```json\n{"options":["one"]}\n```')).toEqual({ options: ["one"] });
    expect(() => parseAiJson('{"options":')).toThrow(/couldn't be read/i);
    expect(() => parseAiJson('Here is the answer: {"options":["one"]}')).toThrow(/couldn't be read/i);
  });

  it("rejects missing, blank, short, and duplicate option sets instead of returning partial content", () => {
    const schema = z.object({ options: uniqueAiTextList(3, 3, 120) });
    expect(parseStructuredAiOutput('{"options":["A","B","C"]}', schema).options).toHaveLength(3);
    expect(() => parseStructuredAiOutput('{"options":["A","B"]}', schema)).toThrow(/incomplete/i);
    expect(() => parseStructuredAiOutput('{"options":["A"," ","C"]}', schema)).toThrow(/incomplete/i);
    expect(() => parseStructuredAiOutput('{"options":["A","a","C"]}', schema)).toThrow(/incomplete/i);
  });

  it("compares duplicate text after Unicode normalization without dropping accents", () => {
    expect(hasDuplicateAiText(["café", "cafe\u0301"])).toBe(true);
    expect(hasDuplicateAiText(["കി", "കു"])).toBe(false);
  });
});
import { draftAiObjectList, draftAiText, draftAiTextList } from "@/lib/ai-output";

describe("owner-editable AI drafts", () => {
  it("clips over-long text and drops extra keys instead of failing", () => {
    const schema = z.object({ cta: draftAiText(25) });
    const out = parseStructuredAiOutput('{"cta":"Book your family table today for dinner","extra":1}', schema);
    expect(out.cta.length).toBeLessThanOrEqual(25);
    expect(out).not.toHaveProperty("extra");
  });

  it("keeps exact option counts: extra items are cut, but too few after removing blanks/duplicates still fails", () => {
    const schema = z.object({ options: draftAiTextList(3, 3, 100) });
    expect(parseStructuredAiOutput('{"options":["A","B","C","D"]}', schema).options).toEqual(["A", "B", "C"]);
    expect(() => parseStructuredAiOutput('{"options":["A","a"," ","B"]}', schema)).toThrow(/incomplete/i);
  });

  it("drops unusable or duplicate list items", () => {
    const schema = z.object({ faqs: draftAiObjectList(z.object({ q: draftAiText(50), a: draftAiText(50) }), 1, 5, (r) => r.q) });
    const out = parseStructuredAiOutput('{"faqs":[{"q":"Hours?","a":"Call us"},{"q":"hours?","a":"x"},{"q":"","a":"y"}]}', schema);
    expect(out.faqs).toEqual([{ q: "Hours?", a: "Call us" }]);
  });
});
