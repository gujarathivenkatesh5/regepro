/** Pure account rules mirror loyalty_account_issue/action; balances are never computed from Wallet passes. */
export const ACCOUNT_TYPES = [
  { id: "points", label: "Points card" }, { id: "prepaid", label: "Prepaid balance" }, { id: "gift", label: "Gift card" },
  { id: "membership", label: "Membership / VIP" }, { id: "cashback", label: "Cashback balance" },
  { id: "rewards", label: "Reward credits" }, { id: "custom", label: "Custom balance" },
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number]["id"];
export const isAccountType = (v: string): v is AccountType => ACCOUNT_TYPES.some((t) => t.id === v);
export function accountState(a: { status: string; expires_at: string | null; program_active?: boolean; frozen_at?: string | null; frozen?: boolean }, now = Date.now()) {
  if (a.status === "revoked") return "revoked";
  if (a.frozen_at || a.frozen) return "frozen";
  if (a.expires_at && new Date(a.expires_at).getTime() <= now) return "expired";
  if (a.program_active === false) return "paused";
  return "active";
}
export function accountDeltaProblem(type: AccountType, balance: number, amount: number, redeem: boolean) {
  if (!Number.isFinite(amount) || amount === 0 || Math.abs(amount) > 1_000_000 || (redeem && amount < 0)) return "Enter a valid nonzero amount up to 1,000,000.";
  if (type === "membership") return "Memberships have tiers, not a spendable balance.";
  if ((type === "points" || type === "rewards") && !Number.isInteger(amount)) return "Use whole points or rewards.";
  const after = Math.round((balance + (redeem ? -amount : amount)) * 100) / 100;
  return after < 0 || after > 1_000_000 ? "The resulting balance must be between 0 and 1,000,000." : null;
}
export type PublicLoyaltyAccount = { code: string; first_name: string; type: AccountType; balance: number; tier: string; expires_at: string | null; status: string; frozen?: boolean; currency?: string; program_active: boolean; program_name: string; description: string; benefits: string; color: string; business_name: string; logo_url: string | null; history: { kind: string; amount: number; at: string }[] };
export type AccountProgram = { source_rules?: import("./loyalty-source").SourceRules | null; id: string; name: string; card_type: AccountType; description: string; reward: string; color: string; active: boolean; account_tiers: string[]; status?: string };
export type LoyaltyAccount = { id: string; code: string; program_id: string; customer_id: string | null; card_type: AccountType; balance: number; tier: string; expires_at: string | null; status: string; frozen_at?: string | null; frozen_scope?: string | null; created_at: string; customer: { name: string; phone: string } | null };
export function accountError(e: unknown) {
  const s = e instanceof Error ? e.message : String(e);
  const messages: Record<string, string> = { loyalty_card_frozen: "This card is on hold. Release the hold first.", invalid_reason: "Give a reason of 3–300 characters.", insufficient_balance: "There isn't enough balance, or the corrected balance is too high.", invalid_amount: "Enter a valid amount; points and rewards use whole numbers.", invalid_tier: "Choose one of this programme's membership tiers.", invalid_expiry: "Choose a future expiry date, or leave it blank.", already_reversed: "That transaction has already been reversed.", not_reversible: "Choose a credit, use or adjustment to reverse.", account_inactive: "This card is cancelled, expired or its programme is paused.", customer_not_found: "Choose an existing customer in this business.", loyalty_points_limit: "This amount exceeds the business points limit.", not_allowed: "Your role cannot perform this operation.", program_inactive: "Choose an active programme.", account_unlinked: "This points card is no longer linked to a customer. Points live on the customer, so issue a new points card to an existing customer.", points_relink: "Points cards can't be moved to another customer; issue a new points card instead." };
  return Object.entries(messages).find(([key]) => s.includes(key))?.[1] ?? "Couldn't complete this operation. Your previous records have been kept.";
}
