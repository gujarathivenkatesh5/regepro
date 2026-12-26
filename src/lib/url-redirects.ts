// Pure Universal URL Redirect Engine — zero DB/DOM dependencies, 100% unit-testable.
// Shared identically across server-side HTTP redirect middleware, server functions, CSV tools,
// validation dialogs, and unit tests.

export const REDIRECT_STATUS_CODES = [301, 302, 307, 308] as const;
export type RedirectStatusCode = (typeof REDIRECT_STATUS_CODES)[number];

export const REDIRECT_STATUS_META: Record<
  RedirectStatusCode,
  { label: string; shortLabel: string; permanent: boolean; preservesMethod: boolean; recommended?: boolean }
> = {
  301: { label: "301 — Permanent Redirect (Recommended)", shortLabel: "301 Permanent", permanent: true, preservesMethod: false, recommended: true },
  302: { label: "302 — Temporary Redirect", shortLabel: "302 Temporary", permanent: false, preservesMethod: false },
  307: { label: "307 — Temporary (Preserve Method)", shortLabel: "307 Temp (Method)", permanent: false, preservesMethod: true },
  308: { label: "308 — Permanent (Preserve Method)", shortLabel: "308 Perm (Method)", permanent: true, preservesMethod: true },
};

export const REDIRECT_MATCH_TYPES = ["exact", "prefix", "wildcard"] as const;
export type RedirectMatchType = (typeof REDIRECT_MATCH_TYPES)[number];

export const REDIRECT_DEVICE_CATEGORIES = ["desktop", "mobile", "tablet", "bot", "other"] as const;
export type RedirectDeviceCategory = (typeof REDIRECT_DEVICE_CATEGORIES)[number];

export type RedirectDomainRecord = {
  id: string;
  domain: string;
  scope: "platform" | "business";
  business_id: string | null;
  path_prefix: string;
  allow_external_destinations: boolean;
  verified: boolean;
  verification_token?: string;
  max_redirects: number;
  notes: string;
  created_at: string;
  updated_at?: string;
};

export type UrlRedirectRule = {
  id: string;
  business_id: string | null;
  domain_id?: string | null;
  source_domain: string | null;
  source_path: string;
  destination_url: string;
  status_code: RedirectStatusCode;
  match_type: RedirectMatchType;
  preserve_query: boolean;
  normalize_trailing_slash: boolean;
  case_sensitive: boolean;
  allow_external: boolean;
  enabled: boolean;
  priority: number;
  visits_count: number;
  error_count: number;
  last_hit_at?: string | null;
  notes: string;
  created_at: string;
  updated_at?: string;
};

export type RedirectSettings = {
  global_max_redirects: number;
  default_business_max_redirects: number;
  max_chain_hops: number;
  allow_business_external_redirects: boolean;
  cache_ttl_seconds: number;
};

export const DEFAULT_REDIRECT_SETTINGS: RedirectSettings = {
  global_max_redirects: 10000,
  default_business_max_redirects: 100,
  max_chain_hops: 5,
  allow_business_external_redirects: false,
  cache_ttl_seconds: 60,
};

/** System-critical route prefixes that redirect rules may NEVER override. */
export const RESERVED_REDIRECT_PREFIXES = [
  "/api",
  "/lovable",
  "/auth",
  "/reset-password",
  "/register",
  "/admin",
  "/manage",
  "/dashboard",
  "/my-qr",
  "/qr-manage",
  "/storage",
  "/_build",
  "/_serverfn",
  "/_server",
  "/assets",
  "/__vite",
  "/sw.js",
  "/push-sw.js",
  "/workbox-",
  "/favicon",
  "/robots.txt",
  "/sitemap",
  "/llms.txt",
] as const;

export const INTERNAL_APP_ROUTES_HINT = new Set([
  "/",
  "/about",
  "/pricing",
  "/features",
  "/contact",
  "/faq",
  "/help",
  "/privacy",
  "/terms",
  "/refund-policy",
  "/blog",
  "/products",
  "/industries",
  "/india",
  "/wallet",
  "/audit",
  "/partners",
  "/affiliate-program",
  "/loyalty-checkin",
]);

