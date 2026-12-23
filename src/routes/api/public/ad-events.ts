// Public first-party attribution & browser conversion event ingestion endpoint.
// Strictly enforces allowed_domains and REJECTS server-only revenue events (Purchase,
// PaymentSuccess, Subscription*, TrialActivated) so revenue can never be spoofed from browsers.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  SERVER_ONLY_REVENUE_EVENTS,
  isCanonicalEvent,
  isTrackedDomain,
  mergeTouches,
  normalizeHostname,
  parseAttributionFromUrl,
  type AttributionTouch,
  type ConsentStatus,
} from "@/lib/ad-tracking-rules";
import {
  loadAdSettings,
  recordAndDispatchAdEvent,
  upsertAdAttribution,
} from "@/lib/ad-conversions.server";

const bodySchema = z.object({
  eventId: z.string().trim().min(4).max(128),
  eventName: z.string().trim().min(2).max(80),
  visitorId: z.string().trim().min(8).max(100),
  pagePath: z.string().max(200).default("/"),
  search: z.string().max(1000).default(""),
  referrer: z.string().max(400).default(""),
  consentStatus: z.enum(["granted", "denied", "unknown"]).default("unknown"),
  firstTouch: z.record(z.unknown()).optional(),
  lastTouch: z.record(z.unknown()).optional(),
  meta: z.record(z.unknown()).optional(),
  action: z.enum(["event", "consent", "link"]).default("event"),
});

export const Route = createFileRoute("/api/public/ad-events")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawHost =
          request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
          request.headers.get("host") ||
          new URL(request.url).hostname;
        const host = normalizeHostname(rawHost);
        const settings = await loadAdSettings();
        if (!isTrackedDomain(host, settings.allowed_domains)) {
          return Response.json({ ok: false, reason: "domain_not_allowed" }, { status: 403 });
        }

        const raw = await request.text();
        if (raw.length > 20_000) return Response.json({ error: "Payload too large" }, { status: 413 });
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(raw);
        } catch {
          return Response.json({ error: "Invalid JSON" }, { status: 400 });
        }
        const parsed = bodySchema.safeParse(parsedJson);
        if (!parsed.success) {
          return Response.json({ error: "Invalid event payload" }, { status: 400 });
        }
        const d = parsed.data;

        const incoming = parseAttributionFromUrl(
          d.search,
          d.pagePath,
          d.referrer,
          new Date().toISOString(),
          host,
        );
        const merged = mergeTouches(
          d.firstTouch as Partial<AttributionTouch> | undefined,
          d.lastTouch as Partial<AttributionTouch> | undefined,
          incoming,
          settings.attribution_window_days,
        );

        await upsertAdAttribution({
          visitorId: d.visitorId,
          firstTouch: merged.first,
          lastTouch: merged.last,
          consentStatus: d.consentStatus as ConsentStatus,
        });

        if (d.action === "consent") {
          return Response.json({ ok: true, action: "consent" });
        }

        if (!isCanonicalEvent(d.eventName)) {
          return Response.json({ error: "Unsupported event name" }, { status: 400 });
        }
        // Security guardrail: browser requests can NEVER record verified revenue or subscription events.
        if (SERVER_ONLY_REVENUE_EVENTS.has(d.eventName)) {
          return Response.json(
            { error: "Revenue and subscription events are server-verified only." },
            { status: 403 },
          );
        }

        const ip =
          request.headers.get("cf-connecting-ip") ||
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          null;
        const ua = request.headers.get("user-agent")?.slice(0, 300) || null;
        const consentGranted =
          d.consentStatus === "granted" ||
          (settings.consent_mode === "banner_opt_out" && d.consentStatus !== "denied");

        const result = await recordAndDispatchAdEvent({
          eventId: d.eventId,
          eventName: d.eventName,
          domain: host,
          source: "browser",
          visitorId: d.visitorId,
          pagePath: d.pagePath,
          referrer: d.referrer,
          consentGranted,
          isRevenueVerified: false,
          touch: merged.last,
          clientIp: ip,
          userAgent: ua,
          ...(d.meta ? { meta: d.meta } : {}),
        });

        return Response.json({ ok: true, ...result });
      },
    },
  },
});
