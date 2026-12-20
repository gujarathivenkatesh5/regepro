// Server functions for ReviewGeniePro's Complete Loyalty, Retention, Proximity Marketing & Footfall Growth Engine.
// 100% wallet-independent: Apple/Google Wallet credentials are strictly optional delivery channels.
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { asUntypedDb, type JsonValue } from "./untyped-db";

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
  haversineMeters,
  renderTemplate,
} from "./footfall-rules";
import { isQuietHour } from "./stamppass-rules";

const uuid = z.string().uuid();
const bizId = z.string().min(1).max(40);

async function requireBusinessManager(supabase: SupabaseClient<Database>, businessId: string) {
  const userId = (await supabase.auth.getUser()).data.user?.id ?? "";
  const [canBiz, isAdmin] = await Promise.all([
    supabase.rpc("can_manage_business", { _business_id: businessId }),
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
  ]);
  if (canBiz.data === true || isAdmin.data === true) return userId;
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
    await requireBusinessManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const now = Date.now();
    const d7 = new Date(now - 7 * 86_400_000).toISOString();
    const d14 = new Date(now - 14 * 86_400_000).toISOString();

    const [
      branchesRes,
      zonesRes,
      campaignsRes,
      visitsRes,
      segmentsRes,
      occasionsRes,
      geoRes,
      notifRes,
      rulesRes,
      customersRes,
      consentsRes,
      giftsRes,
      autoRes,
    ] = await Promise.all([
      db
        .from<FootfallBranchRow>("branches")
        .select(
          "id, name, city, address, phone, opening_hours, latitude, longitude, geofence_m, is_active",
        )
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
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
      db
        .from<CustomerVisitRow>("customer_visits")
        .select("*")
        .eq("business_id", data.businessId)
        .order("visited_at", { ascending: false })
        .limit(250),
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
      db
        .from<FootfallCustomerRow>("customers")
        .select("id, name, phone, email")
        .eq("business_id", data.businessId)
        .order("name")
        .limit(300),
      db
        .from<CustomerConsentRow>("customer_consents")
        .select("*")
        .eq("business_id", data.businessId)
        .limit(300),
      db
        .from<{ id: string; redeemed_at: string | null }>("loyalty_gifts")
        .select("id, redeemed_at")
        .eq("business_id", data.businessId)
        .limit(500),
      db
        .from<{ quiet_start_hour: number; quiet_end_hour: number; weekly_message_limit: number }>(
          "loyalty_automation_settings",
        )
        .select("quiet_start_hour, quiet_end_hour, weekly_message_limit")
        .eq("business_id", data.businessId)
        .maybeSingle(),
    ]);

    const visits = visitsRes.data ?? [];
    const campaigns = campaignsRes.data ?? [];
    const customers = customersRes.data ?? [];
    const consents = consentsRes.data ?? [];
    const gifts = giftsRes.data ?? [];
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
      rewardsIssued: gifts.length,
      rewardsRedeemed: gifts.filter((g) => !!g.redeemed_at).length,
      upcomingBirthdays7d,
      activeCampaigns,
    });

    const { emailConfigured, activeEmailProvider } = await import("./email.server");

    return {
      branches,
      zones: zonesRes.data ?? [],
      campaigns,
      visits,
      segments: segmentsRes.data ?? [],
      occasions: occasionsRes.data ?? [],
      geofenceEvents: geoRes.data ?? [],
      notifications: notifRes.data ?? [],
      automationRules: rulesRes.data ?? [],
      customers,
      consents,
      branchStats,
      recommendations,
      metrics: {
        totalMembers: customers.length,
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
        web_push: { configured: false, status: "not_configured" },
        sms: { configured: false, status: "not_configured" },
        whatsapp: { configured: false, status: "not_configured" },
        apple_wallet: {
          configured: !!(
            process.env["APPLE_PASS_CERT"] || process.env["APPLE_WALLET_PASS_TYPE_ID"]
          ),
          status: process.env["APPLE_PASS_CERT"] ? "configured" : "not_configured",
        },
        google_wallet: {
          configured: !!(
            process.env["GOOGLE_WALLET_ISSUER_ID"] && process.env["GOOGLE_WALLET_SA_JSON"]
          ),
          status: process.env["GOOGLE_WALLET_ISSUER_ID"] ? "configured" : "not_configured",
        },
      },
    };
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
    await requireBusinessManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    if (data.latitude !== undefined || data.longitude !== undefined) {
      await db
        .from<FootfallBranchRow>("branches")
        .update({
          ...(data.latitude !== undefined ? { latitude: data.latitude } : {}),
          ...(data.longitude !== undefined ? { longitude: data.longitude } : {}),
          geofence_m: data.radiusMeters,
        })
        .eq("id", data.branchId)
        .eq("business_id", data.businessId);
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
    const { data: row, error } = await db
      .from<FootfallCampaignRow>("footfall_campaigns")
      .insert({
        business_id: data.businessId,
        template_key: data.templateKey,
        name: data.name,
        objective: data.objective,
        branch_id: data.branchId,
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
    await requireBusinessManager(context.supabase, data.businessId);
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
    let cname = data.customerName;
    if (!cname && data.customerId) {
      const c = await db
        .from<FootfallCustomerRow>("customers")
        .select("name")
        .eq("id", data.customerId)
        .eq("business_id", data.businessId)
        .maybeSingle();
      cname = String(c.data?.name ?? "");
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
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireBusinessManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const [branchRes, zoneRes, campRes, consentRes, autoRes] = await Promise.all([
      db
        .from<FootfallBranchRow>("branches")
        .select("id, name, latitude, longitude, geofence_m")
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
    const branch = branchRes.data;
    if (!branch) throw new Error("Branch not found.");
    const bLat = Number(branch.latitude ?? 0);
    const bLng = Number(branch.longitude ?? 0);
    const distance = bLat && bLng ? haversineMeters(bLat, bLng, data.lat, data.lng) : 0;
    const radius = Number(zoneRes.data?.radius_meters ?? branch.geofence_m ?? 500);
    const quiet = isQuietHour(
      new Date().getHours(),
      Number(autoRes.data?.quiet_start_hour ?? 21),
      Number(autoRes.data?.quiet_end_hour ?? 8),
    );
    const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const recentAlerts = data.customerId
      ? ((
          await db
            .from("geofence_events")
            .select("id", { count: "exact", head: true })
            .eq("business_id", data.businessId)
            .eq("customer_id", data.customerId)
            .eq("decision", "eligible")
            .gte("occurred_at", weekAgo)
        ).count ?? 0)
      : 0;

    const decision = evaluateGeofenceEntry({
      proximityEnabled: Boolean(zoneRes.data?.proximity_enabled),
      campaignActive: !campRes.data || campRes.data.status === "active",
      distanceMeters: distance,
      radiusMeters: radius,
      locationPermission: Boolean(consentRes.data?.location_permission),
      proximityConsent: Boolean(consentRes.data?.proximity_marketing),
      isQuietHour: quiet,
      isDuplicate: false,
      alertsSentLast7Days: recentAlerts,
      maxAlertsPerWeek: Number(zoneRes.data?.max_alerts_per_week ?? 2),
    });

    await db.from("geofence_events").insert({
      business_id: data.businessId,
      branch_id: data.branchId,
      customer_id: data.customerId,
      campaign_id: data.campaignId,
      distance_meters: distance,
      source: data.source,
      decision,
      dedup_key: `geo:${data.branchId}:${data.customerId ?? "anon"}:${crypto.randomUUID()}`,
    });

    return { distanceMeters: distance, radiusMeters: radius, decision };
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
    await requireBusinessManager(context.supabase, data.businessId);
    const db = await dbAdmin();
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
    await requireBusinessManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const existing = await db
      .from<OccasionCalendarRow>("occasion_calendar")
      .select("name")
      .eq("business_id", data.businessId);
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
    await requireBusinessManager(context.supabase, data.businessId);
    const db = await dbAdmin();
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
    await requireBusinessManager(context.supabase, data.businessId);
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
        channel: z.enum(["in_app", "email"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const userId = await requireBusinessManager(context.supabase, data.businessId);
    const db = await dbAdmin();
    const [campRes, bizRes, custRes, consentRes] = await Promise.all([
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
      db
        .from<FootfallCustomerRow>("customers")
        .select("id, name, email")
        .eq("business_id", data.businessId)
        .limit(200),
      db
        .from<CustomerConsentRow>("customer_consents")
        .select("customer_id, promo_email, opted_out_at")
        .eq("business_id", data.businessId),
    ]);
    const camp = campRes.data;
    if (!camp) throw new Error("Campaign not found.");
    const consentByCust = new Map<string, CustomerConsentRow>(
      (consentRes.data ?? []).map((c) => [c.customer_id, c]),
    );
    const { enqueueEmail, emailConfigured } = await import("./email.server");

    let sentOrQueued = 0;
    let suppressed = 0;
    for (const c of custRes.data ?? []) {
      const con = consentByCust.get(c.id);
      if (data.channel === "email") {
        if (!con?.promo_email || con?.opted_out_at || !c.email) {
          suppressed++;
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
        const rendered = renderTemplate(camp.message_body || camp.offer_title, {
          customer_name: c.name,
          business_name: bizRes.data?.name ?? "Our Store",
          offer: camp.offer_title,
        });
        if (!emailConfigured()) {
          await db.from("loyalty_notification_log").insert({
            business_id: data.businessId,
            customer_id: c.id,
            campaign_id: camp.id,
            channel: "email",
            category: "promotional",
            recipient: c.email,
            subject: camp.offer_title || camp.name,
            body: rendered,
            status: "failed",
            provider_error: "Email provider (SMTP/Resend) not configured",
          });
          suppressed++;
          continue;
        }
        await enqueueEmail({
          to: c.email,
          subject: camp.offer_title || camp.name,
          text: rendered,
          html: `<p>${rendered.replace(/</g, "&lt;")}</p>`,
          template: "footfall_campaign",
          createdBy: userId,
        });
        await db.from("loyalty_notification_log").insert({
          business_id: data.businessId,
          customer_id: c.id,
          campaign_id: camp.id,
          channel: "email",
          category: "promotional",
          recipient: c.email,
          subject: camp.offer_title || camp.name,
          body: rendered,
          status: "queued",
        });
        sentOrQueued++;
      } else {
        const rendered = renderTemplate(camp.message_body || camp.offer_title, {
          customer_name: c.name,
          business_name: bizRes.data?.name ?? "Our Store",
          offer: camp.offer_title,
        });
        await db.from("loyalty_notification_log").insert({
          business_id: data.businessId,
          customer_id: c.id,
          campaign_id: camp.id,
          channel: "in_app",
          category: "promotional",
          recipient: c.name,
          subject: camp.offer_title || camp.name,
          body: rendered,
          status: "sent",
        });
        sentOrQueued++;
      }
    }
    return { sentOrQueued, suppressed };
  });
