// Authenticated server functions for the Universal URL Redirect Manager.
// Supports Master Admin (platform-wide rules, authorized domains, global limits, analytics)
// AND Business Owners / explicitly permitted staff (strictly tenant-scoped rules & analytics).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "./business-id";
import {
  DEFAULT_REDIRECT_SETTINGS,
  exportRedirectsCsv,
  normalizeHost,
  parseRedirectsCsv,
  REDIRECT_MATCH_TYPES,
  simulateRedirect,
  validateRedirectRule,
  type RedirectDomainRecord,
  type RedirectSettings,
  type UrlRedirectRule,
} from "./url-redirects";
import type { UntypedDbClient } from "./untyped-db";

type RpcClient = {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
type AnyDb = UntypedDbClient & {
  rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

async function serviceDb(): Promise<AnyDb> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as AnyDb;
}

/** Reads the active deployed origin/host dynamically from VPS/runtime environment variables. */
function getDeployOrigin(): string {
  const raw =
    process.env["APP_ORIGIN"] ||
    process.env["PUBLIC_ORIGIN"] ||
    process.env["SITE_URL"] ||
    process.env["VITE_SUPABASE_URL"] ||
    "";
  return raw.trim().replace(/\/$/, "");
}

function getDeployHost(): string {
  return normalizeHost(getDeployOrigin());
}

async function invalidateCache(): Promise<void> {
  const { invalidateRedirectCache } = await import("./url-redirects.server");
  invalidateRedirectCache();
}

async function assertPlatformPerm(
  context: { supabase: unknown; userId: string },
  mode: "view" | "manage",
): Promise<void> {
  const rpc = context.supabase as RpcClient;
  const { data: isAdmin } = await rpc.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (isAdmin === true) return;
  const { data: canManage } = await rpc.rpc("has_platform_permission", { _perm: "redirects.manage" });
  if (canManage === true) return;
  if (mode === "view") {
    const { data: canView } = await rpc.rpc("has_platform_permission", { _perm: "redirects.view" });
    if (canView === true) return;
  }
  throw new Error("You don't have permission to manage platform URL redirects.");
}

async function assertBusinessPerm(
  context: { supabase: unknown; userId: string },
  businessId: string,
  mode: "view" | "manage",
): Promise<{ bid: string | null }> {
  const rpc = context.supabase as RpcClient;
  const { data: isAdmin } = await rpc.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  const { data: canMgr } = await rpc.rpc("can_manage_business", { _business_id: businessId });
  const { data: permManage } = await rpc.rpc("has_business_permission", {
    _business_id: businessId,
    _permission: "redirects.manage",
    _branch_id: null,
  });
  let allowed = isAdmin === true || canMgr === true || permManage === true;
  if (!allowed && mode === "view") {
    const { data: permView } = await rpc.rpc("has_business_permission", {
      _business_id: businessId,
      _permission: "redirects.view",
      _branch_id: null,
    });
    allowed = permView === true;
  }
  if (!allowed) {
    throw new Error("You don't have permission to access URL redirects for this business.");
  }
  const db = await serviceDb();
  const { data: biz } = await db.from("businesses").select("id, bid").eq("id", businessId).maybeSingle();
  if (!biz) throw new Error("Business not found.");
  return { bid: (biz as { bid?: string | null }).bid ?? null };
}

async function readAllRows<T>(queryBuilder: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  const pageSize = 1000;
  let from = 0;
  while (from < 100_000) {
    const { data, error } = await queryBuilder(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const batch = (Array.isArray(data) ? data : []) as T[];
    out.push(...batch);
    if (batch.length < pageSize) break;
    from += batch.length;
  }
  return out;
}

async function loadDomainsAndSettings(db: AnyDb): Promise<{ domains: RedirectDomainRecord[]; settings: RedirectSettings }> {
  const [domains, settingsRes] = await Promise.all([
    readAllRows<RedirectDomainRecord>((from, to) =>
      db.from("redirect_domains").select("*").order("scope", { ascending: true }).order("domain", { ascending: true }).range(from, to),
    ),
    db.from("url_redirect_settings").select("*").eq("id", 1).maybeSingle(),
  ]);
  const s = settingsRes?.data as Partial<RedirectSettings> | null;
  return {
    domains,
    settings: {
      global_max_redirects: Number(s?.global_max_redirects) || DEFAULT_REDIRECT_SETTINGS.global_max_redirects,
      default_business_max_redirects:
        Number(s?.default_business_max_redirects) || DEFAULT_REDIRECT_SETTINGS.default_business_max_redirects,
      max_chain_hops: Number(s?.max_chain_hops) || DEFAULT_REDIRECT_SETTINGS.max_chain_hops,
      allow_business_external_redirects: Boolean(s?.allow_business_external_redirects),
      cache_ttl_seconds: Number(s?.cache_ttl_seconds) || DEFAULT_REDIRECT_SETTINGS.cache_ttl_seconds,
    },
  };
}

async function loadAllRulesForValidation(db: AnyDb): Promise<UrlRedirectRule[]> {
  return readAllRows<UrlRedirectRule>((from, to) =>
    db.from("url_redirects").select("*").order("created_at", { ascending: false }).range(from, to),
  );
}

const redirectInputSchema = z.object({
  id: z.string().uuid().optional(),
  source_domain: z.string().max(255).nullable().optional(),
  source_path: z.string().trim().min(1).max(600),
  destination_url: z.string().trim().min(1).max(1200),
  status_code: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)]).default(301),
  match_type: z.enum(REDIRECT_MATCH_TYPES).default("exact"),
  preserve_query: z.boolean().default(true),
  normalize_trailing_slash: z.boolean().default(true),
  case_sensitive: z.boolean().default(false),
  allow_external: z.boolean().default(false),
  enabled: z.boolean().default(true),
  priority: z.number().int().min(0).max(10000).default(100),
  notes: z.string().max(500).default(""),
});

