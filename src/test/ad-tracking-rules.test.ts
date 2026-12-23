import { describe, expect, it } from "vitest";
import {
  AD_PLATFORMS,
  EXCLUDED_LEGACY_DOMAIN,
  PRIMARY_TRACKED_DOMAIN,
  SERVER_ONLY_REVENUE_EVENTS,
  buildFunnelSummary,
  classifyTrafficChannel,
  cleanAllowedDomains,
  computeCampaignKpis,
  diagnoseTrackingState,
  isTrackedDomain,
  mergeTouches,
  normalizeEmailForHash,
  normalizePhoneForHash,
  parseAttributionFromUrl,
  providerEventName,
  sanitizeEventMeta,
  sha256Hex,
} from "../lib/ad-tracking-rules";

describe("domain lock", () => {
  it("allows primary domain and blocks reviewgeniepro.app and unknown hosts", () => {
    expect(isTrackedDomain("reviewgeniepro.in")).toBe(true);
    expect(isTrackedDomain("https://reviewgeniepro.in/pricing?a=1")).toBe(true);
    expect(isTrackedDomain("reviewgeniepro.in:443")).toBe(true);
    expect(isTrackedDomain(EXCLUDED_LEGACY_DOMAIN)).toBe(false);
    expect(isTrackedDomain("evil.example")).toBe(false);
    expect(isTrackedDomain("")).toBe(false);
  });

  it("cleans allowed domain lists and strips invalid entries", () => {
    expect(
      cleanAllowedDomains([
        " https://ReviewGeniePro.in/path ",
        "reviewgeniepro.in",
        "localhost",
        "*.reviewgeniepro.in",
        "127.0.0.1",
        "bad",
        "campaigns.reviewgeniepro.in",
      ]),
    ).toEqual([PRIMARY_TRACKED_DOMAIN, "campaigns.reviewgeniepro.in"]);
  });
});

describe("attribution parsing & traffic classification", () => {
  it("detects paid click IDs and maps platform correctly", () => {
    const meta = parseAttributionFromUrl("?fbclid=IwAR123&utm_campaign=dental_launch", "/pricing", "", "2026-12-23T10:00:00.000Z");
    expect(meta.channel).toBe("paid");
    expect(meta.ad_platform).toBe("meta");
    expect(meta.click_id_type).toBe("fbclid");
    expect(meta.utm_campaign).toBe("dental_launch");

    expect(parseAttributionFromUrl("?gclid=GCLID1", "/").ad_platform).toBe("google_ads");
    expect(parseAttributionFromUrl("?gbraid=GB1", "/").ad_platform).toBe("google_ads");
    expect(parseAttributionFromUrl("?wbraid=WB1", "/").ad_platform).toBe("google_ads");
    expect(parseAttributionFromUrl("?ttclid=TT1", "/").ad_platform).toBe("tiktok");
    expect(parseAttributionFromUrl("?li_fat_id=LI1", "/").ad_platform).toBe("linkedin");
    expect(parseAttributionFromUrl("?msclkid=MS1", "/").ad_platform).toBe("microsoft");
    expect(parseAttributionFromUrl("?twclid=TW1", "/").ad_platform).toBe("x");
    expect(parseAttributionFromUrl("?sc_click_id=SC1", "/").ad_platform).toBe("snapchat");
  });

  it("does not misclassify non-paid utm_medium words like leads or downloads as paid", () => {
    expect(
      classifyTrafficChannel({
        clickId: "",
        utmSource: "newsletter",
        utmMedium: "leads",
        referrerHost: "",
      }).channel,
    ).toBe("referral");
    expect(
      classifyTrafficChannel({
        clickId: "",
        utmSource: "facebook",
        utmMedium: "cpc",
        referrerHost: "",
      }),
    ).toEqual({ channel: "paid", adPlatform: "meta" });
  });

  it("classifies organic search, direct, and self-referral traffic honestly", () => {
    expect(
      parseAttributionFromUrl("", "/", "https://www.google.com/search?q=rgp", "2026-12-23T10:00:00.000Z").channel,
    ).toBe("organic");
    expect(
      parseAttributionFromUrl("", "/", "https://reviewgeniepro.in/pricing", "2026-12-23T10:00:00.000Z").channel,
    ).toBe("direct");
    expect(parseAttributionFromUrl("", "/", "", "2026-12-23T10:00:00.000Z").channel).toBe("direct");
  });

  it("preserves first-touch within window, replaces after expiry, and keeps last-touch on direct return", () => {
    const first = parseAttributionFromUrl("?fbclid=F1&utm_campaign=c1", "/", "", "2026-12-01T00:00:00.000Z");
    const directReturn = parseAttributionFromUrl("", "/pricing", "", "2026-12-10T00:00:00.000Z");
    const merged = mergeTouches(first, first, directReturn, 30);
    expect(merged.first.click_id).toBe("F1");
    expect(merged.last.click_id).toBe("F1");

    const newPaid = parseAttributionFromUrl("?gclid=G2", "/pricing", "", "2026-12-15T00:00:00.000Z");
    const merged2 = mergeTouches(merged.first, merged.last, newPaid, 30);
    expect(merged2.first.click_id).toBe("F1");
    expect(merged2.last.click_id).toBe("G2");

    const afterExpiry = parseAttributionFromUrl("?ttclid=T3", "/", "", "2027-02-15T00:00:00.000Z");
    const merged3 = mergeTouches(merged2.first, merged2.last, afterExpiry, 30);
    expect(merged3.first.click_id).toBe("T3");
    expect(merged3.last.click_id).toBe("T3");
  });
});

