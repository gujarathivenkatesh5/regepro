import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readAllPages } from "@/lib/complete-read";
import {
  DEFAULT_ALERT_RULES,
  DEFAULT_HEALTH_RULES,
  evaluateAdminAlerts,
  pctDelta,
  scoreBusinessHealth,
  type AlertRules,
  type HealthRules,
} from "@/lib/admin-bi";

export type DatePreset = "today" | "yesterday" | "7d" | "30d" | "90d" | "this_month" | "prev_month" | "this_year" | "custom";

type BiRpc = {
  rpc: {
    (
      fn: "has_role",
      args: { _user_id: string; _role: "admin" },
    ): PromiseLike<{ data: boolean | null; error: { message: string } | null }>;
    (
      fn: "has_platform_permission",
      args: { _perm: string },
    ): PromiseLike<{ data: boolean | null; error: { message: string } | null }>;
  };
};

async function assertAdmin(supabase: BiRpc, userId: string) {
  const [master, biz, pay, act] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_platform_permission", { _perm: "businesses.view" }),
    supabase.rpc("has_platform_permission", { _perm: "payments.view" }),
    supabase.rpc("has_platform_permission", { _perm: "activity.view" }),
  ]);
  if (master.data === true || biz.data === true || pay.data === true || act.data === true) return;
  if (master.error && biz.error && pay.error && act.error) {
    throw new Error("Could not verify your admin permissions. Please try again.");
  }
  throw new Error(
    "Missing permission: Master Admin overview (main admin, or an admin role with business, payment or activity access). Ask the Super Admin in Admin → Admin Team & Roles.",
  );
}

function resolveWindow(preset: DatePreset, customFrom?: string, customTo?: string) {
  const now = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  let from = new Date(now.getTime() - 30 * 86_400_000);
  let to = now;

  if (preset === "today") from = startOfDay(now);
  else if (preset === "yesterday") {
    to = startOfDay(now);
    from = new Date(to.getTime() - 86_400_000);
  } else if (preset === "7d") from = new Date(now.getTime() - 7 * 86_400_000);
  else if (preset === "30d") from = new Date(now.getTime() - 30 * 86_400_000);
  else if (preset === "90d") from = new Date(now.getTime() - 90 * 86_400_000);
  else if (preset === "this_month") from = new Date(now.getFullYear(), now.getMonth(), 1);
  else if (preset === "prev_month") {
    from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    to = new Date(now.getFullYear(), now.getMonth(), 1);
  } else if (preset === "this_year") from = new Date(now.getFullYear(), 0, 1);
  else if (preset === "custom" && customFrom) {
    from = new Date(customFrom);
    if (customTo) to = new Date(`${customTo}T23:59:59.999Z`);
  }

  const spanMs = Math.max(86_400_000, to.getTime() - from.getTime());
  const prevFrom = new Date(from.getTime() - spanMs);
  return { from, to, prevFrom, prevTo: from };
}

