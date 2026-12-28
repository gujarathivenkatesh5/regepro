// Server-side Universal Conversion API engine for ReviewGeniePro.
// Strictly Master-Admin / server-only. Never exposes decrypted API secrets to browsers.
// Sends official HTTP payloads to Meta CAPI, GA4 Measurement Protocol, TikTok Events API,
// LinkedIn Conversions API, Snapchat CAPI, and optional safe public HTTPS custom webhooks.
import { createHmac } from "node:crypto";
import { decryptSecret } from "./ai-crypto";
import { ipIsPrivate } from "./ai-hub-rules";
import { getPg, pgConfigured } from "./pg.server";
import {
  AD_PLATFORM_SPECS,
  PRIMARY_TRACKED_DOMAIN,
  isAdPlatform,
  isTrackedDomain,
  normalizeEmailForHash,
  normalizeHostname,
  normalizePhoneForHash,
  providerEventName,
  sanitizeEventMeta,
  sha256Hex,
  type AdPlatform,
  type AttributionTouch,
  type CanonicalAdEvent,
  type ConsentMode,
  type ConsentStatus,
} from "./ad-tracking-rules";

export type AdTrackingSettingsRow = {
  allowed_domains: string[];
  tracking_enabled: boolean;
  consent_mode: ConsentMode;
  attribution_window_days: number;
  event_retention_days: number;
  updated_at: string;
};

export type AdIntegrationRow = {
  platform: AdPlatform;
  display_name: string;
  enabled: boolean;
  browser_enabled: boolean;
  server_enabled: boolean;
  pixel_id: string;
  conversion_id: string;
  ad_account_id: string;
  test_event_code: string;
  event_map: Record<string, string>;
  config_meta: Record<string, unknown>;
  secret_ciphertext: string | null;
  secret_iv: string | null;
  secret_last4: string | null;
  status: "pending_setup" | "configured" | "verified" | "error";
  last_tested_at: string | null;
  last_test_ok: boolean | null;
  last_test_error: string | null;
  last_event_at: string | null;
  notes: string;
  updated_at: string;
};

export type RecordAdEventInput = {
  eventId: string;
  eventName: CanonicalAdEvent;
  domain: string;
  source: "browser" | "server" | "webhook" | "test";
  visitorId?: string | null;
  userId?: string | null;
  businessId?: string | null;
  paymentId?: string | null;
  pagePath?: string;
  referrer?: string;
  valuePaise?: number | null;
  currency?: string;
  isRevenueVerified?: boolean;
  consentGranted?: boolean;
  touch?: Partial<AttributionTouch> | null;
  email?: string | null;
  phone?: string | null;
  clientIp?: string | null;
  userAgent?: string | null;
  meta?: Record<string, unknown> | null;
  occurredAt?: string;
};

const DEFAULT_SETTINGS: AdTrackingSettingsRow = {
  allowed_domains: [PRIMARY_TRACKED_DOMAIN],
  tracking_enabled: true,
  consent_mode: "banner_opt_in",
  attribution_window_days: 30,
  event_retention_days: 180,
  updated_at: new Date(0).toISOString(),
};

export function aiSecretEnv(): string {
  return (process.env["AI_KEYS_SECRET"] ?? "").trim();
}

