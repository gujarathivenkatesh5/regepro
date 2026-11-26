import { describe, expect, it } from "vitest";
import { validateWebhookUrl } from "@/lib/webhook-rules";

describe("webhook destinations", () => {
  it("accepts only public HTTPS hosts without fragments", () => {
    expect(validateWebhookUrl("https://hooks.example.com/events").ok).toBe(true);
    expect(validateWebhookUrl("http://hooks.example.com/events").ok).toBe(false);
    expect(validateWebhookUrl("https://127.0.0.1/hook").ok).toBe(false);
    expect(validateWebhookUrl("https://hooks.example.com/events#secret").ok).toBe(false);
  });
});