// Loyalty staff rights. The database decides (loyalty_can + each loyalty function and read policy);
// these pure versions only choose which buttons a screen shows. Change both together (tests: src/test/loyalty-access.test.ts).
import { can, type PermissionSet } from "./people-rules";

export const LOYALTY_RIGHTS = ["view", "enrol", "earn", "redeem", "sell", "correct", "referrals"] as const;
export type LoyaltyRight = (typeof LOYALTY_RIGHTS)[number] | "manage";
export const LOYALTY_KEYS = ["loyalty.manage", ...LOYALTY_RIGHTS.map((r) => `loyalty.${r}` as const)] as const;

export type LoyaltyAccess = { manage: boolean; read: boolean; enrol: boolean; earn: boolean; redeem: boolean; sell: boolean; correct: boolean; referrals: boolean };

/** Full loyalty management includes every right; any single right lets the person read cards and history. */
export function loyaltyAccess(set: PermissionSet): LoyaltyAccess {
  const manage = can(set, "loyalty.manage");
  const one = (r: (typeof LOYALTY_RIGHTS)[number]) => manage || can(set, `loyalty.${r}`);
  return { manage, read: LOYALTY_KEYS.some((k) => can(set, k)), enrol: one("enrol"), earn: one("earn"), redeem: one("redeem"), sell: one("sell"), correct: one("correct"), referrals: one("referrals") };
}

/** Right needed for an action on a balance or membership card (same CASE as loyalty_account_action). */
export function accountActionRight(kind: string, cardType: string): LoyaltyRight {
  if (kind === "credit") return cardType === "prepaid" || cardType === "gift" ? "sell" : "earn";
  if (kind === "redeem") return "redeem";
  if (kind === "adjust" || kind === "reverse") return "correct";
  return "manage";
}

/** Right needed for a rule-based action (same CASE as loyalty_source_action). */
export function sourceActionRight(action: string): LoyaltyRight {
  return action === "purchase" ? "earn" : action === "top_up" ? "sell" : action === "reward" ? "redeem" : "manage";
}

export function allows(access: LoyaltyAccess, right: LoyaltyRight): boolean {
  return right === "view" ? access.read : access[right];
}
