import { safeEndpoint } from "./ai-hub-rules";

export const WEBHOOK_EVENT_IDS = [
  "lead_created", "review_received", "ticket_created", "appointment_booked", "shop_order_placed", "expense_submitted",
  "customer_created", "leave_requested", "low_stock", "invoice_overdue",
] as const;
export type WebhookEventId = (typeof WEBHOOK_EVENT_IDS)[number];

export function validateWebhookUrl(value: string): { ok: true; url: URL } | { ok: false; reason: string } {
  const result = safeEndpoint(value.trim());
  if (!result.ok) return result;
  if (result.url.protocol !== "https:" || (result.url.port && result.url.port !== "443")) return { ok: false, reason: "Webhook addresses must use https on the standard port" };
  if (result.url.hash) return { ok: false, reason: "Remove the fragment from the webhook address" };
  return result;
}