describe("privacy, hashing & server-only revenue guardrails", () => {
  it("strips sensitive keys from metadata", () => {
    const cleaned = sanitizeEventMeta({
      plan: "pro",
      months: 12,
      password: "x",
      access_token: "y",
      clientSecret: "z",
      card_number: "4111",
      cvv: "123",
      pan: "ABCDE1234F",
      aadhaar: "123456789012",
      ok: true,
    });
    expect(cleaned).toEqual({ plan: "pro", months: 12, ok: true });
  });

  it("normalizes email/phone safely, skips .invalid mobile login emails, and hashes with SHA-256", async () => {
    expect(normalizeEmailForHash("  Hello@ReviewGeniePro.in ")).toBe("hello@reviewgeniepro.in");
    expect(normalizeEmailForHash("9876543210@mobile.reviewgeniepro.invalid")).toBe("");
    expect(normalizeEmailForHash("not-an-email")).toBe("");
    expect(normalizePhoneForHash("98765 43210")).toBe("919876543210");
    expect(normalizePhoneForHash("+1 (415) 555-0199")).toBe("14155550199");
    expect(normalizePhoneForHash("12345")).toBe("");
    const hash = await sha256Hex("hello@reviewgeniepro.in");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("locks revenue and subscription lifecycle events to server-only execution", () => {
    for (const ev of [
      "Purchase",
      "PaymentSuccess",
      "SubscriptionStarted",
      "SubscriptionRenewed",
      "PlanUpgrade",
      "SubscriptionCancelled",
      "TrialActivated",
      "TrialExpired",
      "ReferralConversion",
    ] as const) {
      expect(SERVER_ONLY_REVENUE_EVENTS.has(ev)).toBe(true);
    }
    expect(SERVER_ONLY_REVENUE_EVENTS.has("PageView")).toBe(false);
    expect(SERVER_ONLY_REVENUE_EVENTS.has("Lead")).toBe(false);
  });

  it("prefers custom provider event maps over defaults across all platforms", () => {
    expect(AD_PLATFORMS.length).toBe(9);
    expect(providerEventName("meta", "Purchase")).toBe("Purchase");
    expect(providerEventName("tiktok", "Purchase")).toBe("CompletePayment");
    expect(providerEventName("google_ga4", "Lead")).toBe("generate_lead");
    expect(providerEventName("meta", "Lead", { Lead: "CustomLead" })).toBe("CustomLead");
  });
});

describe("diagnostics, funnel math & campaign KPIs", () => {
  it("flags excluded legacy domain, missing primary domain, bad pixel IDs, missing secrets, and attribution loss", () => {
    const issues = diagnoseTrackingState({
      allowedDomains: [EXCLUDED_LEGACY_DOMAIN],
      trackingEnabled: true,
      integrations: [
        {
          platform: "meta",
          enabled: true,
          browserEnabled: true,
          serverEnabled: true,
          pixelId: "bad-id",
          conversionId: "",
          hasSecret: false,
          status: "configured",
          lastTestOk: false,
          lastTestError: "HTTP 401",
        },
        {
          platform: "google_ads",
          enabled: true,
          browserEnabled: true,
          serverEnabled: true,
          pixelId: "AW-123456789",
          conversionId: "AbCdEf",
          hasSecret: false,
          status: "configured",
          lastTestOk: null,
          lastTestError: null,
        },
      ],
      failedDeliveries24h: 2,
      duplicateEvents24h: 1,
      unattributedRevenuePaise: 80000,
      verifiedRevenuePaise: 100000,
    });
    const codes = issues.map((i) => i.code);
    expect(codes).toContain("excluded_domain_enabled");
    expect(codes).toContain("primary_domain_missing");
    expect(codes).toContain("invalid_pixel_format");
    expect(codes).toContain("missing_server_secret");
    expect(codes).toContain("api_test_failed");
    expect(codes).toContain("server_api_unsupported");
    expect(codes).toContain("failed_deliveries");
    expect(codes).toContain("duplicate_suppressed");
    expect(codes).toContain("attribution_loss");
  });

  it("excludes unverified Purchase rows from funnel revenue and separates paid vs unattributed", () => {
    const summary = buildFunnelSummary([
      { event_name: "PageView", platform_channel: "paid", ad_platform: "meta", utm_source: "fb", utm_campaign: "c1", value_paise: null, is_revenue_verified: false, source: "browser" },
      { event_name: "Lead", platform_channel: "paid", ad_platform: "meta", utm_source: "fb", utm_campaign: "c1", value_paise: null, is_revenue_verified: false, source: "browser" },
      { event_name: "CompleteRegistration", platform_channel: "paid", ad_platform: "meta", utm_source: "fb", utm_campaign: "c1", value_paise: null, is_revenue_verified: false, source: "server" },
      { event_name: "InitiateCheckout", platform_channel: "paid", ad_platform: "meta", utm_source: "fb", utm_campaign: "c1", value_paise: 100000, is_revenue_verified: false, source: "server" },
      { event_name: "Purchase", platform_channel: "paid", ad_platform: "meta", utm_source: "fb", utm_campaign: "c1", value_paise: 999999, is_revenue_verified: false, source: "browser" },
      { event_name: "Purchase", platform_channel: "paid", ad_platform: "meta", utm_source: "fb", utm_campaign: "c1", value_paise: 100000, is_revenue_verified: true, source: "webhook" },
      { event_name: "Purchase", platform_channel: "direct", ad_platform: "", utm_source: "", utm_campaign: "", value_paise: 50000, is_revenue_verified: true, source: "webhook" },
    ]);
    expect(summary.paidPurchases).toBe(2);
    expect(summary.verifiedRevenuePaise).toBe(150000);
    expect(summary.paidRevenuePaise).toBe(100000);
    expect(summary.unattributedRevenuePaise).toBe(50000);
    expect(summary.rates.visitorToLead).toBe(100);
  });

  it("computes campaign KPIs safely and returns null on zero denominators", () => {
    expect(
      computeCampaignKpis({
        impressions: 1000,
        clicks: 50,
        spendMinor: 25000,
        leads: 10,
        purchases: 2,
        revenueMinor: 100000,
      }),
    ).toEqual({
      ctr: 5,
      cpcMinor: 500,
      cpmMinor: 25000,
      cplMinor: 2500,
      cpaMinor: 12500,
      roas: 4,
    });
    expect(
      computeCampaignKpis({
        impressions: 0,
        clicks: 0,
        spendMinor: 0,
        leads: 0,
        purchases: 0,
        revenueMinor: 0,
      }),
    ).toEqual({
      ctr: null,
      cpcMinor: null,
      cpmMinor: null,
      cplMinor: null,
      cpaMinor: null,
      roas: null,
    });
  });
});