export async function loadAdSettings(): Promise<AdTrackingSettingsRow> {
  if (!pgConfigured()) return DEFAULT_SETTINGS;
  try {
    const sql = getPg();
    const rows = (await sql`
      SELECT allowed_domains, tracking_enabled, consent_mode, attribution_window_days, event_retention_days, updated_at
      FROM public.ad_tracking_settings
      WHERE id = 1
      LIMIT 1
    `) as unknown as AdTrackingSettingsRow[];
    return rows[0] ?? DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export async function loadAdIntegrations(): Promise<AdIntegrationRow[]> {
  if (!pgConfigured()) return [];
  try {
    const sql = getPg();
    return (await sql`
      SELECT platform, display_name, enabled, browser_enabled, server_enabled,
             pixel_id, conversion_id, ad_account_id, test_event_code,
             event_map, config_meta, secret_ciphertext, secret_iv, secret_last4,
             status, last_tested_at, last_test_ok, last_test_error, last_event_at,
             notes, updated_at
      FROM public.ad_platform_integrations
      ORDER BY CASE platform
        WHEN 'meta' THEN 1
        WHEN 'google_ga4' THEN 2
        WHEN 'google_ads' THEN 3
        WHEN 'tiktok' THEN 4
        WHEN 'linkedin' THEN 5
        WHEN 'snapchat' THEN 6
        WHEN 'x' THEN 7
        WHEN 'microsoft' THEN 8
        ELSE 9
      END
    `) as unknown as AdIntegrationRow[];
  } catch {
    return [];
  }
}

/** Public, zero-secret config served only for enabled domains (never exposes tokens or ad account IDs). */
export async function getPublicAdConfig(requestHost: string) {
  const settings = await loadAdSettings();
  const host = normalizeHostname(requestHost);
  const domainAllowed = isTrackedDomain(host, settings.allowed_domains);
  if (!settings.tracking_enabled || !domainAllowed) {
    return {
      enabled: false,
      domain: host,
      domainAllowed,
      consentMode: settings.consent_mode,
      attributionWindowDays: settings.attribution_window_days,
      pixels: [] as Array<{
        platform: AdPlatform;
        pixelId: string;
        conversionId: string;
        eventMap: Record<string, string>;
      }>,
    };
  }
  const rows = await loadAdIntegrations();
  const pixels = rows
    .filter(
      (r) =>
        r.enabled &&
        r.browser_enabled &&
        AD_PLATFORM_SPECS[r.platform]?.browserSupported &&
        r.pixel_id.trim().length > 0 &&
        AD_PLATFORM_SPECS[r.platform].pixelPattern.test(r.pixel_id.trim()),
    )
    .map((r) => ({
      platform: r.platform,
      pixelId: r.pixel_id.trim(),
      conversionId: r.conversion_id.trim(),
      eventMap: (r.event_map ?? {}) as Record<string, string>,
    }));
  return {
    enabled: true,
    domain: host,
    domainAllowed: true,
    consentMode: settings.consent_mode,
    attributionWindowDays: settings.attribution_window_days,
    pixels,
  };
}

function isLoopbackHost(h: string): boolean {
  return h === "localhost" || h === "127.0.0.1" || h === "::1" || h === "[::1]" || h === "0.0.0.0";
}

/**
 * Resolves the effective request hostname without blindly trusting arbitrary X-Forwarded-Host headers.
 * Non-loopback request URL hosts are authoritative; behind a local reverse proxy, Host is used and
 * any conflicting X-Forwarded-Host is rejected.
 */
export function resolveTrackedRequestHost(request: Request): string {
  const urlHost = normalizeHostname(new URL(request.url).hostname);
  const hostHeader = normalizeHostname(request.headers.get("host")?.split(",")[0] ?? "");
  const xfhHost = normalizeHostname(request.headers.get("x-forwarded-host")?.split(",")[0] ?? "");

  if (urlHost && !isLoopbackHost(urlHost)) {
    return urlHost;
  }
  if (hostHeader && !isLoopbackHost(hostHeader)) {
    if (xfhHost && xfhHost !== hostHeader) return "";
    return hostHeader;
  }
  return urlHost || hostHeader;
}

/** Persists first-party visitor attribution (first-touch / last-touch / consent / user-business links). */
export async function upsertAdAttribution(input: {
  visitorId: string;
  firstTouch?: Partial<AttributionTouch> | null;
  lastTouch?: Partial<AttributionTouch> | null;
  consentStatus?: ConsentStatus;
  userId?: string | null;
  businessId?: string | null;
}): Promise<{ ok: boolean; error?: string }> {
  if (!pgConfigured()) return { ok: false, error: "pg_unconfigured" };
  if (!input.visitorId || input.visitorId.length < 8) return { ok: false, error: "invalid_visitor" };
  try {
    const sql = getPg();
    const consent = input.consentStatus ?? null;
    await sql`
      INSERT INTO public.ad_attributions (
        visitor_id, first_touch, last_touch, consent_status, consent_updated_at,
        user_id, business_id, first_seen_at, last_seen_at
      )
      VALUES (
        ${input.visitorId.slice(0, 100)},
        ${JSON.stringify(input.firstTouch ?? {})}::jsonb,
        ${JSON.stringify(input.lastTouch ?? {})}::jsonb,
        ${consent ?? "unknown"},
        ${consent ? new Date().toISOString() : null},
        ${input.userId ?? null},
        ${input.businessId ?? null},
        now(),
        now()
      )
      ON CONFLICT (visitor_id) DO UPDATE SET
        first_touch = CASE
          WHEN (public.ad_attributions.user_id IS NOT NULL OR public.ad_attributions.business_id IS NOT NULL)
               AND ${input.userId ?? null}::uuid IS NULL
               AND ${input.businessId ?? null}::text IS NULL
            THEN public.ad_attributions.first_touch
          WHEN public.ad_attributions.first_touch = '{}'::jsonb THEN EXCLUDED.first_touch
          ELSE public.ad_attributions.first_touch
        END,
        last_touch = CASE
          WHEN (public.ad_attributions.user_id IS NOT NULL OR public.ad_attributions.business_id IS NOT NULL)
               AND ${input.userId ?? null}::uuid IS NULL
               AND ${input.businessId ?? null}::text IS NULL
            THEN public.ad_attributions.last_touch
          WHEN EXCLUDED.last_touch <> '{}'::jsonb THEN EXCLUDED.last_touch
          ELSE public.ad_attributions.last_touch
        END,
        consent_status = CASE
          WHEN (public.ad_attributions.user_id IS NOT NULL OR public.ad_attributions.business_id IS NOT NULL)
               AND ${input.userId ?? null}::uuid IS NULL
               AND ${input.businessId ?? null}::text IS NULL
            THEN public.ad_attributions.consent_status
          ELSE COALESCE(${consent}, public.ad_attributions.consent_status)
        END,
        consent_updated_at = CASE
          WHEN (public.ad_attributions.user_id IS NOT NULL OR public.ad_attributions.business_id IS NOT NULL)
               AND ${input.userId ?? null}::uuid IS NULL
               AND ${input.businessId ?? null}::text IS NULL
            THEN public.ad_attributions.consent_updated_at
          WHEN ${consent}::text IS NOT NULL THEN now()
          ELSE public.ad_attributions.consent_updated_at
        END,
        user_id = CASE
          WHEN public.ad_attributions.user_id IS NULL THEN ${input.userId ?? null}::uuid
          ELSE public.ad_attributions.user_id
        END,
        business_id = CASE
          WHEN public.ad_attributions.business_id IS NULL
               AND (public.ad_attributions.user_id IS NULL OR public.ad_attributions.user_id = ${input.userId ?? null}::uuid)
            THEN ${input.businessId ?? null}::text
          ELSE public.ad_attributions.business_id
        END,
        last_seen_at = CASE
          WHEN (public.ad_attributions.user_id IS NOT NULL OR public.ad_attributions.business_id IS NOT NULL)
               AND ${input.userId ?? null}::uuid IS NULL
               AND ${input.businessId ?? null}::text IS NULL
            THEN public.ad_attributions.last_seen_at
          ELSE now()
        END
    `;
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[ad-tracking] attribution upsert failed:", message);
    return { ok: false, error: message };
  }
}

/** Loads latest attribution touch linked to a business or user (used by server-verified payment conversions). */
export async function lookupAttributionForEntity(args: {
  businessId?: string | null;
  userId?: string | null;
}): Promise<{
  visitorId: string | null;
  touch: Partial<AttributionTouch> | null;
  consentGranted: boolean;
}> {
  if (!pgConfigured()) return { visitorId: null, touch: null, consentGranted: false };
  try {
    const sql = getPg();
    const [settings, rows] = await Promise.all([
      loadAdSettings(),
      sql`
        SELECT visitor_id, last_touch, first_touch, consent_status
        FROM public.ad_attributions
        WHERE (${args.businessId ?? null}::text IS NOT NULL AND business_id = ${args.businessId ?? null})
           OR (${args.userId ?? null}::uuid IS NOT NULL AND user_id = ${args.userId ?? null}::uuid)
        ORDER BY
          CASE WHEN business_id = ${args.businessId ?? null} THEN 0 ELSE 1 END,
          last_seen_at DESC
        LIMIT 1
      ` as unknown as Promise<
        Array<{
          visitor_id: string;
          last_touch: Partial<AttributionTouch> | null;
          first_touch: Partial<AttributionTouch> | null;
          consent_status: ConsentStatus;
        }>
      >,
    ]);
    const row = rows[0];
    if (!row) return { visitorId: null, touch: null, consentGranted: false };
    const touch =
      row.last_touch && Object.keys(row.last_touch).length > 0
        ? row.last_touch
        : row.first_touch;
    const consentGranted =
      row.consent_status === "granted" ||
      (settings.consent_mode === "banner_opt_out" && row.consent_status !== "denied");
    return {
      visitorId: row.visitor_id,
      touch: touch ?? null,
      consentGranted,
    };
  } catch {
    return { visitorId: null, touch: null, consentGranted: false };
  }
}

export function safePublicHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  const rawHostMatch = trimmed.match(/^https:\/\/([^/?#@\s:]+)(?::\d+)?(?:[/?#]|$)/i);
  if (rawHostMatch) {
    const rh = rawHostMatch[1]!.toLowerCase();
    // Reject decimal/hex/octal integer hosts and non-canonical dotted IPv4 literals.
    if (/^(?:\d+|0x[0-9a-f]+)$/i.test(rh)) return false;
    if (/^(?:(?:0x[0-9a-f]+|\d+)\.){1,3}(?:0x[0-9a-f]+|\d+)$/i.test(rh)) {
      const parts = rh.split(".");
      if (parts.length !== 4 || parts.some((p) => /^0x/i.test(p) || (p.length > 1 && p.startsWith("0")))) {
        return false;
      }
    }
  }
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:") return false;
    if (u.username || u.password) return false;
    if (u.port && u.port !== "443") return false;
    const h = u.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "");
    if (!h || h.includes("%")) return false;
    if (
      h === "localhost" ||
      h.endsWith(".localhost") ||
      h.endsWith(".local") ||
      h.endsWith(".internal") ||
      h.endsWith(".lan") ||
      h === "metadata" ||
      h === "metadata.google.internal"
    ) {
      return false;
    }
    if (ipIsPrivate(h)) return false;
    if (h.includes(":")) {
      if (/^(?:0+:){2,}0*1?$/.test(h) || /^::/.test(h) || /^ff[0-9a-f]{2}:/.test(h)) return false;
    } else if (!h.includes(".")) {
      return false;
    }
    if (/^\d+$/.test(h) || /^0\./.test(h)) return false;
    return true;
  } catch {
    return false;
  }
}

async function resolveSecret(row: AdIntegrationRow): Promise<string> {
  if (!row.secret_ciphertext || !row.secret_iv) return "";
  const secret = aiSecretEnv();
  if (!secret || secret.length < 32) {
    throw new Error("AI_KEYS_SECRET (min 32 chars) is required to decrypt ad platform tokens.");
  }
  return decryptSecret(row.secret_ciphertext, row.secret_iv, secret);
}

type ProviderSendResult = {
  status: "sent" | "failed" | "skipped_no_creds" | "skipped_no_consent" | "skipped_unsupported";
  httpStatus?: number;
  responseExcerpt?: string;
  errorMessage?: string;
  sanitizedPayload: Record<string, unknown>;
};

async function sendToProvider(
  row: AdIntegrationRow,
  ev: {
    id: string;
    eventId: string;
    eventName: CanonicalAdEvent;
    providerEvent: string;
    domain: string;
    pagePath: string;
    referrer: string;
    valuePaise: number | null;
    currency: string;
    clickId: string;
    clickIdType: string;
    visitorId: string | null;
    userId: string | null;
    occurredAt: string;
    consentGranted: boolean;
    email?: string | null;
    phone?: string | null;
    clientIp?: string | null;
    userAgent?: string | null;
    meta: Record<string, unknown>;
    isTest?: boolean;
  },
): Promise<ProviderSendResult> {
  const spec = AD_PLATFORM_SPECS[row.platform];
  if (!spec.serverApiSupported) {
    return {
      status: "skipped_unsupported",
      errorMessage: spec.docsNote,
      sanitizedPayload: { event: ev.providerEvent, note: "browser_only_provider" },
    };
  }
  if (!ev.consentGranted && !ev.isTest) {
    return {
      status: "skipped_no_consent",
      errorMessage: "Skipped because visitor denied advertising consent.",
      sanitizedPayload: { event: ev.providerEvent, consent: false },
    };
  }

  let token = "";
  try {
    token = await resolveSecret(row);
  } catch (err) {
    return {
      status: "failed",
      errorMessage: err instanceof Error ? err.message : "Failed to decrypt token",
      sanitizedPayload: { event: ev.providerEvent },
    };
  }

  const endpointCustom =
    row.platform === "custom" ? String(row.config_meta?.["endpointUrl"] ?? "").trim() : "";

  if (row.platform !== "custom" && !token) {
    return {
      status: "skipped_no_creds",
      errorMessage: `Missing ${spec.secretLabel}.`,
      sanitizedPayload: { event: ev.providerEvent },
    };
  }
  if (row.platform === "custom" && !safePublicHttpsUrl(endpointCustom)) {
    return {
      status: "skipped_no_creds",
      errorMessage: "Custom endpoint URL is missing or not a valid public https:// URL.",
      sanitizedPayload: { event: ev.providerEvent },
    };
  }

  const emailNorm = normalizeEmailForHash(ev.email);
  const phoneNorm = normalizePhoneForHash(ev.phone);
  const emHash = emailNorm ? await sha256Hex(emailNorm) : "";
  const phHash = phoneNorm ? await sha256Hex(phoneNorm) : "";
  const extHash = ev.userId ? await sha256Hex(ev.userId) : ev.visitorId ? await sha256Hex(ev.visitorId) : "";
  const unixSec = Math.floor((Date.parse(ev.occurredAt) || Date.now()) / 1000);
  const valueUnits = ev.valuePaise != null ? Math.round(ev.valuePaise) / 100 : undefined;
  const sourceUrl = `https://${normalizeHostname(ev.domain) || PRIMARY_TRACKED_DOMAIN}${ev.pagePath || "/"}`;

  let targetUrl = "";
  const headers: Record<string, string> = { "content-type": "application/json" };
  let body: Record<string, unknown> = {};
  let sanitizedPayload: Record<string, unknown> = {};

  if (row.platform === "meta") {
    if (!row.pixel_id.trim()) {
      return { status: "skipped_no_creds", errorMessage: "Missing Meta Pixel / Dataset ID.", sanitizedPayload: {} };
    }
    const userData: Record<string, unknown> = {
      ...(emHash ? { em: [emHash] } : {}),
      ...(phHash ? { ph: [phHash] } : {}),
      ...(extHash ? { external_id: [extHash] } : {}),
      ...(ev.clientIp ? { client_ip_address: ev.clientIp } : {}),
      ...(ev.userAgent ? { client_user_agent: ev.userAgent } : {}),
      ...(ev.clickIdType === "fbclid" && ev.clickId
        ? { fbc: `fb.1.${unixSec}.${ev.clickId}` }
        : {}),
    };
    const eventObj: Record<string, unknown> = {
      event_name: ev.providerEvent,
      event_time: unixSec,
      event_id: ev.eventId,
      action_source: "website",
      event_source_url: sourceUrl,
      user_data: userData,
      custom_data: {
        ...(valueUnits !== undefined ? { currency: ev.currency, value: valueUnits } : {}),
        ...ev.meta,
      },
    };
    body = {
      data: [eventObj],
      ...(row.test_event_code.trim() ? { test_event_code: row.test_event_code.trim() } : {}),
    };
    sanitizedPayload = body;
    targetUrl = `https://graph.facebook.com/v21.0/${encodeURIComponent(row.pixel_id.trim())}/events?access_token=${encodeURIComponent(token)}`;
  } else if (row.platform === "google_ga4") {
    if (!row.pixel_id.trim()) {
      return { status: "skipped_no_creds", errorMessage: "Missing GA4 Measurement ID.", sanitizedPayload: {} };
    }
    body = {
      client_id: ev.visitorId || `rgp.${unixSec}`,
      ...(ev.userId ? { user_id: extHash.slice(0, 36) } : {}),
      events: [
        {
          name: ev.providerEvent.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 40),
          params: {
            engagement_time_msec: 1,
            page_location: sourceUrl,
            ...(valueUnits !== undefined ? { currency: ev.currency, value: valueUnits, transaction_id: ev.eventId } : {}),
            ...(ev.meta["plan"] ? { plan: String(ev.meta["plan"]) } : {}),
          },
        },
      ],
    };
    sanitizedPayload = body;
    targetUrl = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(row.pixel_id.trim())}&api_secret=${encodeURIComponent(token)}`;
  } else if (row.platform === "tiktok") {
    if (!row.pixel_id.trim()) {
      return { status: "skipped_no_creds", errorMessage: "Missing TikTok Pixel ID.", sanitizedPayload: {} };
    }
    headers["Access-Token"] = token;
    body = {
      event_source: "web",
      event_source_id: row.pixel_id.trim(),
      ...(row.test_event_code.trim() ? { test_event_code: row.test_event_code.trim() } : {}),
      data: [
        {
          event: ev.providerEvent,
          event_time: unixSec,
          event_id: ev.eventId,
          user: {
            ...(emHash ? { email: emHash } : {}),
            ...(phHash ? { phone: phHash } : {}),
            ...(extHash ? { external_id: extHash } : {}),
            ...(ev.clickIdType === "ttclid" && ev.clickId ? { ttclid: ev.clickId } : {}),
            ...(ev.clientIp ? { ip: ev.clientIp } : {}),
            ...(ev.userAgent ? { user_agent: ev.userAgent } : {}),
          },
          page: { url: sourceUrl, ...(ev.referrer ? { referrer: ev.referrer } : {}) },
          properties: {
            ...(valueUnits !== undefined ? { currency: ev.currency, value: valueUnits } : {}),
            ...ev.meta,
          },
        },
      ],
    };
    sanitizedPayload = body;
    targetUrl = "https://business-api.tiktok.com/open_api/v1.3/event/track/";
  } else if (row.platform === "linkedin") {
    const conversionUrn = row.conversion_id.trim();
    if (!conversionUrn) {
      return { status: "skipped_no_creds", errorMessage: "Missing LinkedIn Conversion Rule URN.", sanitizedPayload: {} };
    }
    headers["authorization"] = `Bearer ${token}`;
    headers["LinkedIn-Version"] = "202501";
    headers["X-Restli-Protocol-Version"] = "2.0.0";
    const userIds: Array<{ idType: string; idValue: string }> = [];
    if (emHash) userIds.push({ idType: "SHA256_EMAIL", idValue: emHash });
    if (ev.clickIdType === "li_fat_id" && ev.clickId) {
      userIds.push({ idType: "LINKEDIN_FIRST_PARTY_ADS_TRACKING_UUID", idValue: ev.clickId });
    }
    body = {
      conversion: conversionUrn.startsWith("urn:")
        ? conversionUrn
        : `urn:lla:llaPartnerConversion:${conversionUrn}`,
      conversionHappenedAt: unixSec * 1000,
      eventId: ev.eventId,
      ...(valueUnits !== undefined
        ? { conversionValue: { currencyCode: ev.currency, amount: String(valueUnits) } }
        : {}),
      user: { userIds },
    };
    sanitizedPayload = body;
    targetUrl = "https://api.linkedin.com/rest/conversionEvents";
  } else if (row.platform === "snapchat") {
    if (!row.pixel_id.trim()) {
      return { status: "skipped_no_creds", errorMessage: "Missing Snap Pixel ID.", sanitizedPayload: {} };
    }
    body = {
      data: [
        {
          event_name: ev.providerEvent,
          action_source: "WEB",
          event_time: unixSec,
          event_id: ev.eventId,
          event_source_url: sourceUrl,
          user_data: {
            ...(emHash ? { em: [emHash] } : {}),
            ...(phHash ? { ph: [phHash] } : {}),
            ...(ev.clickIdType === "sc_click_id" || ev.clickIdType === "sccid"
              ? { sc_click_id: ev.clickId }
              : {}),
            ...(ev.clientIp ? { client_ip_address: ev.clientIp } : {}),
            ...(ev.userAgent ? { client_user_agent: ev.userAgent } : {}),
          },
          custom_data: {
            ...(valueUnits !== undefined ? { currency: ev.currency, value: valueUnits } : {}),
          },
        },
      ],
    };
    sanitizedPayload = body;
    targetUrl = `https://tr.snapchat.com/v3/${encodeURIComponent(row.pixel_id.trim())}/events?access_token=${encodeURIComponent(token)}`;
  } else if (row.platform === "custom") {
    const rawBody = JSON.stringify({
      eventId: ev.eventId,
      eventName: ev.eventName,
      providerEvent: ev.providerEvent,
      domain: ev.domain,
      occurredAt: ev.occurredAt,
      valuePaise: ev.valuePaise,
      currency: ev.currency,
      userHash: { em: emHash || null, ph: phHash || null, externalId: extHash || null },
      clickId: ev.clickId || null,
      clickIdType: ev.clickIdType || null,
      meta: ev.meta,
    });
    if (token) {
      const headerName = row.conversion_id.trim() || "X-RGP-Signature";
      headers[headerName] = createHmac("sha256", token).update(rawBody).digest("hex");
    }
    sanitizedPayload = JSON.parse(rawBody) as Record<string, unknown>;
    targetUrl = endpointCustom;
    body = sanitizedPayload;
  }

  if (row.platform === "custom") {
    try {
      const { assertPublicHost } = await import("./ai-providers.server");
      await assertPublicHost(new URL(targetUrl).hostname.replace(/^\[|\]$/g, ""));
    } catch (err) {
      return {
        status: "failed",
        errorMessage: err instanceof Error ? err.message.slice(0, 300) : "Blocked custom endpoint host.",
        sanitizedPayload,
      };
    }
  }

  try {
    const res = await fetch(targetUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    });
    const text = (await res.text().catch(() => "")).slice(0, 400);
    if (res.status >= 200 && res.status < 300) {
      return {
        status: "sent",
        httpStatus: res.status,
        responseExcerpt: text || "OK",
        sanitizedPayload,
      };
    }
    return {
      status: "failed",
      httpStatus: res.status,
      responseExcerpt: text,
      errorMessage: `Provider returned HTTP ${res.status}`,
      sanitizedPayload,
    };
  } catch (err) {
    return {
      status: "failed",
      errorMessage: err instanceof Error ? err.message.slice(0, 300) : "Network error",
      sanitizedPayload,
    };
  }
}

