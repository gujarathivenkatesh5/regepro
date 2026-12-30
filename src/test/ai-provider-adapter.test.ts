import { afterEach, describe, expect, it, vi } from "vitest";
import { providerGenerateFull, providerStreamFull, ProviderResponseFailure, providerModels, type ProviderRow } from "@/lib/ai-providers.server";
import { estimateCost } from "@/lib/ai-hub-rules";

const provider = (protocol: ProviderRow["protocol"], base_url: string): ProviderRow => ({ id: "fixture", name: "Fixture", protocol, base_url, extra_headers: {}, active: false });
function transport(body: unknown) {
  const requests: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string | URL, init?: RequestInit) => {
    if (String(url).startsWith("https://cloudflare-dns.com") || String(url).startsWith("https://dns.google")) {
      return Response.json({ Status: 0, Answer: [{ type: 1, data: "104.18.0.1" }] });
    }
    requests.push({ url: String(url), ...(init ? { init } : {}) });
    return Response.json(body);
  }));
  return requests;
}
afterEach(() => vi.unstubAllGlobals());
describe("provider authentication adapters (mock transport)", () => {
  it("uses x-goog-api-key for Gemini native and protects it from extra-header overrides", async () => {
    const requests = transport({ candidates: [{ content: { parts: [{ text: "Native answer" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2 } });
    const result = await providerGenerateFull({ ...provider("gemini", "https://generativelanguage.googleapis.com/v1beta"), extra_headers: { "x-goog-api-key": "wrong-fixture" } }, "fixture-key", "model-1", "Input", { maxTokens: 80 });
    const call = requests[0];
    expect(call?.url).toBe("https://generativelanguage.googleapis.com/v1beta/models/model-1:generateContent");
    const headers = new Headers(call?.init?.headers);
    expect(headers.get("x-goog-api-key")).toBe("fixture-key");
    expect(headers.has("authorization")).toBe(false);
    expect(JSON.parse(String(call?.init?.body)).generationConfig.maxOutputTokens).toBe(80);
    expect(result.text).toBe("Native answer");
  });
  it("uses Bearer for the Gemini OpenAI-compatible endpoint", async () => {
    const requests = transport({ choices: [{ message: { content: "Compatible answer" } }] });
    await providerGenerateFull(provider("openai", "https://generativelanguage.googleapis.com/v1beta/openai"), "fixture-key", "model-1", "Input");
    expect(new Headers(requests[0]?.init?.headers).get("authorization")).toBe("Bearer fixture-key");
    expect(requests[0]?.url).toBe("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
  });
  it("uses Anthropic's API key and required version header", async () => {
    const requests = transport({ content: [{ type: "text", text: "Anthropic answer" }] });
    await providerGenerateFull(provider("anthropic", "https://api.anthropic.com/v1"), "fixture-key", "model-1", "Input");
    const headers = new Headers(requests[0]?.init?.headers);
    expect(headers.get("x-api-key")).toBe("fixture-key");
    expect(headers.get("anthropic-version")).toBe("2023-06-01");
    expect(headers.has("authorization")).toBe(false);
  });
  it("refuses inconsistent Google authentication before contacting the provider", async () => {
    const requests = transport({});
    await expect(providerModels(provider("custom", "https://generativelanguage.googleapis.com/v1beta"), "fixture-key")).rejects.toThrow("Gemini protocol");
    expect(requests).toHaveLength(0);
  });
  it("does not treat an empty or invalid HTTP 200 catalogue as a verified connection", async () => {
    transport({ ok: true });
    await expect(providerModels(provider("openai", "https://api.openai.com/v1"), "fixture-key")).rejects.toThrow("invalid model-list");
    transport({ data: [] });
    await expect(providerModels(provider("openai", "https://api.openai.com/v1"), "fixture-key")).rejects.toThrow("no available models");
  });
});
describe("usage estimates", () => {
  it("never invents a zero price or token count when data is missing", () => {
    expect(estimateCost(null, 100, 1, 2)).toBeNull();
    expect(estimateCost(100, 100, null, 2)).toBeNull();
    expect(estimateCost(100, 100, 0, 0)).toBe(0);
    expect(estimateCost(1_000_000, 500_000, 0.5, 2)).toBe(1.5);
  });
});

describe('review provider transport resilience', () => {
  it('preserves HTTP rejection and Retry-After without accepting any text', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: { message: 'This model is currently experiencing high demand.' } }, { status: 503, headers: { 'retry-after': '2' } })));
    const p = provider('gemini', 'https://104.18.0.1/v1beta');
    const error = await providerStreamFull(p, 'fixture-key', 'model-1', 'Input', {}, { onDelta: () => { throw new Error('Unexpected text'); }, awaitCompletion: true }).catch(e => e);
    expect(error).toBeInstanceOf(ProviderResponseFailure);
    expect(error.retryAfterMs).toBe(2000);
    expect(error.message).toContain('Provider error 503: This model is currently experiencing high demand.');
  });
  it('allows a slow review stream to finish beyond its configured application timeout', async () => {
    vi.useFakeTimers();
    try {
      let release: (() => void) | undefined;
      vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init?: RequestInit) => {
        await new Promise<void>(resolve => { release = resolve; });
        if (init?.signal?.aborted) throw new Error('Aborted');
        return new Response('data: {"candidates":[{"content":{"parts":[{"text":"A complete review."}]},"finishReason":"STOP"}]}\n\n', { headers: { 'content-type': 'text/event-stream' } });
      }));
      const deltas: string[] = [];
      const pending = providerStreamFull({ ...provider('gemini', 'https://104.18.0.1/v1beta'), timeout_ms: 1 }, 'fixture-key', 'model-1', 'Input', {}, { onDelta: text => deltas.push(text), awaitCompletion: true });
      await vi.advanceTimersByTimeAsync(60000);
      expect(release).toBeTypeOf('function');
      release?.();
      expect((await pending).text).toBe('A complete review.');
      expect(deltas).toEqual(['A complete review.']);
    } finally { vi.useRealTimers(); }
  });
  it('rejects an interrupted stream instead of returning a partial saved review', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('data: {"candidates":[{"content":{"parts":[{"text":"Partial"}]}}]}\n\n')));
    await expect(providerStreamFull(provider('gemini', 'https://104.18.0.1/v1beta'), 'fixture-key', 'model-1', 'Input', {}, { onDelta: () => {}, awaitCompletion: true })).rejects.toThrow('completion marker');
  });
  it('accepts HTTP 200 application/json responses in providerStreamFull for JSON-only gateways', async () => {
    const requests = transport({ choices: [{ message: { content: 'AI CONNECTION SUCCESSFUL' } }], usage: { prompt_tokens: 5, completion_tokens: 3 } });
    const deltas: string[] = [];
    const res = await providerStreamFull(
      provider('openai', 'https://104.18.0.1/v1'),
      'fixture-key',
      'o3-mini',
      'Reply',
      { reasoningEffort: 'low', maxTokens: 120 },
      { onDelta: (d) => deltas.push(d) },
    );
    expect(res.streamed).toBe(false);
    expect(res.text).toBe('AI CONNECTION SUCCESSFUL');
    expect(deltas).toEqual(['AI CONNECTION SUCCESSFUL']);
    expect(JSON.parse(String(requests[0]?.init?.body)).reasoning_effort).toBe('low');
  });
});
