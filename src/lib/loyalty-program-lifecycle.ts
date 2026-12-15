/** Programme lifecycle mirrored from loyalty_program_delete / loyalty_program_set_status (database is authoritative). */
export type ProgramDeps = { status: string; stamp_cards: number; balance_cards: number; visit_packs: number; referrals: number };
export const ARCHIVE_MESSAGE = "This loyalty program has existing customer accounts. It will be archived instead of permanently deleted to protect customer cards, balances, and transaction history.";
export const depsTotal = (d: ProgramDeps) => d.stamp_cards + d.balance_cards + d.visit_packs + d.referrals;
/** Delete archives whenever any customer record depends on the programme. */
export const deleteOutcome = (d: ProgramDeps): "archive" | "delete" => (depsTotal(d) > 0 ? "archive" : "delete");
export function depsSummary(d: ProgramDeps): string {
  const parts = [[d.stamp_cards, "stamp card"], [d.balance_cards, "balance card"], [d.visit_packs, "visit pack"], [d.referrals, "referral"]] as const;
  return parts.filter(([n]) => n > 0).map(([n, l]) => `${n} ${l}${n === 1 ? "" : "s"}`).join(", ");
}
export function programError(e: unknown): string {
  const s = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  if (s.includes("not_allowed")) return "Your role can't change this programme.";
  if (s.includes("program_archived")) return "Restore this programme before switching it on.";
  if (s.includes("foreign key")) return "Customers still use this programme, so it was archived instead of deleted.";
  return "Couldn't update the programme. Nothing was changed.";
}
