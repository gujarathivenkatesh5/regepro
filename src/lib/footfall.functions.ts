// Server functions for ReviewGeniePro's Complete Loyalty, Retention, Proximity Marketing & Footfall Growth Engine.
// 100% wallet-independent: Apple/Google Wallet credentials are strictly optional delivery channels.
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { LOYALTY_KEYS } from "@/lib/loyalty-access";
import { asUntypedDb, type JsonValue } from "./untyped-db";
import { chunkIds } from "./chunk";
import { readAllPages } from "./complete-read";
import {
  computeActiveWalletCounts,
  type WalletCardRef,
  type WalletGiftRef,
  type WalletPhoneRef,
  type WalletStatusRef,
} from "./active-wallet-holders";
import { countryLocale } from "./world-locale";

function localHourInTimezone(now: Date, timeZone?: string | null): number {
  const tz = timeZone?.trim() || "UTC";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === "hour")?.value);
    if (Number.isFinite(hour)) return hour % 24;
  } catch {
    // Fall through to UTC when timezone identifier is invalid.
  }
  return now.getUTCHours();
}

async function getBusinessTimezone(db: ReturnType<typeof asUntypedDb>, businessId: string): Promise<string> {
  const { data, error } = await db
    .from<{ timezone?: string | null; country?: string | null }>("businesses")
    .select("timezone, country")
    .eq("id", businessId)
    .maybeSingle();
  if (error) console.error("[footfall] business timezone lookup failed", error.message);
  return data?.timezone?.trim() || countryLocale(data?.country).timezone;
}

export interface FootfallBranchRow {
  id: string;
  name: string;
  city: string | null;
  address: string | null;
  phone: string | null;
  opening_hours: JsonValue;
  latitude: number | null;
  longitude: number | null;
  geofence_m: number | null;
  is_active: boolean;
}

export interface BranchMarketingZoneRow {
  branch_id: string;
  business_id: string;
  proximity_enabled: boolean;
  radius_meters: number;
  welcome_title: string;
  welcome_message: string;
  loyalty_scope: "shared" | "branch_only";
  max_alerts_per_week: number;
}

export interface FootfallCampaignRow {
  id: string;
  business_id: string;
  template_key: string;
  name: string;
  objective: string;
  branch_id: string | null;
  segment_id: string | null;
  radius_meters: number | null;
  start_date: string | null;
  end_date: string | null;
  active_days: number[];
  active_start_hour: number;
  active_end_hour: number;
  offer_title: string;
  message_body: string;
  reward_summary: string;
  channels: string[];
  budget: number;
  freq_cap_days: number;
  status: "draft" | "active" | "paused" | "ended";
  estimated_reach: number;
  created_at: string;
}

export interface CustomerVisitRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  customer_id: string | null;
  customer_name: string;
  verification_method:
    "staff_scan" | "customer_qr" | "staff_assisted" | "appointment" | "pos_verified";
  campaign_id: string | null;
  purchase_amount: number | null;
  purchase_ref: string;
  loyalty_ref: string;
  notes: string;
  visited_at: string;
}

export interface CustomerSegmentRow {
  id: string;
  business_id: string;
  name: string;
  description: string;
  rules: Record<string, JsonValue>;
  created_at: string;
}

export interface OccasionCalendarRow {
  id: string;
  business_id: string;
  name: string;
  kind: "festival" | "birthday" | "anniversary" | "milestone" | "vip" | "custom";
  month: number;
  day: number;
  message_template: string;
  reward_offer: string;
  channels: string[];
  enabled: boolean;
}

export interface GeofenceEventRow {
  id: string;
  business_id: string;
  branch_id: string | null;
  customer_id: string | null;
  campaign_id: string | null;
  distance_meters: number;
  source: string;
  decision: string;
  occurred_at: string;
}

export interface LoyaltyNotificationLogRow {
  id: string;
  business_id: string;
  customer_id: string | null;
  campaign_id: string | null;
  channel: string;
  category: string;
  recipient: string;
  subject: string;
  body: string;
  status: string;
  provider_error: string | null;
  created_at: string;
}

export interface LoyaltyAutomationRuleRow {
  id: string;
  business_id: string;
  name: string;
  trigger_key: string;
  delay_minutes: number;
  inactive_days: number | null;
  action_type: string;
  action_payload: Record<string, JsonValue>;
  enabled: boolean;
  execution_count: number;
  last_run_at: string | null;
}

export interface FootfallCustomerRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  hasActiveWallet?: boolean;
  activeWalletCount?: number;
}

export interface CustomerConsentRow {
  id?: string;
  business_id?: string;
  customer_id: string;
  transactional_enabled?: boolean;
  promo_email: boolean;
  promo_sms?: boolean;
  promo_whatsapp?: boolean;
  promo_push?: boolean;
  location_permission?: boolean;
  proximity_marketing?: boolean;
  festival_messages?: boolean;
  birthday?: string | null;
  anniversary?: string | null;
  timezone?: string;
  opted_out_at: string | null;
}
import {
  buildFootfallRecommendations,
  DEFAULT_OCCASIONS,
  evaluateGeofenceEntry,
  hasValidCoords,
  haversineMeters,
  matchesSegment,
  renderTemplate,
  type SegmentRules,
} from "./footfall-rules";
import { isQuietHour } from "./stamppass-rules";
import { clampPremisesRadius } from "./premises-geofence";

interface PushSubscriptionRow {
  id: string;
  business_id: string;
  customer_id: string | null;
  endpoint: string;
  p256dh: string;
  auth: string;
  user_agent: string;
  active: boolean;
  last_used_at: string | null;
}

function smsConfigured(): boolean {
  return Boolean(process.env["SMS_PROVIDER_WEBHOOK_URL"]?.trim());
}

function whatsappConfigured(): boolean {
  return Boolean(
    process.env["WHATSAPP_ACCESS_TOKEN"]?.trim() &&
      process.env["WHATSAPP_PHONE_NUMBER_ID"]?.trim(),
  );
}

async function enqueueOrSendSms(payload: {
  to: string;
  text: string;
  businessId: string;
  campaignId?: string | null;
  customerId?: string | null;
  loyaltyLogId?: string | null;
}): Promise<{ ok: boolean; status: "queued" | "sent" | "failed"; error?: string }> {
  const webhookUrl = (process.env["SMS_PROVIDER_WEBHOOK_URL"] ?? "").trim();
  const apiKey = (process.env["SMS_PROVIDER_API_KEY"] ?? "").trim();
  if (!webhookUrl) {
    return {
      ok: false,
      status: "failed",
      error: "SMS provider not configured (set SMS_PROVIDER_WEBHOOK_URL).",
    };
  }
  try {
    const { enqueueJob, QUEUE_NAMES } = await import("../worker/queues");
    const jobId = await enqueueJob(QUEUE_NAMES.notifications, "sms", payload);
    if (jobId) return { ok: true, status: "queued" };
  } catch (err) {
    console.warn("[sms] queue fallback to direct send:", err instanceof Error ? err.message : err);
  }
  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      return { ok: false, status: "failed", error: `SMS send failed (${res.status})` };
    }
    return { ok: true, status: "sent" };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      error: err instanceof Error ? err.message.slice(0, 240) : "SMS delivery failed",
    };
  }
}

async function enqueueOrSendWhatsapp(payload: {
  to: string;
  text: string;
  businessId: string;
  campaignId?: string | null;
  customerId?: string | null;
  loyaltyLogId?: string | null;
}): Promise<{ ok: boolean; status: "queued" | "sent" | "failed"; error?: string }> {
  const token = (process.env["WHATSAPP_ACCESS_TOKEN"] ?? "").trim();
  const phoneId = (process.env["WHATSAPP_PHONE_NUMBER_ID"] ?? "").trim();
  if (!token || !phoneId) {
    return {
      ok: false,
      status: "failed",
      error:
        "WhatsApp Cloud API not configured (set WHATSAPP_ACCESS_TOKEN and WHATSAPP_PHONE_NUMBER_ID).",
    };
  }
  try {
    const { enqueueJob, QUEUE_NAMES } = await import("../worker/queues");
    const jobId = await enqueueJob(QUEUE_NAMES.notifications, "whatsapp", payload);
    if (jobId) return { ok: true, status: "queued" };
  } catch (err) {
    console.warn(
      "[whatsapp] queue fallback to direct send:",
      err instanceof Error ? err.message : err,
    );
  }
  try {
    const res = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to: payload.to,
          type: "text",
          text: { body: payload.text },
        }),
        signal: AbortSignal.timeout(20_000),
      },
    );
    if (!res.ok) {
      return {
        ok: false,
        status: "failed",
        error: `WhatsApp send failed (${res.status}): ${(await res.text()).slice(0, 180)}`,
      };
    }
    return { ok: true, status: "sent" };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      error: err instanceof Error ? err.message.slice(0, 240) : "WhatsApp delivery failed",
    };
  }
}

const uuid = z.string().uuid();
const bizId = z.string().min(1).max(40);

async function requireBusinessManager(
  supabase: SupabaseClient<Database>,
  businessId: string,
  perm: string = "loyalty.manage",
  knownUserId?: string,
) {
  const isWrite = perm !== "loyalty.view";
  const userId = knownUserId || (await supabase.auth.getUser()).data.user?.id || "";
  const [canBiz, isAdmin, hasPerm, hasManage, viewAs] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    perm === "loyalty.view"
      ? supabase.rpc("has_any_business_permission", {
          _business_id: businessId,
          _permissions: [...LOYALTY_KEYS],
        })
      : supabase.rpc("has_business_permission", { _business_id: businessId, _permission: perm }),
    perm !== "loyalty.manage" && perm !== "loyalty.view"
      ? supabase.rpc("has_business_permission", {
          _business_id: businessId,
          _permission: "loyalty.manage",
        })
      : Promise.resolve({ data: false }),
    isWrite
      ? supabase.rpc("view_as_active_for", { _business_id: businessId })
      : Promise.resolve({ data: false, error: null }),
  ]);
  if (isWrite && viewAs.error) throw new Error(`Couldn't verify View-As status: ${viewAs.error.message}`);
  if (isWrite && viewAs.data === true && isAdmin.data !== true) {
    throw new Error("Exit View-As before making changes.");
  }
  if (
    canBiz.data === true ||
    isAdmin.data === true ||
    hasPerm.data === true ||
    hasManage.data === true
  ) {
    return userId;
  }
  throw new Error("You don't have permission to manage loyalty growth for this business.");
}