/** Delivers one queued ad_event_deliveries row idempotently (called by BullMQ worker or inline retry). */
export async function processAdDeliveryRow(
  deliveryId: string,
  extra?: { email?: string | null; phone?: string | null; clientIp?: string | null; userAgent?: string | null; isTest?: boolean },
): Promise<{ status: string; httpStatus?: number; errorMessage?: string }> {
  if (!pgConfigured()) return { status: "skipped_no_creds" };
  const sql = getPg();
  const rows = (await sql`
    SELECT d.id, d.conversion_event_id, d.platform, d.event_id, d.event_name,
           d.provider_event_name, d.status, d.attempts,
           e.domain, e.page_path, e.referrer, e.value_paise, e.currency,
           e.click_id, e.click_id_type, e.visitor_id, e.user_id, e.occurred_at,
           e.consent_granted, e.payload_meta
    FROM public.ad_event_deliveries d
    JOIN public.ad_conversion_events e ON e.id = d.conversion_event_id
    WHERE d.id = ${deliveryId}::uuid
    LIMIT 1
  `) as unknown as Array<{
    id: string;
    conversion_event_id: string;
    platform: string;
    event_id: string;
    event_name: string;
    provider_event_name: string;
    status: string;
    attempts: number;
    domain: string;
    page_path: string;
    referrer: string;
    value_paise: number | null;
    currency: string;
    click_id: string;
    click_id_type: string;
    visitor_id: string | null;
    user_id: string | null;
    occurred_at: string;
    consent_granted: boolean;
    payload_meta: Record<string, unknown>;
  }>;
  const d = rows[0];
  if (!d || d.status === "sent") return { status: d?.status ?? "missing" };
  if (!isAdPlatform(d.platform)) return { status: "skipped_unsupported" };

  const integrations = await loadAdIntegrations();
  const cfg = integrations.find((r) => r.platform === d.platform);
  if (!cfg || !cfg.enabled || !cfg.server_enabled) {
    await sql`
      UPDATE public.ad_event_deliveries
      SET status = 'skipped_no_creds', error_message = 'Platform or server API is disabled.', updated_at = now()
      WHERE id = ${d.id}::uuid
    `;
    return { status: "skipped_no_creds" };
  }

  const res = await sendToProvider(cfg, {
    id: d.conversion_event_id,
    eventId: d.event_id,
    eventName: d.event_name as CanonicalAdEvent,
    providerEvent: d.provider_event_name || providerEventName(cfg.platform, d.event_name as CanonicalAdEvent, cfg.event_map),
    domain: d.domain,
    pagePath: d.page_path,
    referrer: d.referrer,
    valuePaise: d.value_paise != null ? Number(d.value_paise) : null,
    currency: d.currency,
    clickId: d.click_id,
    clickIdType: d.click_id_type,
    visitorId: d.visitor_id,
    userId: d.user_id,
    occurredAt: d.occurred_at,
    consentGranted: d.consent_granted,
    email: extra?.email ?? null,
    phone: extra?.phone ?? null,
    clientIp: extra?.clientIp ?? null,
    userAgent: extra?.userAgent ?? null,
    meta: d.payload_meta ?? {},
    ...(extra?.isTest ? { isTest: true } : {}),
  });

  const nextRetry =
    res.status === "failed" && d.attempts < 3
      ? new Date(Date.now() + (d.attempts + 1) * 60_000 * 5).toISOString()
      : null;

  await sql`
    UPDATE public.ad_event_deliveries
    SET status = ${res.status},
        attempts = attempts + 1,
        http_status = ${res.httpStatus ?? null},
        response_excerpt = ${res.responseExcerpt ?? null},
        error_message = ${res.errorMessage ?? null},
        request_payload_sanitized = ${JSON.stringify(res.sanitizedPayload)}::jsonb,
        sent_at = ${res.status === "sent" ? new Date().toISOString() : null},
        next_retry_at = ${nextRetry},
        updated_at = now()
    WHERE id = ${d.id}::uuid
  `;

  if (res.status === "sent") {
    await sql`
      UPDATE public.ad_platform_integrations
      SET last_event_at = now(), updated_at = now()
      WHERE platform = ${cfg.platform}
    `;
  }

  return {
    status: res.status,
    ...(res.httpStatus !== undefined ? { httpStatus: res.httpStatus } : {}),
    ...(res.errorMessage ? { errorMessage: res.errorMessage } : {}),
  };
}

