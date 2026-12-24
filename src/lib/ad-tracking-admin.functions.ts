// Master Admin ONLY server functions for Universal Advertising Pixel, CAPI & Attribution Control Tower.
// Every handler verifies has_role(userId, 'admin'). Never exposes API secrets or tokens to the browser.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { encryptSecret } from "./ai-crypto";
import { getPg, pgConfigured } from "./pg.server";
import {
  AD_PLATFORMS,
  AD_PLATFORM_SPECS,
  CONSENT_MODES,
  EXCLUDED_LEGACY_DOMAIN,
  PRIMARY_TRACKED_DOMAIN,
  buildFunnelSummary,
  cleanAllowedDomains,
  computeCampaignKpis,
  diagnoseTrackingState,
  type AdPlatform,
  type FunnelEventRow,
} from "./ad-tracking-rules";
import {
  aiSecretEnv,
  loadAdIntegrations,
  loadAdSettings,
  processAdDeliveryRow,
  recordAndDispatchAdEvent,
  safePublicHttpsUrl,
  syncMetaInsights,
} from "./ad-conversions.server";

type AdminCtx = {
  supabase: {
    rpc: (
      fn: "has_role",
      args: { _user_id: string; _role: "admin" },
    ) => PromiseLike<{ data: boolean | null }>;
  };
  userId: string;
};

async function requireMasterAdmin(ctx: AdminCtx) {
  const { data } = await ctx.supabase.rpc("has_role", {
    _user_id: ctx.userId,
    _role: "admin",
  });
  if (!data) {
    throw new Error("Master Admin access only. Advertising tracking credentials and reports are restricted.");
  }
}

async function audit(actorId: string, action: string, details: Record<string, unknown>) {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("audit_logs").insert({
      actor_id: actorId,
      action,
      details: details as never,
    });
  } catch {
    /* non-blocking audit */
  }
}

type RecentEventView = FunnelEventRow & {
  id: string;
  event_id: string;
  domain: string;
  visitor_id: string | null;
  user_id: string | null;
  business_id: string | null;
  payment_id: string | null;
  utm_medium: string;
  click_id_type: string;
  page_path: string;
  currency: string;
  consent_granted: boolean;
  occurred_at: string;
};

type DeliveryLogView = {
  id: string;
  conversion_event_id: string;
  platform: string;
  event_id: string;
  event_name: string;
  provider_event_name: string;
  status: string;
  attempts: number;
  http_status: number | null;
  response_excerpt: string | null;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
};

type CampaignMetricView = {
  platform: string;
  date: string;
  campaign_id: string;
  campaign_name: string;
  adset_name: string;
  ad_name: string;
  currency: string;
  impressions: number;
  reach: number;
  clicks: number;
  spend_minor: number;
  leads: number;
  purchases: number;
  revenue_minor: number;
  synced_at: string;
  kpis: ReturnType<typeof computeCampaignKpis>;
};

type AttributionView = {
  visitor_id: string;
  first_touch: Record<string, string>;
  last_touch: Record<string, string>;
  consent_status: string;
  user_id: string | null;
  business_id: string | null;
  first_seen_at: string;
  last_seen_at: string;
};

