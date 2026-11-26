import { describe, expect, it } from "vitest";
import { hasDuplicateAiText, parseAiJson, parseStructuredAiOutput, uniqueAiTextList } from "@/lib/ai-output";
import { z } from "zod";

describe("structured AI output", () => {
  it("accepts JSON and a single JSON code fence, but rejects malformed JSON or extra prose", () => {
    expect(parseAiJson('{"options":["one"]}')).toEqual({ options: ["one"] });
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