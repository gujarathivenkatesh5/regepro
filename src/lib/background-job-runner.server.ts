// Server-only: the work of each app background job, plus run recording and the no-overlap guard.
// Called by the scheduled routes in src/routes/api/public/jobs/* and by Master Admin "Run now".
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { RunnableJob } from "./background-jobs";

type Work = { summary: string; detail: unknown };
type Loose = { from: (t: string) => any };
const runs = () => (supabaseAdmin as unknown as Loose).from("background_job_runs");

async function walletSync(): Promise<Work> {
  const { drainWalletQueue } = await import("@/lib/wallet.server");
  const r = await drainWalletQueue(supabaseAdmin as never);
  const summary = "skipped" in r ? "Skipped: Google Wallet is not set up" : `${r.processed} sent, ${r.failed} failed`;
  return { summary, detail: r };
}

async function googleReviewSync(): Promise<Work> {
  const { syncBusinessGoogle } = await import("@/lib/google.server");
  const { ownerGoogleBusinesses } = await import("@/lib/social/owner-google.server");
  const results: { business: string; added?: number; updated?: number; error?: string }[] = [];
  // Only businesses whose owner connected their own Google account and chose a location.
  for (const id of await ownerGoogleBusinesses(25)) {
    try { results.push({ business: id, ...(await syncBusinessGoogle(supabaseAdmin, id)) }); }
    catch (e) { results.push({ business: id, error: e instanceof Error ? e.message : "failed" }); }
  }
  return { summary: `${results.length} businesses checked, ${results.filter((r) => r.error).length} errors`, detail: { synced: results.length, results } };
}

async function aiModelSync(): Promise<Work> {
  const { data: s, error } = await supabaseAdmin.from("ai_platform_settings").select("sync_enabled").eq("id", 1).maybeSingle();
  if (error) throw new Error("AI discovery settings unavailable");
  if (s && !s.sync_enabled) return { summary: "Skipped: automatic model refresh is switched off", detail: { skipped: true } };
  const { syncAllProviderModels } = await import("@/lib/ai-admin.functions");
  const r = await syncAllProviderModels(supabaseAdmin as unknown as { from: (t: string) => any }, "schedule");
  // Speed checks for "fastest model" selection, at the admin-chosen frequency.
  let speed: unknown = null;
  const { data: sp } = await supabaseAdmin.from("ai_platform_settings").select("model_selection, speed_check_hours, last_speed_check_at").eq("id", 1).maybeSingle();
  const { speedCheckDue } = await import("@/lib/ai-features");
  if (sp?.model_selection === "fastest" && speedCheckDue(sp.last_speed_check_at, sp.speed_check_hours)) {
    const { runSpeedChecks } = await import("@/lib/ai-speed.server");
    try {
      speed = await runSpeedChecks(supabaseAdmin as unknown as { from: (t: string) => any });
      await supabaseAdmin.from("ai_platform_settings").update({ last_speed_check_at: new Date().toISOString() }).eq("id", 1);
    } catch (e) {
      console.error("AI speed checks failed; keeping previous last_speed_check_at", e instanceof Error ? e.message : e);
    }
  }
  return { summary: `${r.providers} providers checked, ${r.added} models added, ${r.errors.length} errors`, detail: { providers: r.providers, added: r.added, errors: r.errors.length, speed } };
}

