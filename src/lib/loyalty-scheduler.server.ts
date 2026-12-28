// Safe, idempotent, multi-tenant background scheduler for loyalty automations,
// occasion calendar greetings, StampPass reminders/gifts, and recurring billing draft invoices.
// Never throws fatally on empty or missing optional tables, and never fabricates settled payments or deliveries.
import crypto from "node:crypto";
import { renderTemplate } from "./footfall-rules";
import { isQuietHour, streakEndsTonight, type ChallengeProgress } from "./stamppass-rules";
import { nextBillingDate, type BillingCadence } from "./worldwide-os-rules";
import { emailConfigured, enqueueEmail } from "./email.server";
import { renderBrandedEmailHtml } from "./email-layout";
import { asUntypedDb, type JsonValue } from "./untyped-db";
import { readAllPages } from "./complete-read";
import { countryLocale } from "./world-locale";
import { normalizeWalletPhoneKey } from "./active-wallet-holders";
import { ACCOUNT_TYPES } from "./loyalty-accounts";

const ACCOUNT_TYPE_LABEL = new Map<string, string>(ACCOUNT_TYPES.map((t) => [t.id, t.label]));

type AutomationRuleRow = {
  id: string;
  business_id: string;
  name: string;
  trigger_key: string;
  delay_minutes: number;
  inactive_days: number | null;
  action_type: string;
  action_payload: Record<string, JsonValue> | null;
  enabled: boolean;
  execution_count: number;
  last_run_at: string | null;
};

type OccasionRow = {
  id: string;
  business_id: string;
  name: string;
  kind: string;
  month: number;
  day: number;
  message_template: string;
  reward_offer: string;
  channels: string[] | null;
  enabled: boolean;
};

type StampPassAutomationRow = {
  business_id: string;
  birthday_enabled: boolean;
  birthday_gift: string;
  birthday_message: string;
  win_back_enabled: boolean;
  win_back_days: number;
  win_back_message: string;
  challenge_reminder_enabled: boolean;
  quiet_start_hour: number;
  quiet_end_hour: number;
  weekly_message_limit: number;
  expire_warning_days: number;
  station_enabled: boolean;
};

type ConsentRow = {
  business_id: string;
  customer_id: string;
  promo_email: boolean;
  promo_sms: boolean;
  promo_whatsapp: boolean;
  promo_push: boolean;
  festival_messages: boolean;
  birthday: string | null;
  anniversary: string | null;
  timezone: string | null;
  opted_out_at: string | null;
};

type CustomerRow = {
  id: string;
  business_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  updated_at?: string | null;
};

type VisitRow = {
  customer_id: string | null;
  visited_at: string;
};

type ChallengeProgramRow = {
  id: string;
  business_id: string;
  name: string;
  reward: string;
  days: number;
  rest_per: "week" | "total";
  rest_days: number;
  closed_days: number[] | null;
  reminder_hour: number | null;
  active: boolean;
};

type ChallengeCardRow = {
  id: string;
  program_id: string;
  business_id: string;
  code: string;
  customer_name: string;
  phone_key: string;
  balance: number;
  progress: ChallengeProgress | null;
  frozen: boolean;
};

type RecurringPlanRow = {
  id: string;
  business_id: string;
  customer_name: string;
  customer_email: string;
  title: string;
  amount: number | string;
  currency: string;
  tax_rate: number | string;
  cadence: BillingCadence;
  next_bill_date: string;
  dunning_days: number;
  cycles_completed: number;
  status: string;
};

export interface LoyaltySchedulerTickResult {
  ok: boolean;
  ranAt: string;
  dateUtc: string;
  emailConfigured: boolean;
  rules: {
    evaluated: number;
    queued: number;
    skipped_consent: number;
    skipped_quiet_hours: number;
    skipped_not_configured: number;
    skipped_duplicate: number;
    skipped_geofence: number;
    errors: number;
  };
  occasions: {
    matched: number;
    queued: number;
    skipped_consent: number;
    skipped_quiet_hours: number;
    skipped_not_configured: number;
    skipped_duplicate: number;
    errors: number;
  };
  stamppass: {
    businessesChecked: number;
    birthdayGiftsCreated: number;
    emailsQueued: number;
    challengeRemindersLogged: number;
    skipped_quiet_hours: number;
    skipped_not_configured: number;
    skipped_consent: number;
    skipped_duplicate: number;
    expiryAlertsLogged?: number;
    errors: number;
  };
  billing: {
    duePlans: number;
    draftInvoicesCreated: number;
    emailsQueued: number;
    skipped_not_configured: number;
    skipped_duplicate: number;
    errors: number;
  };
  warnings: string[];
}

function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  const msg = (err.message ?? "").toLowerCase();
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "PGRST204" ||
    msg.includes("does not exist") ||
    msg.includes("could not find the table")
  );
}

function localDateParts(now: Date, timeZone?: string | null): { dateStr: string; mmdd: string; hour: number } {
  const tz = timeZone?.trim() || "UTC";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
    const year = get("year");
    const month = get("month");
    const day = get("day");
    const hour = Number(get("hour"));
    if (year && month && day && Number.isFinite(hour)) {
      return { dateStr: `${year}-${month}-${day}`, mmdd: `${month}-${day}`, hour: hour % 24 };
    }
  } catch {
    // Fall through to UTC when timezone identifier is invalid.
  }
  const iso = now.toISOString();
  return { dateStr: iso.slice(0, 10), mmdd: iso.slice(5, 10), hour: now.getUTCHours() };
}

function mmddOfDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  return m ? `${m[2]}-${m[3]}` : null;
}