const businessIdSchema = z.string().regex(BUSINESS_ID_RE);

function computeAnalyticsSummary(rules: UrlRedirectRule[], hits: Array<Record<string, unknown>>) {
  const total = rules.length;
  const active = rules.filter((r) => r.enabled).length;
  const disabled = total - active;
  const totalVisits = rules.reduce((sum, r) => sum + Number(r.visits_count || 0), 0);
  const totalErrors = rules.reduce((sum, r) => sum + Number(r.error_count || 0), 0);
  const topUrls = [...rules]
    .sort((a, b) => Number(b.visits_count || 0) - Number(a.visits_count || 0))
    .slice(0, 8)
    .map((r) => ({
      id: r.id,
      source: `${r.source_domain ?? ""}${r.source_path}`,
      destination: r.destination_url,
      status_code: r.status_code,
      visits: Number(r.visits_count || 0),
      errors: Number(r.error_count || 0),
      enabled: r.enabled,
    }));

  const byDevice: Record<string, number> = {};
  const byReferrer: Record<string, number> = {};
  const byDay: Record<string, number> = {};
  const byStatus: Record<string, number> = {};
  for (const h of hits) {
    const count = Number(h["hit_count"] ?? 0);
    const dev = String(h["device_category"] ?? "other");
    const ref = String(h["referrer_host"] ?? "").trim() || "(direct)";
    const day = String(h["day"] ?? "");
    const status = String(h["status_code"] ?? "");
    byDevice[dev] = (byDevice[dev] ?? 0) + count;
    byReferrer[ref] = (byReferrer[ref] ?? 0) + count;
    if (day) byDay[day] = (byDay[day] ?? 0) + count;
    if (status) byStatus[status] = (byStatus[status] ?? 0) + count;
  }

  return {
    total,
    active,
    disabled,
    totalVisits,
    totalErrors,
    topUrls,
    byDevice: Object.entries(byDevice).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
    byReferrer: Object.entries(byReferrer).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 10),
    byDay: Object.entries(byDay).map(([day, count]) => ({ day, count })).sort((a, b) => a.day.localeCompare(b.day)).slice(-30),
    byStatus: Object.entries(byStatus).map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count),
  };
}

// =============================================================================
// Shared internal write / bulk / test helpers
// =============================================================================

