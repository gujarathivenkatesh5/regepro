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
  already_joined: "This number already has a card here. Open the link you saved, or ask at the counter to see your card.",
  join_unconfirmed: "We couldn't create a new card with these details. If you've joined before, open the link you saved or ask at the counter.",
  own_card: "You can't add stamps to your own card. Ask a colleague or the owner.",
  invalid_name: "Please enter your name.",
  invalid_phone: "Please enter a valid mobile number.",
  not_signed_in: "Please sign in again.",
  card_in_other_wallet: "This card is already saved in another wallet.",
  loyalty_stamp_cards_disabled: "Stamp cards are switched off for this business by ReviewGeniePro. Existing rewards can still be used.",
  loyalty_program_limit: "You've reached the most stamp card programmes allowed for this business.",
  loyalty_stamps_required_limit: "That's more stamps than ReviewGeniePro allows for one card. Choose a smaller number.",
  loyalty_cooldown_limit: "The waiting time between stamps is shorter than ReviewGeniePro allows. Choose a longer one.",
  loyalty_stamp_action_limit: "That's more stamps at once than allowed for this business.",
  loyalty_points_disabled: "Points are switched off for this business by ReviewGeniePro. Customers can still use points they have.",
  loyalty_points_limit: "That's more points in one go than allowed for this business.",
  loyalty_referral_bonus_limit: "Those bonus stamps are more than ReviewGeniePro allows for Share with a friend. Choose a smaller number.",
  loyalty_card_frozen: "This card is on hold, so stamps and rewards are paused. Release it under Card holders; if ReviewGeniePro placed the hold, contact support.",
  loyalty_referral_monthly_limit: "That's more friends per customer than ReviewGeniePro allows. Choose a smaller number.",
};

/** Platform loyalty-limit errors get a plain message; anything else goes to the screen's usual handler. */
export function limitAwareMessage(e: unknown, fallback: (e: unknown) => string): string {
  const raw = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  return /loyalty_[a-z_]+/.test(raw) ? loyaltyErrorMessage(e) : fallback(e);
}

export function loyaltyErrorMessage(e: unknown): string {
  const raw = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  const key = Object.keys(MESSAGES).find((k) => raw.includes(k));
  return key ? (MESSAGES[key] ?? raw) : "Something went wrong. Please try again.";
}

// ---- Share with a friend (mirrors loyalty_enroll_ref / loyalty_stamp in 0189_customer_wallet_and_card_referrals.sql) ----

export type ReferralDecision = "pending" | "same_number" | "monthly_limit" | "off";

/** What happens when a new card joins with a friend's share code. Bonuses are given later, on the friend's first counter stamp. */
export function referralDecision(o: { enabled: boolean; sameNumber: boolean; recentCount: number; monthlyLimit: number }): ReferralDecision {
  if (!o.enabled) return "off";
  if (o.sameNumber) return "same_number";
  if (o.recentCount >= o.monthlyLimit) return "monthly_limit";
  return "pending";
}

/** A pending referral older than the platform's validity period (default 90 days) expires instead of rewarding. */
export const REFERRAL_EXPIRY_DAYS = 90;
export function referralExpired(createdAt: string, now: number = Date.now(), validDays: number = REFERRAL_EXPIRY_DAYS): boolean {
  return now - new Date(createdAt).getTime() > validDays * 86_400_000;
}

/** Share codes are 4–12 letters/digits; anything else is ignored. */
export function cleanRefCode(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const t = v.trim().toUpperCase();
  return /^[A-Z0-9]{4,12}$/.test(t) ? t : undefined;
}

export function referralJoinUrl(origin: string, programId: string, refCode: string): string {
  return `${origin}/join/${programId}?ref=${encodeURIComponent(refCode)}`;
}

export function referralMessage(o: { businessName: string; programName: string; reward: string; friendBonus: number; url: string }): string {
  const bonus = o.friendBonus > 0 ? ` You get ${o.friendBonus} bonus stamp${o.friendBonus > 1 ? "s" : ""} on your first visit.` : "";
  return `Join ${o.businessName}'s ${o.programName} and earn ${o.reward}.${bonus} ${o.url}`;
}

export const REFERRAL_STATUS_LABEL: Record<string, string> = {
  pending: "Joined — waiting for first visit",
  rewarded: "Rewarded",
  rejected: "Not counted",
  expired: "Expired",
};
export const REFERRAL_REJECT_LABEL: Record<string, string> = {
  same_number: "same mobile number",
  monthly_limit: "monthly limit reached",
  lifetime_limit: "customer's overall limit reached",
  referrals_off: "sharing was switched off",
  owner_declined: "declined by the business",
  owner_reversed: "reward reversed by the business",
};

export type StampGridLayout = {
  columns: number;
  gapPx: number;
  iconClass: string;
  maxCirclePx: number;
};

/**
 * Picks balanced column count, gap, icon size, and max circle width for any stamp card (1–50 stamps).
 */
export function stampGridLayout(count: number): StampGridLayout {
  const n = Math.min(50, Math.max(1, Math.round(count)));
  if (n <= 5) return { columns: n, gapPx: 10, iconClass: "size-5", maxCirclePx: 48 };
  if (n === 6) return { columns: 3, gapPx: 10, iconClass: "size-5", maxCirclePx: 48 };
  if (n === 7 || n === 8) return { columns: 4, gapPx: 10, iconClass: "size-5", maxCirclePx: 48 };
  if (n === 9) return { columns: 3, gapPx: 10, iconClass: "size-5", maxCirclePx: 44 };
  if (n === 10) return { columns: 5, gapPx: 10, iconClass: "size-5", maxCirclePx: 44 };
  if (n === 11 || n === 12) return { columns: 6, gapPx: 8, iconClass: "size-4", maxCirclePx: 40 };
  if (n <= 15) return { columns: 5, gapPx: 8, iconClass: "size-4", maxCirclePx: 40 };
  if (n === 16) return { columns: 4, gapPx: 8, iconClass: "size-4", maxCirclePx: 40 };
  if (n <= 18) return { columns: 6, gapPx: 6, iconClass: "size-3.5", maxCirclePx: 36 };
  if (n <= 20) return { columns: 5, gapPx: 6, iconClass: "size-4", maxCirclePx: 38 };
  if (n <= 30) return { columns: 6, gapPx: 6, iconClass: "size-3.5", maxCirclePx: 34 };
  if (n <= 35) return { columns: 7, gapPx: 6, iconClass: "size-3", maxCirclePx: 30 };
  return { columns: 8, gapPx: 5, iconClass: "size-3", maxCirclePx: 28 };
}

/**
 * Splits `count` stamps into balanced rows so incomplete final rows never leave awkward orphans.
 * Example: 7 -> [4, 3], 13 -> [5, 4, 4], 50 -> [8, 7, 7, 7, 7, 7, 7].
 */
export function stampRowSizes(count: number): number[] {
  const n = Math.min(50, Math.max(1, Math.round(count)));
  const { columns } = stampGridLayout(n);
  const rows = Math.ceil(n / columns);
  const base = Math.floor(n / rows);
  const extra = n % rows;
  return Array.from({ length: rows }, (_, i) => base + (i < extra ? 1 : 0));
}
