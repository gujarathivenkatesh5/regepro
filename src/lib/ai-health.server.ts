// Server-only: records one real attempt (test, speed check or customer request) in the model's rolling health stats.
// Never throws: bookkeeping must not turn a finished generation into a failure or trigger a second (charged) call.
type Rpc = (fn: "record_ai_model_outcome", args: { _key: string; _model: string; _ok: boolean; _ms: number | null; _ttft: number | null; _kind: string | null }) => PromiseLike<{ error: { message: string } | null }>;

export async function recordModelOutcome(keyId: string, modelRowId: string, outcome: { ok: boolean; ms?: number | null; ttftMs?: number | null; kind?: string | null }): Promise<void> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rpc = supabaseAdmin.rpc.bind(supabaseAdmin) as unknown as Rpc;
    const { error } = await rpc("record_ai_model_outcome", {
      _key: keyId, _model: modelRowId, _ok: outcome.ok,
      _ms: outcome.ok ? Math.max(0, Math.round(outcome.ms ?? 0)) : null,
      _ttft: outcome.ok && outcome.ttftMs != null ? Math.max(0, Math.round(outcome.ttftMs)) : null,
      _kind: outcome.ok ? null : (outcome.kind ?? "other"),
    });
    if (error) console.error("Model health could not be recorded", error.message);
  } catch (e) { console.error("Model health could not be recorded", e); }
}