async function performSaveRedirect(opts: {
  db: AnyDb;
  userId: string;
  scope: "platform" | "business";
  businessId: string | null;
  businessBid: string | null;
  input: z.infer<typeof redirectInputSchema>;
}) {
  const { domains, settings } = await loadDomainsAndSettings(opts.db);
  const allRules = await loadAllRulesForValidation(opts.db);

  // Enforce global / business redirect count limits on creation
  if (!opts.input.id) {
    if (opts.scope === "platform" && allRules.length >= settings.global_max_redirects) {
      throw new Error(`Global redirect limit reached (${settings.global_max_redirects}). Increase it in Redirect Settings.`);
    }
    if (opts.scope === "business") {
      const bizRulesCount = allRules.filter((r) => r.business_id === opts.businessId).length;
      const customDomainLimit = domains
        .filter((d) => d.scope === "business" && d.business_id === opts.businessId && d.verified)
        .reduce((max, d) => Math.max(max, d.max_redirects), 0);
      const maxAllowed = Math.max(settings.default_business_max_redirects, customDomainLimit);
      if (bizRulesCount >= maxAllowed) {
        throw new Error(`Redirect limit reached for this business (${maxAllowed}). Contact Master Admin to raise it.`);
      }
    }
  } else {
    // Prevent editing another tenant's rule
    const existing = allRules.find((r) => r.id === opts.input.id);
    if (!existing) throw new Error("Redirect rule not found.");
    if (opts.scope === "business" && existing.business_id !== opts.businessId) {
      throw new Error("You cannot modify a redirect rule belonging to another business.");
    }
  }

  const check = validateRedirectRule(opts.input, allRules, {
    scope: opts.scope,
    businessId: opts.businessId,
    businessBid: opts.businessBid,
    authorizedDomains: domains,
    settings,
    defaultHost: getDeployHost() || undefined,
  });
  if (!check.ok) {
    throw new Error(check.errors.join(" "));
  }

  const matchedDomain = check.normalized.source_domain
    ? domains.find(
        (d) =>
          d.verified &&
          normalizeHost(d.domain) === normalizeHost(check.normalized.source_domain) &&
          (opts.scope === "platform" ? d.scope === "platform" : d.business_id === opts.businessId || d.scope === "platform"),
      )
    : null;

  const payload = {
    business_id: opts.businessId,
    domain_id: matchedDomain?.id ?? null,
    source_domain: check.normalized.source_domain,
    source_path: check.normalized.source_path,
    destination_url: check.normalized.destination_url,
    status_code: check.normalized.status_code,
    match_type: check.normalized.match_type,
    preserve_query: opts.input.preserve_query,
    normalize_trailing_slash: opts.input.normalize_trailing_slash,
    case_sensitive: opts.input.case_sensitive,
    allow_external: check.normalized.allow_external,
    enabled: opts.input.enabled,
    priority: opts.input.priority,
    notes: opts.input.notes.trim(),
    updated_by: opts.userId,
  };

  if (opts.input.id) {
    const { data, error } = await opts.db
      .from("url_redirects")
      .update(payload)
      .eq("id", opts.input.id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    await invalidateCache();
    return { rule: data as UrlRedirectRule, warnings: check.warnings };
  }

  const { data, error } = await opts.db
    .from("url_redirects")
    .insert({ ...payload, created_by: opts.userId })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  await invalidateCache();
  return { rule: data as UrlRedirectRule, warnings: check.warnings };
}

async function performBulkImport(opts: {
  db: AnyDb;
  userId: string;
  scope: "platform" | "business";
  businessId: string | null;
  businessBid: string | null;
  csvText: string;
  dryRun: boolean;
}) {
  const rows = parseRedirectsCsv(opts.csvText);
  if (!rows.length) {
    return { total: 0, validCount: 0, insertedCount: 0, failedCount: 0, results: [] as Array<{ line: number; ok: boolean; source: string; destination: string; errors: string[]; warnings: string[] }> };
  }
  if (rows.length > 500) {
    throw new Error("Bulk import supports up to 500 redirects per batch.");
  }

  const { domains, settings } = await loadDomainsAndSettings(opts.db);
  const existing = await loadAllRulesForValidation(opts.db);
  const workingRules = [...existing];
  const results: Array<{ line: number; ok: boolean; source: string; destination: string; errors: string[]; warnings: string[] }> = [];
  const toInsert: Array<Record<string, unknown>> = [];

  for (const row of rows) {
    const check = validateRedirectRule(row, workingRules, {
      scope: opts.scope,
      businessId: opts.businessId,
      businessBid: opts.businessBid,
      authorizedDomains: domains,
      settings,
      defaultHost: getDeployHost() || undefined,
    });
    const sourceDisplay = `${row.source_domain ?? ""}${check.normalized.source_path || row.source_path}`;
    results.push({
      line: row.line,
      ok: check.ok,
      source: sourceDisplay,
      destination: check.normalized.destination_url || row.destination_url,
      errors: check.errors,
      warnings: check.warnings,
    });
    if (!check.ok) continue;

    // Add to workingRules so duplicates/loops INSIDE the same CSV batch are caught too!
    const tempRule: UrlRedirectRule = {
      id: `__csv_${row.line}`,
      business_id: opts.businessId,
      source_domain: check.normalized.source_domain,
      source_path: check.normalized.source_path,
      destination_url: check.normalized.destination_url,
      status_code: check.normalized.status_code,
      match_type: check.normalized.match_type,
      preserve_query: row.preserve_query,
      normalize_trailing_slash: row.normalize_trailing_slash,
      case_sensitive: row.case_sensitive,
      allow_external: check.normalized.allow_external,
      enabled: row.enabled,
      priority: 100,
      visits_count: 0,
      error_count: 0,
      notes: row.notes,
      created_at: new Date().toISOString(),
    };
    workingRules.push(tempRule);
    toInsert.push({
      business_id: opts.businessId,
      source_domain: tempRule.source_domain,
      source_path: tempRule.source_path,
      destination_url: tempRule.destination_url,
      status_code: tempRule.status_code,
      match_type: tempRule.match_type,
      preserve_query: tempRule.preserve_query,
      normalize_trailing_slash: tempRule.normalize_trailing_slash,
      case_sensitive: tempRule.case_sensitive,
      allow_external: tempRule.allow_external,
      enabled: tempRule.enabled,
      priority: 100,
      notes: tempRule.notes,
      created_by: opts.userId,
      updated_by: opts.userId,
    });
  }

  let insertedCount = 0;
  if (!opts.dryRun && toInsert.length > 0) {
    // Enforce quota before inserting
    if (opts.scope === "platform" && existing.length + toInsert.length > settings.global_max_redirects) {
      throw new Error(`Import exceeds global redirect limit (${settings.global_max_redirects}).`);
    }
    if (opts.scope === "business") {
      const bizCount = existing.filter((r) => r.business_id === opts.businessId).length;
      const customLimit = domains
        .filter((d) => d.scope === "business" && d.business_id === opts.businessId && d.verified)
        .reduce((max, d) => Math.max(max, d.max_redirects), 0);
      const maxAllowed = Math.max(settings.default_business_max_redirects, customLimit);
      if (bizCount + toInsert.length > maxAllowed) {
        throw new Error(`Import exceeds your business redirect limit (${maxAllowed}).`);
      }
    }
    const { data, error } = await opts.db.from("url_redirects").insert(toInsert).select("id");
    if (error) throw new Error(error.message);
    insertedCount = Array.isArray(data) ? data.length : toInsert.length;
    await invalidateCache();
  }

  return {
    total: rows.length,
    validCount: toInsert.length,
    insertedCount,
    failedCount: rows.length - toInsert.length,
    results,
  };
}

// =============================================================================
// Platform (Master Admin) Server Functions
// =============================================================================

export const listPlatformRedirects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertPlatformPerm(context, "view");
    const db = await serviceDb();
    const [rules, { domains, settings }, hits] = await Promise.all([
      loadAllRulesForValidation(db),
      loadDomainsAndSettings(db),
      readAllRows<Record<string, unknown>>((from, to) =>
        db.from("url_redirect_hits").select("day, status_code, device_category, referrer_host, hit_count, is_error").order("day", { ascending: false }).range(from, to),
      ),
    ]);
    return {
      deployOrigin: getDeployOrigin(),
      deployHost: getDeployHost(),
      rules,
      domains,
      settings,
      analytics: computeAnalyticsSummary(rules, hits),
    };
  });