export const adAdminOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        days: z.number().int().min(1).max(365).default(30),
        platform: z.string().max(40).default(""),
        campaign: z.string().max(160).default(""),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await requireMasterAdmin(context as AdminCtx);
    const [settings, integrations] = await Promise.all([loadAdSettings(), loadAdIntegrations()]);

    const publicIntegrations = integrations.map((r) => ({
      platform: r.platform,
      displayName: r.display_name,
      enabled: r.enabled,
      browserEnabled: r.browser_enabled,
      serverEnabled: r.server_enabled,
      pixelId: r.pixel_id,
      conversionId: r.conversion_id,
      adAccountId: r.ad_account_id,
      testEventCode: r.test_event_code,
      eventMap: r.event_map ?? {},
      endpointUrl: String(r.config_meta?.["endpointUrl"] ?? ""),
      hasSecret: Boolean(r.secret_ciphertext && r.secret_iv),
      secretLast4: r.secret_last4 ?? null,
      status: r.status,
      lastTestedAt: r.last_tested_at,
      lastTestOk: r.last_test_ok,
      lastTestError: r.last_test_error,
      lastEventAt: r.last_event_at,
      notes: r.notes,
      updatedAt: r.updated_at,
    }));

    if (!pgConfigured()) {
      return {
        settings,
        integrations: publicIntegrations,
        funnel: buildFunnelSummary([]),
        channels: [] as Array<{ channel: string; events: number; revenuePaise: number }>,
        platforms: [] as Array<{ platform: string; events: number; purchases: number; revenuePaise: number }>,
        campaigns: [] as Array<{ source: string; campaign: string; events: number; leads: number; registrations: number; purchases: number; revenuePaise: number }>,
        recentEvents: [] as RecentEventView[],
        deliveries: [] as DeliveryLogView[],
        campaignMetrics: [] as CampaignMetricView[],
        attributions: [] as AttributionView[],
        diagnostics: diagnoseTrackingState({
          allowedDomains: settings.allowed_domains,
          trackingEnabled: settings.tracking_enabled,
          integrations: publicIntegrations.map((i) => ({
            platform: i.platform,
            enabled: i.enabled,
            browserEnabled: i.browserEnabled,
            serverEnabled: i.serverEnabled,
            pixelId: i.pixelId,
            conversionId: i.conversionId,
            hasSecret: i.hasSecret,
            status: i.status,
            lastTestOk: i.lastTestOk,
            lastTestError: i.lastTestError,
            endpointUrl: i.endpointUrl,
          })),
          failedDeliveries24h: 0,
          duplicateEvents24h: 0,
          unattributedRevenuePaise: 0,
          verifiedRevenuePaise: 0,
        }),
      };
    }

    const sql = getPg();
    const sinceIso = new Date(Date.now() - data.days * 86_400_000).toISOString();
    const since24h = new Date(Date.now() - 86_400_000).toISOString();
    const platFilter = data.platform.trim().toLowerCase();
    const campFilter = data.campaign.trim().toLowerCase();

    const [eventsRows, deliveryRows, metricRows, attrRows, failed24hRows] = await Promise.all([
      sql`
        SELECT id, event_id, event_name, domain, visitor_id, user_id, business_id, payment_id,
               source, platform_channel, ad_platform, utm_source, utm_medium, utm_campaign,
               click_id_type, page_path, value_paise, currency, is_revenue_verified,
               consent_granted, occurred_at
        FROM public.ad_conversion_events
        WHERE occurred_at >= ${sinceIso}::timestamptz
          AND (${platFilter} = '' OR lower(ad_platform) = ${platFilter} OR lower(utm_source) = ${platFilter})
          AND (${campFilter} = '' OR lower(utm_campaign) LIKE ${"%" + campFilter + "%"})
        ORDER BY occurred_at DESC
        LIMIT 2000
      ` as unknown as Promise<RecentEventView[]>,
      sql`
        SELECT id, conversion_event_id, platform, event_id, event_name, provider_event_name,
               status, attempts, http_status, response_excerpt, error_message,
               sent_at, created_at
        FROM public.ad_event_deliveries
        ORDER BY created_at DESC
        LIMIT 100
      ` as unknown as Promise<DeliveryLogView[]>,
      sql`
        SELECT platform, date::text, campaign_id, campaign_name, adset_name, ad_name,
               currency, impressions, reach, clicks, spend_minor, leads, purchases, revenue_minor, synced_at
        FROM public.ad_campaign_metrics
        WHERE date >= ${sinceIso.slice(0, 10)}::date
        ORDER BY date DESC, spend_minor DESC
        LIMIT 200
      ` as unknown as Promise<
        Array<{
          platform: string;
          date: string;
          campaign_id: string;
          campaign_name: string;
          adset_name: string;
          ad_name: string;
          currency: string;
          impressions: number;
          reach: number;
          clicks: number;
          spend_minor: number;
          leads: number;
          purchases: number;
          revenue_minor: number;
          synced_at: string;
        }>
      >,
      sql`
        SELECT visitor_id, first_touch, last_touch, consent_status, user_id, business_id, first_seen_at, last_seen_at
        FROM public.ad_attributions
        ORDER BY last_seen_at DESC
        LIMIT 100
      ` as unknown as Promise<AttributionView[]>,
      sql`
        SELECT count(*)::int AS cnt
        FROM public.ad_event_deliveries
        WHERE status = 'failed' AND created_at >= ${since24h}::timestamptz
      ` as unknown as Promise<Array<{ cnt: number }>>,
    ]);

    const funnel = buildFunnelSummary(eventsRows);

    const channelMap = new Map<string, { channel: string; events: number; revenuePaise: number }>();
    const platMap = new Map<string, { platform: string; events: number; purchases: number; revenuePaise: number }>();
    const campMap = new Map<
      string,
      { source: string; campaign: string; events: number; leads: number; registrations: number; purchases: number; revenuePaise: number }
    >();

    for (const ev of eventsRows) {
      const chKey = ev.platform_channel || "unknown";
      const ch = channelMap.get(chKey) ?? { channel: chKey, events: 0, revenuePaise: 0 };
      ch.events++;
      if (ev.event_name === "Purchase" && ev.is_revenue_verified) ch.revenuePaise += Number(ev.value_paise ?? 0);
      channelMap.set(chKey, ch);

      const pKey = ev.ad_platform || ev.utm_source || "unattributed";
      const pl = platMap.get(pKey) ?? { platform: pKey, events: 0, purchases: 0, revenuePaise: 0 };
      pl.events++;
      if (ev.event_name === "Purchase" && ev.is_revenue_verified) {
        pl.purchases++;
        pl.revenuePaise += Number(ev.value_paise ?? 0);
      }
      platMap.set(pKey, pl);

      if (ev.utm_campaign || ev.utm_source) {
        const cKey = `${ev.utm_source}|${ev.utm_campaign}`;
        const cm = campMap.get(cKey) ?? {
          source: ev.utm_source || "direct",
          campaign: ev.utm_campaign || "(none)",
          events: 0,
          leads: 0,
          registrations: 0,
          purchases: 0,
          revenuePaise: 0,
        };
        cm.events++;
        if (["Lead", "Contact", "DemoRequested", "WhatsAppContact"].includes(ev.event_name)) cm.leads++;
        if (["CompleteRegistration", "AccountCreated"].includes(ev.event_name)) cm.registrations++;
        if (ev.event_name === "Purchase" && ev.is_revenue_verified) {
          cm.purchases++;
          cm.revenuePaise += Number(ev.value_paise ?? 0);
        }
        campMap.set(cKey, cm);
      }
    }

    const enrichedMetrics = metricRows.map((m) => ({
      ...m,
      impressions: Number(m.impressions),
      reach: Number(m.reach),
      clicks: Number(m.clicks),
      spend_minor: Number(m.spend_minor),
      leads: Number(m.leads),
      purchases: Number(m.purchases),
      revenue_minor: Number(m.revenue_minor),
      kpis: computeCampaignKpis({
        impressions: Number(m.impressions),
        clicks: Number(m.clicks),
        spendMinor: Number(m.spend_minor),
        leads: Number(m.leads),
        purchases: Number(m.purchases),
        revenueMinor: Number(m.revenue_minor),
      }),
    }));

    const diagnostics = diagnoseTrackingState({
      allowedDomains: settings.allowed_domains,
      trackingEnabled: settings.tracking_enabled,
      integrations: publicIntegrations.map((i) => ({
        platform: i.platform,
        enabled: i.enabled,
        browserEnabled: i.browserEnabled,
        serverEnabled: i.serverEnabled,
        pixelId: i.pixelId,
        conversionId: i.conversionId,
        hasSecret: i.hasSecret,
        status: i.status,
        lastTestOk: i.lastTestOk,
        lastTestError: i.lastTestError,
        endpointUrl: i.endpointUrl,
      })),
      failedDeliveries24h: Number(failed24hRows[0]?.cnt ?? 0),
      duplicateEvents24h: 0,
      unattributedRevenuePaise: funnel.unattributedRevenuePaise,
      verifiedRevenuePaise: funnel.verifiedRevenuePaise,
    });

    return {
      settings,
      integrations: publicIntegrations,
      funnel,
      channels: [...channelMap.values()].sort((a, b) => b.events - a.events),
      platforms: [...platMap.values()].sort((a, b) => b.revenuePaise - a.revenuePaise || b.events - a.events),
      campaigns: [...campMap.values()].sort((a, b) => b.revenuePaise - a.revenuePaise || b.events - a.events).slice(0, 50),
      recentEvents: eventsRows.slice(0, 60),
      deliveries: deliveryRows,
      campaignMetrics: enrichedMetrics,
      attributions: attrRows,
      diagnostics,
    };
  });

