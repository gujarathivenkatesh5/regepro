// Visit pack rules shown in the app. The database functions visit_pack_sell / _redeem / _reverse / _refund
// (drizzle/migrations/0199_visit_packs.sql) enforce the same rules — change both together. Tests: src/test/visit-packs.test.ts.

export type PackState = "active" | "used_up" | "expired" | "refunded";

export function packState(p: { status: string; visits_total: number; visits_used: number; expires_at: string | null }, now: number = Date.now()): PackState {
  if (p.status === "refunded") return "refunded";
  if (p.expires_at && new Date(p.expires_at).getTime() <= now) return "expired";
  if (p.visits_used >= p.visits_total) return "used_up";
  return "active";
}

export const PACK_STATE_LABEL: Record<PackState, string> = { active: "Active", used_up: "All visits used", expired: "Expired", refunded: "Refunded" };

export const remainingVisits = (p: { visits_total: number; visits_used: number }) => Math.max(0, p.visits_total - p.visits_used);

/** Whether `count` visits can be used now (mirrors visit_pack_redeem). */
export function canUseVisits(p: { status: string; visits_total: number; visits_used: number; expires_at: string | null }, count: number, now: number = Date.now()): boolean {
  return packState(p, now) === "active" && Number.isInteger(count) && count >= 1 && count <= 20 && count <= remainingVisits(p);
}

/** Reads a pack code from a typed code or a scanned /visit-pack/<code> link. */
export function packCodeFrom(input: string): string | null {
  const text = input.trim();
  const fromLink = /\/visit-pack\/([A-Za-z0-9]{6,12})(?:[/?#]|$)/.exec(text)?.[1];
  const code = (fromLink ?? text).toUpperCase();
  return /^[A-Z0-9]{6,12}$/.test(code) ? code : null;
}

export const PACK_EVENT_LABEL: Record<string, string> = { sell: "Sold", redeem: "Visit used", reverse: "Visit undone", refund: "Refunded" };

const MESSAGES: Record<string, string> = {
  pack_not_found: "No visit pack with that code for this business.",
  pack_expired: "This pack has expired.",
  pack_refunded: "This pack was refunded and can't be used.",
  pack_not_enough_visits: "Not enough visits left in this pack.",
  loyalty_card_frozen: "This pack is on hold. Release the hold first.",
  invalid_visits: "Use between 1 and 20 visits at a time.",
  already_reversed: "That visit was already undone.",
  not_reversible: "Only a used visit can be undone.",
  invalid_reason: "Please give a short reason (at least 3 characters).",
  invalid_refund_amount: "The refund can't be more than the price paid.",
  invalid_price: "Enter a valid price.",
  program_inactive: "This visit pack is paused. Turn it back on to sell it.",
  program_unavailable: "This visit pack isn't available.",
  invalid_name: "Enter the customer's name.",
  invalid_phone: "Enter a valid mobile number.",
  not_signed_in: "Please sign in again.",
};

export function packErrorMessage(e: unknown): string {
  const raw = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  const key = Object.keys(MESSAGES).find((k) => raw.includes(k));
  return key ? (MESSAGES[key] ?? raw) : "Something went wrong. Please try again.";
}
