// Server-Sent Events parsing for provider streams (OpenAI-compatible, Anthropic, Gemini) and the app's own
// live-writing stream. Pure and incremental: chunks may split anywhere (tested in src/test/ai-sse.test.ts).

export type SseEvent = { event: string; data: string };

/** Returns a push function; each complete event (blank-line terminated) is passed to onEvent in order. */
export function createSseParser(onEvent: (e: SseEvent) => void): (chunk: string, flush?: boolean) => void {
  let buf = "";
  const emit = (block: string) => {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split(/\r\n|\n|\r/)) {
      if (!line || line.startsWith(":")) continue;
      const i = line.indexOf(":");
      const field = i === -1 ? line : line.slice(0, i);
      const value = i === -1 ? "" : line.slice(i + 1).replace(/^ /, "");
      if (field === "event") event = value;
      else if (field === "data") data.push(value);
    }
    if (data.length) onEvent({ event, data: data.join("\n") });
  };
  return (chunk, flush = false) => {
    buf += chunk;
    for (;;) {
      const separator = /\r\n\r\n|\n\n|\r\r/.exec(buf);
      if (!separator || separator.index === undefined) break;
      emit(buf.slice(0, separator.index));
      buf = buf.slice(separator.index + separator[0].length);
    }
    if (flush && buf.trim()) {
      emit(buf);
      buf = "";
    }
  };
}

export type StreamProtocol = "openai" | "anthropic" | "gemini" | "custom";
export type StreamPiece = { text: string; inputTokens?: number; outputTokens?: number; error?: string; done?: boolean; truncated?: boolean };

/** A stream is usable only when the provider completed and did not report output-token truncation. */
export function providerStreamOutcomeError(input: { completed: boolean; truncated: boolean; text: string }): string | null {
  if (input.truncated) return "Provider answer was truncated at its output-token limit";
  if (!input.completed) return "Provider stream ended before its completion marker";
  if (!input.text.trim()) return "Provider returned an empty answer";
  return null;
}

/** Extracts the new text (and usage, when present) from one provider SSE event. */
export function pieceFromProviderEvent(protocol: StreamProtocol, e: SseEvent): StreamPiece {
  if (e.data === "[DONE]") return { text: "", done: true };
  let j: Record<string, unknown>;
  try { j = JSON.parse(e.data) as Record<string, unknown>; } catch { return { text: "" }; }
  const err = j["error"] as { message?: string } | string | undefined;
  if (err) return { text: "", error: typeof err === "string" ? err : err.message ?? "Provider stream error" };
  if (protocol === "anthropic") {
    const type = j["type"];
    if (type === "content_block_delta") {
      const d = j["delta"] as { type?: string; text?: string } | undefined;
      return { text: d?.type === "text_delta" || d?.text ? d?.text ?? "" : "" };
    }
    if (type === "message_start") {
      const u = (j["message"] as { usage?: { input_tokens?: number } } | undefined)?.usage;
      return { text: "", ...(u?.input_tokens !== undefined ? { inputTokens: u.input_tokens } : {}) };
    }
    if (type === "message_delta") {
      const u = j["usage"] as { output_tokens?: number } | undefined;
      const delta = j["delta"] as { stop_reason?: string | null } | undefined;
      return {
        text: "",
        ...(u?.output_tokens !== undefined ? { outputTokens: u.output_tokens } : {}),
        ...(delta?.stop_reason ? { done: true, ...(delta.stop_reason === "max_tokens" ? { truncated: true } : {}) } : {}),
      };
    }
    if (type === "message_stop") return { text: "", done: true };
    return { text: "" };
  }
  if (protocol === "gemini") {
    const candidate = (j["candidates"] as { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[] | undefined)?.[0];
    const parts = candidate?.content?.parts ?? [];
    const blocked = (j["promptFeedback"] as { blockReason?: string } | undefined)?.blockReason;
    if (!candidate && blocked) return { text: "", error: `Request blocked by the provider (${String(blocked).slice(0, 40)})` };
    const u = j["usageMetadata"] as { promptTokenCount?: number; candidatesTokenCount?: number } | undefined;
    return {
      text: parts.filter((p) => !p.thought).map((p) => p.text ?? "").join(""),
      ...(u?.promptTokenCount !== undefined ? { inputTokens: u.promptTokenCount } : {}),
      ...(u?.candidatesTokenCount !== undefined ? { outputTokens: u.candidatesTokenCount } : {}),
      ...(candidate?.finishReason ? { done: true, ...(candidate.finishReason === "MAX_TOKENS" ? { truncated: true } : {}) } : {}),
    };
  }
  const choice = (j["choices"] as { delta?: { content?: string | null }; finish_reason?: string | null }[] | undefined)?.[0];
  const u = j["usage"] as { prompt_tokens?: number; completion_tokens?: number } | null | undefined;
  return {
    text: choice?.delta?.content ?? "",
    ...(u?.prompt_tokens !== undefined ? { inputTokens: u.prompt_tokens } : {}),
    ...(u?.completion_tokens !== undefined ? { outputTokens: u.completion_tokens } : {}),
    ...(choice?.finish_reason ? { done: true, ...(choice.finish_reason === "length" ? { truncated: true } : {}) } : {}),
  };
}

/** Events the app's live-writing endpoint sends to the browser. */
export type LiveStreamEvent =
  | { type: "status"; status: "connecting" | "waiting" | "generating" }
  | { type: "route"; provider: string; model: string; streaming: boolean }
  | { type: "delta"; text: string }
  | { type: "reset" }
  | { type: "done"; text: string; staffMentioned?: string | null; draftId?: string | null; token?: string | null }
  | { type: "error"; message: string };

export function encodeLiveEvent(e: LiveStreamEvent): string {
  return `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`;
}

export function decodeLiveEvent(e: SseEvent): LiveStreamEvent | null {
  try {
    const j = JSON.parse(e.data) as LiveStreamEvent;
    return j && typeof j === "object" && typeof (j as { type?: unknown }).type === "string" ? j : null;
  } catch { return null; }
}
