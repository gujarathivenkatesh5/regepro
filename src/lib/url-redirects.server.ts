// Server-side cached URL redirect resolver & privacy-safe hit recorder.
// Zero JS required: invoked from requestMiddleware in src/start.ts BEFORE SSR / 404 handling.
import {
  classifyDeviceCategory,
  DEFAULT_REDIRECT_SETTINGS,
  extractReferrerHost,
  isReservedSystemPath,
  matchRedirectRule,
  normalizeHost,
  type RedirectSettings,
  type UrlRedirectRule,
} from "./url-redirects";
import type { UntypedDbClient } from "./untyped-db";

type AnyDb = UntypedDbClient & {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

type CacheEntry = {
  rules: UrlRedirectRule[];
  settings: RedirectSettings;
  version: number;
  loadedAt: number;
  versionCheckedAt: number;
};

let cache: CacheEntry | null = null;
let inflightLoad: Promise<CacheEntry> | null = null;

// Short poll interval so mutations from another worker/instance propagate fast without hitting DB on every single request.
const VERSION_CHECK_INTERVAL_MS = 5_000;

async function getAdminDb(): Promise<AnyDb> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as AnyDb;
}

/** Immediately drops the in-memory redirect cache after any mutation. */
export function invalidateRedirectCache(): void {
  cache = null;
}

export function getRedirectCacheStats() {
  return {
    loaded: Boolean(cache),
    ruleCount: cache?.rules.length ?? 0,
    version: cache?.version ?? 0,
    loadedAt: cache?.loadedAt ?? 0,
  };
}

