// Server-only: the work of each app background job, plus run recording and the no-overlap guard.
// Called by the scheduled routes in src/routes/api/public/jobs/* and by Master Admin "Run now".
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { RunnableJob } from "./background-jobs";
import type { UntypedDbClient } from "./untyped-db";

type Work = { summary: string; detail: unknown };
type Loose = UntypedDbClient;
const runs = () => (supabaseAdmin as unknown as Loose).from("background_job_runs");

async function walletSync(): Promise<Work> {
  const { drainWalletQueue } = await import("@/lib/wallet.server");
  const r = await drainWalletQueue(supabaseAdmin as never);
  const summary = "skipped" in r ? "Skipped: Google Wallet is not set up" : `${r.processed} sent, ${r.failed} failed`;
  return { summary, detail: r };
}

async function googleReviewSync(): Promise<Work> {
  const { syncBusinessGoogle } = await import("@/lib/google.server");
  const { readAllPages } = await import("@/lib/complete-read");
  const results: { business: string; added?: number; updated?: number; error?: string }[] = [];
  // Paginate ALL businesses whose owner connected their own Google account and chose a location.
  const rows = await readAllPages((from, to) =>
    supabaseAdmin
      .from("integration_credentials")
      .select("business_id")
      .eq("scope", "business")
      .eq("provider", "owner_oauth_google_profile")
      .is("revoked_at", null)
      .neq("account_id", "")
      .neq("status", "error")
      .order("last_success_at", { ascending: true, nullsFirst: true })
      .order("id")
      .range(from, to),
  );
  const businessIds = [...new Set(rows.map((r) => r.business_id).filter((x): x is string => Boolean(x)))];
  for (const id of businessIds) {
    try { results.push({ business: id, ...(await syncBusinessGoogle(supabaseAdmin, id)) }); }
    catch (e) { results.push({ business: id, error: e instanceof Error ? e.message : "failed" }); }
  }
  return { summary: `${results.length} businesses checked, ${results.filter((r) => r.error).length} errors`, detail: { synced: results.length, results } };
}

async function aiModelSync(): Promise<Work> {
  const { data: s, error } = await supabaseAdmin.from("ai_platform_settings").select("sync_enabled, model_selection, speed_check_hours, last_speed_check_at").eq("id", 1).maybeSingle();
  if (error) throw new Error("AI discovery settings unavailable");
  let r = { providers: 0, added: 0, errors: [] as unknown[] };
  if (!s || s.sync_enabled) {
    const { syncAllProviderModels } = await import("@/lib/ai-admin.functions");
    r = await syncAllProviderModels(supabaseAdmin as unknown as UntypedDbClient, "schedule");
  }
  const speed = await runAiSpeedCheckTick();
  if (s && !s.sync_enabled) {
    return { summary: "Model list refresh off; speed check evaluated", detail: { skipped: true, speed } };
  }
  return { summary: `${r.providers} providers checked, ${r.added} models added, ${r.errors.length} errors`, detail: { providers: r.providers, added: r.added, errors: r.errors.length, speed } };
}

