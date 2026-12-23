// Pure rules, official provider specifications, attribution math, PII hashing,
// and smart diagnostics for ReviewGeniePro's Universal Advertising Pixel & CAPI system.
// Zero framework/DB imports — thoroughly unit-tested in src/test/ad-tracking-rules.test.ts.

export const PRIMARY_TRACKED_DOMAIN = "reviewgeniepro.in";
export const EXCLUDED_LEGACY_DOMAIN = "reviewgeniepro.app";

export const AD_PLATFORMS = [
  "meta",
  "google_ga4",
  "google_ads",
  "tiktok",
  "linkedin",
  "snapchat",
  "x",
  "microsoft",
  "custom",
] as const;
export type AdPlatform = (typeof AD_PLATFORMS)[number];

export const CONSENT_MODES = ["banner_opt_in", "banner_opt_out", "essential_only"] as const;
export type ConsentMode = (typeof CONSENT_MODES)[number];

export const CONSENT_STATUSES = ["granted", "denied", "unknown"] as const;
export type ConsentStatus = (typeof CONSENT_STATUSES)[number];

export const TRAFFIC_CHANNELS = ["paid", "organic", "referral", "direct", "unknown"] as const;
export type TrafficChannel = (typeof TRAFFIC_CHANNELS)[number];

export const CANONICAL_AD_EVENTS = [
  // Website engagement
  "PageView",
  "ViewContent",
  "LandingPageView",
  "PricingPageView",
  "FeatureView",
  "Contact",
  "Lead",
  // Registration funnel
  "RegistrationStarted",
  "CompleteRegistration",
  "AccountCreated",
  "BusinessProfileCompleted",
  // Trial funnel
  "StartTrial",
  "TrialActivated",
  "TrialExpired",
  // Payment and revenue (server-verified ONLY for Purchase/PaymentSuccess/Subscription*)
  "InitiateCheckout",
  "AddPaymentInfo",
  "Purchase",
  "PaymentSuccess",
  "SubscriptionStarted",
  "SubscriptionRenewed",
  "PlanUpgrade",
  "SubscriptionCancelled",
  // Growth events
  "ReferralGenerated",
  "ReferralConversion",
  "DemoRequested",
  "WhatsAppContact",
  "CustomConversion",
] as const;
export type CanonicalAdEvent = (typeof CANONICAL_AD_EVENTS)[number];

/** Events that may ONLY be emitted by verified backend server/webhook code, never from a browser. */
export const SERVER_ONLY_REVENUE_EVENTS: ReadonlySet<CanonicalAdEvent> = new Set([
  "Purchase",
  "PaymentSuccess",
  "SubscriptionStarted",
  "SubscriptionRenewed",
  "PlanUpgrade",
  "SubscriptionCancelled",
  "TrialActivated",
  "TrialExpired",
  "ReferralConversion",
]);

export function isCanonicalEvent(name: string): name is CanonicalAdEvent {
  return (CANONICAL_AD_EVENTS as readonly string[]).includes(name);
}

export function isAdPlatform(id: string): id is AdPlatform {
  return (AD_PLATFORMS as readonly string[]).includes(id);
}

export type AdPlatformSpec = {
  id: AdPlatform;
  name: string;
  pixelLabel: string;
  pixelPlaceholder: string;
  pixelPattern: RegExp;
  conversionLabel: string;
  conversionPlaceholder: string;
  secretLabel: string;
  adAccountLabel?: string;
  browserSupported: boolean;
  serverApiSupported: boolean;
  insightsApiSupported: boolean;
  docsNote: string;
  setupSteps: string[];
  defaultEventMap: Partial<Record<CanonicalAdEvent, string>>;
};

