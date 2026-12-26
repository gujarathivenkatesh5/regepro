/**
 * Customer Wallet Management rules (Master Admin & Business Owners). Mirrors admin_wallet_*,
 * wallet_set_hold, and admin_or_owner_wallet_delete in SQL migrations 0194 and 29.
 * Tests: src/test/wallet-admin.test.ts.
 */

export type WalletKind = "card" | "pack" | "voucher" | "account" | "spin" | "challenge" | "gift";

export const WALLET_KIND_LABEL: Record<WalletKind, string> = {
  card: "Stamp card",
  pack: "Visit pack",
  voucher: "Personal voucher",
  account: "Balance / Membership",
  spin: "Spin-to-Win",
  challenge: "Streak challenge",
  gift: "Gift / Prize",
};

/** What each card history entry is called, for owners, admins and customers. Admin reasons are never sent to customers. */
export const CARD_EVENT_LABEL: Record<string, string> = {
  enroll: "Joined",
  stamp: "Stamp",
  reward: "Reward earned",
  redeem: "Reward used",
  referral_bonus: "Friend bonus",
  owner_adjust: "Stamps corrected by the business",
  owner_reward_adjust: "Rewards corrected by the business",
  owner_edit: "Details edited",
  admin_adjust: "Corrected by support",
  admin_reward_adjust: "Rewards corrected by support",
  freeze: "Put on hold",
  unfreeze: "Activated (hold released)",
  wallet_unlink: "Removed from wallet",
  sell: "Sold",
  issue: "Issued",
  credit: "Loaded / credited",
  adjust: "Adjusted",
  reverse: "Reversed",
  refund: "Refunded",
  revoke: "Cancelled / deactivated",
  restore: "Restored / activated",
  details: "Details updated",
  edit: "Details updated",
  unlink: "Customer unlinked",
};

export const ADJUST_LIMITS = { maxStamps: 50, maxRewards: 10, masterMaxStamps: 10000, masterMaxRewards: 1000, minReason: 5, maxReason: 300 } as const;

export function reasonProblem(reason: string): string | null {
  const r = reason.trim();
  if (r.length < ADJUST_LIMITS.minReason) return `Write a reason of at least ${ADJUST_LIMITS.minReason} characters.`;
  if (r.length > ADJUST_LIMITS.maxReason) return `Keep the reason under ${ADJUST_LIMITS.maxReason} characters.`;
  return null;
}

export type CardBalance = { stamps: number; rewardsAvailable: number; stampsRequired: number };
export type AdjustResult = { ok: true; stamps: number; rewardsAvailable: number; rewardsFromStamps: number } | { ok: false; problem: string };

/** Result of a stamp/reward correction: stamps reaching the goal turn into rewards (as at the counter); nothing may go below zero. */
export function applyAdjustment(card: CardBalance, stampDelta: number, rewardDelta: number, isMaster = false): AdjustResult {
  const maxStamps = isMaster ? ADJUST_LIMITS.masterMaxStamps : ADJUST_LIMITS.maxStamps;
  const maxRewards = isMaster ? ADJUST_LIMITS.masterMaxRewards : ADJUST_LIMITS.maxRewards;
  if (!Number.isInteger(stampDelta) || !Number.isInteger(rewardDelta)) return { ok: false, problem: "Use whole numbers." };
  if (stampDelta === 0 && rewardDelta === 0) return { ok: false, problem: "Change stamps or rewards by at least 1." };
  if (Math.abs(stampDelta) > maxStamps) return { ok: false, problem: `Change stamps by at most ${maxStamps} at a time.` };
  if (Math.abs(rewardDelta) > maxRewards) return { ok: false, problem: `Change rewards by at most ${maxRewards} at a time.` };
  const stamps = card.stamps + stampDelta;
  if (stamps < 0) return { ok: false, problem: "The card doesn't have that many stamps to remove." };
  if (card.rewardsAvailable + rewardDelta < 0) return { ok: false, problem: "The card doesn't have that many rewards to remove." };
  const required = Math.max(1, card.stampsRequired);
  const gained = Math.floor(stamps / required);
  return { ok: true, stamps: stamps % required, rewardsAvailable: card.rewardsAvailable + rewardDelta + gained, rewardsFromStamps: gained };
}

const WALLET_MESSAGES: Record<string, string> = {
  wallet_reason_required: "Write a reason of at least 5 characters.",
  invalid_reason: "Write a reason of at least 3 characters.",
  wallet_adjust_range: "That change exceeds the allowed limit.",
  wallet_adjust_negative: "That would take the card below zero.",
  wallet_already_frozen: "This wallet item is already on hold.",
  wallet_not_frozen: "This wallet item isn't on hold.",
  wallet_not_linked: "This card isn't in a customer wallet.",
  wallet_item_not_found: "That wallet item no longer exists.",
  card_not_found: "That card no longer exists.",
  loyalty_platform_hold: "This hold was placed by Master Admin, so only Master Admin can release it.",
  loyalty_phone_in_use: "Another card in this programme already uses that mobile number.",
  loyalty_card_frozen: "This wallet item is on hold. Activate it first.",
  "Not allowed": "You don't have permission for this wallet action.",
};

export function walletAdminMessage(e: unknown): string {
  const raw = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  const key = Object.keys(WALLET_MESSAGES).find((k) => raw.includes(k));
  return key ? (WALLET_MESSAGES[key] ?? raw) : raw && raw.length < 180 ? raw : "Something went wrong. Please try again.";
}

/** Shows only the last four digits of a phone number. */
export function maskPhone(phone: string | null | undefined): string {
  const d = String(phone ?? "").replace(/\D/g, "");
  return d.length < 4 ? "" : `••••••${d.slice(-4)}`;
}
