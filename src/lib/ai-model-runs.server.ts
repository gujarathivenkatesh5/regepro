import { readAllPages } from "./complete-read";
import { assignTestedModels, modelRunItems, modelRunMustPause, modelRunReservationExpired, type ModelRunProgress, type RunCandidate, type RunItem, type RunKey } from "./ai-model-runs";
import { classifyAiError, isCircuitOpen, isRunnableTextGenerationModel, redactErrorText, type BusinessAiAccess } from "./ai-hub-rules";
import { runModelTest } from "./ai-model-test.server";
import { asUntypedDb } from "./untyped-db";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type Db = Pick<SupabaseClient<Database>, "from" | "rpc">;
type RunRow = { id: string; created_by: string; business_id: string | null; provider_id: string | null; status: string; items: RunItem[]; next_offset: number; tested: number; passed: number; failed: number; skipped: number; working: number; assigned: number; safe_error: string | null; updated_at: string };
const columns = "id,created_by,business_id,provider_id,status,items,next_offset,tested,passed,failed,skipped,working,assigned,safe_error,updated_at";
function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(redactErrorText(r.error.message));
  return r.data;
}
function progress(j: RunRow): ModelRunProgress {
  return { id: j.id, status: j.status, total: j.items.length, processed: j.next_offset, tested: j.tested, passed: j.passed, failed: j.failed, skipped: j.skipped, working: j.working, assigned: j.assigned, error: j.safe_error };
}
async function load(db: Db, actor: string, businessId: string | null, id: string): Promise<RunRow> {
  let q = db.from("ai_model_test_runs").select(columns).eq("id", id).eq("created_by", actor);
  q = businessId ? q.eq("business_id", businessId) : q.is("business_id", null);
  const j = check(await q.single()) as RunRow | null;
  if (!j) throw new Error("This model test run is not available to your account.");
  return j;
}
export async function latestModelRun(db: Db, actor: string, businessId: string | null): Promise<ModelRunProgress | null> {
  let q = db.from("ai_model_test_runs").select(columns).eq("created_by", actor);
  q = businessId ? q.eq("business_id", businessId) : q.is("business_id", null);
  const j = check(await q.order("created_at", { ascending: false }).limit(1).maybeSingle()) as RunRow | null;
  if (j && modelRunReservationExpired(j.status, j.updated_at)) {
    const paused = check(await db.from("ai_model_test_runs").update({ status: "paused", lease: null, safe_error: "The reserved request stopped reporting progress. Its outcome is unknown; check provider history before authorizing a new test.", updated_at: new Date().toISOString() }).eq("id", j.id).eq("created_by", actor).eq("status", "running").eq("updated_at", j.updated_at).select(columns).maybeSingle()) as RunRow | null;
    if (paused) return progress(paused);
    return progress(await load(db, actor, businessId, j.id));
  }
  return j ? progress(j) : null;
}
async function eligible(db: Db, businessId: string | null, providerId: string | null) {
  const scope = businessId ? "business" : "platform";
  const keys = await readAllPages<RunKey & { rotated_at?: string | null }>((from, to) => {
    let q = db.from("ai_provider_keys").select("id,provider_id,active,priority,allowed_models,rotated_at").eq("scope", scope).eq("active", true).order("id");
    q = businessId ? q.eq("business_id", businessId) : q.is("business_id", null);
    if (providerId) q = q.eq("provider_id", providerId);
    return q.range(from, to);
  });
  const providers = await readAllPages<{ id: string; business_owned: boolean; business_id: string | null; active: boolean; circuit_open_until: string | null }>((from, to) => db.from("ai_providers").select("id,business_owned,business_id,active,circuit_open_until").eq("catalogue_only", false).is("deleted_at", null).order("id").range(from, to));
  const allowed = new Set(providers.filter((p) => !isCircuitOpen(p.circuit_open_until) && (businessId ? (!p.business_owned || (p.business_id === businessId && p.active)) : !p.business_owned && p.active)).map((p) => p.id));
  const usable = keys.filter((k) => allowed.has(k.provider_id));
  const models = usable.length ? await readAllPages<RunCandidate>((from, to) => db.from("ai_models").select("id,provider_id,model_id,status,model_type,price_in_per_m,price_out_per_m").in("provider_id", [...new Set(usable.map((k) => k.provider_id))]).order("id").range(from, to)) : [];
  models.sort((a, b) => a.model_id.localeCompare(b.model_id));
  return { models, keys: usable };
}
export async function startModelRun(db: Db, actor: string, businessId: string | null, access: BusinessAiAccess | null, providerId: string | null = null): Promise<ModelRunProgress> {
  const current = await latestModelRun(db, actor, businessId);
  if (current && ["pending", "running"].includes(current.status)) return current;
  const { models, keys } = await eligible(db, businessId, providerId);
  const items = modelRunItems(models, keys, access);
  if (!items.length) throw new Error("No eligible text models have an active key in this scope. Find models and check your AI permissions first.");
  const j = check(await db.from("ai_model_test_runs").insert({ created_by: actor, business_id: businessId, provider_id: providerId, items }).select(columns).single()) as RunRow;
  return progress(j);
}
export async function stepModelRun(db: Db, actor: string, businessId: string | null, id: string, access: BusinessAiAccess | null): Promise<ModelRunProgress> {
  const j = await load(db, actor, businessId, id);
  if (j.status !== "pending") return progress(j);
  if (j.next_offset === j.items.length) {
    const [{ models, keys }, tests] = await Promise.all([
      eligible(db, businessId, j.provider_id),
      readAllPages<{ key_id: string; model_id: string; test_status: string; key_version: string | null }>((from, to) => {
        let q = db.from("ai_model_key_tests").select("key_id,model_id,test_status,key_version").eq("scope", businessId ? "business" : "platform").order("key_id").order("model_id");
        q = businessId ? q.eq("business_id", businessId) : q.is("business_id", null);
        return q.range(from, to);
      }),
    ]);
    const eligibleItems = modelRunItems(models, keys, access);
    const keyVersions = new Map(keys.map((k) => [k.id, k.rotated_at ?? null]));
    // Assignment uses only successful results for exact model/key/version pairs in this run, not another tenant or stale shared flags.
    const successful = new Set(tests.filter((t) => t.test_status === "ok" && keyVersions.has(t.key_id) && (t.key_version ?? null) === keyVersions.get(t.key_id)).map((t) => `${t.model_id}:${t.key_id}`));
    const snapshot = new Set(j.items.map((i) => `${i.model_id}:${i.key_id}`));
    const ids = new Set(eligibleItems.filter((i) => successful.has(`${i.model_id}:${i.key_id}`) && snapshot.has(`${i.model_id}:${i.key_id}`)).map((i) => i.model_id));
    const working = models.filter((m) => ids.has(m.id) && isRunnableTextGenerationModel({ ...m, test_status: "ok" })).sort((a, b) => a.model_id.localeCompare(b.model_id));
    const assignments = assignTestedModels(working, access);
    check(await db.rpc("assign_ai_model_test_run", { _run: id, _actor: actor, _assignments: assignments, _working: working.length }));
    return progress(await load(db, actor, businessId, id));
  }
  const lease = crypto.randomUUID();
  const item = check(await db.rpc("claim_ai_model_test", { _run: id, _actor: actor, _lease: lease })) as RunItem | null;
  if (!item) return progress(await load(db, actor, businessId, id));
  // Reservation is durable before inference. If this process dies, it is never automatically replayed.
  const { models, keys } = await eligible(db, businessId, j.provider_id);
  const stillEligible = modelRunItems(models, keys, access).some((i) => i.model_id === item.model_id && i.key_id === item.key_id);
  if (!stillEligible) {
    check(await db.rpc("finish_ai_model_test", { _run: id, _actor: actor, _lease: lease, _ok: false, _skip: true }));
  } else {
    try {
      const r = await runModelTest(asUntypedDb(db), item.model_id, item.key_id, { businessId, scope: businessId ? "business" : "platform", timeoutMs: 12_000 });
      const stop = !r.ok && modelRunMustPause(r.errorKind ?? "other") ? r.error || "The provider did not confirm a result. Check request history before starting another run." : null;
      check(await db.rpc("finish_ai_model_test", { _run: id, _actor: actor, _lease: lease, _ok: r.ok, _skip: false, ...(stop ? { _stop: stop } : {}) }));
    } catch (e) {
      // Never replay a possibly billed test, including failures saving the result.
      const message = redactErrorText(e instanceof Error ? e.message : String(e));
      await db.from("ai_model_test_runs").update({ status: "paused", safe_error: `Testing stopped (${classifyAiError(message)}): ${message}`, lease: null }).eq("id", id).eq("created_by", actor).eq("lease", lease);
      throw new Error(message);
    }
  }
  return progress(await load(db, actor, businessId, id));
}

