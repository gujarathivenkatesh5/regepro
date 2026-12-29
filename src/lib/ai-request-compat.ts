// Pure request-compatibility helpers for AI providers (OpenAI reasoning models, Gemini 2.5 thinking latency, timeouts, error messages).

export const PROVIDER_DEFAULT_TIMEOUT_MS = 35_000;
export const AWAIT_COMPLETION_CEILING_MS = 180_000;

/** OpenAI o-series and GPT-5 family models reject legacy `max_tokens` and non-default `temperature`. */
export function isOpenAiReasoningModel(model: string): boolean {
  const clean = model.trim().toLowerCase();
  return /(?:^|[-/])(o1|o3|o4)(?:[-.]|$)/.test(clean) || /(?:^|[-/])gpt-5(?:[-.]|$)/.test(clean);
}

/** Builds OpenAI-compatible Chat Completions token/sampling parameters without breaking reasoning or legacy models. */
export function openAiChatBodyParams(input: {
  model: string;
  temperature?: number | undefined;
  maxTokens?: number | undefined;
  reasoningEffort?: "low" | "medium" | "high" | undefined;
}): Record<string, unknown> {
  const reasoning = isOpenAiReasoningModel(input.model);
  const out: Record<string, unknown> = {};
  if (reasoning) {
    if (input.maxTokens !== undefined) out["max_completion_tokens"] = input.maxTokens;
    if (input.temperature === 1) out["temperature"] = 1;
    if (input.reasoningEffort) out["reasoning_effort"] = input.reasoningEffort;
  } else {
    if (input.temperature !== undefined) out["temperature"] = input.temperature;
    if (input.maxTokens !== undefined) out["max_tokens"] = input.maxTokens;
  }
  return out;
}

/**
 * Gemini 2.5 Flash / Flash-Lite think by default, adding 10-35s latency and consuming maxOutputTokens.
 * Disabling thinking budget keeps short/creative review and CRM tasks fast (~1-2s) and untruncated.
 */
export function geminiThinkingConfig(model: string): { thinkingBudget: number } | undefined {
  const clean = model.trim().toLowerCase().replace(/^models\//, "").replace(/^google\//, "");
  if (clean.includes("thinking") || clean.includes("pro")) return undefined;
  if (/^gemini-2\.5-flash(-lite)?($|[-])/.test(clean)) return { thinkingBudget: 0 };
  return undefined;
}

/** Task-agnostic, safe error copy for built-in AI gateway failures. */
export function friendlyGatewayErrorMessage(code: string, httpStatus: number): string {
  if (code === "not_configured") {
    return "AI is not configured on the server yet. Add an AI provider key in AI settings.";
  }
  if (code === "auth_failed" || httpStatus === 401 || httpStatus === 403) {
    return "The server AI key was rejected by the provider. Check AI provider settings.";
  }
  if (code === "rate_limited" || httpStatus === 429) {
    return "Too many AI requests right now. Please wait a moment and try again.";
  }
  if (code === "billing_required" || httpStatus === 402) {
    return "AI provider credits or billing are required before requests can run.";
  }
  if (httpStatus === 404) {
    return "The configured AI model was not found. Check the model name in AI settings.";
  }
  return "AI couldn't complete this request right now. Please try again.";
}
