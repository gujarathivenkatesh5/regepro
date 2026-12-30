// Centralized React Query Cache Synchronization & Invalidation Registry.
// Replaces scattered hand-copied `qc.invalidateQueries(...)` lists across Setup, Profile,
// Locations, MenuToolsDialog, IndustryModuleSetupPanel, and FeatureCustomisationEngine.
// Every config mutation declares its domain scope(s); this module invalidates the exact
// complete set of dependent caches consistently.
import type { QueryClient } from "@tanstack/react-query";
import { emitLiveSync } from "@/lib/live-sync";

export type ConfigSyncScope =
  | "setup"
  | "profile"
  | "services"
  | "team"
  | "locations"
  | "tools"
  | "capabilities"
  | "settings"
  | "customisation"
  | "checklist"
  | "journey"
  | "platforms"
  | "ai_settings"
  | "all";

/**
 * Pure map of domain scope → dependent React Query keys for one business.
 * Exported for unit testing so regressions in cross-module propagation fail CI immediately.
 */
export function queryKeysForScope(
  businessId: string,
  scope: ConfigSyncScope,
): readonly (readonly unknown[])[] {
  const manage = ["manage", businessId] as const;
  const locale = [
    ["business-locale", businessId],
    ["currency", businessId],
    ["global-settings", businessId],
  ] as const;
  const locations = [
    ["locations", businessId],
    ["organisation", businessId],
    ["review-destination-branches", businessId],
    ["review-qr-panel", businessId],
    ["qr-codes", businessId],
    ["review-qr-report", businessId],
    ["main-review-qr", businessId],
    ["review-locations-report", businessId],
    ["deleted-review-qr"],
  ] as const;
  const links = [["business-custom-links", businessId]] as const;
  const capabilities = [
    ["business-capabilities", businessId],
    ["module-access", businessId],
    ["ops-suite", businessId],
    ["customisation-state", businessId],
    ["google-status", businessId],
    ["role-calendar", businessId],
  ] as const;
  const reviewConfig = [
    ["public-review-config", businessId],
    ["public-review-design", businessId],
  ] as const;

  switch (scope) {
    case "setup":
      return [
        manage,
        ...locale,
        ...locations,
        ...links,
        ...capabilities,
        ...reviewConfig,
        ["checklist", businessId],
        ["review-platforms", businessId],
        ["mod-cats", businessId],
        ["review-destination-business", businessId],
      ];
    case "profile":
      return [manage, ...locale, ["ops-suite", businessId], ...links, ...reviewConfig];
    case "services":
      return [
        manage,
        ["ops-suite", businessId],
        ["mod-cats", businessId],
        ["customisation-state", businessId],
        ["checklist", businessId],
        ...reviewConfig,
      ];
    case "team":
      return [
        manage,
        ["organisation", businessId],
        ["ops-suite", businessId],
        ["role-calendar", businessId],
        ["work-assigned-leads-count", businessId],
        ...reviewConfig,
      ];
    case "locations":
      return [manage, ...locations, ["review-platforms", businessId], ...reviewConfig];
    case "tools":
      return [manage, ...capabilities];
    case "capabilities":
      return [manage, ...capabilities];
    case "customisation":
      return [manage, ["customisation-state", businessId], ["ops-suite", businessId], ["mod-cats", businessId]];
    case "checklist":
      return [manage, ["checklist", businessId], ...reviewConfig];
    case "journey":
      return [manage, ["journey", businessId], ...reviewConfig];
    case "platforms":
      return [
        manage,
        ["review-platforms", businessId],
        ["review-inbox", businessId],
        ["review-destination-branches", businessId],
        ["locations", businessId],
        ...reviewConfig,
      ];
    case "ai_settings":
      return [
        manage,
        ["ai-settings", businessId],
        ["setup-ai-guidance", businessId],
        ["reply-settings", businessId],
        ...reviewConfig,
      ];
    case "settings":
      return [manage, ...locale, ...capabilities, ...reviewConfig];
    case "all":
      return [
        manage,
        ...locale,
        ...locations,
        ...links,
        ...capabilities,
        ...reviewConfig,
        ["checklist", businessId],
        ["journey", businessId],
        ["review-platforms", businessId],
        ["review-inbox", businessId],
        ["ai-settings", businessId],
        ["setup-ai-guidance", businessId],
        ["reply-settings", businessId],
        ["review-destination-business", businessId],
        ["mod-cats", businessId],
        ["work-assigned-leads-count", businessId],
      ];
  }
}

/** Deduplicated union of query keys for one or more scopes. */
export function queryKeysForScopes(
  businessId: string,
  scopes: readonly ConfigSyncScope[],
): (readonly unknown[])[] {
  const seen = new Set<string>();
  const out: (readonly unknown[])[] = [];
  for (const s of scopes) {
    for (const k of queryKeysForScope(businessId, s)) {
      const sig = JSON.stringify(k);
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(k);
    }
  }
  return out;
}

/**
 * Invalidates all dependent query caches for the given configuration scopes.
 * Awaits the primary `["manage", businessId]` query first when present so the shell
 * reflects updated configuration immediately, then fires dependent refreshes in parallel.
 */
export async function invalidateBusinessConfig(
  qc: QueryClient,
  businessId: string,
  scopes: readonly ConfigSyncScope[],
): Promise<void> {
  const keys = queryKeysForScopes(businessId, scopes);
  const primary = keys.find((k) => k[0] === "manage");
  if (primary) {
    await qc.invalidateQueries({ queryKey: primary });
  }
  await Promise.all(
    keys
      .filter((k) => k !== primary)
      .map((queryKey) => qc.invalidateQueries({ queryKey })),
  );
  if (scopes.includes("ai_settings") || scopes.includes("all")) {
    emitLiveSync({ domains: ["ai"], businessId });
  }
}
