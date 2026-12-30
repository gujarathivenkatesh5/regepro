// Standalone BullMQ Worker + Repeatable Scheduler process for ReviewGeniePro on self-hosted VPS / Mac mini VPS.
// Start with: node --import tsx src/worker/index.ts   (or compiled dist/worker/index.mjs)
// Tuned for dedicated self-hosted VPS execution without artificial cloud credit-saving throttles.
import { UnrecoverableError, Worker, type Job } from "bullmq";
import { createRedisConnection, closeRedis, getRedis, redisConfigured } from "../lib/redis.server";
import { closePg, getPg } from "../lib/pg.server";
import { closeAllQueues, getQueue, QUEUE_NAMES } from "./queues";
import { runBackgroundJob } from "../lib/background-job-runner.server";
import type { RunnableJob } from "../lib/background-jobs";
import { emailConfigured, sendEmail, type SendEmailInput } from "../lib/email.server";
import { sendSmsMessage, sendWhatsappMessage, smsConfigured, whatsappConfigured } from "../lib/messaging.server";
import { BUSINESS_ID_RE } from "../lib/business-id";

const SCHEDULED_APP_JOBS: Array<{ name: RunnableJob; pattern: string }> = [
  { name: "wallet-sync", pattern: "*/5 * * * *" },
  { name: "google-review-sync", pattern: "*/5 * * * *" },
  { name: "ai-model-sync", pattern: "*/30 * * * *" },
  { name: "automations", pattern: "* * * * *" },
];

const SCHEDULED_DB_JOBS: Array<{ name: string; pattern: string; sql: string }> = [
  { name: "approve-held-affiliate-commissions", pattern: "23 2 * * *", sql: "SELECT public.approve_held_commissions()" },
  { name: "review-qr-purge-expired", pattern: "27 2 * * *", sql: "SELECT public.review_qr_purge_expired()" },
  { name: "affiliate-coupon-expiry-reminders", pattern: "29 2 * * *", sql: "SELECT public.coupon_expiry_reminders()" },
  { name: "purge-expired-ai-logs", pattern: "30 2 * * *", sql: "SELECT public.purge_expired_ai_logs()" },
  { name: "auto-clear-platform-logs", pattern: "35 2 * * *", sql: "SELECT public.run_auto_log_cleanups()" },
];

async function registerSchedules() {
  const q = getQueue(QUEUE_NAMES.scheduler);
  if (!q) throw new Error("Redis is required for BullMQ scheduler.");
  for (const job of SCHEDULED_APP_JOBS) {
    await q.upsertJobScheduler(
      `app:${job.name}`,
      { pattern: job.pattern, tz: "UTC" },
      { name: "app-job", data: { job: job.name }, opts: { attempts: 2, backoff: { type: "exponential", delay: 60_000 } } },
    );
  }
  for (const job of SCHEDULED_DB_JOBS) {
    await q.upsertJobScheduler(
      `db:${job.name}`,
      { pattern: job.pattern, tz: "UTC" },
      { name: "db-job", data: { name: job.name, sql: job.sql }, opts: { attempts: 2, backoff: { type: "exponential", delay: 60_000 } } },
    );
  }
  // Every 1 minute: evaluate AI model speeds for custom/fastest/balanced routing (honors configured check interval down to 1 min).
  await q.upsertJobScheduler(
    "app:ai-speed-check",
    { pattern: "* * * * *", tz: "UTC" },
    { name: "ai-speed-check", data: {}, opts: { attempts: 1 } },
  );
  // Every 5 minutes: evaluate loyalty automation rules, occasion calendar, StampPass reminders & recurring billing drafts
  await q.upsertJobScheduler(
    "app:loyalty-automations",
    { pattern: "*/5 * * * *", tz: "UTC" },
    { name: "loyalty-automations", data: {}, opts: { attempts: 1 } },
  );
  // Every minute: drain dynamic ai-key-import-* batch jobs registered in cron.job shim (migrations 0038/0044)
  await q.upsertJobScheduler(
    "db:dynamic-ai-key-imports",
    { pattern: "* * * * *", tz: "UTC" },
    { name: "dynamic-ai-key-imports", data: {}, opts: { attempts: 1 } },
  );
  console.log(`[worker] Registered ${SCHEDULED_APP_JOBS.length + 1} app schedules, ${SCHEDULED_DB_JOBS.length} DB maintenance schedules, and dynamic AI key import poller (UTC).`);
}

