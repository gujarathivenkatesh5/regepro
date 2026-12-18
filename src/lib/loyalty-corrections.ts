/** Owner correction checks mirror owner_correct_stamp / owner_correct_points; DB authorization remains authoritative. */
import { applyAdjustment } from "./wallet-admin";
export { applyAdjustment };
export function correctionReasonProblem(reason: string) {
  const r = reason.trim();
  return r.length < 3 || r.length > 300 ? "Give a reason of 3–300 characters." : null;
}
export function pointsCorrectionProblem(balance: number, delta: number, limit: number) {
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > limit) return `Use whole points, up to ${limit} at a time.`;
  return balance + delta < 0 ? "That would take the points balance below zero." : null;
}
export function correctionMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes("invalid_reason")) return "Give a reason of 3–300 characters.";
  if (raw.includes("wallet_adjust_negative")) return "That would take the balance below zero.";
  if (raw.includes("loyalty_card_frozen")) return "This card is on hold. Release the hold under Card holders first; a hold placed by ReviewGeniePro needs support.";
  if (raw.includes("wallet_adjust_range")) return "Change up to 50 stamps or 10 rewards, and at least one of them.";
  if (raw.includes("loyalty_points_limit")) return "This correction exceeds the permitted points per entry.";
  if (raw.includes("loyalty_points_disabled")) return "Points are switched off for this business.";
  return "Couldn't save the correction. Check your access and try again with the same request.";
}