/**
 * Records a canonical conversion event idempotently and queues/sends CAPI deliveries
 * across all enabled server-side platforms. Enforces allowed_domains strictly.
 */
export async function recordAndDispatchAdEvent(
  input: RecordAdEventInput,
): Promise<{
  recorded: boolean;
  eventDbId?: string;
  duplicate?: boolean;
  queued: number;
  reason?: "pg_unconfigured" | "tracking_disabled" | "domain_not_allowed" | "duplicate";
}> {
  if (!pgConfigured()) return { recorded: false, queued: 0, reason: "pg_unconfigured" };
  const settings = await loadAdSettings();
  if (!settings.tracking_enabled && input.source !== "test") {
    return { recorded: false, queued: 0, reason: "tracking_disabled" };
  }
  const host = normalizeHostname(input.domain);
  if (input.source !== "test" && !isTrackedDomain(host, settings.allowed_domains)) {
    return { recorded: false, queued: 0, reason: "domain_not_allowed" };
  }

  const sql = getPg();
  const touch = input.touch ?? {};
  const meta = sanitizeEventMeta(input.meta);
  const consentGranted = Boolean(input.consentGranted || input.source === "test");

  const inserted = (await sql`
    INSERT INTO public.ad_conversion_events (
      event_id, event_name, domain, visitor_id, user_id, business_id, payment_id,
      source, platform_channel, ad_platform, utm_source, utm_medium, utm_campaign,
      utm_content, utm_term, click_id, click_id_type, page_path, referrer,
      value_paise, currency, is_revenue_verified, consent_granted, payload_meta, occurred_at
    )
    VALUES (
      ${input.eventId.slice(0, 128)},
      ${input.eventName},
      ${host || PRIMARY_TRACKED_DOMAIN},
      ${input.visitorId ? input.visitorId.slice(0, 100) : null},
      ${input.userId ?? null},
      ${input.businessId ?? null},
      ${input.paymentId ?? null},
      ${input.source},
      ${touch.channel ?? "unknown"},
      ${touch.ad_platform ?? ""},
      ${touch.utm_source ?? ""},
      ${touch.utm_medium ?? ""},
      ${touch.utm_campaign ?? ""},
      ${touch.utm_content ?? ""},
      ${touch.utm_term ?? ""},
      ${touch.click_id ?? ""},
      ${touch.click_id_type ?? ""},
      ${(input.pagePath ?? touch.landing_page ?? "").slice(0, 200)},
      ${(input.referrer ?? touch.referrer ?? "").slice(0, 300)},
      ${input.valuePaise ?? null},
      ${(input.currency ?? "INR").toUpperCase().slice(0, 3)},
      ${Boolean(input.isRevenueVerified)},
      ${consentGranted},
      ${JSON.stringify(meta)}::jsonb,
      ${input.occurredAt ?? new Date().toISOString()}
    )
    ON CONFLICT (event_id, event_name, source) DO NOTHING
    RETURNING id
  `) as unknown as Array<{ id: string }>;

  if (inserted.length === 0) {
    return { recorded: false, duplicate: true, queued: 0, reason: "duplicate" };
  }
  const eventDbId = inserted[0]!.id;

  const integrations = await loadAdIntegrations();
  const activeServer = integrations.filter((r) => r.enabled && r.server_enabled);
  let queued = 0;

  for (const cfg of activeServer) {
    const providerEvent = providerEventName(cfg.platform, input.eventName, cfg.event_map);
    const dRows = (await sql`
      INSERT INTO public.ad_event_deliveries (
        conversion_event_id, platform, event_id, event_name, provider_event_name, status
      )
      VALUES (${eventDbId}::uuid, ${cfg.platform}, ${input.eventId.slice(0, 128)}, ${input.eventName}, ${providerEvent}, 'queued')
      ON CONFLICT (conversion_event_id, platform) DO NOTHING
      RETURNING id
    `) as unknown as Array<{ id: string }>;
    const dId = dRows[0]?.id;
    if (!dId) continue;
    queued++;

    // Try BullMQ queue first (persistent retries); fallback to non-blocking inline delivery if Redis is offline.
    try {
      const { enqueueJob, QUEUE_NAMES } = await import("../worker/queues");
      const jobId = await enqueueJob(QUEUE_NAMES.webhooks, "ad-conversion", {
        deliveryId: dId,
        email: input.email ?? null,
        phone: input.phone ?? null,
        clientIp: input.clientIp ?? null,
        userAgent: input.userAgent ?? null,
        isTest: input.source === "test",
      });
      if (!jobId) {
        void processAdDeliveryRow(dId, {
          email: input.email ?? null,
          phone: input.phone ?? null,
          clientIp: input.clientIp ?? null,
          userAgent: input.userAgent ?? null,
          isTest: input.source === "test",
        }).catch(() => undefined);
      }
    } catch {
      void processAdDeliveryRow(dId, {
        email: input.email ?? null,
        phone: input.phone ?? null,
        clientIp: input.clientIp ?? null,
        userAgent: input.userAgent ?? null,
        isTest: input.source === "test",
      }).catch(() => undefined);
    }
  }

  return { recorded: true, eventDbId, queued };
}

