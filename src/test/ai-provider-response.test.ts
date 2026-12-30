import { describe, expect, it } from "vitest";
import { parseModelPage, responseText } from "@/lib/ai-provider-response";
import { redactDiagnosticText, redactDiagnosticValue } from "@/lib/ai-diagnostic-redaction";

describe("provider response validation (fixtures, not live calls)", () => {
  it("parses OpenAI and Gemini model pages and continuation", () => {
    expect(parseModelPage({ data: [{ id: "model-1" }], has_more: true, last_id: "model-1" })).toEqual({ ids: ["model-1"], nextCursor: "model-1" });
    expect(parseModelPage({ models: [{ name: "models/gemini-model" }], nextPageToken: "next" })).toEqual({ ids: ["gemini-model"], nextCursor: "next" });
  });
  it("does not certify an arbitrary HTTP 200 response", () => {
    for (const body of [{ ok: true }, { data: [{ name: "wrong" }] }, { data: "unexpected" }, null]) expect(() => parseModelPage(body)).toThrow("invalid model-list");
  });
  it("refuses incomplete pagination", () => { expect(() => parseModelPage({ data: [], has_more: true })).toThrow("incomplete"); });
  it("normalizes text blocks without treating non-text objects as answers", () => {
    expect(responseText([{ type: "text", text: "Hello" }, { type: "text", text: " world" }])).toBe("Hello world");
    expect(responseText([{ type: "thinking", thinking: "Step 1" }, { type: "text", text: "Final answer" }])).toBe("Final answer");
    expect(() => responseText({ content: "not an answer" })).toThrow("invalid answer");
  });
});

describe("diagnostic credential isolation", () => {
  it("removes echoed credentials from successful nested responses", () => {
    const value = redactDiagnosticValue({ content: "echo primary-private-value auxiliary-private-value", nested: [{ Authorization: "anything" }], model: "model-1" }, "primary-private-value", { "x-api-key": "auxiliary-private-value" });
    const serialized = JSON.stringify(value);
    expect(serialized).not.toContain("primary-private-value");
    expect(serialized).not.toContain("auxiliary-private-value");
    expect(serialized).not.toContain("anything");
    expect(serialized).toContain("model-1");
  });
  it("scrubs extra header credentials from streaming failures", () => {
    expect(redactDiagnosticText("Failed auxiliary-private-value", "primary-private-value", { "X-Auth-Token": "auxiliary-private-value" })).toBe("Failed [REDACTED]");
  });
});