export const saveAdTrackingSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        allowedDomains: z.array(z.string().max(253)).min(1).max(20),
        trackingEnabled: z.boolean(),
        consentMode: z.enum(CONSENT_MODES),
        attributionWindowDays: z.number().int().min(1).max(180),
        eventRetentionDays: z.number().int().min(7).max(730),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMasterAdmin(context as AdminCtx);
    const cleaned = cleanAllowedDomains(data.allowedDomains);
    if (cleaned.length === 0) throw new Error("Provide at least one valid domain (e.g. reviewgeniepro.in).");
    if (cleaned.some((d) => d === EXCLUDED_LEGACY_DOMAIN || d.endsWith(`.${EXCLUDED_LEGACY_DOMAIN}`))) {
      throw new Error(`${EXCLUDED_LEGACY_DOMAIN} cannot be enabled for ad tracking. Use ${PRIMARY_TRACKED_DOMAIN} instead.`);
    }
    const sql = getPg();
    await sql`
      UPDATE public.ad_tracking_settings
      SET allowed_domains = ${cleaned}::text[],
          tracking_enabled = ${data.trackingEnabled},
          consent_mode = ${data.consentMode},
          attribution_window_days = ${data.attributionWindowDays},
          event_retention_days = ${data.eventRetentionDays},
          updated_at = now(),
          updated_by = ${context.userId}::uuid
      WHERE id = 1
    `;
    await audit(context.userId, "ad_tracking.settings_updated", {
      allowed_domains: cleaned,
      tracking_enabled: data.trackingEnabled,
      consent_mode: data.consentMode,
    });
    return { ok: true, allowedDomains: cleaned };
  });