/** Annotate shared catalogue rows using only this scope's actual key-specific tests. */
export async function scopedModelRows<T extends { id?: string; provider_id: string; model_id: string; test_status?: string; test_error?: string | null; last_tested_at?: string | null }>(db: Db, models: T[], businessId: string | null): Promise<T[]> {
  if (!models.length) return models;
  const [tests, keys] = await Promise.all([
    readAllPages<{ key_id: string; model_id: string; test_status: string; test_error: string | null; tested_at: string | null; key_version: string | null }>((from, to) => {
      let q = db.from("ai_model_key_tests").select("key_id,model_id,test_status,test_error,tested_at,key_version").eq("scope", businessId ? "business" : "platform").order("key_id").order("model_id");
      q = businessId ? q.eq("business_id", businessId) : q.is("business_id", null);
      return q.range(from, to);
    }),
    readAllPages<{ id: string; rotated_at: string | null }>((from, to) => {
      let q = db.from("ai_provider_keys").select("id,rotated_at").eq("scope", businessId ? "business" : "platform").eq("active", true).order("id");
      q = businessId ? q.eq("business_id", businessId) : q.is("business_id", null);
      return q.range(from, to);
    }),
  ]);
  const keyVersions = new Map(keys.map((k) => [k.id, k.rotated_at ?? null]));
  return models.map((m) => {
    const matches = tests.filter((t) => t.model_id === m.id && keyVersions.has(t.key_id) && (t.key_version ?? null) === keyVersions.get(t.key_id)).sort((a, b) => (a.test_status === "ok" ? -1 : 0) - (b.test_status === "ok" ? -1 : 0) || (b.tested_at ?? "").localeCompare(a.tested_at ?? ""));
    const test = matches[0];
    return { ...m, test_status: test?.test_status ?? "untested", test_error: test?.test_error ?? null, last_tested_at: test?.tested_at ?? null };
  });
}