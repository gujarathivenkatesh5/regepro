// Self-hosted Redis client (ioredis) with graceful degradation, caching helpers, and sliding-window rate limiting.
// BullMQ workers create dedicated connections via createRedisConnection() (maxRetriesPerRequest: null).
import Redis from "ioredis";

const PREFIX = (process.env["REDIS_KEY_PREFIX"] ?? "rgp:").trim();

let client: Redis | null = null;

export function redisUrl(): string {
  return (process.env["REDIS_URL"] ?? "").trim();
}

export function redisConfigured(): boolean {
  return redisUrl().length > 0;
}

export function createRedisConnection(options?: { forBullMq?: boolean }): Redis {
  const url = redisUrl();
  if (!url) throw new Error("Missing REDIS_URL environment variable.");
  const instance = new Redis(url, {
    maxRetriesPerRequest: options?.forBullMq ? null : 2,
    enableReadyCheck: true,
    lazyConnect: !options?.forBullMq,
    retryStrategy(times) {
      return Math.min(times * 250, 5000);
    },
  });
  instance.on("error", (err) => {
    console.error("[redis] connection error:", err.message);
  });
  return instance;
}

export function getRedis(): Redis | null {
  if (!redisConfigured()) return null;
  if (!client) client = createRedisConnection({ forBullMq: false });
  return client;
}

export async function closeRedis(): Promise<void> {
  if (!client) return;
  const current = client;
  client = null;
  await current.quit().catch(() => current.disconnect());
}

export async function redisHealthCheck(): Promise<{ ok: boolean; configured: boolean; latencyMs: number; error?: string }> {
  if (!redisConfigured()) return { ok: false, configured: false, latencyMs: 0, error: "REDIS_URL not configured" };
  const start = Date.now();
  try {
    const r = getRedis();
    if (!r) return { ok: false, configured: false, latencyMs: 0 };
    if (r.status === "wait") await r.connect();
    const pong = await r.ping();
    return { ok: pong === "PONG", configured: true, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message.slice(0, 120) : "redis error",
    };
  }
}

export async function cacheGet<T>(key: string): Promise<T | null> {
  const r = getRedis();
  if (!r) return null;
  try {
    if (r.status === "wait") await r.connect();
    const raw = await r.get(`${PREFIX}${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: unknown, ttlSeconds: number): Promise<void> {
  const r = getRedis();
  if (!r) return;
  try {
    if (r.status === "wait") await r.connect();
    await r.set(`${PREFIX}${key}`, JSON.stringify(value), "EX", Math.max(1, Math.floor(ttlSeconds)));
  } catch {
    // Non-fatal cache write failure.
  }
}

export async function cacheDel(key: string): Promise<void> {
  const r = getRedis();
  if (!r) return;
  try {
    if (r.status === "wait") await r.connect();
    await r.del(`${PREFIX}${key}`);
  } catch {
    // Non-fatal cache delete failure.
  }
}

const RATE_LIMIT_LUA = `
local count = redis.call('INCR', KEYS[1])
local ttl = redis.call('TTL', KEYS[1])
if count == 1 or ttl == -1 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
  ttl = tonumber(ARGV[1])
end
return { count, ttl }
`;

/**
 * Atomic fixed-window rate limiter backed by Redis Lua script.
 * Returns { allowed, remaining, resetSeconds }. Fails open (allowed: true) if Redis is unavailable.
 */
export async function allowRateLimit(
  bucket: string,
  maxRequests: number,
  windowSeconds: number,
): Promise<{ allowed: boolean; remaining: number; resetSeconds: number }> {
  const r = getRedis();
  if (!r) return { allowed: true, remaining: maxRequests, resetSeconds: windowSeconds };
  const key = `${PREFIX}rl:${bucket}`;
  try {
    if (r.status === "wait") await r.connect();
    const res = (await r.eval(RATE_LIMIT_LUA, 1, key, String(Math.max(1, Math.floor(windowSeconds))))) as [number, number];
    const count = Number(res[0] ?? 1);
    const ttl = Number(res[1] ?? windowSeconds);
    const remaining = Math.max(0, maxRequests - count);
    return { allowed: count <= maxRequests, remaining, resetSeconds: ttl > 0 ? ttl : windowSeconds };
  } catch {
    return { allowed: true, remaining: maxRequests, resetSeconds: windowSeconds };
  }
}
