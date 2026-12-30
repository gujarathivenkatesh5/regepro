// Provider-independent built-in AI adapter (replaces @lovable.dev/ai-gateway for self-hosted VPS runtime).
// Supports OpenAI, Google Gemini, Anthropic, or any OpenAI-compatible endpoint via server environment variables.
// Never logs or returns API keys.
import { geminiThinkingConfig, openAiChatBodyParams } from "./ai-request-compat";
import { responseText } from "./ai-provider-response";

export class GatewayError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly httpStatus: number,
  ) {
    super(message);
    this.name = "GatewayError";
  }
}

export type BuiltinProviderKind = "openai" | "gemini" | "anthropic" | "compatible";

export type BuiltinAiConfig = {
  provider: BuiltinProviderKind;
  apiKey: string;
  baseUrl: string;
  model: string;
};

export type BuiltinGenerateRequest = {
  model?: string;
  input: string;
  reasoning?: { effort?: "low" | "medium" | "high" };
  max_output_tokens?: number;
  temperature?: number;
  timeoutMs?: number;
};

export type BuiltinGenerateResult = {
  status: "completed" | "incomplete";
  incomplete_details: { reason: string } | null;
  output: Array<{
    type: "message";
    content: Array<{ type: "output_text"; text: string }>;
  }>;
  usage: { input_tokens: number | null; output_tokens: number | null };
  provider: BuiltinProviderKind;
  model: string;
};

export type BuiltinStreamEvent =
  | { type: "response.output_text.delta"; delta: string }
  | {
      type: "response.completed";
      response: { usage: { input_tokens: number | null; output_tokens: number | null }; incomplete_details: null };
    }
  | {
      type: "response.incomplete";
      response: { incomplete_details: { reason: string } };
    };

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function firstNonEmpty(...names: string[]): string {
  for (const name of names) {
    const val = (process.env[name] ?? "").trim();
    if (val) return val;
  }
  return "";
}

function normalizeModelForProvider(provider: BuiltinProviderKind, requested: string | undefined, envModel: string): string {
  if (envModel) return envModel;
  const clean = (requested ?? "").trim();
  // Map legacy Lovable gateway placeholder model names cleanly to real fast provider defaults.
  if (!clean || clean === "openai/gpt-6-astra" || clean === "openai/gpt-6.1-terra") {
    if (provider === "gemini") return "gemini-2.5-flash";
    if (provider === "anthropic") return "claude-haiku-4-5";
    return "gpt-4o-mini";
  }
  if (provider === "openai") {
    if (!clean.includes("/")) return clean;
    if (clean.startsWith("openai/")) return clean.slice("openai/".length);
    return "gpt-4o-mini";
  }
  if (provider === "gemini") {
    if (!clean.includes("/")) return clean;
    if (clean.startsWith("google/")) return clean.slice("google/".length);
    return "gemini-2.5-flash";
  }
  if (provider === "anthropic") {
    if (!clean.includes("/")) return clean;
    if (clean.startsWith("anthropic/")) return clean.slice("anthropic/".length);
    return "claude-haiku-4-5";
  }
  return clean;
}

export function resolveBuiltinAiConfig(requestedModel?: string): BuiltinAiConfig | null {
  const forced = firstNonEmpty("BUILTIN_AI_PROVIDER").toLowerCase();
  const envModel = firstNonEmpty("BUILTIN_AI_MODEL");
  const customKey = firstNonEmpty("BUILTIN_AI_API_KEY");
  const customBase = firstNonEmpty("BUILTIN_AI_BASE_URL");
  const openaiKey = firstNonEmpty("OPENAI_API_KEY");
  const geminiKey = firstNonEmpty("GEMINI_API_KEY", "GOOGLE_AI_API_KEY");
  const anthropicKey = firstNonEmpty("ANTHROPIC_API_KEY");

  const candidates: Array<BuiltinAiConfig> = [];
  if (customKey && customBase) {
    const normalizedBase = trimSlash(customBase);
    const cleanRequested = (requestedModel ?? "").trim();
    const isPlaceholder = !cleanRequested || cleanRequested === "openai/gpt-6-astra" || cleanRequested === "openai/gpt-6.1-terra";
    const isOpenAiHost = /^https:\/\/api\.openai\.com(\/|$)/i.test(normalizedBase);
    if (envModel || !isPlaceholder || isOpenAiHost) {
      candidates.push({
        provider: "compatible",
        apiKey: customKey,
        baseUrl: normalizedBase,
        model: normalizeModelForProvider("compatible", requestedModel, envModel),
      });
    }
  }
  if (openaiKey) {
    candidates.push({
      provider: "openai",
      apiKey: openaiKey,
      baseUrl: trimSlash(process.env["OPENAI_BASE_URL"] ?? "https://api.openai.com/v1"),
      model: normalizeModelForProvider("openai", requestedModel, envModel),
    });
  }
  if (geminiKey) {
    candidates.push({
      provider: "gemini",
      apiKey: geminiKey,
      baseUrl: trimSlash(process.env["GEMINI_BASE_URL"] ?? "https://generativelanguage.googleapis.com/v1beta"),
      model: normalizeModelForProvider("gemini", requestedModel, envModel),
    });
  }
  if (anthropicKey) {
    candidates.push({
      provider: "anthropic",
      apiKey: anthropicKey,
      baseUrl: trimSlash(process.env["ANTHROPIC_BASE_URL"] ?? "https://api.anthropic.com/v1"),
      model: normalizeModelForProvider("anthropic", requestedModel, envModel),
    });
  }
  if (!candidates.length) return null;
  if (forced) {
    const normalizedForced = forced === "custom" ? "compatible" : forced === "google" ? "gemini" : forced;
    const matched = candidates.find((c) => c.provider === normalizedForced);
    if (matched) return matched;
    // If BUILTIN_AI_PROVIDER was left at the template default while another provider key is configured,
    // use the configured provider instead of returning "not configured".
    return candidates[0] ?? null;
  }
  return candidates[0] ?? null;
}

