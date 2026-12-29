// Real model test: one tiny generation with a stored key. Saves the result on the model (ok / failed / unsupported).
// Never marks a model working without a real answer from the provider.
import { classifyAiError, isTransientAiFailure, redactErrorText } from "./ai-hub-rules";
import { modelTestResponseValid, modelTestStatus, testMayEnable } from "./ai-features";
import { isTestableTextModel } from "./ai-model-runs";
import { modelTestStages } from "./ai-test-stages";
import { redactDiagnosticText } from "./ai-diagnostic-redaction";
import type { UntypedDbClient } from "./untyped-db";
import type { ProviderRow } from "./ai-providers.server";

type Db = UntypedDbClient;
type TestModelRow = { id: string; provider_id: string; model_id: string; status: string; model_type: string };
type TestKeyRow = { id: string; provider_id: string; ciphertext: string; iv: string; scope: string; business_id: string | null; rotated_at: string | null; discovery_status: string | null };
type TestProviderRow = ProviderRow & { id: string; name: string; deleted_at: string | null; catalogue_only: boolean; business_owned: boolean; business_id: string | null };
export type ModelTestStageStatus = "ok" | "failed" | "untested";
export type ModelTestResult = {
  ok: boolean; status: "ok" | "failed" | "unsupported"; provider: string; model: string; actualModel: string;
  ms: number; ttftMs: number | null; httpStatus: number | null; inputTokens: number | null; outputTokens: number | null;
  testedAt: string; error: string; errorKind: string | null; sample: string; enabled: boolean;
  stages: { auth: ModelTestStageStatus; discovery: ModelTestStageStatus; modelAccess: ModelTestStageStatus; generation: ModelTestStageStatus };
};

function checked(result: { error: { message: string } | null }, step = "write") {
  if (result.error) {
    console.error("Model test DB save failed", { step, error: result.error.message });
    throw new Error("Model test results could not be saved. Do not repeat the request; check request history.");
  }
}

