// Owner control of stamp-card holders and friend referrals. Pure rules mirroring the database functions
// owner_card_freeze / owner_card_update / owner_card_unlink / owner_referral_decide / loyalty_take_back_stamps
// (drizzle/migrations/0231_owner_card_holder_control.sql, 0232_owner_card_wallet_unlink.sql) — change both together.
import { loyaltyErrorMessage, phoneKey } from "@/lib/loyalty-stamps";

export type HoldState = "active" | "owner_hold" | "platform_hold";

/** A hold placed by the business can be lifted by the business; any other hold belongs to ReviewGeniePro. */
export function holdState(card: { frozen_at?: string | null; frozen_scope?: string | null }): HoldState {
  if (!card.frozen_at) return "active";
  return card.frozen_scope === "owner" ? "owner_hold" : "platform_hold";
}

export const HOLD_LABEL: Record<HoldState, string> = { active: "Active", owner_hold: "On hold", platform_hold: "On hold by ReviewGeniePro" };

export type ReferralAction = "reject" | "reopen" | "reverse";

/** What the business may do with a friend referral in each state. Platform-decided rejections stay as they are. */
export function referralActions(status: string, rejectReason: string | null): ReferralAction[] {
  if (status === "pending") return ["reject"];
  if (status === "rewarded") return ["reverse"];
  if (status === "rejected" && rejectReason === "owner_declined") return ["reopen"];
  return [];
}

export const REFERRAL_ACTION_LABEL: Record<ReferralAction, string> = { reject: "Decline", reopen: "Undo decline", reverse: "Reverse reward" };
export const REFERRAL_ACTION_HINT: Record<ReferralAction, string> = {
  reject: "This invite will not earn bonus stamps. You can undo this later.",
  reopen: "The invite counts again: both customers get their bonus on the friend's next stamp at the counter.",
  reverse: "The bonus stamps are taken back from both cards (a ready reward turns back into stamps if needed). History is kept. This can't be undone.",
};

/** Takes back up to `n` bonus stamps; a ready reward is turned back into stamps when the card has too few. Never goes below zero. */
export function takeBack(card: { stamps: number; rewards: number }, n: number, required: number): { stamps: number; rewards: number; taken: number } {
  const req = Math.max(1, required);
  const value = card.rewards * req + card.stamps;
  const taken = Math.min(Math.max(0, n), value);
  const left = value - taken;
  return { stamps: left % req, rewards: Math.floor(left / req), taken };
}

export function reasonProblem(reason: string): string | null {
  const n = reason.trim().length;
  return n < 3 ? "Add a short reason (at least 3 characters)." : n > 300 ? "Keep the reason under 300 characters." : null;
}

export function holderProblem(name: string, phone: string): string | null {
  const n = name.trim().length;
  if (n < 1 || n > 80) return "Enter the customer's name (up to 80 characters).";
  if (!phoneKey(phone) || phone.trim().length > 30) return "Enter a valid mobile number.";
  return null;
}

/** Search text that is safe to place inside a database filter: letters, digits, spaces, + and - only. */
export function searchTerm(q: string): string {
  return q.replace(/[^\p{L}\p{N} +-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

export const CARD_EVENT_LABEL: Record<string, string> = {
  enroll: "Joined", stamp: "Stamps added", reward: "Reward earned", redeem: "Reward used", referral_bonus: "Friend bonus stamps",
  admin_adjust: "Stamps corrected by ReviewGeniePro", admin_reward_adjust: "Rewards corrected by ReviewGeniePro",
  owner_adjust: "Stamps corrected", owner_reward_adjust: "Rewards corrected", owner_edit: "Details corrected",
  freeze: "Put on hold", unfreeze: "Hold released", wallet_unlink: "Removed from customer wallet",
};

const MESSAGES: Record<string, string> = {
  loyalty_platform_hold: "This hold was placed by ReviewGeniePro, so only ReviewGeniePro can release it.",
  loyalty_phone_in_use: "Another card on this stamp card already uses that mobile number.",
  loyalty_nothing_changed: "Nothing was changed.",
  loyalty_referral_not_found: "That referral was not found for this business.",
  loyalty_referral_state: "This referral has changed since the list was loaded. Refresh and try again.",
  wallet_already_frozen: "This card is already on hold.",
  wallet_not_frozen: "This card isn't on hold.",
  wallet_not_linked: "This card isn't saved in a customer wallet.",
  invalid_reason: "Add a short reason (3 to 300 characters).",
  invalid_name: "Enter the customer's name.",
  invalid_phone: "Enter a valid mobile number.",
  loyalty_card_frozen: "One of these cards is on hold. Release the hold first, then try again.",
};

export function cardHolderMessage(e: unknown): string {
  const raw = e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : String(e ?? "");
  const key = Object.keys(MESSAGES).find((k) => raw.includes(k));
  return key ? (MESSAGES[key] ?? raw) : loyaltyErrorMessage(e);
}

export type HolderRow = { name: string; phone: string; code: string; program_id: string; stamps: number; total_stamps: number; rewards_available: number; rewards_redeemed: number; last_stamp_at: string | null; created_at: string; frozen_at?: string | null; frozen_scope?: string | null };

export function holdersCsvRows(cards: readonly HolderRow[], programName: (id: string) => string): (string | number | null)[][] {
  return [
    ["Name", "Mobile", "Card code", "Stamp card", "Stamps now", "Stamps in total", "Rewards ready", "Rewards used", "Status", "Last stamp", "Joined"],
    ...cards.map((c) => [c.name, c.phone, c.code, programName(c.program_id), c.stamps, c.total_stamps, c.rewards_available, c.rewards_redeemed, HOLD_LABEL[holdState(c)], c.last_stamp_at ?? "", c.created_at]),
  ];
}
