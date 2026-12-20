// Direct pooled PostgreSQL client for self-hosted VPS runtime.
// Used for health checks, RLS-scoped storage metadata operations, and scheduled DB maintenance jobs.
// Pool size is intentionally bounded for Hostinger KVM 4 shared resources.
import postgres from "postgres";

export type PgSql = ReturnType<typeof postgres>;

let pool: PgSql | null = null;

export function databaseUrl(): string {
  const primary = (process.env["DATABASE_URL"] ?? "").trim();
  if (primary) return primary;
  return (process.env["LOVABLE_DB_MIGRATION_URL"] ?? "").trim();
}

export function pgConfigured(): boolean {
  return databaseUrl().length > 0;
}

export function getPg(): PgSql {
  if (pool) return pool;
  const url = databaseUrl();
  if (!url) {
    throw new Error("Missing DATABASE_URL environment variable for direct PostgreSQL connection.");
  }
  const parsedMax = Number(process.env["PG_POOL_MAX"]);
  const maxConnections = Number.isFinite(parsedMax) && parsedMax > 0 ? Math.min(25, Math.max(2, Math.floor(parsedMax))) : 10;
  pool = postgres(url, {
    max: maxConnections,
    idle_timeout: 30,
    connect_timeout: 10,
    max_lifetime: 60 * 30,
    prepare: true,
    onnotice: () => {},
  });
  return pool;
}

export async function closePg(): Promise<void> {
  if (!pool) return;
  const current = pool;
  pool = null;
  await current.end({ timeout: 5 });
}

export async function pgHealthCheck(): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  if (!pgConfigured()) return { ok: false, latencyMs: 0, error: "DATABASE_URL not configured" };
  const start = Date.now();
  try {
    const sql = getPg();
    await sql`SELECT 1`;
    return { ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message.slice(0, 120) : "database error",
    };
  }
}
