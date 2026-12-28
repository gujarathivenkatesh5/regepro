// Public first-party attribution & browser conversion event ingestion endpoint.
// Strictly enforces allowed_domains and REJECTS server-only revenue events (Purchase,
// PaymentSuccess, Subscription*, TrialActivated) so revenue can never be spoofed from browsers.
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  isCanonicalEvent,
  isTrackedDomain,
  mergeTouches,
  parseAttributionFromUrl,
  SERVER_ONLY_REVENUE_EVENTS,
  sha256Hex,
  type AttributionTouch,
  type ConsentStatus,
} from "@/lib/ad-tracking-rules";
import {
  loadAdSettings,
  recordAndDispatchAdEvent,
  resolveTrackedRequestHost,
  upsertAdAttribution,
} from "@/lib/ad-conversions.server";
import { allowRateLimit, redisConfigured } from "@/lib/redis.server";
import { readCappedText } from "@/lib/public-api.server";

const IP_LIMIT = 120;
const VISITOR_LIMIT = 60;
const WINDOW_SECONDS = 60;
const WINDOW_MS = WINDOW_SECONDS * 1000;
const MAX_MEM_BUCKETS = 5_000;
const memWindows = new Map<string, number[]>();

function allowInMemory(key: string, max: number): { allowed: boolean; resetSeconds: number } {
  const now = Date.now();
  const cutoff = now - WINDOW_MS;
  const prev = memWindows.get(key);
  const hits = prev ? prev.filter((ts) => ts > cutoff) : [];
  if (hits.length >= max) {
    memWindows.set(key, hits);
    const oldest = hits[0] ?? now;
    return { allowed: false, resetSeconds: Math.max(1, Math.ceil((oldest + WINDOW_MS - now) / 1000)) };
  }
  hits.push(now);
  if (!prev && memWindows.size >= MAX_MEM_BUCKETS) {
    for (const [k, list] of memWindows) {
      const fresh = list.filter((ts) => ts > cutoff);
      if (fresh.length === 0) memWindows.delete(k);
      else memWindows.set(k, fresh);
      if (memWindows.size < MAX_MEM_BUCKETS) break;
    }
    if (memWindows.size >= MAX_MEM_BUCKETS) {
      const firstKey = memWindows.keys().next().value;
      if (firstKey !== undefined) memWindows.delete(firstKey);
    }
  }
  memWindows.set(key, hits);
  return { allowed: true, resetSeconds: WINDOW_SECONDS };
}

async function checkAdEventLimit(kind: "ip" | "visitor", rawId: string, max: number) {
  const hash = (await sha256Hex(`${kind}|${rawId}`)).slice(0, 32);
  const bucket = `ad-events:${kind}:${hash}`;
  if (redisConfigured()) {
    const r = await allowRateLimit(bucket, max, WINDOW_SECONDS);
    if (!r.allowed) return r;
  }
  return allowInMemory(bucket, max);
}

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
  action: z.enum(["event", "consent"]).default("event"),
});

export const Route = createFileRoute("/api/public/ad-events")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawIp =
          request.headers.get("cf-connecting-ip")?.trim() ||
          request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
          request.headers.get("x-real-ip")?.trim() ||
          "";
        if (rawIp) {
          const ipLimit = await checkAdEventLimit("ip", rawIp, IP_LIMIT);
          if (!ipLimit.allowed) {
            return Response.json(
              { error: "Too many events. Please slow down." },
              { status: 429, headers: { "retry-after": String(ipLimit.resetSeconds) } },
            );
          }
        }

        const host = resolveTrackedRequestHost(request);
        const settings = await loadAdSettings();
        if (!isTrackedDomain(host, settings.allowed_domains)) {
          return Response.json({ ok: false, reason: "domain_not_allowed" }, { status: 403 });
        }

        const raw = await readCappedText(request, 20_000);
        if (!raw.ok) return Response.json({ error: "Payload too large" }, { status: 413 });
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(raw.text);
        } catch {
          return Response.json({ error: "Invalid JSON" }, { status: 400 });
        }
        const parsed = bodySchema.safeParse(parsedJson);
        if (!parsed.success) {
          return Response.json({ error: "Invalid event payload" }, { status: 400 });
        }
        const d = parsed.data;

        const visitorLimit = await checkAdEventLimit("visitor", d.visitorId, VISITOR_LIMIT);
        if (!visitorLimit.allowed) {
          return Response.json(
            { error: "Too many events. Please slow down." },
            { status: 429, headers: { "retry-after": String(visitorLimit.resetSeconds) } },
          );
        }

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

        const attrRes = await upsertAdAttribution({
          visitorId: d.visitorId,
          firstTouch: merged.first,
          lastTouch: merged.last,
          consentStatus: d.consentStatus as ConsentStatus,
        });

        if (d.action === "consent") {
          if (!attrRes.ok) {
            return Response.json(
              {
                ok: false,
                action: "consent",
                error:
                  attrRes.error === "pg_unconfigured"
                    ? "Tracking storage is not configured."
                    : "Could not save consent preference.",
              },
              { status: 503 },
            );
          }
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
          clientIp: rawIp || null,
          userAgent: ua,
          ...(d.meta ? { meta: d.meta } : {}),
        });

        if (!result.recorded && !result.duplicate) {
          const status =
            result.reason === "tracking_disabled"
              ? 200
              : result.reason === "domain_not_allowed"
                ? 403
                : 503;
          return Response.json({ ok: false, ...result }, { status });
        }
        return Response.json({ ok: true, ...result });
      },
    },
  },
});