export const AD_PLATFORM_SPECS: Record<AdPlatform, AdPlatformSpec> = {
  meta: {
    id: "meta",
    name: "Meta (Facebook & Instagram)",
    pixelLabel: "Meta Pixel / Dataset ID",
    pixelPlaceholder: "e.g. 123456789012345",
    pixelPattern: /^\d{10,20}$/,
    conversionLabel: "Optional Default Action Label",
    conversionPlaceholder: "Optional custom note",
    secretLabel: "Conversions API Access Token",
    adAccountLabel: "Ad Account ID (for Insights sync, digits or act_...)",
    browserSupported: true,
    serverApiSupported: true,
    insightsApiSupported: true,
    docsNote: "Uses Meta Pixel + Graph API v21.0 Conversions API with shared event_id deduplication.",
    setupSteps: [
      "Open Meta Events Manager → Data Sources → create or select your Dataset / Pixel for https://reviewgeniepro.in.",
      "Copy the numeric Dataset / Pixel ID into the field above.",
      "Under Settings → Conversions API, generate a System User Access Token and paste it into Access Token (stored AES-GCM encrypted).",
      "Optional: paste your Test Event Code (e.g. TEST12345) to verify events live in Events Manager → Test Events.",
      "Optional: add your numeric Ad Account ID with ads_read permission to import real spend, impressions, clicks & ROAS.",
    ],
    defaultEventMap: {
      PageView: "PageView",
      ViewContent: "ViewContent",
      LandingPageView: "ViewContent",
      PricingPageView: "ViewContent",
      FeatureView: "ViewContent",
      Contact: "Contact",
      Lead: "Lead",
      RegistrationStarted: "InitiateCheckout",
      CompleteRegistration: "CompleteRegistration",
      AccountCreated: "CompleteRegistration",
      BusinessProfileCompleted: "CompleteRegistration",
      StartTrial: "StartTrial",
      TrialActivated: "StartTrial",
      InitiateCheckout: "InitiateCheckout",
      AddPaymentInfo: "AddPaymentInfo",
      Purchase: "Purchase",
      PaymentSuccess: "Purchase",
      SubscriptionStarted: "Subscribe",
      SubscriptionRenewed: "Subscribe",
      PlanUpgrade: "Purchase",
      DemoRequested: "Schedule",
      WhatsAppContact: "Contact",
      ReferralGenerated: "CustomEvent",
      ReferralConversion: "Purchase",
      CustomConversion: "CustomEvent",
    },
  },
  google_ga4: {
    id: "google_ga4",
    name: "Google Analytics 4 (GA4)",
    pixelLabel: "GA4 Measurement ID",
    pixelPlaceholder: "e.g. G-XXXXXXXXXX",
    pixelPattern: /^G-[A-Z0-9]{6,14}$/i,
    conversionLabel: "Optional Stream ID",
    conversionPlaceholder: "Optional numeric stream ID",
    secretLabel: "Measurement Protocol API Secret",
    browserSupported: true,
    serverApiSupported: true,
    insightsApiSupported: false,
    docsNote: "Uses Google Tag (gtag.js) + GA4 Measurement Protocol for verified server-side events.",
    setupSteps: [
      "Open Google Analytics 4 → Admin → Data Streams → Web stream for https://reviewgeniepro.in.",
      "Copy the Measurement ID (starts with G-).",
      "Open Measurement Protocol API secrets → Create → copy the Secret value (stored encrypted).",
    ],
    defaultEventMap: {
      PageView: "page_view",
      ViewContent: "view_item",
      LandingPageView: "landing_page_view",
      PricingPageView: "view_pricing",
      FeatureView: "view_feature",
      Contact: "contact",
      Lead: "generate_lead",
      RegistrationStarted: "sign_up_start",
      CompleteRegistration: "sign_up",
      AccountCreated: "sign_up",
      BusinessProfileCompleted: "business_profile_completed",
      StartTrial: "start_trial",
      TrialActivated: "trial_activated",
      TrialExpired: "trial_expired",
      InitiateCheckout: "begin_checkout",
      AddPaymentInfo: "add_payment_info",
      Purchase: "purchase",
      PaymentSuccess: "purchase",
      SubscriptionStarted: "subscription_started",
      SubscriptionRenewed: "subscription_renewed",
      PlanUpgrade: "plan_upgrade",
      SubscriptionCancelled: "subscription_cancelled",
      ReferralGenerated: "referral_generated",
      ReferralConversion: "referral_conversion",
      DemoRequested: "demo_requested",
      WhatsAppContact: "whatsapp_contact",
      CustomConversion: "custom_conversion",
    },
  },
  google_ads: {
    id: "google_ads",
    name: "Google Ads",
    pixelLabel: "Google Ads Tag ID",
    pixelPlaceholder: "e.g. AW-123456789",
    pixelPattern: /^AW-\d{6,14}$/i,
    conversionLabel: "Default Conversion Label",
    conversionPlaceholder: "e.g. AbCdEfGhIjKlMn",
    secretLabel: "Optional Webhook / Offline Sync Token",
    browserSupported: true,
    serverApiSupported: false,
    insightsApiSupported: false,
    docsNote: "Browser conversion tracking via gtag.js with conversion labels. Direct server-side Google Ads API upload requires Google OAuth2 + approved developer token (use GA4 import or Enhanced Conversions via gtag in the meantime).",
    setupSteps: [
      "Open Google Ads → Goals → Conversions → select your website conversion action.",
      "Copy your Conversion ID (AW-XXXXXXXXX) and Conversion Label.",
      "Map additional events in Event Map as label strings (e.g. {\"Lead\": \"LABEL_1\", \"Purchase\": \"LABEL_2\"}).",
    ],
    defaultEventMap: {
      Lead: "lead",
      CompleteRegistration: "signup",
      Purchase: "purchase",
      StartTrial: "trial",
      InitiateCheckout: "checkout",
    },
  },
  tiktok: {
    id: "tiktok",
    name: "TikTok",
    pixelLabel: "TikTok Pixel ID",
    pixelPlaceholder: "e.g. C1234567890ABCDEF",
    pixelPattern: /^[A-Z0-9]{10,30}$/i,
    conversionLabel: "Optional App / Source Tag",
    conversionPlaceholder: "Optional",
    secretLabel: "TikTok Events API Access Token",
    browserSupported: true,
    serverApiSupported: true,
    insightsApiSupported: false,
    docsNote: "Uses TikTok Pixel (ttq) + Events API v1.3 with shared event_id deduplication.",
    setupSteps: [
      "Open TikTok Events Manager → Web Events → copy your Pixel ID.",
      "Under Settings → Events API, generate an Access Token and paste it above.",
      "Optional: set Test Event Code to verify inside Events Manager.",
    ],
    defaultEventMap: {
      PageView: "Pageview",
      ViewContent: "ViewContent",
      LandingPageView: "ViewContent",
      PricingPageView: "ViewContent",
      FeatureView: "ViewContent",
      Contact: "Contact",
      Lead: "SubmitForm",
      CompleteRegistration: "CompleteRegistration",
      AccountCreated: "CompleteRegistration",
      StartTrial: "Subscribe",
      InitiateCheckout: "InitiateCheckout",
      AddPaymentInfo: "AddPaymentInfo",
      Purchase: "CompletePayment",
      PaymentSuccess: "CompletePayment",
      SubscriptionStarted: "Subscribe",
      PlanUpgrade: "CompletePayment",
      DemoRequested: "Contact",
      WhatsAppContact: "Contact",
    },
  },
  linkedin: {
    id: "linkedin",
    name: "LinkedIn",
    pixelLabel: "LinkedIn Partner ID",
    pixelPlaceholder: "e.g. 1234567",
    pixelPattern: /^\d{4,12}$/,
    conversionLabel: "Default Conversion Rule ID / URN",
    conversionPlaceholder: "e.g. urn:lla:llaPartnerConversion:12345",
    secretLabel: "LinkedIn OAuth Access Token (w_member_social / rw_conversions)",
    browserSupported: true,
    serverApiSupported: true,
    insightsApiSupported: false,
    docsNote: "Uses LinkedIn Insight Tag + Conversions API (/rest/conversionEvents) with SHA-256 email matching.",
    setupSteps: [
      "Open LinkedIn Campaign Manager → Analyze → Insight Tag → copy Partner ID.",
      "Create a Conversions API rule under Conversion Tracking and enter its URN in Conversion Rule ID.",
      "Paste a valid LinkedIn OAuth Access Token with rw_conversions scope for server-side delivery.",
    ],
    defaultEventMap: {
      Lead: "lead",
      CompleteRegistration: "registration",
      Purchase: "purchase",
      StartTrial: "trial",
      DemoRequested: "demo",
    },
  },
  snapchat: {
    id: "snapchat",
    name: "Snapchat",
    pixelLabel: "Snap Pixel ID",
    pixelPlaceholder: "e.g. xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
    pixelPattern: /^[0-9a-f-]{20,40}$/i,
    conversionLabel: "Optional Ad Account ID",
    conversionPlaceholder: "Optional",
    secretLabel: "Snap Conversions API Token",
    browserSupported: true,
    serverApiSupported: true,
    insightsApiSupported: false,
    docsNote: "Uses Snap Pixel (snaptr) + Conversions API v3 with event_id deduplication.",
    setupSteps: [
      "Open Snapchat Events Manager → Web Events → copy your Pixel ID.",
      "Generate a Conversions API Long-Lived Token in Business Details → Conversions API Tokens.",
    ],
    defaultEventMap: {
      PageView: "PAGE_VIEW",
      ViewContent: "VIEW_CONTENT",
      Lead: "SIGN_UP",
      CompleteRegistration: "SIGN_UP",
      StartTrial: "START_TRIAL",
      InitiateCheckout: "START_CHECKOUT",
      AddPaymentInfo: "ADD_BILLING",
      Purchase: "PURCHASE",
      PaymentSuccess: "PURCHASE",
      SubscriptionStarted: "SUBSCRIBE",
    },
  },
  x: {
    id: "x",
    name: "X (Twitter)",
    pixelLabel: "X Pixel ID",
    pixelPlaceholder: "e.g. oabcd",
    pixelPattern: /^[a-z0-9]{4,20}$/i,
    conversionLabel: "Default Event ID (tw-...)",
    conversionPlaceholder: "e.g. tw-oabcd-12345",
    secretLabel: "Optional Server Token (requires Ads API partner access)",
    browserSupported: true,
    serverApiSupported: false,
    insightsApiSupported: false,
    docsNote: "Browser X Pixel (twq) tracking is live. X Conversions API requires OAuth 1.0a Ads API partner approval.",
    setupSteps: [
      "Open X Ads Manager → Tools → Events Manager → copy your Pixel ID.",
      "Map specific X conversion event IDs (tw-...) inside Event Map.",
    ],
    defaultEventMap: {
      Lead: "lead",
      CompleteRegistration: "registration",
      Purchase: "purchase",
    },
  },
  microsoft: {
    id: "microsoft",
    name: "Microsoft Advertising (UET)",
    pixelLabel: "UET Tag ID",
    pixelPlaceholder: "e.g. 12345678",
    pixelPattern: /^\d{6,14}$/,
    conversionLabel: "Optional Default Goal Name",
    conversionPlaceholder: "e.g. Purchase",
    secretLabel: "Optional Developer / OAuth Token",
    browserSupported: true,
    serverApiSupported: false,
    insightsApiSupported: false,
    docsNote: "Browser UET tag tracking with custom events is live. Server-side Offline Conversion upload requires Microsoft OAuth2 refresh credentials.",
    setupSteps: [
      "Open Microsoft Advertising → Conversions → UET Tag → copy your numeric Tag ID.",
      "Add custom event goals in Microsoft Advertising matching our event names.",
    ],
    defaultEventMap: {
      PageView: "page_view",
      Lead: "submit_lead_form",
      CompleteRegistration: "sign_up",
      StartTrial: "begin_trial",
      InitiateCheckout: "begin_checkout",
      Purchase: "purchase",
    },
  },
  custom: {
    id: "custom",
    name: "Custom Ad Network / Webhook",
    pixelLabel: "Optional Public Tag / Identifier",
    pixelPlaceholder: "e.g. custom-network-1",
    pixelPattern: /^[a-z0-9._-]{2,60}$/i,
    conversionLabel: "Optional Header Name (default X-RGP-Token)",
    conversionPlaceholder: "X-RGP-Token",
    secretLabel: "Bearer / Webhook Signing Secret",
    browserSupported: false,
    serverApiSupported: true,
    insightsApiSupported: false,
    docsNote: "Posts signed JSON conversion payloads to any public HTTPS endpoint you configure in config_meta.endpointUrl.",
    setupSteps: [
      "Enter a public https:// endpoint URL in Custom Endpoint URL.",
      "Optionally provide a secret token sent in Authorization: Bearer <token> or X-RGP-Signature.",
    ],
    defaultEventMap: {},
  },
};