export function builtinAiConfigured(): boolean {
  return resolveBuiltinAiConfig() !== null;
}

function makeHttpError(status: number, body: string, apiKey: string): GatewayError {
  let message = `AI provider returned HTTP ${status}`;
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string; message?: string };
    const detail = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message;
    if (typeof detail === "string" && detail.trim()) message = detail.trim();
  } catch {
    // Keep generic message for non-JSON error payloads.
  }
  if (apiKey && apiKey.length >= 8) message = message.split(apiKey).join("[REDACTED]");
  const code = status === 429 ? "rate_limited" : status === 402 ? "billing_required" : status === 401 || status === 403 ? "auth_failed" : "provider_error";
  return new GatewayError(message.slice(0, 400), code, status);
}

function withTimeout(parent: AbortSignal | undefined, timeoutMs: number): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("AI request timed out")), timeoutMs);
  const onParent = () => controller.abort(parent?.reason);
  if (parent) {
    if (parent.aborted) controller.abort(parent.reason);
    else parent.addEventListener("abort", onParent, { once: true });
  }
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      parent?.removeEventListener("abort", onParent);
    },
  };
}

function wrapTextResult(
  text: string,
  finishReason: string | null,
  usage: { input_tokens: number | null; output_tokens: number | null },
  config: BuiltinAiConfig,
): BuiltinGenerateResult {
  const truncated = finishReason === "length" || finishReason === "MAX_TOKENS" || finishReason === "max_tokens";
  return {
    status: truncated ? "incomplete" : "completed",
    incomplete_details: truncated ? { reason: "max_output_tokens" } : null,
    output: [{ type: "message", content: [{ type: "output_text", text }] }],
    usage,
    provider: config.provider,
    model: config.model,
  };
}

function missingBuiltinConfigError(): GatewayError {
  if (firstNonEmpty("BUILTIN_AI_API_KEY") && firstNonEmpty("BUILTIN_AI_BASE_URL") && !firstNonEmpty("BUILTIN_AI_MODEL")) {
    return new GatewayError(
      "BUILTIN_AI_MODEL must be configured when using BUILTIN_AI_BASE_URL with a non-OpenAI endpoint.",
      "not_configured",
      503,
    );
  }
  return new GatewayError(
    "Built-in AI is not configured. Configure OPENAI_API_KEY, GEMINI_API_KEY, ANTHROPIC_API_KEY, or add a provider key in Admin → AI Settings.",
    "not_configured",
    503,
  );
}

