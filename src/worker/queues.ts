// BullMQ queue definitions & safe producer helpers for ReviewGeniePro self-hosted workers.
import { Queue } from "bullmq";
import { createRedisConnection, redisConfigured } from "../lib/redis.server";

export const QUEUE_NAMES = {
  scheduler: "rgp-scheduler",
  ai: "rgp-ai",
  wallet: "rgp-wallet",
  notifications: "rgp-notifications",
  webhooks: "rgp-webhooks",
  reports: "rgp-reports",
  cleanup: "rgp-cleanup",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

const queues = new Map<QueueName, Queue>();

export function getQueue(name: QueueName): Queue | null {
  if (!redisConfigured()) return null;
  const existing = queues.get(name);
  if (existing) return existing;
  const q = new Queue(name, {
    connection: createRedisConnection({ forBullMq: true }),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: "exponential", delay: 30_000 },
      removeOnComplete: { count: 200, age: 7 * 86_400 },
      removeOnFail: { count: 500, age: 30 * 86_400 },
    },
  });
  queues.set(name, q);
  return q;
}

export async function enqueueJob<T extends Record<string, unknown>>(
  queueName: QueueName,
  jobName: string,
  payload: T,
  opts?: { jobId?: string; delayMs?: number; attempts?: number },
): Promise<string | null> {
  const q = getQueue(queueName);
  if (!q) return null;
  const job = await q.add(jobName, payload, {
    ...(opts?.jobId ? { jobId: opts.jobId } : {}),
    ...(opts?.delayMs ? { delay: opts.delayMs } : {}),
    ...(opts?.attempts ? { attempts: opts.attempts } : {}),
  });
  return job.id ?? null;
}

export async function closeAllQueues(): Promise<void> {
  await Promise.all([...queues.values()].map((q) => q.close()));
  queues.clear();
}