/** Safe host normalization (strips port & whitespace, lowercases). */
export function normalizeHost(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw.trim().toLowerCase().replace(/^https?:\/\//, "").split("/")[0]?.split("?")[0]?.split("#")[0] ?? "";
  // Keep hostname without port unless IPv6 bracketed
  const host = cleaned.startsWith("[") ? cleaned : cleaned.split(":")[0] ?? "";
  return host.replace(/\.$/, "");
}

/** Reject dangerous schemes and malformed paths. */
export function hasDangerousScheme(raw: string): boolean {
  const s = Array.from(raw.trim().toLowerCase())
    .filter((ch) => ch.charCodeAt(0) > 0x20)
    .join("");
  return /^(?:javascript|data|vbscript|file|blob|about|ftp):/.test(s);
}

function isPrivateOrLocalHostname(host: string): boolean {
  const h = normalizeHost(host);
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local")) return true;
  if (h === "127.0.0.1" || h === "0.0.0.0" || h === "::1" || h === "[::1]") return true;
  const m = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/** Normalizes a source path (leading slash, collapses duplicate slashes, optional trailing-slash trim). */
export function normalizeSourcePath(
  raw: string,
  opts?: { normalizeTrailingSlash?: boolean; caseSensitive?: boolean },
): string {
  let p = (raw ?? "").trim();
  if (!p) return "";
  // If user pasted a full URL, extract pathname
  if (/^https?:\/\//i.test(p)) {
    try {
      p = new URL(p).pathname;
    } catch {
      return "";
    }
  }
  // Drop query/fragment from source path
  p = p.split("?")[0]?.split("#")[0] ?? "";
  if (!p.startsWith("/")) p = `/${p}`;
  // Collapse multiple slashes
  p = p.replace(/\/{2,}/g, "/");
  if ((opts?.normalizeTrailingSlash ?? true) && p.length > 1 && p.endsWith("/")) {
    p = p.slice(0, -1);
  }
  if (!opts?.caseSensitive && opts?.caseSensitive !== undefined) {
    // Only lowercase when caller explicitly requests comparison normalization
    p = p.toLowerCase();
  }
  return p;
}

/** Parses either a full URL or a relative path into `{ domain, path, query }`. */
export function parseUrlOrPath(raw: string): {
  domain: string | null;
  path: string;
  query: string;
  isAbsolute: boolean;
  valid: boolean;
} {
  const s = (raw ?? "").trim();
  if (!s || hasDangerousScheme(s)) {
    return { domain: null, path: "", query: "", isAbsolute: false, valid: false };
  }
  if (/^https?:\/\//i.test(s)) {
    try {
      const u = new URL(s);
      if (u.protocol !== "https:" && u.protocol !== "http:") {
        return { domain: null, path: "", query: "", isAbsolute: true, valid: false };
      }
      return {
        domain: normalizeHost(u.hostname),
        path: u.pathname.replace(/\/{2,}/g, "/") || "/",
        query: u.search || "",
        isAbsolute: true,
        valid: Boolean(u.hostname),
      };
    } catch {
      return { domain: null, path: "", query: "", isAbsolute: true, valid: false };
    }
  }
  if (s.startsWith("//")) {
    return { domain: null, path: "", query: "", isAbsolute: true, valid: false };
  }
  const qIdx = s.indexOf("?");
  const hIdx = s.indexOf("#");
  const splitIdx = qIdx >= 0 && hIdx >= 0 ? Math.min(qIdx, hIdx) : qIdx >= 0 ? qIdx : hIdx;
  const rawPath = splitIdx >= 0 ? s.slice(0, splitIdx) : s;
  const rawQuery = qIdx >= 0 ? (hIdx > qIdx ? s.slice(qIdx, hIdx) : s.slice(qIdx)) : "";
  const path = (rawPath.startsWith("/") ? rawPath : `/${rawPath}`).replace(/\/{2,}/g, "/");
  return { domain: null, path, query: rawQuery, isAbsolute: false, valid: !/[\r\n]/.test(s) };
}

/** True when a path targets an auth, API, admin, asset, or otherwise system-critical route. */
export function isReservedSystemPath(path: string): boolean {
  const p = normalizeSourcePath(path, { normalizeTrailingSlash: true }).toLowerCase();
  if (!p || p === "/") return p === "/";
  return RESERVED_REDIRECT_PREFIXES.some((prefix) => {
    if (prefix.endsWith("-")) return p.startsWith(prefix);
    return p === prefix || p.startsWith(`${prefix}/`) || p.startsWith(`${prefix}.`);
  });
}

/** Safe, anonymous device category classifier (never persists raw User-Agent strings). */
export function classifyDeviceCategory(userAgent: string | null | undefined): RedirectDeviceCategory {
  const ua = (userAgent ?? "").toLowerCase();
  if (!ua) return "other";
  if (/(bot|crawl|spider|slurp|mediapartners|facebookexternalhit|whatsapp|preview|curl|wget|headless)/.test(ua)) return "bot";
  if (/(ipad|tablet|playbook|silk)|(android(?!.*mobile))/.test(ua)) return "tablet";
  if (/(mobi|iphone|ipod|android.*mobile|windows phone|blackberry)/.test(ua)) return "mobile";
  if (/(mozilla|chrome|safari|firefox|edg|opera|macintosh|windows nt|linux)/.test(ua)) return "desktop";
  return "other";
}

/** Extracts lowercase referrer hostname only (strips paths & query params to protect privacy). */
export function extractReferrerHost(referrer: string | null | undefined): string {
  if (!referrer) return "";
  try {
    const u = new URL(referrer.trim());
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    return normalizeHost(u.hostname).slice(0, 120);
  } catch {
    return "";
  }
}

/** Allowed URL namespaces for a business owner on shared platform domains. */
export function businessAuthorizedPrefixes(businessId: string, bid?: string | null): string[] {
  const id = businessId.trim();
  const prefixes = [
    `/p/${id}`,
    `/r/${id}`,
    `/card/${id}`,
    `/shop/${id}`,
    `/book/${id}`,
    `/order/${id}`,
    `/stay/${id}`,
    `/queue/${id}`,
    `/support/${id}`,
    `/thanks/${id}`,
  ];
  const cleanBid = (bid ?? "").trim();
  if (cleanBid) {
    prefixes.push(`/b/${cleanBid}`, `/business/${cleanBid}`, `/review/${cleanBid}`, `/r/${cleanBid}`, `/card/${cleanBid}`);
  }
  return prefixes.map((p) => p.toLowerCase());
}

/** Checks whether a source domain + path is authorized for a given caller scope. */
export function isSourceAuthorized(opts: {
  sourceDomain: string | null;
  sourcePath: string;
  scope: "platform" | "business";
  businessId?: string | null;
  businessBid?: string | null;
  authorizedDomains: readonly RedirectDomainRecord[];
}): { ok: boolean; reason?: string } {
  const normDomain = normalizeHost(opts.sourceDomain);
  const normPath = normalizeSourcePath(opts.sourcePath, { normalizeTrailingSlash: true }).toLowerCase();

  if (opts.scope === "platform") {
    if (!normDomain) return { ok: true };
    const matched = opts.authorizedDomains.some(
      (d) => d.verified && d.scope === "platform" && normalizeHost(d.domain) === normDomain,
    );
    return matched
      ? { ok: true }
      : { ok: false, reason: `Domain "${normDomain}" is not registered as a verified platform domain.` };
  }

  // Business scope: must match either a verified custom domain owned by this business
  // OR an authorized business path namespace on a verified platform domain.
  if (!opts.businessId) {
    return { ok: false, reason: "Missing business context for redirect authorization." };
  }
  if (normDomain) {
    const customMatch = opts.authorizedDomains.find(
      (d) =>
        d.verified &&
        d.scope === "business" &&
        d.business_id === opts.businessId &&
        normalizeHost(d.domain) === normDomain &&
        (d.path_prefix === "/" || normPath === d.path_prefix.toLowerCase() || normPath.startsWith(`${d.path_prefix.toLowerCase().replace(/\/$/, "")}/`)),
    );
    if (customMatch) return { ok: true };

    const isPlatformDomain = opts.authorizedDomains.some(
      (d) => d.verified && d.scope === "platform" && normalizeHost(d.domain) === normDomain,
    );
    if (!isPlatformDomain) {
      return { ok: false, reason: `Domain "${normDomain}" is not verified for this business.` };
    }
  }

  const allowed = businessAuthorizedPrefixes(opts.businessId, opts.businessBid);
  const insideNamespace = allowed.some((prefix) => normPath === prefix || normPath.startsWith(`${prefix}/`) || normPath.startsWith(`${prefix}*`));
  if (!insideNamespace) {
    return {
      ok: false,
      reason: `Business redirects on the shared domain must stay inside your business namespace (e.g. /p/${opts.businessId}/..., /r/${opts.businessId}, /shop/${opts.businessId}/...). Verify a custom domain to redirect root paths.`,
    };
  }
  return { ok: true };
}

function wildcardToRegex(pattern: string, caseSensitive: boolean): RegExp {
  const escaped = pattern
    .split("*")
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("(.*)");
  return new RegExp(`^${escaped}$`, caseSensitive ? "" : "i");
}

function mergeQuery(destUrl: string, incomingSearch: string, preserveQuery: boolean): string {
  if (!preserveQuery || !incomingSearch || incomingSearch === "?") return destUrl;
  const cleanIncoming = incomingSearch.startsWith("?") ? incomingSearch.slice(1) : incomingSearch;
  if (!cleanIncoming) return destUrl;
  const hashIdx = destUrl.indexOf("#");
  const base = hashIdx >= 0 ? destUrl.slice(0, hashIdx) : destUrl;
  const hash = hashIdx >= 0 ? destUrl.slice(hashIdx) : "";
  const qIdx = base.indexOf("?");
  if (qIdx < 0) return `${base}?${cleanIncoming}${hash}`;

  const destPath = base.slice(0, qIdx);
  const destParams = new URLSearchParams(base.slice(qIdx + 1));
  const incomingParams = new URLSearchParams(cleanIncoming);
  for (const [k, v] of incomingParams.entries()) {
    if (!destParams.has(k)) destParams.append(k, v);
  }
  const qs = destParams.toString();
  return `${destPath}${qs ? `?${qs}` : ""}${hash}`;
}

function applyRuleTarget(
  rule: UrlRedirectRule,
  reqPath: string,
  reqSearch: string,
): { matched: boolean; target: string | null } {
  const path = rule.normalize_trailing_slash && reqPath.length > 1 && reqPath.endsWith("/")
    ? reqPath.slice(0, -1)
    : reqPath;
  const rulePath = rule.normalize_trailing_slash && rule.source_path.length > 1 && rule.source_path.endsWith("/")
    ? rule.source_path.slice(0, -1)
    : rule.source_path;

  const cmpReq = rule.case_sensitive ? path : path.toLowerCase();
  const cmpRule = rule.case_sensitive ? rulePath : rulePath.toLowerCase();

  if (rule.match_type === "exact") {
    if (cmpReq !== cmpRule) return { matched: false, target: null };
    return { matched: true, target: mergeQuery(rule.destination_url, reqSearch, rule.preserve_query) };
  }

  if (rule.match_type === "prefix") {
    const cleanPrefix = cmpRule.endsWith("/") && cmpRule.length > 1 ? cmpRule.slice(0, -1) : cmpRule;
    if (cmpReq !== cleanPrefix && !cmpReq.startsWith(`${cleanPrefix}/`)) {
      return { matched: false, target: null };
    }
    const tail = path.slice(cleanPrefix.length);
    let dest = rule.destination_url;
    if (tail && !dest.includes("?") && !dest.includes("#")) {
      dest = `${dest.replace(/\/$/, "")}${tail}`;
    } else if (tail && dest.includes("?")) {
      const [base, qs] = dest.split("?", 2);
      dest = `${(base ?? "").replace(/\/$/, "")}${tail}?${qs ?? ""}`;
    }
    return { matched: true, target: mergeQuery(dest, reqSearch, rule.preserve_query) };
  }

  // wildcard match (supports `*` capture substitution into destination `*`)
  const re = wildcardToRegex(rulePath, rule.case_sensitive);
  const m = path.match(re);
  if (!m) return { matched: false, target: null };
  let dest = rule.destination_url;
  let captureIdx = 1;
  if (dest.includes("*")) {
    dest = dest.replace(/\*/g, () => {
      const val = m[captureIdx] ?? m[m.length - 1] ?? "";
      captureIdx++;
      return val;
    });
  }
  return { matched: true, target: mergeQuery(dest, reqSearch, rule.preserve_query) };
}

function specificityRank(rule: UrlRedirectRule): number {
  const matchBase = rule.match_type === "exact" ? 3_000_000 : rule.match_type === "prefix" ? 2_000_000 : 1_000_000;
  const hostBonus = rule.source_domain ? 100_000 : 0;
  const lengthBonus = Math.min(rule.source_path.replace(/\*/g, "").length * 10, 90_000);
  return matchBase + hostBonus + lengthBonus;
}

export type MatchedRedirect = {
  rule: UrlRedirectRule;
  location: string;
  statusCode: RedirectStatusCode;
};

/** Evaluates active rules against an incoming host, path, and query string. */
export function matchRedirectRule(
  rules: readonly UrlRedirectRule[],
  reqHost: string,
  reqPath: string,
  reqSearch = "",
): MatchedRedirect | null {
  const host = normalizeHost(reqHost);
  const cleanPath = (reqPath || "/").replace(/\/{2,}/g, "/");

  // Never let any rule hijack reserved system paths even if somehow inserted directly into DB.
  if (isReservedSystemPath(cleanPath)) return null;

  const eligible = rules
    .filter((r) => {
      if (!r.enabled) return false;
      if (!r.source_domain) return true;
      return normalizeHost(r.source_domain) === host;
    })
    .sort((a, b) => {
      const specDiff = specificityRank(b) - specificityRank(a);
      if (specDiff !== 0) return specDiff;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return (b.created_at || "").localeCompare(a.created_at || "");
    });

  for (const rule of eligible) {
    const res = applyRuleTarget(rule, cleanPath, reqSearch);
    if (res.matched && res.target) {
      return { rule, location: res.target, statusCode: rule.status_code };
    }
  }
  return null;
}

export type RedirectSimulationHop = {
  step: number;
  url: string;
  ruleId?: string;
  statusCode?: RedirectStatusCode;
  matchType?: RedirectMatchType;
  target?: string;
};

export type RedirectSimulationResult = {
  finalUrl: string;
  hops: RedirectSimulationHop[];
  loopDetected: boolean;
  chainTooLong: boolean;
  externalFinal: boolean;
  matched: boolean;
};

export function resolveDefaultRedirectHost(
  preferredOriginOrHost?: string | null,
  authorizedDomains?: readonly RedirectDomainRecord[],
): string {
  const fromArg = normalizeHost(preferredOriginOrHost);
  if (fromArg) return fromArg;
  const fromPlatform = authorizedDomains?.find((d) => d.verified && d.scope === "platform" && d.domain !== "localhost" && d.domain !== "127.0.0.1");
  if (fromPlatform) return normalizeHost(fromPlatform.domain);
  return "localhost";
}

/** Traces redirect hops locally without making network requests. */
export function simulateRedirect(
  rules: readonly UrlRedirectRule[],
  rawUrl: string,
  opts?: { defaultHost?: string | undefined; maxHops?: number | undefined },
): RedirectSimulationResult {
  const maxHops = opts?.maxHops ?? 5;
  const parsed = parseUrlOrPath(rawUrl);
  const firstKnownHost = rules.find((r) => r.enabled && r.source_domain)?.source_domain ?? null;
  const defaultHost = resolveDefaultRedirectHost(opts?.defaultHost ?? firstKnownHost);
  let curHost = parsed.domain || defaultHost;
  let curPath = parsed.path || "/";
  let curSearch = parsed.query || "";
  const seen = new Set<string>();
  const hops: RedirectSimulationHop[] = [];
  let loopDetected = false;
  let chainTooLong = false;
  let externalFinal = false;

  for (let step = 1; step <= maxHops + 1; step++) {
    const key = `${curHost}${curPath}${curSearch}`;
    if (seen.has(key)) {
      loopDetected = true;
      break;
    }
    seen.add(key);

    const match = matchRedirectRule(rules, curHost, curPath, curSearch);
    if (!match) break;

    if (step > maxHops) {
      chainTooLong = true;
      break;
    }

    hops.push({
      step,
      url: `${curHost}${curPath}${curSearch}`,
      ruleId: match.rule.id,
      statusCode: match.statusCode,
      matchType: match.rule.match_type,
      target: match.location,
    });

    const nextParsed = parseUrlOrPath(match.location);
    if (!nextParsed.valid) break;
    if (nextParsed.isAbsolute && nextParsed.domain && nextParsed.domain !== curHost) {
      const nextIsKnownLocal = rules.some((r) => r.enabled && r.source_domain && normalizeHost(r.source_domain) === nextParsed.domain);
      if (!nextIsKnownLocal) {
        externalFinal = true;
        curHost = nextParsed.domain;
        curPath = nextParsed.path;
        curSearch = nextParsed.query;
        break;
      }
      curHost = nextParsed.domain;
    }
    curPath = nextParsed.path;
    curSearch = nextParsed.query;
  }

  const finalUrl =
    hops.length > 0 ? (hops[hops.length - 1]?.target ?? `${curHost}${curPath}${curSearch}`) : rawUrl.trim();

  return {
    finalUrl,
    hops,
    loopDetected,
    chainTooLong,
    externalFinal,
    matched: hops.length > 0,
  };
}

export type ValidationResult = {
  ok: boolean;
  errors: string[];
  warnings: string[];
  normalized: {
    source_domain: string | null;
    source_path: string;
    destination_url: string;
    status_code: RedirectStatusCode;
    match_type: RedirectMatchType;
    allow_external: boolean;
  };
  simulation?: RedirectSimulationResult;
};

/** Full pre-save validation: format, safety, domain auth, reserved routes, duplicates, loops, chains, conflicts. */
export function validateRedirectRule(
  candidate: {
    id?: string | undefined;
    source_domain?: string | null | undefined;
    source_path: string;
    destination_url: string;
    status_code: number;
    match_type: RedirectMatchType;
    preserve_query?: boolean | undefined;
    normalize_trailing_slash?: boolean | undefined;
    case_sensitive?: boolean | undefined;
    allow_external?: boolean | undefined;
    enabled?: boolean | undefined;
    priority?: number | undefined;
  },
  existingRules: readonly UrlRedirectRule[],
  ctx: {
    scope: "platform" | "business";
    businessId?: string | null;
    businessBid?: string | null;
    authorizedDomains: readonly RedirectDomainRecord[];
    settings: RedirectSettings;
    defaultHost?: string | undefined;
  },
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  const parsedSource = parseUrlOrPath(candidate.source_path);
  const sourceDomain = normalizeHost(candidate.source_domain ?? parsedSource.domain ?? "") || null;
  const matchType: RedirectMatchType = REDIRECT_MATCH_TYPES.includes(candidate.match_type)
    ? candidate.match_type
    : "exact";
  const normalizeSlash = candidate.normalize_trailing_slash ?? true;
  const caseSensitive = candidate.case_sensitive ?? false;
  const sourcePath = parsedSource.valid
    ? normalizeSourcePath(parsedSource.path, { normalizeTrailingSlash: normalizeSlash })
    : "";

  const statusCode = (REDIRECT_STATUS_CODES as readonly number[]).includes(candidate.status_code)
    ? (candidate.status_code as RedirectStatusCode)
    : 301;
  if (!(REDIRECT_STATUS_CODES as readonly number[]).includes(candidate.status_code)) {
    errors.push("Redirect status code must be 301, 302, 307, or 308.");
  }

  if (!parsedSource.valid || !sourcePath) {
    errors.push("Source URL must be a valid path starting with '/' or a full http(s) URL.");
  } else {
    if (sourcePath.length > 500) errors.push("Source path is too long (maximum 500 characters).");
    if (isReservedSystemPath(sourcePath)) {
      errors.push(`"${sourcePath}" is a protected system route (auth, API, admin, assets, or root) and cannot be redirected.`);
    }
    if (matchType === "wildcard" && !sourcePath.includes("*")) {
      warnings.push("Wildcard match selected without '*'. Consider using Exact or Prefix match.");
    }
    if (matchType === "exact" && sourcePath.includes("*")) {
      warnings.push("Source path contains '*' but Match Type is Exact. Switch to Wildcard to match multiple paths.");
    }
  }

  const parsedDest = parseUrlOrPath(candidate.destination_url);
  let destUrl = candidate.destination_url.trim();
  let isExternal = false;

  if (!parsedDest.valid || !destUrl) {
    errors.push("Destination URL is invalid or uses a blocked scheme (only relative paths or http/https URLs are allowed).");
  } else if (destUrl.length > 1000) {
    errors.push("Destination URL is too long (maximum 1,000 characters).");
  } else if (parsedDest.isAbsolute && parsedDest.domain) {
    const knownAuthorized = ctx.authorizedDomains.some(
      (d) => d.verified && normalizeHost(d.domain) === parsedDest.domain,
    );
    const sameAsSource = sourceDomain !== null && parsedDest.domain === sourceDomain;
    isExternal = !knownAuthorized && !sameAsSource;

    if (isExternal) {
      if (isPrivateOrLocalHostname(parsedDest.domain) && ctx.scope !== "platform") {
        errors.push("External redirect destinations cannot point to private or loopback IP addresses.");
      }
      const businessAllowedExternal =
        ctx.settings.allow_business_external_redirects ||
        ctx.authorizedDomains.some(
          (d) =>
            d.verified &&
            d.scope === "business" &&
            d.business_id === ctx.businessId &&
            d.allow_external_destinations &&
            (!sourceDomain || normalizeHost(d.domain) === sourceDomain),
        );
      if (ctx.scope === "business" && !businessAllowedExternal) {
        errors.push("External-domain redirects require Master Admin authorization for this business.");
      } else if (!candidate.allow_external && ctx.scope === "business") {
        errors.push("Confirm external destination authorization before redirecting outside your domain.");
      } else {
        warnings.push(`Redirects visitors externally to ${parsedDest.domain}.`);
      }
    }
  } else if (!destUrl.startsWith("/")) {
    destUrl = `/${destUrl}`;
  }

  // Domain & namespace ownership check
  if (sourcePath) {
    const authCheck = isSourceAuthorized({
      sourceDomain,
      sourcePath,
      scope: ctx.scope,
      businessId: ctx.businessId ?? null,
      businessBid: ctx.businessBid ?? null,
      authorizedDomains: ctx.authorizedDomains,
    });
    if (!authCheck.ok) {
      errors.push(authCheck.reason ?? "You are not authorized to redirect this domain or path.");
    }
  }

  // Existing app route warning
  if (sourcePath && INTERNAL_APP_ROUTES_HINT.has(sourcePath.toLowerCase())) {
    warnings.push(`"${sourcePath}" matches an existing application page — activating this redirect will override it.`);
  }

  // Self-redirect guard
  if (sourcePath && parsedDest.valid) {
    const cmpSrc = caseSensitive ? sourcePath : sourcePath.toLowerCase();
    const normDestPath = normalizeSourcePath(parsedDest.path, { normalizeTrailingSlash: normalizeSlash });
    const cmpDest = caseSensitive ? normDestPath : normDestPath.toLowerCase();
    const destIsPlatformHost = Boolean(
      parsedDest.domain &&
        ctx.authorizedDomains.some((d) => d.verified && d.scope === "platform" && normalizeHost(d.domain) === parsedDest.domain),
    );
    const sameHost =
      !parsedDest.isAbsolute ||
      (parsedDest.domain && sourceDomain && parsedDest.domain === sourceDomain) ||
      (!sourceDomain && destIsPlatformHost);
    if (sameHost && cmpSrc === cmpDest && !parsedDest.query) {
      errors.push("Self-redirect detected: a URL cannot redirect to itself.");
    }
  }

  // Duplicate & wildcard/prefix conflict check
  const peers = existingRules.filter((r) => r.id !== candidate.id);
  if (sourcePath) {
    const dup = peers.find((r) => {
      const sameHost = normalizeHost(r.source_domain) === normalizeHost(sourceDomain);
      const cmpA = caseSensitive || r.case_sensitive ? sourcePath : sourcePath.toLowerCase();
      const cmpB = caseSensitive || r.case_sensitive ? r.source_path : r.source_path.toLowerCase();
      return sameHost && r.match_type === matchType && cmpA === cmpB;
    });
    if (dup) {
      errors.push(`Duplicate redirect rule already exists for "${sourceDomain ?? "*"}${sourcePath}" (${matchType}).`);
    }

    // Warn about overlapping wildcard/prefix rules
    const overlap = peers.find((r) => {
      if (!r.enabled) return false;
      if (normalizeHost(r.source_domain) !== normalizeHost(sourceDomain)) return false;
      if (r.match_type === "exact" && matchType === "exact") return false;
      const a = sourcePath.toLowerCase();
      const b = r.source_path.toLowerCase();
      if (r.match_type === "prefix" && (a === b || a.startsWith(`${b}/`))) return true;
      if (matchType === "prefix" && (b === a || b.startsWith(`${a}/`))) return true;
      if (r.match_type === "wildcard" && wildcardToRegex(b, false).test(a.replace(/\*/g, "sample"))) return true;
      if (matchType === "wildcard" && wildcardToRegex(a, false).test(b.replace(/\*/g, "sample"))) return true;
      return false;
    });
    if (overlap && !dup) {
      warnings.push(
        `Overlaps with existing ${overlap.match_type} rule "${overlap.source_domain ?? "*"}${overlap.source_path}". Exact rules always win over prefix/wildcard rules.`,
      );
    }
  }

  // Simulate chain & loop detection
  let simulation: RedirectSimulationResult | undefined;
  if (sourcePath && parsedDest.valid && errors.length === 0) {
    const candidateRule: UrlRedirectRule = {
      id: candidate.id ?? "__candidate__",
      business_id: ctx.businessId ?? null,
      source_domain: sourceDomain,
      source_path: sourcePath,
      destination_url: destUrl,
      status_code: statusCode,
      match_type: matchType,
      preserve_query: candidate.preserve_query ?? true,
      normalize_trailing_slash: normalizeSlash,
      case_sensitive: caseSensitive,
      allow_external: isExternal || Boolean(candidate.allow_external),
      enabled: candidate.enabled ?? true,
      priority: candidate.priority ?? 100,
      visits_count: 0,
      error_count: 0,
      notes: "",
      created_at: new Date().toISOString(),
    };
    const testPath = sourcePath.includes("*") ? sourcePath.replace(/\*/g, "sample") : sourcePath;
    const defaultHost = resolveDefaultRedirectHost(sourceDomain ?? ctx.defaultHost, ctx.authorizedDomains);
    simulation = simulateRedirect([...peers, candidateRule], `https://${defaultHost}${testPath}`, {
      defaultHost,
      maxHops: ctx.settings.max_chain_hops,
    });
    if (simulation.loopDetected) {
      errors.push("Redirect loop detected: following this rule cycles back to an earlier URL.");
    } else if (simulation.chainTooLong) {
      errors.push(`Redirect chain exceeds the maximum allowed ${ctx.settings.max_chain_hops} hops.`);
    } else if (simulation.hops.length > 1) {
      warnings.push(`Creates a ${simulation.hops.length}-hop redirect chain ending at "${simulation.finalUrl}". Consider pointing directly to the final destination.`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    normalized: {
      source_domain: sourceDomain,
      source_path: sourcePath,
      destination_url: destUrl,
      status_code: statusCode,
      match_type: matchType,
      allow_external: isExternal || Boolean(candidate.allow_external),
    },
    ...(simulation ? { simulation } : {}),
  };
}

// ---------- RFC-4180 CSV Import / Export (formula-injection safe) ----------

export type CsvRedirectRow = {
  line: number;
  source_domain: string | null;
  source_path: string;
  destination_url: string;
  status_code: number;
  match_type: RedirectMatchType;
  preserve_query: boolean;
  normalize_trailing_slash: boolean;
  case_sensitive: boolean;
  enabled: boolean;
  notes: string;
};

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseBool(v: string | undefined, fallback: boolean): boolean {
  if (!v) return fallback;
  const s = v.trim().toLowerCase();
  if (["true", "1", "yes", "on", "active", "enabled"].includes(s)) return true;
  if (["false", "0", "no", "off", "disabled", "inactive"].includes(s)) return false;
  return fallback;
}

export function parseRedirectsCsv(csvText: string): CsvRedirectRow[] {
  const lines = (csvText ?? "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith("#"));
  if (!lines.length) return [];

  const firstCols = parseCsvLine(lines[0]!).map((c) => c.toLowerCase().replace(/[^a-z0-9_]/g, "_"));
  const hasHeader = firstCols.some((c) => ["source", "source_url", "source_path", "old_url", "from"].includes(c));
  const startIdx = hasHeader ? 1 : 0;

  const colIdx = (names: string[], fallbackIdx: number) => {
    if (!hasHeader) return fallbackIdx;
    const i = firstCols.findIndex((c) => names.includes(c));
    return i >= 0 ? i : -1;
  };

  const iDomain = colIdx(["source_domain", "domain", "host"], -1);
  const iSource = colIdx(["source_url", "source_path", "source", "old_url", "from"], 0);
  const iDest = colIdx(["destination_url", "destination", "target", "new_url", "to"], 1);
  const iStatus = colIdx(["status_code", "status", "type", "http_status"], 2);
  const iMatch = colIdx(["match_type", "match"], 3);
  const iQuery = colIdx(["preserve_query", "keep_query"], -1);
  const iSlash = colIdx(["normalize_trailing_slash", "trailing_slash"], -1);
  const iCase = colIdx(["case_sensitive"], -1);
  const iEnabled = colIdx(["enabled", "active"], -1);
  const iNotes = colIdx(["notes", "note"], -1);

  const rows: CsvRedirectRow[] = [];
  for (let i = startIdx; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]!);
    const rawSource = iSource >= 0 ? (cols[iSource] ?? "") : "";
    const rawDest = iDest >= 0 ? (cols[iDest] ?? "") : "";
    if (!rawSource && !rawDest) continue;
    const parsedSrc = parseUrlOrPath(rawSource);
    const rawDom = iDomain >= 0 ? (cols[iDomain] ?? "") : "";
    const rawStatus = iStatus >= 0 ? Number(cols[iStatus]) : 301;
    const rawMatch = (iMatch >= 0 ? (cols[iMatch] ?? "") : "").toLowerCase();
    const matchType: RedirectMatchType = (REDIRECT_MATCH_TYPES as readonly string[]).includes(rawMatch)
      ? (rawMatch as RedirectMatchType)
      : rawSource.includes("*")
        ? "wildcard"
        : "exact";

    rows.push({
      line: i + 1,
      source_domain: normalizeHost(rawDom || parsedSrc.domain || "") || null,
      source_path: parsedSrc.path || rawSource,
      destination_url: rawDest,
      status_code: Number.isFinite(rawStatus) && rawStatus > 0 ? rawStatus : 301,
      match_type: matchType,
      preserve_query: parseBool(iQuery >= 0 ? cols[iQuery] : undefined, true),
      normalize_trailing_slash: parseBool(iSlash >= 0 ? cols[iSlash] : undefined, true),
      case_sensitive: parseBool(iCase >= 0 ? cols[iCase] : undefined, false),
      enabled: parseBool(iEnabled >= 0 ? cols[iEnabled] : undefined, true),
      notes: iNotes >= 0 ? (cols[iNotes] ?? "").slice(0, 500) : "",
    });
  }
  return rows;
}

function csvCell(v: unknown): string {
  let s = String(v ?? "");
  // Prevent CSV formula injection when opened in Excel/Sheets
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function exportRedirectsCsv(rules: readonly UrlRedirectRule[]): string {
  const header = [
    "source_domain",
    "source_path",
    "destination_url",
    "status_code",
    "match_type",
    "preserve_query",
    "normalize_trailing_slash",
    "case_sensitive",
    "enabled",
    "visits_count",
    "error_count",
    "notes",
    "created_at",
  ].join(",");
  const lines = rules.map((r) =>
    [
      r.source_domain ?? "",
      r.source_path,
      r.destination_url,
      r.status_code,
      r.match_type,
      r.preserve_query,
      r.normalize_trailing_slash,
      r.case_sensitive,
      r.enabled,
      r.visits_count,
      r.error_count,
      r.notes,
      r.created_at,
    ]
      .map(csvCell)
      .join(","),
  );
  return [header, ...lines].join("\n");
}