export const savePlatformRedirect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => redirectInputSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertPlatformPerm(context, "manage");
    const db = await serviceDb();
    return performSaveRedirect({ db, userId: context.userId, scope: "platform", businessId: null, businessBid: null, input: data });
  });

export const togglePlatformRedirect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid(), enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertPlatformPerm(context, "manage");
    const db = await serviceDb();
    const { error } = await db.from("url_redirects").update({ enabled: data.enabled, updated_by: context.userId }).eq("id", data.id);
    if (error) throw new Error(error.message);
    await invalidateCache();
    return { ok: true };
  });

export const deletePlatformRedirect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertPlatformPerm(context, "manage");
    const db = await serviceDb();
    const { error } = await db.from("url_redirects").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    await invalidateCache();
    return { ok: true };
  });

export const bulkImportPlatformRedirects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ csvText: z.string().max(250_000), dryRun: z.boolean().default(true) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertPlatformPerm(context, "manage");
    const db = await serviceDb();
    return performBulkImport({ db, userId: context.userId, scope: "platform", businessId: null, businessBid: null, csvText: data.csvText, dryRun: data.dryRun });
  });

export const exportPlatformRedirects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertPlatformPerm(context, "view");
    const db = await serviceDb();
    const rules = await loadAllRulesForValidation(db);
    return { csv: exportRedirectsCsv(rules), count: rules.length };
  });

