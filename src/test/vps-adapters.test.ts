import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import nodemailer from "nodemailer";
import { resolveBuiltinAiConfig, builtinAiConfigured, GatewayError } from "@/lib/ai-builtin.server";
import { razorpayConfigured, razorpayEnv } from "@/lib/razorpay.server";
import { cronSecretConfigured, authenticateCronRequest } from "@/lib/cron-auth.server";
import {
  activeEmailProvider,
  configuredEmailProviders,
  emailConfigured,
  fallbackEmailProvider,
  sendEmail,
  smtpConfigured,
} from "@/lib/email.server";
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
    "SMTP_PORT",
    "SMTP_SECURE",
    "SMTP_USER",
    "SMTP_PASS",
    "SMTP_FROM",
    "EMAIL_FROM",
    "EMAIL_PROVIDER_ORDER",
    "RESEND_API_KEY",
    "RESEND_FROM",
    "DATABASE_URL",
  ]) {
    delete process.env[k];
  }
  vi.restoreAllMocks();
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

    // Template default BUILTIN_AI_PROVIDER=openai must not hide a configured GEMINI_API_KEY
    delete process.env["BUILTIN_AI_API_KEY"];
    delete process.env["BUILTIN_AI_BASE_URL"];
    delete process.env["BUILTIN_AI_MODEL"];
    delete process.env["OPENAI_API_KEY"];
    process.env["BUILTIN_AI_PROVIDER"] = "openai";
    process.env["GEMINI_API_KEY"] = "gem-fallback-123";
    const fallbackGem = resolveBuiltinAiConfig("openai/gpt-6-astra");
    expect(fallbackGem?.provider).toBe("gemini");
    expect(fallbackGem?.model).toBe("gemini-2.5-flash");

    // Legacy placeholder maps to active Anthropic Haiku 4.5 (not retired claude-3-5-sonnet-latest)
    delete process.env["GEMINI_API_KEY"];
    process.env["ANTHROPIC_API_KEY"] = "ant-fallback-123";
    const fallbackAnt = resolveBuiltinAiConfig("openai/gpt-6-astra");
    expect(fallbackAnt?.provider).toBe("anthropic");
    expect(fallbackAnt?.model).toBe("claude-haiku-4-5");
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
    const reqNoAuth = new Request("https://reviewgeniepro.in/api/public/jobs/wallet-sync", { method: "POST" });
    expect((await authenticateCronRequest(reqNoAuth))?.status).toBe(500);

    process.env["CRON_SECRET"] = "current-secret-value";
    process.env["CRON_SECRET_PREVIOUS"] = "previous-secret-value";
    expect(cronSecretConfigured()).toBe(true);

    const bad = new Request("https://reviewgeniepro.in/api/public/jobs/wallet-sync", {
      method: "POST",
      headers: { Authorization: "Bearer wrong" },
    });
    expect((await authenticateCronRequest(bad))?.status).toBe(401);

    const okCurr = new Request("https://reviewgeniepro.in/api/public/jobs/wallet-sync", {
      method: "POST",
      headers: { Authorization: "Bearer current-secret-value" },
    });
    expect(await authenticateCronRequest(okCurr)).toBeNull();

    const okPrev = new Request("https://reviewgeniepro.in/api/public/jobs/wallet-sync", {
      method: "POST",
      headers: { Authorization: "Bearer previous-secret-value" },
    });
    expect(await authenticateCronRequest(okPrev)).toBeNull();
  });
});

