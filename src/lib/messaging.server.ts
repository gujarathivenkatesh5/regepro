// Shared outbound SMS and WhatsApp Cloud API senders (used by OTP login, worker, and automations).
// Fails honestly when credentials are not configured — never pretends a message was delivered.

export function smsConfigured(): boolean {
  return Boolean(process.env["SMS_PROVIDER_WEBHOOK_URL"]?.trim());
}

export function whatsappConfigured(): boolean {
  return Boolean(
    process.env["WHATSAPP_ACCESS_TOKEN"]?.trim() &&
      process.env["WHATSAPP_PHONE_NUMBER_ID"]?.trim(),
  );
}

export function whatsappOtpTemplateName(): string {
  return process.env["WHATSAPP_OTP_TEMPLATE_NAME"]?.trim() || "";
}

export function whatsappOtpTemplateLang(): string {
  return process.env["WHATSAPP_OTP_TEMPLATE_LANG"]?.trim() || "en_US";
}

export async function sendSmsMessage(input: { to: string; text: string; purpose?: string }): Promise<{ ok: true; channel: "sms" }> {
  const webhookUrl = process.env["SMS_PROVIDER_WEBHOOK_URL"]?.trim();
  const apiKey = process.env["SMS_PROVIDER_API_KEY"]?.trim();
  if (!webhookUrl) {
    throw new Error("SMS gateway is not configured on the server. Add SMS_PROVIDER_WEBHOOK_URL (and SMS_PROVIDER_API_KEY if required).");
  }
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({
      to: input.to,
      text: input.text,
      message: input.text,
      purpose: input.purpose ?? "notification",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`SMS provider rejected the message (${res.status})${body ? `: ${body}` : ""}`);
  }
  return { ok: true, channel: "sms" };
}

export async function sendWhatsappMessage(input: {
  to: string;
  text: string;
  otpCode?: string;
}): Promise<{ ok: true; channel: "whatsapp" }> {
  const token = process.env["WHATSAPP_ACCESS_TOKEN"]?.trim();
  const phoneId = process.env["WHATSAPP_PHONE_NUMBER_ID"]?.trim();
  if (!token || !phoneId) {
    throw new Error("WhatsApp Cloud API is not configured on the server. Add WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID.");
  }
  const digits = input.to.replace(/\D/g, "");
  const templateName = input.otpCode ? whatsappOtpTemplateName() : "";

  const payload = templateName
    ? {
        messaging_product: "whatsapp",
        to: digits,
        type: "template",
        template: {
          name: templateName,
          language: { code: whatsappOtpTemplateLang() },
          components: [
            {
              type: "body",
              parameters: [{ type: "text", text: input.otpCode }],
            },
            {
              type: "button",
              sub_type: "url",
              index: "0",
              parameters: [{ type: "text", text: input.otpCode }],
            },
          ],
        },
      }
    : {
        messaging_product: "whatsapp",
        to: digits,
        type: "text",
        text: { body: input.text },
      };

  const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 200);
    throw new Error(`WhatsApp Cloud API rejected the message (${res.status})${body ? `: ${body}` : ""}`);
  }
  return { ok: true, channel: "whatsapp" };
}
