// Pure rules for digital stamp cards. The database functions loyalty_stamp / loyalty_redeem / loyalty_enroll
// (drizzle/migrations/0183_loyalty_stamp_cards.sql) apply the same maths — change both together.

export type StampResult = { stamps: number; gained: number };

/** Adds stamps to a card: every full set of `required` stamps becomes one reward and the card starts again. */
export function stampResult(stamps: number, count: number, required: number): StampResult {
  const total = Math.max(0, stamps) + Math.max(0, count);
  return { stamps: total % required, gained: Math.floor(total / required) };
}

/** Whole minutes a counter must still wait before the card can be stamped again (0 = can stamp now). */
export function cooldownMinutesLeft(lastStampAt: string | null, cooldownMinutes: number, now: number = Date.now()): number {
  if (!lastStampAt || cooldownMinutes <= 0) return 0;
  const readyAt = new Date(lastStampAt).getTime() + cooldownMinutes * 60_000;
  return readyAt > now ? Math.ceil((readyAt - now) / 60_000) : 0;
}

/** Same customer = same last 10 digits of the mobile number. Null when the number is too short or too long. */
export function phoneKey(phone: string): string | null {
  const digits = phone.replace(/\D/g, "");
  return digits.length < 10 || digits.length > 15 ? null : digits.slice(-10);
}

/** Reads a card code from what the counter typed or scanned: the bare code or the card's link. */
export function cardCodeFrom(input: string): string | null {
  const text = input.trim();
  const fromLink = /\/stamp-card\/([A-Za-z0-9]{6,12})(?:[/?#]|$)/.exec(text)?.[1];
  const code = (fromLink ?? text).toUpperCase();
  return /^[A-Z0-9]{6,12}$/.test(code) ? code : null;
}

const MESSAGES: Record<string, string> = {
  too_soon: "This card was stamped a moment ago. Please wait before stamping again.",
  card_not_found: "No card with that code for this business.",
  program_inactive: "This stamp card programme is switched off.",
  no_reward: "This card has no reward ready yet.",
  invalid_count: "Add between 1 and 10 stamps at a time.",
  program_unavailable: "This stamp card isn't open right now.",
  invalid_name: "Please enter your name.",
  invalid_phone: "Please enter a valid mobile number.",
  not_signed_in: "Please sign in again.",
};

export function loyaltyErrorMessage(e: unknown): string {
  const raw = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  const key = Object.keys(MESSAGES).find((k) => raw.includes(k));
  return key ? (MESSAGES[key] ?? raw) : "Something went wrong. Please try again.";
}