async function dbAdmin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return asUntypedDb(supabaseAdmin);
}

export const getFootfallWorkspace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.view", context.userId);
    const { loadBusinessSetupPremises } = await import("./premises-geofence.server");
    const db = await dbAdmin();
    const now = Date.now();
    const d7 = new Date(now - 7 * 86_400_000).toISOString();
    const d14 = new Date(now - 14 * 86_400_000).toISOString();

    const premisesPromise = loadBusinessSetupPremises(data.businessId);

    const [
      branchesRes,
      zonesRes,
      campaignsRes,
      visits,
      segmentsRes,
      occasionsRes,
      geoRes,
      notifRes,
      rulesRes,
      customers,
      consents,
      gifts,
      autoRes,
      pushSubsRes,
      wCardsRes,
      wPacksRes,
      wVchRes,
      wAccRes,
      wSpinRes,
      wChalRes,
    ] = await Promise.all([
      db
        .from<FootfallBranchRow>("branches")
        .select(
          "id, name, city, address, phone, opening_hours, latitude, longitude, geofence_m, is_active",
        )
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .order("position"),
      db
        .from<BranchMarketingZoneRow>("branch_marketing_zones")
        .select("*")
        .eq("business_id", data.businessId),
      db
        .from<FootfallCampaignRow>("footfall_campaigns")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(100),
      readAllPages<CustomerVisitRow>((from, to) =>
        db
          .from<CustomerVisitRow>("customer_visits")
          .select("*")
          .eq("business_id", data.businessId)
          .order("visited_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
      db
        .from<CustomerSegmentRow>("customer_segments")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(50),
      db
        .from<OccasionCalendarRow>("occasion_calendar")
        .select("*")
        .eq("business_id", data.businessId)
        .order("month")
        .order("day")
        .limit(100),
      db
        .from<GeofenceEventRow>("geofence_events")
        .select("*")
        .eq("business_id", data.businessId)
        .order("occurred_at", { ascending: false })
        .limit(60),
      db
        .from<LoyaltyNotificationLogRow>("loyalty_notification_log")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(80),
      db
        .from<LoyaltyAutomationRuleRow>("loyalty_automation_rules")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(80),
      readAllPages<FootfallCustomerRow>((from, to) =>
        db
          .from<FootfallCustomerRow>("customers")
          .select("id, name, phone, email")
          .eq("business_id", data.businessId)
          .order("name")
          .order("id")
          .range(from, to),
      ),
      readAllPages<CustomerConsentRow>((from, to) =>
        db
          .from<CustomerConsentRow>("customer_consents")
          .select("*")
          .eq("business_id", data.businessId)
          .order("customer_id")
          .range(from, to),
      ),
      readAllPages<WalletGiftRef & { id: string }>((from, to) =>
        db
          .from<WalletGiftRef & { id: string }>("loyalty_gifts")
          .select("id, card_code, redeemed_at, expires_at")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
      db
        .from<{ quiet_start_hour: number; quiet_end_hour: number; weekly_message_limit: number }>(
          "loyalty_automation_settings",
        )
        .select("quiet_start_hour, quiet_end_hour, weekly_message_limit")
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<{ id: string; customer_id: string | null }>("push_subscriptions")
        .select("id, customer_id")
        .eq("business_id", data.businessId)
        .eq("active", true)
        .limit(500),
      readAllPages<WalletCardRef>((from, to) =>
        db
          .from<WalletCardRef>("loyalty_cards")
          .select("code, customer_id, phone_key, frozen_at")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
      readAllPages<WalletStatusRef>((from, to) =>
        db
          .from<WalletStatusRef>("loyalty_visit_packs")
          .select("code, customer_id, phone_key, status, frozen_at, expires_at")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
      readAllPages<WalletStatusRef>((from, to) =>
        db
          .from<WalletStatusRef>("customer_vouchers")
          .select("code, customer_id, phone_key, status, frozen_at, expires_at")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
      readAllPages<WalletStatusRef>((from, to) =>
        db
          .from<WalletStatusRef>("loyalty_accounts")
          .select("code, customer_id, status, frozen_at, expires_at")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
      readAllPages<WalletPhoneRef>((from, to) =>
        db
          .from<WalletPhoneRef>("loyalty_spin_cards")
          .select("code, phone_key, frozen")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
      readAllPages<WalletPhoneRef>((from, to) =>
        db
          .from<WalletPhoneRef>("loyalty_challenge_cards")
          .select("code, phone_key, frozen")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
    ]);

    const firstErr = [
      branchesRes.error,
      zonesRes.error,
      campaignsRes.error,
      segmentsRes.error,
      occasionsRes.error,
      geoRes.error,
      notifRes.error,
      rulesRes.error,
      autoRes.error,
      pushSubsRes.error,
    ].find(Boolean);
    if (firstErr) {
      throw new Error(`Couldn't load loyalty workspace: ${firstErr.message}`);
    }

    const {
      customersWithWallet,
      activeWalletCustomerIds,
      activeWalletHolderCount,
      orphanedContactCount,
    } = computeActiveWalletCounts({
      customers,
      cards: wCardsRes,
      packs: wPacksRes,
      vouchers: wVchRes,
      accounts: wAccRes,
      spinCards: wSpinRes,
      challengeCards: wChalRes,
      gifts,
    });

    const campaigns = campaignsRes.data ?? [];
    const branches = branchesRes.data ?? [];

    const visitsLast7d = visits.filter((v) => v.visited_at >= d7).length;
    const visitsPrev7d = visits.filter((v) => v.visited_at >= d14 && v.visited_at < d7).length;
    const attributedVisits = visits.filter((v) => !!v.campaign_id).length;
    const verifiedRevenue = visits.reduce(
      (s, v) => s + (v.purchase_amount ? Number(v.purchase_amount) : 0),
      0,
    );
    const activeCampaigns = campaigns.filter((c) => c.status === "active").length;

    const lastVisitByCustomer = new Map<string, string>();
    for (const v of visits) {
      if (v.customer_id && !lastVisitByCustomer.has(v.customer_id))
        lastVisitByCustomer.set(v.customer_id, v.visited_at);
    }
    const cutoff30 = new Date(now - 30 * 86_400_000).toISOString();
    const inactive30d = customers.filter((c) => {
      const lv = lastVisitByCustomer.get(c.id);
      return !lv || lv < cutoff30;
    }).length;

    const branchStats = branches.map((b) => {
      const bv = visits.filter((v) => v.branch_id === b.id);
      const uniqueCust = new Set(bv.map((v) => v.customer_id || v.customer_name).filter(Boolean))
        .size;
      const rev = bv.reduce((s, v) => s + (v.purchase_amount ? Number(v.purchase_amount) : 0), 0);
      return {
        branchId: b.id,
        name: b.name,
        city: b.city,
        verifiedVisits: bv.length,
        attributedVisits: bv.filter((v) => !!v.campaign_id).length,
        uniqueCustomers: uniqueCust,
        verifiedRevenue: rev,
      };
    });

    const today = new Date();
    const upcomingBirthdays7d = consents.filter((c) => {
      if (!c.birthday || (!c.promo_email && !c.promo_sms && !c.promo_whatsapp && !c.promo_push))
        return false;
      const [, m, d] = String(c.birthday).split("-").map(Number);
      if (!m || !d) return false;
      const nextBday = new Date(today.getFullYear(), m - 1, d);
      const diff =
        (nextBday.getTime() -
          new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) /
        86_400_000;
      return diff >= 0 && diff <= 7;
    }).length;

    const recommendations = buildFootfallRecommendations({
      totalMembers: customers.length,
      inactive30d,
      visitsLast7d,
      visitsPrev7d,
      rewardsIssued: gifts.length + wVchRes.length,
      rewardsRedeemed:
        gifts.filter((g) => !!g.redeemed_at).length +
        wVchRes.filter((v) => v.status === "redeemed").length,
      upcomingBirthdays7d,
      activeCampaigns,
    });

    const [{ emailConfigured, activeEmailProvider }, { webPushConfigured }, { walletSecretStatus }] =
      await Promise.all([
        import("./email.server"),
        import("./web-push.server"),
        import("./wallet-config.server"),
      ]);
    const walletStatus = walletSecretStatus();
    const appleReady =
      walletStatus.apple.APPLE_WALLET_PASS_TYPE_ID && walletStatus.apple.APPLE_WALLET_P12_BASE64;
    const googleReady =
      walletStatus.google.GOOGLE_WALLET_ISSUER_ID &&
      walletStatus.google.GOOGLE_WALLET_SERVICE_ACCOUNT;
    const pushReady = webPushConfigured();
    const smsReady = smsConfigured();
    const whatsappReady = whatsappConfigured();

    const pushSubs = pushSubsRes.data ?? [];
    const activePushSubscriptions = pushSubs.length;
    const linkedCustomerSubs = pushSubs.filter((s) => Boolean(s.customer_id)).length;
    const ownerDeviceSubs = activePushSubscriptions - linkedCustomerSubs;
    const consentedPushCustomers = consents.filter(
      (c) => c.promo_push && !c.opted_out_at && activeWalletCustomerIds.has(c.customer_id),
    ).length;
    const premises = await premisesPromise;
    return {
      premises,
      branches,
      zones: zonesRes.data ?? [],
      campaigns,
      visits,
      segments: segmentsRes.data ?? [],
      occasions: occasionsRes.data ?? [],
      geofenceEvents: geoRes.data ?? [],
      notifications: notifRes.data ?? [],
      automationRules: rulesRes.data ?? [],
      customers: customersWithWallet,
      consents,
      branchStats,
      recommendations,
      webPush: {
        configured: pushReady,
        activeSubscriptions: activePushSubscriptions,
        linkedCustomerSubs,
        ownerDeviceSubs,
        consentedPushCustomers,
      },
      metrics: {
        totalMembers: activeWalletHolderCount,
        activeWalletHolders: activeWalletHolderCount,
        orphanedContacts: orphanedContactCount,
        totalCrmContacts: customers.length,
        verifiedVisits: visits.length,
        attributedVisits,
        visitsLast7d,
        visitsPrev7d,
        inactive30d,
        verifiedRevenue,
        activeCampaigns,
        optedInCount: consents.filter(
          (c) => c.promo_email || c.promo_sms || c.promo_whatsapp || c.promo_push,
        ).length,
        proximityOptedInCount: consents.filter(
          (c) => c.location_permission && c.proximity_marketing,
        ).length,
        quietHours: `${autoRes.data?.quiet_start_hour ?? 21}:00–${autoRes.data?.quiet_end_hour ?? 8}:00`,
      },
      channels: {
        in_app: { configured: true, status: "operational" },
        email: {
          configured: emailConfigured(),
          status: emailConfigured() ? "operational" : "not_configured",
          provider: activeEmailProvider(),
        },
        web_push: {
          configured: pushReady,
          status: pushReady ? "operational" : "not_configured",
        },
        sms: {
          configured: smsReady,
          status: smsReady ? "operational" : "not_configured",
        },
        whatsapp: {
          configured: whatsappReady,
          status: whatsappReady ? "operational" : "not_configured",
        },
        apple_wallet: {
          configured: appleReady,
          status: appleReady ? "configured" : "not_configured",
        },
        google_wallet: {
          configured: googleReady,
          status: googleReady ? "configured" : "not_configured",
        },
      },
    };
  });

export const createQuickBranch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        name: z.string().trim().min(1).max(120),
        city: z.string().trim().max(80).optional(),
        address: z.string().trim().max(240).optional(),
        proximityEnabled: z.boolean().default(true),
        radiusMeters: z.number().int().min(50).max(50000).default(500),
        welcomeTitle: z.string().trim().min(1).max(120).default("Welcome! You are nearby"),
        welcomeMessage: z
          .string()
          .trim()
          .min(1)
          .max(300)
          .default("Visit us today and enjoy your loyalty benefits."),
        loyaltyScope: z.enum(["shared", "branch_only"]).default("shared"),
        maxAlertsPerWeek: z.number().int().min(1).max(7).default(2),
        latitude: z.number().min(-90).max(90).nullable().optional(),
        longitude: z.number().min(-180).max(180).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const hasLat = data.latitude !== undefined && data.latitude !== null;
    const hasLng = data.longitude !== undefined && data.longitude !== null;
    if (hasLat !== hasLng) {
      throw new Error("Provide both latitude and longitude together.");
    }
    const existing = await db
      .from<{ id: string }>("branches")
      .select("id")
      .eq("business_id", data.businessId)
      .is("deleted_at", null)
      .limit(1);
    const isFirst = (existing.data ?? []).length === 0;
    const { data: inserted, error: insertErr } = await db
      .from<{ id: string }>("branches")
      .insert({
        business_id: data.businessId,
        name: data.name,
        display_name: data.name,
        city: data.city ?? "",
        address: data.address ?? "",
        latitude: hasLat ? data.latitude! : null,
        longitude: hasLng ? data.longitude! : null,
        geofence_m: data.radiusMeters,
        is_active: true,
        is_default: isFirst,
        collect_reviews: true,
        show_on_review_page: true,
        position: 0,
      })
      .select("id")
      .single();
    if (insertErr || !inserted?.id) {
      throw new Error(`Could not create branch: ${insertErr?.message ?? "unknown error"}`);
    }
    const { error: zoneErr } = await db.from("branch_marketing_zones").upsert({
      branch_id: inserted.id,
      business_id: data.businessId,
      proximity_enabled: data.proximityEnabled,
      radius_meters: data.radiusMeters,
      welcome_title: data.welcomeTitle,
      welcome_message: data.welcomeMessage,
      loyalty_scope: data.loyaltyScope,
      max_alerts_per_week: data.maxAlertsPerWeek,
    });
    if (zoneErr) throw new Error(`Branch created, but zone save failed: ${zoneErr.message}`);
    return { ok: true, branchId: inserted.id };
  });

export const saveBranchZone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid,
        proximityEnabled: z.boolean(),
        radiusMeters: z.number().int().min(50).max(50000),
        welcomeTitle: z.string().trim().min(1).max(120),
        welcomeMessage: z.string().trim().min(1).max(300),
        loyaltyScope: z.enum(["shared", "branch_only"]),
        maxAlertsPerWeek: z.number().int().min(1).max(7),
        latitude: z.number().min(-90).max(90).nullable().optional(),
        longitude: z.number().min(-180).max(180).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const hasLat = data.latitude !== undefined && data.latitude !== null;
    const hasLng = data.longitude !== undefined && data.longitude !== null;
    if ((data.latitude !== undefined || data.longitude !== undefined) && hasLat !== hasLng) {
      throw new Error("Provide both latitude and longitude together.");
    }
    const branchPatch: Record<string, unknown> = { geofence_m: data.radiusMeters };
    if (hasLat && hasLng) {
      branchPatch["latitude"] = data.latitude!;
      branchPatch["longitude"] = data.longitude!;
    }
    const { data: updatedBranch, error: branchErr } = await db
      .from<FootfallBranchRow>("branches")
      .update(branchPatch)
      .eq("id", data.branchId)
      .eq("business_id", data.businessId)
      .is("deleted_at", null)
      .is("archived_at", null)
      .select("id")
      .maybeSingle();
    if (branchErr) {
      throw new Error(`Could not save branch location: ${branchErr.message}`);
    }
    if (!updatedBranch) {
      throw new Error("Branch not found for this business.");
    }
    const { error } = await db.from("branch_marketing_zones").upsert({
      branch_id: data.branchId,
      business_id: data.businessId,
      proximity_enabled: data.proximityEnabled,
      radius_meters: data.radiusMeters,
      welcome_title: data.welcomeTitle,
      welcome_message: data.welcomeMessage,
      loyalty_scope: data.loyaltyScope,
      max_alerts_per_week: data.maxAlertsPerWeek,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveFootfallCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        templateKey: z.string().max(60).default("custom"),
        name: z.string().trim().min(1).max(120),
        objective: z.string().max(40).default("footfall"),
        branchId: uuid.nullable().default(null),
        segmentId: uuid.nullable().default(null),
        radiusMeters: z.number().int().min(50).max(50000).nullable().default(500),
        offerTitle: z.string().trim().max(120).default(""),
        messageBody: z.string().trim().max(500).default(""),
        rewardSummary: z.string().trim().max(120).default(""),
        channels: z
          .array(z.enum(["in_app", "email", "web_push", "sms", "whatsapp"]))
          .min(1)
          .default(["in_app"]),
        budget: z.number().min(0).max(10_000_000).default(0),
        freqCapDays: z.number().int().min(1).max(365).default(7),
        status: z.enum(["draft", "active", "paused", "ended"]).default("active"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBusinessManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    if (data.branchId) {
      const { data: br, error: brErr } = await db
        .from("branches")
        .select("id")
        .eq("id", data.branchId)
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (brErr) throw new Error(brErr.message);
      if (!br) throw new Error("Branch not found for this business.");
    }
    if (data.segmentId) {
      const { data: sg, error: sgErr } = await db
        .from("customer_segments")
        .select("id")
        .eq("id", data.segmentId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (sgErr) throw new Error(sgErr.message);
      if (!sg) throw new Error("Segment not found for this business.");
    }
    const { data: row, error } = await db
      .from<FootfallCampaignRow>("footfall_campaigns")
      .insert({
        business_id: data.businessId,
        template_key: data.templateKey,
        name: data.name,
        objective: data.objective,
        branch_id: data.branchId,
        segment_id: data.segmentId,
        radius_meters: data.radiusMeters,
        offer_title: data.offerTitle,
        message_body: data.messageBody,
        reward_summary: data.rewardSummary,
        channels: data.channels,
        budget: data.budget,
        freq_cap_days: data.freqCapDays,
        status: data.status,
        created_by: userId,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const updateFootfallCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid,
        templateKey: z.string().max(60).optional(),
        name: z.string().trim().min(1).max(120),
        branchId: uuid.nullable().default(null),
        segmentId: uuid.nullable().default(null),
        radiusMeters: z.number().int().min(50).max(50000).nullable().default(500),
        offerTitle: z.string().trim().max(120).default(""),
        messageBody: z.string().trim().max(500).default(""),
        channels: z
          .array(z.enum(["in_app", "email", "web_push", "sms", "whatsapp"]))
          .min(1)
          .default(["in_app"]),
        freqCapDays: z.number().int().min(1).max(365).optional(),
        status: z.enum(["draft", "active", "paused", "ended"]).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    if (data.branchId) {
      const { data: br, error: brErr } = await db
        .from("branches")
        .select("id")
        .eq("id", data.branchId)
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (brErr) throw new Error(brErr.message);
      if (!br) throw new Error("Branch not found for this business.");
    }
    if (data.segmentId) {
      const { data: sg, error: sgErr } = await db
        .from("customer_segments")
        .select("id")
        .eq("id", data.segmentId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (sgErr) throw new Error(sgErr.message);
      if (!sg) throw new Error("Segment not found for this business.");
    }
    const { data: row, error } = await db
      .from<FootfallCampaignRow>("footfall_campaigns")
      .update({
        ...(data.templateKey !== undefined ? { template_key: data.templateKey } : {}),
        name: data.name,
        branch_id: data.branchId,
        segment_id: data.segmentId,
        radius_meters: data.radiusMeters,
        offer_title: data.offerTitle,
        message_body: data.messageBody,
        channels: data.channels,
        ...(data.freqCapDays !== undefined ? { freq_cap_days: data.freqCapDays } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("business_id", data.businessId)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const deleteFootfallCampaign = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        ids: z.array(uuid).min(1).max(100),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    for (const chunk of chunkIds(data.ids, 40)) {
      const { error } = await db
        .from("footfall_campaigns")
        .delete()
        .eq("business_id", data.businessId)
        .in("id", chunk);
      if (error) throw new Error(error.message);
    }
    return { ok: true, deleted: data.ids.length };
  });

export const updateFootfallCampaignStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        id: uuid,
        status: z.enum(["draft", "active", "paused", "ended"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("footfall_campaigns")
      .update({ status: data.status, updated_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const recordVerifiedVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid.nullable().default(null),
        customerId: uuid.nullable().default(null),
        customerName: z.string().trim().max(80).default(""),
        verificationMethod: z.enum([
          "staff_scan",
          "customer_qr",
          "staff_assisted",
          "appointment",
          "pos_verified",
        ]),
        campaignId: uuid.nullable().default(null),
        purchaseAmount: z.number().min(0).max(10_000_000).nullable().default(null),
        notes: z.string().trim().max(300).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBusinessManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    if (data.branchId) {
      const { data: br, error: brErr } = await db
        .from("branches")
        .select("id")
        .eq("id", data.branchId)
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (brErr) throw new Error(brErr.message);
      if (!br) throw new Error("Branch not found for this business.");
    }
    if (data.campaignId) {
      const { data: cp, error: cpErr } = await db
        .from("footfall_campaigns")
        .select("id")
        .eq("id", data.campaignId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (cpErr) throw new Error(cpErr.message);
      if (!cp) throw new Error("Campaign not found for this business.");
    }
    let cname = data.customerName;
    if (data.customerId) {
      const c = await db
        .from<FootfallCustomerRow>("customers")
        .select("name")
        .eq("id", data.customerId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (c.error) throw new Error(c.error.message);
      if (!c.data) throw new Error("Customer not found for this business.");
      if (!cname) cname = String(c.data.name ?? "");
    }
    const { data: row, error } = await db
      .from<CustomerVisitRow>("customer_visits")
      .insert({
        business_id: data.businessId,
        branch_id: data.branchId,
        customer_id: data.customerId,
        customer_name: cname || "Guest",
        verification_method: data.verificationMethod,
        campaign_id: data.campaignId,
        staff_id: userId,
        purchase_amount: data.purchaseAmount,
        notes: data.notes,
        idempotency_key: `visit:${crypto.randomUUID()}`,
      })
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return row;
  });

export const evaluateGeofenceTest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid,
        customerId: uuid.nullable().default(null),
        campaignId: uuid.nullable().default(null),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        source: z
          .enum(["web_foreground", "android_native", "ios_native", "manual_test"])
          .default("manual_test"),
        sendIfEligible: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBusinessManager(context.supabase, data.businessId);
    const { loadBusinessSetupPremises } = await import("./premises-geofence.server");
    const db = await dbAdmin();
    const [premises, branchRes, zoneRes, campRes, consentRes, autoRes] = await Promise.all([
      loadBusinessSetupPremises(data.businessId),
      db
        .from<FootfallBranchRow>("branches")
        .select("id, name, geofence_m")
        .eq("id", data.branchId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<BranchMarketingZoneRow>("branch_marketing_zones")
        .select("*")
        .eq("branch_id", data.branchId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      data.campaignId
        ? db
            .from<FootfallCampaignRow>("footfall_campaigns")
            .select("*")
            .eq("id", data.campaignId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      data.customerId
        ? db
            .from<CustomerConsentRow>("customer_consents")
            .select("*")
            .eq("customer_id", data.customerId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      db
        .from<{ quiet_start_hour: number; quiet_end_hour: number; weekly_message_limit: number }>(
          "loyalty_automation_settings",
        )
        .select("quiet_start_hour, quiet_end_hour")
        .eq("business_id", data.businessId)
        .maybeSingle(),
    ]);
    if (branchRes.error) throw new Error(`Could not load branch location: ${branchRes.error.message}`);
    if (zoneRes.error) throw new Error(`Could not load geofence zone: ${zoneRes.error.message}`);
    if ("error" in campRes && campRes.error) throw new Error(`Could not load campaign: ${campRes.error.message}`);
    if ("error" in consentRes && consentRes.error) throw new Error(`Could not verify customer consent: ${consentRes.error.message}`);
    if (autoRes.error) throw new Error(`Could not load automation settings: ${autoRes.error.message}`);
    const branch = branchRes.data;
    if (!branch) throw new Error("Branch not found.");
    if (!premises.configured || !hasValidCoords(premises.latitude, premises.longitude)) {
      throw new Error(
        "Business Setup location premises coordinates are not pinned yet. Set your premises pin in Business Setup before running geofence checks.",
      );
    }
    const bLat = Number(premises.latitude);
    const bLng = Number(premises.longitude);
    const distance = haversineMeters(bLat, bLng, data.lat, data.lng);
    const zoneRadius = Number(zoneRes.data?.radius_meters ?? premises.radiusMeters);
    const radius = clampPremisesRadius(Math.min(zoneRadius, premises.radiusMeters));
    const bizTz = await getBusinessTimezone(db, data.businessId);
    const quiet = isQuietHour(
      localHourInTimezone(new Date(), consentRes.data?.timezone ?? bizTz),
      Number(autoRes.data?.quiet_start_hour ?? 21),
      Number(autoRes.data?.quiet_end_hour ?? 8),
    );
    const nowMs = Date.now();
    const weekAgo = new Date(nowMs - 7 * 86_400_000).toISOString();
    const sixHoursAgo = new Date(nowMs - 6 * 3_600_000).toISOString();

    const [recentRes, dupRes] = data.customerId
      ? await Promise.all([
          db
            .from("geofence_events")
            .select("id", { count: "exact", head: true })
            .eq("business_id", data.businessId)
            .eq("customer_id", data.customerId)
            .eq("decision", "eligible")
            .gte("occurred_at", weekAgo),
          db
            .from("geofence_events")
            .select("id", { count: "exact", head: true })
            .eq("business_id", data.businessId)
            .eq("branch_id", data.branchId)
            .eq("customer_id", data.customerId)
            .eq("decision", "eligible")
            .gte("occurred_at", sixHoursAgo),
        ])
      : [{ count: 0 }, { count: 0 }];
    if ("error" in recentRes && recentRes.error) {
      throw new Error(`Could not check frequency cap: ${recentRes.error.message}`);
    }
    if ("error" in dupRes && dupRes.error) {
      throw new Error(`Could not check duplicate alerts: ${dupRes.error.message}`);
    }

    const recentAlerts = recentRes.count ?? 0;
    const isDuplicate = (dupRes.count ?? 0) > 0;

    const decision = evaluateGeofenceEntry({
      proximityEnabled: Boolean(zoneRes.data?.proximity_enabled),
      campaignActive: !campRes.data || campRes.data.status === "active",
      distanceMeters: distance,
      radiusMeters: radius,
      locationPermission: Boolean(consentRes.data?.location_permission),
      proximityConsent: Boolean(consentRes.data?.proximity_marketing),
      isQuietHour: quiet,
      isDuplicate,
      alertsSentLast7Days: recentAlerts,
      maxAlertsPerWeek: Number(zoneRes.data?.max_alerts_per_week ?? 2),
    });

    const { error: geoInsertErr } = await db.from("geofence_events").insert({
      business_id: data.businessId,
      branch_id: data.branchId,
      customer_id: data.customerId,
      campaign_id: data.campaignId,
      distance_meters: distance,
      source: data.source,
      decision,
      dedup_key: `geo:${data.branchId}:${data.customerId ?? "anon"}:${crypto.randomUUID()}`,
    });
    if (geoInsertErr) {
      console.error("[footfall] geofence_events insert failed:", geoInsertErr.message);
    }

    let alertDispatched: { channel: string; status: string } | null = null;
    if (
      data.sendIfEligible &&
      decision === "eligible" &&
      data.customerId &&
      consentRes.data &&
      !consentRes.data.opted_out_at
    ) {
      const custRes = await db
        .from<FootfallCustomerRow>("customers")
        .select("id, name, phone, email")
        .eq("id", data.customerId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (custRes.error) {
        console.error("[evaluateGeofenceTest] customer lookup failed", custRes.error.message);
      }
      const customer = custRes.data;
      const title =
        campRes.data?.offer_title || zoneRes.data?.welcome_title || "Welcome! You are nearby";
      const body =
        campRes.data?.message_body ||
        zoneRes.data?.welcome_message ||
        "Visit us today and enjoy your loyalty benefits.";
      const con = consentRes.data;

      if (customer && con.promo_push) {
        const [{ sendWebPushNotification, webPushConfigured }, subsRes] = await Promise.all([
          import("./web-push.server"),
          db
            .from<PushSubscriptionRow>("push_subscriptions")
            .select("*")
            .eq("business_id", data.businessId)
            .eq("customer_id", customer.id)
            .eq("active", true),
        ]);
        if (subsRes.error) {
          console.error("[evaluateGeofenceTest] push_subscriptions lookup failed", subsRes.error.message);
        }
        const subs = subsRes.data ?? [];
        if (webPushConfigured() && subs.length > 0) {
          let pushed = false;
          for (const sub of subs) {
            const res = await sendWebPushNotification(sub, { title, body });
            if (res.gone) {
              await db.from("push_subscriptions").update({ active: false }).eq("id", sub.id);
            } else if (res.ok) {
              pushed = true;
              await db
                .from("push_subscriptions")
                .update({ last_used_at: new Date().toISOString() })
                .eq("id", sub.id);
            }
          }
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: customer.id,
            campaign_id: data.campaignId,
            channel: "web_push",
            category: "promotional",
            recipient: customer.name,
            subject: title,
            body,
            status: pushed ? "sent" : "failed",
            provider_error: pushed ? null : "Web Push delivery failed",
          });
          if (pushed) {
            alertDispatched = { channel: "web_push", status: "sent" };
          }
        }
      }

      if (!alertDispatched && customer && con.promo_email && customer.email) {
        const { enqueueEmail, emailConfigured } = await import("./email.server");
        const { renderBrandedEmailHtml } = await import("./email-layout");
        if (emailConfigured()) {
          try {
            const r = await enqueueEmail({
              to: customer.email,
              subject: title,
              text: body,
              html: renderBrandedEmailHtml({
                heading: title,
                body,
                badge: "Nearby Offer",
                whiteLabel: true,
              }),
              template: "geofence_alert",
              createdBy: userId,
            });
            const status = r.queued ? "queued" : "sent";
            await db.from("loyalty_notification_log").insert({
              business_id: data.businessId,
              customer_id: customer.id,
              campaign_id: data.campaignId,
              channel: "email",
              category: "promotional",
              recipient: customer.email,
              subject: title,
              body,
              status,
            });
            alertDispatched = { channel: "email", status };
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            await db.from("loyalty_notification_log").insert({
              business_id: data.businessId,
              customer_id: customer.id,
              campaign_id: data.campaignId,
              channel: "email",
              category: "promotional",
              recipient: customer.email,
              subject: title,
              body,
              status: "failed",
              provider_error: msg.slice(0, 300),
            });
            alertDispatched = { channel: "email", status: "failed" };
          }
        }
      }

      if (!alertDispatched && customer && con.promo_whatsapp && customer.phone && whatsappConfigured()) {
        const r = await enqueueOrSendWhatsapp({
          to: customer.phone,
          text: body,
          businessId: data.businessId,
          campaignId: data.campaignId,
          customerId: customer.id,
        });
        await db.from("loyalty_notification_log").insert({
          business_id: data.businessId,
          customer_id: customer.id,
          campaign_id: data.campaignId,
          channel: "whatsapp",
          category: "promotional",
          recipient: customer.phone,
          subject: title,
          body,
          status: r.status,
          provider_error: r.error ?? null,
        });
        alertDispatched = { channel: "whatsapp", status: r.status };
      }

      if (!alertDispatched && customer && con.promo_sms && customer.phone && smsConfigured()) {
        const r = await enqueueOrSendSms({
          to: customer.phone,
          text: body,
          businessId: data.businessId,
          campaignId: data.campaignId,
          customerId: customer.id,
        });
        await db.from("loyalty_notification_log").insert({
          business_id: data.businessId,
          customer_id: customer.id,
          campaign_id: data.campaignId,
          channel: "sms",
          category: "promotional",
          recipient: customer.phone,
          subject: title,
          body,
          status: r.status,
          provider_error: r.error ?? null,
        });
        alertDispatched = { channel: "sms", status: r.status };
      }
    }

    return { distanceMeters: distance, radiusMeters: radius, decision, isDuplicate, alertDispatched };
  });

export const getVapidPublicKey = createServerFn({ method: "POST" }).handler(async () => {
  const { getVapidPublicKeyValue, webPushConfigured } = await import("./web-push.server");
  return {
    configured: webPushConfigured(),
    publicKey: getVapidPublicKeyValue(),
  };
});

export const savePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        customerId: uuid.nullable().optional(),
        endpoint: z
          .string()
          .trim()
          .url()
          .max(2048)
          .refine(
            (u) => u.startsWith("https://") || u.startsWith("http://localhost"),
            "Push endpoint must use HTTPS.",
          ),
        p256dh: z.string().trim().min(10).max(512),
        auth: z.string().trim().min(6).max(256),
        userAgent: z.string().trim().max(400).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const bizRes = await db
      .from<{ id: string }>("businesses")
      .select("id")
      .eq("id", data.businessId)
      .maybeSingle();
    if (!bizRes.data) throw new Error("Business not found.");

    if (data.customerId) {
      const custRes = await db
        .from<{ id: string }>("customers")
        .select("id")
        .eq("id", data.customerId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (!custRes.data) throw new Error("Customer not found for this business.");
    }

    const existingRes = await db
      .from<{ id: string; business_id: string; customer_id: string | null }>("push_subscriptions")
      .select("id, business_id, customer_id")
      .eq("endpoint", data.endpoint)
      .maybeSingle();
    if (existingRes.error) throw new Error(existingRes.error.message);

    if (existingRes.data) {
      if (
        existingRes.data.business_id !== data.businessId ||
        (existingRes.data.customer_id !== null &&
          data.customerId !== undefined &&
          data.customerId !== null &&
          existingRes.data.customer_id !== data.customerId)
      ) {
        throw new Error("This push subscription endpoint is already registered to another account.");
      }
      const { error } = await db
        .from("push_subscriptions")
        .update({
          customer_id: data.customerId ?? existingRes.data.customer_id,
          p256dh: data.p256dh,
          auth: data.auth,
          user_agent: (data.userAgent ?? "").slice(0, 400),
          active: true,
          last_used_at: null,
        })
        .eq("id", existingRes.data.id)
        .eq("business_id", data.businessId);
      if (error) throw new Error(error.message);
      return { ok: true };
    }

    const { error } = await db.from("push_subscriptions").insert({
      business_id: data.businessId,
      customer_id: data.customerId ?? null,
      endpoint: data.endpoint,
      p256dh: data.p256dh,
      auth: data.auth,
      user_agent: (data.userAgent ?? "").slice(0, 400),
      active: true,
      last_used_at: null,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const removePushSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        endpoint: z.string().trim().url().max(2048),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("push_subscriptions")
      .update({ active: false })
      .eq("business_id", data.businessId)
      .eq("endpoint", data.endpoint);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const sendTestWebPush = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        customerId: uuid.nullable().optional(),
        branchId: uuid.nullable().optional(),
        offer: z.string().trim().max(120).optional(),
        title: z.string().trim().min(1).max(120).default("ReviewGeniePro test alert"),
        body: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .default("Web Push is working properly on this device."),
        url: z.string().trim().max(300).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const safeUrl =
      data.url && data.url.startsWith("/") && !data.url.startsWith("//")
        ? data.url
        : `/manage/${data.businessId}?tab=loyalty`;

    // Resolve template placeholders ({{customer_name}}, {{business_name}}, {{branch_name}}, {{offer}})
    const [bizRes, branchRes, custRes] = await Promise.all([
      db.from<{ name: string }>("businesses").select("name").eq("id", data.businessId).maybeSingle(),
      data.branchId
        ? db
            .from<{ name: string }>("branches")
            .select("name")
            .eq("id", data.branchId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      data.customerId
        ? db
            .from<{ name: string }>("customers")
            .select("name")
            .eq("id", data.customerId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const businessName = bizRes.data?.name || "Our Store";
    const branchName = branchRes.data?.name || businessName;
    const customerName = custRes.data?.name || "Valued customer";
    const offerText = data.offer?.trim() || data.title;
    const vars = {
      customer_name: customerName,
      business_name: businessName,
      branch_name: branchName,
      offer: offerText,
    };
    const renderedTitle = renderTemplate(data.title, vars).slice(0, 200);
    const renderedBody = renderTemplate(data.body, vars).slice(0, 1000);

    // Always deliver to the signed-in owner/manager's header notification bell too.
    let inAppSent = false;
    try {
      const bellRes = await db.from("notifications").insert({
        user_id: context.userId,
        business_id: data.businessId,
        kind: "web_push_test",
        title: renderedTitle,
        body: renderedBody,
        link: safeUrl,
      });
      if (!bellRes.error) inAppSent = true;
    } catch {
      // Non-fatal: continue attempting Web Push delivery.
    }

    const { sendWebPushNotification, webPushConfigured } = await import("./web-push.server");
    if (!webPushConfigured()) {
      return {
        ok: false,
        inAppSent,
        sent: 0,
        failed: 0,
        deactivated: 0,
        error: "Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY on the server to send Web Push alerts.",
      };
    }
    let query = db
      .from<PushSubscriptionRow>("push_subscriptions")
      .select("*")
      .eq("business_id", data.businessId)
      .eq("active", true)
      .limit(50);
    if (data.customerId) {
      query = query.eq("customer_id", data.customerId);
    }
    const subsRes = await query;
    if (subsRes.error) throw new Error(subsRes.error.message);
    const subs = subsRes.data ?? [];
    if (subs.length === 0) {
      return {
        ok: false,
        inAppSent,
        sent: 0,
        failed: 0,
        deactivated: 0,
        error: inAppSent
          ? "In-app bell notification sent! For browser OS pop-ups, click Enable Web Push first."
          : "No active Web Push subscriptions found yet. Click Enable Web Push first.",
      };
    }
    let sent = 0;
    let failed = 0;
    let deactivated = 0;
    let lastError: string | null = null;
    for (const sub of subs) {
      const res = await sendWebPushNotification(sub, {
        title: renderedTitle,
        body: renderedBody,
        url: safeUrl,
        tag: "reviewgeniepro-test-push",
      });
      if (res.gone) {
        deactivated++;
        await db.from("push_subscriptions").update({ active: false }).eq("id", sub.id);
        lastError = "Expired subscription removed automatically.";
      } else if (res.ok) {
        sent++;
        await db
          .from("push_subscriptions")
          .update({ last_used_at: new Date().toISOString() })
          .eq("id", sub.id);
      } else {
        failed++;
        lastError = res.error ?? "Web Push delivery failed.";
      }
    }
    await db.from("loyalty_notification_log").insert({
      business_id: data.businessId,
      customer_id: data.customerId ?? null,
      campaign_id: null,
      channel: "web_push",
      category: "transactional",
      recipient: `${subs.length} device(s)`,
      subject: renderedTitle,
      body: renderedBody,
      status: sent > 0 ? "sent" : "failed",
      provider_error: sent > 0 ? null : lastError,
    });
    return {
      ok: sent > 0,
      inAppSent,
      sent,
      failed,
      deactivated,
      error: sent > 0 ? null : lastError,
    };
  });

export const evaluateForegroundGeofence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        branchId: uuid,
        customerId: uuid.nullable().optional(),
        campaignId: uuid.nullable().optional(),
        foregroundConsent: z.literal(true),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        accuracyMeters: z.number().min(0).max(50000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.view", context.userId);
    const { loadBusinessSetupPremises } = await import("./premises-geofence.server");
    const db = await dbAdmin();
    const [premises, branchRes, zoneRes, campRes, consentRes, autoRes] = await Promise.all([
      loadBusinessSetupPremises(data.businessId),
      db
        .from<FootfallBranchRow>("branches")
        .select("id, name, geofence_m")
        .eq("id", data.branchId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<BranchMarketingZoneRow>("branch_marketing_zones")
        .select("*")
        .eq("branch_id", data.branchId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      data.campaignId
        ? db
            .from<FootfallCampaignRow>("footfall_campaigns")
            .select("*")
            .eq("id", data.campaignId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      data.customerId
        ? db
            .from<CustomerConsentRow>("customer_consents")
            .select("*")
            .eq("customer_id", data.customerId)
            .eq("business_id", data.businessId)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      db
        .from<{ quiet_start_hour: number; quiet_end_hour: number; weekly_message_limit: number }>(
          "loyalty_automation_settings",
        )
        .select("quiet_start_hour, quiet_end_hour")
        .eq("business_id", data.businessId)
        .maybeSingle(),
    ]);
    if (branchRes.error) throw new Error(`Could not load branch location: ${branchRes.error.message}`);
    if (zoneRes.error) throw new Error(`Could not load geofence zone: ${zoneRes.error.message}`);
    if ("error" in campRes && campRes.error) throw new Error(`Could not load campaign: ${campRes.error.message}`);
    if ("error" in consentRes && consentRes.error) throw new Error(`Could not verify customer consent: ${consentRes.error.message}`);
    if (autoRes.error) throw new Error(`Could not load automation settings: ${autoRes.error.message}`);
    const branch = branchRes.data;
    if (!branch) throw new Error("Branch not found.");
    const premisesHasCoords =
      premises.configured && hasValidCoords(premises.latitude, premises.longitude);
    const zoneRadius = Number(zoneRes.data?.radius_meters ?? premises.radiusMeters);
    const radius = clampPremisesRadius(Math.min(zoneRadius, premises.radiusMeters));
    const distance = premisesHasCoords
      ? haversineMeters(Number(premises.latitude), Number(premises.longitude), data.lat, data.lng)
      : radius + 1;
    const bizTz = await getBusinessTimezone(db, data.businessId);
    const quiet = isQuietHour(
      localHourInTimezone(new Date(), consentRes.data?.timezone ?? bizTz),
      Number(autoRes.data?.quiet_start_hour ?? 21),
      Number(autoRes.data?.quiet_end_hour ?? 8),
    );
    const nowMs = Date.now();
    const weekAgo = new Date(nowMs - 7 * 86_400_000).toISOString();
    const sixHoursAgo = new Date(nowMs - 6 * 3_600_000).toISOString();

    const [recentRes, dupRes] = data.customerId
      ? await Promise.all([
          db
            .from("geofence_events")
            .select("id", { count: "exact", head: true })
            .eq("business_id", data.businessId)
            .eq("customer_id", data.customerId)
            .eq("decision", "eligible")
            .gte("occurred_at", weekAgo),
          db
            .from("geofence_events")
            .select("id", { count: "exact", head: true })
            .eq("business_id", data.businessId)
            .eq("branch_id", data.branchId)
            .eq("customer_id", data.customerId)
            .eq("decision", "eligible")
            .gte("occurred_at", sixHoursAgo),
        ])
      : [{ count: 0 }, { count: 0 }];
    if ("error" in recentRes && recentRes.error) throw new Error(`Could not check frequency cap: ${recentRes.error.message}`);
    if ("error" in dupRes && dupRes.error) throw new Error(`Could not check duplicate alerts: ${dupRes.error.message}`);

    const accuracyOk = data.accuracyMeters <= Math.max(radius * 2, 1000);
    const decision =
      !premisesHasCoords || !accuracyOk
        ? ("suppressed_no_location" as const)
        : evaluateGeofenceEntry({
          proximityEnabled: Boolean(zoneRes.data?.proximity_enabled),
          campaignActive: !campRes.data || campRes.data.status === "active",
          distanceMeters: distance,
          radiusMeters: radius,
          locationPermission:
            data.foregroundConsent &&
            (!data.customerId || Boolean(consentRes.data?.location_permission)),
          proximityConsent:
            !data.customerId
              ? false
              : Boolean(consentRes.data?.proximity_marketing && !consentRes.data?.opted_out_at),
          isQuietHour: quiet,
          isDuplicate: (dupRes.count ?? 0) > 0,
          alertsSentLast7Days: recentRes.count ?? 0,
          maxAlertsPerWeek: Number(zoneRes.data?.max_alerts_per_week ?? 2),
        });

    const { error: fgInsertErr } = await db.from("geofence_events").insert({
      business_id: data.businessId,
      branch_id: data.branchId,
      customer_id: data.customerId ?? null,
      campaign_id: data.campaignId ?? null,
      distance_meters: distance,
      source: "web_foreground",
      decision,
      dedup_key: `fg:${data.branchId}:${data.customerId ?? "anon"}:${crypto.randomUUID()}`,
    });
    if (fgInsertErr) {
      console.error("[footfall] foreground geofence_events insert failed:", fgInsertErr.message);
    }

    return {
      distanceMeters: distance,
      radiusMeters: radius,
      accuracyMeters: data.accuracyMeters,
      decision,
      welcome:
        decision === "eligible"
          ? {
              title: zoneRes.data?.welcome_title || "Welcome! You are nearby",
              message:
                zoneRes.data?.welcome_message ||
                "Visit us today and enjoy your loyalty benefits.",
            }
          : null,
    };
  });

export const saveCustomerConsent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        customerId: uuid,
        promoEmail: z.boolean(),
        promoSms: z.boolean(),
        promoWhatsapp: z.boolean(),
        promoPush: z.boolean(),
        locationPermission: z.boolean(),
        proximityMarketing: z.boolean(),
        festivalMessages: z.boolean(),
        birthday: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
        anniversary: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { data: custRow, error: custErr } = await db
      .from<{ id: string }>("customers")
      .select("id")
      .eq("id", data.customerId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (custErr) throw new Error(custErr.message);
    if (!custRow) throw new Error("Customer not found in this business.");
    const { error } = await db.from("customer_consents").upsert(
      {
        business_id: data.businessId,
        customer_id: data.customerId,
        promo_email: data.promoEmail,
        promo_sms: data.promoSms,
        promo_whatsapp: data.promoWhatsapp,
        promo_push: data.promoPush,
        location_permission: data.locationPermission,
        proximity_marketing: data.proximityMarketing,
        festival_messages: data.festivalMessages,
        birthday: data.birthday ?? null,
        anniversary: data.anniversary ?? null,
        consented_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id,customer_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const seedIndianOccasions = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const existing = await db
      .from<OccasionCalendarRow>("occasion_calendar")
      .select("name")
      .eq("business_id", data.businessId);
    if (existing.error) throw new Error(`Could not check existing occasions: ${existing.error.message}`);
    const names = new Set(((existing.data ?? []) as { name: string }[]).map((r) => r.name));
    const toAdd = DEFAULT_OCCASIONS.filter((o) => !names.has(o.name)).map((o) => ({
      business_id: data.businessId,
      name: o.name,
      kind: o.kind,
      month: o.month,
      day: o.day,
      message_template: o.message_template,
      reward_offer: o.reward_offer,
      channels: ["in_app", "email"],
      enabled: true,
    }));
    if (toAdd.length > 0) {
      const { error } = await db.from("occasion_calendar").insert(toAdd);
      if (error) throw new Error(error.message);
    }
    return { added: toAdd.length };
  });

export const toggleOccasion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, id: uuid, enabled: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("occasion_calendar")
      .update({ enabled: data.enabled })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteOccasion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("occasion_calendar")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteCustomerSegment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("customer_segments")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteVerifiedVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("customer_visits")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const toggleAutomationRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId: bizId, id: uuid, enabled: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("loyalty_automation_rules")
      .update({ enabled: data.enabled })
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const deleteAutomationRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bizId, id: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db
      .from("loyalty_automation_rules")
      .delete()
      .eq("id", data.id)
      .eq("business_id", data.businessId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const clearFootfallLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        logType: z.enum(["geofence", "notifications"]),
        mode: z.enum(["all", "older_than", "suppressed_only", "failed_only"]).default("all"),
        olderThanDays: z.number().int().min(1).max(3650).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const tbl = data.logType === "geofence" ? "geofence_events" : "loyalty_notification_log";
    const timeCol = data.logType === "geofence" ? "occurred_at" : "created_at";
    let q = db.from<{ id: string }>(tbl).delete().eq("business_id", data.businessId);
    if (data.mode === "older_than") {
      const days = Math.min(3650, Math.max(1, data.olderThanDays ?? 30));
      const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
      q = q.lt(timeCol, cutoff);
    } else if (data.mode === "suppressed_only") {
      q = data.logType === "geofence" ? q.ilike("decision", "suppressed%") : q.eq("status", "suppressed");
    } else if (data.mode === "failed_only" && data.logType === "notifications") {
      q = q.eq("status", "failed");
    }
    const { error, data: deletedRows } = await q.select("id");
    if (error) throw new Error(error.message);
    return { ok: true, deleted: deletedRows?.length ?? 0 };
  });

export const saveCustomerSegment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        name: z.string().trim().min(1).max(80),
        description: z.string().trim().max(240).default(""),
        minVisits: z.number().int().min(0).max(500).nullable().default(null),
        inactiveDays: z.number().int().min(1).max(365).nullable().default(null),
        optedInOnly: z.boolean().default(true),
        branchId: uuid.nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    if (data.branchId) {
      const { data: br, error: brErr } = await db
        .from("branches")
        .select("id")
        .eq("id", data.branchId)
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle();
      if (brErr) throw new Error(brErr.message);
      if (!br) throw new Error("Branch not found for this business.");
    }
    const { error } = await db.from("customer_segments").insert({
      business_id: data.businessId,
      name: data.name,
      description: data.description,
      rules: {
        ...(data.minVisits != null ? { minVisits: data.minVisits } : {}),
        ...(data.inactiveDays != null ? { inactiveDays: data.inactiveDays } : {}),
        optedInOnly: data.optedInOnly,
        ...(data.branchId ? { branchId: data.branchId } : {}),
      },
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveAutomationRule = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        name: z.string().trim().min(1).max(100),
        triggerKey: z.enum([
          "enrolled",
          "first_visit",
          "repeat_visit",
          "stamp_added",
          "points_added",
          "reward_unlocked",
          "reward_redeemed",
          "reward_expiring",
          "birthday",
          "anniversary",
          "inactive",
          "membership_expiring",
          "membership_renewed",
          "geofence_entry",
          "campaign_started",
          "referral_converted",
        ]),
        delayMinutes: z.number().int().min(0).max(43200).default(0),
        inactiveDays: z.number().int().min(1).max(365).nullable().default(null),
        actionType: z.enum([
          "send_in_app",
          "send_email",
          "send_sms",
          "send_whatsapp",
          "issue_points",
          "issue_stamps",
          "create_followup",
        ]),
        message: z.string().trim().max(400).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId, "loyalty.manage");
    const db = await dbAdmin();
    const { error } = await db.from("loyalty_automation_rules").insert({
      business_id: data.businessId,
      name: data.name,
      trigger_key: data.triggerKey,
      delay_minutes: data.delayMinutes,
      inactive_days: data.inactiveDays,
      action_type: data.actionType,
      action_payload: { message: data.message },
      enabled: true,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const sendCampaignNotification = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bizId,
        campaignId: uuid,
        channel: z.enum(["in_app", "email", "web_push", "sms", "whatsapp"]),
        activeWalletsOnly: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBusinessManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const [campRes, bizRes, allCustomers, allConsents] = await Promise.all([
      db
        .from<FootfallCampaignRow>("footfall_campaigns")
        .select("*")
        .eq("id", data.campaignId)
        .eq("business_id", data.businessId)
        .maybeSingle(),
      db
        .from<{ name: string }>("businesses")
        .select("name")
        .eq("id", data.businessId)
        .maybeSingle(),
      readAllPages<FootfallCustomerRow>((from, to) =>
        db
          .from<FootfallCustomerRow>("customers")
          .select("id, name, phone, email")
          .eq("business_id", data.businessId)
          .order("id")
          .range(from, to),
      ),
      readAllPages<CustomerConsentRow>((from, to) =>
        db
          .from<CustomerConsentRow>("customer_consents")
          .select(
            "customer_id, promo_email, promo_sms, promo_whatsapp, promo_push, opted_out_at",
          )
          .eq("business_id", data.businessId)
          .order("customer_id")
          .range(from, to),
      ),
    ]);
    if (campRes.error) throw new Error(`Could not load campaign: ${campRes.error.message}`);
    if (bizRes.error) throw new Error(`Could not load business profile: ${bizRes.error.message}`);
    const camp = campRes.data;
    if (!camp) throw new Error("Campaign not found.");

    const consentByCust = new Map<string, CustomerConsentRow>(
      allConsents.map((c) => [c.customer_id, c]),
    );

    // Optional segment filtering using matchesSegment
    let targetCustomers = allCustomers;
    if (data.activeWalletsOnly) {
      const [wCards, wPacks, wVch, wAcc, wSpin, wChal, wGifts] = await Promise.all([
        readAllPages<WalletCardRef>((from, to) =>
          db.from<WalletCardRef>("loyalty_cards").select("code, customer_id, phone_key, frozen_at").eq("business_id", data.businessId).order("id").range(from, to),
        ),
        readAllPages<WalletStatusRef>((from, to) =>
          db.from<WalletStatusRef>("loyalty_visit_packs").select("code, customer_id, phone_key, status, frozen_at, expires_at").eq("business_id", data.businessId).order("id").range(from, to),
        ),
        readAllPages<WalletStatusRef>((from, to) =>
          db.from<WalletStatusRef>("customer_vouchers").select("code, customer_id, phone_key, status, frozen_at, expires_at").eq("business_id", data.businessId).order("id").range(from, to),
        ),
        readAllPages<WalletStatusRef>((from, to) =>
          db.from<WalletStatusRef>("loyalty_accounts").select("code, customer_id, status, frozen_at, expires_at").eq("business_id", data.businessId).order("id").range(from, to),
        ),
        readAllPages<WalletPhoneRef>((from, to) =>
          db.from<WalletPhoneRef>("loyalty_spin_cards").select("code, phone_key, frozen").eq("business_id", data.businessId).order("id").range(from, to),
        ),
        readAllPages<WalletPhoneRef>((from, to) =>
          db.from<WalletPhoneRef>("loyalty_challenge_cards").select("code, phone_key, frozen").eq("business_id", data.businessId).order("id").range(from, to),
        ),
        readAllPages<WalletGiftRef>((from, to) =>
          db.from<WalletGiftRef>("loyalty_gifts").select("card_code, redeemed_at, expires_at").eq("business_id", data.businessId).order("id").range(from, to),
        ),
      ]);
      const { activeWalletCustomerIds } = computeActiveWalletCounts({
        customers: allCustomers,
        cards: wCards,
        packs: wPacks,
        vouchers: wVch,
        accounts: wAcc,
        spinCards: wSpin,
        challengeCards: wChal,
        gifts: wGifts,
      });
      targetCustomers = allCustomers.filter((c) => activeWalletCustomerIds.has(c.id));
    }
    if (camp.segment_id) {
      const [segRes, allVisits] = await Promise.all([
        db
          .from<CustomerSegmentRow>("customer_segments")
          .select("rules")
          .eq("id", camp.segment_id)
          .eq("business_id", data.businessId)
          .maybeSingle(),
        readAllPages<{ customer_id: string | null; branch_id: string | null; visited_at: string }>(
          (from, to) =>
            db
              .from<{ customer_id: string | null; branch_id: string | null; visited_at: string }>(
                "customer_visits",
              )
              .select("customer_id, branch_id, visited_at")
              .eq("business_id", data.businessId)
              .order("id")
              .range(from, to),
        ),
      ]);
      if (segRes.error) {
        throw new Error(`Could not load campaign audience segment: ${segRes.error.message}`);
      }
      const rules = (segRes.data?.rules ?? {}) as SegmentRules;
      const nowMs = Date.now();
      const visitAgg = new Map<
        string,
        { visits: number; lastVisitMs: number | null; branchIds: Set<string> }
      >();
      for (const v of allVisits) {
        if (!v.customer_id) continue;
        const entry = visitAgg.get(v.customer_id) ?? {
          visits: 0,
          lastVisitMs: null,
          branchIds: new Set<string>(),
        };
        entry.visits += 1;
        const ms = Date.parse(v.visited_at);
        if (!Number.isNaN(ms) && (entry.lastVisitMs == null || ms > entry.lastVisitMs)) {
          entry.lastVisitMs = ms;
        }
        if (v.branch_id) entry.branchIds.add(v.branch_id);
        visitAgg.set(v.customer_id, entry);
      }
      targetCustomers = targetCustomers.filter((c) => {
        const con = consentByCust.get(c.id);
        const optedIn = Boolean(
          con &&
            !con.opted_out_at &&
            (con.promo_email || con.promo_sms || con.promo_whatsapp || con.promo_push),
        );
        const agg = visitAgg.get(c.id);
        const daysSinceLastVisit =
          agg?.lastVisitMs != null ? Math.floor((nowMs - agg.lastVisitMs) / 86_400_000) : null;
        return matchesSegment(
          {
            visits: agg?.visits ?? 0,
            daysSinceLastVisit,
            optedIn,
            branchIds: agg ? [...agg.branchIds] : [],
          },
          rules,
        );
      });
    }

    // Enforce freq_cap_days against loyalty_notification_log
    const freqDays = Number(camp.freq_cap_days ?? 0);
    const freqCutoff = freqDays > 0 ? new Date(Date.now() - freqDays * 86_400_000).toISOString() : null;
    const recentlySent = new Set<string>();
    if (freqCutoff) {
      const logRes = await db
        .from<{ customer_id: string | null }>("loyalty_notification_log")
        .select("customer_id")
        .eq("business_id", data.businessId)
        .eq("campaign_id", camp.id)
        .eq("channel", data.channel)
        .in("status", ["sent", "queued", "delivered"])
        .gte("created_at", freqCutoff);
      if (logRes.error) {
        throw new Error(`Could not verify campaign frequency cap: ${logRes.error.message}`);
      }
      for (const row of logRes.data ?? []) {
        if (row.customer_id) recentlySent.add(row.customer_id);
      }
    }

    const { enqueueEmail, emailConfigured } = await import("./email.server");
    const { sendWebPushNotification, webPushConfigured } = await import("./web-push.server");

    const subsByCust = new Map<string, PushSubscriptionRow[]>();
    let businessDeviceSubs = 0;
    if (data.channel === "web_push") {
      const subsRes = await db
        .from<PushSubscriptionRow>("push_subscriptions")
        .select("*")
        .eq("business_id", data.businessId)
        .eq("active", true);
      if (subsRes.error) {
        throw new Error(`Could not load push subscriptions: ${subsRes.error.message}`);
      }
      for (const sub of subsRes.data ?? []) {
        if (!sub.customer_id) {
          businessDeviceSubs++;
          continue;
        }
        const list = subsByCust.get(sub.customer_id) ?? [];
        list.push(sub);
        subsByCust.set(sub.customer_id, list);
      }
    }

    let branchName = "";
    if (camp.branch_id) {
      const bRes = await db
        .from<{ name: string }>("branches")
        .select("name")
        .eq("id", camp.branch_id)
        .eq("business_id", data.businessId)
        .maybeSingle();
      if (bRes.error) console.error("[sendCampaignNotification] branch lookup failed", bRes.error.message);
      branchName = bRes.data?.name ?? "";
    }

    let sent = 0;
    let queued = 0;
    let skippedNoConsent = 0;
    let skippedNoSubscription = 0;
    let skippedFreqCap = 0;
    let notConfigured = 0;
    let failed = 0;

    for (const c of targetCustomers) {
      const con = consentByCust.get(c.id);
      const rendered = renderTemplate(camp.message_body || camp.offer_title, {
        customer_name: c.name,
        business_name: bizRes.data?.name ?? "Our Store",
        branch_name: branchName || bizRes.data?.name || "Our Store",
        offer: camp.offer_title,
      });
      const subject = camp.offer_title || camp.name;

      if (recentlySent.has(c.id)) {
        skippedFreqCap++;
        continue;
      }

      if (data.channel === "email") {
        if (!con?.promo_email || con?.opted_out_at || !c.email) {
          skippedNoConsent++;
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "email",
            category: "promotional",
            recipient: c.email || "",
            subject: camp.name,
            body: "",
            status: "suppressed",
            provider_error: !c.email ? "No email" : "No promotional email consent",
          });
          continue;
        }
        if (!emailConfigured()) {
          notConfigured++;
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "email",
            category: "promotional",
            recipient: c.email,
            subject,
            body: rendered,
            status: "failed",
            provider_error: "Email provider (SMTP/Resend) not configured",
          });
          continue;
        }
        const { renderBrandedEmailHtml } = await import("./email-layout");
        try {
          const res = await enqueueEmail({
            to: c.email,
            subject,
            text: rendered,
            html: renderBrandedEmailHtml({
              heading: subject,
              body: rendered,
              whiteLabel: true,
            }),
            template: "footfall_campaign",
            createdBy: userId,
          });
          const status = res.queued ? "queued" : "sent";
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "email",
            category: "promotional",
            recipient: c.email,
            subject,
            body: rendered,
            status,
          });
          if (res.queued) queued++;
          else sent++;
        } catch (err) {
          failed++;
          const msg = err instanceof Error ? err.message : String(err);
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "email",
            category: "promotional",
            recipient: c.email,
            subject,
            body: rendered,
            status: "failed",
            provider_error: msg.slice(0, 300),
          });
        }
      } else if (data.channel === "web_push") {
        if (!con?.promo_push || con?.opted_out_at) {
          skippedNoConsent++;
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "web_push",
            category: "promotional",
            recipient: c.name,
            subject: camp.name,
            body: "",
            status: "suppressed",
            provider_error: "No Web Push consent",
          });
          continue;
        }
        if (!webPushConfigured()) {
          notConfigured++;
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "web_push",
            category: "promotional",
            recipient: c.name,
            subject,
            body: rendered,
            status: "failed",
            provider_error: "Web Push VAPID keys not configured",
          });
          continue;
        }
        const subs = subsByCust.get(c.id) ?? [];
        if (subs.length === 0) {
          skippedNoSubscription++;
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "web_push",
            category: "promotional",
            recipient: c.name,
            subject,
            body: "",
            status: "suppressed",
            provider_error: "No active browser push subscription linked to this customer",
          });
          continue;
        }
        let deliveredToAny = false;
        let lastErr: string | null = null;
        for (const sub of subs) {
          const res = await sendWebPushNotification(sub, {
            title: subject,
            body: rendered,
            url: `/manage/${data.businessId}?tab=loyalty`,
          });
          if (res.gone) {
            await db.from("push_subscriptions").update({ active: false }).eq("id", sub.id);
            lastErr = "Subscription expired (deactivated)";
          } else if (res.ok) {
            deliveredToAny = true;
            await db
              .from("push_subscriptions")
              .update({ last_used_at: new Date().toISOString() })
              .eq("id", sub.id);
          } else {
            lastErr = res.error ?? "Web Push delivery failed";
          }
        }
        await db.from("loyalty_notification_log").insert({
          business_id: data.businessId,
          customer_id: c.id,
          campaign_id: camp.id,
          channel: "web_push",
          category: "promotional",
          recipient: c.name,
          subject,
          body: rendered,
          status: deliveredToAny ? "sent" : "failed",
          provider_error: deliveredToAny ? null : lastErr,
        });
        if (deliveredToAny) sent++;
        else failed++;
      } else if (data.channel === "sms") {
        if (!con?.promo_sms || con?.opted_out_at || !c.phone) {
          skippedNoConsent++;
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "sms",
            category: "promotional",
            recipient: c.phone || "",
            subject: camp.name,
            body: "",
            status: "suppressed",
            provider_error: !c.phone ? "No phone number" : "No promotional SMS consent",
          });
          continue;
        }
        if (!smsConfigured()) {
          notConfigured++;
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "sms",
            category: "promotional",
            recipient: c.phone,
            subject,
            body: rendered,
            status: "failed",
            provider_error: "SMS provider not configured (SMS_PROVIDER_WEBHOOK_URL)",
          });
          continue;
        }
        const res = await enqueueOrSendSms({
          to: c.phone,
          text: rendered,
          businessId: data.businessId,
          campaignId: camp.id,
          customerId: c.id,
        });
        await db.from("loyalty_notification_log").insert({
          business_id: data.businessId,
          customer_id: c.id,
          campaign_id: camp.id,
          channel: "sms",
          category: "promotional",
          recipient: c.phone,
          subject,
          body: rendered,
          status: res.status,
          provider_error: res.error ?? null,
        });
        if (res.status === "queued") queued++;
        else if (res.status === "sent") sent++;
        else failed++;
      } else if (data.channel === "whatsapp") {
        if (!con?.promo_whatsapp || con?.opted_out_at || !c.phone) {
          skippedNoConsent++;
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "whatsapp",
            category: "promotional",
            recipient: c.phone || "",
            subject: camp.name,
            body: "",
            status: "suppressed",
            provider_error: !c.phone ? "No phone number" : "No promotional WhatsApp consent",
          });
          continue;
        }
        if (!whatsappConfigured()) {
          notConfigured++;
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "whatsapp",
            category: "promotional",
            recipient: c.phone,
            subject,
            body: rendered,
            status: "failed",
            provider_error:
              "WhatsApp Cloud API not configured (WHATSAPP_ACCESS_TOKEN + WHATSAPP_PHONE_NUMBER_ID)",
          });
          continue;
        }
        const res = await enqueueOrSendWhatsapp({
          to: c.phone,
          text: rendered,
          businessId: data.businessId,
          campaignId: camp.id,
          customerId: c.id,
        });
        await db.from("loyalty_notification_log").insert({
          business_id: data.businessId,
          customer_id: c.id,
          campaign_id: camp.id,
          channel: "whatsapp",
          category: "promotional",
          recipient: c.phone,
          subject,
          body: rendered,
          status: res.status,
          provider_error: res.error ?? null,
        });
        if (res.status === "queued") queued++;
        else if (res.status === "sent") sent++;
        else failed++;
      } else {
        if (con?.opted_out_at) {
          skippedNoConsent++;
          continue;
        }
        const { error: inAppLogErr } = await db.from("loyalty_notification_log").insert({
          business_id: data.businessId,
          customer_id: c.id,
          campaign_id: camp.id,
          channel: "in_app",
          category: "promotional",
          recipient: c.name,
          subject,
          body: rendered,
          status: "queued",
          provider_error: "Owner bell notified; customer in-app inbox delivery not connected.",
        });
        if (inAppLogErr) {
          console.error("[sendCampaignNotification] in_app log failed", inAppLogErr.message);
          failed++;
        } else {
          queued++;
        }
      }
    }

    if (data.channel === "in_app") {
      try {
        const eligible = sent + queued;
        const bellTitle = (camp.offer_title || camp.name).slice(0, 200);
        const bellBody = (
          eligible > 0
            ? `Campaign "${camp.name}" queued for ${eligible} customer(s) (owner bell alert; customer in-app inbox not connected).${skippedNoConsent ? ` ${skippedNoConsent} skipped.` : ""}`
            : `Campaign "${camp.name}" had 0 eligible customers (${skippedNoConsent} opted out, ${skippedFreqCap} frequency-capped).`
        ).slice(0, 1000);
        await db.from("notifications").insert({
          user_id: userId,
          business_id: data.businessId,
          kind: "loyalty_campaign",
          title: bellTitle,
          body: bellBody,
          link: `/manage/${data.businessId}?tab=loyalty`,
        });
      } catch {
        // Non-fatal: keep loyalty_notification_log counts authoritative.
      }
    }

    return {
      sent,
      queued,
      skippedNoConsent,
      skippedNoSubscription,
      skippedFreqCap,
      notConfigured,
      failed,
      businessDeviceSubs,
      sentOrQueued: sent + queued,
      suppressed: skippedNoConsent + skippedNoSubscription + skippedFreqCap + notConfigured + failed,
    };
  });