export function normalizeHostname(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
}

/**
 * Strictly checks whether a host is allowed for pixel firing and conversion ingestion.
 * Explicitly blocks reviewgeniepro.app unless Master Admin adds it later.
 */
export function isTrackedDomain(
  rawHost: string,
  allowedDomains: readonly string[] = [PRIMARY_TRACKED_DOMAIN],
): boolean {
  const host = normalizeHostname(rawHost);
  if (!host) return false;
  const allow = new Set(allowedDomains.map(normalizeHostname).filter(Boolean));
  return allow.has(host);
}

/** Validates allowed domain list edits (prevents blank/wildcards/IPs/localhost mistakes). */
export function cleanAllowedDomains(input: string[]): string[] {
  const out = new Set<string>();
  for (const raw of input) {
    const h = normalizeHostname(raw);
    if (!h || h.length > 253) continue;
    if (/^\d+(?:\.\d+)+$/.test(h) || h.endsWith(".local") || h.endsWith(".internal")) continue;
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(h)) {
      continue;
    }
    out.add(h);
  }
  return [...out];
}

export type AttributionTouch = {
  ts: string;
  channel: TrafficChannel;
  ad_platform: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_content: string;
  utm_term: string;
  click_id: string;
  click_id_type: string;
  campaign_id: string;
  adset_id: string;
  ad_id: string;
  landing_page: string;
  referrer: string;
};