export const getMasterBiSnapshot = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { preset?: DatePreset; from?: string; to?: string; state?: string; status?: string; category?: string }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const preset = data.preset ?? "30d";
    const { from, to, prevFrom, prevTo } = resolveWindow(preset, data.from, data.to);
    const fromIso = from.toISOString();
    const toIso = to.toISOString();
    const prevFromIso = prevFrom.toISOString();
    const todayStartIso = new Date(new Date().setHours(0, 0, 0, 0)).toISOString();
    const thirtyDaysAgoIso = new Date(Date.now() - 30 * 86_400_000).toISOString();

    const [
      allBiz,
      orgs,
      payments,
      aiLogs,
      auditRes,
      settingsRes,
      prefRes,
      lpCount,
      qrCount,
      scCount,
      fbCount,
      draftCount,
      leadCount,
    ] = await Promise.all([
      readAllPages((from, to) =>
        supabaseAdmin
          .from("businesses")
          .select("id, bid, name, business_type, city, state, district, address, latitude, longitude, account_status, subscription_status, setup_completed, demo_end_date, paid_until, created_at, updated_at")
          .is("deleted_at", null)
          .is("archived_at", null)
          .order("id")
          .range(from, to),
      ),
      readAllPages((from, to) =>
        supabaseAdmin
          .from("business_groups")
          .select("id, public_id, name, kind, status, plan_id, created_at")
          .is("deleted_at", null)
          .is("archived_at", null)
          .neq("status", "archived")
          .order("id")
          .range(from, to),
      ),
      readAllPages((from, to) =>
        supabaseAdmin
          .from("subscription_payments")
          .select("id, business_id, plan_id, months, amount_paise, refunded_paise, discount_paise, tax_paise, gross_paise, status, paid_at, created_at")
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
      readAllPages((from, to) =>
        supabaseAdmin
          .from("ai_call_logs")
          .select("id, business_id, provider, model, task, ok, created_at")
          .gte("created_at", thirtyDaysAgoIso)
          .order("created_at", { ascending: false })
          .order("id")
          .range(from, to),
      ),
      supabaseAdmin
        .from("audit_logs")
        .select("id, actor_id, business_id, action, details, created_at")
        .order("created_at", { ascending: false })
        .limit(60),
      supabaseAdmin.from("admin_bi_settings").select("health_rules, alert_rules").eq("id", "default").maybeSingle(),
      supabaseAdmin.from("user_preferences").select("admin_layout").eq("user_id", context.userId).maybeSingle(),
      supabaseAdmin.from("landing_pages").select("id", { count: "exact", head: true }).is("deleted_at", null).is("archived_at", null).neq("status", "archived"),
      supabaseAdmin.from("review_qr_codes").select("id", { count: "exact", head: true }).is("deleted_at", null).is("archived_at", null),
      supabaseAdmin.from("smart_codes").select("id", { count: "exact", head: true }).is("removed_at", null),
      supabaseAdmin.from("feedback").select("id", { count: "exact", head: true }).is("deleted_at", null).is("archived_at", null),
      supabaseAdmin.from("review_drafts").select("id", { count: "exact", head: true }),
      supabaseAdmin.from("leads").select("id", { count: "exact", head: true }).is("custom->>_deleted", null),
    ]);
    const biErr =
      auditRes.error ??
      settingsRes.error ??
      prefRes.error ??
      lpCount.error ??
      qrCount.error ??
      scCount.error ??
      fbCount.error ??
      draftCount.error ??
      leadCount.error;
    if (biErr) throw new Error(`Couldn't load Master Admin analytics: ${biErr.message}`);

    const healthRules: HealthRules = { ...DEFAULT_HEALTH_RULES, ...((settingsRes.data?.health_rules as Partial<HealthRules> | null) ?? {}) };
    const alertRules: AlertRules = { ...DEFAULT_ALERT_RULES, ...((settingsRes.data?.alert_rules as Partial<AlertRules> | null) ?? {}) };

    const nonArchivedBiz = allBiz.filter((b) => b.account_status !== "archived");
    const businesses = allBiz.filter((b) => {
      if (data.state && data.state !== "all" && (b.state || "") !== data.state) return false;
      if (data.status && data.status !== "all" && b.account_status !== data.status) return false;
      if (data.category && data.category !== "all" && b.business_type !== data.category) return false;
      return true;
    });
    const activeScopeBusinesses = businesses.filter((b) => b.account_status !== "archived");

    const agencies = orgs.filter((o) => o.kind === "agency");
    const enterprises = orgs.filter((o) => o.kind === "enterprise");

    const inWindow = (iso: string | null) => !!iso && iso >= fromIso && iso <= toIso;
    const inPrev = (iso: string | null) => !!iso && iso >= prevFromIso && iso < prevTo.toISOString();

    const paidAll = payments.filter((p) => p.status === "paid");
    const paidCur = paidAll.filter((p) => inWindow(p.paid_at ?? p.created_at));
    const paidPrev = paidAll.filter((p) => inPrev(p.paid_at ?? p.created_at));
    const paidToday = paidAll.filter((p) => (p.paid_at ?? p.created_at) >= todayStartIso);
    const pendingPays = payments.filter((p) => p.status === "pending");
    const failedPays = payments.filter((p) => p.status === "failed" && inWindow(p.created_at));

    const sumNet = (list: typeof payments) => list.reduce((s, p) => s + Math.max(0, (p.amount_paise ?? 0) - (p.refunded_paise ?? 0)), 0);
    const grossPaise = paidCur.reduce((s, p) => s + (p.gross_paise ?? p.amount_paise ?? 0), 0);
    const refundsPaise = paidCur.reduce((s, p) => s + (p.refunded_paise ?? 0), 0);
    const discountsPaise = paidCur.reduce((s, p) => s + (p.discount_paise ?? 0), 0);
    const taxPaise = paidCur.reduce((s, p) => s + (p.tax_paise ?? 0), 0);
    const netPaise = sumNet(paidCur);
    const prevNetPaise = sumNet(paidPrev);
    const totalRevenuePaise = sumNet(paidAll);
    const todayRevenuePaise = sumNet(paidToday);

    // MRR/ARR from active paid subscriptions (latest paid payment per active business, net of refunds, normalized monthly).
    const nowMs = Date.now();
    const latestPaidByBiz = new Map<string, (typeof paidAll)[number]>();
    for (const p of paidAll) {
      if (!p.business_id) continue;
      const existing = latestPaidByBiz.get(p.business_id);
      const pTime = Date.parse(p.paid_at ?? p.created_at ?? "") || 0;
      const exTime = existing ? (Date.parse(existing.paid_at ?? existing.created_at ?? "") || 0) : -1;
      if (!existing || pTime > exTime) latestPaidByBiz.set(p.business_id, p);
    }
    const mrrPaise = nonArchivedBiz.reduce((s, b) => {
      if (b.account_status !== "active" || b.subscription_status !== "active") return s;
      if (b.paid_until && Date.parse(b.paid_until) < nowMs) return s;
      const p = latestPaidByBiz.get(b.id);
      if (!p) return s;
      const net = Math.max(0, (p.amount_paise ?? 0) - (p.refunded_paise ?? 0));
      return s + Math.round(net / Math.max(1, p.months ?? 1));
    }, 0);
    const arrPaise = mrrPaise * 12;

    // Daily revenue chart
    const dayMap = new Map<string, { date: string; gross: number; net: number; refunds: number }>();
    for (const p of paidCur) {
      const day = (p.paid_at ?? p.created_at).slice(0, 10);
      const cur = dayMap.get(day) ?? { date: day, gross: 0, net: 0, refunds: 0 };
      cur.gross += Math.round((p.gross_paise ?? p.amount_paise ?? 0) / 100);
      cur.refunds += Math.round((p.refunded_paise ?? 0) / 100);
      cur.net += Math.round(Math.max(0, (p.amount_paise ?? 0) - (p.refunded_paise ?? 0)) / 100);
      dayMap.set(day, cur);
    }
    const revenueSeries = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date));

    // Business health & geo
    const healthRows = activeScopeBusinesses.map((b) => {
      const bPays = payments.filter((p) => p.business_id === b.id);
      const bAi = aiLogs.filter((a) => a.business_id === b.id).length;
      const daysSinceActivity = b.updated_at ? Math.floor((nowMs - Date.parse(b.updated_at)) / 86_400_000) : null;
      const h = scoreBusinessHealth(
        {
          accountStatus: b.account_status,
          subscriptionStatus: b.subscription_status,
          setupCompleted: !!b.setup_completed,
          hasLocation: !!(b.city || b.state || b.address),
          daysSinceActivity,
          failedPayments: bPays.filter((p) => p.status === "failed").length,
          pendingPayments: bPays.filter((p) => p.status === "pending").length,
          aiCalls30d: bAi,
        },
        healthRules,
      );
      const revPaise = sumNet(bPays.filter((p) => p.status === "paid"));
      return {
        id: b.id,
        bid: b.bid,
        name: b.name,
        category: b.business_type,
        city: b.city || "",
        state: b.state || "",
        status: b.account_status,
        subscriptionStatus: b.subscription_status || "demo",
        revenuePaise: revPaise,
        aiCalls30d: bAi,
        ...h,
      };
    });

    const mapPins = activeScopeBusinesses
      .filter((b) => typeof b.latitude === "number" && typeof b.longitude === "number")
      .map((b) => ({
        id: b.id,
        name: b.name,
        category: b.business_type,
        city: b.city || "",
        state: b.state || "",
        status: b.account_status,
        subscriptionStatus: b.subscription_status || "demo",
        lat: b.latitude as number,
        lng: b.longitude as number,
      }));

    const missingCoords = activeScopeBusinesses
      .filter((b) => typeof b.latitude !== "number" || typeof b.longitude !== "number")
      .map((b) => ({ id: b.id, name: b.name, city: b.city || "", state: b.state || "", status: b.account_status }));

    const stateCounts = new Map<string, number>();
    const cityCounts = new Map<string, number>();
    for (const b of activeScopeBusinesses) {
      const st = b.state?.trim() || "Unspecified";
      const ct = b.city?.trim() || "Unspecified";
      stateCounts.set(st, (stateCounts.get(st) ?? 0) + 1);
      cityCounts.set(ct, (cityCounts.get(ct) ?? 0) + 1);
    }

    // AI analytics (privacy-safe)
    const aiByProvider = new Map<string, { provider: string; total: number; failed: number }>();
    for (const l of aiLogs) {
      const key = l.provider || "default";
      const cur = aiByProvider.get(key) ?? { provider: key, total: 0, failed: 0 };
      cur.total += 1;
      if (!l.ok) cur.failed += 1;
      aiByProvider.set(key, cur);
    }
    const aiFailedCount = aiLogs.filter((a) => !a.ok).length;
    const aiErrorRatePct = aiLogs.length > 0 ? (aiFailedCount / aiLogs.length) * 100 : 0;

    const pendingBusinesses = nonArchivedBiz
      .filter((b) => b.account_status === "pending")
      .map((b) => ({
        id: b.id,
        name: b.name,
        category: b.business_type,
        city: b.city || "",
        state: b.state || "",
        createdAt: b.created_at,
        ageHours: Math.max(0, Math.round((nowMs - Date.parse(b.created_at)) / 3_600_000)),
      }));

    const expiringCount = nonArchivedBiz.filter((b) => {
      if (b.account_status !== "active") return false;
      const demoLeft = b.demo_end_date && b.subscription_status === "demo" ? (Date.parse(b.demo_end_date) - nowMs) / 86_400_000 : null;
      const paidLeft = b.paid_until && b.subscription_status === "active" ? (Date.parse(b.paid_until) - nowMs) / 86_400_000 : null;
      const soonDemo = demoLeft !== null && demoLeft >= 0 && demoLeft <= alertRules.expiringDays;
      const soonPaid = paidLeft !== null && paidLeft >= 0 && paidLeft <= alertRules.expiringDays;
      return soonDemo || soonPaid;
    }).length;

    const alerts = evaluateAdminAlerts(
      {
        failedPayments: failedPays.length,
        pendingApprovals: pendingBusinesses.length,
        expiringSubscriptions: expiringCount,
        aiErrorRatePct,
        inactiveBusinesses: healthRows.filter((h) => h.band === "inactive" || h.band === "at_risk").length,
      },
      alertRules,
    );

    const curNewBiz = nonArchivedBiz.filter((b) => inWindow(b.created_at)).length;
    const prevNewBiz = nonArchivedBiz.filter((b) => inPrev(b.created_at)).length;

    const activeBiz = businesses.filter((b) => b.account_status === "active").length;
    const suspendedBiz = businesses.filter((b) => b.account_status === "suspended").length;
    const inactiveBiz = businesses.filter((b) => b.account_status === "archived" || b.account_status === "inactive").length;
    const activeSubs = nonArchivedBiz.filter((b) => b.subscription_status === "active").length;

    return {
      kpis: {
        totalAccounts: nonArchivedBiz.length + orgs.length,
        totalBusinessOwners: nonArchivedBiz.length,
        totalAgencies: agencies.length,
        totalEnterprises: enterprises.length,
        totalBusinesses: activeScopeBusinesses.length,
        activeBusinesses: activeBiz,
        inactiveBusinesses: inactiveBiz,
        suspendedAccounts: suspendedBiz,
        pendingApprovals: pendingBusinesses.length,
        activeSubscriptions: activeSubs,
        mrrPaise,
        arrPaise,
        totalRevenuePaise,
        todayRevenuePaise,
        pendingPayments: pendingPays.length,
        failedPayments: failedPays.length,
        totalAiUsage: aiLogs.length,
        activeUsersToday: new Set((auditRes.data ?? []).filter((a) => a.created_at >= todayStartIso).map((a) => a.actor_id).filter(Boolean)).size,
        deltas: {
          businesses: pctDelta(curNewBiz, prevNewBiz),
          revenue: pctDelta(netPaise, prevNetPaise),
        },
      },
      finance: {
        grossPaise,
        netPaise,
        refundsPaise,
        discountsPaise,
        taxPaise,
        arpaPaise: activeBiz > 0 ? Math.round(totalRevenuePaise / activeBiz) : 0,
        revenueSeries,
      },
      pendingBusinesses,
      geo: {
        pins: mapPins,
        missingCoords,
        byState: [...stateCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
        byCity: [...cityCounts.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 10),
      },
      health: {
        rules: healthRules,
        summary: {
          healthy: healthRows.filter((h) => h.band === "healthy").length,
          needsAttention: healthRows.filter((h) => h.band === "needs_attention").length,
          atRisk: healthRows.filter((h) => h.band === "at_risk").length,
          inactive: healthRows.filter((h) => h.band === "inactive").length,
        },
        rows: healthRows.sort((a, b) => a.score - b.score),
      },
      ai: {
        total: aiLogs.length,
        failed: aiFailedCount,
        errorRatePct: aiErrorRatePct,
        byProvider: [...aiByProvider.values()].sort((a, b) => b.total - a.total),
      },
      featureAdoption: [
        { feature: "AI Review Drafts", count: draftCount.count ?? 0 },
        { feature: "Customer Feedback", count: fbCount.count ?? 0 },
        { feature: "Landing Pages", count: lpCount.count ?? 0 },
        { feature: "Review QR Codes", count: qrCount.count ?? 0 },
        { feature: "Smart Connect (QR/NFC)", count: scCount.count ?? 0 },
        { feature: "CRM Leads", count: leadCount.count ?? 0 },
      ].sort((a, b) => b.count - a.count),
      topPerformers: {
        businesses: [...healthRows].sort((a, b) => b.revenuePaise - a.revenuePaise || b.score - a.score).slice(0, 10),
        agencies: agencies.slice(0, 10),
        enterprises: enterprises.slice(0, 10),
      },
      activity: (auditRes.data ?? []).map((a) => ({
        id: a.id,
        businessId: a.business_id,
        action: a.action,
        createdAt: a.created_at,
      })),
      alerts,
      alertRules,
      layout: (prefRes.data?.admin_layout as string[] | null) ?? null,
      states: [...new Set(allBiz.map((b) => b.state).filter((s): s is string => !!s && s.trim().length > 0))].sort(),
    };
  });

