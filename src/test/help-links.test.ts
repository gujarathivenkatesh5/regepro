import { describe, expect, it } from "vitest";
import { resolveHelpLink } from "@/lib/help-links";

describe("SmartConfigHelper help-link resolver", () => {
  it("resolves Google Place ID finder", () => {
    const item = resolveHelpLink("google_places");
    expect(item?.url).toBe("https://developers.google.com/maps/documentation/places/web-service/place-id");
    expect(item?.formatHint).toBe("ChIJ...");
  });

  it("resolves AI provider key URLs dynamically", () => {
    expect(resolveHelpLink("openai")?.url).toBe("https://platform.openai.com/api-keys");
    expect(resolveHelpLink("gemini")?.url).toBe("https://aistudio.google.com/apikey");
    expect(resolveHelpLink("anthropic")?.url).toBe("https://console.anthropic.com/settings/keys");
    expect(resolveHelpLink("groq")?.url).toBe("https://console.groq.com/keys");
    expect(resolveHelpLink("deepseek")?.url).toBe("https://platform.deepseek.com/api_keys");
  });

  it("resolves payment and communication shortcuts", () => {
    expect(resolveHelpLink("razorpay")?.url).toBe("https://dashboard.razorpay.com/app/website-app-settings/api-keys");
    expect(resolveHelpLink("whatsapp")?.url).toBe("https://developers.facebook.com/docs/whatsapp/cloud-api/");
  });

  it("applies active database overrides when provided", () => {
    const item = resolveHelpLink("openai", [
      { key: "ai-openai", provider_slug: "openai", label: "OpenAI Keys Console", url: "https://platform.openai.com/organization/api-keys", active: true },
    ]);
    expect(item?.url).toBe("https://platform.openai.com/organization/api-keys");
    expect(item?.label).toBe("OpenAI Keys Console");
  });
});