async function automations(): Promise<Work> {
  const { deliverWebhook } = await import("@/lib/webhooks.server");
  const { data: tick, error } = await supabaseAdmin.rpc("automation_tick");
  if (error) throw new Error("The automation step runner failed.");
  const { data: due, error: dueError } = await supabaseAdmin.from("automation_queue").select("*").eq("status", "pending").in("kind", ["webhook", "ai_reply"]).lte("run_at", new Date().toISOString()).order("run_at").limit(50);
  if (dueError) throw new Error("The automation queue couldn't be read.");
  let sent = 0; let failed = 0;
  for (const q of due ?? []) {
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
          const { data: b } = await supabaseAdmin.from("businesses").select("name").eq("id", q.business_id).maybeSingle();
          const requestKey = String(q.id).replace(/-/g, "");
          const text = await generateText(`Write a short, warm reply from ${b?.name ?? "the business"} to this ${p.rating ?? ""}-star customer review. Only use what the review says; never offer discounts or invent facts; no staff names. Same language as the review.\nReview by ${p.reviewer_name ?? "a customer"}: """${(p.review_text ?? "").replace(/"""/g, "'''").slice(0, 2000)}"""\nReturn only the reply.`, "low", "default", { businessId: q.business_id, feature: "review_reply", requestKey });
          const output = text.trim();
          if (!output || Array.from(output).length > 4000) throw new Error("The generated reply was empty or exceeded 4,000 characters; nothing was saved.");
          const { data: savedReply, error: replyError } = await supabaseAdmin.from("review_inbox").update({ reply_text: output, reply_status: "draft" }).eq("id", p.id).eq("business_id", q.business_id).eq("reply_status", "unanswered").select("id").maybeSingle();
          if (replyError) throw new Error("The reply draft couldn't be saved.");
          if (savedReply) {
            const { error: historyError } = await supabaseAdmin.from("review_response_history").insert({ review_id: p.id, business_id: q.business_id, kind: "generated", response_text: output, tone: "warm", length: "short", language: "match" });
            if (historyError) throw new Error("The reply draft was saved, but its history entry couldn't be recorded.");
          } else {
            const { data: existing, error: existingError } = await supabaseAdmin.from("review_inbox").select("reply_text,reply_status").eq("id", p.id).eq("business_id", q.business_id).maybeSingle();
            if (existingError) throw new Error("The saved reply status couldn't be confirmed.");
            if (existing?.reply_status === "draft" && existing.reply_text === output) {
              const { data: history, error: historyReadError } = await supabaseAdmin.from("review_response_history").select("id").eq("review_id", p.id).eq("kind", "generated").eq("response_text", output).limit(1).maybeSingle();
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
    const attempts = q.attempts + 1;
    const queueUpdate = await supabaseAdmin.from("automation_queue").update({ status: ok ? "done" : attempts >= 3 ? "failed" : "pending", attempts, last_error: err, run_at: ok ? q.run_at : new Date(Date.now() + attempts * 10 * 60_000).toISOString() }).eq("id", q.id).select("id").maybeSingle();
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
    const sw = await (supabaseAdmin as unknown as Loose).from("background_job_settings").select("enabled").eq("job", job).maybeSingle();
    if (sw.error) throw new Error("The job switch couldn't be read, so the job was not run.");
    if (sw.data && sw.data.enabled === false) return { status: "paused" };
  }
  await runs().update({ finished_at: new Date(now).toISOString(), ok: false, summary: "Did not report a result." }).eq("job", job).is("finished_at", null).lt("started_at", new Date(now - STALE_MS).toISOString());
  const started = await runs().insert({ job, trigger, ...(startedBy ? { started_by: startedBy } : {}) }).select("id").single();
  if (started.error) {
    if (started.error.code === "23505") return { status: "already_running" };
    throw new Error("The job start couldn't be recorded, so the job was not run.");
  }
  const id = started.data.id as string;
  const finish = async (ok: boolean, summary: string) => {
    const saved = await runs().update({ finished_at: new Date().toISOString(), ok, summary: summary.slice(0, 500) }).eq("id", id);
    if (saved.error) console.error("Background job result could not be recorded", job);
  };
  try {
    const work = await WORK[job]();
    await finish(true, work.summary);
    // Keep the history small: results older than 90 days are removed.
    await runs().delete().lt("started_at", new Date(now - 90 * 86_400_000).toISOString());
    return { status: "done", summary: work.summary, detail: work.detail };
  } catch (e) {
    console.error("Background job failed", job, e instanceof Error ? e.message : e);
    const summary = "The job stopped with an error. See the server log for details.";
    await finish(false, summary);
    return { status: "failed", summary };
  }
}
