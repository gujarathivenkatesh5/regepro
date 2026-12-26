import { describe, expect, it } from "vitest";
import { destinationFor } from "@/lib/smart-connect";
import { smsConfigured, whatsappConfigured } from "@/lib/messaging.server";

describe("Smart Connect destination attribution", () => {
  const base = {
    state: "active" as const,
    business_id: "BIZ1234567",
    landing_slug: "summer-offer",
    staff_code: "STF001",
    custom_url: "https://example.com/menu",
  };

  it("appends ?src=sc-<code> to review, card, landing, appreciation, and offer destinations", () => {
    expect(destinationFor("AB12CD", { ...base, destination_kind: "review" })).toBe(
      "/r/BIZ1234567?src=sc-ab12cd",
    );
    expect(destinationFor("AB12CD", { ...base, destination_kind: "card" })).toBe(
      "/card/BIZ1234567?src=sc-ab12cd",
    );
    expect(destinationFor("AB12CD", { ...base, destination_kind: "landing" })).toBe(
      "/p/BIZ1234567/summer-offer?src=sc-ab12cd",
    );
    expect(destinationFor("AB12CD", { ...base, destination_kind: "appreciation" })).toBe(
      "/appreciate/STF001?src=sc-ab12cd",
    );
    expect(destinationFor("AB12CD", { ...base, destination_kind: "offer" })).toBe(
      "/offer/summer-offer?src=sc-ab12cd",
    );
    expect(destinationFor("AB12CD", { ...base, destination_kind: "custom" })).toBe(
      "https://example.com/menu",
    );
  });
});

describe("Messaging provider configuration honesty", () => {
  it("reports false when SMS/WhatsApp credentials are unset", () => {
    const prevSms = process.env["SMS_PROVIDER_WEBHOOK_URL"];
    const prevWaToken = process.env["WHATSAPP_ACCESS_TOKEN"];
    const prevWaPhone = process.env["WHATSAPP_PHONE_NUMBER_ID"];
    delete process.env["SMS_PROVIDER_WEBHOOK_URL"];
    delete process.env["WHATSAPP_ACCESS_TOKEN"];
    delete process.env["WHATSAPP_PHONE_NUMBER_ID"];
    try {
      expect(smsConfigured()).toBe(false);
      expect(whatsappConfigured()).toBe(false);
    } finally {
      if (prevSms !== undefined) process.env["SMS_PROVIDER_WEBHOOK_URL"] = prevSms;
      if (prevWaToken !== undefined) process.env["WHATSAPP_ACCESS_TOKEN"] = prevWaToken;
      if (prevWaPhone !== undefined) process.env["WHATSAPP_PHONE_NUMBER_ID"] = prevWaPhone;
    }
  });
});
