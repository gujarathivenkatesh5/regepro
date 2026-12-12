import { describe, expect, it } from "vitest";
import { AI_MODEL_TYPES, aiHubPermissionAllowed, canManageBusinessAiKeys, canSelectAiMode, classifyAiError, estimateCost, featureAllowed, guessModelType, hasVerifiedActiveKey, hourlyAiLimitReached, isIncompleteAiOutput, isRunnableTextGenerationModel, isTextGenerationModelType, isTransientAiFailure, keyQuotaExceeded, keyUsable, redactProviderCredential, safeEndpoint, shouldCountProviderFailure, shouldTryNextKey, DEFAULT_ACCESS } from "@/lib/ai-hub-rules";

describe("AI endpoint safety", () => {
  it("allows public https provider addresses", () => {
    expect(safeEndpoint("https://api.openai.com/v1").ok).toBe(true);
    expect(safeEndpoint("https://api.groq.com/openai/v1").ok).toBe(true);
  });
  it("blocks http, private networks, loopback, metadata and odd ports", () => {
    for (const u of ["http://api.openai.com", "https://localhost/v1", "https://127.0.0.1", "https://10.0.0.5/v1", "https://192.168.1.2", "https://172.20.0.1", "https://169.254.169.254/latest", "https://metadata.google.internal", "https://[::1]/", "https://[fd00::1]/", "https://api.example.com:8443", "https://user:pw@api.example.com", "https://intranet"]) {
      expect(safeEndpoint(u).ok, u).toBe(false);
    }
  });
});

describe("AI errors and keys", () => {
  it("classifies provider failures", () => {
    expect(classifyAiError("Provider error 401: bad key")).toBe("auth");
    expect(classifyAiError("Provider error 429: slow down")).toBe("rate");
    expect(classifyAiError("Provider error 402: insufficient credits")).toBe("quota");
    expect(classifyAiError("The operation was aborted")).toBe("timeout");
    expect(classifyAiError("Provider error 503: down")).toBe("server");
    expect(classifyAiError("Provider error 403: permission denied")).toBe("blocked");
    expect(classifyAiError("Provider error 400: This model only supports Interactions API.")).toBe("model");
    expect(classifyAiError("Provider error 400: invalid temperature")).not.toBe("model");
  });
  it("tries the next key only for key problems", () => {
    expect(shouldTryNextKey("auth")).toBe(true);
    expect(shouldTryNextKey("rate")).toBe(true);
    expect(shouldTryNextKey("server")).toBe(false);
  });
  it("redacts an exact custom credential and keeps temporary failures out of model certification", () => {
    expect(redactProviderCredential("provider echoed token custom-secret-123", "custom-secret-123")).not.toContain("custom-secret-123");
    expect(isTransientAiFailure("timeout")).toBe(true);
    expect(isTransientAiFailure("auth")).toBe(false);
  });
  it("treats empty, truncated, and prematurely ended outputs as non-replayable", () => {
    expect(isIncompleteAiOutput("Provider stream ended before its completion event")).toBe(true);
    expect(isIncompleteAiOutput("Provider answer was truncated at its output-token limit")).toBe(true);
    expect(isIncompleteAiOutput("Provider returned an empty answer")).toBe(true);
    expect(isIncompleteAiOutput("Provider error 401: invalid key")).toBe(false);
  });
  it("fails closed when an hourly AI usage count is missing", () => {
    expect(hourlyAiLimitReached(29, 30)).toBe(false);
    expect(hourlyAiLimitReached(30, 30)).toBe(true);
    expect(hourlyAiLimitReached(null, 30)).toBe(true);
  });
  it("opens provider circuits only for connection failures, not key-local quota or authentication errors", () => {
    expect(shouldCountProviderFailure("server")).toBe(true);
    expect(shouldCountProviderFailure("auth")).toBe(false);
    expect(shouldCountProviderFailure("rate")).toBe(false);
    expect(shouldCountProviderFailure("quota")).toBe(false);
  });
  it("respects daily limit and allowed models", () => {
    const k = { active: true, last_test_ok: true, daily_limit: 2, used_day: "2026-11-24", used_today: 2, allowed_models: [] as string[] };
    expect(keyUsable(k, "m", "2026-11-24")).toBe(false);
    expect(keyUsable(k, "m", "2026-11-25")).toBe(true);
    expect(keyUsable({ ...k, used_today: 0, allowed_models: ["a"] }, "b", "2026-11-24")).toBe(false);
    expect(keyUsable({ ...k, used_today: 0, last_test_ok: null }, "m", "2026-11-24")).toBe(false);
  });
  it("enforces both daily and monthly provider-key limits before a generation", () => {
    const key = { daily_limit: 2, used_day: "2026-11-26", used_today: 2, monthly_limit: 5, used_month: "2026-11", used_count: 5 };
    expect(keyQuotaExceeded(key, "2026-11-26")).toBe("daily");
    expect(keyQuotaExceeded({ ...key, used_today: 1 }, "2026-11-26")).toBe("monthly");
    expect(keyQuotaExceeded({ ...key, used_day: "2026-11-25", used_month: "2026-10" }, "2026-11-26")).toBeNull();
    expect(keyUsable({ ...key, active: true, last_test_ok: true, allowed_models: [] }, "model-a", "2026-11-26")).toBe(false);
  });
});