export const testPlatformRedirect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ url: z.string().trim().min(1).max(1200) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertPlatformPerm(context, "view");
    const db = await serviceDb();
    const [rules, { settings }] = await Promise.all([loadAllRulesForValidation(db), loadDomainsAndSettings(db)]);
    return simulateRedirect(rules, data.url, { defaultHost: getDeployHost() || undefined, maxHops: settings.max_chain_hops });
  });

export const saveRedirectDomain = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().uuid().optional(),
        domain: z.string().trim().min(3).max(255),
        scope: z.enum(["platform", "business"]),
        business_id: businessIdSchema.nullable().optional(),
        path_prefix: z.string().trim().min(1).max(200).default("/"),
        allow_external_destinations: z.boolean().default(false),
        verified: z.boolean().default(false),
        max_redirects: z.number().int().min(1).max(50000).default(500),
        notes: z.string().max(500).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertPlatformPerm(context, "manage");
    const host = normalizeHost(data.domain);
    if (!host || !host.includes(".") && host !== "localhost") {
      throw new Error("Enter a valid domain name (e.g. brand.example.com).");
    }
    if (data.scope === "business" && !data.business_id) {
      throw new Error("Select a business for business-scoped domains.");
    }
    const prefix = data.path_prefix.startsWith("/") ? data.path_prefix : `/${data.path_prefix}`;
    const db = await serviceDb();
    const payload = {
      domain: host,
      scope: data.scope,
      business_id: data.scope === "business" ? data.business_id ?? null : null,
      path_prefix: prefix,
      allow_external_destinations: data.allow_external_destinations,
      verified: data.verified,
      max_redirects: data.max_redirects,
      notes: data.notes.trim(),
    };
    const res = data.id
      ? await db.from("redirect_domains").update(payload).eq("id", data.id).select("*").single()
      : await db.from("redirect_domains").insert({ ...payload, created_by: context.userId }).select("*").single();
    if (res.error) throw new Error(res.error.message);
    await invalidateCache();
    return res.data as RedirectDomainRecord;
  });

export const deleteRedirectDomain = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertPlatformPerm(context, "manage");
    const db = await serviceDb();
    const { error } = await db.from("redirect_domains").delete().eq("id", data.id);
    if (error) throw new Error(error.message);
    await invalidateCache();
    return { ok: true };
  });

