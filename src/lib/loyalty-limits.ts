// Master Admin loyalty limits. Mirrors `loyalty_limits_for` in drizzle/migrations/0187_loyalty_platform_limits.sql:
// a business override can only make the platform limits stricter, never looser. Tests: src/test/loyalty-limits.test.ts.

export type LoyaltySettings = {
  stamp_cards_enabled: boolean;
  points_enabled: boolean;
  max_programs: number;
  max_stamps_required: number;
  min_cooldown_minutes: number;
  max_stamps_per_action: number;
  max_points_per_txn: number;
};

export type LoyaltyOverride = {
  stamp_cards_enabled: boolean | null;
  points_enabled: boolean | null;
  max_programs: number | null;
  max_stamps_required: number | null;
  max_stamps_per_action: number | null;
  max_points_per_txn: number | null;
  expires_at: string | null;
};

export const NUMERIC_LIMITS = [
  { key: "max_programs", label: "Stamp card programmes per business", min: 1, max: 100 },
  { key: "max_stamps_required", label: "Most stamps a card can need", min: 2, max: 50 },
  { key: "min_cooldown_minutes", label: "Shortest wait between stamps (minutes)", min: 0, max: 10080 },
  { key: "max_stamps_per_action", label: "Most stamps at once", min: 1, max: 10 },
  { key: "max_points_per_txn", label: "Most points in one entry", min: 1, max: 10_000_000 },
] as const;

export const OVERRIDE_LIMITS = NUMERIC_LIMITS.filter((l) => l.key !== "min_cooldown_minutes");
type OverrideNumKey = (typeof OVERRIDE_LIMITS)[number]["key"];

const minOr = (base: number, o: number | null) => (o === null ? base : Math.min(base, o));

export function overrideActive(o: LoyaltyOverride | null, now: Date = new Date()): boolean {
  return !!o && (o.expires_at === null || new Date(o.expires_at) > now);
}

export function effectiveLimits(s: LoyaltySettings, o: LoyaltyOverride | null, now: Date = new Date()): LoyaltySettings {
  if (!overrideActive(o, now)) return { ...s };
  const ov = o as LoyaltyOverride;
  return {
    stamp_cards_enabled: s.stamp_cards_enabled && ov.stamp_cards_enabled !== false,
    points_enabled: s.points_enabled && ov.points_enabled !== false,
    max_programs: minOr(s.max_programs, ov.max_programs),
    max_stamps_required: minOr(s.max_stamps_required, ov.max_stamps_required),
    min_cooldown_minutes: s.min_cooldown_minutes,
    max_stamps_per_action: minOr(s.max_stamps_per_action, ov.max_stamps_per_action),
    max_points_per_txn: minOr(s.max_points_per_txn, ov.max_points_per_txn),
  };
}

/** Problems with platform limit values before saving. */
export function settingsProblems(s: LoyaltySettings): string[] {
  return NUMERIC_LIMITS.filter((l) => !Number.isInteger(s[l.key]) || s[l.key] < l.min || s[l.key] > l.max)
    .map((l) => `${l.label} must be a whole number from ${l.min} to ${l.max.toLocaleString("en-IN")}.`);
}

/** Override values looser than the platform limit have no effect, so they're refused to avoid confusion. */
export function overrideProblems(o: LoyaltyOverride, s: LoyaltySettings, reason: string, now: Date = new Date()): string[] {
  const p: string[] = [];
  for (const l of OVERRIDE_LIMITS) {
    const v = o[l.key as OverrideNumKey];
    if (v === null) continue;
    const floor = l.key === "max_programs" ? 0 : l.min;
    if (!Number.isInteger(v) || v < floor) p.push(`${l.label} must be a whole number of at least ${floor}.`);
    else if (v > s[l.key]) p.push(`${l.label} can't be higher than the platform limit (${s[l.key].toLocaleString("en-IN")}).`);
  }
  if (reason.trim().length < 5) p.push("Write a reason of at least 5 characters.");
  if (o.expires_at && new Date(o.expires_at) <= now) p.push("The end date must be in the future.");
  return p;
}
