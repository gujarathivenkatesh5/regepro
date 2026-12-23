// Client-side first-party attribution, consent state, browser pixel loader & deduplicated event emitter.
// Strictly activates ONLY on domains returned as domainAllowed by /api/public/ad-config (reviewgeniepro.in).
import {
  AD_PLATFORM_SPECS,
  PRIMARY_TRACKED_DOMAIN,
  mergeTouches,
  normalizeHostname,
  parseAttributionFromUrl,
  providerEventName,
  type AdPlatform,
  type AttributionTouch,
  type CanonicalAdEvent,
  type ConsentMode,
  type ConsentStatus,
} from "./ad-tracking-rules";

export type PublicAdPixel = {
  platform: AdPlatform;
  pixelId: string;
  conversionId: string;
  eventMap: Record<string, string>;
};

export type PublicAdConfig = {
  enabled: boolean;
  domain: string;
  domainAllowed: boolean;
  consentMode: ConsentMode;
  attributionWindowDays: number;
  pixels: PublicAdPixel[];
};

const VISITOR_KEY = "rgp_ad_vid";
const CONSENT_KEY = "rgp_ad_consent";
const FIRST_TOUCH_KEY = "rgp_ad_ft";
const LAST_TOUCH_KEY = "rgp_ad_lt";

let cachedConfig: PublicAdConfig | null = null;
const loadedScripts = new Set<string>();

declare global {
  interface Window {
    fbq?: ((...args: unknown[]) => void) & { callMethod?: unknown; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown };
    _fbq?: unknown;
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    ttq?: {
      load?: (id: string) => void;
      page?: () => void;
      track?: (event: string, data?: Record<string, unknown>, opts?: Record<string, unknown>) => void;
      methods?: string[];
      _i?: Record<string, unknown>;
      _t?: Record<string, unknown>;
      _o?: Record<string, unknown>;
    };
    _linkedin_partner_id?: string;
    _linkedin_data_partner_ids?: string[];
    lintrk?: ((a: string, b?: Record<string, unknown>) => void) & { q?: unknown[] };
    snaptr?: ((...args: unknown[]) => void) & { handleRequest?: unknown; queue?: unknown[] };
    twq?: ((...args: unknown[]) => void) & { exe?: unknown; queue?: unknown[]; version?: string };
    uetq?: unknown[];
  }
}

