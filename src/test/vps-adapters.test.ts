import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { resolveBuiltinAiConfig, builtinAiConfigured, GatewayError } from "@/lib/ai-builtin.server";
import { razorpayConfigured, razorpayEnv } from "@/lib/razorpay.server";
import { cronSecretConfigured, authenticateCronRequest } from "@/lib/cron-auth.server";
import { emailConfigured } from "@/lib/email.server";
import { validCallback } from "@/lib/social/providers";

const SAVED = { ...process.env };

function resetEnv() {
  for (const k of Object.keys(process.env)) {
    if (!(k in SAVED)) delete process.env[k];
  }
  Object.assign(process.env, SAVED);
  for (const k of [
    "BUILTIN_AI_PROVIDER",
    "BUILTIN_AI_MODEL",
    "BUILTIN_AI_API_KEY",
    "BUILTIN_AI_BASE_URL",
    "OPENAI_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_AI_API_KEY",
    "ANTHROPIC_API_KEY",
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_CONNECTION_KEY_ID",
    "RAZORPAY_CONNECTION_KEY",
    "CRON_SECRET",
    "CRON_SECRET_PREVIOUS",
    "LOVABLE_CRON_SECRET",
    "LOVABLE_CRON_SECRET_PREVIOUS",
    "SMTP_HOST",
    "SMTP_FROM",
    "RESEND_API_KEY",
  ]) {
    delete process.env[k];
  }
}

beforeEach(resetEnv);
afterEach(resetEnv);

describe("self-hosted built-in AI adapter", () => {
  it("reports unconfigured when no provider key is present", () => {
    expect(builtinAiConfigured()).toBe(false);
    expect(resolveBuiltinAiConfig()).toBeNull();
  });

  it("auto-detects OpenAI, Gemini, Anthropic, and custom compatible endpoints", () => {
    process.env["OPENAI_API_KEY"] = "sk-test-123";
    const oai = resolveBuiltinAiConfig("openai/gpt-4o-mini");
    expect(oai?.provider).toBe("openai");
    expect(oai?.model).toBe("gpt-4o-mini");
    expect(builtinAiConfigured()).toBe(true);

    delete process.env["OPENAI_API_KEY"];
    process.env["GEMINI_API_KEY"] = "gem-test-123";
    const gem = resolveBuiltinAiConfig("google/gemini-2.5-flash");
    expect(gem?.provider).toBe("gemini");
    expect(gem?.model).toBe("gemini-2.5-flash");

    delete process.env["GEMINI_API_KEY"];
    process.env["ANTHROPIC_API_KEY"] = "ant-test-123";
    const ant = resolveBuiltinAiConfig("anthropic/claude-3-5-sonnet-latest");
    expect(ant?.provider).toBe("anthropic");
    expect(ant?.model).toBe("claude-3-5-sonnet-latest");

    process.env["BUILTIN_AI_API_KEY"] = "custom-key";
    process.env["BUILTIN_AI_BASE_URL"] = "https://llm.example.com/v1/";
    process.env["BUILTIN_AI_MODEL"] = "llama-3";
    const custom = resolveBuiltinAiConfig();
    expect(custom?.provider).toBe("compatible");
    expect(custom?.baseUrl).toBe("https://llm.example.com/v1");
    expect(custom?.model).toBe("llama-3");
  });

  it("exposes GatewayError metadata cleanly", () => {
    const err = new GatewayError("rate limited", "rate_limited", 429);
    expect(err.httpStatus).toBe(429);
    expect(err.code).toBe("rate_limited");
  });
});

describe("self-hosted direct Razorpay client", () => {
  it("supports direct RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET without Lovable gateway", () => {
    expect(razorpayConfigured()).toBe(false);
    process.env["RAZORPAY_KEY_ID"] = "rzp_live_12345";
    process.env["RAZORPAY_KEY_SECRET"] = "secret_xyz";
    expect(razorpayConfigured()).toBe(true);
    const env = razorpayEnv();
    expect(env.live).toBe(true);
    expect(env.keyId).toBe("rzp_live_12345");
  });
});

describe("self-hosted cron authentication", () => {
  it("rejects missing secret, bad token, and accepts current/previous CRON_SECRET", async () => {
    expect(cronSecretConfigured()).toBe(false);
    const reqNoAuth = new Request("https://reviewgeniepro.app/api/public/jobs/wallet-sync", { method: "POST" });
    expect((await authenticateCronRequest(reqNoAuth))?.status).toBe(500);

    process.env["CRON_SECRET"] = "current-secret-value";
    process.env["CRON_SECRET_PREVIOUS"] = "previous-secret-value";
    expect(cronSecretConfigured()).toBe(true);

    const bad = new Request("https://reviewgeniepro.app/api/public/jobs/wallet-sync", {
      method: "POST",
      headers: { Authorization: "Bearer wrong" },
    });
    expect((await authenticateCronRequest(bad))?.status).toBe(401);

    const okCurr = new Request("https://reviewgeniepro.app/api/public/jobs/wallet-sync", {
      method: "POST",
      headers: { Authorization: "Bearer current-secret-value" },
    });
    expect(await authenticateCronRequest(okCurr)).toBeNull();

    const okPrev = new Request("https://reviewgeniepro.app/api/public/jobs/wallet-sync", {
      method: "POST",
      headers: { Authorization: "Bearer previous-secret-value" },
    });
    expect(await authenticateCronRequest(okPrev)).toBeNull();
  });
});

describe("self-hosted email configuration & OAuth callback domain", () => {
  it("detects SMTP and Resend email configuration", () => {
    expect(emailConfigured()).toBe(false);
    process.env["SMTP_HOST"] = "smtp.example.com";
    process.env["SMTP_FROM"] = "noreply@reviewgeniepro.app";
    expect(emailConfigured()).toBe(true);
  });

  it("accepts reviewgeniepro.app and preserves reviewgeniepro.in OAuth callbacks", () => {
    expect(validCallback("https://reviewgeniepro.app/api/public/oauth/google_profile/return", "google_profile")).toBe(true);
    expect(validCallback("https://www.reviewgeniepro.app/api/public/oauth/google_profile/return", "google_profile")).toBe(true);
    expect(validCallback("https://reviewgeniepro.in/api/public/oauth/google_profile/return", "google_profile")).toBe(true);
    expect(validCallback("https://evil.example.com/api/public/oauth/google_profile/return", "google_profile")).toBe(false);
  });
});
