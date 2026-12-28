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
        .eq("status", "queued")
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

  const settingsCache = new Map<string, { quietStart: number; quietEnd: number }>();
  const getQuietHours = async (businessId: string): Promise<{ quietStart: number; quietEnd: number }> => {
    const cached = settingsCache.get(businessId);
    if (cached) return cached;
    const res = await db
      .from<{ quiet_start_hour: number; quiet_end_hour: number }>("loyalty_automation_settings")
      .select("quiet_start_hour, quiet_end_hour")
      .eq("business_id", businessId)
      .maybeSingle();
    const pair = {
      quietStart: Number(res.data?.quiet_start_hour ?? 21),
      quietEnd: Number(res.data?.quiet_end_hour ?? 8),
    };
    settingsCache.set(businessId, pair);
    return pair;
  };

  const getCustomerLastVisits = async (businessId: string): Promise<Map<string, number>> => {
    const map = new Map<string, number>();
    let missingTable = false;
    const visits = await readAllPages<VisitRow>(async (from, to) => {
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
    });
    if (missingTable) return map;
    for (const v of visits) {
      if (!v.customer_id) continue;
      const ts = Date.parse(v.visited_at);
      if (!Number.isFinite(ts)) continue;
      const prev = map.get(v.customer_id);
      if (prev === undefined || ts > prev) map.set(v.customer_id, ts);
    }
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
    status: "queued" | "suppressed" | "failed";
    providerError?: string | null;
  }) => {
    try {
      const res = await db.from("loyalty_notification_log").insert({
        business_id: row.businessId,
        customer_id: row.customerId ?? null,
        channel: row.channel ?? "email",
        category: row.category ?? "promotional",
        recipient: row.recipient.slice(0, 255),
        subject: row.subject.slice(0, 240),
        body: row.body.slice(0, 1500),
        status: row.status,
        provider_error: row.providerError ? row.providerError.slice(0, 300) : null,
      });
      if (res.error) {
        console.error("Failed to insert loyalty_notification_log", res.error.message);
      }
    } catch (err) {
      console.error("Failed to insert loyalty_notification_log", err instanceof Error ? err.message : err);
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

            if (!consent || consent.opted_out_at || !consent.promo_email || !cust.email) {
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

            const renderedBody = renderTemplate(template, {
              customer_name: cust.name,
              business_name: bizName,
            });
            const renderedSubject = renderTemplate(subjectTpl, {
              customer_name: cust.name,
              business_name: bizName,
            });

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

            try {
              await enqueueEmail({
                to: cust.email,
                subject: renderedSubject,
                html: toEmailHtml(renderedSubject, renderedBody, bizName),
                text: renderedBody,
                template: `loyalty_${rule.trigger_key}`,
              });
              await logNotification({
                businessId: rule.business_id,
                customerId: cust.id,
                recipient: cust.email,
                subject: renderedSubject,
                body: renderedBody,
                status: "queued",
              });
              summary.rules.queued++;
              ruleExecuted++;
            } catch (err) {
              summary.rules.errors++;
              await logNotification({
                businessId: rule.business_id,
                customerId: cust.id,
                recipient: cust.email,
                subject: renderedSubject,
                body: renderedBody,
                status: "failed",
                providerError: err instanceof Error ? err.message : String(err),
              });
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
  // (b) Active occasion_calendar entries matching today's MM-DD
  // ---------------------------------------------------------------------------
  try {
    const monthUtc = now.getUTCMonth() + 1;
    const dayUtc = now.getUTCDate();
    const occRes = await db
      .from<OccasionRow>("occasion_calendar")
      .select("*")
      .eq("enabled", true)
      .eq("month", monthUtc)
      .eq("day", dayUtc)
      .limit(100);

    if (occRes.error) {
      if (isMissingTableError(occRes.error)) {
        summary.warnings.push("occasion_calendar not installed yet");
      } else {
        summary.occasions.errors++;
        summary.warnings.push(`occasions query failed: ${occRes.error.message}`);
      }
    } else {
      for (const occ of occRes.data ?? []) {
        summary.occasions.matched++;
        try {
          const [bizName, quiet, occCustomers, consentRows] = await Promise.all([
            getBusinessName(occ.business_id),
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
          const consents = new Map<string, ConsentRow>(
            consentRows.map((c) => [c.customer_id, c]),
          );
          const channels = occ.channels ?? ["email"];
          if (!channels.includes("email")) continue;

          for (const cust of occCustomers) {
            const consent = consents.get(cust.id);
            const parts = localDateParts(now, consent?.timezone);
            if (isQuietHour(parts.hour, quiet.quietStart, quiet.quietEnd)) {
              summary.occasions.skipped_quiet_hours++;
              continue;
            }

            if (
              !consent ||
              consent.opted_out_at ||
              !consent.promo_email ||
              !consent.festival_messages ||
              !cust.email
            ) {
              summary.occasions.skipped_consent++;
              continue;
            }

            const dedupeKey = `occasion:${occ.id}:${cust.id}:${dateUtc}`;
            const reserved = await reserveTxKey(
              occ.business_id,
              dedupeKey,
              `Occasion greeting: ${occ.name}`,
              { occasion_id: occ.id, customer_id: cust.id, status: smtpReady ? "queued" : "skipped_not_configured" },
              "OCCASION",
            );
            if (!reserved) {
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
              continue;
            }

            try {
              await enqueueEmail({
                to: cust.email,
                subject: occ.name,
                html: toEmailHtml(occ.name, renderedBody, bizName),
                text: renderedBody,
                template: "occasion_calendar",
              });
              await logNotification({
                businessId: occ.business_id,
                customerId: cust.id,
                recipient: cust.email,
                subject: occ.name,
                body: renderedBody,
                status: "queued",
              });
              summary.occasions.queued++;
            } catch (err) {
              summary.occasions.errors++;
              await logNotification({
                businessId: occ.business_id,
                customerId: cust.id,
                recipient: cust.email,
                subject: occ.name,
                body: renderedBody,
                status: "failed",
                providerError: err instanceof Error ? err.message : String(err),
              });
            }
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
        if (!s.birthday_enabled && !s.win_back_enabled && !s.challenge_reminder_enabled) continue;
        summary.stamppass.businessesChecked++;
        try {
          const bizMeta = await getBusinessMeta(s.business_id);
          const bizName = bizMeta.name;
          const quietStart = Number(s.quiet_start_hour ?? 21);
          const quietEnd = Number(s.quiet_end_hour ?? 8);
          const weeklyLimit = Math.max(1, Number(s.weekly_message_limit ?? 2));
          settingsCache.set(s.business_id, { quietStart, quietEnd });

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
              const parts = localDateParts(now, consent?.timezone);

              if (s.birthday_enabled && mmddOfDate(consent?.birthday) === parts.mmdd) {
                if (isQuietHour(parts.hour, quietStart, quietEnd)) {
                  summary.stamppass.skipped_quiet_hours++;
                } else {
                  const giftKey = `sp-bday:${cust.id}:${yearUtc}`;
                  const reserved = await reserveTxKey(
                    s.business_id,
                    giftKey,
                    `Birthday gift queued: ${cust.name}`,
                    { customer_id: cust.id, birthday_gift: s.birthday_gift },
                    "BIRTHDAY",
                  );
                  if (!reserved) {
                    summary.stamppass.skipped_duplicate++;
                  } else {
                    const { error: giftErr } = await db.from("loyalty_gifts").insert({
                      business_id: s.business_id,
                      card_kind: "birthday",
                      card_code: `BD-${cust.id.replace(/-/g, "").slice(0, 6).toUpperCase()}`,
                      customer_name: cust.name.slice(0, 80),
                      title: (s.birthday_gift || "Free birthday treat").slice(0, 120),
                      source: "birthday_auto",
                      expires_at: new Date(now.getTime() + 30 * 86_400_000).toISOString(),
                    });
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
                      continue;
                    }
                    summary.stamppass.birthdayGiftsCreated++;

                    if (!consent || consent.opted_out_at || !consent.promo_email || !cust.email) {
                      summary.stamppass.skipped_consent++;
                    } else if (!smtpReady) {
                      summary.stamppass.skipped_not_configured++;
                      await logNotification({
                        businessId: s.business_id,
                        customerId: cust.id,
                        recipient: cust.email,
                        subject: `Happy Birthday from ${bizName}!`,
                        body: s.birthday_message,
                        status: "suppressed",
                        providerError: "skipped_not_configured",
                      });
                    } else if (!(await isWithinWeeklyLimit(s.business_id, cust.email, cust.id, weeklyLimit))) {
                      summary.stamppass.skipped_duplicate++;
                    } else {
                      const body = renderTemplate(
                        s.birthday_message || "Happy Birthday {{customer_name}}!",
                        { customer_name: cust.name, business_name: bizName, gift: s.birthday_gift },
                      );
                      await enqueueEmail({
                        to: cust.email,
                        subject: `Happy Birthday from ${bizName}!`,
                        html: toEmailHtml(`Happy Birthday from ${bizName}!`, body, bizName),
                        text: body,
                        template: "stamppass_birthday",
                      });
                      await logNotification({
                        businessId: s.business_id,
                        customerId: cust.id,
                        recipient: cust.email,
                        subject: `Happy Birthday from ${bizName}!`,
                        body,
                        status: "queued",
                      });
                      summary.stamppass.emailsQueued++;
                    }
                  }
                }
              }

              if (s.win_back_enabled) {
                const winDays = Math.max(7, Number(s.win_back_days ?? 30));
                const lastTs = lastVisits.get(cust.id) ?? (cust.updated_at ? Date.parse(cust.updated_at) : NaN);
                if (Number.isFinite(lastTs) && now.getTime() - lastTs >= winDays * 86_400_000) {
                  if (isQuietHour(parts.hour, quietStart, quietEnd)) {
                    summary.stamppass.skipped_quiet_hours++;
                  } else if (!consent || consent.opted_out_at || !consent.promo_email || !cust.email) {
                    summary.stamppass.skipped_consent++;
                  } else {
                    const winKey = `sp-winback:${cust.id}:${parts.dateStr}`;
                    const reserved = await reserveTxKey(
                      s.business_id,
                      winKey,
                      `Win-back reminder: ${cust.name}`,
                      { customer_id: cust.id, status: smtpReady ? "queued" : "skipped_not_configured" },
                      "WINBACK",
                    );
                    if (!reserved) {
                      summary.stamppass.skipped_duplicate++;
                    } else if (!smtpReady) {
                      summary.stamppass.skipped_not_configured++;
                      await logNotification({
                        businessId: s.business_id,
                        customerId: cust.id,
                        recipient: cust.email,
                        subject: `We miss you at ${bizName}`,
                        body: s.win_back_message,
                        status: "suppressed",
                        providerError: "skipped_not_configured",
                      });
                    } else if (!(await isWithinWeeklyLimit(s.business_id, cust.email, cust.id, weeklyLimit))) {
                      summary.stamppass.skipped_duplicate++;
                    } else {
                      const body = renderTemplate(
                        s.win_back_message || "We miss you at {{business_name}}!",
                        { customer_name: cust.name, business_name: bizName },
                      );
                      await enqueueEmail({
                        to: cust.email,
                        subject: `We miss you at ${bizName}`,
                        html: toEmailHtml(`We miss you at ${bizName}`, body, bizName),
                        text: body,
                        template: "stamppass_winback",
                      });
                      await logNotification({
                        businessId: s.business_id,
                        customerId: cust.id,
                        recipient: cust.email,
                        subject: `We miss you at ${bizName}`,
                        body,
                        status: "queued",
                      });
                      summary.stamppass.emailsQueued++;
                    }
                  }
                }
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
                  await logNotification({
                    businessId: s.business_id,
                    channel: "in_app",
                    category: "transactional",
                    recipient,
                    subject: `Keep your ${prog.name} streak alive`,
                    body: `Day ${Number(card.balance) + 1} of ${prog.days}: check in tonight to keep your streak towards "${prog.reward}".`,
                    status: "queued",
                  });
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