const CLICK_ID_PARAMS: ReadonlyArray<{ param: string; platform: string }> = [
  { param: "fbclid", platform: "meta" },
  { param: "gclid", platform: "google_ads" },
  { param: "gbraid", platform: "google_ads" },
  { param: "wbraid", platform: "google_ads" },
  { param: "ttclid", platform: "tiktok" },
  { param: "li_fat_id", platform: "linkedin" },
  { param: "msclkid", platform: "microsoft" },
  { param: "twclid", platform: "x" },
  { param: "sc_click_id", platform: "snapchat" },
  { param: "ScCid", platform: "snapchat" },
];

const ORGANIC_HOSTS = /google\.|bing\.|duckduckgo\.|yahoo\.|yandex\.|baidu\.|search\.brave\./i;
const PAID_MEDIUM_RE = /\b(cpc|ppc|paid|cpm|cpv|display|retarget|social-paid|ads?)\b/i;

const clip = (v: string | null | undefined, max = 160) => (v ?? "").trim().slice(0, max);

export function classifyTrafficChannel(input: {
  clickId: string;
  utmSource: string;
  utmMedium: string;
  referrerHost: string;
  ownHost?: string;
}): { channel: TrafficChannel; adPlatform: string } {
  if (input.clickId) {
    return { channel: "paid", adPlatform: "" };
  }
  if (input.utmMedium && PAID_MEDIUM_RE.test(input.utmMedium)) {
    return { channel: "paid", adPlatform: inferPlatformFromSource(input.utmSource) };
  }
  if (input.utmSource) {
    if (/(organic|seo)/i.test(input.utmMedium)) {
      return { channel: "organic", adPlatform: inferPlatformFromSource(input.utmSource) };
    }
    return { channel: "referral", adPlatform: inferPlatformFromSource(input.utmSource) };
  }
  if (!input.referrerHost) return { channel: "direct", adPlatform: "" };
  if (input.ownHost && input.referrerHost === normalizeHostname(input.ownHost)) {
    return { channel: "direct", adPlatform: "" };
  }
  if (ORGANIC_HOSTS.test(input.referrerHost)) {
    return { channel: "organic", adPlatform: /google/i.test(input.referrerHost) ? "google_ga4" : "" };
  }
  return { channel: "referral", adPlatform: "" };
}

