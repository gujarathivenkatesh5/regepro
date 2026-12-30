// Unified Master Admin Log Clear, Force Delete & Auto-Clear Retention server functions.
// Covers every operational, audit, tracking, AI, QR, NFC, loyalty, voucher, email & job log.
// Financial balance ledgers, ID reservations, legal holds & deletion_audit_logs stay protected.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { getPg, pgConfigured } from "./pg.server";
import { asUntypedDb, type UntypedQueryBuilder } from "./untyped-db";

export type LogRetentionRow = {
  log_key: string;
  label: string;
  module_group: string;
  description: string;
  retention_days: number;
  auto_clear_enabled: boolean;
  last_auto_cleared_at: string | null;
  last_deleted_count: number;
  updated_at: string;
  row_count: number;
};

export type LogRetentionSettingRow = LogRetentionRow;

export type LogCleanupRunRow = {
  id: string;
  actor_id: string | null;
  log_key: string;
  mode: string;
  older_than_days: number | null;
  deleted_count: number;
  protected_count: number;
  reason: string;
  created_at: string;
};

export type LogRetentionCatalogEntry = {
  label: string;
  module_group: string;
  description: string;
  retention_days: number;
  auto_clear_enabled: boolean;
  supportsForceDelete: boolean;
};

export const LOG_RETENTION_CATALOG = {
  audit_logs: {
    label: "Platform Activity & Audit Log",
    module_group: "Platform & Security",
    description: "Admin and business activity events (deletion_audit_logs remains immutable).",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  login_attempts: {
    label: "Login Attempt Rate-Limit Log",
    module_group: "Platform & Security",
    description: "IP/identifier throttling rows for password & wallet logins.",
    retention_days: 14,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  ai_call_logs: {
    label: "AI Request & Lifecycle Logs",
    module_group: "AI Provider Hub",
    description: "Rolls up billing totals into ai_usage_rollups and protects current-month billable calls.",
    retention_days: 90,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  ai_requests: {
    label: "Public AI Draft Rate-Limit Log",
    module_group: "AI Provider Hub",
    description: "Hashed visitor rate-limit records for public AI drafting.",
    retention_days: 30,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  bulk_qr_events: {
    label: "Bulk QR Activity & Scan Events",
    module_group: "Bulk QR",
    description: "Invitation opens, handoffs, resends, profile views, clicks & exports.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  bulk_qr_attempts: {
    label: "Bulk QR Rate-Limit Attempts",
    module_group: "Bulk QR",
    description: "Anti-abuse attempt logs for public QR claiming.",
    retention_days: 30,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  admin_notifications: {
    label: "Admin Notifications Inbox",
    module_group: "Bulk QR",
    description: "Notifications bell feed for registrations, leads & enquiries.",
    retention_days: 60,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  smart_scan_events: {
    label: "Smart QR & NFC Scan Events",
    module_group: "Smart NFC & QR",
    description: "QR scan and NFC tap telemetry from /s/<code>.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  smart_code_history: {
    label: "Smart QR Lifecycle History",
    module_group: "Smart NFC & QR",
    description: "Assignment, lock, target change and unlink event log.",
    retention_days: 365,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  nfc_encoding_logs: {
    label: "NFC Encoding Logs",
    module_group: "Smart NFC & QR",
    description: "Hardware NFC write/verify operation records.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  fraud_events: {
    label: "Growth Fraud Review Queue",
    module_group: "Growth & Revenue",
    description: "Flagged referral/coupon fraud review events.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  growth_events: {
    label: "Customer Funnel & QR Events",
    module_group: "Growth & Revenue",
    description: "Review page views, QR scans, card views, landing clicks & CTA events.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  brand_events: {
    label: "Brand Campaign Events",
    module_group: "Growth & Revenue",
    description: "ReviewGeniePro /go/<code> QR scans & brand CTA events.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  promotion_events: {
    label: "Promotion Offer Events",
    module_group: "Vouchers & Coupons",
    description: "Public promotion offer shares and views.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  offer_share_events: {
    label: "Voucher & Coupon Share Logs",
    module_group: "Vouchers & Coupons",
    description: "Share, copy, download, email & /register?code= view events.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  coupon_attempts: {
    label: "Coupon Failed-Attempt Log",
    module_group: "Vouchers & Coupons",
    description: "Rate-limit logs for incorrect coupon/voucher attempts.",
    retention_days: 30,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  coupon_notice_log: {
    label: "Coupon Expiry Notice Log",
    module_group: "Vouchers & Coupons",
    description: "Deduplication log for expiry reminder notices.",
    retention_days: 90,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  affiliate_link_clicks: {
    label: "Affiliate Link Click Log",
    module_group: "Growth & Revenue",
    description: "Daily unique clicks on approved affiliate links.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  referral_link_clicks: {
    label: "Business & Org Referral Clicks",
    module_group: "Growth & Revenue",
    description: "Daily unique clicks on REF-, GRP-, AGY-, ENT- links.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  ad_event_deliveries: {
    label: "Ad Conversion Delivery Logs",
    module_group: "Growth & Revenue",
    description: "Meta/Google server-side conversion delivery attempts.",
    retention_days: 60,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  ad_conversion_events: {
    label: "Ad Conversion Events",
    module_group: "Growth & Revenue",
    description: "Recorded server-side conversion events for ad platforms.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  wallet_integration_log: {
    label: "Wallet Pass Integration Log",
    module_group: "Loyalty & Wallets",
    description: "Google & Apple Wallet sync diagnostic logs.",
    retention_days: 60,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  loyalty_notification_log: {
    label: "Loyalty Notification Log",
    module_group: "Loyalty & Wallets",
    description: "Footfall, retention & pass reminder send logs.",
    retention_days: 90,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  loyalty_counter_scans: {
    label: "Loyalty Counter QR Scan Log",
    module_group: "Loyalty & Wallets",
    description: "Live counter rotating-QR claim attempts.",
    retention_days: 90,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  loyalty_share_events: {
    label: "Loyalty Share & Join Events",
    module_group: "Loyalty & Wallets",
    description: "Channel-tracked /join, Share Kit, card/pack/voucher view events.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  geofence_events: {
    label: "Geofence Evaluation Log",
    module_group: "Loyalty & Wallets",
    description: "Manual & foreground proximity gate evaluations.",
    retention_days: 60,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  loyalty_automation_executions: {
    label: "Loyalty Automation Execution Log",
    module_group: "Loyalty & Wallets",
    description: "Birthday, win-back & reminder run logs.",
    retention_days: 90,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  review_response_history: {
    label: "AI Review Reply History",
    module_group: "Reviews & Replies",
    description: "Generated, edited & posted review reply draft logs.",
    retention_days: 365,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  email_logs: {
    label: "Transactional Email Logs",
    module_group: "Email & Integrations",
    description: "SMTP & Resend delivery logs with provider & error details.",
    retention_days: 90,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  api_error_logs: {
    label: "API Error Logs",
    module_group: "Email & Integrations",
    description: "Captured server/API error events & resolution status.",
    retention_days: 60,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  api_health_checks: {
    label: "API Health Check Log",
    module_group: "Email & Integrations",
    description: "Endpoint probe results & response latency history.",
    retention_days: 30,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  webhook_deliveries: {
    label: "Webhook Delivery Logs",
    module_group: "Email & Integrations",
    description: "Outbound webhook delivery attempts & status codes.",
    retention_days: 60,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  background_job_runs: {
    label: "Background Worker Job Runs",
    module_group: "Email & Integrations",
    description: "BullMQ scheduled job run summaries & timings.",
    retention_days: 30,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  url_redirect_hits: {
    label: "Short URL Redirect Hits",
    module_group: "Email & Integrations",
    description: "Daily aggregated redirect hit rows.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  icon_generation_log: {
    label: "Icon Generation Logs",
    module_group: "AI Provider Hub",
    description: "AI icon studio generation attempts & timing logs.",
    retention_days: 90,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  auth_otp_challenges: {
    label: "Expired Login OTP Challenges",
    module_group: "Platform & Security",
    description: "Consumed or expired hashed OTP challenge records.",
    retention_days: 1,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  automation_runs: {
    label: "Workflow Automation Runs",
    module_group: "Email & Integrations",
    description: "Executed business automation workflow run logs and statuses.",
    retention_days: 60,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  ai_model_sync_runs: {
    label: "AI Model Sync Runs",
    module_group: "AI Provider Hub",
    description: "Scheduled and manual provider model catalogue sync history.",
    retention_days: 60,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  ai_model_test_runs: {
    label: "AI Model Verification Test Runs",
    module_group: "AI Provider Hub",
    description: "Batch model verification and key health test run records.",
    retention_days: 60,
    auto_clear_enabled: true,
    supportsForceDelete: true,
  },
  log_cleanup_runs: {
    label: "Platform Log Cleanup History",
    module_group: "Platform & Security",
    description: "Audit history of manual and auto-clear platform log cleanup runs.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  ai_log_cleanup_runs: {
    label: "AI Log Cleanup History",
    module_group: "AI Provider Hub",
    description: "History of AI call log cleanup and rollup batches.",
    retention_days: 180,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
  attendance_qr_events: {
    label: "Attendance QR Scan Events",
    module_group: "Platform & Security",
    description: "Live counter and terminal attendance QR scan acceptance & refusal events.",
    retention_days: 90,
    auto_clear_enabled: false,
    supportsForceDelete: true,
  },
} satisfies Record<string, LogRetentionCatalogEntry>;

export type AllowedLogKey = keyof typeof LOG_RETENTION_CATALOG;

export const ALLOWED_LOG_TABLES: Record<string, string> = Object.fromEntries(
  Object.keys(LOG_RETENTION_CATALOG).map((k) => [k, k]),
);

export const ALLOWED_LOG_KEYS: readonly AllowedLogKey[] = Object.keys(
  LOG_RETENTION_CATALOG,
) as AllowedLogKey[];

const CATALOG_MAP: Record<string, LogRetentionCatalogEntry> = LOG_RETENTION_CATALOG;

const DIRECT_CLEAR_ONLY_KEYS = new Set<string>([
  "automation_runs",
  "ai_model_sync_runs",
  "ai_model_test_runs",
  "log_cleanup_runs",
  "ai_log_cleanup_runs",
  "attendance_qr_events",
]);

const SPECIAL_SQL_CLEAR_KEYS = new Set<string>([
  "ai_call_logs",
  "bulk_qr_events",
  "audit_logs",
  "auth_otp_challenges",
]);

const TIMESTAMP_COL_OVERRIDES: Record<string, string> = {
  bulk_qr_attempts: "at",
  ad_conversion_events: "occurred_at",
  geofence_events: "occurred_at",
  loyalty_automation_executions: "executed_at",
  api_health_checks: "checked_at",
  background_job_runs: "started_at",
  ai_model_sync_runs: "started_at",
  url_redirect_hits: "day",
};

const NON_NULL_COL_OVERRIDES: Record<string, string> = {
  coupon_notice_log: "coupon_id",
};

function tableTimestampCol(logKey: string): string {
  return TIMESTAMP_COL_OVERRIDES[logKey] ?? "created_at";
}

function tableNonNullCol(logKey: string): string {
  return NON_NULL_COL_OVERRIDES[logKey] ?? "id";
}

export function buildFallbackLogSetting(logKey: string, rowCount = 0): LogRetentionRow | null {
  const entry = CATALOG_MAP[logKey];
  if (!entry) return null;
  return {
    log_key: logKey,
    label: entry.label,
    module_group: entry.module_group,
    description: entry.description,
    retention_days: entry.retention_days,
    auto_clear_enabled: entry.auto_clear_enabled,
    last_auto_cleared_at: null,
    last_deleted_count: 0,
    updated_at: new Date().toISOString(),
    row_count: rowCount,
  };
}

export function validateForceDeleteInput(confirmPhrase: string, reason: string): string {
  if (confirmPhrase.trim().toUpperCase() !== "FORCE DELETE") {
    throw new Error('Type "FORCE DELETE" to confirm permanent log deletion.');
  }
  const cleanReason = reason.trim();
  if (cleanReason.length < 3) {
    throw new Error("Enter a short reason (at least 3 characters).");
  }
  return cleanReason;
}

const logKeySchema = z.string().refine((k) => k in ALLOWED_LOG_TABLES, "Unknown or protected log key.");

async function assertMasterAdmin(context: { supabase: unknown; userId: string }): Promise<void> {
  if (!(await isMasterAdmin(context))) {
    throw new Error("Only Master Admin can manage or clear platform logs.");
  }
}

async function countTableRowsPg(sql: ReturnType<typeof getPg>, table: string): Promise<number> {
  try {
    const res = (await sql.unsafe(
      `SELECT count(*)::int AS n FROM public."${table}"`,
    )) as unknown as Array<{ n: number | string }>;
    return Number(res[0]?.n ?? 0);
  } catch {
    return 0;
  }
}

async function deleteAllRowsAdmin(
  supabaseAdmin: unknown,
  table: string,
  pkCol: string,
): Promise<{ deleted: number; error: { message: string } | null }> {
  const client = supabaseAdmin as {
    from: (tbl: string) => {
      delete: (opts?: { count?: "exact" }) => UntypedQueryBuilder;
    };
  };
  const res = await client.from(table).delete({ count: "exact" }).not(pkCol, "is", null);
  const deleted =
    typeof res.count === "number"
      ? res.count
      : Array.isArray(res.data)
        ? res.data.length
        : 0;
  return { deleted, error: res.error };
}

function mergeWithCatalogSettings(
  dbRows: Array<Omit<LogRetentionRow, "row_count">>,
  counts: Map<string, number>,
): LogRetentionRow[] {
  const byKey = new Map<string, Omit<LogRetentionRow, "row_count">>();
  for (const r of dbRows) {
    if (r.log_key in ALLOWED_LOG_TABLES) {
      byKey.set(r.log_key, r);
    }
  }
  const merged: LogRetentionRow[] = [];
  for (const logKey of Object.keys(ALLOWED_LOG_TABLES)) {
    const existing = byKey.get(logKey);
    const count = counts.get(logKey) ?? 0;
    if (existing) {
      merged.push({ ...existing, row_count: count });
    } else {
      const fallback = buildFallbackLogSetting(logKey, count);
      if (fallback) merged.push(fallback);
    }
  }
  merged.sort((a, b) => {
    const g = a.module_group.localeCompare(b.module_group);
    return g !== 0 ? g : a.label.localeCompare(b.label);
  });
  return merged;
}

export const listLogRetentionAndCounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ settings: LogRetentionRow[]; runs: LogCleanupRunRow[] }> => {
    await assertMasterAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    const [settingsRes, runsRes] = await Promise.all([
      db.from<Omit<LogRetentionRow, "row_count">>("log_retention_settings").select("*").order("module_group").order("label"),
      db.from<LogCleanupRunRow>("log_cleanup_runs").select("*").order("created_at", { ascending: false }).limit(50),
    ]);
    if (settingsRes.error) throw new Error(settingsRes.error.message);
    if (runsRes.error) throw new Error(runsRes.error.message);

    const rows = settingsRes.data ?? [];
    const counts = new Map<string, number>();
    const allKeys = Object.keys(ALLOWED_LOG_TABLES);

    if (pgConfigured()) {
      const sql = getPg();
      const queries = allKeys.map(
        (k) => `SELECT '${k}' AS k, count(*)::int AS n FROM public."${ALLOWED_LOG_TABLES[k]!}"`,
      );
      if (queries.length > 0) {
        try {
          const res = (await sql.unsafe(queries.join(" UNION ALL "))) as unknown as Array<{ k: string; n: string | number }>;
          for (const item of res) counts.set(item.k, Number(item.n ?? 0));
        } catch {
          // If one new table is absent on an older DB, query each table individually so others still render.
          await Promise.all(
            allKeys.map(async (k) => {
              const n = await countTableRowsPg(sql, ALLOWED_LOG_TABLES[k]!);
              counts.set(k, n);
            }),
          );
        }
      }
    } else {
      await Promise.all(
        allKeys.map(async (k) => {
          const table = ALLOWED_LOG_TABLES[k];
          if (!table) return;
          const cnt = await db.from(table).select("*", { count: "exact", head: true });
          if (!cnt.error && typeof cnt.count === "number") counts.set(k, cnt.count);
        }),
      );
    }

    return {
      settings: mergeWithCatalogSettings(rows, counts),
      runs: runsRes.data ?? [],
    };
  });

export const getSingleLogSetting = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ logKey: logKeySchema }).parse(d))
  .handler(async ({ data, context }): Promise<LogRetentionRow | null> => {
    if (!(await isMasterAdmin(context))) return null;
    const table = ALLOWED_LOG_TABLES[data.logKey]!;

    if (pgConfigured()) {
      const sql = getPg();
      const [settingRows, count] = await Promise.all([
        (async () => {
          try {
            return (await sql`
              SELECT log_key, label, module_group, description, retention_days, auto_clear_enabled,
                     last_auto_cleared_at::text, last_deleted_count, updated_at::text
                FROM public.log_retention_settings
               WHERE log_key = ${data.logKey}
               LIMIT 1
            `) as unknown as Array<Omit<LogRetentionRow, "row_count">>;
          } catch {
            return [] as Array<Omit<LogRetentionRow, "row_count">>;
          }
        })(),
        countTableRowsPg(sql, table),
      ]);
      const found = settingRows[0];
      if (found) return { ...found, row_count: count };
      return buildFallbackLogSetting(data.logKey, count);
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);
    const [rowRes, cntRes] = await Promise.all([
      db.from<Omit<LogRetentionRow, "row_count">>("log_retention_settings").select("*").eq("log_key", data.logKey).maybeSingle(),
      db.from(table).select("*", { count: "exact", head: true }),
    ]);
    const count = !cntRes.error && typeof cntRes.count === "number" ? cntRes.count : 0;
    if (!rowRes.error && rowRes.data) {
      return { ...rowRes.data, row_count: count };
    }
    return buildFallbackLogSetting(data.logKey, count);
  });

async function execDirectLogClear(
  context: { supabase: unknown; userId: string },
  args: { logKey: string; mode: "all" | "older_than" | "auto"; olderThanDays: number | null; reason: string },
): Promise<{ ok: boolean; log_key: string; deleted: number; protected: number }> {
  const table = ALLOWED_LOG_TABLES[args.logKey]!;
  const tsCol = tableTimestampCol(args.logKey);
  const pkCol = tableNonNullCol(args.logKey);
  const days = args.olderThanDays ?? 30;
  const cutoffIso =
    args.mode === "all" ? null : new Date(Date.now() - days * 86_400_000).toISOString();
  const cleanReason = args.reason.slice(0, 300);

  if (pgConfigured()) {
    const sql = getPg();
    const claims = JSON.stringify({ sub: context.userId, role: "authenticated" });
    const deleted = await sql.begin(async (tx) => {
      const q = tx as unknown as typeof sql;
      await q`SELECT set_config('request.jwt.claims', ${claims}, true)`;
      await q`SET LOCAL app.master_log_clear = 'on'`;
      let count = 0;

      if (cutoffIso === null) {
        const res = (await q.unsafe(
          `WITH d AS (DELETE FROM public."${table}" RETURNING 1) SELECT count(*)::int AS n FROM d`,
        )) as unknown as Array<{ n: number | string }>;
        count = Number(res[0]?.n ?? 0);
      } else if (tsCol === "day") {
        const res = (await q.unsafe(
          `WITH d AS (DELETE FROM public."${table}" WHERE "${tsCol}" < $1::date RETURNING 1) SELECT count(*)::int AS n FROM d`,
          [cutoffIso.slice(0, 10)],
        )) as unknown as Array<{ n: number | string }>;
        count = Number(res[0]?.n ?? 0);
      } else {
        const res = (await q.unsafe(
          `WITH d AS (DELETE FROM public."${table}" WHERE "${tsCol}" < $1::timestamptz RETURNING 1) SELECT count(*)::int AS n FROM d`,
          [cutoffIso],
        )) as unknown as Array<{ n: number | string }>;
        count = Number(res[0]?.n ?? 0);
      }

      await q`
        INSERT INTO public.log_cleanup_runs (actor_id, log_key, mode, older_than_days, deleted_count, protected_count, reason)
        VALUES (${context.userId}::uuid, ${args.logKey}, ${args.mode}, ${args.olderThanDays}, ${count}, 0, ${cleanReason})
      `;
      await q`
        INSERT INTO public.audit_logs (actor_id, action, details)
        VALUES (
          ${context.userId}::uuid,
          'logs.cleared',
          ${JSON.stringify({
            log_key: args.logKey,
            mode: args.mode,
            older_than_days: args.olderThanDays,
            deleted: count,
            reason: cleanReason,
          })}::jsonb
        )
      `;
      return count;
    });
    return { ok: true, log_key: args.logKey, deleted, protected: 0 };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = asUntypedDb(supabaseAdmin);
  const client = supabaseAdmin as unknown as {
    from: (tbl: string) => {
      delete: (opts?: { count?: "exact" }) => UntypedQueryBuilder;
    };
  };
  let query = client.from(table).delete({ count: "exact" });
  if (cutoffIso === null) {
    query = query.not(pkCol, "is", null);
  } else if (tsCol === "day") {
    query = query.lt(tsCol, cutoffIso.slice(0, 10));
  } else {
    query = query.lt(tsCol, cutoffIso);
  }
  const delRes = await query;
  if (delRes.error) throw new Error(delRes.error.message);
  const deleted =
    typeof delRes.count === "number"
      ? delRes.count
      : Array.isArray(delRes.data)
        ? delRes.data.length
        : 0;

  const runRes = await db.from("log_cleanup_runs").insert({
    actor_id: context.userId,
    log_key: args.logKey,
    mode: args.mode,
    older_than_days: args.olderThanDays,
    deleted_count: deleted,
    protected_count: 0,
    reason: cleanReason,
  });
  if (runRes.error) throw new Error(runRes.error.message);

  const audRes = await supabaseAdmin.from("audit_logs").insert({
    actor_id: context.userId,
    action: "logs.cleared",
    details: {
      log_key: args.logKey,
      mode: args.mode,
      older_than_days: args.olderThanDays,
      deleted,
      reason: cleanReason,
    } as never,
  });
  if (audRes.error) throw new Error(audRes.error.message);

  return { ok: true, log_key: args.logKey, deleted, protected: 0 };
}

async function execMasterClearLogs(
  context: { supabase: unknown; userId: string },
  args: { logKey: string; mode: "all" | "older_than" | "auto"; olderThanDays: number | null; reason: string },
): Promise<{ ok: boolean; log_key: string; deleted: number; protected: number }> {
  if (DIRECT_CLEAR_ONLY_KEYS.has(args.logKey)) {
    return execDirectLogClear(context, args);
  }

  try {
    if (pgConfigured()) {
      const sql = getPg();
      const claims = JSON.stringify({ sub: context.userId, role: "authenticated" });
      const rows = (await sql.begin(async (tx) => {
        const q = tx as unknown as typeof sql;
        await q`SELECT set_config('request.jwt.claims', ${claims}, true)`;
        return q`SELECT public.master_clear_logs(
          ${args.logKey}::text,
          ${args.mode}::text,
          ${args.olderThanDays}::integer,
          ${args.reason}::text
        ) AS res`;
      })) as unknown as Array<{ res: unknown }>;
      const raw = rows[0]?.res;
      const parsed = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
      return (parsed ?? { ok: true, log_key: args.logKey, deleted: 0, protected: 0 }) as {
        ok: boolean;
        log_key: string;
        deleted: number;
        protected: number;
      };
    }
    const rpc = (
      context.supabase as {
        rpc: (
          fn: string,
          params: Record<string, unknown>,
        ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
      }
    ).rpc.bind(context.supabase);
    const res = await rpc("master_clear_logs", {
      _log_key: args.logKey,
      _mode: args.mode,
      _older_than_days: args.olderThanDays,
      _reason: args.reason,
    });
    if (res.error) throw new Error(res.error.message);
    return (res.data ?? { ok: true, deleted: 0, protected: 0, log_key: args.logKey }) as {
      ok: boolean;
      log_key: string;
      deleted: number;
      protected: number;
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (
      /unknown or protected log key/i.test(message) &&
      args.logKey in ALLOWED_LOG_TABLES &&
      !SPECIAL_SQL_CLEAR_KEYS.has(args.logKey)
    ) {
      return execDirectLogClear(context, args);
    }
    throw err;
  }
}

export const clearModuleLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        logKey: logKeySchema,
        mode: z.enum(["all", "older_than"]),
        olderThanDays: z.number().int().min(1).max(3650).nullable().optional(),
        reason: z.string().trim().max(300).default("Cleared by Master Admin"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertMasterAdmin(context);
    return execMasterClearLogs(context, {
      logKey: data.logKey,
      mode: data.mode,
      olderThanDays: data.mode === "older_than" ? (data.olderThanDays ?? 30) : null,
      reason: data.reason || "Cleared by Master Admin",
    });
  });

export const saveLogRetention = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        logKey: logKeySchema,
        retentionDays: z.number().int().min(1).max(3650),
        autoClearEnabled: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertMasterAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);
    const nowIso = new Date().toISOString();
    const upd = await db
      .from<{ log_key: string }>("log_retention_settings")
      .update({
        retention_days: data.retentionDays,
        auto_clear_enabled: data.autoClearEnabled,
        updated_by: context.userId,
        updated_at: nowIso,
      })
      .eq("log_key", data.logKey)
      .select("log_key");
    if (upd.error) throw new Error(upd.error.message);

    // If the setting row wasn't seeded yet (e.g. newly added log tables), insert it cleanly.
    if (!upd.data || upd.data.length === 0) {
      const cat = CATALOG_MAP[data.logKey];
      if (cat) {
        const ins = await db.from("log_retention_settings").upsert(
          {
            log_key: data.logKey,
            label: cat.label,
            module_group: cat.module_group,
            description: cat.description,
            retention_days: data.retentionDays,
            auto_clear_enabled: data.autoClearEnabled,
            updated_by: context.userId,
            updated_at: nowIso,
          },
          { onConflict: "log_key" },
        );
        if (ins.error) throw new Error(ins.error.message);
      }
    }

    // Keep legacy AI platform retention setting in sync for ai_call_logs
    if (data.logKey === "ai_call_logs") {
      await db
        .from("ai_platform_settings")
        .update({ log_retention_days: Math.max(7, Math.min(3650, data.retentionDays)) })
        .eq("id", 1);
    }
    return { ok: true };
  });

export const runAutoLogCleanupNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertMasterAdmin(context);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const db = asUntypedDb(supabaseAdmin);

    // If any direct-clear key (not yet in SQL master_clear_logs) has auto_clear_enabled=true,
    // run each enabled setting cleanly in TS so SQL run_auto_log_cleanups() never fails on that key.
    const enabledRes = await db
      .from<{ log_key: string; retention_days: number }>("log_retention_settings")
      .select("log_key, retention_days")
      .eq("auto_clear_enabled", true)
      .order("log_key");

    const enabledRows = (!enabledRes.error ? enabledRes.data : null) ?? [];
    const hasDirectKeyEnabled = enabledRows.some((r) => DIRECT_CLEAR_ONLY_KEYS.has(r.log_key));

    if (hasDirectKeyEnabled) {
      let totalDeleted = 0;
      const results: Array<{ log_key: string; deleted: number; protected: number }> = [];
      for (const r of enabledRows) {
        if (!(r.log_key in ALLOWED_LOG_TABLES) || r.retention_days < 1) continue;
        const res = await execMasterClearLogs(context, {
          logKey: r.log_key,
          mode: "auto",
          olderThanDays: r.retention_days,
          reason: `Scheduled auto-clear retention (${r.retention_days}d)`,
        });
        await db
          .from("log_retention_settings")
          .update({
            last_auto_cleared_at: new Date().toISOString(),
            last_deleted_count: Number(res.deleted ?? 0),
          })
          .eq("log_key", r.log_key);
        totalDeleted += Number(res.deleted ?? 0);
        results.push({
          log_key: r.log_key,
          deleted: Number(res.deleted ?? 0),
          protected: Number(res.protected ?? 0),
        });
      }
      return { ok: true, total_deleted: totalDeleted, results };
    }

    if (pgConfigured()) {
      const sql = getPg();
      const claims = JSON.stringify({ sub: context.userId, role: "authenticated" });
      const rows = (await sql.begin(async (tx) => {
        const q = tx as unknown as typeof sql;
        await q`SELECT set_config('request.jwt.claims', ${claims}, true)`;
        return q`SELECT public.run_auto_log_cleanups() AS res`;
      })) as unknown as Array<{ res: unknown }>;
      const raw = rows[0]?.res;
      const parsed = typeof raw === "string" ? (JSON.parse(raw) as unknown) : raw;
      return (parsed ?? { ok: true, total_deleted: 0, results: [] }) as {
        ok: boolean;
        total_deleted: number;
        results: Array<{ log_key: string; deleted: number; protected: number }>;
      };
    }
    const rpc = (
      context.supabase as {
        rpc: (
          fn: string,
          args?: Record<string, unknown>,
        ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
      }
    ).rpc.bind(context.supabase);
    const res = await rpc("run_auto_log_cleanups");
    if (res.error) throw new Error(res.error.message);
    return (res.data ?? { ok: true, total_deleted: 0, results: [] }) as {
      ok: boolean;
      total_deleted: number;
      results: Array<{ log_key: string; deleted: number; protected: number }>;
    };
  });

export const clearAllEligibleLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        mode: z.enum(["all", "older_than"]),
        olderThanDays: z.number().int().min(1).max(3650).nullable().optional(),
        reason: z.string().trim().max(300).default("Bulk clear all eligible logs by Master Admin"),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertMasterAdmin(context);
    let totalDeleted = 0;
    const keys = Object.keys(ALLOWED_LOG_TABLES);
    for (const logKey of keys) {
      const res = await execMasterClearLogs(context, {
        logKey,
        mode: data.mode,
        olderThanDays: data.mode === "older_than" ? (data.olderThanDays ?? 30) : null,
        reason: data.reason,
      });
      totalDeleted += Number(res.deleted ?? 0);
    }
    return { ok: true, totalDeleted, modulesCleared: keys.length };
  });

async function executeForceDeleteSingle(
  context: { supabase: unknown; userId: string },
  logKey: string,
  cleanReason: string,
): Promise<{ deleted: number; protected: number; logKey: string }> {
  const forceReason = `[FORCE DELETE] ${cleanReason}`.slice(0, 300);

  if (pgConfigured()) {
    const sql = getPg();
    const claims = JSON.stringify({ sub: context.userId, role: "authenticated" });
    const deleted = await sql.begin(async (tx) => {
      const q = tx as unknown as typeof sql;
      await q`SELECT set_config('request.jwt.claims', ${claims}, true)`;
      await q`SET LOCAL app.master_log_clear = 'on'`;
      let count = 0;

      if (logKey === "ai_call_logs") {
        let lastId = 0;
        while (true) {
          const batch = (await q`
            SELECT id
              FROM public.ai_call_logs
             WHERE id > ${lastId}
             ORDER BY id ASC
             LIMIT 5000
          `) as unknown as Array<{ id: number | string }>;
          if (batch.length === 0) break;
          const ids = batch.map((r) => Number(r.id));
          const maxId = ids[ids.length - 1] ?? lastId;
          if (maxId <= lastId && batch.length >= 5000) break;
          lastId = maxId;
          const rollup = (await q`
            SELECT public.ai_logs_rollup_and_delete(${ids}::bigint[]) AS deleted
          `) as unknown as Array<{ deleted: number | string }>;
          count += Number(rollup[0]?.deleted ?? 0);
          if (batch.length < 5000) break;
        }
        await q`DELETE FROM public.ai_request_history`;
      } else {
        const table = ALLOWED_LOG_TABLES[logKey]!;
        const delRes = (await q.unsafe(
          `WITH d AS (DELETE FROM public."${table}" RETURNING 1) SELECT count(*)::int AS n FROM d`,
        )) as unknown as Array<{ n: number | string }>;
        count = Number(delRes[0]?.n ?? 0);
      }

      if (logKey === "audit_logs") {
        await q`
          INSERT INTO public.audit_logs (actor_id, action, details)
          VALUES (
            ${context.userId}::uuid,
            'audit_logs.force_deleted',
            ${JSON.stringify({ deleted: count, reason: cleanReason })}::jsonb
          )
        `;
      }

      await q`
        INSERT INTO public.log_cleanup_runs (actor_id, log_key, mode, older_than_days, deleted_count, protected_count, reason)
        VALUES (${context.userId}::uuid, ${logKey}, 'all', NULL, ${count}, 0, ${forceReason})
      `;
      return count;
    });

    return { deleted, protected: 0, logKey };
  }

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = asUntypedDb(supabaseAdmin);
  let count = 0;

  if (logKey === "ai_call_logs") {
    let lastId = 0;
    while (true) {
      const batch = await db
        .from<{ id: number }>("ai_call_logs")
        .select("id")
        .gt("id", lastId)
        .order("id", { ascending: true })
        .limit(2000);
      if (batch.error) throw new Error(batch.error.message);
      const rows = batch.data ?? [];
      if (rows.length === 0) break;
      const ids = rows.map((r) => Number(r.id));
      const maxId = ids[ids.length - 1] ?? lastId;
      if (maxId <= lastId && rows.length >= 2000) break;
      lastId = maxId;
      const rollupRes = await supabaseAdmin.rpc("ai_logs_rollup_and_delete", { _ids: ids });
      if (rollupRes.error) throw new Error(rollupRes.error.message);
      count += Number(rollupRes.data ?? 0);
      if (rows.length < 2000) break;
    }
    const histRes = await deleteAllRowsAdmin(supabaseAdmin, "ai_request_history", "id");
    if (histRes.error) throw new Error(histRes.error.message);
  } else if (logKey === "bulk_qr_events") {
    const res = await execMasterClearLogs(context, {
      logKey: "bulk_qr_events",
      mode: "all",
      olderThanDays: null,
      reason: forceReason,
    });
    return { deleted: Number(res.deleted ?? 0), protected: 0, logKey };
  } else {
    const table = ALLOWED_LOG_TABLES[logKey]!;
    const pkCol = tableNonNullCol(logKey);
    const delRes = await deleteAllRowsAdmin(supabaseAdmin, table, pkCol);
    if (delRes.error) throw new Error(delRes.error.message);
    count = delRes.deleted;
  }

  if (logKey === "audit_logs") {
    const audRes = await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      action: "audit_logs.force_deleted",
      details: { deleted: count, reason: cleanReason } as never,
    });
    if (audRes.error) throw new Error(audRes.error.message);
  }

  const runRes = await db.from("log_cleanup_runs").insert({
    actor_id: context.userId,
    log_key: logKey,
    mode: "all",
    older_than_days: null,
    deleted_count: count,
    protected_count: 0,
    reason: forceReason,
  });
  if (runRes.error) throw new Error(runRes.error.message);

  return { deleted: count, protected: 0, logKey };
}

export const forceDeleteModuleLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        logKey: logKeySchema,
        confirmPhrase: z.string().max(40),
        reason: z.string().max(500),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ deleted: number; protected: number; logKey: string }> => {
    await assertMasterAdmin(context);
    const cleanReason = validateForceDeleteInput(data.confirmPhrase, data.reason);
    return executeForceDeleteSingle(context, data.logKey, cleanReason);
  });

export const forceDeleteAllLogs = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        scope: z.enum(["non_audit", "all"]).optional(),
        logKeys: z.array(logKeySchema).max(100).optional(),
        confirmPhrase: z.string().max(40),
        reason: z.string().max(500),
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{
      results: Array<{ logKey: string; deleted: number; error?: string }>;
      totalDeleted: number;
    }> => {
      await assertMasterAdmin(context);
      const cleanReason = validateForceDeleteInput(data.confirmPhrase, data.reason);

      const scope = data.scope ?? "non_audit";
      let targetKeys: string[];
      if (data.logKeys && data.logKeys.length > 0) {
        const deduped = [...new Set(data.logKeys)];
        targetKeys = deduped.filter((k) => k !== "audit_logs");
        if (deduped.includes("audit_logs")) {
          targetKeys.push("audit_logs");
        }
      } else {
        const allKeys = Object.keys(ALLOWED_LOG_TABLES);
        if (scope === "all") {
          targetKeys = allKeys.filter((k) => k !== "audit_logs");
          targetKeys.push("audit_logs");
        } else {
          targetKeys = allKeys.filter((k) => k !== "audit_logs");
        }
      }

      const results: Array<{ logKey: string; deleted: number; error?: string }> = [];
      let totalDeleted = 0;

      for (const logKey of targetKeys) {
        try {
          const res = await executeForceDeleteSingle(context, logKey, cleanReason);
          results.push({ logKey, deleted: res.deleted });
          totalDeleted += res.deleted;
        } catch (err) {
          const error = err instanceof Error ? err.message : "Failed to force delete logs";
          results.push({ logKey, deleted: 0, error });
        }
      }

      return { results, totalDeleted };
    },
  );