describe("AI models and business access", () => {
  it("guesses model types", () => {
    expect(guessModelType("text-embedding-3-small")).toBe("embedding");
    expect(guessModelType("whisper-1")).toBe("speech_to_text");
    expect(guessModelType("deepseek-r1")).toBe("reasoning");
    expect(guessModelType("llama-3.3-70b")).toBe("text");
    expect(guessModelType("nano-banana-pro-preview")).toBe("image");
    expect(guessModelType("lyria-3.5")).toBe("audio");
    expect(guessModelType("deep-research-preview-04-2026")).toBe("other");
    expect(guessModelType("gpt-realtime")).toBe("audio");
    expect(AI_MODEL_TYPES).toEqual(["text", "reasoning", "code", "image", "video", "audio", "speech_to_text", "text_to_speech", "embedding", "rerank", "moderation", "other"]);
  });
  it("empty feature list allows all; switched-off AI allows none", () => {
    expect(featureAllowed(DEFAULT_ACCESS, "crm")).toBe(true);
    expect(featureAllowed({ ...DEFAULT_ACCESS, allowed_features: ["review"] }, "crm")).toBe(false);
    expect(featureAllowed({ ...DEFAULT_ACCESS, ai_enabled: false }, "review")).toBe(false);
  });
  it("checks administrator-granted AI hub capabilities", () => {
    expect(aiHubPermissionAllowed(DEFAULT_ACCESS.hub_permissions, "keys")).toBe(true);
    expect(aiHubPermissionAllowed(["view"], "keys")).toBe(false);
    expect(canManageBusinessAiKeys({ allow_byok: true, hub_permissions: DEFAULT_ACCESS.hub_permissions })).toBe(true);
    expect(canManageBusinessAiKeys({ allow_byok: false, hub_permissions: DEFAULT_ACCESS.hub_permissions })).toBe(false);
  });
  it("keeps API-key access permission-based rather than imposing a quantity cap", () => {
    expect(canManageBusinessAiKeys({ allow_byok: true, hub_permissions: DEFAULT_ACCESS.hub_permissions })).toBe(true);
  });
  it("lets review replies inherit the previous growth permission without widening other features", () => {
    expect(featureAllowed({ ...DEFAULT_ACCESS, allowed_features: ["growth"] }, "review_reply")).toBe(true);
    expect(featureAllowed({ ...DEFAULT_ACCESS, allowed_features: ["review_reply"] }, "crm")).toBe(false);
  });
  it("only treats text, reasoning, and code models as valid text-generation targets", () => {
    expect(isTextGenerationModelType("text")).toBe(true);
    expect(isTextGenerationModelType("reasoning")).toBe(true);
    expect(isTextGenerationModelType("code")).toBe(true);
    expect(isTextGenerationModelType("image")).toBe(false);
  });
  it("requires approval, a successful live test and a text-compatible type before a model can run", () => {
    expect(isRunnableTextGenerationModel({ status: "enabled", test_status: "ok", model_type: "text" })).toBe(true);
    expect(isRunnableTextGenerationModel({ status: "pending", test_status: "ok", model_type: "text" })).toBe(false);
    expect(isRunnableTextGenerationModel({ status: "enabled", test_status: "failed", model_type: "text" })).toBe(false);
    expect(isRunnableTextGenerationModel({ status: "enabled", test_status: "ok", model_type: "image" })).toBe(false);
  });
  it("requires administrator-granted capabilities for owner AI modes", () => {
    expect(canSelectAiMode("platform", { allow_platform: true, allow_byok: false })).toBe(true);
    expect(canSelectAiMode("byok", { allow_platform: true, allow_byok: false })).toBe(false);
    expect(canSelectAiMode("hybrid", { allow_platform: true, allow_byok: false })).toBe(false);
  });
  it("only treats a successfully tested active key as provider-ready", () => {
    expect(hasVerifiedActiveKey([{ active: true, last_test_ok: true }])).toBe(true);
    expect(hasVerifiedActiveKey([{ active: true, last_test_ok: null }])).toBe(false);
    expect(hasVerifiedActiveKey([{ active: false, last_test_ok: true }])).toBe(false);
  });
  it("estimates cost per million tokens", () => {
    expect(estimateCost(1_000_000, 500_000, 0.5, 2)).toBe(1.5);
    expect(estimateCost(100, 100, null, null)).toBeNull();
  });
});