function toEmailHtml(subject: string, body: string, businessName: string): string {
  return renderBrandedEmailHtml({
    heading: subject,
    body,
    brandName: businessName,
    whiteLabel: true,
    footerNote: `Sent by ${businessName}. You received this message based on your loyalty preferences.`,
  });
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Evaluates due loyalty automation rules, occasion calendar entries, StampPass automations,
 * and recurring billing plans across all businesses.
 */
export async function runLoyaltyAutomationsTick(): Promise<LoyaltySchedulerTickResult> {
  const now = new Date();
  const dateUtc = now.toISOString().slice(0, 10);
  const mmddUtc = now.toISOString().slice(5, 10);
  const yearUtc = dateUtc.slice(0, 4);
  const smtpReady = emailConfigured();

  const summary: LoyaltySchedulerTickResult = {
    ok: true,
    ranAt: now.toISOString(),
    dateUtc,
    emailConfigured: smtpReady,
    rules: {
      evaluated: 0,
      queued: 0,
      skipped_consent: 0,
      skipped_quiet_hours: 0,
      skipped_not_configured: 0,
      skipped_duplicate: 0,
      skipped_geofence: 0,
      errors: 0,
    },
    occasions: {
      matched: 0,
      queued: 0,
      skipped_consent: 0,
      skipped_quiet_hours: 0,
      skipped_not_configured: 0,
      skipped_duplicate: 0,
      errors: 0,
    },
    stamppass: {
      businessesChecked: 0,
      birthdayGiftsCreated: 0,
      emailsQueued: 0,
      challengeRemindersLogged: 0,
      skipped_quiet_hours: 0,
      skipped_not_configured: 0,
      skipped_consent: 0,
      skipped_duplicate: 0,
      errors: 0,
    },
    billing: {
      duePlans: 0,
      draftInvoicesCreated: 0,
      emailsQueued: 0,
      skipped_not_configured: 0,
      skipped_duplicate: 0,
      errors: 0,
    },
    warnings: [],
  };

  let db: ReturnType<typeof asUntypedDb>;
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    db = asUntypedDb(supabaseAdmin);
  } catch (err) {
    summary.ok = false;
    summary.warnings.push(`DB client unavailable: ${err instanceof Error ? err.message : String(err)}`);
    return summary;
  }

  const businessMetaCache = new Map<string, { name: string; timezone: string; currency: string }>();
  const getBusinessMeta = async (
    businessId: string,
  ): Promise<{ name: string; timezone: string; currency: string }> => {
    const cached = businessMetaCache.get(businessId);
    if (cached) return cached;
    const res = await db
      .from<{ name: string; timezone?: string | null; country?: string | null }>("businesses")
      .select("name, timezone, country")
      .eq("id", businessId)
      .maybeSingle();
    const cl = countryLocale(res.data?.country);
    const meta = {
      name: res.data?.name?.trim() || "Our Store",
      timezone: res.data?.timezone?.trim() || cl.timezone,
      currency: cl.currency.toUpperCase(),
    };
    businessMetaCache.set(businessId, meta);
    return meta;
  };
  const getBusinessName = async (businessId: string): Promise<string> =>
    (await getBusinessMeta(businessId)).name;

  const weeklyLimitCache = new Map<string, number>();
  const isWithinWeeklyLimit = async (
    businessId: string,
    recipient: string,
    customerId: string | null | undefined,
    limit: number,
  ): Promise<boolean> => {
    const maxPerWeek = Math.max(0, Math.floor(limit));
    if (maxPerWeek <= 0) return false;
    const cacheKey = `${businessId}:${customerId ?? recipient.toLowerCase()}`;
    let sent = weeklyLimitCache.get(cacheKey);
    if (sent === undefined) {
      const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
      let q = db
        .from("loyalty_notification_log")
        .select("id", { count: "exact", head: true })
        .eq("business_id", businessId)
        .in("status", ["queued", "sent", "delivered"])
        .gte("created_at", weekAgo);
      q = customerId ? q.eq("customer_id", customerId) : q.eq("recipient", recipient.slice(0, 255));
      const res = await q;
      if (res.error) {
        console.error("Weekly notification limit check failed", res.error.message);
        return false;
      }
      sent = res.count ?? 0;
      weeklyLimitCache.set(cacheKey, sent);
    }
    if (sent >= maxPerWeek) return false;
    weeklyLimitCache.set(cacheKey, sent + 1);
    return true;
  };

  const settingsCache = new Map<string, { quietStart: number; quietEnd: number; weeklyLimit: number }>();
  const getQuietHours = async (
    businessId: string,
  ): Promise<{ quietStart: number; quietEnd: number; weeklyLimit: number }> => {
    const cached = settingsCache.get(businessId);
    if (cached) return cached;
    const res = await db
      .from<{ quiet_start_hour: number; quiet_end_hour: number; weekly_message_limit: number }>(
        "loyalty_automation_settings",
      )
      .select("quiet_start_hour, quiet_end_hour, weekly_message_limit")
      .eq("business_id", businessId)
      .maybeSingle();
    const pair = {
      quietStart: Number(res.data?.quiet_start_hour ?? 21),
      quietEnd: Number(res.data?.quiet_end_hour ?? 8),
      weeklyLimit: Math.max(1, Number(res.data?.weekly_message_limit ?? 2)),
    };
    settingsCache.set(businessId, pair);
    return pair;
  };

  const pushSubsCache = new Map<string, Map<string, Array<{ id: string; endpoint: string; p256dh: string; auth: string }>>>();
  const getPushSubsByCustomer = async (businessId: string) => {
    const cached = pushSubsCache.get(businessId);
    if (cached) return cached;
    const byCust = new Map<string, Array<{ id: string; endpoint: string; p256dh: string; auth: string }>>();
    const res = await db
      .from<{ id: string; customer_id: string | null; endpoint: string; p256dh: string; auth: string }>(
        "push_subscriptions",
      )
      .select("id, customer_id, endpoint, p256dh, auth")
      .eq("business_id", businessId)
      .eq("active", true);
    if (!res.error) {
      for (const s of res.data ?? []) {
        if (!s.customer_id) continue;
        const arr = byCust.get(s.customer_id) ?? [];
        arr.push(s);
        byCust.set(s.customer_id, arr);
      }
    }
    pushSubsCache.set(businessId, byCust);
    return byCust;
  };

  const smsReady = Boolean(process.env["SMS_PROVIDER_WEBHOOK_URL"]?.trim());
  const waReady = Boolean(
    process.env["WHATSAPP_ACCESS_TOKEN"]?.trim() &&
      process.env["WHATSAPP_PHONE_NUMBER_ID"]?.trim(),
  );
  const { webPushConfigured, sendWebPushNotification } = await import("./web-push.server");
  const pushReady = webPushConfigured();

  const sendPushToCustomer = async (opts: {
    businessId: string;
    customerId: string;
    recipientName: string;
    title: string;
    body: string;
    category: "transactional" | "promotional";
  }): Promise<boolean> => {
    if (!pushReady) return false;
    const byCust = await getPushSubsByCustomer(opts.businessId);
    const subs = byCust.get(opts.customerId) ?? [];
    if (subs.length === 0) return false;
    let delivered = false;
    for (const sub of subs) {
      const logId = await logNotification({
        businessId: opts.businessId,
        customerId: opts.customerId,
        channel: "web_push",
        category: opts.category,
        recipient: opts.recipientName,
        subject: opts.title,
        body: opts.body,
        status: "queued",
      });
      try {
        const { enqueueJob, QUEUE_NAMES } = await import("../worker/queues");
        const jobId = await enqueueJob(QUEUE_NAMES.notifications, "web_push", {
          subscriptionId: sub.id,
          endpoint: sub.endpoint,
          p256dh: sub.p256dh,
          auth: sub.auth,
          title: opts.title,
          body: opts.body,
          url: `/manage/${opts.businessId}?tab=loyalty`,
          ...(logId ? { loyaltyLogId: logId } : {}),
        });
        if (jobId) {
          delivered = true;
          continue;
        }
      } catch {
        // Fallback to direct push send if queue unavailable.
      }
      const res = await sendWebPushNotification(sub, {
        title: opts.title,
        body: opts.body,
        url: `/manage/${opts.businessId}?tab=loyalty`,
      });
      if (res.gone) {
        await db.from("push_subscriptions").update({ active: false }).eq("id", sub.id);
      } else if (res.ok) {
        delivered = true;
        await db
          .from("push_subscriptions")
          .update({ last_used_at: new Date().toISOString() })
          .eq("id", sub.id);
      }
      if (logId) {
        await db
          .from("loyalty_notification_log")
          .update({
            status: res.ok ? "sent" : "failed",
            provider_error: res.ok ? null : (res.error ?? "Web Push delivery failed").slice(0, 300),
          })
          .eq("id", logId);
      }
    }
    return delivered;
  };

  const sendSmsToCustomer = async (opts: {
    businessId: string;
    customerId: string;
    phone: string;
    subject: string;
    body: string;
    category: "transactional" | "promotional";
  }): Promise<boolean> => {
    if (!smsReady) return false;
    const logId = await logNotification({
      businessId: opts.businessId,
      customerId: opts.customerId,
      channel: "sms",
      category: opts.category,
      recipient: opts.phone,
      subject: opts.subject,
      body: opts.body,
      status: "queued",
    });
    try {
      const { enqueueJob, QUEUE_NAMES } = await import("../worker/queues");
      const jobId = await enqueueJob(QUEUE_NAMES.notifications, "sms", {
        to: opts.phone,
        text: opts.body,
        businessId: opts.businessId,
        customerId: opts.customerId,
        ...(logId ? { loyaltyLogId: logId } : {}),
      });
      if (jobId) return true;
    } catch {
      // Direct fallback below.
    }
    try {
      const webhookUrl = (process.env["SMS_PROVIDER_WEBHOOK_URL"] ?? "").trim();
      const apiKey = (process.env["SMS_PROVIDER_API_KEY"] ?? "").trim();
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({ to: opts.phone, text: opts.body, businessId: opts.businessId }),
        signal: AbortSignal.timeout(20_000),
      });
      if (logId) {
        await db
          .from("loyalty_notification_log")
          .update({
            status: res.ok ? "sent" : "failed",
            provider_error: res.ok ? null : `SMS send failed (${res.status})`,
          })
          .eq("id", logId);
      }
      return res.ok;
    } catch (err) {
      if (logId) {
        await db
          .from("loyalty_notification_log")
          .update({
            status: "failed",
            provider_error: (err instanceof Error ? err.message : String(err)).slice(0, 300),
          })
          .eq("id", logId);
      }
      return false;
    }
  };

  const sendWhatsappToCustomer = async (opts: {
    businessId: string;
    customerId: string;
    phone: string;
    subject: string;
    body: string;
    category: "transactional" | "promotional";
  }): Promise<boolean> => {
    if (!waReady) return false;
    const logId = await logNotification({
      businessId: opts.businessId,
      customerId: opts.customerId,
      channel: "whatsapp",
      category: opts.category,
      recipient: opts.phone,
      subject: opts.subject,
      body: opts.body,
      status: "queued",
    });
    try {
      const { enqueueJob, QUEUE_NAMES } = await import("../worker/queues");
      const jobId = await enqueueJob(QUEUE_NAMES.notifications, "whatsapp", {
        to: opts.phone,
        text: opts.body,
        businessId: opts.businessId,
        customerId: opts.customerId,
        ...(logId ? { loyaltyLogId: logId } : {}),
      });
      if (jobId) return true;
    } catch {
      // Direct fallback below.
    }
    try {
      const token = (process.env["WHATSAPP_ACCESS_TOKEN"] ?? "").trim();
      const phoneId = (process.env["WHATSAPP_PHONE_NUMBER_ID"] ?? "").trim();
      const res = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneId)}/messages`,
        {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({
            messaging_product: "whatsapp",
            to: opts.phone,
            type: "text",
            text: { body: opts.body },
          }),
          signal: AbortSignal.timeout(20_000),
        },
      );
      if (logId) {
        await db
          .from("loyalty_notification_log")
          .update({
            status: res.ok ? "sent" : "failed",
            provider_error: res.ok ? null : `WhatsApp send failed (${res.status})`,
          })
          .eq("id", logId);
      }
      return res.ok;
    } catch (err) {
      if (logId) {
        await db
          .from("loyalty_notification_log")
          .update({
            status: "failed",
            provider_error: (err instanceof Error ? err.message : String(err)).slice(0, 300),
          })
          .eq("id", logId);
      }
      return false;
    }
  };

  const getCustomerLastVisits = async (businessId: string): Promise<Map<string, number>> => {
    const map = new Map<string, number>();
    const bump = (customerId: string | null | undefined, iso: string | null | undefined) => {
      if (!customerId || !iso) return;
      const ts = Date.parse(iso);
      if (!Number.isFinite(ts)) return;
      const prev = map.get(customerId);
      if (prev === undefined || ts > prev) map.set(customerId, ts);
    };

    let missingTable = false;
    const [visits, cards, packs, vouchers, accounts, spinCards, chalCards, custPhones] =
      await Promise.all([
        readAllPages<VisitRow>(async (from, to) => {
          const res = await db
            .from<VisitRow>("customer_visits")
            .select("customer_id, visited_at")
            .eq("business_id", businessId)
            .order("visited_at", { ascending: false })
            .order("id")
            .range(from, to);
          if (res.error && isMissingTableError(res.error)) {
            missingTable = true;
            return { data: [], error: null };
          }
          return res;
        }),
        readAllPages<{ customer_id: string | null; phone_key: string | null; last_stamp_at: string | null }>((from, to) =>
          db
            .from<{ customer_id: string | null; phone_key: string | null; last_stamp_at: string | null }>("loyalty_cards")
            .select("customer_id, phone_key, last_stamp_at")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages<{ customer_id: string | null; phone_key: string | null; sold_at: string | null }>((from, to) =>
          db
            .from<{ customer_id: string | null; phone_key: string | null; sold_at: string | null }>("loyalty_visit_packs")
            .select("customer_id, phone_key, sold_at")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages<{ customer_id: string | null; phone_key: string | null; issued_at: string | null }>((from, to) =>
          db
            .from<{ customer_id: string | null; phone_key: string | null; issued_at: string | null }>("customer_vouchers")
            .select("customer_id, phone_key, issued_at")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages<{ customer_id: string | null; updated_at: string | null }>((from, to) =>
          db
            .from<{ customer_id: string | null; updated_at: string | null }>("loyalty_accounts")
            .select("customer_id, updated_at")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages<{ phone_key: string; last_visit_at: string | null }>((from, to) =>
          db
            .from<{ phone_key: string; last_visit_at: string | null }>("loyalty_spin_cards")
            .select("phone_key, last_visit_at")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages<{ phone_key: string; last_check_in_at: string | null }>((from, to) =>
          db
            .from<{ phone_key: string; last_check_in_at: string | null }>("loyalty_challenge_cards")
            .select("phone_key, last_check_in_at")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
        readAllPages<{ id: string; phone: string | null }>((from, to) =>
          db
            .from<{ id: string; phone: string | null }>("customers")
            .select("id, phone")
            .eq("business_id", businessId)
            .order("id")
            .range(from, to),
        ),
      ]);
    const idByPhone = new Map<string, string[]>();
    for (const cp of custPhones) {
      const pk = normalizeWalletPhoneKey(cp.phone);
      if (!pk) continue;
      const list = idByPhone.get(pk) ?? [];
      list.push(cp.id);
      idByPhone.set(pk, list);
    }
    const bumpWithPhone = (
      customerId: string | null | undefined,
      phoneKey: string | null | undefined,
      iso: string | null | undefined,
    ) => {
      if (!iso) return;
      if (customerId) {
        bump(customerId, iso);
        return;
      }
      const pk = normalizeWalletPhoneKey(phoneKey);
      if (!pk) return;
      for (const cid of idByPhone.get(pk) ?? []) bump(cid, iso);
    };
    if (!missingTable) {
      for (const v of visits) bump(v.customer_id, v.visited_at);
    }
    for (const c of cards) bumpWithPhone(c.customer_id, c.phone_key, c.last_stamp_at);
    for (const k of packs) bumpWithPhone(k.customer_id, k.phone_key, k.sold_at);
    for (const v of vouchers) bumpWithPhone(v.customer_id, v.phone_key, v.issued_at);
    for (const a of accounts) bump(a.customer_id, a.updated_at);
    for (const sc of spinCards) bumpWithPhone(null, sc.phone_key, sc.last_visit_at);
    for (const cc of chalCards) bumpWithPhone(null, cc.phone_key, cc.last_check_in_at);
    return map;
  };

  const reserveTxKey = async (
    businessId: string,
    idempotencyKey: string,
    title: string,
    meta: Record<string, JsonValue> = {},
    cardCode = "AUTO",
  ): Promise<boolean> => {
    const res = await db.from("loyalty_transactions_ext").insert({
      business_id: businessId,
      card_kind: "gift",
      card_code: cardCode.slice(0, 40),
      tx_type: "adjust",
      amount: 0,
      balance_after: 0,
      title: title.slice(0, 160),
      idempotency_key: idempotencyKey.slice(0, 180),
      meta,
    });
    if (!res.error) return true;
    if (res.error.code === "23505") return false;
    // If table is missing or insert fails for another reason, fail closed to avoid spam duplicates.
    return false;
  };

  const logNotification = async (row: {
    businessId: string;
    customerId?: string | null;
    channel?: string;
    category?: "transactional" | "promotional";
    recipient: string;
    subject: string;
    body: string;
    status: "queued" | "sent" | "suppressed" | "failed";
    providerError?: string | null;
  }): Promise<string | null> => {
    try {
      const res = await db
        .from<{ id: string }>("loyalty_notification_log")
        .insert({
          business_id: row.businessId,
          customer_id: row.customerId ?? null,
          channel: row.channel ?? "email",
          category: row.category ?? "promotional",
          recipient: row.recipient.slice(0, 255),
          subject: row.subject.slice(0, 240),
          body: row.body.slice(0, 1500),
          status: row.status,
          provider_error: row.providerError ? row.providerError.slice(0, 300) : null,
        })
        .select("id")
        .maybeSingle();
      if (res.error) {
        console.error("Failed to insert loyalty_notification_log", res.error.message);
        return null;
      }
      return res.data?.id ?? null;
    } catch (err) {
      console.error("Failed to insert loyalty_notification_log", err instanceof Error ? err.message : err);
      return null;
    }
  };

  // ---------------------------------------------------------------------------
  // (a) Active loyalty_automation_rules (inactive, birthday, anniversary)
  // ---------------------------------------------------------------------------
  try {
    const rulesRes = await db
      .from<AutomationRuleRow>("loyalty_automation_rules")
      .select("*")
      .eq("enabled", true)
      .in("trigger_key", ["inactive", "birthday", "anniversary", "geofence_entry"])
      .limit(200);

    if (rulesRes.error) {
      if (isMissingTableError(rulesRes.error)) {
        summary.warnings.push("loyalty_automation_rules not installed yet");
      } else {
        summary.rules.errors++;
        summary.warnings.push(`rules query failed: ${rulesRes.error.message}`);
      }
    } else {
      for (const rule of rulesRes.data ?? []) {
        if (rule.trigger_key === "geofence_entry") {
          summary.rules.skipped_geofence++;
          continue;
        }
        summary.rules.evaluated++;
        try {
          const [bizName, quiet, customers, consentRows] = await Promise.all([
            getBusinessName(rule.business_id),
            getQuietHours(rule.business_id),
            readAllPages<CustomerRow>((from, to) =>
              db
                .from<CustomerRow>("customers")
                .select("id, business_id, name, email, phone, updated_at")
                .eq("business_id", rule.business_id)
                .order("id")
                .range(from, to),
            ),
            readAllPages<ConsentRow>((from, to) =>
              db
                .from<ConsentRow>("customer_consents")
                .select("*")
                .eq("business_id", rule.business_id)
                .order("customer_id")
                .range(from, to),
            ),
          ]);
          const consents = new Map<string, ConsentRow>(
            consentRows.map((c) => [c.customer_id, c]),
          );
          const lastVisits =
            rule.trigger_key === "inactive"
              ? await getCustomerLastVisits(rule.business_id)
              : new Map<string, number>();
          const payload = rule.action_payload ?? {};
          const template =
            typeof payload["message"] === "string" && payload["message"].trim()
              ? payload["message"]
              : typeof payload["body"] === "string" && payload["body"].trim()
                ? payload["body"]
                : rule.name;
          const subjectTpl =
            typeof payload["subject"] === "string" && payload["subject"].trim()
              ? payload["subject"]
              : rule.name;

          let ruleExecuted = 0;

          for (const cust of customers) {
            const consent = consents.get(cust.id);
            const parts = localDateParts(now, consent?.timezone);

            let matches = false;
            if (rule.trigger_key === "birthday") {
              matches = mmddOfDate(consent?.birthday) === parts.mmdd;
            } else if (rule.trigger_key === "anniversary") {
              matches = mmddOfDate(consent?.anniversary) === parts.mmdd;
            } else if (rule.trigger_key === "inactive") {
              const days = Math.max(1, Number(rule.inactive_days ?? 30));
              const lastTs = lastVisits.get(cust.id) ?? (cust.updated_at ? Date.parse(cust.updated_at) : NaN);
              if (Number.isFinite(lastTs)) {
                matches = now.getTime() - lastTs >= days * 86_400_000;
              }
            }
            if (!matches) continue;

            const dedupeKey = `rule:${rule.id}:${cust.id}:${parts.dateStr}`;

            if (isQuietHour(parts.hour, quiet.quietStart, quiet.quietEnd)) {
              summary.rules.skipped_quiet_hours++;
              continue;
            }

            if (rule.action_type === "issue_points" || rule.action_type === "issue_stamps") {
              await db.from("loyalty_automation_executions").insert({
                business_id: rule.business_id,
                rule_id: rule.id,
                customer_id: cust.id,
                status: "skipped",
                detail: `${rule.action_type} requires explicit reward-rule configuration`,
                idempotency_key: dedupeKey,
              });
              continue;
            }

            if (consent?.opted_out_at) {
              const ins = await db.from("loyalty_automation_executions").insert({
                business_id: rule.business_id,
                rule_id: rule.id,
                customer_id: cust.id,
                status: "skipped_consent",
                detail: "opted_out",
                idempotency_key: dedupeKey,
              });
              if (ins.error?.code === "23505") summary.rules.skipped_duplicate++;
              else summary.rules.skipped_consent++;
              continue;
            }

            const renderedBody = renderTemplate(template, {
              customer_name: cust.name,
              business_name: bizName,
            });
            const renderedSubject = renderTemplate(subjectTpl, {
              customer_name: cust.name,
              business_name: bizName,
            });

            if (rule.action_type === "create_followup") {
              const reserve = await db.from("loyalty_automation_executions").insert({
                business_id: rule.business_id,
                rule_id: rule.id,
                customer_id: cust.id,
                status: "executed",
                detail: "followup_notification",
                idempotency_key: dedupeKey,
              });
              if (reserve.error) {
                if (reserve.error.code === "23505") summary.rules.skipped_duplicate++;
                else summary.rules.errors++;
                continue;
              }
              await logNotification({
                businessId: rule.business_id,
                customerId: cust.id,
                channel: "in_app",
                recipient: cust.name,
                subject: `Follow-up: ${renderedSubject}`,
                body: renderedBody,
                status: "queued",
                providerError: "Follow-up logged in loyalty notifications.",
              });
              summary.rules.queued++;
              ruleExecuted++;
              continue;
            }

            if (rule.action_type === "send_in_app") {
              if (!(await isWithinWeeklyLimit(rule.business_id, cust.name, cust.id, quiet.weeklyLimit))) {
                summary.rules.skipped_duplicate++;
                continue;
              }
              const reserve = await db.from("loyalty_automation_executions").insert({
                business_id: rule.business_id,
                rule_id: rule.id,
                customer_id: cust.id,
                status: "executed",
                detail: "in_app_logged",
                idempotency_key: dedupeKey,
              });
              if (reserve.error) {
                if (reserve.error.code === "23505") summary.rules.skipped_duplicate++;
                else summary.rules.errors++;
                continue;
              }
              await logNotification({
                businessId: rule.business_id,
                customerId: cust.id,
                channel: "in_app",
                recipient: cust.name,
                subject: renderedSubject,
                body: renderedBody,
                status: "queued",
                providerError: "Customer in-app inbox not connected.",
              });
              if (consent?.promo_push) {
                await sendPushToCustomer({
                  businessId: rule.business_id,
                  customerId: cust.id,
                  recipientName: cust.name,
                  title: renderedSubject,
                  body: renderedBody,
                  category: "promotional",
                });
              }
              summary.rules.queued++;
              ruleExecuted++;
              continue;
            }

            if (rule.action_type === "send_sms") {
              if (!consent?.promo_sms || !cust.phone) {
                const ins = await db.from("loyalty_automation_executions").insert({
                  business_id: rule.business_id,
                  rule_id: rule.id,
                  customer_id: cust.id,
                  status: "skipped_consent",
                  detail: !cust.phone ? "skipped_consent: missing phone" : "skipped_consent",
                  idempotency_key: dedupeKey,
                });
                if (ins.error?.code === "23505") summary.rules.skipped_duplicate++;
                else summary.rules.skipped_consent++;
                continue;
              }
              if (!smsReady) {
                summary.rules.skipped_not_configured++;
                continue;
              }
              if (!(await isWithinWeeklyLimit(rule.business_id, cust.phone, cust.id, quiet.weeklyLimit))) {
                summary.rules.skipped_duplicate++;
                continue;
              }
              const reserve = await db.from("loyalty_automation_executions").insert({
                business_id: rule.business_id,
                rule_id: rule.id,
                customer_id: cust.id,
                status: "executed",
                detail: "sms_queued",
                idempotency_key: dedupeKey,
              });
              if (reserve.error) {
                if (reserve.error.code === "23505") summary.rules.skipped_duplicate++;
                else summary.rules.errors++;
                continue;
              }
              const ok = await sendSmsToCustomer({
                businessId: rule.business_id,
                customerId: cust.id,
                phone: cust.phone,
                subject: renderedSubject,
                body: renderedBody,
                category: "promotional",
              });
              if (ok) {
                summary.rules.queued++;
                ruleExecuted++;
              } else {
                summary.rules.errors++;
              }
              continue;
            }

            if (rule.action_type === "send_whatsapp") {
              if (!consent?.promo_whatsapp || !cust.phone) {
                const ins = await db.from("loyalty_automation_executions").insert({
                  business_id: rule.business_id,
                  rule_id: rule.id,
                  customer_id: cust.id,
                  status: "skipped_consent",
                  detail: !cust.phone ? "skipped_consent: missing phone" : "skipped_consent",
                  idempotency_key: dedupeKey,
                });
                if (ins.error?.code === "23505") summary.rules.skipped_duplicate++;
                else summary.rules.skipped_consent++;
                continue;
              }
              if (!waReady) {
                summary.rules.skipped_not_configured++;
                continue;
              }
              if (!(await isWithinWeeklyLimit(rule.business_id, cust.phone, cust.id, quiet.weeklyLimit))) {
                summary.rules.skipped_duplicate++;
                continue;
              }
              const reserve = await db.from("loyalty_automation_executions").insert({
                business_id: rule.business_id,
                rule_id: rule.id,
                customer_id: cust.id,
                status: "executed",
                detail: "whatsapp_queued",
                idempotency_key: dedupeKey,
              });
              if (reserve.error) {
                if (reserve.error.code === "23505") summary.rules.skipped_duplicate++;
                else summary.rules.errors++;
                continue;
              }
              const ok = await sendWhatsappToCustomer({
                businessId: rule.business_id,
                customerId: cust.id,
                phone: cust.phone,
                subject: renderedSubject,
                body: renderedBody,
                category: "promotional",
              });
              if (ok) {
                summary.rules.queued++;
                ruleExecuted++;
              } else {
                summary.rules.errors++;
              }
              continue;
            }

            // Default: send_email (plus opportunistic push when consented)
            if (!consent || !consent.promo_email || !cust.email) {
              const ins = await db.from("loyalty_automation_executions").insert({
                business_id: rule.business_id,
                rule_id: rule.id,
                customer_id: cust.id,
                status: "skipped_consent",
                detail: !cust.email ? "skipped_consent: missing email" : "skipped_consent",
                idempotency_key: dedupeKey,
              });
              if (ins.error?.code === "23505") summary.rules.skipped_duplicate++;
              else summary.rules.skipped_consent++;
              continue;
            }

            if (!smtpReady) {
              const ins = await db.from("loyalty_automation_executions").insert({
                business_id: rule.business_id,
                rule_id: rule.id,
                customer_id: cust.id,
                status: "failed",
                detail: "skipped_not_configured: SMTP/Resend not configured",
                idempotency_key: dedupeKey,
              });
              if (ins.error?.code === "23505") {
                summary.rules.skipped_duplicate++;
              } else {
                summary.rules.skipped_not_configured++;
                await logNotification({
                  businessId: rule.business_id,
                  customerId: cust.id,
                  recipient: cust.email,
                  subject: subjectTpl,
                  body: "",
                  status: "suppressed",
                  providerError: "skipped_not_configured",
                });
              }
              continue;
            }

            if (!(await isWithinWeeklyLimit(rule.business_id, cust.email, cust.id, quiet.weeklyLimit))) {
              summary.rules.skipped_duplicate++;
              continue;
            }

            // Reserve execution row first so concurrent ticks cannot duplicate sends.
            const reserve = await db.from("loyalty_automation_executions").insert({
              business_id: rule.business_id,
              rule_id: rule.id,
              customer_id: cust.id,
              status: "executed",
              detail: "queued",
              idempotency_key: dedupeKey,
            });
            if (reserve.error) {
              if (reserve.error.code === "23505") summary.rules.skipped_duplicate++;
              else summary.rules.errors++;
              continue;
            }

            const loyaltyLogId = await logNotification({
              businessId: rule.business_id,
              customerId: cust.id,
              recipient: cust.email,
              subject: renderedSubject,
              body: renderedBody,
              status: "queued",
            });
            try {
              await enqueueEmail({
                to: cust.email,
                subject: renderedSubject,
                html: toEmailHtml(renderedSubject, renderedBody, bizName),
                text: renderedBody,
                template: `loyalty_${rule.trigger_key}`,
                ...(loyaltyLogId ? { loyaltyLogId } : {}),
              });
              summary.rules.queued++;
              ruleExecuted++;
            } catch (err) {
              summary.rules.errors++;
              if (loyaltyLogId) {
                await db
                  .from("loyalty_notification_log")
                  .update({
                    status: "failed",
                    provider_error: (err instanceof Error ? err.message : String(err)).slice(0, 300),
                  })
                  .eq("id", loyaltyLogId);
              }
            }
          }

          if (ruleExecuted > 0) {
            await db
              .from("loyalty_automation_rules")
              .update({
                execution_count: Number(rule.execution_count ?? 0) + ruleExecuted,
                last_run_at: now.toISOString(),
              })
              .eq("id", rule.id)
              .eq("business_id", rule.business_id);
          }
        } catch (err) {
          summary.rules.errors++;
          summary.warnings.push(`rule ${rule.id} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  } catch (err) {
    summary.rules.errors++;
    summary.warnings.push(`rules phase failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ---------------------------------------------------------------------------
  // (b) Active occasion_calendar entries matching business/customer local MM-DD
  // ---------------------------------------------------------------------------
  try {
    const occRes = await db
      .from<OccasionRow>("occasion_calendar")
      .select("*")
      .eq("enabled", true)
      .limit(200);

    if (occRes.error) {
      if (isMissingTableError(occRes.error)) {
        summary.warnings.push("occasion_calendar not installed yet");
      } else {
        summary.occasions.errors++;
        summary.warnings.push(`occasions query failed: ${occRes.error.message}`);
      }
    } else {
      for (const occ of occRes.data ?? []) {
        const occMmdd = `${String(occ.month).padStart(2, "0")}-${String(occ.day).padStart(2, "0")}`;
        const bizMeta = await getBusinessMeta(occ.business_id);
        const bizParts = localDateParts(now, bizMeta.timezone);
        if (occMmdd !== bizParts.mmdd && occMmdd !== mmddUtc) continue;
        summary.occasions.matched++;
        try {
          const [quiet, occCustomers, consentRows] = await Promise.all([
            getQuietHours(occ.business_id),
            readAllPages<CustomerRow>((from, to) =>
              db
                .from<CustomerRow>("customers")
                .select("id, business_id, name, email, phone")
                .eq("business_id", occ.business_id)
                .order("id")
                .range(from, to),
            ),
            readAllPages<ConsentRow>((from, to) =>
              db
                .from<ConsentRow>("customer_consents")
                .select("*")
                .eq("business_id", occ.business_id)
                .order("customer_id")
                .range(from, to),
            ),
          ]);
          const bizName = bizMeta.name;
          const consents = new Map<string, ConsentRow>(
            consentRows.map((c) => [c.customer_id, c]),
          );
          const channels = occ.channels && occ.channels.length > 0 ? occ.channels : ["email"];

          for (const cust of occCustomers) {
            const consent = consents.get(cust.id);
            const parts = localDateParts(now, consent?.timezone || bizMeta.timezone);
            if (occMmdd !== parts.mmdd) continue;
            if (isQuietHour(parts.hour, quiet.quietStart, quiet.quietEnd)) {
              summary.occasions.skipped_quiet_hours++;
              continue;
            }

            if (!consent || consent.opted_out_at || !consent.festival_messages) {
              summary.occasions.skipped_consent++;
              continue;
            }

            const dedupeKey = `occasion:${occ.id}:${cust.id}:${parts.dateStr}`;
            const reserved = await reserveTxKey(
              occ.business_id,
              dedupeKey,
              `Occasion greeting: ${occ.name}`,
              { occasion_id: occ.id, customer_id: cust.id },
              "OCCASION",
            );
            if (!reserved) {
              summary.occasions.skipped_duplicate++;
              continue;
            }

            if (!(await isWithinWeeklyLimit(occ.business_id, cust.email || cust.phone || cust.name, cust.id, quiet.weeklyLimit))) {
              summary.occasions.skipped_duplicate++;
              continue;
            }

            const renderedBody = renderTemplate(
              occ.message_template || `Warm ${occ.name} wishes from {{business_name}}!`,
              {
                customer_name: cust.name,
                business_name: bizName,
                reward_offer: occ.reward_offer || "special loyalty perk",
                offer: occ.reward_offer || "special loyalty perk",
              },
            );

            let anySent = false;
            if (channels.includes("email") && consent.promo_email && cust.email) {
              if (!smtpReady) {
                summary.occasions.skipped_not_configured++;
                await logNotification({
                  businessId: occ.business_id,
                  customerId: cust.id,
                  recipient: cust.email,
                  subject: occ.name,
                  body: renderedBody,
                  status: "suppressed",
                  providerError: "skipped_not_configured",
                });
              } else {
                const loyaltyLogId = await logNotification({
                  businessId: occ.business_id,
                  customerId: cust.id,
                  recipient: cust.email,
                  subject: occ.name,
                  body: renderedBody,
                  status: "queued",
                });
                try {
                  await enqueueEmail({
                    to: cust.email,
                    subject: occ.name,
                    html: toEmailHtml(occ.name, renderedBody, bizName),
                    text: renderedBody,
                    template: "occasion_calendar",
                    ...(loyaltyLogId ? { loyaltyLogId } : {}),
                  });
                  anySent = true;
                } catch (err) {
                  summary.occasions.errors++;
                  if (loyaltyLogId) {
                    await db
                      .from("loyalty_notification_log")
                      .update({
                        status: "failed",
                        provider_error: (err instanceof Error ? err.message : String(err)).slice(0, 300),
                      })
                      .eq("id", loyaltyLogId);
                  }
                }
              }
            }
            if (channels.includes("web_push") && consent.promo_push) {
              if (
                await sendPushToCustomer({
                  businessId: occ.business_id,
                  customerId: cust.id,
                  recipientName: cust.name,
                  title: occ.name,
                  body: renderedBody,
                  category: "promotional",
                })
              ) {
                anySent = true;
              }
            }
            if (channels.includes("whatsapp") && consent.promo_whatsapp && cust.phone && waReady) {
              if (
                await sendWhatsappToCustomer({
                  businessId: occ.business_id,
                  customerId: cust.id,
                  phone: cust.phone,
                  subject: occ.name,
                  body: renderedBody,
                  category: "promotional",
                })
              ) {
                anySent = true;
              }
            }
            if (channels.includes("sms") && consent.promo_sms && cust.phone && smsReady) {
              if (
                await sendSmsToCustomer({
                  businessId: occ.business_id,
                  customerId: cust.id,
                  phone: cust.phone,
                  subject: occ.name,
                  body: renderedBody,
                  category: "promotional",
                })
              ) {
                anySent = true;
              }
            }
            if (channels.includes("in_app") && !anySent) {
              await logNotification({
                businessId: occ.business_id,
                customerId: cust.id,
                channel: "in_app",
                recipient: cust.name,
                subject: occ.name,
                body: renderedBody,
                status: "queued",
                providerError: "Customer in-app inbox not connected.",
              });
              anySent = true;
            }
            if (anySent) summary.occasions.queued++;
            else summary.occasions.skipped_consent++;
          }
        } catch (err) {
          summary.occasions.errors++;
          summary.warnings.push(`occasion ${occ.id} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  } catch (err) {
    summary.occasions.errors++;
    summary.warnings.push(`occasions phase failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ---------------------------------------------------------------------------
  // (c) StampPass loyalty_automation_settings (birthday gift, win-back, challenge reminder)
  // ---------------------------------------------------------------------------
  try {
    const spRes = await db
      .from<StampPassAutomationRow>("loyalty_automation_settings")
      .select("*")
      .limit(200);

    if (spRes.error) {
      if (isMissingTableError(spRes.error)) {
        summary.warnings.push("loyalty_automation_settings not installed yet");
      } else {
        summary.stamppass.errors++;
        summary.warnings.push(`stamppass settings query failed: ${spRes.error.message}`);
      }
    } else {
      for (const s of spRes.data ?? []) {
        const expiryDays = Math.max(0, Number(s.expire_warning_days ?? 0));
        if (
          !s.birthday_enabled &&
          !s.win_back_enabled &&
          !s.challenge_reminder_enabled &&
          expiryDays <= 0
        ) {
          continue;
        }
        summary.stamppass.businessesChecked++;
        try {
          const bizMeta = await getBusinessMeta(s.business_id);
          const bizName = bizMeta.name;
          const quietStart = Number(s.quiet_start_hour ?? 21);
          const quietEnd = Number(s.quiet_end_hour ?? 8);
          const weeklyLimit = Math.max(1, Number(s.weekly_message_limit ?? 2));
          settingsCache.set(s.business_id, { quietStart, quietEnd, weeklyLimit });

          if (s.birthday_enabled || s.win_back_enabled) {
            const [spCustomers, consentRows] = await Promise.all([
              readAllPages<CustomerRow>((from, to) =>
                db
                  .from<CustomerRow>("customers")
                  .select("id, business_id, name, email, phone, updated_at")
                  .eq("business_id", s.business_id)
                  .order("id")
                  .range(from, to),
              ),
              readAllPages<ConsentRow>((from, to) =>
                db
                  .from<ConsentRow>("customer_consents")
                  .select("*")
                  .eq("business_id", s.business_id)
                  .order("customer_id")
                  .range(from, to),
              ),
            ]);
            const consents = new Map<string, ConsentRow>(
              consentRows.map((c) => [c.customer_id, c]),
            );
            const lastVisits = s.win_back_enabled
              ? await getCustomerLastVisits(s.business_id)
              : new Map<string, number>();

            for (const cust of spCustomers) {
              const consent = consents.get(cust.id);
              const parts = localDateParts(now, consent?.timezone || bizMeta.timezone);

              if (s.birthday_enabled && mmddOfDate(consent?.birthday) === parts.mmdd) {
                const giftCode = `BD-${cust.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
                const giftKey = `sp-bday:${cust.id}:${yearUtc}`;
                const giftReserved = await reserveTxKey(
                  s.business_id,
                  giftKey,
                  `Birthday gift queued: ${cust.name}`,
                  { customer_id: cust.id, birthday_gift: s.birthday_gift, code: giftCode },
                  "BIRTHDAY",
                );
                if (giftReserved) {
                  const phoneKey = normalizeWalletPhoneKey(cust.phone);
                  let giftErr: { message: string } | null = null;
                  const insWithPhone = await db.from("loyalty_gifts").insert({
                    business_id: s.business_id,
                    card_kind: "birthday",
                    card_code: giftCode,
                    customer_name: cust.name.slice(0, 80),
                    ...(phoneKey ? { phone_key: phoneKey } : {}),
                    title: (s.birthday_gift || "Free birthday treat").slice(0, 120),
                    source: "birthday_auto",
                    expires_at: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
                  });
                  giftErr = insWithPhone.error;
                  if (giftErr && phoneKey) {
                    const fallback = await db.from("loyalty_gifts").insert({
                      business_id: s.business_id,
                      card_kind: "birthday",
                      card_code: giftCode,
                      customer_name: cust.name.slice(0, 80),
                      title: (s.birthday_gift || "Free birthday treat").slice(0, 120),
                      source: "birthday_auto",
                      expires_at: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
                    });
                    giftErr = fallback.error;
                  }
                  if (giftErr) {
                    await logNotification({
                      businessId: s.business_id,
                      customerId: cust.id,
                      recipient: cust.email || cust.phone || cust.name,
                      subject: `Birthday gift insert failed for ${cust.name}`,
                      body: s.birthday_gift || "",
                      status: "failed",
                      providerError: giftErr.message,
                    });
                  } else {
                    summary.stamppass.birthdayGiftsCreated++;
                  }
                }

                if (isQuietHour(parts.hour, quietStart, quietEnd)) {
                  summary.stamppass.skipped_quiet_hours++;
                } else if (!consent || consent.opted_out_at) {
                  summary.stamppass.skipped_consent++;
                } else {
                  const notifKey = `sp-bday-msg:${cust.id}:${yearUtc}`;
                  const canMsg = await reserveTxKey(
                    s.business_id,
                    notifKey,
                    `Birthday wish sent: ${cust.name}`,
                    { customer_id: cust.id, code: giftCode },
                    "BIRTHDAY",
                  );
                  if (!canMsg) {
                    summary.stamppass.skipped_duplicate++;
                  } else if (
                    !(await isWithinWeeklyLimit(
                      s.business_id,
                      cust.email || cust.phone || cust.name,
                      cust.id,
                      weeklyLimit,
                    ))
                  ) {
                    summary.stamppass.skipped_duplicate++;
                  } else {
                    const rawTpl =
                      s.birthday_message ||
                      "Happy Birthday {{customer_name}}! Enjoy {{gift}} at {{business_name}}.";
                    const body = `${renderTemplate(rawTpl, {
                      customer_name: cust.name,
                      business_name: bizName,
                      gift: s.birthday_gift,
                      code: giftCode,
                    })}\n\nGift code: ${giftCode} (valid for 30 days)`;
                    const subject = `Happy Birthday from ${bizName}!`;
                    let dispatched = false;
                    if (consent.promo_email && cust.email) {
                      if (!smtpReady) {
                        summary.stamppass.skipped_not_configured++;
                        await logNotification({
                          businessId: s.business_id,
                          customerId: cust.id,
                          recipient: cust.email,
                          subject,
                          body,
                          status: "suppressed",
                          providerError: "skipped_not_configured",
                        });
                      } else {
                        const loyaltyLogId = await logNotification({
                          businessId: s.business_id,
                          customerId: cust.id,
                          recipient: cust.email,
                          subject,
                          body,
                          status: "queued",
                        });
                        await enqueueEmail({
                          to: cust.email,
                          subject,
                          html: toEmailHtml(subject, body, bizName),
                          text: body,
                          template: "stamppass_birthday",
                          ...(loyaltyLogId ? { loyaltyLogId } : {}),
                        });
                        summary.stamppass.emailsQueued++;
                        dispatched = true;
                      }
                    }
                    if (consent.promo_push) {
                      if (
                        await sendPushToCustomer({
                          businessId: s.business_id,
                          customerId: cust.id,
                          recipientName: cust.name,
                          title: subject,
                          body,
                          category: "promotional",
                        })
                      ) {
                        dispatched = true;
                      }
                    }
                    if (consent.promo_whatsapp && cust.phone && waReady) {
                      if (
                        await sendWhatsappToCustomer({
                          businessId: s.business_id,
                          customerId: cust.id,
                          phone: cust.phone,
                          subject,
                          body,
                          category: "promotional",
                        })
                      ) {
                        dispatched = true;
                      }
                    }
                    if (consent.promo_sms && cust.phone && smsReady) {
                      if (
                        await sendSmsToCustomer({
                          businessId: s.business_id,
                          customerId: cust.id,
                          phone: cust.phone,
                          subject,
                          body,
                          category: "promotional",
                        })
                      ) {
                        dispatched = true;
                      }
                    }
                    if (!dispatched) summary.stamppass.skipped_consent++;
                  }
                }
              }

              if (s.win_back_enabled) {
                const winDays = Math.max(7, Number(s.win_back_days ?? 30));
                const lastTs = lastVisits.get(cust.id) ?? (cust.updated_at ? Date.parse(cust.updated_at) : NaN);
                if (Number.isFinite(lastTs) && now.getTime() - lastTs >= winDays * 86_400_000) {
                  if (isQuietHour(parts.hour, quietStart, quietEnd)) {
                    summary.stamppass.skipped_quiet_hours++;
                  } else if (!consent || consent.opted_out_at) {
                    summary.stamppass.skipped_consent++;
                  } else {
                    const winKey = `sp-winback:${cust.id}:${parts.dateStr}`;
                    const reserved = await reserveTxKey(
                      s.business_id,
                      winKey,
                      `Win-back reminder: ${cust.name}`,
                      { customer_id: cust.id },
                      "WINBACK",
                    );
                    if (!reserved) {
                      summary.stamppass.skipped_duplicate++;
                    } else if (
                      !(await isWithinWeeklyLimit(
                        s.business_id,
                        cust.email || cust.phone || cust.name,
                        cust.id,
                        weeklyLimit,
                      ))
                    ) {
                      summary.stamppass.skipped_duplicate++;
                    } else {
                      const body = renderTemplate(
                        s.win_back_message || "We miss you at {{business_name}}!",
                        { customer_name: cust.name, business_name: bizName },
                      );
                      const subject = `We miss you at ${bizName}`;
                      let dispatched = false;
                      if (consent.promo_email && cust.email) {
                        if (!smtpReady) {
                          summary.stamppass.skipped_not_configured++;
                          await logNotification({
                            businessId: s.business_id,
                            customerId: cust.id,
                            recipient: cust.email,
                            subject,
                            body,
                            status: "suppressed",
                            providerError: "skipped_not_configured",
                          });
                        } else {
                          const loyaltyLogId = await logNotification({
                            businessId: s.business_id,
                            customerId: cust.id,
                            recipient: cust.email,
                            subject,
                            body,
                            status: "queued",
                          });
                          await enqueueEmail({
                            to: cust.email,
                            subject,
                            html: toEmailHtml(subject, body, bizName),
                            text: body,
                            template: "stamppass_winback",
                            ...(loyaltyLogId ? { loyaltyLogId } : {}),
                          });
                          summary.stamppass.emailsQueued++;
                          dispatched = true;
                        }
                      }
                      if (consent.promo_push) {
                        if (
                          await sendPushToCustomer({
                            businessId: s.business_id,
                            customerId: cust.id,
                            recipientName: cust.name,
                            title: subject,
                            body,
                            category: "promotional",
                          })
                        ) {
                          dispatched = true;
                        }
                      }
                      if (consent.promo_whatsapp && cust.phone && waReady) {
                        if (
                          await sendWhatsappToCustomer({
                            businessId: s.business_id,
                            customerId: cust.id,
                            phone: cust.phone,
                            subject,
                            body,
                            category: "promotional",
                          })
                        ) {
                          dispatched = true;
                        }
                      }
                      if (consent.promo_sms && cust.phone && smsReady) {
                        if (
                          await sendSmsToCustomer({
                            businessId: s.business_id,
                            customerId: cust.id,
                            phone: cust.phone,
                            subject,
                            body,
                            category: "promotional",
                          })
                        ) {
                          dispatched = true;
                        }
                      }
                      if (!dispatched) summary.stamppass.skipped_consent++;
                    }
                  }
                }
              }
            }
          }

          if (expiryDays > 0) {
            const bizParts = localDateParts(now, bizMeta.timezone);
            if (!isQuietHour(bizParts.hour, quietStart, quietEnd)) {
              const horizonIso = new Date(now.getTime() + expiryDays * 86_400_000).toISOString();
              const nowIso = now.toISOString();
              const [expPacks, expVouchers, expAccounts, expGifts, custLookup, consentLookup] =
                await Promise.all([
                  db
                    .from<{ id: string; customer_id: string | null; phone_key: string | null; name: string; expires_at: string }>(
                      "loyalty_visit_packs",
                    )
                    .select("id, customer_id, phone_key, name, expires_at")
                    .eq("business_id", s.business_id)
                    .eq("status", "active")
                    .gt("expires_at", nowIso)
                    .lte("expires_at", horizonIso)
                    .limit(100),
                  db
                    .from<{ id: string; customer_id: string | null; phone_key: string | null; code: string; title: string; expires_at: string }>(
                      "customer_vouchers",
                    )
                    .select("id, customer_id, phone_key, code, title, expires_at")
                    .eq("business_id", s.business_id)
                    .eq("status", "active")
                    .gt("expires_at", nowIso)
                    .lte("expires_at", horizonIso)
                    .limit(100),
                  db
                    .from<{ id: string; customer_id: string | null; code: string; card_type: string; expires_at: string }>(
                      "loyalty_accounts",
                    )
                    .select("id, customer_id, code, card_type, expires_at")
                    .eq("business_id", s.business_id)
                    .eq("status", "active")
                    .gt("expires_at", nowIso)
                    .lte("expires_at", horizonIso)
                    .limit(100),
                  db
                    .from<{ id: string; customer_name: string; phone_key?: string | null; card_code: string; title: string; expires_at: string }>(
                      "loyalty_gifts",
                    )
                    .select("id, customer_name, card_code, title, expires_at")
                    .eq("business_id", s.business_id)
                    .is("redeemed_at", null)
                    .gt("expires_at", nowIso)
                    .lte("expires_at", horizonIso)
                    .limit(100),
                  readAllPages<CustomerRow>((from, to) =>
                    db
                      .from<CustomerRow>("customers")
                      .select("id, business_id, name, email, phone")
                      .eq("business_id", s.business_id)
                      .order("id")
                      .range(from, to),
                  ),
                  readAllPages<ConsentRow>((from, to) =>
                    db
                      .from<ConsentRow>("customer_consents")
                      .select("*")
                      .eq("business_id", s.business_id)
                      .order("customer_id")
                      .range(from, to),
                  ),
                ]);

              const custById = new Map(custLookup.map((c) => [c.id, c]));
              const custIdByPhone = new Map<string, string>();
              for (const c of custLookup) {
                const pk = normalizeWalletPhoneKey(c.phone);
                if (pk && !custIdByPhone.has(pk)) custIdByPhone.set(pk, c.id);
              }
              const resolveCustId = (cid: string | null | undefined, pk?: string | null): string | null => {
                if (cid && custById.has(cid)) return cid;
                const norm = normalizeWalletPhoneKey(pk);
                return norm ? (custIdByPhone.get(norm) ?? null) : null;
              };
              const consentById = new Map(consentLookup.map((c) => [c.customer_id, c]));
              const expiryItems: Array<{
                kind: string;
                id: string;
                customerId: string | null;
                name: string;
                label: string;
                expiresAt: string;
              }> = [];
              for (const p of expPacks.data ?? []) {
                const cid = resolveCustId(p.customer_id, p.phone_key);
                expiryItems.push({
                  kind: "pack",
                  id: p.id,
                  customerId: cid,
                  name: custById.get(cid ?? "")?.name ?? p.name ?? "Member",
                  label: p.name || "Visit pack",
                  expiresAt: p.expires_at,
                });
              }
              for (const v of expVouchers.data ?? []) {
                const cid = resolveCustId(v.customer_id, v.phone_key);
                expiryItems.push({
                  kind: "voucher",
                  id: v.id,
                  customerId: cid,
                  name: custById.get(cid ?? "")?.name ?? "Member",
                  label: v.title || `Voucher ${v.code}`,
                  expiresAt: v.expires_at,
                });
              }
              for (const a of expAccounts.data ?? []) {
                const cid = resolveCustId(a.customer_id);
                const typeLabel = ACCOUNT_TYPE_LABEL.get(a.card_type) ?? "Loyalty card";
                expiryItems.push({
                  kind: "account",
                  id: a.id,
                  customerId: cid,
                  name: custById.get(cid ?? "")?.name ?? "Member",
                  label: `${typeLabel} ${a.code}`,
                  expiresAt: a.expires_at,
                });
              }
              for (const g of expGifts.data ?? []) {
                const cid = resolveCustId(null, g.phone_key);
                expiryItems.push({
                  kind: "gift",
                  id: g.id,
                  customerId: cid,
                  name: custById.get(cid ?? "")?.name ?? g.customer_name ?? g.card_code,
                  label: g.title || `Gift ${g.card_code}`,
                  expiresAt: g.expires_at,
                });
              }

              for (const item of expiryItems) {
                const expKey = `sp-expiry:${item.kind}:${item.id}:${item.expiresAt.slice(0, 10)}`;
                const reserved = await reserveTxKey(
                  s.business_id,
                  expKey,
                  `Expiry reminder: ${item.label}`,
                  { kind: item.kind, item_id: item.id, customer_id: item.customerId },
                  "EXPIRY",
                );
                if (!reserved) continue;
                const cust = item.customerId ? custById.get(item.customerId) : undefined;
                const con = item.customerId ? consentById.get(item.customerId) : undefined;
                const subject = `Your ${item.label} expires soon`;
                const body = `Hi ${item.name}, your ${item.label} at ${bizName} expires on ${item.expiresAt.slice(0, 10)}. Visit soon so you don't miss it!`;
                await logNotification({
                  businessId: s.business_id,
                  customerId: item.customerId,
                  channel: "in_app",
                  category: "transactional",
                  recipient: cust?.email || item.name,
                  subject,
                  body,
                  status: "queued",
                });
                if (cust?.email && smtpReady && !con?.opted_out_at) {
                  await enqueueEmail({
                    to: cust.email,
                    subject,
                    html: toEmailHtml(subject, body, bizName),
                    text: body,
                    template: "loyalty_expiry_warning",
                  });
                }
                if (cust && con?.promo_push && !con?.opted_out_at) {
                  await sendPushToCustomer({
                    businessId: s.business_id,
                    customerId: cust.id,
                    recipientName: cust.name,
                    title: subject,
                    body,
                    category: "transactional",
                  });
                }
                summary.stamppass.expiryAlertsLogged =
                  (summary.stamppass.expiryAlertsLogged ?? 0) + 1;
              }
            }
          }

          if (s.challenge_reminder_enabled) {
            const bizParts = localDateParts(now, bizMeta.timezone);
            if (isQuietHour(bizParts.hour, quietStart, quietEnd)) {
              summary.stamppass.skipped_quiet_hours++;
            } else {
              const progsRes = await db
                .from<ChallengeProgramRow>("loyalty_challenge_programs")
                .select("*")
                .eq("business_id", s.business_id)
                .eq("active", true);
              const dueProgs = (progsRes.data ?? []).filter(
                (p) => p.reminder_hour !== null && bizParts.hour >= Number(p.reminder_hour),
              );
              for (const prog of dueProgs) {
                const cardsRes = await db
                  .from<ChallengeCardRow>("loyalty_challenge_cards")
                  .select("*")
                  .eq("program_id", prog.id)
                  .eq("frozen", false)
                  .limit(200);
                for (const card of cardsRes.data ?? []) {
                  const progress: ChallengeProgress = card.progress ?? {};
                  if (progress.reminded === bizParts.dateStr) {
                    summary.stamppass.skipped_duplicate++;
                    continue;
                  }
                  const atRisk = streakEndsTonight({
                    rules: {
                      days: Number(prog.days),
                      restPer: prog.rest_per,
                      restDays: Number(prog.rest_days),
                      closedDays: prog.closed_days ?? [],
                    },
                    progress,
                    balance: Number(card.balance),
                    todayStr: bizParts.dateStr,
                  });
                  if (!atRisk) continue;

                  const recipient = card.customer_name || card.code;
                  if (!(await isWithinWeeklyLimit(s.business_id, recipient, null, weeklyLimit))) {
                    summary.stamppass.skipped_duplicate++;
                    continue;
                  }

                  const key = `sp-chal-rem:${card.id}:${bizParts.dateStr}`;
                  const reserved = await reserveTxKey(
                    s.business_id,
                    key,
                    `Challenge streak reminder: ${prog.name}`,
                    { card_id: card.id, program_id: prog.id, status: "logged" },
                    card.code,
                  );
                  if (!reserved) {
                    summary.stamppass.skipped_duplicate++;
                    continue;
                  }

                  await db
                    .from("loyalty_challenge_cards")
                    .update({
                      progress: { ...progress, reminded: bizParts.dateStr },
                      updated_at: now.toISOString(),
                    })
                    .eq("id", card.id);
                  const subject = `Keep your ${prog.name} streak alive`;
                  const body = `Day ${Number(card.balance) + 1} of ${prog.days}: check in tonight to keep your streak towards "${prog.reward}".`;
                  // Link to CRM customer by phone_key to deliver Web Push / Email if consented.
                  let matchedCust: CustomerRow | undefined;
                  let matchedConsent: ConsentRow | undefined;
                  const cardPhoneKey = normalizeWalletPhoneKey(card.phone_key);
                  if (cardPhoneKey) {
                    const custRes = await db
                      .from<CustomerRow>("customers")
                      .select("id, business_id, name, email, phone")
                      .eq("business_id", s.business_id)
                      .eq("phone_key", cardPhoneKey)
                      .limit(1)
                      .maybeSingle();
                    if (custRes.data) {
                      matchedCust = custRes.data;
                      const conRes = await db
                        .from<ConsentRow>("customer_consents")
                        .select("*")
                        .eq("business_id", s.business_id)
                        .eq("customer_id", matchedCust.id)
                        .maybeSingle();
                      if (conRes.data) matchedConsent = conRes.data;
                    }
                  }
                  await logNotification({
                    businessId: s.business_id,
                    customerId: matchedCust?.id ?? null,
                    channel: "in_app",
                    category: "transactional",
                    recipient,
                    subject,
                    body,
                    status: "queued",
                  });
                  if (matchedCust && matchedConsent && !matchedConsent.opted_out_at) {
                    if (matchedConsent.promo_push) {
                      await sendPushToCustomer({
                        businessId: s.business_id,
                        customerId: matchedCust.id,
                        recipientName: matchedCust.name,
                        title: subject,
                        body,
                        category: "transactional",
                      });
                    }
                    if (matchedConsent.promo_email && matchedCust.email && smtpReady) {
                      const loyaltyLogId = await logNotification({
                        businessId: s.business_id,
                        customerId: matchedCust.id,
                        channel: "email",
                        category: "transactional",
                        recipient: matchedCust.email,
                        subject,
                        body,
                        status: "queued",
                      });
                      await enqueueEmail({
                        to: matchedCust.email,
                        subject,
                        html: toEmailHtml(subject, body, bizName),
                        text: body,
                        template: "challenge_streak_reminder",
                        ...(loyaltyLogId ? { loyaltyLogId } : {}),
                      });
                    }
                  }
                  summary.stamppass.challengeRemindersLogged++;
                }
              }
            }
          }
        } catch (err) {
          summary.stamppass.errors++;
          summary.warnings.push(`stamppass ${s.business_id} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  } catch (err) {
    summary.stamppass.errors++;
    summary.warnings.push(`stamppass phase failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  // ---------------------------------------------------------------------------
  // (d) recurring_billing_plans due today (creates draft invoice — NEVER settled payments!)
  // ---------------------------------------------------------------------------
  try {
    const plansRes = await db
      .from<RecurringPlanRow>("recurring_billing_plans")
      .select("*")
      .eq("status", "active")
      .lte("next_bill_date", dateUtc)
      .order("next_bill_date", { ascending: true })
      .limit(100);

    if (plansRes.error) {
      if (isMissingTableError(plansRes.error)) {
        summary.warnings.push("recurring_billing_plans not installed yet");
      } else {
        summary.billing.errors++;
        summary.warnings.push(`recurring billing query failed: ${plansRes.error.message}`);
      }
    } else {
      for (const plan of plansRes.data ?? []) {
        summary.billing.duePlans++;
        try {
          const marker = `[recurring:${plan.id}:${plan.next_bill_date}]`;
          const existingRes = await db
            .from<{ id: string }>("invoices")
            .select("id")
            .eq("business_id", plan.business_id)
            .eq("notes", marker)
            .limit(1)
            .maybeSingle();

          if (existingRes.data) {
            summary.billing.skipped_duplicate++;
            continue;
          }

          const subtotal = roundMoney(Number(plan.amount));
          const taxRate = Math.max(0, Number(plan.tax_rate || 0));
          const taxTotal = roundMoney((subtotal * taxRate) / 100);
          const total = roundMoney(subtotal + taxTotal);
          const dateCompact = plan.next_bill_date.replace(/-/g, "");
          const shortRef = `${plan.id.replace(/-/g, "").slice(0, 6).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
          const invoiceNumber = `REC-${dateCompact}-${shortRef}`;

          const planMeta = await getBusinessMeta(plan.business_id);
          const billCurrency = (plan.currency || planMeta.currency).toUpperCase();
          const invInsert = await db.from("invoices").insert({
            business_id: plan.business_id,
            number: invoiceNumber,
            kind: "invoice",
            status: "draft",
            customer_name: plan.customer_name,
            issue_date: plan.next_bill_date,
            due_date: plan.next_bill_date,
            currency: billCurrency,
            subtotal,
            tax_total: taxTotal,
            total,
            amount_paid: 0,
            balance: total,
            items: [
              {
                name: plan.title,
                qty: 1,
                price: subtotal,
                tax: taxRate,
              },
            ],
            notes: marker,
          });

          if (invInsert.error) {
            if (isMissingTableError(invInsert.error)) {
              summary.warnings.push("invoices table not available for recurring billing");
              break;
            }
            summary.billing.errors++;
            summary.warnings.push(`invoice insert failed for plan ${plan.id}: ${invInsert.error.message}`);
            continue;
          }

          summary.billing.draftInvoicesCreated++;

          const nextDate = nextBillingDate(plan.next_bill_date, plan.cadence);
          await db
            .from("recurring_billing_plans")
            .update({
              cycles_completed: Number(plan.cycles_completed ?? 0) + 1,
              next_bill_date: nextDate,
              last_billed_at: now.toISOString(),
            })
            .eq("id", plan.id)
            .eq("business_id", plan.business_id);

          if (plan.customer_email?.trim()) {
            if (!smtpReady) {
              summary.billing.skipped_not_configured++;
            } else {
              const bizName = await getBusinessName(plan.business_id);
              const subject = `Draft invoice ${invoiceNumber} — ${plan.title}`;
              const body = `Hi ${plan.customer_name},\n\nYour recurring invoice ${invoiceNumber} (${plan.title}) for ${plan.currency.toUpperCase()} ${total.toFixed(2)} has been prepared as a draft. Payment has not been charged automatically.\n\nNext scheduled date: ${nextDate}`;
              await enqueueEmail({
                to: plan.customer_email.trim(),
                subject,
                html: toEmailHtml(subject, body, bizName),
                text: body,
                template: "recurring_invoice_draft",
              });
              summary.billing.emailsQueued++;
            }
          }
        } catch (err) {
          summary.billing.errors++;
          summary.warnings.push(`plan ${plan.id} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  } catch (err) {
    summary.billing.errors++;
    summary.warnings.push(`billing phase failed: ${err instanceof Error ? err.message : String(err)}`);
  }

  return summary;
}