/** Frequent speed-check tick called by the worker every 15 minutes and /api/public/jobs/ai-speed-check. */
export async function runAiSpeedCheckTick(force = false): Promise<{ skipped?: boolean; checked: number; ok: number; failed: number; fastestModel: string | null; fastestMs: number | null; intervalMinutes: number }> {
  const { data: sp, error } = await supabaseAdmin
    .from("ai_platform_settings")
    .select("model_selection, speed_check_hours, last_speed_check_at")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw new Error("AI speed settings unavailable");
  const selection = sp?.model_selection ?? "manual";
  if (!force && selection !== "fastest" && selection !== "balanced") {
    return { skipped: true, checked: 0, ok: 0, failed: 0, fastestModel: null, fastestMs: null, intervalMinutes: (sp?.speed_check_hours ?? 1) * 60 };
  }
  const { DEFAULT_FASTEST_CHECK_MINUTES, normalizeSpeedCheckMinutes, SPEED_CHECK_REDIS_KEY, speedCheckDueMinutes } = await import("@/lib/ai-health");
  let intervalMinutes = selection === "fastest" && (sp?.speed_check_hours ?? 1) <= 1
    ? DEFAULT_FASTEST_CHECK_MINUTES
    : normalizeSpeedCheckMinutes((sp?.speed_check_hours ?? 1) * 60, sp?.speed_check_hours ?? 1);
  try {
    const { getRedis } = await import("@/lib/redis.server");
    const redis = getRedis();
    if (redis) {
      if (redis.status === "wait") await redis.connect();
      const raw = await redis.get(SPEED_CHECK_REDIS_KEY);
      if (raw) intervalMinutes = normalizeSpeedCheckMinutes(Number(raw), sp?.speed_check_hours ?? 1);
    }
  } catch {
    // Redis optional.
  }
  if (!force && !speedCheckDueMinutes(sp?.last_speed_check_at ?? null, intervalMinutes)) {
    return { skipped: true, checked: 0, ok: 0, failed: 0, fastestModel: null, fastestMs: null, intervalMinutes };
  }
  const { runSpeedChecks } = await import("@/lib/ai-speed.server");
  const res = await runSpeedChecks(supabaseAdmin as unknown as UntypedDbClient, { limit: 24, concurrency: 3 });
  await supabaseAdmin.from("ai_platform_settings").update({ last_speed_check_at: res.checkedAt }).eq("id", 1);
  return { checked: res.checked, ok: res.ok, failed: res.failed, fastestModel: res.fastestModel, fastestMs: res.fastestMs, intervalMinutes };
}

