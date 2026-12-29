import { z } from "zod";

// StampPass CardType.php and Money.php, mirrored by loyalty_source_credit and the rules trigger.
const reward = z.object({ title: z.string().trim().min(1).max(60), points: z.number().int().min(1).max(1_000_000) }).strict();
export const pointsSourceRules = z.object({ points_per_unit: z.number().int().min(1).max(1000), rewards: z.array(reward).min(1).max(12) }).strict().refine(r => new Set(r.rewards.map(v => v.points)).size === r.rewards.length, "Rewards must have different point costs.");
export const prepaidSourceRules = z.object({ min_top_up_minor: z.number().int().min(1).max(100_000_000), bonus_percent: z.number().int().min(0).max(100) }).strict();
export type PointsSourceRules = z.infer<typeof pointsSourceRules>;
export type PrepaidSourceRules = z.infer<typeof prepaidSourceRules>;
export type SourceRules = PointsSourceRules | PrepaidSourceRules;
const zeroDecimal = new Set(["BIF","CLP","DJF","GNF","JPY","KMF","KRW","MGA","PYG","RWF","UGX","VND","VUV","XAF","XOF","XPF"]);
const threeDecimal = new Set(["BHD","JOD","KWD","OMR","TND"]);
export const sourceScale = (currency: string) => {
  const c = currency.trim().toUpperCase();
  return zeroDecimal.has(c) ? 1 : threeDecimal.has(c) ? 1000 : 100;
};
export function sourceRulesFor(type: string, value: unknown): SourceRules | null {
 const parsed = type === "points" ? pointsSourceRules.safeParse(value) : type === "prepaid" ? prepaidSourceRules.safeParse(value) : null;
 return parsed?.success ? parsed.data : null;
}
export function sourceCredit(type: "points" | "prepaid", rules: SourceRules, minor: number, currency: string): number {
 if (!Number.isSafeInteger(minor) || minor < 1 || minor > 100_000_000) throw new Error("Enter a valid purchase or top-up amount.");
 const scale = sourceScale(currency);
 let credit: number;
 if (type === "points") {
  const r = pointsSourceRules.parse(rules);
  credit = Math.floor(minor * r.points_per_unit / scale);
 } else {
  const r = prepaidSourceRules.parse(rules);
  if (minor < r.min_top_up_minor) throw new Error("This is below the programme's minimum top-up.");
  credit = (minor + Math.floor(minor * r.bonus_percent / 100)) / scale;
 }
 if (credit <= 0 || credit > 1_000_000) throw new Error("The calculated award must be between 0 and 1,000,000.");
 return credit;
}
export function sourceActionMessage(error: unknown): string {
 const text = error instanceof Error ? error.message : String(error);
 const messages: Record<string, string> = {
  invalid_source_rules: "Check the earning rate, top-up rules and reward costs.",
  invalid_source_amount: "The purchase or calculated award is outside the permitted range.",
  source_minimum_top_up: "This is below the programme's minimum top-up.",
  source_rules_changed: "The programme rules changed. Close this window, refresh the cards and confirm the updated reward or rate.",
  source_rules_unavailable: "Enable purchase or top-up rules on this programme first.",
  source_purchase_cooldown: "This card was just used for a purchase. Wait for its next eligible visit.",
  invalid_source_action: "Choose an available purchase, top-up or reward.",
  request_conflict: "This attempt was already used for another operation. Close and reopen this window.",
 };
 return Object.entries(messages).find(([key]) => text.includes(key))?.[1] ?? text;
}