function inferPlatformFromSource(source: string): string {
  const s = source.toLowerCase();
  if (/^(fb|facebook|ig|instagram|meta)/.test(s)) return "meta";
  if (/google|youtube|gads/.test(s)) return "google_ads";
  if (/tiktok|tt/.test(s)) return "tiktok";
  if (/linkedin|lnkd/.test(s)) return "linkedin";
  if (/snap/.test(s)) return "snapchat";
  if (/^(x|twitter)$/.test(s)) return "x";
  if (/bing|microsoft|msn/.test(s)) return "microsoft";
  return "";
}

/** Extracts UTM parameters, click IDs, campaign IDs, and honest traffic classification from a landing URL. */
export function parseAttributionFromUrl(
  search: string,
  pathname: string,
  referrer = "",
  nowIso = new Date().toISOString(),
  ownHost = PRIMARY_TRACKED_DOMAIN,
): AttributionTouch {
  const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
  let clickId = "";
  let clickIdType = "";
  let detectedPlatform = "";
  for (const item of CLICK_ID_PARAMS) {
    const val = clip(params.get(item.param), 200);
    if (val) {
      clickId = val;
      clickIdType = item.param.toLowerCase();
      detectedPlatform = item.platform;
      break;
    }
  }
  const utmSource = clip(params.get("utm_source"), 100);
  const utmMedium = clip(params.get("utm_medium"), 100);
  const utmCampaign = clip(params.get("utm_campaign"), 160);
  const utmContent = clip(params.get("utm_content"), 160);
  const utmTerm = clip(params.get("utm_term"), 160);
  const campaignId = clip(params.get("campaign_id") ?? params.get("hsa_cam"), 100);
  const adsetId = clip(params.get("adset_id") ?? params.get("hsa_grp"), 100);
  const adId = clip(params.get("ad_id") ?? params.get("hsa_ad"), 100);

  let referrerHost = "";
  let safeRef = "";
  if (referrer) {
    try {
      const u = new URL(referrer);
      if (u.protocol === "https:" || u.protocol === "http:") {
        referrerHost = normalizeHostname(u.hostname);
        safeRef = `${u.origin}${u.pathname}`.slice(0, 300);
      }
    } catch {
      safeRef = "";
    }
  }
  const classified = classifyTrafficChannel({
    clickId,
    utmSource,
    utmMedium,
    referrerHost,
    ownHost,
  });

  return {
    ts: nowIso,
    channel: classified.channel,
    ad_platform: detectedPlatform || classified.adPlatform,
    utm_source: utmSource,
    utm_medium: utmMedium,
    utm_campaign: utmCampaign,
    utm_content: utmContent,
    utm_term: utmTerm,
    click_id: clickId,
    click_id_type: clickIdType,
    campaign_id: campaignId,
    adset_id: adsetId,
    ad_id: adId,
    landing_page: clip(pathname, 200) || "/",
    referrer: safeRef,
  };
}