describe("self-hosted email configuration & OAuth callback domain", () => {
  it("detects SMTP and Resend email configuration and requires sender for SMTP", () => {
    expect(emailConfigured()).toBe(false);
    expect(activeEmailProvider()).toBe("none");
    expect(fallbackEmailProvider()).toBe("none");

    process.env["SMTP_HOST"] = "smtp.example.com";
    expect(smtpConfigured()).toBe(false);
    expect(emailConfigured()).toBe(false);

    process.env["SMTP_FROM"] = "noreply@reviewgeniepro.in";
    expect(smtpConfigured()).toBe(true);
    expect(emailConfigured()).toBe(true);
    expect(activeEmailProvider()).toBe("smtp");
    expect(fallbackEmailProvider()).toBe("none");

    process.env["RESEND_API_KEY"] = "re_test_key";
    expect(configuredEmailProviders()).toEqual(["smtp", "resend"]);
    expect(fallbackEmailProvider()).toBe("resend");

    process.env["EMAIL_PROVIDER_ORDER"] = "resend,smtp";
    expect(configuredEmailProviders()).toEqual(["resend", "smtp"]);
    expect(activeEmailProvider()).toBe("resend");
    expect(fallbackEmailProvider()).toBe("smtp");
  });

  it("automatically falls back from SMTP to Resend when primary SMTP fails", async () => {
    process.env["SMTP_HOST"] = "smtp.hostinger.com";
    process.env["SMTP_FROM"] = "hello@reviewgeniepro.in";
    process.env["RESEND_API_KEY"] = "re_fallback_key";
    process.env["RESEND_FROM"] = "hello@reviewgeniepro.in";

    const sendMail = vi.fn().mockRejectedValue(new Error("SMTP timeout"));
    vi.spyOn(nodemailer, "createTransport").mockReturnValue({
      sendMail,
    } as unknown as ReturnType<typeof nodemailer.createTransport>);

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ id: "re_msg_123" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const res = await sendEmail({
      to: "user@example.com",
      subject: "Test failover",
      html: "<p>Hello</p>",
      text: "Hello",
      template: "test",
    });

    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(res).toMatchObject({
      ok: true,
      provider: "resend",
      messageId: "re_msg_123",
      fallbackUsed: true,
    });
    expect(res.primaryError).toContain("SMTP timeout");
  });

  it("reports combined failure when both SMTP and Resend fail", async () => {
    process.env["SMTP_HOST"] = "smtp.hostinger.com";
    process.env["SMTP_FROM"] = "hello@reviewgeniepro.in";
    process.env["RESEND_API_KEY"] = "re_fallback_key";

    vi.spyOn(nodemailer, "createTransport").mockReturnValue({
      sendMail: vi.fn().mockRejectedValue(new Error("SMTP 535 auth failed")),
    } as unknown as ReturnType<typeof nodemailer.createTransport>);

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("invalid api key", { status: 401 }),
    );

    await expect(
      sendEmail({
        to: "user@example.com",
        subject: "Test both fail",
        html: "<p>Hello</p>",
      }),
    ).rejects.toThrow(/All email providers failed.*smtp: SMTP 535 auth failed.*resend: Resend delivery failed \(401\)/);
  });

  it("throws a clear error when SMTP_HOST is set without SMTP_FROM", async () => {
    process.env["SMTP_HOST"] = "smtp.hostinger.com";
    await expect(
      sendEmail({
        to: "user@example.com",
        subject: "Incomplete SMTP",
        html: "<p>Hello</p>",
      }),
    ).rejects.toThrow(/SMTP_HOST is set without SMTP_FROM/);
  });

  it("accepts reviewgeniepro.in OAuth callbacks and rejects reviewgeniepro.app", () => {
    expect(validCallback("https://reviewgeniepro.in/api/public/oauth/google_profile/return", "google_profile")).toBe(true);
    expect(validCallback("https://www.reviewgeniepro.in/api/public/oauth/google_profile/return", "google_profile")).toBe(true);
    expect(validCallback("https://reviewgeniepro.app/api/public/oauth/google_profile/return", "google_profile")).toBe(false);
    expect(validCallback("https://www.reviewgeniepro.app/api/public/oauth/google_profile/return", "google_profile")).toBe(false);
    expect(validCallback("https://evil.example.com/api/public/oauth/google_profile/return", "google_profile")).toBe(false);
  });
});
