/**
 * Customer Wallet Management rules (Master Admin). Mirrors admin_wallet_adjust / admin_wallet_freeze
 * in drizzle/migrations/0194_customer_wallet_management.sql. Tests: src/test/wallet-admin.test.ts.
 */

/** What each card history entry is called, for owners, admins and customers. Admin reasons are never sent to customers. */
export const CARD_EVENT_LABEL: Record<string, string> = {
  enroll: "Joined",
  stamp: "Stamp",
  reward: "Reward earned",
  redeem: "Reward used",
  referral_bonus: "Friend bonus",
  owner_adjust: "Stamps corrected by the business",
  owner_reward_adjust: "Rewards corrected by the business",
  admin_adjust: "Stamps corrected by support",
  admin_reward_adjust: "Rewards corrected by support",
  freeze: "Card put on hold",
  unfreeze: "Hold released",
  wallet_unlink: "Removed from wallet",
};

export const ADJUST_LIMITS = { maxStamps: 50, maxRewards: 10, minReason: 5, maxReason: 300 } as const;

export function reasonProblem(reason: string): string | null {
  const r = reason.trim();
  if (r.length < ADJUST_LIMITS.minReason) return `Write a reason of at least ${ADJUST_LIMITS.minReason} characters.`;
  if (r.length > ADJUST_LIMITS.maxReason) return `Keep the reason under ${ADJUST_LIMITS.maxReason} characters.`;
  return null;
}

export type CardBalance = { stamps: number; rewardsAvailable: number; stampsRequired: number };
export type AdjustResult = { ok: true; stamps: number; rewardsAvailable: number; rewardsFromStamps: number } | { ok: false; problem: string };

/** Result of a stamp/reward correction: stamps reaching the goal turn into rewards (as at the counter); nothing may go below zero. */
export function applyAdjustment(card: CardBalance, stampDelta: number, rewardDelta: number): AdjustResult {
  if (!Number.isInteger(stampDelta) || !Number.isInteger(rewardDelta)) return { ok: false, problem: "Use whole numbers." };
  if (stampDelta === 0 && rewardDelta === 0) return { ok: false, problem: "Change stamps or rewards by at least 1." };
  if (Math.abs(stampDelta) > ADJUST_LIMITS.maxStamps) return { ok: false, problem: `Change stamps by at most ${ADJUST_LIMITS.maxStamps} at a time.` };
  if (Math.abs(rewardDelta) > ADJUST_LIMITS.maxRewards) return { ok: false, problem: `Change rewards by at most ${ADJUST_LIMITS.maxRewards} at a time.` };
  const stamps = card.stamps + stampDelta;
  if (stamps < 0) return { ok: false, problem: "The card doesn't have that many stamps to remove." };
  if (card.rewardsAvailable + rewardDelta < 0) return { ok: false, problem: "The card doesn't have that many rewards to remove." };
  const required = Math.max(1, card.stampsRequired);
  const gained = Math.floor(stamps / required);
  return { ok: true, stamps: stamps % required, rewardsAvailable: card.rewardsAvailable + rewardDelta + gained, rewardsFromStamps: gained };
}

const WALLET_MESSAGES: Record<string, string> = {
  wallet_reason_required: "Write a reason of at least 5 characters.",
  wallet_adjust_range: "Change stamps by up to 50 and rewards by up to 10, and at least one of them.",
  wallet_adjust_negative: "That would take the card below zero.",
  wallet_already_frozen: "This card is already on hold.",
  wallet_not_frozen: "This card isn't on hold.",
  wallet_not_linked: "This card isn't in a customer wallet.",
  card_not_found: "That card no longer exists.",
  "Not allowed": "Your admin role can't do this.",
};

export function walletAdminMessage(e: unknown): string {
  const raw = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  const key = Object.keys(WALLET_MESSAGES).find((k) => raw.includes(k));
  return key ? (WALLET_MESSAGES[key] ?? raw) : "Something went wrong. Please try again.";
}

/** Shows only the last four digits of a phone number. */
export function maskPhone(phone: string | null | undefined): string {
  const d = String(phone ?? "").replace(/\D/g, "");
  return d.length < 4 ? "" : `••••••${d.slice(-4)}`;
}