export async function runModelTest(db: Db, modelRowId: string, keyId: string, opts: { businessId: string | null; scope: "platform" | "business"; timeoutMs?: number }): Promise<ModelTestResult> {
  const secret = process.env["AI_KEYS_SECRET"];
  if (!secret) throw new Error("AI keys can't be used right now (encryption secret missing).");
  const { data: m } = await db.from<TestModelRow>("ai_models").select("id, provider_id, model_id, status, model_type").eq("id", modelRowId).maybeSingle();
  if (!m) throw new Error("Model not found");
  let kq = db.from<TestKeyRow>("ai_provider_keys").select("id, provider_id, ciphertext, iv, scope, business_id, rotated_at, discovery_status").eq("id", keyId).eq("provider_id", m.provider_id);
  kq = kq.eq("scope", opts.scope);
  kq = opts.scope === "business" ? kq.eq("business_id", opts.businessId) : kq.is("business_id", null);
  const { data: k } = await kq.maybeSingle();
  if (!k) throw new Error("Pick a key for this model's provider.");
  const { data: pRaw } = await db.from<TestProviderRow>("ai_providers").select("*").eq("id", m.provider_id).maybeSingle();
  if (!pRaw || pRaw.deleted_at || pRaw.catalogue_only || (pRaw.business_owned && pRaw.business_id !== opts.businessId)) throw new Error("Provider not available in this scope");
  const p: TestProviderRow = opts.timeoutMs ? { ...pRaw, timeout_ms: Math.min(pRaw.timeout_ms ?? opts.timeoutMs, opts.timeoutMs) } : pRaw;
  const { decryptSecret } = await import("./ai-crypto");
  const { providerStreamFull } = await import("./ai-providers.server");
  if (!isTestableTextModel(m)) throw new Error("Choose an approved or pending text-generation model.");
  const shared = opts.scope === "platform" || p.business_owned;
  const previousResult = await db.from("ai_model_key_tests").select("test_status, tested_at, key_version, avg_latency_ms").eq("key_id", k.id).eq("model_id", m.id).maybeSingle();
  checked(previousResult, "load_previous");
  const previous = previousResult.data as { test_status: string; tested_at: string | null; key_version: string | null; avg_latency_ms: number | null } | null;
  const previousVerified = previous?.test_status === "ok" && previous.key_version === k.rotated_at;
  if (!previousVerified) {
    checked(await db.from("ai_model_key_tests").upsert({ key_id: k.id, model_id: m.id, scope: opts.scope, business_id: opts.businessId, key_version: k.rotated_at, test_status: "testing", test_error: null }, { onConflict: "key_id,model_id" }));
    if (shared) checked(await db.from("ai_models").update({ test_status: "testing", test_error: null }).eq("id", m.id));
  }
  const t0 = Date.now();
  let ok = false; let error = ""; let sample = ""; let actualModel = String(m.model_id); let httpStatus: number | null = null;
  let kind: ReturnType<typeof classifyAiError> | null = null; let inTok: number | null = null; let outTok: number | null = null;
  let ttft: number | null = null;
  try {
    // Streamed so the time until the first words arrive (TTFT) is measured, not only the total time.
    const r = await providerStreamFull(p, await decryptSecret(k.ciphertext, k.iv, secret), m.model_id, "Reply with exactly: AI CONNECTION SUCCESSFUL", {},
      { onDelta: (d) => { if (ttft === null && d.trim()) ttft = Date.now() - t0; } });
    if (!r.streamed) ttft = null;
    ok = modelTestResponseValid(r.text); sample = r.text.trim().slice(0, 500); inTok = r.inputTokens; outTok = r.outputTokens;
    actualModel = r.actualModel ?? String(m.model_id); httpStatus = r.httpStatus ?? 200;
    if (!ok) error = "The model didn't return the requested test response.";
  } catch (e) {
    error = redactErrorText(e instanceof Error ? e.message : String(e)); kind = classifyAiError(error);
    const mStatus = error.match(/error (\d{3})/i)?.[1];
    if (mStatus) httpStatus = Number(mStatus);
  }
  const ms = Date.now() - t0;
  const status = modelTestStatus(ok, kind);
  const preserveVerified = !ok && kind !== null && isTransientAiFailure(kind) && previousVerified;
  const savedStatus = preserveVerified ? "ok" : status;
  const enable = ok && testMayEnable({ scope: opts.scope, modelStatus: m.status, providerBusinessOwned: !!p.business_owned, providerBusinessId: p.business_id ?? null, businessId: opts.businessId });
  const now = new Date().toISOString();
  const { nextLatency } = await import("./ai-features");
  checked(await db.from("ai_model_key_tests").upsert({
    key_id: k.id,
    model_id: m.id,
    scope: opts.scope,
    business_id: opts.businessId,
    key_version: k.rotated_at,
    test_status: savedStatus,
    test_error: preserveVerified ? null : error || null,
    tested_at: preserveVerified ? previous?.tested_at ?? now : now,
    ...(ok ? { avg_latency_ms: nextLatency(previous?.avg_latency_ms ?? null, ms), last_latency_ms: ms, speed_checked_at: now } : {}),
  }, { onConflict: "key_id,model_id" }), "upsert_key_test");
  if (shared && !preserveVerified) checked(await db.from("ai_models").update({ test_status: status, test_ok: ok, test_error: error || null, last_tested_at: now, tested_key_id: k.id, ...(enable ? { status: "enabled" } : !ok && m.status === "enabled" ? { status: "pending" } : {}) }).eq("id", m.id), "update_model");
  const { recordModelOutcome } = await import("./ai-health.server");
  await recordModelOutcome(k.id, m.id, { ok, ms, ttftMs: ttft, kind: ok ? null : kind ?? "invalid_answer" });
  if (ok) checked(await db.from("ai_provider_keys").update({ last_test_ok: true, last_test_at: now, last_success_at: now, last_error: "" }).eq("id", k.id), "update_key_ok");
  else if (kind === "auth") checked(await db.from("ai_provider_keys").update({ last_test_ok: false, last_test_at: now, last_error: error, active: false }).eq("id", k.id), "update_key_auth");
  checked(await db.from("ai_call_logs").insert({ task: "model_test", feature: "test", provider: p.name, provider_id: p.id, key_id: k.id, model: m.model_id, business_id: opts.businessId, scope: opts.scope,
    ok, ms, error: error || "", error_kind: kind ?? "", is_test: true, input_tokens: inTok, output_tokens: outTok, source: opts.scope === "business" ? "byok" : "platform" }), "insert_call_log");
  const stages = modelTestStages(ok, kind, k.discovery_status);
  return { ok, status, provider: String(p.name), model: String(m.model_id), actualModel, ms, ttftMs: ttft, httpStatus, inputTokens: inTok, outputTokens: outTok, testedAt: now, error, errorKind: kind, sample, enabled: enable, stages };
}
