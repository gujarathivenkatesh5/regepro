// One shared list of AI features plus pure routing rules (order of tries, approval gate,
// key choice, retries, limits). Used by the router, admin and owner screens; tested in src/test/ai-features.test.ts.
import { effectiveStoredMode } from "./ai-access-modes";

export const AI_FEATURES = [
  { id: "review", label: "Review writer" },
  { id: "review_reply", label: "Review replies" },
  { id: "growth", label: "Replies & growth content" },
  { id: "insights", label: "Insights" },
  { id: "crm", label: "CRM assistant" },
  { id: "staff", label: "Staff appreciation" },
  { id: "studio", label: "AI Studio" },
  { id: "seo", label: "SEO & marketing" },
  { id: "support", label: "Support & chat" },
] as const;
export type AiFeature = (typeof AI_FEATURES)[number]["id"];
export const AI_FEATURE_IDS = AI_FEATURES.map((f) => f.id) as [AiFeature, ...AiFeature[]];

export type ByokPolicy = "off" | "optional" | "preferred" | "required";
export type ModelPoolEntry = { provider_id: string; model_id: string; cost_per_1k?: number | null };
export type FeatureRoute = { provider_id: string | null; model: string; backup_provider_id: string | null; backup_model: string; byok_policy: ByokPolicy; fallback_to_builtin: boolean; model_pool?: ModelPoolEntry[]; /** Pool is already ranked (fastest first): keep its order. */ ordered?: boolean };
export type Target = { providerId: string; model: string; scope: "platform" | "business" };
export type Plan = { targets: Target[]; builtin: boolean; reason?: string };
export type PreferredAiMode = "platform" | "byok" | "hybrid";

/** `review_reply` is a separate provider route, while older task settings and access lists used `growth`. */
export function aiRouteFeatureCandidates(feature: string): string[] {
  return feature === "review_reply" ? [feature, "growth"] : [feature];
}

/** Owner-authored task settings predate the separate review-reply route. */
export function legacyTaskSettingsFeature(feature: string): string {
  return feature === "review_reply" ? "growth" : feature;
}

/** Only models the admin approved ("enabled") may run — platform or business keys alike. */
export function modelApproved(status: string | null | undefined): boolean { return status === "enabled"; }

export type FallbackReason = "byok_not_allowed" | "byok_off_for_feature" | "no_key" | "no_route" | "key_failed" | "limit_reached" | "rate_limited";
export const FALLBACK_REASON_LABELS: Record<FallbackReason, string> = {
  byok_not_allowed: "Own keys are not selected or aren't allowed for this business",
  byok_off_for_feature: "Own keys switched off for this feature",
  no_key: "No active own key",
  no_route: "No model chosen for own key",
  key_failed: "Own key failed",
  limit_reached: "Own key limit reached",
  rate_limited: "Own key rate-limited",
};

/**
 * Order of tries for one request: 1) the business's own key (BYOK) whenever allowed and set up,
 * 2) the admin's platform key ONLY as a backup — when the platform backup switch is on and the business may use it,
 * 3) built-in AI last under the same rule. "optional" and "preferred" both mean own key first; "required" means own key only.
 * Returns why the backup would be used (`fallbackReason`) when no own key can run.
 */
export function planTargets(input: {
  businessRoute: FeatureRoute | null; platformRoute: FeatureRoute | null;
  /** Admin's global backup model (ai_platform_settings.fallback_provider_id / fallback_model). */
  platformFallback?: { providerId: string; model: string } | null;
  allowByok: boolean; allowPlatform: boolean; isBusiness: boolean; hasBusinessKeys: boolean;
  /** Any own key saved for the business, even one not yet tested or switched off. */
  hasSavedKeys?: boolean;
  preferredMode?: PreferredAiMode | null;
  platformFallbackEnabled?: boolean;
  /** Separate gate for Lovable built-in AI fallback (may differ from platformFallbackEnabled in strict/hybrid routing). */
  builtinFallbackEnabled?: boolean;
  requestId?: string;
  /** Hybrid only: try admin-managed models before the business's own keys. */
  hybridOrder?: "own_first" | "managed_first";
  /** Strict fastest mode: once a measured fastest winner exists, route ONLY to that single model with no slower backups or built-in fallback. */
  fastestOnly?: boolean;
}): Plan & { fallbackReason?: FallbackReason } {
  const { businessRoute: br, platformRoute: pr, isBusiness, hasBusinessKeys } = input;
  const effectiveMode = effectiveStoredMode({
    preferred_mode: input.preferredMode ?? null,
    allow_byok: input.allowByok,
    allow_platform: input.allowPlatform,
  });
  // "Platform AI" mode skips own keys only while platform AI is actually approved; otherwise the own key still runs.
  const allowByok = effectiveMode === "platform" && input.allowPlatform ? false : input.allowByok;
  const allowPlatform = effectiveMode === "byok" ? false : input.allowPlatform;
  const fallbackOn = effectiveMode === "platform" ? true : input.platformFallbackEnabled ?? true;
  const builtinFallbackOn = effectiveMode === "platform" ? true : (input.builtinFallbackEnabled ?? fallbackOn);
  const policy: ByokPolicy = pr?.byok_policy ?? "optional";
  const byok = isBusiness && allowByok && policy !== "off";
  const dedupePairs = (items: [string, string][]): [string, string][] => {
    const seen = new Set<string>();
    const out: [string, string][] = [];
    for (const [pid, model] of items) {
      if (!pid || !model) continue;
      const key = `${pid}:${model}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([pid, model]);
    }
    return out;
  };
  const pairs = (r: FeatureRoute | null): [string, string][] => {
    if (!r) return [];
    const pool = r.ordered ? [...(r.model_pool ?? [])] : sortPoolFreeFirst(rotateModelPool(r.model_pool ?? [], input.requestId ?? ""));
    const out: [string, string][] = pool.map((m) => [m.provider_id, m.model_id]);
    if (r.provider_id && r.model) out.push([r.provider_id, r.model]);
    if (r.backup_provider_id && r.backup_model) out.push([r.backup_provider_id, r.backup_model]);
    return dedupePairs(out);
  };
  const own: Target[] = byok && hasBusinessKeys ? pairs(br).map(([providerId, model]) => ({ providerId, model, scope: "business" as const })) : [];
  const fallbackReason: FallbackReason | undefined = !isBusiness ? undefined
    : !allowByok ? "byok_not_allowed" : policy === "off" ? "byok_off_for_feature" : !hasBusinessKeys ? "no_key" : own.length === 0 ? "no_route" : undefined;
  const requireOwnForMode = !(effectiveMode === "platform" && input.allowPlatform);
  if (policy === "required" && isBusiness && requireOwnForMode && own.length === 0) {
    return { targets: [], builtin: false, reason: "This feature needs your own AI key. Add one under AI & API configuration.", ...(fallbackReason ? { fallbackReason } : {}) };
  }
  const platformAllowed = !isBusiness || (allowPlatform && fallbackOn);
  const builtinAllowed = !isBusiness || (allowPlatform && builtinFallbackOn);
  const platPairs = pairs(pr);
  if (input.platformFallback?.providerId && input.platformFallback.model && (!pr || pr.provider_id !== null)) {
    platPairs.push([input.platformFallback.providerId, input.platformFallback.model]);
  }
  const plat: Target[] = platformAllowed && (policy !== "required" || !requireOwnForMode) ? dedupePairs(platPairs).map(([providerId, model]) => ({ providerId, model, scope: "platform" as const })) : [];
  const managedFirst = input.hybridOrder === "managed_first" && effectiveMode === "hybrid";
  if (input.fastestOnly) {
    const ownTop = byok && hasBusinessKeys
      ? (br?.model_pool?.[0]
        ? { providerId: br.model_pool[0].provider_id, model: br.model_pool[0].model_id, scope: "business" as const }
        : br?.provider_id && br?.model
          ? { providerId: br.provider_id, model: br.model, scope: "business" as const }
          : own[0] ?? null)
      : null;
    const platTop = platformAllowed && (policy !== "required" || !requireOwnForMode)
      ? (pr?.model_pool?.[0]
        ? { providerId: pr.model_pool[0].provider_id, model: pr.model_pool[0].model_id, scope: "platform" as const }
        : pr?.provider_id && pr?.model
          ? { providerId: pr.provider_id, model: pr.model, scope: "platform" as const }
          : plat[0] ?? null)
      : null;
    const winner = managedFirst ? (platTop ?? ownTop) : (ownTop ?? platTop);
    if (winner) {
      return {
        targets: [winner],
        builtin: false,
        ...(winner.scope === "platform" && fallbackReason ? { fallbackReason } : {}),
      };
    }
  }
  const targets = managedFirst ? [...plat, ...own] : [...own, ...plat];
  const builtin = builtinAllowed && (policy !== "required" || !requireOwnForMode) && (pr ? pr.fallback_to_builtin : true);
  if (!targets.length && !builtin) {
    const reason = isBusiness ? ownKeySetupMessage(fallbackReason, { hasSavedKeys: !!input.hasSavedKeys, fallbackOn, allowPlatform }) : "AI is not available for this feature right now.";
    return { targets, builtin, reason, ...(fallbackReason ? { fallbackReason } : {}) };
  }
  return { targets, builtin, ...(fallbackReason ? { fallbackReason } : {}) };
}

/**
 * Why a business's own key can't run, in owner terms. "Not set up" is only said when no key is saved at all,
 * so a saved and tested key never shows the setup warning.
 */
export function ownKeySetupMessage(reason: FallbackReason | undefined, s: { hasSavedKeys: boolean; fallbackOn: boolean; allowPlatform: boolean }): string {
  switch (reason) {
    case "byok_not_allowed": return "Own AI keys aren't switched on for this business. Ask the platform admin to allow them.";
    case "byok_off_for_feature": return "Own AI keys are switched off for this AI feature by the platform admin.";
    case "no_key": return s.hasSavedKeys
      ? "Your AI key is saved but hasn't passed a connection test, or it is switched off. Open AI Hub and test it."
      : !s.fallbackOn ? "Add your own AI key to use this feature — the platform backup is switched off."
      : "AI is not set up for this business yet. Add your own AI key.";
    case "no_route": return "Your AI key is connected, but none of its models has passed a live test yet. Open AI Hub → Model Library and test a model.";
    default: return !s.fallbackOn ? "Add your own AI key to use this feature — the platform backup is switched off." : "AI is not available for this feature right now.";
  }
}

/** Reason recorded when own keys were tried but the request moved on to the platform backup. */
export function reasonFromError(kind: string | null | undefined): FallbackReason {
  if (kind === "rate") return "rate_limited";
  if (kind === "quota") return "limit_reached";
  return "key_failed";
}

/** Status a model gets from a real test request. */
export function modelTestStatus(ok: boolean, errorKind: string | null): "ok" | "failed" | "unsupported" {
  if (ok) return "ok";
  return errorKind === "model" || errorKind === "not_found" ? "unsupported" : "failed";
}

/** A real model test passes only when the provider returns the requested sentinel (with optional thinking/punctuation), not arbitrary text. */
export function modelTestResponseValid(text: string): boolean {
  const withoutThinking = text.replace(/<think>[\s\S]*?<\/think>/gi, " ");
  const normalized = withoutThinking.normalize("NFKC").trim().toLowerCase().replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, "");
  return normalized === "ai connection successful" || normalized === "ok" || (normalized.length <= 160 && normalized.includes("ai connection successful"));
}

export type AiRequestClaimResolution = { kind: "claimed" } | { kind: "cached"; text: string } | { kind: "blocked" };

/** Only a new claim or a completed cached result is safe; every uncertain state stays blocked. */
export function resolveAiRequestClaim(value: unknown): AiRequestClaimResolution {
  if (!value || typeof value !== "object") return { kind: "blocked" };
  const claim = value as { claimed?: unknown; status?: unknown; result?: unknown };
  if (claim.claimed === true) return { kind: "claimed" };
  if (claim.status === "done" && typeof claim.result === "string") return { kind: "cached", text: claim.result };
  return { kind: "blocked" };
}

/** An idempotency lock may be removed only when no provider inference was started. */
export function canReleaseAiRequestClaim(providerStarted: boolean): boolean {
  return !providerStarted;
}

export type Lifecycle = "not_configured" | "pending" | "testing" | "verified" | "failed" | "unavailable" | "unsupported";
export const LIFECYCLE_LABEL: Record<Lifecycle, string> = {
  not_configured: "Not configured", pending: "Pending verification", testing: "Testing", verified: "Verified",
  failed: "Failed", unavailable: "Unavailable", unsupported: "Unsupported",
};
/** One verification status per model: needs a key to be configured; only a real successful answer makes it Verified. Listing alone never does. */
export function modelLifecycle(m: { test_status: string | null | undefined; hasKey: boolean }): Lifecycle {
  if (!m.hasKey) return "not_configured";
  switch (m.test_status) {
    case "testing": return "testing";
    case "ok": return "verified";
    case "failed": return "failed";
    case "unsupported": return "unsupported";
    case "unavailable": return "unavailable";
    default: return "pending";
  }
}
/** Whether a successful test may also switch the model on: platform tests always; a business test only for that business's own gateway. */
export function testMayEnable(input: { scope: "platform" | "business"; modelStatus: string; providerBusinessOwned: boolean; providerBusinessId: string | null; businessId: string | null }): boolean {
  if (input.modelStatus !== "pending" && input.modelStatus !== "discovered") return false;
  if (input.scope === "platform") return true;
  return input.providerBusinessOwned && !!input.businessId && input.providerBusinessId === input.businessId;
}

/** Success rate in whole percent (null when nothing ran). */
export function successRate(ok: number, total: number): number | null {
  return total > 0 ? Math.round((ok / total) * 100) : null;
}

export const KEY_STRATEGIES = ["priority", "round_robin", "least_used", "random", "weighted"] as const;
export type KeyLite = { id: string; role: string; priority: number; last_used_at: string | null; used_today: number; used_day: string; weight?: number; cooldown_until?: string | null };
/** Primary keys before backup ones; then priority, take-turns (least recently used) or least used today. */
export function orderKeys<T extends KeyLite>(keys: T[], strategy: string, day: string, random: () => number = Math.random, now = Date.now()): T[] {
  const r = (k: T) => (k.role === "backup" ? 1 : 0);
  const today = (k: T) => (k.used_day === day ? k.used_today : 0);
  const eligible = keys.filter((k) => !k.cooldown_until || Date.parse(k.cooldown_until) <= now);
  const scores = new Map(eligible.map((k) => [k.id, -Math.log(Math.max(Number.EPSILON, Math.min(1, random()))) / (strategy === "weighted" ? Math.max(1, k.weight ?? 1) : 1)]));
  return eligible.sort((a, b) => r(a) - r(b)
    || ((strategy === "random" || strategy === "weighted") ? (scores.get(a.id) ?? 0) - (scores.get(b.id) ?? 0) : 0)
    || (strategy === "round_robin" ? (a.last_used_at ?? "").localeCompare(b.last_used_at ?? "")
      : strategy === "least_used" ? today(a) - today(b) : 0)
    || a.priority - b.priority);
}

/** Only explicit pre-execution transient rejections can be automatically replayed. */
export function retryDelay(attempt: number): number { return Math.min(8000, 500 * 2 ** Math.max(0, attempt)); }
export function keyCooldown(kind: string, now: number): string | null {
  return kind === "rate" ? new Date(now + 60_000).toISOString() : kind === "quota" ? new Date(now + 86_400_000).toISOString() : null;
}

/** Unknown execution outcomes never replay or fail over: generation may already have been billed. */
export function afterError(kind: string, _attempt: number, _maxRetries: number): "retry" | "next_key" | "next_target" | "stop" {
  if (kind === "auth") return "next_key";
  if (kind === "model" || kind === "not_found") return "next_target";
  return "stop";
}

/** Budget state for a month: ok, warn (>= 80%) or over. */
export function budgetLevel(spent: number, budget: number | null): "ok" | "warn" | "over" {
  if (budget == null || budget <= 0) return "ok";
  if (spent >= budget) return "over";
  return spent >= budget * 0.8 ? "warn" : "ok";
}

/** Masks a key for display; the full key is never returned. */
export function maskKey(last4: string): string { return `••••${last4.slice(-4)}`; }

export type OwnKeyRef = { provider_id: string; priority: number; active: boolean; last_test_ok: boolean | null };
export type OwnModelRef = { provider_id: string; model_id: string; status?: string | null; test_status?: string | null; model_type?: string | null };
export type OwnRoute = { providerId: string; model: string; backupProviderId: string | null; backupModel: string; pool?: ModelPoolEntry[] };

/** Providers that have at least one active, successfully tested business key, best priority first. */
export function verifiedKeyProviders(keys: readonly OwnKeyRef[]): string[] {
  const best = new Map<string, number>();
  for (const k of keys) {
    if (!k.active || k.last_test_ok !== true) continue;
    const cur = best.get(k.provider_id);
    if (cur === undefined || k.priority < cur) best.set(k.provider_id, k.priority);
  }
  return [...best.entries()].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([p]) => p);
}

/**
 * Picks the model a business's own tested keys should use for every AI feature when the owner hasn't chosen one
 * (or the chosen provider no longer has a working key). Only enabled, live-tested text models the business may use
 * qualify; the provider's own default model wins when it qualifies. Returns null when nothing qualifies.
 */
export function pickOwnKeyRoute(input: {
  keys: readonly OwnKeyRef[];
  models: readonly OwnModelRef[];
  providerDefaults: Readonly<Record<string, string | null | undefined>>;
  isRunnable: (m: OwnModelRef) => boolean;
  isAllowed: (providerId: string, model: string) => boolean;
}): OwnRoute | null {
  const picks: { providerId: string; model: string }[] = [];
  for (const providerId of verifiedKeyProviders(input.keys)) {
    const usable = input.models.filter((m) => m.provider_id === providerId && input.isRunnable(m) && input.isAllowed(providerId, m.model_id)).map((m) => m.model_id).sort();
    if (!usable.length) continue;
    const preferred = input.providerDefaults[providerId];
    picks.push({ providerId, model: preferred && usable.includes(preferred) ? preferred : usable[0]! });
  }
  const first = picks[0];
  if (!first) return null;
  const second = picks[1];
  return { providerId: first.providerId, model: first.model, backupProviderId: second?.providerId ?? null, backupModel: second?.model ?? "" };
}

/** True when the owner's saved default still points at a provider with a working own key. */
export function ownDefaultStillUsable(defaultProvider: string | null | undefined, defaultModel: string | null | undefined, keys: readonly OwnKeyRef[]): boolean {
  return !!defaultProvider && !!defaultModel && verifiedKeyProviders(keys).includes(defaultProvider);
}

/** Actionable message when all planned AI routes fail and built-in fallback is not allowed. */
export function routeFailureMessage(input: { lastErrorKind: string | null; lastModel: string | null; ownKeyOnly: boolean }): string {
  if (input.lastErrorKind === "model" || input.lastErrorKind === "not_found") {
    return input.lastModel
      ? `The selected AI model (${input.lastModel}) is not available for your AI key. Pick another verified model in AI settings.`
      : "The selected AI model is not available for your AI key. Pick another verified model in AI settings.";
  }
  if (input.lastErrorKind === "auth") {
    return "Your AI key was rejected by the provider. Check or re-test your key in AI settings.";
  }
  if (input.lastErrorKind === "blocked") return "The provider denied access to this model. Check provider permissions and model availability in AI settings.";
  if (input.lastErrorKind === "unverified") return "This model has not passed a test with an active key in this business. Test the model in AI settings before using it.";
  if (input.lastErrorKind === "provider_inactive") return "This AI provider is disabled or temporarily paused. Check its status in AI settings.";
  if (input.lastErrorKind === "no_key") return "No active, verified key is available for the selected model. Check key status and limits in AI settings.";
  return input.ownKeyOnly
    ? "AI is temporarily unavailable for this business. Check your AI key and model in AI settings, or switch to hybrid mode."
    : "AI is temporarily unavailable. Please try again later.";
}

const LIFECYCLE_SORT_RANK: Record<Lifecycle, number> = {
  verified: 0,
  testing: 1,
  pending: 2,
  not_configured: 3,
  failed: 4,
  unsupported: 5,
  unavailable: 6,
};

/** Sorts working (verified) models to the top and non-working (failed/unsupported/unavailable) models to the bottom. */
export function sortModelsByStatus<T extends { test_status?: string | null; model_id: string; provider_id: string }>(
  models: readonly T[],
  hasKey: (providerId: string) => boolean,
): T[] {
  return [...models].sort((a, b) => {
    const ra = LIFECYCLE_SORT_RANK[modelLifecycle({ test_status: a.test_status, hasKey: hasKey(a.provider_id) })];
    const rb = LIFECYCLE_SORT_RANK[modelLifecycle({ test_status: b.test_status, hasKey: hasKey(b.provider_id) })];
    return ra - rb || a.model_id.localeCompare(b.model_id);
  });
}

export type ModelAssignment = { feature: AiFeature; provider_id: string; model: string; backup_provider_id: string | null; backup_model: string; model_pool?: ModelPoolEntry[] };

/** A stable per-request rotation uses the entire tested pool without replaying a denied or unknown request. */
export function rotateModelPool(pool: readonly ModelPoolEntry[], requestId: string): ModelPoolEntry[] {
  if (!pool.length) return [];
  let hash = 0;
  for (const char of requestId) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  const offset = hash % pool.length;
  return [...pool.slice(offset), ...pool.slice(0, offset)];
}

/** True when a model is tagged as free (e.g. OpenRouter `:free`) or configured with zero token cost. */
export function isFreeModel(modelId: string, costPer1k?: number | null): boolean {
  if (typeof costPer1k === "number" && costPer1k === 0) return true;
  return /(?:^|[:/-])free(?:$|[:/-])/i.test(modelId.trim());
}

/** Orders verified models free-first while preserving relative order within free and paid groups. */
export function sortPoolFreeFirst<T extends { model_id: string; cost_per_1k?: number | null }>(pool: readonly T[]): T[] {
  const free: T[] = [];
  const paid: T[] = [];
  for (const m of pool) (isFreeModel(m.model_id, m.cost_per_1k) ? free : paid).push(m);
  return [...free, ...paid];
}

/** Distributes all verified working models across every supported AI task, pairing each with a distinct backup when available. */
export function allotWorkingModelsToFeatures(working: readonly { provider_id: string; model_id: string; cost_per_1k?: number | null }[]): ModelAssignment[] {
  const unique: { provider_id: string; model_id: string; cost_per_1k?: number | null }[] = [];
  const seen = new Set<string>();
  for (const m of sortPoolFreeFirst(working)) {
    const key = `${m.provider_id}:${m.model_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(m);
  }
  if (!unique.length) return [];
  return AI_FEATURE_IDS.map((feature, idx) => {
    const primary = unique[idx % unique.length];
    const backup = unique.length > 1 ? unique[(idx + 1) % unique.length] : null;
    if (!primary) throw new Error("No working model available");
    return {
      feature,
      provider_id: primary.provider_id,
      model: primary.model_id,
      backup_provider_id: backup ? backup.provider_id : null,
      backup_model: backup ? backup.model_id : "",
    };
  });
}

export type SpeedRow = { provider_id: string; model_id: string; avg_latency_ms: number | null };
/** "Fastest" selection: working models ranked by measured average response time; unmeasured models go last. */
export function fastestPool(rows: readonly SpeedRow[], limit = 5): ModelPoolEntry[] {
  const seen = new Set<string>();
  return [...rows]
    .sort((a, b) => (a.avg_latency_ms ?? Infinity) - (b.avg_latency_ms ?? Infinity) || a.model_id.localeCompare(b.model_id))
    .filter((r) => { const k = `${r.provider_id}|${r.model_id}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, limit)
    .map((r) => ({ provider_id: r.provider_id, model_id: r.model_id }));
}
/** Smoothed response time: 70% previous average, 30% newest sample, so one slow reply doesn't flip the ranking. */
export function nextLatency(prev: number | null | undefined, sample: number): number {
  return prev == null ? Math.round(sample) : Math.round(prev * 0.7 + sample * 0.3);
}

/** Ensures public visitor endpoints never leak internal owner/admin AI configuration instructions or secrets. */
export function sanitizePublicAiError(error: unknown, fallback = "AI writing help is temporarily unavailable. Please try again shortly."): string {
  const msg = (error instanceof Error ? error.message : String(error ?? "")).trim();
  if (!msg) return fallback;
  if (/you've used the ai|wait a little|please write a little more|stopped\.|reached its output-token limit|connection to the ai was interrupted|inappropriate|cannot mention|missing privacy|not active right now/i.test(msg)) {
    return msg.slice(0, 300);
  }
  return fallback;
}
export function speedCheckDue(last: string | null | undefined, hours: number, now = Date.now()): boolean {
  if (!last) return true;
  return now - new Date(last).getTime() >= hours * 3_600_000 - 5 * 60_000;
}