export function getAdVisitorId(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_KEY);
    if (existing && existing.length >= 8) return existing;
    const next =
      typeof crypto.randomUUID === "function"
        ? `v_${crypto.randomUUID()}`
        : `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(VISITOR_KEY, next);
    return next;
  } catch {
    return `v_${Date.now().toString(36)}`;
  }
}

export function getAdConsent(): ConsentStatus {
  try {
    const v = window.localStorage.getItem(CONSENT_KEY);
    if (v === "granted" || v === "denied") return v;
  } catch {
    /* ignore */
  }
  return "unknown";
}

export function setAdConsent(status: ConsentStatus): void {
  try {
    window.localStorage.setItem(CONSENT_KEY, status);
  } catch {
    /* ignore */
  }
  if (typeof window !== "undefined") {
    void fetch("/api/public/ad-events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "consent",
        eventId: `consent:${Date.now()}`,
        eventName: "PageView",
        visitorId: getAdVisitorId(),
        pagePath: window.location.pathname,
        consentStatus: status,
      }),
    }).catch(() => undefined);
  }
}

export function captureBrowserAttribution(windowDays = 30): {
  first: AttributionTouch;
  last: AttributionTouch;
} | null {
  if (typeof window === "undefined") return null;
  const incoming = parseAttributionFromUrl(
    window.location.search,
    window.location.pathname,
    document.referrer || "",
    new Date().toISOString(),
    normalizeHostname(window.location.hostname) || PRIMARY_TRACKED_DOMAIN,
  );
  let oldFirst: Partial<AttributionTouch> | null = null;
  let oldLast: Partial<AttributionTouch> | null = null;
  try {
    oldFirst = JSON.parse(window.localStorage.getItem(FIRST_TOUCH_KEY) || "null") as Partial<AttributionTouch> | null;
    oldLast = JSON.parse(window.localStorage.getItem(LAST_TOUCH_KEY) || "null") as Partial<AttributionTouch> | null;
  } catch {
    /* ignore */
  }
  const merged = mergeTouches(oldFirst, oldLast, incoming, windowDays);
  try {
    window.localStorage.setItem(FIRST_TOUCH_KEY, JSON.stringify(merged.first));
    window.localStorage.setItem(LAST_TOUCH_KEY, JSON.stringify(merged.last));
  } catch {
    /* ignore */
  }
  return merged;
}

export function readStoredAttribution(): {
  visitorId: string;
  firstTouch: Partial<AttributionTouch> | null;
  lastTouch: Partial<AttributionTouch> | null;
  consentStatus: ConsentStatus;
} | null {
  if (typeof window === "undefined") return null;
  let firstTouch: Partial<AttributionTouch> | null = null;
  let lastTouch: Partial<AttributionTouch> | null = null;
  try {
    firstTouch = JSON.parse(window.localStorage.getItem(FIRST_TOUCH_KEY) || "null") as Partial<AttributionTouch> | null;
    lastTouch = JSON.parse(window.localStorage.getItem(LAST_TOUCH_KEY) || "null") as Partial<AttributionTouch> | null;
  } catch {
    /* ignore */
  }
  return {
    visitorId: getAdVisitorId(),
    firstTouch,
    lastTouch,
    consentStatus: getAdConsent(),
  };
}

function appendScript(id: string, src: string) {
  if (loadedScripts.has(id) || document.getElementById(id)) return;
  loadedScripts.add(id);
  const s = document.createElement("script");
  s.id = id;
  s.async = true;
  s.src = src;
  document.head.appendChild(s);
}

export function installBrowserPixels(cfg: PublicAdConfig): void {
  if (!cfg.enabled || !cfg.domainAllowed || typeof window === "undefined") return;
  cachedConfig = cfg;

  for (const p of cfg.pixels) {
    if (p.platform === "meta") {
      if (!window.fbq) {
        const fbq = function (...args: unknown[]) {
          const fn = fbq as unknown as { callMethod?: (...a: unknown[]) => void; queue: unknown[] };
          if (fn.callMethod) fn.callMethod(...args);
          else fn.queue.push(args);
        } as NonNullable<Window["fbq"]>;
        fbq.queue = [];
        fbq.loaded = true;
        fbq.version = "2.0";
        window.fbq = fbq;
        window._fbq = fbq;
        appendScript("rgp-meta-pixel", "https://connect.facebook.net/en_US/fbevents.js");
      }
      window.fbq("init", p.pixelId);
    } else if (p.platform === "google_ga4" || p.platform === "google_ads") {
      if (!window.dataLayer) window.dataLayer = [];
      if (!window.gtag) {
        window.gtag = function (...args: unknown[]) {
          window.dataLayer!.push(args);
        };
        window.gtag("js", new Date());
      }
      appendScript(
        `rgp-gtag-${p.platform}`,
        `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(p.pixelId)}`,
      );
      window.gtag("config", p.pixelId, { send_page_view: false });
    } else if (p.platform === "tiktok") {
      if (!window.ttq) {
        const ttqObj = {
          methods: ["page", "track", "identify", "instances", "load"],
          _i: {} as Record<string, unknown>,
          _t: {} as Record<string, unknown>,
          _o: {} as Record<string, unknown>,
          load(id: string) {
            ttqObj._i[id] = [];
          },
          track(event: string, data?: Record<string, unknown>, opts?: Record<string, unknown>) {
            const q = (ttqObj._i[p.pixelId] as unknown[]) || [];
            q.push(["track", event, data, opts]);
            ttqObj._i[p.pixelId] = q;
          },
          page() {
            const q = (ttqObj._i[p.pixelId] as unknown[]) || [];
            q.push(["page"]);
            ttqObj._i[p.pixelId] = q;
          },
        };
        window.ttq = ttqObj;
      }
      window.ttq.load?.(p.pixelId);
      appendScript(
        "rgp-tiktok-pixel",
        `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${encodeURIComponent(p.pixelId)}&lib=ttq`,
      );
    } else if (p.platform === "linkedin") {
      window._linkedin_partner_id = p.pixelId;
      window._linkedin_data_partner_ids = window._linkedin_data_partner_ids || [];
      if (!window._linkedin_data_partner_ids.includes(p.pixelId)) {
        window._linkedin_data_partner_ids.push(p.pixelId);
      }
      appendScript("rgp-linkedin-insight", "https://snap.licdn.com/li.lms-analytics/insight.min.js");
    } else if (p.platform === "snapchat") {
      if (!window.snaptr) {
        const snap = function (...args: unknown[]) {
          const fn = snap as unknown as { handleRequest?: (...a: unknown[]) => void; queue: unknown[] };
          if (fn.handleRequest) fn.handleRequest(...args);
          else fn.queue.push(args);
        } as NonNullable<Window["snaptr"]>;
        snap.queue = [];
        window.snaptr = snap;
        appendScript("rgp-snap-pixel", "https://sc-static.net/scevent.min.js");
      }
      window.snaptr("init", p.pixelId);
    } else if (p.platform === "x") {
      if (!window.twq) {
        const tw = function (...args: unknown[]) {
          const fn = tw as unknown as { exe?: (...a: unknown[]) => void; queue: unknown[] };
          if (fn.exe) fn.exe(...args);
          else fn.queue.push(args);
        } as NonNullable<Window["twq"]>;
        tw.version = "1.1";
        tw.queue = [];
        window.twq = tw;
        appendScript("rgp-x-pixel", "https://static.ads-twitter.com/uwt.js");
      }
      window.twq("config", p.pixelId);
    } else if (p.platform === "microsoft") {
      window.uetq = window.uetq || [];
      const uetScriptId = "rgp-ms-uet";
      if (!loadedScripts.has(uetScriptId) && !document.getElementById(uetScriptId)) {
        loadedScripts.add(uetScriptId);
        const s = document.createElement("script");
        s.id = uetScriptId;
        s.async = true;
        s.src = "https://bat.bing.com/bat.js";
        s.onload = () => {
          const UetCtor = (window as unknown as { UET?: new (opts: Record<string, unknown>) => { push: (v: string) => void } }).UET;
          if (typeof UetCtor === "function") {
            const inst = new UetCtor({ ti: p.pixelId, q: window.uetq });
            inst.push("pageLoad");
            window.uetq = inst as unknown as unknown[];
          }
        };
        document.head.appendChild(s);
      }
    }
  }
}

export function setCachedAdConfig(cfg: PublicAdConfig) {
  cachedConfig = cfg;
}

/**
 * Fires a canonical event to enabled browser pixels AND sends the exact same event_id
 * to /api/public/ad-events for server-side logging + CAPI deduplication.
 */
export function trackAdEvent(
  eventName: CanonicalAdEvent,
  meta?: Record<string, unknown>,
): void {
  if (typeof window === "undefined") return;
  const cfg = cachedConfig;
  if (!cfg || !cfg.enabled || !cfg.domainAllowed) return;
  const consent = getAdConsent();
  const canFire =
    cfg.consentMode === "banner_opt_out"
      ? consent !== "denied"
      : cfg.consentMode === "banner_opt_in"
        ? consent === "granted"
        : false;
  if (!canFire) return;

  const eventId =
    typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

  // 1. Browser pixels (using shared eventId for deduplication)
  for (const p of cfg.pixels) {
    if (!AD_PLATFORM_SPECS[p.platform].browserSupported) continue;
    const mapped = providerEventName(p.platform, eventName, p.eventMap);
    try {
      if (p.platform === "meta" && window.fbq) {
        if (["PageView", "ViewContent", "Contact", "Lead", "CompleteRegistration", "StartTrial", "InitiateCheckout", "AddPaymentInfo", "Purchase", "Subscribe", "Schedule"].includes(mapped)) {
          window.fbq("track", mapped, meta ?? {}, { eventID: eventId });
        } else {
          window.fbq("trackCustom", mapped, meta ?? {}, { eventID: eventId });
        }
      } else if (p.platform === "google_ga4" && window.gtag) {
        window.gtag("event", mapped, { ...(meta ?? {}), event_id: eventId, send_to: p.pixelId });
      } else if (p.platform === "google_ads" && window.gtag && p.conversionId) {
        const label = (p.eventMap[eventName] || "").trim() || (eventName === "Lead" || eventName === "CompleteRegistration" ? p.conversionId : "");
        if (label) {
          window.gtag("event", "conversion", { send_to: `${p.pixelId}/${label}`, transaction_id: eventId });
        }
      } else if (p.platform === "tiktok" && window.ttq?.track) {
        window.ttq.track(mapped, meta ?? {}, { event_id: eventId });
      } else if (p.platform === "snapchat" && window.snaptr) {
        window.snaptr("track", mapped, { ...(meta ?? {}), client_dedup_id: eventId });
      } else if (p.platform === "x" && window.twq) {
        const xId = (p.eventMap[eventName] || p.conversionId || "").trim();
        if (xId) window.twq("event", xId, meta ?? {});
      } else if (p.platform === "microsoft" && window.uetq) {
        window.uetq.push("event", mapped, meta ?? {});
      }
    } catch {
      /* individual pixel failure never blocks app UX */
    }
  }

  // 2. First-party server ingestion + CAPI fanout
  const stored = readStoredAttribution();
  if (!stored) return;
  void fetch("/api/public/ad-events", {
    method: "POST",
    headers: { "content-type": "application/json" },
    keepalive: true,
    body: JSON.stringify({
      action: "event",
      eventId,
      eventName,
      visitorId: stored.visitorId,
      pagePath: window.location.pathname,
      search: window.location.search,
      referrer: document.referrer || "",
      consentStatus: consent,
      ...(stored.firstTouch ? { firstTouch: stored.firstTouch } : {}),
      ...(stored.lastTouch ? { lastTouch: stored.lastTouch } : {}),
      ...(meta ? { meta } : {}),
    }),
  }).catch(() => undefined);
}

/** Maps a route path to its semantic customer-journey event. */
export function routeAdEventName(pathname: string): CanonicalAdEvent | null {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p.startsWith("/admin") || p.startsWith("/manage") || p.startsWith("/dashboard")) return null;
  if (p === "/pricing") return "PricingPageView";
  if (p === "/features" || p.startsWith("/products/")) return "FeatureView";
  if (p === "/contact") return "Contact";
  if (p.startsWith("/p/")) return "LandingPageView";
  if (p === "/register") return "RegistrationStarted";
  return null;
}
