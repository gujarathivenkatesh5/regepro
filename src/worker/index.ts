// Standalone BullMQ Worker + Repeatable Scheduler process for ReviewGeniePro on Hostinger KVM 4 VPS.
// Start with: node --import tsx src/worker/index.ts   (or compiled dist/worker/index.mjs)
// Concurrency is intentionally tuned low for shared KVM 4 vCPU/RAM limits.
import { Worker, type Job } from "bullmq";
import { createRedisConnection, closeRedis, redisConfigured } from "../lib/redis.server";
import { closePg, getPg } from "../lib/pg.server";
import { closeAllQueues, getQueue, QUEUE_NAMES } from "./queues";
import { runBackgroundJob } from "../lib/background-job-runner.server";
import type { RunnableJob } from "../lib/background-jobs";
import { sendEmail, type SendEmailInput } from "../lib/email.server";

const SCHEDULED_APP_JOBS: Array<{ name: RunnableJob; pattern: string }> = [
  { name: "wallet-sync", pattern: "33 2 * * *" },
  { name: "google-review-sync", pattern: "36 2 * * *" },
  { name: "ai-model-sync", pattern: "39 2 * * 0" },
  { name: "automations", pattern: "34 2,8,14,20 * * *" },
];

const SCHEDULED_DB_JOBS: Array<{ name: string; pattern: string; sql: string }> = [
  { name: "approve-held-affiliate-commissions", pattern: "23 2 * * *", sql: "SELECT public.approve_held_commissions()" },
  { name: "review-qr-purge-expired", pattern: "27 2 * * *", sql: "SELECT public.review_qr_purge_expired()" },
  { name: "affiliate-coupon-expiry-reminders", pattern: "29 2 * * *", sql: "SELECT public.coupon_expiry_reminders()" },
  { name: "purge-expired-ai-logs", pattern: "30 2 * * *", sql: "SELECT public.purge_expired_ai_logs()" },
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
  // Every minute: drain dynamic ai-key-import-* batch jobs registered in cron.job shim (migrations 0038/0044)
  await q.upsertJobScheduler(
    "db:dynamic-ai-key-imports",
    { pattern: "* * * * *", tz: "UTC" },
    { name: "dynamic-ai-key-imports", data: {}, opts: { attempts: 1 } },
  );
  console.log(`[worker] Registered ${SCHEDULED_APP_JOBS.length} app schedules, ${SCHEDULED_DB_JOBS.length} DB maintenance schedules, and dynamic AI key import poller (UTC).`);
}

async function handleSchedulerJob(job: Job) {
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

async function handleNotificationJob(job: Job) {
  if (job.name === "email") {
    return sendEmail(job.data as SendEmailInput);
  }
  if (job.name === "whatsapp") {
    const token = process.env["WHATSAPP_ACCESS_TOKEN"];
    const phoneId = process.env["WHATSAPP_PHONE_NUMBER_ID"];
    if (!token || !phoneId) {
      throw new Error("WhatsApp Cloud API is not configured (set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID).");
    }
    const { to, text } = job.data as { to: string; text: string };
    const res = await fetch(`https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", to, type: "text", text: { body: text } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`WhatsApp send failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    return { ok: true, channel: "whatsapp" };
  }
  if (job.name === "sms") {
    const webhookUrl = process.env["SMS_PROVIDER_WEBHOOK_URL"];
    const apiKey = process.env["SMS_PROVIDER_API_KEY"];
    if (!webhookUrl) {
      throw new Error("SMS provider is not configured (set SMS_PROVIDER_WEBHOOK_URL and SMS_PROVIDER_API_KEY).");
    }
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(job.data),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`SMS send failed (${res.status})`);
    return { ok: true, channel: "sms" };
  }
  throw new Error(`Unhandled notification job: ${job.name}`);
}

async function handleWebhookJob(job: Job) {
  const { businessId, endpointId, event, payload } = job.data as {
    businessId: string;
    endpointId: string;
    event: string;
    payload: Record<string, unknown>;
  };
  const { supabaseAdmin } = await import("../integrations/supabase/client.server");
  const { deliverWebhook } = await import("../lib/webhooks.server");
  const result = await deliverWebhook(supabaseAdmin, businessId, endpointId, event, payload);
  if (!result.ok) throw new Error(`Webhook delivery failed (${result.status ?? "network"})`);
  return result;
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
      concurrency: 1,
    }),
    new Worker(QUEUE_NAMES.wallet, handleWalletJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 1,
    }),
    new Worker(QUEUE_NAMES.notifications, handleNotificationJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 3,
    }),
    new Worker(QUEUE_NAMES.webhooks, handleWebhookJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 3,
    }),
    new Worker(QUEUE_NAMES.cleanup, handleSchedulerJob, {
      connection: createRedisConnection({ forBullMq: true }),
      concurrency: 1,
    }),
  ];

  for (const w of workers) {
    w.on("failed", (job, err) => {
      console.error(`[worker:${w.name}] job ${job?.name} (${job?.id}) failed:`, err.message);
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