export const saveRedirectSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        global_max_redirects: z.number().int().min(10).max(500000),
        default_business_max_redirects: z.number().int().min(1).max(10000),
        max_chain_hops: z.number().int().min(1).max(10),
        allow_business_external_redirects: z.boolean(),
        cache_ttl_seconds: z.number().int().min(5).max(3600),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertPlatformPerm(context, "manage");
    const db = await serviceDb();
    const { data: saved, error } = await db
      .from("url_redirect_settings")
      .upsert({ id: 1, ...data, updated_by: context.userId })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    await invalidateCache();
    return saved as RedirectSettings;
  });

// =============================================================================
// Business Owner / Permitted Staff Server Functions (strictly tenant-isolated)
// =============================================================================

export const listBusinessRedirects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { bid } = await assertBusinessPerm(context, data.businessId, "view");
    const db = await serviceDb();
    const [rules, { domains, settings }, hits] = await Promise.all([
      readAllRows<UrlRedirectRule>((from, to) =>
        db.from("url_redirects").select("*").eq("business_id", data.businessId).order("created_at", { ascending: false }).range(from, to),
      ),
      loadDomainsAndSettings(db),
      readAllRows<Record<string, unknown>>((from, to) =>
        db.from("url_redirect_hits").select("day, status_code, device_category, referrer_host, hit_count, is_error").eq("business_id", data.businessId).order("day", { ascending: false }).range(from, to),
      ),
    ]);
    const visibleDomains = domains.filter((d) => d.scope === "platform" || d.business_id === data.businessId);
    return {
      deployOrigin: getDeployOrigin(),
      deployHost: getDeployHost(),
      businessBid: bid,
      rules,
      domains: visibleDomains,
      settings,
      analytics: computeAnalyticsSummary(rules, hits),
    };
  });

export const saveBusinessRedirect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => redirectInputSchema.extend({ businessId: businessIdSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { bid } = await assertBusinessPerm(context, data.businessId, "manage");
    const db = await serviceDb();
    const { businessId, ...input } = data;
    return performSaveRedirect({ db, userId: context.userId, scope: "business", businessId, businessBid: bid, input });
  });

export const toggleBusinessRedirect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema, id: z.string().uuid(), enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertBusinessPerm(context, data.businessId, "manage");
    const db = await serviceDb();
    const { error } = await db
      .from("url_redirects")
      .update({ enabled: data.enabled, updated_by: context.userId })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    await invalidateCache();
    return { ok: true };
  });

export const deleteBusinessRedirect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema, id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertBusinessPerm(context, data.businessId, "manage");
    const db = await serviceDb();
    const { error } = await db.from("url_redirects").delete().eq("id", data.id).eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    await invalidateCache();
    return { ok: true };
  });

export const bulkImportBusinessRedirects = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema, csvText: z.string().max(250_000), dryRun: z.boolean().default(true) }).parse(d))
  .handler(async ({ data, context }) => {
    const { bid } = await assertBusinessPerm(context, data.businessId, "manage");
    const db = await serviceDb();
    return performBulkImport({ db, userId: context.userId, scope: "business", businessId: data.businessId, businessBid: bid, csvText: data.csvText, dryRun: data.dryRun });
  });

export const exportBusinessRedirects = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema }).parse(d))
  .handler(async ({ data, context }) => {
    await assertBusinessPerm(context, data.businessId, "view");
    const db = await serviceDb();
    const rules = await readAllRows<UrlRedirectRule>((from, to) =>
      db.from("url_redirects").select("*").eq("business_id", data.businessId).order("created_at", { ascending: false }).range(from, to),
    );
    return { csv: exportRedirectsCsv(rules), count: rules.length };
  });

export const testBusinessRedirect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema, url: z.string().trim().min(1).max(1200) }).parse(d))
  .handler(async ({ data, context }) => {
    await assertBusinessPerm(context, data.businessId, "view");
    const db = await serviceDb();
    const [rules, { settings }] = await Promise.all([
      readAllRows<UrlRedirectRule>((from, to) =>
        db.from("url_redirects").select("*").eq("business_id", data.businessId).range(from, to),
      ),
      loadDomainsAndSettings(db),
    ]);
    return simulateRedirect(rules, data.url, { defaultHost: getDeployHost() || undefined, maxHops: settings.max_chain_hops });
  });