describe("connection failures never un-verify a working model", () => {
  it("treats lost connections and failed address lookups as temporary", () => {
    for (const msg of ["fetch failed", "Address not allowed: host lookup failed", "Network connection lost."]) {
      expect(isTransientAiFailure(classifyAiError(msg))).toBe(true);
    }
  });
  it("still blocks addresses that point to a private network", () => {
    expect(classifyAiError("Address not allowed: it points to a private network")).toBe("blocked");
  });
  it("classifies HTTP 400 invalid requests and streaming failures explicitly", () => {
    expect(classifyAiError("Provider error 400: invalid parameter temperature")).toBe("invalid_request");
    expect(classifyAiError("Provider stream error: unexpected EOF")).toBe("streaming");
    expect(classifyAiError("Stream ended before its completion signal")).toBe("streaming");
  });
});

import { isKnownProviderHost as knownHost, classifyAiError as classify } from "@/lib/ai-hub-rules";
describe("provider address check fallback", () => {
  it("only official AI provider hosts may skip an unreachable address lookup", () => {
    expect(knownHost("generativelanguage.googleapis.com")).toBe(true);
    expect(knownHost("api.openai.com")).toBe(true);
    expect(knownHost("myres.openai.azure.com")).toBe(true);
    expect(knownHost("evil.example.com")).toBe(false);
    expect(knownHost("api.openai.com.evil.example")).toBe(false);
  });
  it("an unreachable lookup service is a connection problem, not a key problem", () => {
    expect(classify("Address check unavailable: host lookup service unreachable")).toBe("server");
    expect(classify("Provider connection failed: fetch failed")).toBe("server");
  });
});

import { isOwnServerNetworkFailure } from "@/lib/ai-hub-rules";
describe("own-server network failures", () => {
  it("an unreachable address check never pauses a shared provider", () => {
    expect(isOwnServerNetworkFailure("Address check unavailable: host lookup service unreachable")).toBe(true);
    expect(isOwnServerNetworkFailure("Provider connection failed: fetch failed")).toBe(false);
    expect(isOwnServerNetworkFailure("Provider error 500")).toBe(false);
  });
});