export const saveAdPlatformConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        platform: z.enum(AD_PLATFORMS),
        enabled: z.boolean(),
        browserEnabled: z.boolean(),
        serverEnabled: z.boolean(),
        pixelId: z.string().trim().max(120).default(""),
        conversionId: z.string().trim().max(200).default(""),
        adAccountId: z.string().trim().max(100).default(""),
        testEventCode: z.string().trim().max(80).default(""),
        endpointUrl: z.string().trim().max(400).default(""),
        secretToken: z.string().max(1000).optional(),
        clearSecret: z.boolean().optional(),
        eventMap: z.record(z.string().max(80)).default({}),
        notes: z.string().max(500).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMasterAdmin(context as AdminCtx);
    const spec = AD_PLATFORM_SPECS[data.platform];
    if (data.pixelId && !spec.pixelPattern.test(data.pixelId)) {
      throw new Error(`Invalid ${spec.pixelLabel} format (${spec.pixelPlaceholder}).`);
    }
    if (data.endpointUrl) {
      if (!safePublicHttpsUrl(data.endpointUrl)) {
        throw new Error("Custom endpoint URL must be a valid public https:// URL.");
      }
      const { assertPublicHost } = await import("./ai-providers.server");
      await assertPublicHost(new URL(data.endpointUrl).hostname.replace(/^\[|\]$/g, ""));
    }
    const sql = getPg();
    const existing = (await sql`
      SELECT secret_ciphertext, secret_iv, secret_last4
      FROM public.ad_platform_integrations
      WHERE platform = ${data.platform}
      LIMIT 1
    `) as unknown as Array<{
      secret_ciphertext: string | null;
      secret_iv: string | null;
      secret_last4: string | null;
    }>;

    let cipher = existing[0]?.secret_ciphertext ?? null;
    let iv = existing[0]?.secret_iv ?? null;
    let last4 = existing[0]?.secret_last4 ?? null;

    if (data.clearSecret) {
      cipher = null;
      iv = null;
      last4 = null;
    } else if (data.secretToken && data.secretToken.trim().length > 0) {
      const key = aiSecretEnv();
      if (!key || key.length < 32) {
        throw new Error("AI_KEYS_SECRET (min 32 chars) must be set on the server before saving encrypted API tokens.");
      }
      const enc = await encryptSecret(data.secretToken.trim(), key);
      cipher = enc.ciphertext;
      iv = enc.iv;
      last4 = enc.last4;
    }

    const hasCreds =
      Boolean(data.pixelId) || (data.platform === "custom" && Boolean(data.endpointUrl)) || Boolean(cipher);
    const status = !hasCreds ? "pending_setup" : "configured";

    await sql`
      UPDATE public.ad_platform_integrations
      SET enabled = ${data.enabled},
          browser_enabled = ${data.browserEnabled},
          server_enabled = ${data.serverEnabled},
          pixel_id = ${data.pixelId},
          conversion_id = ${data.conversionId},
          ad_account_id = ${data.adAccountId},
          test_event_code = ${data.testEventCode},
          event_map = ${JSON.stringify(data.eventMap)}::jsonb,
          config_meta = ${JSON.stringify({ ...(data.endpointUrl ? { endpointUrl: data.endpointUrl } : {}) })}::jsonb,
          secret_ciphertext = ${cipher},
          secret_iv = ${iv},
          secret_last4 = ${last4},
          status = ${status},
          last_test_ok = NULL,
          last_test_error = NULL,
          notes = ${data.notes},
          updated_at = now(),
          updated_by = ${context.userId}::uuid
      WHERE platform = ${data.platform}
    `;

    await audit(context.userId, "ad_tracking.platform_saved", {
      platform: data.platform,
      enabled: data.enabled,
      browser_enabled: data.browserEnabled,
      server_enabled: data.serverEnabled,
      has_secret: Boolean(cipher),
    });

    return { ok: true, status };
  });