async function assertAdminWrite(supabase: BiRpc, userId: string) {
  const [master, sec] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_platform_permission", { _perm: "security.manage" }),
  ]);
  if (master.data === true || sec.data === true) return;
  if (master.error && sec.error) {
    throw new Error("Could not verify your admin permissions. Please try again.");
  }
  throw new Error(
    "Missing permission: Security settings (main admin or security.manage required to update BI rules).",
  );
}

async function assertAdminDecideBusiness(supabase: BiRpc, userId: string) {
  const [master, biz, acc] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_platform_permission", { _perm: "businesses.manage" }),
    supabase.rpc("has_platform_permission", { _perm: "accounts.manage" }),
  ]);
  if (master.data === true || biz.data === true || acc.data === true) return;
  if (master.error && biz.error && acc.error) {
    throw new Error("Could not verify your admin permissions. Please try again.");
  }
  throw new Error(
    "Missing permission: Manage businesses or accounts (main admin, businesses.manage, or accounts.manage required).",
  );
}

const healthRulesSchema = z
  .object({
    healthyMin: z.number().finite().min(0).max(100),
    attentionMin: z.number().finite().min(0).max(100),
    atRiskMin: z.number().finite().min(0).max(100),
    inactivityDays: z.number().int().min(1).max(3650),
    lowUsageAiThreshold: z.number().int().min(0).max(1_000_000),
  })
  .strict()
  .refine((r) => r.healthyMin >= r.attentionMin && r.attentionMin >= r.atRiskMin, {
    message: "Health thresholds must satisfy healthyMin >= attentionMin >= atRiskMin.",
  });

