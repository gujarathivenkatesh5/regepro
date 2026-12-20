import { createFileRoute } from "@tanstack/react-router";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import path from "node:path";

async function storageHealthCheck(): Promise<{ ok: boolean }> {
  const root = path.resolve(process.env["STORAGE_ROOT"] ?? "/var/lib/reviewgeniepro/storage");
  try {
    await access(root, constants.R_OK | constants.W_OK);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export const Route = createFileRoute("/api/health")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async () => {
        const [{ pgHealthCheck }, { redisHealthCheck }] = await Promise.all([
          import("@/lib/pg.server"),
          import("@/lib/redis.server"),
        ]);
        const [db, redis, storage] = await Promise.all([
          pgHealthCheck(),
          redisHealthCheck(),
          storageHealthCheck(),
        ]);

        const dbRequired = process.env["NODE_ENV"] === "production" || Boolean(process.env["DATABASE_URL"]);
        const healthy = dbRequired ? db.ok : true;
        const status = healthy ? (redis.configured && !redis.ok ? "degraded" : "ok") : "unhealthy";

        return Response.json(
          {
            status,
            service: "reviewgeniepro",
            uptimeSeconds: Math.floor(process.uptime()),
            timestamp: new Date().toISOString(),
            checks: {
              database: { ok: db.ok, latencyMs: db.latencyMs },
              redis: { ok: redis.ok, configured: redis.configured, latencyMs: redis.latencyMs },
              storage: { ok: storage.ok },
            },
          },
          {
            status: healthy ? 200 : 503,
            headers: { "cache-control": "no-store" },
          },
        );
      },
    },
  },
});