export const testAdPlatformConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ platform: z.enum(AD_PLATFORMS) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireMasterAdmin(context as AdminCtx);
    const sql = getPg();
    const integrations = await loadAdIntegrations();
    const row = integrations.find((r) => r.platform === data.platform);
    if (!row) throw new Error("Integration not found.");
    const spec = AD_PLATFORM_SPECS[data.platform];
    if (!spec.serverApiSupported) {
      throw new Error(spec.docsNote);
    }

    const res = await recordAndDispatchAdEvent({
      eventId: `test:${data.platform}:${Date.now()}`,
      eventName: "CustomConversion",
      domain: PRIMARY_TRACKED_DOMAIN,
      source: "test",
      consentGranted: true,
      isRevenueVerified: false,
      meta: { test: true, platform: data.platform },
    });

    if (!res.eventDbId) throw new Error("Could not create test conversion event.");
    const dRows = (await sql`
      SELECT id FROM public.ad_event_deliveries
      WHERE conversion_event_id = ${res.eventDbId}::uuid AND platform = ${data.platform}
      LIMIT 1
    `) as unknown as Array<{ id: string }>;

    if (!dRows[0]?.id) {
      throw new Error(`Enable ${spec.name} and Server API first before running a live test delivery.`);
    }

    const delivery = await processAdDeliveryRow(dRows[0].id, { isTest: true });
    const ok = delivery.status === "sent";
    await sql`
      UPDATE public.ad_platform_integrations
      SET status = ${ok ? "verified" : "error"},
          last_tested_at = now(),
          last_test_ok = ${ok},
          last_test_error = ${ok ? null : (delivery.errorMessage ?? delivery.status)},
          updated_at = now()
      WHERE platform = ${data.platform}
    `;
    await audit(context.userId, "ad_tracking.platform_tested", {
      platform: data.platform,
      ok,
      status: delivery.status,
      http_status: delivery.httpStatus ?? null,
    });
    return { ok, ...delivery };
  });

