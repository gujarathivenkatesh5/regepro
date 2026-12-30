// One place for the three AI access modes (Hybrid, BYOK, Admin-Managed) and the admin's per-account-level switches.
// Pure rules: the server loads the policy rows and the business's parent organizations, then calls these.

export const ACCOUNT_LEVELS = ["admin", "agency", "enterprise", "business"] as const;
export type AccountLevel = (typeof ACCOUNT_LEVELS)[number];
export const ACCESS_MODES = ["hybrid", "byok", "managed"] as const;
export type AccessMode = (typeof ACCESS_MODES)[number];
/** Stored business mode names ("platform" is the stored name of Admin-Managed). */
export type StoredMode = "platform" | "byok" | "hybrid";
export type ModePolicyRow = { account_level: string; mode: string; enabled: boolean };
export type EnabledModes = Record<AccessMode, boolean>;
export type HybridOrder = "own_first" | "managed_first";

export const ACCESS_MODE_LABELS: Record<AccessMode, string> = { hybrid: "Hybrid", byok: "BYOK (own keys)", managed: "Admin-Managed" };
export const ACCOUNT_LEVEL_LABELS: Record<AccountLevel, string> = { admin: "Admin accounts", agency: "Agencies", enterprise: "Enterprises", business: "Businesses" };

export function toAccessMode(mode: StoredMode): AccessMode { return mode === "platform" ? "managed" : mode; }

/** A business is at the "business" level, plus "agency"/"enterprise" for each active parent organization of that kind. */
export function levelsForBusiness(parentKinds: readonly string[]): AccountLevel[] {
  const levels: AccountLevel[] = ["business"];
  if (parentKinds.includes("agency")) levels.push("agency");
  if (parentKinds.includes("enterprise")) levels.push("enterprise");
  return levels;
}

/** A mode is on only when every level that applies has it on. A missing row means on; an explicit "off" anywhere wins. */
export function enabledModes(rows: readonly ModePolicyRow[], levels: readonly AccountLevel[]): EnabledModes {
  const off = (mode: AccessMode) => rows.some((r) => r.mode === mode && !r.enabled && (levels as readonly string[]).includes(r.account_level));
  return { hybrid: !off("hybrid"), byok: !off("byok"), managed: !off("managed") };
}

/** The mode a business actually runs in: its chosen mode, or the one its permissions imply. */
export function effectiveStoredMode(a: { preferred_mode?: StoredMode | null; allow_byok: boolean; allow_platform: boolean }): StoredMode {
  return a.preferred_mode ?? (a.allow_byok && a.allow_platform ? "hybrid" : a.allow_byok ? "byok" : "platform");
}

/** Clears a stored preferred_mode when the business's own granted flags cannot support it (before policy narrowing). */
export function normalizePreferredMode(a: { preferred_mode?: StoredMode | null; allow_byok: boolean; allow_platform: boolean }): StoredMode | null {
  if (!a.preferred_mode) return null;
  if (!a.allow_byok && !a.allow_platform) return a.preferred_mode;
  if (a.preferred_mode === "platform" && a.allow_platform) return "platform";
  if (a.preferred_mode === "byok" && a.allow_byok) return "byok";
  if (a.preferred_mode === "hybrid" && a.allow_byok && a.allow_platform) return "hybrid";
  return null;
}

/** Actionable message when the business's mode is switched off; null when it may run. Never silently picks another mode. */
export function modeBlockMessage(mode: StoredMode, enabled: EnabledModes): string | null {
  const m = toAccessMode(mode);
  if (enabled[m]) return null;
  return `${ACCESS_MODE_LABELS[m]} AI is switched off for this account by the administrator. Choose another AI mode in AI Hub, or ask the administrator to switch it back on.`;
}

/** Own keys may be added, tested and imported while BYOK or Hybrid is on. */
export function ownKeysAllowedByPolicy(enabled: EnabledModes): boolean { return enabled.byok || enabled.hybrid; }

/** Admin-managed models may be used while Admin-Managed or Hybrid is on. */
export function managedAllowedByPolicy(enabled: EnabledModes): boolean { return enabled.managed || enabled.hybrid; }

/** Narrows a business's own permissions by the admin's mode switches (never widens them). */
export function applyModePolicy<T extends { allow_byok: boolean; allow_platform: boolean }>(access: T, enabled: EnabledModes): T {
  return { ...access, allow_byok: access.allow_byok && ownKeysAllowedByPolicy(enabled), allow_platform: access.allow_platform && managedAllowedByPolicy(enabled) };
}

/** Who pays for a request: the business's own key is billed by the provider directly; admin-managed keys by the platform. */
export function billingOwner(scope: "platform" | "business" | "builtin", businessId: string | null): { billing_owner_type: "platform" | "byok"; billing_owner_id: string | null } {
  return scope === "business" ? { billing_owner_type: "byok", billing_owner_id: businessId } : { billing_owner_type: "platform", billing_owner_id: null };
}

/** Business override first, then the platform default. */
export function resolveHybridOrder(businessOrder: string | null | undefined, platformOrder: string | null | undefined): HybridOrder {
  const pick = businessOrder ?? platformOrder;
  return pick === "managed_first" ? "managed_first" : "own_first";
}