export function isMeaningfulTouch(t: Partial<AttributionTouch> | null | undefined): boolean {
  if (!t) return false;
  return Boolean(t.click_id || t.utm_source || t.utm_campaign || t.channel === "paid" || t.channel === "organic" || t.channel === "referral");
}

/** Merges a new visit into existing first/last touch records, honoring attribution window days. */
export function mergeTouches(
  existingFirst: Partial<AttributionTouch> | null | undefined,
  existingLast: Partial<AttributionTouch> | null | undefined,
  incoming: AttributionTouch,
  windowDays = 30,
): { first: AttributionTouch; last: AttributionTouch } {
  const nowMs = Date.parse(incoming.ts) || Date.now();
  const maxAgeMs = Math.max(1, windowDays) * 86_400_000;
  const fresh = (t: Partial<AttributionTouch> | null | undefined) => {
    if (!t || !t.ts) return false;
    const ms = Date.parse(t.ts);
    return Number.isFinite(ms) && nowMs - ms <= maxAgeMs;
  };

  const first =
    existingFirst && fresh(existingFirst) && (isMeaningfulTouch(existingFirst) || !isMeaningfulTouch(incoming))
      ? (existingFirst as AttributionTouch)
      : incoming;

  const last =
    isMeaningfulTouch(incoming) || !existingLast || !fresh(existingLast)
      ? incoming
      : (existingLast as AttributionTouch);

  return { first, last };
}

/** Removes any sensitive keys (passwords, tokens, payment card fields) before saving/forwarding metadata. */
const SENSITIVE_KEY_RE = /(pass(word)?|secret|token|card|cvv|cvc|pan|aadhaar|authorization|cookie|session)/i;
export function sanitizeEventMeta(raw: Record<string, unknown> | null | undefined): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  if (!raw || typeof raw !== "object") return out;
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 24) break;
    if (SENSITIVE_KEY_RE.test(k)) continue;
    const key = k.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 48);
    if (!key) continue;
    if (typeof v === "string") out[key] = v.slice(0, 200);
    else if (typeof v === "number" && Number.isFinite(v)) out[key] = v;
    else if (typeof v === "boolean") out[key] = v;
    count++;
  }
  return out;
}