/**
 * Verified server-side revenue conversion dispatcher called strictly from
 * billing.server.ts after Razorpay order confirmation/webhook verification.
 */
export async function recordVerifiedPaymentConversions(paymentId: string): Promise<void> {
  if (!pgConfigured()) return;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: p } = await supabaseAdmin
      .from("subscription_payments")
      .select("id, business_id, plan_id, months, amount_paise, change_kind, created_by, status")
      .eq("id", paymentId)
      .maybeSingle();
    if (!p || p.status !== "paid") return;

    const [{ data: biz }, attr] = await Promise.all([
      supabaseAdmin
        .from("businesses")
        .select("business_email, phone")
        .eq("id", p.business_id)
        .maybeSingle(),
      lookupAttributionForEntity({ businessId: p.business_id, userId: p.created_by }),
    ]);

    const baseInput = {
      domain: PRIMARY_TRACKED_DOMAIN,
      source: "webhook" as const,
      visitorId: attr.visitorId,
      userId: p.created_by ?? null,
      businessId: p.business_id,
      paymentId: p.id,
      valuePaise: Number(p.amount_paise ?? 0),
      currency: "INR",
      isRevenueVerified: true,
      consentGranted: attr.consentGranted,
      touch: attr.touch,
      email: biz?.business_email ?? null,
      phone: biz?.phone ?? null,
      meta: { plan: p.plan_id, months: p.months, change_kind: p.change_kind ?? "new" },
    };

    const eventIdBase = `pay:${p.id}`;
    await recordAndDispatchAdEvent({ ...baseInput, eventId: eventIdBase, eventName: "Purchase" });
    await recordAndDispatchAdEvent({ ...baseInput, eventId: `${eventIdBase}:paid`, eventName: "PaymentSuccess" });

    const subEvent: CanonicalAdEvent =
      p.change_kind === "upgrade"
        ? "PlanUpgrade"
        : p.change_kind === "renew"
          ? "SubscriptionRenewed"
          : "SubscriptionStarted";
    await recordAndDispatchAdEvent({ ...baseInput, eventId: `${eventIdBase}:sub`, eventName: subEvent });
  } catch (err) {
    console.warn("[ad-tracking] verified payment conversion failed:", err instanceof Error ? err.message : err);
  }
}

