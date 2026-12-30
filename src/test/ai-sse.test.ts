import { describe, expect, it } from "vitest";
import { createSseParser, decodeLiveEvent, encodeLiveEvent, pieceFromProviderEvent, providerStreamOutcomeError, type SseEvent } from "@/lib/ai-sse";

function collect(chunks: string[]): SseEvent[] {
  const out: SseEvent[] = []; const push = createSseParser((e) => out.push(e));
  chunks.forEach((c, i) => push(c, i === chunks.length - 1));
  return out;
}

describe("SSE parsing", () => {
  it("keeps order when chunks split events and lines anywhere", () => {
    const events = collect(["data: {\"a\":", "1}\n\nevent: x\r\nda", "ta: two\n\n", "data: [DONE]\n\n"]);
    expect(events).toEqual([{ event: "message", data: "{\"a\":1}" }, { event: "x", data: "two" }, { event: "message", data: "[DONE]" }]);
  });

  it("keeps CRLF event separators split across chunks", () => {
    expect(collect(["data: one\r", "\n", "\r", "\ndata: two\r\n\r\n"])).toEqual([
      { event: "message", data: "one" },
      { event: "message", data: "two" },
    ]);
  });

  it("reads OpenAI-compatible deltas and the done marker", () => {
    expect(pieceFromProviderEvent("openai", { event: "message", data: JSON.stringify({ choices: [{ delta: { content: "Thank " } }] }) }).text).toBe("Thank ");
    expect(pieceFromProviderEvent("openai", { event: "message", data: JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }) }).done).toBe(true);
    expect(pieceFromProviderEvent("openai", { event: "message", data: "[DONE]" }).done).toBe(true);
  });

  it("reads Anthropic text deltas and usage", () => {
    expect(pieceFromProviderEvent("anthropic", { event: "content_block_delta", data: JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "you" } }) }).text).toBe("you");
    expect(pieceFromProviderEvent("anthropic", { event: "message_delta", data: JSON.stringify({ type: "message_delta", usage: { output_tokens: 42 } }) }).outputTokens).toBe(42);
  });

  it("reads Gemini parts and skips thought parts", () => {
    const data = JSON.stringify({ candidates: [{ content: { parts: [{ text: "hidden", thought: true }, { text: "so much! 🙏" }] } }], usageMetadata: { promptTokenCount: 10 } });
    const piece = pieceFromProviderEvent("gemini", { event: "message", data });
    expect(piece.text).toBe("so much! 🙏");
    expect(piece.inputTokens).toBe(10);
  });

  it("reports terminal and truncated provider events", () => {
    const gemini = pieceFromProviderEvent("gemini", { event: "message", data: JSON.stringify({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "partial" }] } }] }) });
    const openai = pieceFromProviderEvent("openai", { event: "message", data: JSON.stringify({ choices: [{ delta: {}, finish_reason: "length" }] }) });
    const anthropic = pieceFromProviderEvent("anthropic", { event: "message_delta", data: JSON.stringify({ type: "message_delta", delta: { stop_reason: "max_tokens" } }) });
    expect(gemini).toMatchObject({ text: "partial", done: true, truncated: true });
    expect(openai.truncated).toBe(true);
    expect(anthropic).toMatchObject({ done: true, truncated: true });
  });

  it("rejects an early EOF even when partial text arrived", () => {
    expect(providerStreamOutcomeError({ completed: false, truncated: false, text: "partial answer" })).toMatch(/ended before its completion/i);
    expect(providerStreamOutcomeError({ completed: true, truncated: true, text: "partial answer" })).toMatch(/output-token limit/i);
    expect(providerStreamOutcomeError({ completed: true, truncated: false, text: "complete answer" })).toBeNull();
  });

  it("surfaces provider error frames", () => {
    expect(pieceFromProviderEvent("openai", { event: "message", data: JSON.stringify({ error: { message: "overloaded" } }) }).error).toBe("overloaded");
  });

  it("round-trips live events including unicode and new lines", () => {
    const out: SseEvent[] = []; createSseParser((e) => out.push(e))(encodeLiveEvent({ type: "delta", text: "line 1\nलाइन २" }));
    expect(decodeLiveEvent(out[0]!)).toEqual({ type: "delta", text: "line 1\nलाइन २" });
  });

  it("round-trips review reset and completed draft metadata", () => {
    const reset = collect([encodeLiveEvent({ type: "reset" })]);
    const done = collect([encodeLiveEvent({ type: "done", text: "A genuine review", draftId: "draft-1", token: "token-1" })]);
    expect(decodeLiveEvent(reset[0]!)).toEqual({ type: "reset" });
    expect(decodeLiveEvent(done[0]!)).toEqual({ type: "done", text: "A genuine review", draftId: "draft-1", token: "token-1" });
  });
});