export function normalizeEmailForHash(email: string | null | undefined): string {
  const clean = (email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return "";
  if (clean.endsWith(".invalid")) return "";
  return clean;
}

export function normalizePhoneForHash(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length === 10) return `91${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return "";
}

export async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function providerEventName(
  platform: AdPlatform,
  eventName: CanonicalAdEvent,
  customMap?: Record<string, unknown> | null,
): string {
  const custom = customMap && typeof customMap[eventName] === "string" ? String(customMap[eventName]).trim() : "";
  if (custom) return custom;
  return AD_PLATFORM_SPECS[platform].defaultEventMap[eventName] ?? eventName;
}

export type AdIntegrationHealthInput = {
  platform: AdPlatform;
  enabled: boolean;
  browserEnabled: boolean;
  serverEnabled: boolean;
  pixelId: string;
  conversionId: string;
  hasSecret: boolean;
  status: string;
  lastTestOk: boolean | null;
  lastTestError: string | null;
  endpointUrl?: string;
};

export type DiagnosticIssue = {
  severity: "critical" | "warning" | "info";
  code: string;
  platform?: string;
  message: string;
  action: string;
};

export function diagnoseTrackingState(input: {
  allowedDomains: string[];
  trackingEnabled: boolean;
  integrations: AdIntegrationHealthInput[];
  failedDeliveries24h: number;
  duplicateEvents24h: number;
  unattributedRevenuePaise: number;
  verifiedRevenuePaise: number;
  browserOnlyRevenueAttempts?: number;
}): DiagnosticIssue[] {
  const issues: DiagnosticIssue[] = [];

  if (!input.trackingEnabled) {
    issues.push({
      severity: "warning",
      code: "tracking_paused",
      message: "Global advertising tracking is currently paused.",
      action: "Enable tracking in Domain & Privacy Settings when ready to collect conversions.",
    });
  }

  if (input.allowedDomains.some((d) => normalizeHostname(d) === EXCLUDED_LEGACY_DOMAIN)) {
    issues.push({
      severity: "critical",
      code: "excluded_domain_enabled",
      message: `${EXCLUDED_LEGACY_DOMAIN} is present in allowed domains, but tracking is restricted to ${PRIMARY_TRACKED_DOMAIN}.`,
      action: `Remove ${EXCLUDED_LEGACY_DOMAIN} from Allowed Domains immediately.`,
    });
  }

  if (!input.allowedDomains.some((d) => normalizeHostname(d) === PRIMARY_TRACKED_DOMAIN)) {
    issues.push({
      severity: "critical",
      code: "primary_domain_missing",
      message: `Primary domain ${PRIMARY_TRACKED_DOMAIN} is missing from Allowed Domains.`,
      action: `Add ${PRIMARY_TRACKED_DOMAIN} in Domain & Privacy Settings.`,
    });
  }

  const enabled = input.integrations.filter((i) => i.enabled);
  if (enabled.length === 0) {
    issues.push({
      severity: "info",
      code: "no_active_pixels",
      message: "No advertising platform pixels are enabled yet (all are Pending Setup).",
      action: "Add your Meta Pixel ID / GA4 Measurement ID / Ads credentials in Pixel Installation Manager.",
    });
  }

  for (const row of enabled) {
    const spec = AD_PLATFORM_SPECS[row.platform];
    if (row.browserEnabled && spec.browserSupported && !row.pixelId.trim()) {
      issues.push({
        severity: "critical",
        code: "missing_pixel_id",
        platform: row.platform,
        message: `${spec.name} browser tracking is ON, but ${spec.pixelLabel} is empty.`,
        action: `Enter a valid ${spec.pixelLabel} or turn off browser tracking.`,
      });
    } else if (row.pixelId.trim() && !spec.pixelPattern.test(row.pixelId.trim())) {
      issues.push({
        severity: "critical",
        code: "invalid_pixel_format",
        platform: row.platform,
        message: `${spec.name} ${spec.pixelLabel} format looks invalid (${row.pixelId}).`,
        action: `Check the exact format (${spec.pixelPlaceholder}).`,
      });
    }
    if (row.serverEnabled && spec.serverApiSupported) {
      if (row.platform === "custom" && !row.endpointUrl) {
        issues.push({
          severity: "critical",
          code: "missing_custom_endpoint",
          platform: row.platform,
          message: "Custom webhook server delivery is enabled without an HTTPS endpoint URL.",
          action: "Set a valid public https:// endpoint URL.",
        });
      } else if (row.platform !== "custom" && !row.hasSecret) {
        issues.push({
          severity: "critical",
          code: "missing_server_secret",
          platform: row.platform,
          message: `${spec.name} server-side API is ON, but its access token/secret is missing.`,
          action: `Save ${spec.secretLabel} in Pixel Installation Manager.`,
        });
      }
      if (row.lastTestOk === false) {
        issues.push({
          severity: "critical",
          code: "api_test_failed",
          platform: row.platform,
          message: `${spec.name} last connectivity test failed: ${row.lastTestError || "Unknown error"}.`,
          action: "Verify token permissions and click Test Delivery again.",
        });
      } else if (row.lastTestOk === null && row.hasSecret) {
        issues.push({
          severity: "warning",
          code: "api_unverified",
          platform: row.platform,
          message: `${spec.name} credentials are saved but not yet verified.`,
          action: "Run Test Delivery to verify live connectivity.",
        });
      }
    }
    if (row.serverEnabled && !spec.serverApiSupported) {
      issues.push({
        severity: "info",
        code: "server_api_unsupported",
        platform: row.platform,
        message: `${spec.name} server-side uploads are not natively enabled without partner OAuth.`,
        action: spec.docsNote,
      });
    }
  }

  if (input.failedDeliveries24h > 0) {
    issues.push({
      severity: "critical",
      code: "failed_deliveries",
      message: `${input.failedDeliveries24h} server-side conversion delivery attempt(s) failed in the last 24 hours.`,
      action: "Inspect Diagnostics & Logs and retry failed deliveries after checking credentials.",
    });
  }

  if (input.duplicateEvents24h > 0) {
    issues.push({
      severity: "warning",
      code: "duplicate_suppressed",
      message: `${input.duplicateEvents24h} repeated event(s) were detected and deduplicated in the last 24 hours.`,
      action: "No double billing occurred; review firing triggers if this number spikes.",
    });
  }

  if (input.verifiedRevenuePaise > 0 && input.unattributedRevenuePaise / input.verifiedRevenuePaise >= 0.5) {
    issues.push({
      severity: "warning",
      code: "attribution_loss",
      message: `${Math.round((input.unattributedRevenuePaise / input.verifiedRevenuePaise) * 100)}% of verified revenue has no paid campaign attribution.`,
      action: "Check that ad landing URLs include utm_source/utm_campaign and preserve click IDs (fbclid/gclid/ttclid).",
    });
  }

  return issues;
}

export type FunnelEventRow = {
  event_name: string;
  platform_channel: string;
  ad_platform: string;
  utm_source: string;
  utm_campaign: string;
  value_paise: number | null;
  is_revenue_verified: boolean;
  source: string;
};

export function buildFunnelSummary(events: FunnelEventRow[]) {
  const count = (names: string[]) => {
    const s = new Set(names);
    return events.filter((e) => s.has(e.event_name)).length;
  };
  const visitors = count(["PageView", "LandingPageView"]);
  const landingViews = count(["LandingPageView"]);
  const pricingViews = count(["PricingPageView"]);
  const leads = count(["Lead", "DemoRequested", "WhatsAppContact", "Contact"]);
  const registrationStarts = count(["RegistrationStarted"]);
  const registrations = count(["CompleteRegistration", "AccountCreated"]);
  const trials = count(["StartTrial", "TrialActivated"]);
  const checkouts = count(["InitiateCheckout"]);
  const purchases = events.filter((e) => e.event_name === "Purchase" && e.is_revenue_verified);
  const upgrades = events.filter((e) => e.event_name === "PlanUpgrade" && e.is_revenue_verified).length;
  const subscriptions = events.filter(
    (e) =>
      (e.event_name === "SubscriptionStarted" || e.event_name === "SubscriptionRenewed") &&
      e.is_revenue_verified,
  ).length;

  const verifiedRevenuePaise = purchases.reduce((sum, e) => sum + Number(e.value_paise ?? 0), 0);
  const paidRevenuePaise = purchases
    .filter((e) => e.platform_channel === "paid")
    .reduce((sum, e) => sum + Number(e.value_paise ?? 0), 0);
  const unattributedRevenuePaise = verifiedRevenuePaise - paidRevenuePaise;

  const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);

  return {
    visitors,
    landingViews,
    pricingViews,
    leads,
    registrationStarts,
    registrations,
    trials,
    checkouts,
    paidPurchases: purchases.length,
    subscriptions,
    upgrades,
    verifiedRevenuePaise,
    paidRevenuePaise,
    unattributedRevenuePaise,
    rates: {
      visitorToLead: pct(leads, visitors),
      leadToRegistration: pct(registrations, leads),
      registrationToTrial: pct(trials, registrations),
      registrationToPaid: pct(purchases.length, registrations),
      checkoutToPaid: pct(purchases.length, checkouts),
    },
  };
}

export function computeCampaignKpis(m: {
  impressions: number;
  clicks: number;
  spendMinor: number;
  leads: number;
  purchases: number;
  revenueMinor: number;
}) {
  const safeDiv = (a: number, b: number) => (b > 0 ? a / b : null);
  return {
    ctr: m.impressions > 0 ? Math.round((m.clicks / m.impressions) * 10000) / 100 : null,
    cpcMinor: m.clicks > 0 ? Math.round(m.spendMinor / m.clicks) : null,
    cpmMinor: m.impressions > 0 ? Math.round((m.spendMinor / m.impressions) * 1000) : null,
    cplMinor: m.leads > 0 ? Math.round(m.spendMinor / m.leads) : null,
    cpaMinor: m.purchases > 0 ? Math.round(m.spendMinor / m.purchases) : null,
    roas: safeDiv(m.revenueMinor, m.spendMinor) !== null ? Math.round((m.revenueMinor / m.spendMinor) * 100) / 100 : null,
  };
}
