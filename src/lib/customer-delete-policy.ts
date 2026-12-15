/** Customer-deletion rules mirrored from the database trigger customers_loyalty_delete_policy (database is authoritative). */
export const DELETE_POLICIES = [
  { id: "RETAIN_LOYALTY_HISTORY", label: "Keep loyalty cards and history (recommended)", short: "Keep loyalty history" },
  { id: "CASCADE_DELETE_ASSOCIATED_ACCOUNTS", label: "Delete the customer's loyalty cards too", short: "Delete cards too" },
  { id: "PREVENT_DELETION_WHILE_ACTIVE", label: "Block deletion while cards are active", short: "Block while active" },
] as const;
export type DeletePolicy = (typeof DELETE_POLICIES)[number]["id"];
export const isDeletePolicy = (v: unknown): v is DeletePolicy => DELETE_POLICIES.some((p) => p.id === v);
export type ActiveLoyaltyItem = { kind: "balance_card" | "stamp_card" | "visit_pack" | "voucher"; code: string; label: string; type: string };
export type DeletePreview = { policy: DeletePolicy; active: ActiveLoyaltyItem[]; linked: number };

export const DELETE_MESSAGES: Record<DeletePolicy, string> = {
  RETAIN_LOYALTY_HISTORY: "Deleting this customer will remove their CRM profile. Associated loyalty cards, card codes, balances, and transaction history will be retained for audit and loyalty management. The loyalty accounts will no longer be linked to this CRM contact.",
  CASCADE_DELETE_ASSOCIATED_ACCOUNTS: "Deleting this customer will permanently remove their associated loyalty accounts, cards, and related records. This action may not be recoverable. Paid visit packs and issued vouchers are kept for your financial records.",
  PREVENT_DELETION_WHILE_ACTIVE: "This customer has active loyalty accounts. Close, revoke, or resolve the active accounts before deleting this CRM contact.",
};

/** Whether the delete button may be pressed; the database re-checks this on delete. */
export function deleteBlocked(p: DeletePreview): boolean {
  return p.policy === "PREVENT_DELETION_WHILE_ACTIVE" && p.active.length > 0;
}
export function deleteMessage(p: DeletePreview): string {
  if (p.policy === "PREVENT_DELETION_WHILE_ACTIVE" && p.active.length === 0) return DELETE_MESSAGES.RETAIN_LOYALTY_HISTORY;
  return DELETE_MESSAGES[p.policy];
}
/** Owners may choose only rules the platform permits; anything else falls back to the platform default. */
export function effectivePolicy(chosen: string | null | undefined, allowed: readonly string[], platformDefault: DeletePolicy): DeletePolicy {
  return chosen && isDeletePolicy(chosen) && allowed.includes(chosen) ? chosen : platformDefault;
}
export const ITEM_LABEL: Record<ActiveLoyaltyItem["kind"], string> = { balance_card: "Balance card", stamp_card: "Stamp card", visit_pack: "Visit pack", voucher: "Voucher" };
export const ITEM_ANCHOR: Record<ActiveLoyaltyItem["kind"], string> = { balance_card: "balance-cards", stamp_card: "stamp-cards", visit_pack: "visit-packs", voucher: "personal-vouchers" };

export function deleteError(e: unknown): string {
  const s = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  if (s.includes("customer_has_active_loyalty")) return DELETE_MESSAGES.PREVENT_DELETION_WHILE_ACTIVE;
  if (s.includes("policy_not_permitted")) return "That deletion rule isn't allowed on this platform.";
  if (s.includes("not_allowed") || s.includes("row-level security")) return "Your role can't delete customers.";
  if (s.includes("foreign key")) return "This customer is still linked to other records, so they weren't deleted.";
  return "The customer couldn't be deleted. Nothing was changed.";
}