const alertRulesSchema = z
  .object({
    failedPaymentsThreshold: z.number().int().min(1).max(1_000_000),
    pendingApprovalsThreshold: z.number().int().min(1).max(1_000_000),
    expiringDays: z.number().int().min(1).max(365),
    aiErrorRatePct: z.number().finite().min(0).max(100),
    inactivityDays: z.number().int().min(1).max(3650),
    channels: z.array(z.enum(["in_app", "email", "whatsapp", "sms"])).max(10),
  })
  .strict();

const biRuleSchema = z
  .object({
    healthRules: healthRulesSchema.optional(),
    alertRules: alertRulesSchema.optional(),
  })
  .strict();

export const saveAdminBiSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => biRuleSchema.parse(d))
  .handler(async ({ data, context }) => {
    await assertAdminWrite(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const update: Record<string, unknown> = { updated_by: context.userId, updated_at: new Date().toISOString() };
    if (data.healthRules) update["health_rules"] = data.healthRules;
    if (data.alertRules) update["alert_rules"] = data.alertRules;
    const { error } = await supabaseAdmin.from("admin_bi_settings").upsert({ id: "default", ...update });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const saveAdminLayout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { sections: string[] }) => d)
  .handler(async ({ data, context }) => {
    await assertAdmin(context.supabase, context.userId);
    const { error } = await context.supabase
      .from("user_preferences")
      .upsert({ user_id: context.userId, admin_layout: data.sections, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const decidePendingBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().min(1).max(64),
        decision: z.enum(["approve", "reject"]),
        reason: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdminDecideBusiness(context.supabase, context.userId);
    if (data.decision === "approve") {
      const { error } = await context.supabase.rpc("admin_approve_business", { _business_id: data.businessId });
      if (error) throw new Error(error.message);
    } else {
      const { error } = await context.supabase.rpc("admin_reject_business", { _business_id: data.businessId, _reason: data.reason ?? "" });
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });