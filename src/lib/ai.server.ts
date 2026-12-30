import { builtinAiConfigured, generateResponse, resolveBuiltinAiConfig, streamResponse, GatewayError } from "./ai-builtin.server";
import { friendlyGatewayErrorMessage } from "./ai-request-compat";
import { recordModelOutcome } from "./ai-health.server";
import { capabilityAllowedForBusiness, classifyAiError, DEFAULT_ACCESS, estimateCost, featureAllowed, isCircuitOpen, isIncompleteAiOutput, isTextGenerationModelType, isTransientAiFailure, keyQuotaExceeded, keyUsable, modelAllowedForBusiness, nextCircuitState, providerAllowedForBusiness, redactErrorText, shouldCountProviderFailure, isOwnServerNetworkFailure, slotMessage, todayKey, type BusinessAiAccess } from "./ai-hub-rules";
import { isOwnRouteRunnable, resolveOwnKeyRoute } from "./ai-own-route.server";
import { platformAiApproved } from "./ai-discovery-rules";
import { afterError, aiRouteFeatureCandidates, canReleaseAiRequestClaim, verifiedKeyProviders, type OwnKeyRef, keyCooldown, legacyTaskSettingsFeature, retryDelay, modelApproved, orderKeys, planTargets, reasonFromError, resolveAiRequestClaim, routeFailureMessage, type FallbackReason, type FeatureRoute } from "./ai-features";
import { aiGenerationOverrides, applyAiTaskPreferences, isAiTaskEnabled, type AiGenerationOverrides, type AiTaskPromptSettings, type AiTaskRuntimeSettings } from "./ai-task-settings";
import { branchSettingsSchema, keyMatchesScope, resolveBranchStrategy, type BranchSettings } from "./ai-branch-rules";
import { providerStreamOutcomeError } from "./ai-sse";
import { applyModePolicy, billingOwner, effectiveStoredMode, modeBlockMessage, normalizePreferredMode, resolveHybridOrder } from "./ai-access-modes";
import { loadModePolicy } from "./ai-access-policy.server";
import { confirmedReviewRejection, safeReviewRetryDelay } from "./review-job";
import { needsPlaceProtection, repairPlaceSpellings, withPlaceProtection } from "./place-names";
import { loadProtectedPlaces } from "./place-names.server";
import { readAllPages } from "./complete-read";
import type { UntypedDbClient } from "./untyped-db";

export const TEXT_MODEL = "openai/gpt-6-astra" as const;

/** Live-writing hooks: when onDelta is set, text is streamed piece by piece from the provider. */
export type AiStreamHooks = { onDelta: (text: string) => boolean | void; onRoute?: (info: { provider: string; model: string; streaming: boolean }) => void; signal?: AbortSignal | undefined };
export type AiCallOptions = { /** Force place-name protection for a feature outside the review/reply list (e.g. the Studio translator). */ protectPlaces?: boolean; businessId?: string | null; branchId?: string | null; feature?: string; requestKey?: string; singleAttempt?: boolean; onRequestClaim?: (key: string) => Promise<void>; onProviderStart?: () => void; taskSettings?: AiTaskPromptSettings | undefined; skipTaskRuntimeLimits?: boolean; stream?: AiStreamHooks | undefined };
type Db = UntypedDbClient & { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
type Route = { task: string; provider_id: string | null; model: string; fallback_to_builtin: boolean; active: boolean };
type KeyRow = { id: string; ciphertext: string; iv: string; active: boolean; priority: number; monthly_limit: number | null; used_month: string; used_count: number; last_test_ok: boolean | null; rotated_at: string | null; daily_limit: number | null; used_day: string; used_today: number; allowed_models: string[] } & KeyExtra;
type Target = { providerId: string; model: string; scope: "platform" | "business" };
type KeyExtra = { role: string; last_used_at: string | null; weight: number; cooldown_until: string | null; business_id: string | null; branch_ids: string[]; key_group: string };

class AiStop extends Error {}
export class AiRequestRejected extends AiStop {}

async function adminDb(): Promise<Db> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

/** Business limits first (switched off, feature list, monthly quota, per-minute rate). Throws a friendly message. */
async function businessGate(db: Db, businessId: string, feature: string, skipTaskRuntimeLimits = false): Promise<BusinessAiAccess & { default_provider: string | null; default_model: string; fallback_provider: string | null; fallback_model: string; hybrid_order?: string | null; taskRuntime: AiTaskRuntimeSettings }> {
  const [accessResult, taskResult, policy, feat] = await Promise.all([
    db.from("business_ai_access").select("*").eq("business_id", businessId).maybeSingle(),
    skipTaskRuntimeLimits
      ? Promise.resolve({ data: { enabled: true }, error: null })
      : db.from("business_ai_task_settings").select("enabled, temperature, max_tokens").eq("business_id", businessId).eq("feature", legacyTaskSettingsFeature(feature)).maybeSingle(),
    loadModePolicy(db, businessId).catch((e: unknown) => { console.error("AI mode policy check failed", e instanceof Error ? e.message : e); throw new AiStop("AI is temporarily unavailable. Please try again later."); }),
    db.rpc("has_feature", { _business_id: businessId, _key: "ai" }),
  ]);
  const { data, error } = accessResult;
  const { data: taskData, error: taskError } = taskResult;
  // Fail closed: if limits can't be read or a slot can't be taken, no AI runs for the business.
  if (error || taskError) { console.error("AI access check failed", error?.message ?? taskError?.message); throw new AiStop("AI is temporarily unavailable. Please try again later."); }
  const taskRuntime = (taskData ?? { enabled: true }) as AiTaskRuntimeSettings;
  if (!skipTaskRuntimeLimits && !isAiTaskEnabled(taskRuntime)) throw new AiStop("This AI task is turned off for this business.");
  const rawAccess = { ...DEFAULT_ACCESS, default_provider: null, default_model: "", fallback_provider: null, fallback_model: "", ...(data ?? {}) };
  if (rawAccess.ai_enabled && rawAccess.preferred_mode === "platform" && rawAccess.allow_platform && !platformAiApproved(rawAccess)) {
    throw new AiStop("Admin-Managed AI approval has expired or is not active for this business. Ask the platform administrator to re-approve Managed AI or switch to Own Key.");
  }
  const approved = { ...rawAccess, allow_platform: platformAiApproved(rawAccess) };
  const normalized = { ...approved, preferred_mode: normalizePreferredMode(approved) };
  // Admin's AI mode switches (business level + parent agency/enterprise). A switched-off mode stops with a clear
  // message; it never silently runs the business in a different mode.
  if (normalized.ai_enabled) {
    const blocked = modeBlockMessage(effectiveStoredMode(normalized), policy.enabled);
    if (blocked) throw new AiStop(blocked);
  }
  const access = applyModePolicy(normalized, policy.enabled);
  if (!featureAllowed(access, feature)) throw new AiStop(access.ai_enabled ? "This AI feature is not included for this business." : slotMessage("disabled"));
  if (feat.error) { console.error("AI plan check failed", feat.error.message); throw new AiStop("AI is temporarily unavailable. Please try again later."); }
  if (feat.data === false) throw new AiStop("AI is not included in this business's current plan.");
  const slot = await db.rpc("ai_take_business_slot", { _business_id: businessId });
  if (slot.error) { console.error("AI slot check failed", slot.error.message); throw new AiStop("AI is temporarily unavailable. Please try again later."); }
  if (slot.data !== "ok") throw new AiStop(slotMessage(String(slot.data)));
  return { ...access, taskRuntime };
}

type ProviderFull = import("./ai-providers.server").ProviderRow & { catalogue_only?: boolean; max_retries?: number; circuit_open_until?: string | null; consecutive_failures?: number | null };

async function tryTarget(db: Db, secret: string, t: Target, input: string, ctx: { task: string; feature: string; businessId: string | null; branchId: string | null; keyGroup: string; fallback: boolean; fallbackReason: FallbackReason | null; strategy: string; requestId: string; generation: AiGenerationOverrides; access: BusinessAiAccess | null; onError: (kind: string) => void; onProviderStart: () => void; onProviderRejected: () => void; stream?: AiStreamHooks | undefined; singleAttempt?: boolean; hasMoreTargets?: boolean; timeoutOverrideMs?: number | null }): Promise<string | null> {
  if (ctx.stream?.signal?.aborted) throw new AiStop("Stopped.");
  if (ctx.access && (!providerAllowedForBusiness(ctx.access, t.providerId) || !modelAllowedForBusiness(ctx.access, t.model) || !capabilityAllowedForBusiness(ctx.access, "text"))) return null;
  const [provRes, modelRes, keyRows] = await Promise.all([
    db.from("ai_providers").select("*").eq("id", t.providerId).is("deleted_at", null).maybeSingle() as PromiseLike<{ data: ProviderFull | null }>,
    db.from<{
      id: string;
      status: string | null;
      test_status: string | null;
      tested_key_id: string | null;
      model_type: string | null;
      price_in_per_m: number | null;
      price_out_per_m: number | null;
    }>("ai_models").select("id, status, test_status, tested_key_id, model_type, price_in_per_m, price_out_per_m").eq("provider_id", t.providerId).eq("model_id", t.model).maybeSingle(),
    readAllPages<KeyRow>((from, to) => {
      let q = db.from<KeyRow>("ai_provider_keys").select("*").eq("provider_id", t.providerId).eq("scope", t.scope);
      q = t.scope === "business" ? q.eq("business_id", ctx.businessId) : q.is("business_id", null);
      return q.order("id").range(from, to);
    }).catch(() => { throw new AiStop("AI key status could not be checked. Please try again later."); }),
  ]);
  const rawProvider = provRes.data;
  // Platform keys need the admin's (test-gated) activation; a business's own tested keys may use any connectable
  // platform provider, while business gateways must be verified.
  if (!rawProvider || rawProvider.catalogue_only || isCircuitOpen(rawProvider.circuit_open_until)) { ctx.onError("provider_inactive"); return null; }
  const provider: ProviderFull = ctx.timeoutOverrideMs != null ? { ...rawProvider, timeout_ms: ctx.timeoutOverrideMs } : rawProvider;
  if (!provider.active && (t.scope === "platform" || (provider as ProviderFull & { business_owned?: boolean }).business_owned)) { ctx.onError("provider_inactive"); return null; }
  // Approval gate: only admin-approved models run, for platform and business keys alike.
  const m = modelRes.data;
  if (!m || !modelApproved(m.status) || !isTextGenerationModelType(m.model_type)) { ctx.onError("unverified"); return null; }
  const { decryptSecret, monthKey } = await import("./ai-crypto");
  const { providerGenerateFull, providerStreamFull, ProviderResponseFailure } = await import("./ai-providers.server");
  const month = monthKey(); const day = todayKey();
  const testRows = await readAllPages<{ key_id: string; test_status: string; key_version: string | null; excluded_until: string | null }>((from, to) => {
    let testsQuery = db.from<{ key_id: string; test_status: string; key_version: string | null; excluded_until: string | null }>("ai_model_key_tests").select("key_id,test_status,key_version,excluded_until").eq("model_id", m.id).eq("scope", t.scope);
    testsQuery = t.scope === "business" ? testsQuery.eq("business_id", ctx.businessId) : testsQuery.is("business_id", null);
    return testsQuery.order("key_id").range(from, to);
  }).catch(() => { throw new AiStop("AI model verification could not be checked. Please try again later."); });
  // Enforce exact key_version === rotated_at so rotated keys cannot reuse stale passing certifications.
  const keyVersions = new Map(keyRows.map((k) => [k.id, k.rotated_at ?? null]));
  const versionMatches = (r: { key_id: string; key_version: string | null }) =>
    keyVersions.has(r.key_id) && (r.key_version ?? null) === keyVersions.get(r.key_id);
  // A key+model that keeps failing (or is rate-limited) is paused briefly; the pause ends on its own or on the next success.
  const verified = new Set(testRows.filter((r) => r.test_status === "ok" && versionMatches(r)).map((r) => r.key_id));
  const paused = new Set(testRows.filter((r) => versionMatches(r) && r.excluded_until && new Date(r.excluded_until).getTime() > Date.now()).map((r) => r.key_id));
  const scopedKeys = keyRows.filter((k) => k.active && k.last_test_ok !== false && keyMatchesScope(k, t.scope === "business" ? ctx.businessId : null, ctx.branchId, t.scope === "business" ? ctx.keyGroup : "") && (!k.allowed_models.length || k.allowed_models.includes(t.model)));
  const quotaBlocked = scopedKeys.some((k) => keyQuotaExceeded(k, day, month) !== null);
  const eligibleKeys = scopedKeys.filter((k) => keyUsable(k, t.model, day));
  const verifiedKeys = eligibleKeys.filter((k) => verified.has(k.id));
  const keys = orderKeys(verifiedKeys.filter((k) => !paused.has(k.id)), ctx.strategy, day);
  if (!keys.length) { ctx.onError(verifiedKeys.length ? "paused" : eligibleKeys.length ? "unverified" : quotaBlocked ? "quota" : "no_key"); return null; }
  const maxRetries = Math.min(3, Math.max(0, provider.max_retries ?? 1));
  for (let keyIdx = 0; keyIdx < keys.length; keyIdx++) {
    const k = keys[keyIdx]!;
    const hasMoreKeys = keyIdx < keys.length - 1;
    const plain = await decryptSecret(k.ciphertext, k.iv, secret);
    for (let attempt = 0; ; attempt++) {
      if (ctx.stream?.signal?.aborted) throw new AiStop("Stopped.");
      const reservation = await db.rpc("ai_key_reserve", { _key: k.id });
      if (reservation.error) {
        console.error("AI key quota reservation failed", reservation.error.message);
        throw new AiStop("AI key usage limits could not be checked. Please try again later.");
      }
      if (reservation.data !== "reserved") {
        ctx.onError(reservation.data === "quota" ? "quota" : "no_key");
        break;
      }
      if (ctx.stream?.signal?.aborted) throw new AiStop("Stopped.");
      const t0 = Date.now();
      const log = { task: ctx.task, feature: ctx.feature, provider: provider.name, provider_id: t.providerId, key_id: k.id, model: t.model, business_id: ctx.businessId, scope: t.scope,
        fallback: ctx.fallback, fallback_reason: ctx.fallback ? ctx.fallbackReason : null, source: t.scope === "business" ? "byok" : "platform", request_id: ctx.requestId, ...billingOwner(t.scope, ctx.businessId) };
      let r: Awaited<ReturnType<typeof providerGenerateFull>>;
      let emitted = false;
      let ttft: number | null = null;
      try {
        if (ctx.stream) {
          const hooks = ctx.stream;
          hooks.onRoute?.({ provider: provider.name, model: t.model, streaming: true });
          ctx.onProviderStart();
          const sr = await providerStreamFull(provider, plain, t.model, input, ctx.generation, { onDelta: (d) => { if (ttft === null && d.trim()) ttft = Date.now() - t0; if (hooks.onDelta(d) !== false) emitted = true; }, signal: hooks.signal, awaitCompletion: ctx.singleAttempt === true });
          if (!sr.streamed) ttft = null;
          r = sr;
        } else {
          ctx.onProviderStart();
          r = await providerGenerateFull(provider, plain, t.model, input, ctx.generation, undefined, ctx.singleAttempt === true);
        }
      } catch (e) {
        const msg = redactErrorText(e instanceof Error ? e.message : String(e));
        // Live writing: a user stop or a break after text arrived ends here. Never retry or fail over invisibly,
        // because that would restart or duplicate text the user is already reading.
        if (ctx.stream?.signal?.aborted) {
          await db.from("ai_call_logs").insert({ ...log, ok: false, ms: Date.now() - t0, error: "Stopped by the user", error_kind: "cancelled" }).then(() => {}, () => {});
          throw new AiStop("Stopped.");
        }
        if (emitted) {
          await recordModelOutcome(k.id, m.id, { ok: false, kind: "streaming" });
          await db.from("ai_call_logs").insert({ ...log, ok: false, ms: Date.now() - t0, error: msg, error_kind: classifyAiError(msg) }).then(() => {}, () => {});
          throw new AiStop(/truncated at its output-token limit/i.test(msg)
            ? "The answer reached its output limit. The partial text is kept; try asking for a shorter answer."
            : "The connection to the AI provider was interrupted. The text received so far is kept.");
        }
        if (isIncompleteAiOutput(msg)) {
          await db.from("ai_call_logs").insert({ ...log, ok: false, ms: Date.now() - t0, error: msg, error_kind: "incomplete_output" }).then(() => {}, () => {});
          throw new AiStop("The provider did not confirm a complete answer. Check request history before trying again.");
        }
        const kind = classifyAiError(msg);
        // Our own server couldn't check the address (nothing reached the provider): never pause the provider or key for everyone.
        const localFailure = isOwnServerNetworkFailure(msg);
        ctx.onError(kind);
        const nowIso = new Date().toISOString();
        const cooldown = keyCooldown(kind, Date.now());
        const errOps: PromiseLike<unknown>[] = [
          db.from("ai_call_logs").insert({ ...log, ok: false, ms: Date.now() - t0, error: msg, error_kind: kind }),
        ];
        if (!localFailure) {
          errOps.push(recordModelOutcome(k.id, m.id, { ok: false, kind }));
          if (!isTransientAiFailure(kind) && kind !== "invalid_request") {
            errOps.push(db.from("ai_model_key_tests").update({ test_status: kind === "model" ? "unsupported" : "failed", test_error: msg, tested_at: nowIso }).eq("key_id", k.id).eq("model_id", m.id));
          }
          if (shouldCountProviderFailure(kind)) {
            const cb = nextCircuitState(provider.consecutive_failures ?? 0);
            provider.consecutive_failures = cb.consecutive_failures;
            errOps.push(db.from("ai_providers").update({ consecutive_failures: cb.consecutive_failures, ...(cb.tripped ? { circuit_open_until: cb.circuit_open_until } : {}) }).eq("id", t.providerId));
          }
        }
        if (kind === "auth") errOps.push(db.from("ai_provider_keys").update({ last_test_ok: false, last_error: msg, last_test_at: nowIso }).eq("id", k.id));
        if (cooldown) errOps.push(db.from("ai_provider_keys").update({ cooldown_until: cooldown, last_error: msg }).eq("id", k.id));
        await Promise.allSettled(errOps);
        // Provider policy/access denials and credit failures are terminal, not a reason to rotate keys.
        const preflightRejected =
          localFailure ||
          /^Address not allowed:/i.test(msg) ||
          /^Provider connection failed:.*(?:fetch failed|ENOTFOUND|ECONNREFUSED|getaddrinfo|Address check unavailable)/i.test(msg);
        if (ctx.singleAttempt) {
          const delay = safeReviewRetryDelay(provider.protocol, msg, attempt, maxRetries, e instanceof ProviderResponseFailure ? e.retryAfterMs : null);
          if (delay !== null) {
            ctx.onProviderRejected();
            console.info("review_provider_retry", JSON.stringify({ requestId: ctx.requestId, businessId: ctx.businessId, provider: provider.name, model: t.model, attempt: attempt + 1, delayMs: delay, reason: kind, outcome: "rejected_before_writing" }));
            await new Promise(resolve => setTimeout(resolve, delay));
            continue;
          }
        }
        if (ctx.singleAttempt && (confirmedReviewRejection(provider.protocol, msg) || preflightRejected)) {
          if (hasMoreKeys && (preflightRejected || /^Provider error (401|402|403|429|5\d\d)(?::|$)/.test(msg))) {
            ctx.onProviderRejected();
            break;
          }
          throw new AiRequestRejected("The review writer could not accept this request. No review was written. You can choose to try again later.");
        }
        // Fail over cleanly to a remaining backup key/target on explicit unbilled HTTP rejections (402/403/429).
        // Unknown outcomes (timeouts, network drops, generic 5xx, mid-stream cuts) always stop below.
        const explicitStatus = Number(msg.match(/^Provider error (\d{3})\b/)?.[1] ?? 0);
        const explicitUnbilledRejection =
          explicitStatus === 402 ||
          explicitStatus === 403 ||
          explicitStatus === 429 ||
          ((explicitStatus === 0 || (explicitStatus >= 400 && explicitStatus < 500)) &&
            (kind === "quota" || kind === "blocked" || kind === "rate") &&
            !localFailure);
        if (!ctx.singleAttempt && explicitUnbilledRejection) {
          if (hasMoreKeys) break;
          if (ctx.hasMoreTargets) return null;
        }
        if (explicitStatus === 402 || explicitStatus === 403 || /error (402|403)\b/.test(msg)) throw new AiStop(/free tier.*not available|set up billing|paid tier/i.test(msg)
          ? "Google requires paid billing for this project before Gemini can generate text. Enable billing in Google AI Studio, then test your model again."
          : kind === "quota" ? "The provider requires billing or credits before this request can run. Check your provider account."
          : "The provider denied access to this model. Check provider permissions in AI settings before trying again.");
        if (ctx.singleAttempt) throw new AiStop("The original provider request ended without a saved answer. Check its status; no second call was made.");
        const next = afterError(kind, attempt, maxRetries);
        if (next === "stop") throw new AiStop(kind === "rate" ? "The provider is rate-limited. Please wait before trying again." : "The provider did not confirm the result. Check request history before starting a new request.");
        if (next === "retry") { await new Promise((resolve) => setTimeout(resolve, retryDelay(attempt))); continue; }
        if (next === "next_key") break;
        return null;
      }
      // Bookkeeping is separate: a failure here must never trigger a second (charged) generation.
      if (!r.text.trim()) {
        await db.from("ai_model_key_tests").update({ test_status: "failed", test_error: "The model returned an empty answer.", tested_at: new Date().toISOString() }).eq("key_id", k.id).eq("model_id", m.id);
        throw new AiStop("The model returned an empty answer and has been removed from available models. Test it again in AI settings.");
      }
      try {
        const cost = estimateCost(r.inputTokens, r.outputTokens, m.price_in_per_m ?? null, m.price_out_per_m ?? null);
        const doneOps: PromiseLike<unknown>[] = [
          recordModelOutcome(k.id, m.id, { ok: true, ms: Date.now() - t0, ttftMs: ttft }),
          db.from("ai_provider_keys").update({ last_success_at: new Date().toISOString() }).eq("id", k.id),
          db.from("ai_call_logs").insert({ ...log, ok: true, ms: Date.now() - t0, input_tokens: r.inputTokens, output_tokens: r.outputTokens, est_cost: cost }),
        ];
        if ((provider.consecutive_failures ?? 0) > 0 || provider.circuit_open_until) {
          doneOps.push(db.from("ai_providers").update({ consecutive_failures: 0, circuit_open_until: null }).eq("id", t.providerId));
        }
        if (ctx.businessId && cost) doneOps.push(addCost(db, ctx.businessId, cost));
        await Promise.allSettled(doneOps);
      } catch (e) { console.error("AI usage bookkeeping failed", e); }
      return r.text;
    }
  }
  return null;
}

async function addCost(db: Db, businessId: string, cost: number) {
  const r = await db.rpc("ai_add_business_cost", { _business_id: businessId, _cost: cost });
  if (r.data === true) {
    await Promise.all([
      db.from("audit_logs").insert({ business_id: businessId, action: "ai_budget.warning", details: { level: "80%" } }),
      db.from("notifications").insert({ business_id: businessId, kind: "ai_budget_warning", title: "AI monthly budget at 80%", body: "This business has used 80% of its monthly AI budget." }),
    ]);
  }
}

type FRow = FeatureRoute & { business_id: string | null; feature: string };

/** Picks targets from feature routes (business first, then platform, then legacy task routes) and runs them in order. */
type BuiltinInfo = { kind: "builtin"; fallback: boolean; fallbackReason: FallbackReason | null; generation: AiGenerationOverrides };
async function routedGenerate(input: string, effort: "low" | "medium", task: string, opts: AiCallOptions, requestId: string, onProviderStart: () => void, onProviderRejected: () => void = () => {}): Promise<string | BuiltinInfo> {
  const secret = process.env["AI_KEYS_SECRET"];
  const businessId = opts.businessId ?? null;
  const feature = opts.feature ?? task;
  const db = await adminDb();
  const [access, modePolicy] = await Promise.all([
    businessId ? businessGate(db, businessId, feature, opts.skipTaskRuntimeLimits === true) : Promise.resolve(null),
    !businessId ? loadModePolicy(db, null).catch(() => { throw new AiStop("AI is temporarily unavailable. Please try again later."); }) : Promise.resolve(null),
  ]);
  if (!businessId && modePolicy && !modePolicy.enabled.managed) {
    throw new AiStop("Admin-Managed AI is switched off for admin accounts. Switch it on in AI Access Management.");
  }
  let branchSettings: BranchSettings | null = null;
  const branchId = opts.branchId ?? null;
  if (branchId) {
    if (!businessId) throw new AiStop("A branch needs its business context.");
    const [branch, setting] = await Promise.all([
      db.from("branches").select("id").eq("id", branchId).eq("business_id", businessId).maybeSingle(),
      db.from("business_ai_branch_settings").select("key_strategy, routes").eq("business_id", businessId).eq("branch_id", branchId).maybeSingle(),
    ]);
    if (branch.error || !branch.data) throw new AiStop("This branch does not belong to this business.");
    if (setting.error) throw new AiStop("Branch AI settings could not be loaded.");
    if (setting.data) branchSettings = branchSettingsSchema.parse(setting.data);
  }
  const effectiveMode = access ? effectiveStoredMode(access) : null;
  const usesOwnKeys = !!access && access.allow_byok && (effectiveMode !== "platform" || !access.allow_platform);
  const usesPlatformKeys = !access || (access.allow_platform && effectiveMode !== "byok");
  const { resolveEffectiveAiPolicyForCall } = await import("./ai-custom-policy.server");
  const [fr, legacy, st, bk, loadedPolicy] = await Promise.all([
    db.from("ai_feature_routes").select("*").in("feature", aiRouteFeatureCandidates(feature)),
    db.from("ai_routes").select("*").in("task", [task, "default"]),
    db.from("ai_platform_settings").select("strategy, platform_fallback_enabled, fallback_provider_id, fallback_model, hybrid_order, model_selection, min_success_rate").eq("id", 1).maybeSingle(),
    businessId && usesOwnKeys
      ? readAllPages<OwnKeyRef>((from, to) =>
          db
            .from<OwnKeyRef>("ai_provider_keys")
            .select("provider_id, priority, active, last_test_ok")
            .eq("business_id", businessId)
            .eq("scope", "business")
            .order("id")
            .range(from, to),
        ).then((data) => ({ data }))
      : Promise.resolve({ data: [] as OwnKeyRef[] }),
    resolveEffectiveAiPolicyForCall(db, businessId, feature).catch(() => null),
  ]);
  const rows = (fr.data ?? []) as FRow[];
  // Always inspect platformRoute so byok_policy ("off" / "required") still governs BYOK businesses;
  // usesPlatformKeys gates execution/auto-pooling on platform keys and built-in fallback.
  const adminFeatureRow = rows.find((r) => r.feature === feature && r.business_id === null) ?? rows.find((r) => r.feature !== feature && r.business_id === null) ?? null;
  const explicitBuiltinPlatformRoute = !!adminFeatureRow && adminFeatureRow.provider_id === null && !adminFeatureRow.backup_provider_id;
  let platformRoute: FeatureRoute | null = adminFeatureRow;
  if (!platformRoute) {
    const list = (legacy.data ?? []) as Route[];
    const r = list.find((x) => x.task === task && x.active) ?? list.find((x) => x.task === "default" && x.active);
    if (r?.provider_id && r.model) platformRoute = { provider_id: r.provider_id, model: r.model, backup_provider_id: null, backup_model: "", byok_policy: "optional", fallback_to_builtin: r.fallback_to_builtin };
  }
  const settings = (st.data ?? {}) as { model_selection?: string; min_success_rate?: number; strategy?: string; platform_fallback_enabled?: boolean; fallback_provider_id?: string | null; fallback_model?: string | null; hybrid_order?: string | null };
  // Admin's chosen platform backup model fills the gap when a feature has no platform route (unless Admin explicitly pinned Built-in AI).
  if (usesPlatformKeys && !platformRoute && !explicitBuiltinPlatformRoute && settings.fallback_provider_id && settings.fallback_model) {
    platformRoute = { provider_id: settings.fallback_provider_id, model: settings.fallback_model, backup_provider_id: null, backup_model: "", byok_policy: "optional", fallback_to_builtin: true };
  }
  let businessRoute: FeatureRoute | null = businessId && usesOwnKeys ? (rows.find((r) => r.feature === feature && r.business_id === businessId) ?? rows.find((r) => r.feature !== feature && r.business_id === businessId) ?? null) : null;
  const branchRoute = usesOwnKeys ? (branchSettings?.routes[feature] ?? (feature === "review_reply" ? branchSettings?.routes["growth"] : undefined)) : undefined;
  const branchKeyGroup = branchRoute?.key_group ?? "";
  const hasExplicitBranchRoute = Boolean(branchRoute?.provider_id && branchRoute.model);
  if (hasExplicitBranchRoute && branchRoute) businessRoute = { ...branchRoute, byok_policy: "optional", fallback_to_builtin: true };
  if (usesOwnKeys && !businessRoute && access?.default_provider && access.default_model) businessRoute = { provider_id: access.default_provider, model: access.default_model, backup_provider_id: access.fallback_provider, backup_model: access.fallback_model, byok_policy: "optional", fallback_to_builtin: true };
  const ownKeys = usesOwnKeys ? ((bk.data ?? []) as OwnKeyRef[]) : [];
  const verifiedOwn = verifiedKeyProviders(ownKeys);
  const { platform: platformPolicy, business: businessPolicy, effective } = loadedPolicy ?? {
    platform: { allowBuiltinFallback: settings.platform_fallback_enabled ?? true },
    business: null as { useCustom?: boolean; allowBuiltinFallback?: boolean } | null,
    effective: {
      selectionMode: (settings.model_selection === "manual" ? "manual" : settings.model_selection === "balanced" ? "balanced" : "fastest") as "manual" | "fastest" | "balanced",
      strictSingleModel: settings.model_selection === "fastest",
      maxPoolSize: settings.model_selection === "fastest" ? 1 : 5,
      minSuccessRate: settings.min_success_rate ?? 80,
      maxLatencyMs: null as number | null,
      requestTimeoutMs: null as number | null,
      speedMetric: "ttft" as const,
      weights: { speed: 60, reliability: 30, cost: 10 },
      fallbackOrder: resolveHybridOrder(access?.hybrid_order, settings.hybrid_order),
      allowBuiltinFallback: settings.platform_fallback_enabled ?? true,
      source: "platform" as const,
    },
  };
  // Hybrid always keeps failover open between tiers instead of locking to 1 single model.
  const fastestOnly = effective.strictSingleModel && effective.selectionMode !== "manual" && effectiveMode !== "hybrid";
  let ownPoolFilled = false;
  if (effective.selectionMode !== "manual") {
    const { fastestModelPool } = await import("./ai-speed.server");
    const rank = {
      selection: effective.selectionMode,
      minSuccessRate: effective.minSuccessRate,
      limit: effective.maxPoolSize,
      speedMetric: effective.speedMetric,
      maxLatencyMs: effective.maxLatencyMs,
      weights: effective.weights,
    };
    const [platPool, ownPool] = await Promise.all([
      usesPlatformKeys && !explicitBuiltinPlatformRoute ? fastestModelPool(db, "platform", null, null, rank) : Promise.resolve([]),
      businessId && usesOwnKeys && !hasExplicitBranchRoute ? fastestModelPool(db, "business", businessId, access, { ...rank, branchId, keyGroup: branchKeyGroup }) : Promise.resolve([]),
    ]);
    if (platPool.length) platformRoute = { ...(platformRoute ?? { provider_id: null, model: "", backup_provider_id: null, backup_model: "", byok_policy: "optional", fallback_to_builtin: effective.allowBuiltinFallback }), model_pool: platPool, ordered: true };
    if (ownPool.length) {
      businessRoute = { ...(businessRoute ?? { provider_id: null, model: "", backup_provider_id: null, backup_model: "", byok_policy: "optional", fallback_to_builtin: effective.allowBuiltinFallback }), model_pool: ownPool, ordered: true };
      ownPoolFilled = true;
    }
  }
  // Only fall back to manual own-key resolution when auto-speed pooling didn't already populate working models.
  if (businessId && usesOwnKeys && verifiedOwn.length && !ownPoolFilled) {
    const scopeOpts = { branchId, keyGroup: branchKeyGroup };
    const routeUsable = !!businessRoute?.provider_id
      && verifiedOwn.includes(businessRoute.provider_id)
      && (await isOwnRouteRunnable(db, businessId, businessRoute.provider_id, businessRoute.model, access, scopeOpts).catch(() => false));
    if (!routeUsable) {
      const auto = await resolveOwnKeyRoute(db, businessId, access, ownKeys, scopeOpts).catch(() => null);
      if (auto) {
        businessRoute = {
          provider_id: auto.providerId,
          model: auto.model,
          backup_provider_id: auto.backupProviderId,
          backup_model: auto.backupModel,
          ...(auto.pool?.length ? { model_pool: auto.pool, ordered: true } : {}),
          byok_policy: "optional",
          fallback_to_builtin: true,
        };
      }
    }
  }
  const hybridOrder = resolveHybridOrder(access?.hybrid_order, effective.fallbackOrder);
  const managedFirst = !!access && hybridOrder === "managed_first" && effectiveMode === "hybrid";
  const platformFallback =
    usesPlatformKeys && settings.fallback_provider_id && settings.fallback_model
      ? { providerId: settings.fallback_provider_id, model: settings.fallback_model }
      : null;
  const policyAllowsBuiltin = platformPolicy.allowBuiltinFallback && (businessPolicy?.useCustom && businessPolicy.allowBuiltinFallback !== undefined ? businessPolicy.allowBuiltinFallback : true);
  const platformBackupOn = settings.platform_fallback_enabled ?? true;
  const builtinFallbackEnabled = effectiveMode === "hybrid" ? platformBackupOn && policyAllowsBuiltin : platformBackupOn && effective.allowBuiltinFallback;
  const plan = planTargets({
    businessRoute,
    platformRoute,
    platformFallback,
    allowByok: !!access?.allow_byok,
    allowPlatform: access ? access.allow_platform : true,
    isBusiness: !!access,
    hasBusinessKeys: ownKeys.some((k) => k.active),
    hasSavedKeys: ownKeys.length > 0,
    preferredMode: effectiveMode,
    platformFallbackEnabled: platformBackupOn,
    builtinFallbackEnabled,
    requestId,
    hybridOrder,
    fastestOnly,
  });
  if (plan.reason && !plan.targets.length) throw new AiStop(plan.reason);
  const rawGeneration = aiGenerationOverrides(access?.taskRuntime);
  // Apply natural creative sampling for customer-facing reviews and replies when the owner
  // hasn't configured an explicit temperature (keeps structured/extraction tasks deterministic).
  const defaultTemp = feature === "review" ? 0.9 : feature === "review_reply" ? 0.85 : undefined;
  const generation: AiGenerationOverrides = {
    ...rawGeneration,
    ...(rawGeneration.temperature === undefined && defaultTemp !== undefined ? { temperature: defaultTemp } : {}),
    ...(rawGeneration.reasoningEffort === undefined ? { reasoningEffort: effort } : {}),
  };
  let reason: FallbackReason | null = plan.fallbackReason ?? null;
  let ownTried = false;
  let platTried = false;
  let lastErrorKind: string | null = null;
  let lastModel: string | null = null;
  // A provider that explicitly refused before writing (busy, rate-limited) produced no text and no charge,
  // so the business's next allowed writer may take the request. Timeouts and unclear outcomes never do.
  let rejected: AiRequestRejected | null = null;
  if (!secret && plan.targets.length > 0) {
    console.error("AI_KEYS_SECRET is missing — cannot decrypt Master Admin or business provider keys.");
    if (!plan.builtin || !builtinAiConfigured()) {
      throw new AiStop("AI provider keys cannot be decrypted because AI_KEYS_SECRET is missing on the server.");
    }
  }
  if (secret) {
    for (let idx = 0; idx < plan.targets.length; idx++) {
      const t = plan.targets[idx]!;
      const hasMoreTargets = idx < plan.targets.length - 1 || (plan.builtin && builtinAiConfigured());
      // Own keys are primary unless Hybrid is set to try admin-managed models first.
      const isFallback = !!access && (managedFirst ? t.scope === "business" : t.scope === "platform" && effectiveMode !== "platform");
      let text: string | null;
      try {
      text = await tryTarget(db, secret, t, input, { task, feature, businessId, branchId, keyGroup: branchKeyGroup, fallback: isFallback, fallbackReason: reason, stream: opts.stream, strategy: t.scope === "business" ? resolveBranchStrategy(String((access as (typeof access & { key_strategy?: string }))?.key_strategy ?? "priority"), branchSettings) : settings.strategy ?? "priority", requestId, generation, access, onProviderStart, onProviderRejected, singleAttempt: opts.singleAttempt ?? false, hasMoreTargets, timeoutOverrideMs: effective.requestTimeoutMs,
        onError: (kind) => {
          const priorityKinds = new Set(["auth", "quota", "rate", "blocked", "model", "not_found"]);
          if (!lastErrorKind || priorityKinds.has(kind) || !priorityKinds.has(lastErrorKind)) {
            lastErrorKind = kind;
            lastModel = t.model;
          }
          if (t.scope === "business") {
            ownTried = true;
            if (!managedFirst) reason = reasonFromError(kind);
          } else {
            platTried = true;
            if (managedFirst || !reason) reason = reasonFromError(kind);
          }
        } });
      } catch (e) {
        if (!(opts.singleAttempt && e instanceof AiRequestRejected)) throw e;
        rejected = e;
        onProviderRejected();
        continue;
      }
      if (text) return text;
      if (t.scope === "business" && !ownTried) { ownTried = true; if (!managedFirst) reason = reason ?? "key_failed"; }
      if (t.scope === "platform" && !platTried) { platTried = true; if (managedFirst && !reason) reason = "key_failed"; }
    }
  }
  if (!plan.builtin || !builtinAiConfigured()) {
    if (rejected) throw rejected;
    console.error("AI routes failed", feature, JSON.stringify({ lastErrorKind, lastModel, targets: plan.targets.length, builtinConfigured: builtinAiConfigured() }));
    throw new AiStop(routeFailureMessage({ lastErrorKind, lastModel, ownKeyOnly: !!access && (!access.allow_platform || effectiveMode === "byok") }));
  }
  return { kind: "builtin", fallback: !!access && effectiveMode !== "platform", fallbackReason: access ? reason : null, generation };
}

/** Runs one text generation and returns the plain output text. Pass businessId so business limits and keys apply.
 * Pass requestKey (a per-action id) so a repeated click reuses the finished answer instead of paying twice. */
export async function hashIdempotencyKey(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return `ai_${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function generateText(rawInput: string, effort: "low" | "medium" = "low", task = "default", opts: AiCallOptions = {}): Promise<string> {
  // Always-on place-name protection for every review/reply writing feature, current and future.
  const places = opts.businessId && (opts.protectPlaces || needsPlaceProtection(opts.feature ?? task)) ? await loadProtectedPlaces(await adminDb(), opts.businessId) : null;
  const input = places ? withPlaceProtection(rawInput, places) : rawInput;
  const suppliedRequestKey = opts.requestKey && /^[A-Za-z0-9_-]{16,100}$/.test(opts.requestKey) ? opts.requestKey : null;
  const requestId = suppliedRequestKey ?? crypto.randomUUID();
  const prompt = applyAiTaskPreferences(input, opts.taskSettings);
  const idemKey = suppliedRequestKey ? await hashIdempotencyKey(`${opts.businessId ?? "-"}\u0000${opts.branchId ?? "-"}\u0000${task}\u0000${opts.feature ?? task}\u0000${effort}\u0000${suppliedRequestKey}\u0000${prompt}`) : null;
  const guardedDb = opts.businessId ? await adminDb() : null;
  // Avoid an extra serial RPC round-trip when there is no idempotency claim; businessGate checks task runtime directly.
  if (idemKey && guardedDb && opts.businessId) {
    const feature = opts.feature ?? task;
    const taskFeature = legacyTaskSettingsFeature(feature);
    const { data: enabled, error } = await guardedDb.rpc("business_ai_task_enabled", { _business_id: opts.businessId, _feature: taskFeature });
    if (error) { console.error("AI task setting check failed", error.message); throw new AiStop("AI is temporarily unavailable. Please try again later."); }
    if (enabled === false) throw new AiStop("This AI task is turned off for this business.");
  }
  if (idemKey) {
    // Publish the exact post-protection identity before claiming or starting inference.
    await opts.onRequestClaim?.(idemKey);
    const db = guardedDb ?? await adminDb();
    const claimResult = await db.rpc("claim_ai_idempotency", { _request_key: idemKey, _business_id: opts.businessId ?? null, _feature: opts.feature ?? task });
    if (claimResult.error) {
      console.error("AI request claim failed", claimResult.error.message);
      throw new Error("This AI request couldn't be safely confirmed. Start a new request instead of repeating it.");
    }
    const claim = resolveAiRequestClaim(claimResult.data);
    if (claim.kind === "cached") {
      opts.stream?.onDelta(claim.text);
      return claim.text;
    }
    if (claim.kind === "blocked") throw new Error("This AI request is already running or its result is unknown. Do not repeat the same request.");
  }
  let providerStarted = false;
  let text: string;
  try {
    text = await generateUncached(input, effort, task, opts, requestId, () => {
      if (opts.singleAttempt && providerStarted) throw new AiStop("This review already started. No duplicate provider call was made.");
      providerStarted = true; opts.onProviderStart?.();
    }, () => { providerStarted = false; });
    if (places) text = repairPlaceSpellings(text, places);
  } catch (error) {
    if (idemKey && canReleaseAiRequestClaim(providerStarted)) {
      try {
        const db = await adminDb();
        const released = await db.from("ai_idempotency").delete().eq("request_key", idemKey).eq("status", "running");
        if (released.error) throw new Error(released.error.message);
      } catch (releaseError) {
        console.error("AI request lock could not be cleared before inference", releaseError);
        throw new Error("The AI request did not start, but its duplicate-protection lock could not be cleared. Use a new request instead.");
      }
    }
    throw error;
  }
  if (idemKey) {
    const db = await adminDb();
    const { data: saved, error } = await db.from("ai_idempotency").update({ status: "done", result: text }).eq("request_key", idemKey).eq("status", "running").select("request_key").maybeSingle();
    if (error || !saved) {
      console.error("AI request completion save failed", error?.message ?? "claim was not running");
      throw new Error("The AI answer was created, but its completion couldn't be saved. Do not repeat this request.");
    }
    const cleanup = await db.from("ai_idempotency").delete().eq("status", "done").lt("created_at", new Date(Date.now() - 86_400_000).toISOString());
    if (cleanup.error) console.error("Completed AI request cleanup failed", cleanup.error.message);
  }
  return text;
}

async function generateUncached(input: string, effort: "low" | "medium", task: string, opts: AiCallOptions, requestId: string, onProviderStart: () => void, onProviderRejected: () => void = () => {}): Promise<string> {
  const t0 = Date.now();
  let info: BuiltinInfo | null = null;
  const prompt = applyAiTaskPreferences(input, opts.taskSettings);
  try {
    const routed = await routedGenerate(prompt, effort, task, opts, requestId, onProviderStart, onProviderRejected).catch((e): BuiltinInfo => {
      if (e instanceof AiStop) throw e;
      console.error("AI route lookup failed", e);
      // Business calls must not skip their limits because routing broke.
      if (opts.businessId) throw new Error("AI is temporarily unavailable. Please try again later.");
      return { kind: "builtin", fallback: false, fallbackReason: null, generation: {} };
    });
    if (typeof routed === "string") return routed;
    info = routed;
    const builtinConfig = resolveBuiltinAiConfig(TEXT_MODEL);
    const resolvedBuiltinModel = builtinConfig?.model ?? TEXT_MODEL;
    if (opts.stream) {
      const hooks = opts.stream;
      hooks.onRoute?.({ provider: builtinConfig ? `Built-in AI (${builtinConfig.provider})` : "Built-in AI", model: resolvedBuiltinModel, streaming: true });
      const controller = new AbortController();
      const parentSignal = hooks.signal;
      const onAbort = () => controller.abort();
      if (parentSignal) {
        if (parentSignal.aborted) controller.abort();
        else parentSignal.addEventListener("abort", onAbort, { once: true });
      }
      let text = ""; let usage: unknown = null; let completed = false; let truncated = false;
      try {
        if (parentSignal?.aborted) throw new Error("Stopped.");
        onProviderStart();
        const events = await streamResponse({
          model: TEXT_MODEL,
          input: prompt,
          reasoning: { effort },
          ...(info.generation.temperature !== undefined ? { temperature: info.generation.temperature } : {}),
          ...(info.generation.maxTokens ? { max_output_tokens: info.generation.maxTokens } : {}),
        }, { signal: controller.signal, maxRetries: 0 });
        for await (const ev of events) {
          const e = ev as { type?: string; delta?: string; response?: { usage?: unknown; incomplete_details?: { reason?: string } | null } };
          if (e.type === "response.output_text.delta" && e.delta) { text += e.delta; hooks.onDelta(e.delta); }
          else if (e.type === "response.completed") { completed = true; usage = e.response?.usage ?? null; }
          else if (e.type === "response.incomplete") truncated = e.response?.incomplete_details?.reason === "max_output_tokens";
        }
      } catch (e) {
        // The outer handler logs the failure once.
        if (parentSignal?.aborted) throw new Error("Stopped.");
        if (truncated) throw new Error("The answer reached its output-token limit. The partial text is kept; try asking for a shorter answer.");
        if (text) throw new Error("The connection to the AI was interrupted. The text received so far is kept.");
        throw e;
      } finally {
        parentSignal?.removeEventListener("abort", onAbort);
      }
      const outcomeError = providerStreamOutcomeError({ completed, truncated, text });
      if (outcomeError) {
        if (truncated) throw new Error("The answer reached its output-token limit. The partial text is kept; try asking for a shorter answer.");
        throw new Error(outcomeError);
      }
      void logBuiltin(task, opts, Date.now() - t0, usage, info, requestId, null, resolvedBuiltinModel);
      return text.trim();
    }
    onProviderStart();
    const r = await generateResponse({
      model: TEXT_MODEL,
      input: prompt,
      reasoning: { effort },
      ...(info.generation.temperature !== undefined ? { temperature: info.generation.temperature } : {}),
      ...(info.generation.maxTokens ? { max_output_tokens: info.generation.maxTokens } : {}),
    });
    if (r.status !== "completed") {
      if (r.incomplete_details?.reason === "max_output_tokens") throw new Error("The answer reached its output-token limit. Please try a shorter request.");
      throw new Error("The built-in AI did not confirm a complete answer. Check request history before trying again.");
    }
    const parts: string[] = [];
    for (const item of r.output ?? []) {
      if (item.type === "message") {
        for (const c of item.content ?? []) {
          if (c.type === "output_text") parts.push(c.text);
        }
      }
    }
    const text = parts.join("").trim();
    if (!text) throw new Error("The AI returned an empty answer. Please try again.");
    void logBuiltin(task, opts, Date.now() - t0, r.usage, info, requestId, null, resolvedBuiltinModel);
    return text;
  } catch (e) {
    if (info) void logBuiltin(task, opts, Date.now() - t0, null, info, requestId, redactErrorText(e instanceof Error ? e.message : String(e)), resolveBuiltinAiConfig(TEXT_MODEL)?.model ?? TEXT_MODEL);
    if (e instanceof GatewayError) {
      console.error("AI gateway error", e.code, e.httpStatus);
      throw new Error(friendlyGatewayErrorMessage(e.code, e.httpStatus));
    }
    throw e;
  }
}

/** Built-in AI calls are logged too (successes and failures), so usage screens show every request (cost is not known here). */
async function logBuiltin(task: string, opts: AiCallOptions, ms: number, usage: unknown, info: BuiltinInfo, requestId: string, error: string | null, modelName: string = TEXT_MODEL) {
  try {
    const u = (usage ?? {}) as { input_tokens?: number; output_tokens?: number };
    const db = await adminDb();
    await db.from("ai_call_logs").insert({ task, feature: opts.feature ?? task, provider: "Built-in AI", model: modelName, business_id: opts.businessId ?? null, scope: "platform",
      ok: !error, ms, input_tokens: u.input_tokens ?? null, output_tokens: u.output_tokens ?? null, source: "builtin", ...billingOwner("builtin", opts.businessId ?? null), fallback: info.fallback, fallback_reason: info.fallbackReason,
      request_id: requestId, ...(error ? { error: error.slice(0, 500), error_kind: classifyAiError(error) } : {}) });
  } catch (e) { console.error("built-in AI log failed", e); }
}
