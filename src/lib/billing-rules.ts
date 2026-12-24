// Plan payment rules (Razorpay). Prices come only from PUBLIC_PLANS; the browser never sends an amount.
// Covered by src/test/billing-rules.test.ts.
import { PUBLIC_PLANS } from "./pricing";

/** Public pricing id -> plan id stored on the business (plan limits use these ids). */
export const PAYABLE_PLANS = { starter: "starter", growth: "growth", professional: "pro" } as const;
export type PayablePlan = keyof typeof PAYABLE_PLANS;
export const PAY_MONTHS = [1, 12] as const;
export type PayMonths = (typeof PAY_MONTHS)[number];

/** Owner's choice: plan prices already include GST. */
export const GST_INCLUDED = true;
export const GST_RATE = 0.18;

export function isPayablePlan(id: string): id is PayablePlan {
  return Object.prototype.hasOwnProperty.call(PAYABLE_PLANS, id);
}

/** Amount to charge in paise. Monthly price × months; GST added only when prices exclude it. */
export function planAmountPaise(plan: PayablePlan, months: PayMonths, gstIncluded = GST_INCLUDED): number {
  const p = PUBLIC_PLANS.find((x) => x.id === plan);
  if (!p || p.price === null || p.price <= 0) throw new Error("This plan can't be paid online");
  const base = p.price * 100 * months;
  return gstIncluded ? base : Math.round(base * (1 + GST_RATE));
}

export type PricedPlan = { monthly_price: number | null; annual_price: number | null; status?: string };
/** Amount in paise from a database plan: monthly price × 1, or the yearly price (12 × monthly when no yearly price is set). */
export function planChargePaise(plan: PricedPlan, months: PayMonths, gstIncluded = GST_INCLUDED): number {
  if (plan.status && plan.status !== "active") throw new Error("This plan can't be paid online");
  const monthly = plan.monthly_price != null && Number(plan.monthly_price) > 0 ? Number(plan.monthly_price) : null;
  const rawAnnual = plan.annual_price != null && Number(plan.annual_price) > 0 ? Number(plan.annual_price) : null;
  const yearly = rawAnnual ?? (monthly != null ? monthly * 12 : null);
  const rupees = months === 12 ? yearly : monthly;
  if (rupees == null || !(rupees > 0)) throw new Error("This plan can't be paid online");
  const base = Math.round(rupees * 100);
  if (base < 100) throw new Error("This plan can't be paid online");
  return gstIncluded ? base : Math.round(base * (1 + GST_RATE));
}

/** Refundable amount left on a payment (paise). */
export function refundableLeft(amountPaise: number, refundedPaise: number): number {
  return Math.max(0, amountPaise - Math.max(0, refundedPaise));
}

export function formatInr(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/** New paid-until date: extends from the current end when it is still in the future. */
export function extendPaidUntil(currentUntil: Date | null, months: number, now = new Date()): Date {
  const start = currentUntil && currentUntil > now ? new Date(currentUntil) : new Date(now);
  const d = new Date(start);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

export type RzpOrder = { status: string; amount: number; amount_paid: number };
/** Proof of payment: Razorpay says the order is paid and the paid amount equals what we stored. */
export function orderIsPaid(order: RzpOrder, storedPaise: number): boolean {
  return order.status === "paid" && order.amount_paid === storedPaise && order.amount === storedPaise;
}

export type RazorpayWebhookDecision = "missing_secret" | "invalid_signature" | "accept";
/** Unsigned Razorpay events are never accepted, including while webhook setup is incomplete. */
export function razorpayWebhookDecision(secret: string | null | undefined, signatureValid: boolean): RazorpayWebhookDecision {
  if (!secret?.trim()) return "missing_secret";
  return signatureValid ? "accept" : "invalid_signature";
}

/** Businesses whose paid period ends within `days` (or already ended), soonest first. */
export function renewalsDue(rows: { id: string; name: string; paid_until: string | null }[], days: number, now = new Date()) {
  return rows
    .filter((r) => r.paid_until)
    .map((r) => ({ id: r.id, name: r.name, daysLeft: Math.ceil((new Date(r.paid_until as string).getTime() - now.getTime()) / 86400_000) }))
    .filter((r) => r.daysLeft <= days)
    .sort((a, b) => a.daysLeft - b.daysLeft);
}

/** Razorpay webhook check: x-razorpay-signature must be the hex HMAC-SHA256 of the raw body with the webhook secret. */
export async function verifyRazorpaySignature(rawBody: string, signature: string, secret: string): Promise<boolean> {
  if (!secret || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
  const expected = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  // Constant-time comparison.
  let diff = 0;
  const given = signature.toLowerCase();
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
