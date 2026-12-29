import { describe, expect, it } from "vitest";
import {
  AWAIT_COMPLETION_CEILING_MS,
  friendlyGatewayErrorMessage,
  geminiThinkingConfig,
  isOpenAiReasoningModel,
  openAiChatBodyParams,
  PROVIDER_DEFAULT_TIMEOUT_MS,
} from "@/lib/ai-request-compat";

describe("ai-request-compat", () => {
  it("detects OpenAI reasoning and GPT-5 models and formats Chat Completions params safely", () => {
    expect(isOpenAiReasoningModel("o1")).toBe(true);
    expect(isOpenAiReasoningModel("o3-mini")).toBe(true);
    expect(isOpenAiReasoningModel("openai/o4-mini")).toBe(true);
    expect(isOpenAiReasoningModel("gpt-5")).toBe(true);
    expect(isOpenAiReasoningModel("gpt-5-mini")).toBe(true);
    expect(isOpenAiReasoningModel("gpt-4o-mini")).toBe(false);
    expect(isOpenAiReasoningModel("llama-3.3-70b-versatile")).toBe(false);

    expect(
      openAiChatBodyParams({ model: "gpt-5-mini", temperature: 0.85, maxTokens: 500, reasoningEffort: "low" }),
    ).toEqual({
      max_completion_tokens: 500,
      reasoning_effort: "low",
    });

    expect(
      openAiChatBodyParams({ model: "gpt-4o-mini", temperature: 0.85, maxTokens: 500, reasoningEffort: "low" }),
    ).toEqual({
      temperature: 0.85,
      max_tokens: 500,
    });
  });

  it("disables default thinking only on Gemini 2.5 Flash / Flash-Lite", () => {
    expect(geminiThinkingConfig("gemini-2.5-flash")).toEqual({ thinkingBudget: 0 });
    expect(geminiThinkingConfig("google/gemini-2.5-flash-lite")).toEqual({ thinkingBudget: 0 });
    expect(geminiThinkingConfig("models/gemini-2.5-flash-preview-05-20")).toEqual({ thinkingBudget: 0 });
    expect(geminiThinkingConfig("gemini-2.5-pro")).toBeUndefined();
    expect(geminiThinkingConfig("gemini-2.0-flash")).toBeUndefined();
    expect(geminiThinkingConfig("gemini-2.5-flash-thinking-exp")).toBeUndefined();
  });

  it("returns sensible finite timeouts and task-agnostic gateway errors", () => {
    expect(PROVIDER_DEFAULT_TIMEOUT_MS).toBeGreaterThanOrEqual(15_000);
    expect(AWAIT_COMPLETION_CEILING_MS).toBe(180_000);
    expect(friendlyGatewayErrorMessage("not_configured", 503)).toMatch(/not configured/i);
    expect(friendlyGatewayErrorMessage("auth_failed", 401)).toMatch(/rejected/i);
    expect(friendlyGatewayErrorMessage("rate_limited", 429)).toMatch(/too many/i);
    expect(friendlyGatewayErrorMessage("billing_required", 402)).toMatch(/credits|billing/i);
    expect(friendlyGatewayErrorMessage("provider_error", 404)).toMatch(/not found/i);
    expect(friendlyGatewayErrorMessage("provider_error", 500)).not.toMatch(/review/i);
  });
});
