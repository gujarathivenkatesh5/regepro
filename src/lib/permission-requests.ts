// Pure rules for the Permissions Center: what can be requested, why something is blocked, and where to fix it.
import type { Decision } from "./access-control";

/** Special permission keys that are not in the access catalogue but can be requested. */
export const SPECIAL_REQUEST_KEYS = [
  { key: "ai.own_keys", label: "Add & manage your own AI API keys", category: "ai" },
  { key: "ai.platform_usage", label: "Use administrator-funded AI", category: "ai" },
] as const;
export const REQUEST_KEY_RE = /^[a-z0-9_.]{2,60}$/;
export const MAX_REQUEST_DAYS = 365;

export type BlockCause = "none" | "suspended" | "platform" | "plan" | "admin" | "organization" | "person";
export type BlockExplanation = { cause: BlockCause; title: string; message: string; canRequest: boolean; fix: { label: string; tab: string } | null };

/**
 * Turns an access decision into a plain explanation. Entitlement (what the plan includes) and permission
 * (what an admin allowed) are reported separately so the owner knows whether to upgrade or to ask.
 */
export function explainBlock(decision: Decision, planIncludes: boolean): BlockExplanation {
  if (decision.allowed) return { cause: "none", title: "Allowed", message: "You can use this.", canRequest: false, fix: null };
  switch (decision.source) {
    case "suspended":
      return { cause: "suspended", title: "Account paused", message: "This business account is suspended or archived, so features are locked. Contact the platform administrator.", canRequest: false, fix: null };
    case "platform_switch":
      return { cause: "platform", title: "Off for everyone", message: "The platform administrator has switched this feature off for all businesses right now.", canRequest: false, fix: null };
    case "plan":
      return { cause: "plan", title: "Not in your plan", message: "Your current plan doesn't include this. Upgrade your plan, or ask the administrator for an exception.", canRequest: true, fix: { label: "See plans", tab: "plan" } };
    case "organization":
    case "org_restricted":
      return { cause: "organization", title: "Blocked by your organization", message: "Your agency or enterprise has turned this off for the businesses it manages. Ask the organization admin.", canRequest: true, fix: null };
    case "user_restricted":
      return { cause: "person", title: "Blocked for you", message: "An administrator has restricted this for your login only.", canRequest: true, fix: null };
    default:
      return { cause: "admin", title: planIncludes ? "Switched off by the administrator" : "Not in your plan and switched off", message: "The platform administrator has turned this off for this business. You can request access below.", canRequest: true, fix: null };
  }
}

/** The AI "own keys" permission needs both switches: own keys allowed and the key-management capability. */
export function explainAiKeys(access: { allow_byok: boolean; hub_permissions: readonly string[] }): BlockExplanation {
  if (access.allow_byok && access.hub_permissions.includes("keys")) return explainBlock({ allowed: true, source: "override" }, true);
  return {
    cause: "admin",
    title: "Missing permission: Add & manage your own AI API keys",
    message: !access.allow_byok
      ? "The administrator hasn't switched on own AI keys for this business. Send a request and the administrator can approve it from the Permissions Center."
      : "Own keys are allowed, but API key management hasn't been granted to this business. Send a request to the administrator.",
    canRequest: true,
    fix: { label: "Open Access & permissions", tab: "access" },
  };
}

/** When an approval ends; null = until revoked. Days are clamped to 1..365. */
export function approvalExpiry(days: number | null | undefined, now = new Date()): string | null {
  if (days === null || days === undefined || !Number.isFinite(days)) return null;
  const d = Math.min(MAX_REQUEST_DAYS, Math.max(1, Math.round(days)));
  return new Date(now.getTime() + d * 86_400_000).toISOString();
}

export function isValidRequestKey(key: string, catalogueKeys: readonly string[]): boolean {
  if (!REQUEST_KEY_RE.test(key)) return false;
  return catalogueKeys.includes(key) || SPECIAL_REQUEST_KEYS.some((s) => s.key === key);
}