export async function generateResponse(
  req: BuiltinGenerateRequest,
  options?: { signal?: AbortSignal },
): Promise<BuiltinGenerateResult> {
  const config = resolveBuiltinAiConfig(req.model);
  if (!config) throw missingBuiltinConfigError();
  const { signal, cleanup } = withTimeout(options?.signal, req.timeoutMs ?? 25_000);
  try {
    if (config.provider === "gemini") {
      const cleanModel = config.model.trim().replace(/^models\//, "");
      const thinkingConfig = geminiThinkingConfig(cleanModel);
      const url = `${config.baseUrl}/models/${encodeURIComponent(cleanModel)}:generateContent`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": config.apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: req.input }] }],
          generationConfig: {
            ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
            ...(req.max_output_tokens !== undefined ? { maxOutputTokens: req.max_output_tokens } : {}),
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        }),
        redirect: "manual",
        signal,
      });
      if (!res.ok) throw makeHttpError(res.status, await res.text(), config.apiKey);
      const data = (await res.json()) as {
        candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      };
      const candidate = data.candidates?.[0];
      const text = (candidate?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
      return wrapTextResult(
        text,
        candidate?.finishReason ?? null,
        {
          input_tokens: data.usageMetadata?.promptTokenCount ?? null,
          output_tokens: data.usageMetadata?.candidatesTokenCount ?? null,
        },
        config,
      );
    }

    if (config.provider === "anthropic") {
      const res = await fetch(`${config.baseUrl}/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": config.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: config.model,
          max_tokens: req.max_output_tokens ?? 2048,
          ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
          messages: [{ role: "user", content: req.input }],
        }),
        redirect: "manual",
        signal,
      });
      if (!res.ok) throw makeHttpError(res.status, await res.text(), config.apiKey);
      const data = (await res.json()) as {
        stop_reason?: string;
        content?: Array<{ type?: string; text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      const text = (data.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
      return wrapTextResult(
        text,
        data.stop_reason ?? null,
        { input_tokens: data.usage?.input_tokens ?? null, output_tokens: data.usage?.output_tokens ?? null },
        config,
      );
    }

    // OpenAI / OpenAI-compatible Chat Completions endpoint
    const compatParams = openAiChatBodyParams({
      model: config.model,
      temperature: req.temperature,
      maxTokens: req.max_output_tokens,
      reasoningEffort: req.reasoning?.effort,
    });
    const res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        messages: [{ role: "user", content: req.input }],
        ...compatParams,
      }),
      redirect: "manual",
      signal,
    });
    if (!res.ok) throw makeHttpError(res.status, await res.text(), config.apiKey);
    const data = (await res.json()) as {
      choices?: Array<{ finish_reason?: string; message?: { content?: unknown } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const choice = data.choices?.[0];
    return wrapTextResult(
      responseText(choice?.message?.content),
      choice?.finish_reason ?? null,
      { input_tokens: data.usage?.prompt_tokens ?? null, output_tokens: data.usage?.completion_tokens ?? null },
      config,
    );
  } finally {
    cleanup();
  }
}

async function* parseSseLines(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.startsWith("data:")) yield line.slice(5).trim();
      }
    }
    if (buffer.startsWith("data:")) yield buffer.slice(5).trim();
  } finally {
    reader.releaseLock();
  }
}

export async function* streamResponse(
  req: BuiltinGenerateRequest,
  options?: { signal?: AbortSignal; maxRetries?: number },
): AsyncGenerator<BuiltinStreamEvent> {
  const config = resolveBuiltinAiConfig(req.model);
  if (!config) throw missingBuiltinConfigError();
  const { signal, cleanup } = withTimeout(options?.signal, req.timeoutMs ?? 30_000);
  try {
    if (config.provider === "gemini") {
      const cleanModel = config.model.trim().replace(/^models\//, "");
      const thinkingConfig = geminiThinkingConfig(cleanModel);
      const url = `${config.baseUrl}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": config.apiKey },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: req.input }] }],
          generationConfig: {
            ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
            ...(req.max_output_tokens !== undefined ? { maxOutputTokens: req.max_output_tokens } : {}),
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        }),
        redirect: "manual",
        signal,
      });
      if (!res.ok || !res.body) throw makeHttpError(res.status, await res.text(), config.apiKey);
      let truncated = false;
      let sawTerminalMarker = false;
      let inputTokens: number | null = null;
      let outputTokens: number | null = null;
      for await (const raw of parseSseLines(res.body)) {
        if (!raw || raw === "[DONE]") continue;
        let parsed: {
          error?: { message?: string } | string;
          promptFeedback?: { blockReason?: string };
          candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
          usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
        };
        try { parsed = JSON.parse(raw); } catch { continue; }
        if (parsed.error) {
          const detail = typeof parsed.error === "string" ? parsed.error : parsed.error.message ?? "Provider stream error";
          throw new GatewayError(detail.slice(0, 400), "provider_error", 502);
        }
        const cand = parsed.candidates?.[0];
        if (!cand && parsed.promptFeedback?.blockReason) {
          throw new GatewayError(`Request blocked by the provider (${parsed.promptFeedback.blockReason})`, "provider_error", 400);
        }
        const delta = (cand?.content?.parts ?? []).filter((p) => !p.thought).map((p) => p.text ?? "").join("");
        if (delta) yield { type: "response.output_text.delta", delta };
        if (cand?.finishReason) {
          sawTerminalMarker = true;
          if (cand.finishReason === "MAX_TOKENS") truncated = true;
        }
        if (parsed.usageMetadata?.promptTokenCount !== undefined) inputTokens = parsed.usageMetadata.promptTokenCount;
        if (parsed.usageMetadata?.candidatesTokenCount !== undefined) outputTokens = parsed.usageMetadata.candidatesTokenCount;
      }
      if (truncated) yield { type: "response.incomplete", response: { incomplete_details: { reason: "max_output_tokens" } } };
      else if (sawTerminalMarker) yield { type: "response.completed", response: { usage: { input_tokens: inputTokens, output_tokens: outputTokens }, incomplete_details: null } };
      return;
    }

    if (config.provider === "anthropic") {
      const res = await fetch(`${config.baseUrl}/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": config.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: config.model,
          stream: true,
          max_tokens: req.max_output_tokens ?? 2048,
          ...(req.temperature !== undefined ? { temperature: req.temperature } : {}),
          messages: [{ role: "user", content: req.input }],
        }),
        redirect: "manual",
        signal,
      });
      if (!res.ok || !res.body) throw makeHttpError(res.status, await res.text(), config.apiKey);
      let truncated = false;
      let sawTerminalMarker = false;
      let inputTokens: number | null = null;
      let outputTokens: number | null = null;
      for await (const raw of parseSseLines(res.body)) {
        if (!raw || raw === "[DONE]") continue;
        let parsed: {
          type?: string;
          error?: { message?: string } | string;
          delta?: { text?: string; stop_reason?: string };
          message?: { usage?: { input_tokens?: number } };
          usage?: { output_tokens?: number };
        };
        try { parsed = JSON.parse(raw); } catch { continue; }
        if (parsed.type === "error" || parsed.error) {
          const detail = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? "Provider stream error";
          throw new GatewayError(detail.slice(0, 400), "provider_error", 502);
        }
        if (parsed.type === "content_block_delta" && parsed.delta?.text) {
          yield { type: "response.output_text.delta", delta: parsed.delta.text };
        } else if (parsed.type === "message_start" && parsed.message?.usage?.input_tokens !== undefined) {
          inputTokens = parsed.message.usage.input_tokens;
        } else if (parsed.type === "message_delta") {
          if (parsed.delta?.stop_reason) {
            sawTerminalMarker = true;
            if (parsed.delta.stop_reason === "max_tokens") truncated = true;
          }
          if (parsed.usage?.output_tokens !== undefined) outputTokens = parsed.usage.output_tokens;
        } else if (parsed.type === "message_stop") {
          sawTerminalMarker = true;
        }
      }
      if (truncated) yield { type: "response.incomplete", response: { incomplete_details: { reason: "max_output_tokens" } } };
      else if (sawTerminalMarker) yield { type: "response.completed", response: { usage: { input_tokens: inputTokens, output_tokens: outputTokens }, incomplete_details: null } };
      return;
    }

    // OpenAI / OpenAI-compatible streaming
    const compatParams = openAiChatBodyParams({
      model: config.model,
      temperature: req.temperature,
      maxTokens: req.max_output_tokens,
      reasoningEffort: req.reasoning?.effort,
    });
    const res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: config.model,
        stream: true,
        ...(config.provider === "openai" ? { stream_options: { include_usage: true } } : {}),
        messages: [{ role: "user", content: req.input }],
        ...compatParams,
      }),
      redirect: "manual",
      signal,
    });
    if (!res.ok || !res.body) throw makeHttpError(res.status, await res.text(), config.apiKey);
    let truncated = false;
    let sawTerminalMarker = false;
    let inputTokens: number | null = null;
    let outputTokens: number | null = null;
    for await (const raw of parseSseLines(res.body)) {
      if (!raw) continue;
      if (raw === "[DONE]") {
        sawTerminalMarker = true;
        continue;
      }
      let parsed: {
        error?: { message?: string } | string;
        choices?: Array<{ finish_reason?: string | null; delta?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      try { parsed = JSON.parse(raw); } catch { continue; }
      if (parsed.error) {
        const detail = typeof parsed.error === "string" ? parsed.error : parsed.error.message ?? "Provider stream error";
        throw new GatewayError(detail.slice(0, 400), "provider_error", 502);
      }
      const choice = parsed.choices?.[0];
      if (choice?.delta?.content) yield { type: "response.output_text.delta", delta: choice.delta.content };
      if (choice?.finish_reason) {
        sawTerminalMarker = true;
        if (choice.finish_reason === "length") truncated = true;
      }
      if (parsed.usage?.prompt_tokens !== undefined) inputTokens = parsed.usage.prompt_tokens;
      if (parsed.usage?.completion_tokens !== undefined) outputTokens = parsed.usage.completion_tokens;
    }
    if (truncated) yield { type: "response.incomplete", response: { incomplete_details: { reason: "max_output_tokens" } } };
    else if (sawTerminalMarker) yield { type: "response.completed", response: { usage: { input_tokens: inputTokens, output_tokens: outputTokens }, incomplete_details: null } };
  } finally {
    cleanup();
  }
}