async function handleSchedulerJob(job: Job) {
  if (job.name === "ai-speed-check") {
    console.log("[worker] Running ai-speed-check tick");
    const { runAiSpeedCheckTick } = await import("../lib/background-job-runner.server");
    const outcome = await runAiSpeedCheckTick();
    console.log("[worker] Finished ai-speed-check tick:", JSON.stringify(outcome));
    return outcome;
  }
  if (job.name === "loyalty-automations") {
    console.log("[worker] Running loyalty-automations tick");
    const { runLoyaltyAutomationsTick } = await import("../lib/loyalty-scheduler.server");
    const outcome = await runLoyaltyAutomationsTick();
    console.log("[worker] Finished loyalty-automations tick:", JSON.stringify(outcome));
    return outcome;
  }
  if (job.name === "dynamic-ai-key-imports") {
    const sql = getPg();
    const rows = (await sql`
      SELECT jobname, command FROM cron.job
      WHERE active = true AND jobname LIKE 'ai-key-import-%'
      ORDER BY jobid ASC LIMIT 10
    `) as unknown as Array<{ jobname: string; command: string }>;
    for (const row of rows) {
      if (!/^ai-key-import-[0-9a-f-]{36}$/i.test(row.jobname)) continue;
      if (!/^select\s+public\.process_ai_key_batch\('[0-9a-f-]{36}'::uuid\);?$/i.test(row.command.trim())) {
        console.warn(`[worker] Skipping unexpected dynamic cron command for ${row.jobname}`);
        continue;
      }
      try {
        await sql.unsafe(row.command);
      } catch (err) {
        console.error(`[worker] Dynamic AI key import ${row.jobname} failed:`, err instanceof Error ? err.message : err);
      }
    }
    return { ok: true, polled: rows.length };
  }
  if (job.name === "app-job") {
    const runnable = job.data.job as RunnableJob;
    console.log(`[worker] Running app job: ${runnable}`);
    const outcome = await runBackgroundJob(runnable, "schedule");
    console.log(`[worker] Finished app job ${runnable}:`, JSON.stringify(outcome));
    if (outcome.status === "failed") throw new Error(outcome.summary);
    return outcome;
  }
  if (job.name === "db-job") {
    const allowed = SCHEDULED_DB_JOBS.find((j) => j.name === job.data.name);
    if (!allowed) throw new Error(`Unknown DB job: ${String(job.data.name)}`);
    console.log(`[worker] Running DB maintenance job: ${allowed.name}`);
    const sql = getPg();
    await sql.unsafe(allowed.sql);
    console.log(`[worker] Finished DB maintenance job: ${allowed.name}`);
    return { ok: true, job: allowed.name };
  }
  throw new Error(`Unhandled scheduler job name: ${job.name}`);
}

async function updateLoyaltyLogStatus(
  loyaltyLogId: string | null | undefined,
  status: "sent" | "failed",
  providerError?: string | null,
) {
  if (!loyaltyLogId || !/^[0-9a-f-]{36}$/i.test(loyaltyLogId)) return;
  try {
    const sql = getPg();
    await sql`
      UPDATE public.loyalty_notification_log
      SET status = ${status},
          provider_error = ${providerError ? providerError.slice(0, 300) : null}
      WHERE id = ${loyaltyLogId}::uuid
    `;
  } catch (err) {
    console.error("[worker] loyalty_notification_log update failed:", err instanceof Error ? err.message : err);
  }
}