async function fetchAllActiveRedirects(db: AnyDb): Promise<UrlRedirectRule[]> {
  const out: UrlRedirectRule[] = [];
  const pageSize = 1000;
  let from = 0;
  while (from < 50_000) {
    const { data, error } = await db
      .from("url_redirects")
      .select(
        "id, business_id, domain_id, source_domain, source_path, destination_url, status_code, match_type, preserve_query, normalize_trailing_slash, case_sensitive, allow_external, enabled, priority, visits_count, error_count, last_hit_at, notes, created_at, updated_at",
      )
      .eq("enabled", true)
      .order("priority", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const batch = (Array.isArray(data) ? data : []) as UrlRedirectRule[];
    out.push(...batch);
    if (batch.length < pageSize) break;
    from += batch.length;
  }
  return out;
}

async function loadCache(): Promise<CacheEntry> {
  if (inflightLoad) return inflightLoad;
  inflightLoad = (async () => {
    try {
      const db = await getAdminDb();
      const [rules, settingsRes, versionRes] = await Promise.all([
        fetchAllActiveRedirects(db),
        db.from("url_redirect_settings").select("*").eq("id", 1).maybeSingle(),
        db.from("redirect_cache_version").select("version").eq("id", 1).maybeSingle(),
      ]);
      const s = settingsRes?.data as Partial<RedirectSettings> | null;
      const entry: CacheEntry = {
        rules,
        settings: {
          global_max_redirects: Number(s?.global_max_redirects) || DEFAULT_REDIRECT_SETTINGS.global_max_redirects,
          default_business_max_redirects:
            Number(s?.default_business_max_redirects) || DEFAULT_REDIRECT_SETTINGS.default_business_max_redirects,
          max_chain_hops: Number(s?.max_chain_hops) || DEFAULT_REDIRECT_SETTINGS.max_chain_hops,
          allow_business_external_redirects: Boolean(s?.allow_business_external_redirects),
          cache_ttl_seconds: Number(s?.cache_ttl_seconds) || DEFAULT_REDIRECT_SETTINGS.cache_ttl_seconds,
        },
        version: Number((versionRes?.data as { version?: number } | null)?.version ?? 1),
        loadedAt: Date.now(),
        versionCheckedAt: Date.now(),
      };
      cache = entry;
      return entry;
    } finally {
      inflightLoad = null;
    }
  })();
  return inflightLoad;
}

async function getActiveRedirectCache(): Promise<CacheEntry | null> {
  try {
    const now = Date.now();
    if (!cache) return await loadCache();
    const ttlMs = Math.max(5, cache.settings.cache_ttl_seconds) * 1000;
    if (now - cache.loadedAt >= ttlMs) return await loadCache();
    if (now - cache.versionCheckedAt >= VERSION_CHECK_INTERVAL_MS) {
      cache.versionCheckedAt = now;
      const db = await getAdminDb();
      const { data } = await db.from("redirect_cache_version").select("version").eq("id", 1).maybeSingle();
      const dbVersion = Number((data as { version?: number } | null)?.version ?? cache.version);
      if (dbVersion !== cache.version) {
        return await loadCache();
      }
    }
    return cache;
  } catch (err) {
    // Fail open: never break normal application requests if cache lookup hits a transient DB error.
    console.warn("[url-redirects] cache lookup skipped:", err instanceof Error ? err.message : String(err));
    return cache;
  }
}

function shouldBypassRedirectCheck(request: Request, url: URL): boolean {
  // Never intercept TanStack Start server functions, assets, APIs, auth, or dashboards.
  if (request.headers.get("x-tsr-serverfn")) return true;
  if (request.method === "OPTIONS") return true;
  const p = url.pathname;
  if (p === "/" || isReservedSystemPath(p)) return true;
  // Skip obvious static file requests (except html/extensionless URLs).
  if (/\.(?:js|mjs|css|map|png|jpg|jpeg|webp|gif|svg|ico|woff2?|ttf|eot|json|xml|txt|webmanifest)$/i.test(p)) {
    return true;
  }
  return false;
}

function recordHitFireAndForget(
  ruleId: string,
  statusCode: number,
  request: Request,
  sourcePath: string,
  destinationUrl: string,
  isError = false,
): void {
  const device = classifyDeviceCategory(request.headers.get("user-agent"));
  const referrerHost = extractReferrerHost(request.headers.get("referer"));
  void getAdminDb()
    .then((db) =>
      db.rpc("record_redirect_hit", {
        _redirect_id: ruleId,
        _status_code: statusCode,
        _device_category: device,
        _referrer_host: referrerHost,
        _source_path: sourcePath,
        _destination_url: destinationUrl,
        _is_error: isError,
      }),
    )
    .catch(() => {
      // Analytics errors must never block visitor redirects.
    });
}

/**
 * Evaluates incoming HTTP requests against active redirect rules and returns a real
 * HTTP 301 / 302 / 307 / 308 Response (or null to let normal app routing continue).
 */
export async function resolveHttpRedirect(request: Request): Promise<Response | null> {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return null;
  }
  if (shouldBypassRedirectCheck(request, url)) return null;

  const entry = await getActiveRedirectCache();
  if (!entry || entry.rules.length === 0) return null;

  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = normalizeHost(forwardedHost || request.headers.get("host") || url.hostname);
  const match = matchRedirectRule(entry.rules, host, url.pathname, url.search);
  if (!match) return null;

  // Guard against accidental self-redirect at runtime.
  const currentAbs = `${url.origin}${url.pathname}${url.search}`;
  const isSelfRelative = match.location === `${url.pathname}${url.search}` || match.location === url.pathname;
  const isSelfAbs = match.location === currentAbs;
  if (isSelfRelative || isSelfAbs) {
    recordHitFireAndForget(match.rule.id, match.statusCode, request, url.pathname, match.location, true);
    return null;
  }

  recordHitFireAndForget(match.rule.id, match.statusCode, request, url.pathname, match.location, false);

  const isPermanent = match.statusCode === 301 || match.statusCode === 308;
  return new Response(null, {
    status: match.statusCode,
    headers: {
      location: match.location,
      "cache-control": isPermanent ? "public, max-age=300" : "no-store",
      "x-rgp-redirect": "1",
    },
  });
}