export const retryAdDelivery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ deliveryId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await requireMasterAdmin(context as AdminCtx);
    return processAdDeliveryRow(data.deliveryId);
  });

export const runMetaInsightsSync = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ days: z.number().int().min(1).max(90).default(30) }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await requireMasterAdmin(context as AdminCtx);
    const out = await syncMetaInsights(data.days);
    await audit(context.userId, "ad_tracking.insights_synced", { platform: "meta", days: data.days, rows: out.syncedRows });
    return out;
  });

export const purgeOldAdEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireMasterAdmin(context as AdminCtx);
    const settings = await loadAdSettings();
    const sql = getPg();
    const cutoff = new Date(Date.now() - settings.event_retention_days * 86_400_000).toISOString();
    const delEvents = (await sql`
      DELETE FROM public.ad_conversion_events WHERE occurred_at < ${cutoff}::timestamptz RETURNING id
    `) as unknown as Array<{ id: string }>;
    const delAttr = (await sql`
      DELETE FROM public.ad_attributions WHERE last_seen_at < ${cutoff}::timestamptz AND user_id IS NULL AND business_id IS NULL RETURNING visitor_id
    `) as unknown as Array<{ visitor_id: string }>;
    await audit(context.userId, "ad_tracking.retention_purged", {
      retention_days: settings.event_retention_days,
      deleted_events: delEvents.length,
      deleted_attributions: delAttr.length,
    });
    return { deletedEvents: delEvents.length, deletedAttributions: delAttr.length };
  });

export const verifyPrimaryDomainInstall = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requireMasterAdmin(context as AdminCtx);
    const url = `https://${PRIMARY_TRACKED_DOMAIN}/api/public/ad-config`;
    try {
      const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return { ok: false, domain: PRIMARY_TRACKED_DOMAIN, message: `HTTP ${res.status} from ${url}` };
      const body = (await res.json()) as { enabled: boolean; domainAllowed: boolean; pixels: Array<{ platform: AdPlatform }> };
      return {
        ok: body.domainAllowed,
        domain: PRIMARY_TRACKED_DOMAIN,
        enabled: body.enabled,
        activeBrowserPixels: body.pixels.map((p) => p.platform),
        message: body.domainAllowed
          ? `Verified ${PRIMARY_TRACKED_DOMAIN} (${body.pixels.length} browser pixel(s) active).`
          : `${PRIMARY_TRACKED_DOMAIN} is currently blocked by domain settings.`,
      };
    } catch (err) {
      return {
        ok: false,
        domain: PRIMARY_TRACKED_DOMAIN,
        message: err instanceof Error ? err.message : "Could not reach domain.",
      };
    }
  });