async function handleNotificationJob(job: Job) {
  const loyaltyLogId = (job.data as { loyaltyLogId?: string | null } | undefined)?.loyaltyLogId ?? null;
  if (job.name === "email") {
    if (!emailConfigured()) {
      throw new UnrecoverableError(
        "Email delivery is not configured (set SMTP_HOST + SMTP_FROM or RESEND_API_KEY).",
      );
    }
    const res = await sendEmail(job.data as SendEmailInput);
    await updateLoyaltyLogStatus(loyaltyLogId, "sent", null);
    return res;
  }
  if (job.name === "whatsapp") {
    if (!whatsappConfigured()) {
      throw new UnrecoverableError("WhatsApp Cloud API is not configured (set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID).");
    }
    const { to, text, otpCode } = job.data as { to: string; text: string; otpCode?: string };
    const res = await sendWhatsappMessage({ to, text, ...(otpCode ? { otpCode } : {}) });
    await updateLoyaltyLogStatus(loyaltyLogId, "sent", null);
    return res;
  }
  if (job.name === "sms") {
    if (!smsConfigured()) {
      throw new UnrecoverableError("SMS provider is not configured (set SMS_PROVIDER_WEBHOOK_URL and SMS_PROVIDER_API_KEY).");
    }
    const raw = job.data as { to?: string; text?: string; message?: string; purpose?: string };
    const res = await sendSmsMessage({ to: raw.to ?? "", text: raw.text ?? raw.message ?? "", ...(raw.purpose ? { purpose: raw.purpose } : {}) });
    await updateLoyaltyLogStatus(loyaltyLogId, "sent", null);
    return res;
  }
  if (job.name === "web_push") {
    const { sendWebPushNotification } = await import("../lib/web-push.server");
    const raw = job.data as {
      sub?: { endpoint?: string; p256dh?: string; auth?: string };
      payload?: { title?: string; body?: string; url?: string };
      endpoint?: string;
      p256dh?: string;
      auth?: string;
      title?: string;
      body?: string;
      url?: string;
      subscriptionId?: string;
    };
    const sub = raw.sub ?? {
      endpoint: raw.endpoint,
      p256dh: raw.p256dh,
      auth: raw.auth,
    };
    const payload = raw.payload ?? {
      title: raw.title,
      body: raw.body,
      url: raw.url,
    };
    if (!sub.endpoint || !sub.p256dh || !sub.auth) {
      throw new Error("Web push job requires subscription endpoint, p256dh, and auth.");
    }
    if (!payload.title || !payload.body) {
      throw new Error("Web push job requires payload title and body.");
    }
    const result = await sendWebPushNotification(
      { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
      {
        title: payload.title,
        body: payload.body,
        ...(payload.url ? { url: payload.url } : {}),
      },
    );
    if (result.gone && raw.subscriptionId) {
      try {
        const sql = getPg();
        await sql`
          UPDATE public.push_subscriptions
          SET active = false
          WHERE id = ${raw.subscriptionId}::uuid
        `;
      } catch (err) {
        console.error(
          `[worker] push_subscriptions deactivate failed for ${raw.subscriptionId}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
    if (!result.ok) {
      throw new Error(result.error ?? `Web push failed (${result.statusCode ?? "unknown"})`);
    }
    if (raw.subscriptionId) {
      try {
        const sql = getPg();
        await sql`
          UPDATE public.push_subscriptions
          SET last_used_at = NOW()
          WHERE id = ${raw.subscriptionId}::uuid
        `;
      } catch (err) {
        console.error(
          `[worker] push_subscriptions last_used_at update failed for ${raw.subscriptionId}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
    await updateLoyaltyLogStatus(loyaltyLogId, "sent", null);
    return { ...result, channel: "web_push" };
  }
  throw new Error(`Unhandled notification job: ${job.name}`);
}

async function handleWebhookJob(job: Job) {
  if (job.name === "ad-conversion") {
    const data = job.data as {
      deliveryId?: string;
      email?: string | null;
      phone?: string | null;
      clientIp?: string | null;
      userAgent?: string | null;
      isTest?: boolean;
    };
    if (!data.deliveryId) throw new Error("ad-conversion job missing deliveryId");
    const { processAdDeliveryRow } = await import("../lib/ad-conversions.server");
    const res = await processAdDeliveryRow(data.deliveryId, {
      email: data.email ?? null,
      phone: data.phone ?? null,
      clientIp: data.clientIp ?? null,
      userAgent: data.userAgent ?? null,
      ...(data.isTest ? { isTest: true } : {}),
    });
    if (res.status === "failed") {
      throw new Error(res.errorMessage ?? `Ad conversion delivery failed (${res.httpStatus ?? "network"})`);
    }
    return res;
  }
  const { businessId, endpointId, event, payload } = job.data as {
    businessId: string;
    endpointId: string;
    event: string;
    payload: Record<string, unknown>;
  };
  const { supabaseAdmin } = await import("../integrations/supabase/client.server");
  const { deliverWebhook } = await import("../lib/webhooks.server");

  let overdueDedupeKey: string | null = null;
  let overdueRedis: ReturnType<typeof getRedis> = null;
  if (event === "invoice_overdue") {
    const rawInvoiceId = payload?.["invoice_id"] ?? payload?.["id"] ?? payload?.["number"];
    const invoiceId = typeof rawInvoiceId === "string" || typeof rawInvoiceId === "number"
      ? String(rawInvoiceId).trim()
      : "";
    const utcDate = new Date().toISOString().slice(0, 10);
    overdueDedupeKey = `rgp:wh:overdue:${endpointId}:${invoiceId || "unknown"}:${utcDate}`;
    overdueRedis = getRedis();
    if (overdueRedis) {
      try {
        if (overdueRedis.status === "wait") await overdueRedis.connect();
        const claimed = await overdueRedis.set(overdueDedupeKey, "1", "EX", 86_400, "NX");
        if (claimed === null) {
          return { ok: true, status: null, deduplicated: true };
        }
      } catch (err) {
        console.error("[worker] invoice_overdue Redis dedupe check failed:", err instanceof Error ? err.message : err);
        overdueRedis = null;
      }
    }
    if (!overdueRedis) {
      const { count, error: dupErr } = await supabaseAdmin
        .from("webhook_deliveries")
        .select("id", { count: "exact", head: true })
        .eq("endpoint_id", endpointId)
        .eq("event", "invoice_overdue")
        .eq("ok", true)
        .gte("created_at", `${utcDate}T00:00:00.000Z`);
      if (dupErr) {
        console.error("[worker] invoice_overdue DB dedupe check failed:", dupErr.message);
      } else if ((count ?? 0) > 0) {
        return { ok: true, status: null, deduplicated: true };
      }
    }
  }

  let result: { ok: boolean; status: number | null };
  try {
    result = await deliverWebhook(supabaseAdmin, businessId, endpointId, event, payload);
  } catch (err) {
    if (overdueRedis && overdueDedupeKey) {
      await overdueRedis.del(overdueDedupeKey).catch(() => undefined);
    }
    throw err;
  }
  if (!result.ok) {
    if (overdueRedis && overdueDedupeKey) {
      await overdueRedis.del(overdueDedupeKey).catch(() => undefined);
    }
    throw new Error(`Webhook delivery failed (${result.status ?? "network"})`);
  }
  return result;
}

async function handleAiJob(job: Job) {
  if (job.name === "generate-text") {
    const { prompt, effort, task, businessId, branchId, feature, requestKey } = job.data as {
      prompt?: string;
      effort?: "low" | "medium";
      task?: string;
      businessId?: string | null;
      branchId?: string | null;
      feature?: string;
      requestKey?: string;
    };
    if (typeof prompt !== "string" || !prompt.trim()) {
      throw new Error("AI job 'generate-text' requires a non-empty prompt string.");
    }
    const { generateText } = await import("../lib/ai.server");
    const text = await generateText(prompt, effort === "medium" ? "medium" : "low", task ?? "default", {
      ...(businessId ? { businessId } : {}),
      ...(branchId ? { branchId } : {}),
      ...(feature ? { feature } : {}),
      ...(requestKey ? { requestKey } : {}),
    });
    return { ok: true, length: text.length };
  }
  if (job.name === "review-reply") {
    const { businessId, reviewId } = job.data as { businessId?: string; reviewId?: string };
    if (!businessId || !reviewId) {
      throw new Error("AI job 'review-reply' requires businessId and reviewId.");
    }
    if (!BUSINESS_ID_RE.test(businessId)) {
      throw new Error(`Invalid businessId for review-reply job: ${businessId}`);
    }
    const { supabaseAdmin } = await import("../integrations/supabase/client.server");
    const { data: review, error: revErr } = await supabaseAdmin
      .from("review_inbox")
      .select("id, rating, review_text, reviewer_name, staff_mentioned, reply_status")
      .eq("id", reviewId)
      .eq("business_id", businessId)
      .maybeSingle();
    if (revErr) throw new Error(`Could not load review: ${revErr.message}`);
    if (!review) throw new Error(`Review ${reviewId} not found for business ${businessId}.`);
    if (review.reply_status !== "unanswered") {
      return { ok: true, skipped: true, reason: `reply_status is ${review.reply_status}` };
    }
    const { generateText } = await import("../lib/ai.server");
    const { buildReplyPromptFromDb, cleanReply } = await import("../lib/review-reply.server");
    const { assessReplyQuality, repairReviewText } = await import("../lib/review-quality");
    const { assertSafeContent } = await import("../lib/review-safety");
    const { buildSafeReplyTelemetry, resolveEffectiveReplyLanguage } = await import("../lib/reply-integration");
    const { classifyReviewReply } = await import("../lib/business-context");
    const prep = await buildReplyPromptFromDb(
      supabaseAdmin as unknown as Parameters<typeof buildReplyPromptFromDb>[0],
      businessId,
      {
        id: review.id,
        reviewer_name: review.reviewer_name ?? "",
        rating: Number(review.rating ?? 5),
        review_text: review.review_text ?? "",
        staff_mentioned: review.staff_mentioned ?? "",
      },
      { tone: "warm", length: "short", language: "match", action: "generate", currentText: "", count: 1 },
    );
    const requestKey = reviewId.replace(/-/g, "");
    const startedAt = Date.now();
    const rawOutput = await generateText(prep.prompt, "low", "default", {
      businessId,
      feature: "review_reply",
      requestKey,
      taskSettings: prep.taskSettings,
    });
    const reviewBody = review.review_text ?? "";
    const reviewRating = Number(review.rating ?? 5);
    const resolvedLanguage = resolveEffectiveReplyLanguage("match", reviewBody);
    const repaired = repairReviewText(cleanReply(rawOutput), resolvedLanguage);
    const output = assertSafeContent(repaired.text, "review_reply_worker");
    if (!output || Array.from(output).length > 4000) {
      throw new Error("Generated reply was empty or exceeded 4,000 characters; nothing was saved.");
    }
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
      console.warn(
        "reply_quality_check",
        JSON.stringify(
          buildSafeReplyTelemetry({
            channel: "reply_auto",
            primaryType: classification.primaryType,
            requestedLanguage: "match",
            resolvedLanguage,
            score: qCheck.score,
            warnings: qCheck.warnings,
            latencyMs: Date.now() - startedAt,
          }),
        ),
      );
    }
    const { data: updated, error: updErr } = await supabaseAdmin
      .from("review_inbox")
      .update({ reply_text: output, reply_status: "draft" })
      .eq("id", reviewId)
      .eq("business_id", businessId)
      .eq("reply_status", "unanswered")
      .select("id")
      .maybeSingle();
    if (updErr) throw new Error(`Failed saving reply draft: ${updErr.message}`);
    if (updated) {
      const { error: historyErr } = await supabaseAdmin.from("review_response_history").insert({
        review_id: reviewId,
        business_id: businessId,
        kind: "generated",
        response_text: output,
        tone: "warm",
        length: "short",
        language: "match",
      });
      if (historyErr) {
        throw new Error(`Reply draft was saved, but recording history failed: ${historyErr.message}`);
      }
    } else {
      const { data: existing, error: existingErr } = await supabaseAdmin
        .from("review_inbox")
        .select("reply_text, reply_status")
        .eq("id", reviewId)
        .eq("business_id", businessId)
        .maybeSingle();
      if (existingErr) throw new Error(`Could not confirm saved reply status: ${existingErr.message}`);
      if (existing?.reply_status === "draft" && existing.reply_text === output) {
        const { data: history, error: historyReadErr } = await supabaseAdmin
          .from("review_response_history")
          .select("id")
          .eq("review_id", reviewId)
          .eq("business_id", businessId)
          .eq("kind", "generated")
          .eq("response_text", output)
          .limit(1)
          .maybeSingle();
        if (historyReadErr) throw new Error(`Could not check reply history: ${historyReadErr.message}`);
        if (!history) {
          const { error: historyErr } = await supabaseAdmin.from("review_response_history").insert({
            review_id: reviewId,
            business_id: businessId,
            kind: "generated",
            response_text: output,
            tone: "warm",
            length: "short",
            language: "match",
          });
          if (historyErr) {
            throw new Error(`Reply draft was saved, but recording history failed: ${historyErr.message}`);
          }
        }
      }
    }
    return { ok: true, saved: Boolean(updated) };
  }
  throw new Error(`Unhandled AI job: ${job.name}`);
}

async function handleReportJob(job: Job) {
  const { businessId, reportType } = job.data as { businessId?: string; reportType?: string };
  if (!businessId || typeof businessId !== "string" || !BUSINESS_ID_RE.test(businessId)) {
    throw new Error("Report job requires a valid businessId.");
  }
  if (job.name === "business-summary" || reportType === "business-summary") {
    const { supabaseAdmin } = await import("../integrations/supabase/client.server");
    const [feedbackRes, customersRes, loyaltyRes] = await Promise.all([
      supabaseAdmin
        .from("feedback")
        .select("id", { count: "exact", head: true })
        .eq("business_id", businessId)
        .is("deleted_at", null),
      supabaseAdmin
        .from("customers")
        .select("id", { count: "exact", head: true })
        .eq("business_id", businessId),
      supabaseAdmin
        .from("loyalty_cards")
        .select("id", { count: "exact", head: true })
        .eq("business_id", businessId),
    ]);
    if (feedbackRes.error) throw new Error(`Report feedback query failed: ${feedbackRes.error.message}`);
    if (customersRes.error) throw new Error(`Report customers query failed: ${customersRes.error.message}`);
    if (loyaltyRes.error) throw new Error(`Report loyalty query failed: ${loyaltyRes.error.message}`);
    return {
      ok: true,
      businessId,
      reportType: "business-summary",
      generatedAt: new Date().toISOString(),
      counts: {
        feedback: feedbackRes.count ?? 0,
        customers: customersRes.count ?? 0,
        loyaltyCards: loyaltyRes.count ?? 0,
      },
    };
  }
  throw new Error(`Unsupported report job: ${job.name}${reportType ? ` (${reportType})` : ""}`);
}

async function handleWalletJob() {
  const outcome = await runBackgroundJob("wallet-sync", "schedule");
  if (outcome.status === "failed") throw new Error(outcome.summary);
  return outcome;
}

async function main() {
  if (!redisConfigured()) {
    console.error("[worker] REDIS_URL is not configured. Exiting.");
    process.exit(1);
  }

  const workers: Worker[] = [
    new Worker(QUEUE_NAMES.scheduler, handleSchedulerJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 4,
    }),
    new Worker(QUEUE_NAMES.ai, handleAiJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 10,
    }),
    new Worker(QUEUE_NAMES.wallet, handleWalletJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 5,
    }),
    new Worker(QUEUE_NAMES.notifications, handleNotificationJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 12,
    }),
    new Worker(QUEUE_NAMES.webhooks, handleWebhookJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 12,
    }),
    new Worker(QUEUE_NAMES.reports, handleReportJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 4,
    }),
    new Worker(QUEUE_NAMES.cleanup, handleSchedulerJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 2,
    }),
  ];

  for (const w of workers) {
    w.on("failed", (job, err) => {
      console.error(`[worker:${w.name}] job ${job?.name} (${job?.id}) failed:`, err.message);
      if (w.name === QUEUE_NAMES.notifications && job) {
        const loyaltyLogId = (job.data as { loyaltyLogId?: string | null } | undefined)?.loyaltyLogId;
        const maxAttempts = Number(job.opts?.attempts ?? 1);
        if (loyaltyLogId && (job.attemptsMade >= maxAttempts || err instanceof UnrecoverableError)) {
          void updateLoyaltyLogStatus(loyaltyLogId, "failed", err.message);
        }
      }
    });
    w.on("error", (err) => {
      console.error(`[worker:${w.name}] worker error:`, err.message);
    });
  }

  await registerSchedules();
  console.log(`[worker] ReviewGeniePro BullMQ worker running with ${workers.length} queues.`);

  const shutdown = async (signal: string) => {
    console.log(`[worker] Received ${signal}; shutting down gracefully…`);
    await Promise.all(workers.map((w) => w.close()));
    await closeAllQueues();
    await closeRedis();
    await closePg();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("[worker] Fatal startup error:", err);
  process.exit(1);
});
