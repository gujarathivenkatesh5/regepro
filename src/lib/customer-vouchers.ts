// Personal (customer-specific) voucher rules shown in the app. The database functions customer_voucher_issue / _redeem /
// _reverse / _revoke (drizzle/migrations/0205_customer_vouchers.sql) enforce the same rules — change both together.
// Tests: src/test/customer-vouchers.test.ts. Shared shop vouchers (table `vouchers`) stay as templates.

export type VoucherState = "active" | "scheduled" | "used_up" | "expired" | "revoked";
type V = { status: string; used_count: number; max_uses: number; valid_from: string | null; expires_at: string | null };

export function voucherState(v: V, now: number = Date.now()): VoucherState {
  if (v.status === "revoked") return "revoked";
  if (v.expires_at && new Date(v.expires_at).getTime() <= now) return "expired";
  if (v.used_count >= v.max_uses) return "used_up";
  if (v.valid_from && new Date(v.valid_from).getTime() > now) return "scheduled";
  return "active";
}

export const VOUCHER_STATE_LABEL: Record<VoucherState, string> = {
  active: "Ready to use", scheduled: "Not valid yet", used_up: "Used", expired: "Expired", revoked: "Cancelled",
};

export const usesLeft = (v: { used_count: number; max_uses: number }) => Math.max(0, v.max_uses - v.used_count);

/** Mirrors customer_voucher_redeem: one use at a time; an entered bill below the minimum order is refused. */
export function canRedeem(v: V & { min_order: number }, billAmount = 0, now: number = Date.now()): boolean {
  if (voucherState(v, now) !== "active") return false;
  if (!(billAmount >= 0)) return false;
  return !(v.min_order > 0 && billAmount > 0 && billAmount < v.min_order);
}

/** What the voucher gives, in plain words. */
export function offerText(v: { kind: string; discount_type: string | null; value: number | null; reward: string }, money: (n: number) => string): string {
  if (v.kind === "reward") return v.reward;
  if (v.discount_type === "percent") return `${Number(v.value)}% off`;
  return `${money(Number(v.value ?? 0))} off`;
}

/** Reads a voucher code from a typed code or a scanned /my-voucher/<code> link. */
export function voucherCodeFrom(input: string): string | null {
  const text = input.trim();
  const fromLink = /\/my-voucher\/([A-Za-z0-9]{6,12})(?:[/?#]|$)/.exec(text)?.[1];
  const code = (fromLink ?? text).toUpperCase();
  return /^[A-Z0-9]{6,12}$/.test(code) ? code : null;
}

export const VOUCHER_EVENT_LABEL: Record<string, string> = { issue: "Issued", redeem: "Used", reverse: "Use undone", revoke: "Cancelled" };

const MESSAGES: Record<string, string> = {
  voucher_not_found: "No voucher with that code for this business.",
  voucher_revoked: "This voucher was cancelled.",
  voucher_not_started: "This voucher isn't valid yet.",
  voucher_expired: "This voucher has expired.",
  voucher_used_up: "This voucher has already been used.",
  loyalty_card_frozen: "This voucher is on hold. Release the hold first.",
  voucher_min_order: "The bill is below this voucher's minimum order.",
  already_reversed: "That use was already undone.",
  not_reversible: "Only a use can be undone.",
  invalid_reason: "Please give a short reason (at least 3 characters).",
  invalid_title: "Give the voucher a name.",
  invalid_value: "Enter a valid discount (percent up to 100).",
  invalid_reward: "Describe the reward.",
  invalid_max_uses: "Uses must be between 1 and 100.",
  invalid_expiry: "The expiry date must be in the future.",
  invalid_amount: "Enter a valid bill amount.",
  template_not_found: "That shop voucher wasn't found.",
  template_inactive: "That shop voucher is switched off.",
  invalid_name: "Enter the customer's name.",
  invalid_phone: "Enter a valid mobile number.",
  not_allowed: "You don't have permission to issue vouchers.",
  not_signed_in: "Please sign in again.",
};

export function voucherErrorMessage(e: unknown): string {
  const raw = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  const key = Object.keys(MESSAGES).find((k) => raw.includes(k));
  return key ? (MESSAGES[key] ?? raw) : "Something went wrong. Please try again.";
}