async function automations(): Promise<Work> {
  const { deliverWebhook } = await import("@/lib/webhooks.server");
  const { data: tick, error } = await supabaseAdmin.rpc("automation_tick");
  if (error) throw new Error("The automation step runner failed.");
  type QueueRow = {
    id: string;
    business_id: string;
    kind: string;
    action: unknown;
    payload: unknown;
    event: string;
    run_at: string;
    attempts: number;
  };
  let due: QueueRow[] = [];
  let atomicClaim = false;
  const claimRes = await (
    supabaseAdmin as unknown as {
      rpc: (
        fn: string,
        args: Record<string, unknown>,
      ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
    }
  ).rpc("claim_automation_queue_batch", {
    _limit: 50,
    _stale_minutes: 15,
  });
  if (!claimRes.error && Array.isArray(claimRes.data)) {
    due = claimRes.data as QueueRow[];
    atomicClaim = true;
  } else {
    const fallback = await supabaseAdmin
      .from("automation_queue")
      .select("*")
      .eq("status", "pending")
      .in("kind", ["webhook", "ai_reply"])
      .lte("run_at", new Date().toISOString())
      .order("run_at")
      .limit(50);
    if (fallback.error) throw new Error("The automation queue couldn't be read.");
    due = (fallback.data ?? []) as QueueRow[];
  }
  let sent = 0; let failed = 0;
  for (const q of due) {
    let ok = false; let err = "";
    try {
      if (q.kind === "webhook") {
        const action = q.action as { endpoint_id?: string; params?: { endpoint_id?: string } };
        const endpoint = action.endpoint_id ?? action.params?.endpoint_id;
        if (endpoint) {
          const delivery = await deliverWebhook(supabaseAdmin, q.business_id, endpoint, q.event, q.payload);
          ok = delivery.ok;
          if (!ok) err = delivery.status ? `Webhook HTTP ${delivery.status}` : "Webhook delivery failed";
        } else err = "no endpoint";
      } else {
        // AI reply drafts for new reviews: saved as a draft for the owner, never published automatically.
        const p = q.payload as { id?: string; rating?: number; review_text?: string; reviewer_name?: string };
        if (p.id) {
          const { data: currentReview, error: reviewReadError } = await supabaseAdmin.from("review_inbox").select("reply_status").eq("id", p.id).eq("business_id", q.business_id).maybeSingle();
          if (reviewReadError) throw new Error("The review reply status couldn't be checked.");
          if (!currentReview) err = "no review";
          else if (currentReview.reply_status !== "unanswered") ok = true;
          else {
          const { generateText } = await import("@/lib/ai.server");
          const { buildReplyPromptFromDb, cleanReply } = await import("@/lib/review-reply.server");
          const { repairReviewText } = await import("@/lib/review-quality");
          const { assertSafeContent } = await import("@/lib/review-safety");
          const { data: fullReview } = await supabaseAdmin
            .from("review_inbox")
            .select("id, reviewer_name, rating, review_text, staff_mentioned")
            .eq("id", p.id)
            .eq("business_id", q.business_id)
            .maybeSingle();
          const prep = await buildReplyPromptFromDb(
            supabaseAdmin as unknown as Parameters<typeof buildReplyPromptFromDb>[0],
            q.business_id,
            {
              id: p.id,
              reviewer_name: fullReview?.reviewer_name ?? p.reviewer_name ?? "",
              rating: Number(fullReview?.rating ?? p.rating ?? 5),
              review_text: fullReview?.review_text ?? p.review_text ?? "",
              staff_mentioned: fullReview?.staff_mentioned ?? "",
            },
            { tone: "warm", length: "short", language: "match", action: "generate", currentText: "", count: 1 },
          );
          const requestKey = String(q.id).replace(/-/g, "");
          const startedAt = Date.now();
          const text = await generateText(prep.prompt, "low", "default", {
            businessId: q.business_id,
            feature: "review_reply",
            requestKey,
            taskSettings: prep.taskSettings,
          });
          const { buildSafeReplyTelemetry, resolveEffectiveReplyLanguage } = await import("@/lib/reply-integration");
          const { classifyReviewReply } = await import("@/lib/business-context");
          const { assessReplyQuality } = await import("@/lib/review-quality");
          const reviewBody = fullReview?.review_text ?? p.review_text ?? "";
          const reviewRating = Number(fullReview?.rating ?? p.rating ?? 5);
          const resolvedLanguage = resolveEffectiveReplyLanguage("match", reviewBody);
          const repaired = repairReviewText(cleanReply(text), resolvedLanguage);
          const output = assertSafeContent(repaired.text, "review_reply_auto");
          if (!output || Array.from(output).length > 4000) throw new Error("The generated reply was empty or exceeded 4,000 characters; nothing was saved.");
          const classification = classifyReviewReply(reviewRating, reviewBody, prep.staffList);
          const qCheck = assessReplyQuality({
            reply: output,
            rating: reviewRating,
            hasCriticism: classification.hasCriticism,
            mentionedStaff: prep.staffList,
            scriptProblem: repaired.scriptProblem,
            language: resolvedLanguage,
          });
          if (qCheck.warnings.length > 0) {
            console.warn("reply_quality_check", JSON.stringify(buildSafeReplyTelemetry({
              channel: "reply_auto",
              primaryType: classification.primaryType,
              requestedLanguage: "match",
              resolvedLanguage,
              score: qCheck.score,
              warnings: qCheck.warnings,
              latencyMs: Date.now() - startedAt,
            })));
          }
          const { data: savedReply, error: replyError } = await supabaseAdmin.from("review_inbox").update({ reply_text: output, reply_status: "draft" }).eq("id", p.id).eq("business_id", q.business_id).eq("reply_status", "unanswered").select("id").maybeSingle();
          if (replyError) throw new Error("The reply draft couldn't be saved.");
          if (savedReply) {
            const { error: historyError } = await supabaseAdmin.from("review_response_history").insert({ review_id: p.id, business_id: q.business_id, kind: "generated", response_text: output, tone: "warm", length: "short", language: "match" });
            if (historyError) throw new Error("The reply draft was saved, but its history entry couldn't be recorded.");
          } else {
            const { data: existing, error: existingError } = await supabaseAdmin.from("review_inbox").select("reply_text,reply_status").eq("id", p.id).eq("business_id", q.business_id).maybeSingle();
            if (existingError) throw new Error("The saved reply status couldn't be confirmed.");
            if (existing?.reply_status === "draft" && existing.reply_text === output) {
              const { data: history, error: historyReadError } = await supabaseAdmin.from("review_response_history").select("id").eq("review_id", p.id).eq("business_id", q.business_id).eq("kind", "generated").eq("response_text", output).limit(1).maybeSingle();
              if (historyReadError) throw new Error("The reply history couldn't be checked.");
              if (!history) {
                const { error: historyError } = await supabaseAdmin.from("review_response_history").insert({ review_id: p.id, business_id: q.business_id, kind: "generated", response_text: output, tone: "warm", length: "short", language: "match" });
                if (historyError) throw new Error("The reply draft was saved, but its history entry couldn't be recorded.");
              }
            }
          }
          ok = true;
          }
        } else err = "no review";
      }
    } catch (e) { err = e instanceof Error ? e.message.slice(0, 300) : "failed"; }
    const attempts = atomicClaim ? q.attempts : q.attempts + 1;
    const queuePatch: Record<string, unknown> = {
      status: ok ? "done" : attempts >= 3 ? "failed" : "pending",
      attempts,
      last_error: err,
      locked_at: null,
      run_at: ok ? q.run_at : new Date(Date.now() + attempts * 10 * 60_000).toISOString(),
    };
    const queueUpdate = await (supabaseAdmin as unknown as Loose)
      .from("automation_queue")
      .update(queuePatch)
      .eq("id", q.id)
      .eq("business_id", q.business_id)
      .select("id")
      .maybeSingle();
    if (queueUpdate.error || !queueUpdate.data) {
      console.error("Automation queue outcome could not be confirmed", queueUpdate.error?.message ?? "Queue item was not updated");
      failed++;
      continue;
    }
    if (ok) sent++; else failed++;
  }
  return { summary: `${sent} sent, ${failed} failed`, detail: { tick, queue: { sent, failed } } };
}

const WORK: Record<RunnableJob, () => Promise<Work>> = { "wallet-sync": walletSync, "google-review-sync": googleReviewSync, "ai-model-sync": aiModelSync, automations };

/** A run that never reported back stops blocking the next one after this long. */
const STALE_MS = 15 * 60_000;

export type JobOutcome = { status: "done"; summary: string; detail: unknown } | { status: "already_running" } | { status: "paused" } | { status: "failed"; summary: string };

/** Runs one job once. A second start while the first is still in progress is refused, so a job never overlaps itself. */
export async function runBackgroundJob(job: RunnableJob, trigger: "schedule" | "manual", startedBy?: string): Promise<JobOutcome> {
  const now = Date.now();
  if (trigger === "schedule") {
    // Paused by Master Admin: the scheduled start does nothing. "Run now" still works.
    const sw = await (supabaseAdmin as unknown as Loose).from<{ enabled: boolean }>("background_job_settings").select("enabled").eq("job", job).maybeSingle();
    if (sw.error) throw new Error("The job switch couldn't be read, so the job was not run.");
    if (sw.data && sw.data.enabled === false) return { status: "paused" };
  }
  await runs().update({ finished_at: new Date(now).toISOString(), ok: false, summary: "Did not report a result." }).eq("job", job).is("finished_at", null).lt("started_at", new Date(now - STALE_MS).toISOString());
  const started = await runs().insert({ job, trigger, ...(startedBy ? { started_by: startedBy } : {}) }).select("id").single();
  if (started.error) {
    if (started.error.code === "23505") return { status: "already_running" };
    throw new Error("The job start couldn't be recorded, so the job was not run.");
  }
  if (!started.data) throw new Error("The job start couldn't be recorded, so the job was not run.");
  const id = started.data["id"] as string;
  const finish = async (ok: boolean, summary: string) => {
    const saved = await runs().update({ finished_at: new Date().toISOString(), ok, summary: summary.slice(0, 500) }).eq("id", id);
    if (saved.error) console.error("Background job result could not be recorded", job);
  };
  try {
    const work = await WORK[job]();
    await finish(true, work.summary);
    // Keep the history small: results older than 90 days are removed.
    const cleanup = await runs().delete().lt("started_at", new Date(now - 90 * 86_400_000).toISOString());
    if (cleanup.error) console.error("Old background job runs cleanup failed", job, cleanup.error.message);
    return { status: "done", summary: work.summary, detail: work.detail };
  } catch (e) {
    console.error("Background job failed", job, e instanceof Error ? e.message : e);
    const summary = "The job stopped with an error. See the server log for details.";
    await finish(false, summary);
    return { status: "failed", summary };
  }
}