/** Pulls real Meta Ads campaign insights via Graph API v21.0 ONLY when an authorized Ad Account ID + token exist. */
export async function syncMetaInsights(days = 30): Promise<{ syncedRows: number }> {
  const rows = await loadAdIntegrations();
  const meta = rows.find((r) => r.platform === "meta");
  if (!meta) throw new Error("Meta integration row not found.");
  const accountRaw = meta.ad_account_id.trim().replace(/^act_/i, "");
  if (!/^\d{5,25}$/.test(accountRaw)) {
    throw new Error("Enter a valid numeric Meta Ad Account ID (e.g. act_1234567890) first.");
  }
  const token = await resolveSecret(meta);
  if (!token) throw new Error("Save a Meta Access Token with ads_read permission first.");

  const until = new Date();
  const since = new Date(until.getTime() - Math.max(1, Math.min(90, days)) * 86_400_000);
  const timeRange = JSON.stringify({
    since: since.toISOString().slice(0, 10),
    until: until.toISOString().slice(0, 10),
  });
  const fields =
    "campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,account_currency,impressions,reach,clicks,spend,actions,action_values,date_start";
  const url = `https://graph.facebook.com/v21.0/act_${accountRaw}/insights?level=ad&time_increment=1&time_range=${encodeURIComponent(timeRange)}&fields=${encodeURIComponent(fields)}&limit=200&access_token=${encodeURIComponent(token)}`;
  const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000) });
  if (!res.ok) {
    const errText = (await res.text().catch(() => "")).slice(0, 240);
    throw new Error(`Meta Insights API returned HTTP ${res.status}: ${errText}`);
  }
  const json = (await res.json()) as {
    data?: Array<{
      date_start: string;
      campaign_id?: string;
      campaign_name?: string;
      adset_id?: string;
      adset_name?: string;
      ad_id?: string;
      ad_name?: string;
      account_currency?: string;
      impressions?: string;
      reach?: string;
      clicks?: string;
      spend?: string;
      actions?: Array<{ action_type: string; value: string }>;
      action_values?: Array<{ action_type: string; value: string }>;
    }>;
  };
  const items = json.data ?? [];
  const sql = getPg();
  let count = 0;
  for (const it of items) {
    const spendMinor = Math.round(Number(it.spend ?? 0) * 100);
    const leads = Math.round(
      (it.actions ?? [])
        .filter((a) => a.action_type === "lead" || a.action_type === "onsite_conversion.lead_grouped")
        .reduce((s, a) => s + Number(a.value || 0), 0),
    );
    const purchases = Math.round(
      (it.actions ?? [])
        .filter((a) => a.action_type === "purchase" || a.action_type === "omni_purchase")
        .reduce((s, a) => s + Number(a.value || 0), 0),
    );
    const revenueMinor = Math.round(
      (it.action_values ?? [])
        .filter((a) => a.action_type === "purchase" || a.action_type === "omni_purchase")
        .reduce((s, a) => s + Number(a.value || 0) * 100, 0),
    );
    await sql`
      INSERT INTO public.ad_campaign_metrics (
        platform, date, campaign_id, campaign_name, adset_id, adset_name, ad_id, ad_name,
        currency, impressions, reach, clicks, spend_minor, leads, purchases, revenue_minor, synced_at
      )
      VALUES (
        'meta', ${it.date_start}::date, ${it.campaign_id ?? ""}, ${it.campaign_name ?? ""},
        ${it.adset_id ?? ""}, ${it.adset_name ?? ""}, ${it.ad_id ?? ""}, ${it.ad_name ?? ""},
        ${(it.account_currency || "INR").toUpperCase().slice(0, 3)}, ${Number(it.impressions ?? 0)}, ${Number(it.reach ?? 0)}, ${Number(it.clicks ?? 0)},
        ${spendMinor}, ${leads}, ${purchases}, ${revenueMinor}, now()
      )
      ON CONFLICT (platform, date, campaign_id, adset_id, ad_id) DO UPDATE SET
        campaign_name = EXCLUDED.campaign_name,
        adset_name = EXCLUDED.adset_name,
        ad_name = EXCLUDED.ad_name,
        impressions = EXCLUDED.impressions,
        reach = EXCLUDED.reach,
        clicks = EXCLUDED.clicks,
        spend_minor = EXCLUDED.spend_minor,
        leads = EXCLUDED.leads,
        purchases = EXCLUDED.purchases,
        revenue_minor = EXCLUDED.revenue_minor,
        synced_at = now()
    `;
    count++;
  }
  return { syncedRows: count };
}
