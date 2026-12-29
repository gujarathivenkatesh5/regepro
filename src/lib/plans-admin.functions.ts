import { BUSINESS_ID_RE } from "@/lib/business-id";
// Master Admin: plan catalogue, custom plans, plan assignment (extend / renew / cancel), per-business overrides and history.
// Permissions are checked with the caller's session before the service-role client is used:
// businesses.view (reads), payments.manage (plan pricing/duplicate/assign), access.manage (overrides), businesses.manage (control state).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { extendUntil, newPlanId } from "./entitlements";
import { nextCopyName, parseUsage, planErrorMessage, type PlanUsage } from "./plan-rules";

type Ctx = { supabase: unknown; userId: string };
type PlansPerm = "businesses.view" | "businesses.manage" | "payments.manage" | "access.manage";
const PERM_LABEL: Record<PlansPerm, string> = {
  "businesses.view": "See the business directory",
  "businesses.manage": "Change business status",
  "payments.manage": "Change bills & plans",
  "access.manage": "Access Control",
};
async function perm(context: Ctx, p: PlansPerm) {
  if (!(await hasPlatformPermOrMaster(context, p)))
    throw new Error(
      `Missing permission: ${PERM_LABEL[p]}. The Super Admin can add it in Admin → Admin Team & Roles.`,
    );
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}
function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(planErrorMessage(r.error.message));
  return r.data;
}
type Rpc = {
  rpc: (
    f: string,
    a: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};
const bid = z.string().regex(BUSINESS_ID_RE);
const lim = z.number().int().min(0).max(10_000_000).nullable();
const planSchema = z.object({
  id: z.string().regex(/^[a-z0-9_]{2,30}$/),
  name: z.string().trim().min(1).max(80),
  description: z.string().default(""),
  position: z.number().int().min(0).max(1000).default(0),
  monthly_price: z.number().min(0).max(10_000_000).nullable(),
  annual_price: z.number().min(0).max(100_000_000).nullable(),
  quarterly_price: z.number().min(0).max(100_000_000).nullable().optional(),
  half_yearly_price: z.number().min(0).max(100_000_000).nullable().optional(),
  lifetime_price: z.number().min(0).max(100_000_000).nullable().optional(),
  setup_fee: z.number().min(0).max(10_000_000).optional(),
  trial_days: z.number().int().min(0).max(365),
  status: z.enum(["active", "inactive", "archived"]),
  is_public: z.boolean().optional(),
  tax_included: z.boolean().optional(),
  api_access: z.boolean().optional(),
  white_label: z.boolean().optional(),
  grandfather_existing: z.boolean().optional(),
  support_level: z.enum(["basic", "standard", "priority", "dedicated"]).optional(),
  features: z.array(z.string().max(40)).max(40).nullable(),
  max_staff: lim,
  max_branches: lim,
  max_departments: lim,
  max_ai_drafts_month: lim,
  max_ai_requests_month: lim,
  max_bookings_month: lim,
  max_quotations_month: lim,
  max_storage_mb: lim,
  max_businesses: lim.optional(),
  max_agency_clients: lim.optional(),
  max_qr_codes: lim.optional(),
  max_nfc_chips: lim.optional(),
});
export type PlanInput = z.infer<typeof planSchema>;

export const listPlansAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await perm(context, "businesses.view");
    const plans = (check(await db.from("plans").select("*").order("is_custom").order("position")) ??
      []) as (PlanInput & {
      is_custom: boolean;
      custom_business_id: string | null;
      created_at: string;
      currency: string;
      plan_category: string;
    })[];
    const usage = new Map<string, PlanUsage>();
    if (plans.length) {
      const u = await (context.supabase as Rpc).rpc("plan_usage", {
        _plan_ids: plans.map((p) => p.id),
      });
      if (u.error) throw new Error(u.error.message);
      for (const r of (u.data ?? []) as { plan_id: string; usage: unknown }[])
        usage.set(r.plan_id, parseUsage(r.usage));
    }
    return plans.map((p) => {
      const us = usage.get(p.id) ?? parseUsage(null);
      return { ...p, usage: us, businesses: us.businesses };
    });
  });

export const savePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        plan: planSchema,
        isNew: z.boolean(),
        customBusinessId: bid.nullable().default(null),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await perm(context, "payments.manage");
    const p = data.plan;
    const row = {
      id: p.id,
      name: p.name,
      description: p.description,
      position: p.position,
      monthly_price: p.monthly_price,
      annual_price: p.annual_price,
      trial_days: p.trial_days,
      status: p.status,
      features: p.features,
      max_staff: p.max_staff,
      max_branches: p.max_branches,
      max_departments: p.max_departments,
      max_ai_drafts_month: p.max_ai_drafts_month,
      max_ai_requests_month: p.max_ai_requests_month,
      max_bookings_month: p.max_bookings_month,
      max_quotations_month: p.max_quotations_month,
      max_storage_mb: p.max_storage_mb,
      ...(p.quarterly_price !== undefined ? { quarterly_price: p.quarterly_price } : {}),
      ...(p.half_yearly_price !== undefined ? { half_yearly_price: p.half_yearly_price } : {}),
      ...(p.lifetime_price !== undefined ? { lifetime_price: p.lifetime_price } : {}),
      ...(p.setup_fee !== undefined ? { setup_fee: p.setup_fee } : {}),
      ...(p.is_public !== undefined ? { is_public: p.is_public } : {}),
      ...(p.tax_included !== undefined ? { tax_included: p.tax_included } : {}),
      ...(p.api_access !== undefined ? { api_access: p.api_access } : {}),
      ...(p.white_label !== undefined ? { white_label: p.white_label } : {}),
      ...(p.grandfather_existing !== undefined ? { grandfather_existing: p.grandfather_existing } : {}),
      ...(p.support_level !== undefined ? { support_level: p.support_level } : {}),
      ...(p.max_businesses !== undefined ? { max_businesses: p.max_businesses } : {}),
      ...(p.max_agency_clients !== undefined ? { max_agency_clients: p.max_agency_clients } : {}),
      ...(p.max_qr_codes !== undefined ? { max_qr_codes: p.max_qr_codes } : {}),
      ...(p.max_nfc_chips !== undefined ? { max_nfc_chips: p.max_nfc_chips } : {}),
      updated_at: new Date().toISOString(),
    };
    let action = "plan.created";
    if (data.isNew) {
      // Same id twice (double click / retry) hits the primary key; same name hits plans_active_name_uniq.
      check(
        await db.from("plans").insert({
          ...row,
          is_custom: !!data.customBusinessId,
          custom_business_id: data.customBusinessId,
        }),
      );
    } else {
      if (data.plan.id === "trial" && data.plan.status !== "active")
        throw new Error("The trial plan must stay active (it is the fallback plan).");
      const before = check(
        await db.from("plans").select("status").eq("id", data.plan.id).maybeSingle(),
      ) as { status: string } | null;
      if (!before) throw new Error("That plan no longer exists. Refresh the list.");
      check(await db.from("plans").update(row).eq("id", data.plan.id));
      action =
        before.status !== "archived" && data.plan.status === "archived"
          ? "plan.archived"
          : before.status === "archived" && data.plan.status !== "archived"
            ? "plan.restored"
            : "plan.updated";
    }
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: data.customBusinessId,
      action,
      details: { plan: data.plan.id, status: data.plan.status },
    });
    return { ok: true, id: data.plan.id };
  });

export const duplicatePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().max(30),
        customBusinessId: bid.nullable().default(null),
        name: z.string().trim().max(80).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await perm(context, "payments.manage");
    const src = check(await db.from("plans").select("*").eq("id", data.id).single()) as Record<
      string,
      unknown
    >;
    const id = newPlanId(data.customBusinessId ? `c_${data.customBusinessId}` : String(src["id"]));
    const { created_at: _c, ...rest } = src;
    void _c;
    const scope = {
      name: String(src["name"]),
      plan_category: src["plan_category"] as string,
      currency: src["currency"] as string,
      custom_business_id: data.customBusinessId,
    };
    const others = (check(
      await db.from("plans").select("name, plan_category, currency, custom_business_id"),
    ) ?? []) as {
      name: string;
      plan_category: string;
      currency: string;
      custom_business_id: string | null;
    }[];
    check(
      await db.from("plans").insert({
        ...rest,
        id,
        name: data.name || nextCopyName(scope, others),
        status: data.customBusinessId ? "active" : "inactive",
        is_custom: !!data.customBusinessId,
        custom_business_id: data.customBusinessId,
        updated_at: new Date().toISOString(),
      }),
    );
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: data.customBusinessId,
      action: "plan.duplicated",
      details: { from: data.id, to: id },
    });
    return { id };
  });

export const canDeletePlans = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const r = await (context.supabase as Rpc).rpc("has_role", {
      _user_id: context.userId,
      _role: "admin",
    });
    return { canDelete: r.data === true };
  });

export const deletePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        id: z.string().min(1).max(30),
        confirmName: z.string().max(80),
        reason: z.string().max(300).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    // Master Admin check, row lock, dependency check, delete and audit all run in one database transaction.
    const r = await (context.supabase as Rpc).rpc("admin_delete_plan", {
      _plan_id: data.id,
      _confirm_name: data.confirmName,
      _reason: data.reason,
    });
    if (r.error) throw new Error(planErrorMessage(r.error.message));
    return { ok: true, id: data.id };
  });

export const businessPlanAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: bid }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await perm(context, "businesses.view");
    const [
      biz,
      assign,
      overrides,
      history,
      plans,
      pays,
      staff,
      activity,
      ent,
      ownerLink,
      ownerAccount,
    ] = await Promise.all([
      db
        .from("businesses")
        .select(
          "id, bid, name, business_type, setup_completed, account_status, subscription_status, paid_until, demo_end_date, phone, business_email, city, state, created_at, deleted_at",
        )
        .eq("id", data.businessId)
        .maybeSingle(),
      db.from("business_plans").select("*").eq("business_id", data.businessId).maybeSingle(),
      db
        .from("business_overrides")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false }),
      db
        .from("subscription_history")
        .select("*")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(100),
      db
        .from("plans")
        .select("id, name, status, is_custom, custom_business_id, monthly_price, annual_price")
        .order("position"),
      db
        .from("subscription_payments")
        .select("id, plan_id, months, amount_paise, refunded_paise, status, paid_at, created_at")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(50),
      db
        .from("staff_members")
        .select("id, full_name, status")
        .eq("business_id", data.businessId)
        .is("deleted_at", null)
        .is("archived_at", null)
        .limit(500),
      db
        .from("audit_logs")
        .select("id, action, details, created_at")
        .eq("business_id", data.businessId)
        .order("created_at", { ascending: false })
        .limit(50),
      (
        context.supabase as {
          rpc: (
            f: string,
            a: Record<string, unknown>,
          ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
        }
      ).rpc("business_entitlements", { _business_id: data.businessId }),
      db
        .from("business_owners")
        .select("email")
        .eq("business_id", data.businessId)
        .order("email", { ascending: true })
        .limit(1),
      db
        .from("owner_accounts")
        .select("full_name, login_email, mobile, must_change_password, credentials_delivered")
        .eq("business_id", data.businessId)
        .maybeSingle(),
    ]);
    for (const [label, err] of [
      ["business", biz.error],
      ["plan assignment", assign.error],
      ["overrides", overrides.error],
      ["subscription history", history.error],
      ["plans", plans.error],
      ["payments", pays.error],
      ["staff", staff.error],
      ["activity", activity.error],
      ["entitlements", ent.error],
      ["owner link", ownerLink.error],
      ["owner account", ownerAccount.error],
    ] as const) {
      if (err) throw new Error(`Couldn't load ${label}: ${planErrorMessage(err.message)}`);
    }
    if (!biz.data) throw new Error("Business not found");
    return {
      business: biz.data,
      assignment: assign.data,
      overrides: overrides.data ?? [],
      history: history.data ?? [],
      plans: (
        (plans.data ?? []) as {
          id: string;
          name: string;
          status: string;
          is_custom: boolean;
          custom_business_id: string | null;
          monthly_price: number | null;
          annual_price: number | null;
        }[]
      ).filter((p) => !p.is_custom || p.custom_business_id === data.businessId),
      payments: pays.data ?? [],
      staff: staff.data ?? [],
      activity: activity.data ?? [],
      entitlements: (ent.data ?? null) as import("@/integrations/supabase/types").Json,
      ownerEmail: (ownerLink.data?.[0] as { email?: string } | undefined)?.email ?? "",
      ownerAccount: (ownerAccount.data ?? null) as {
        full_name: string;
        login_email: string;
        mobile: string;
        must_change_password: boolean;
        credentials_delivered: boolean;
      } | null,
    };
  });

export const updateBusinessControlState = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        setupCompleted: z.boolean(),
        accountStatus: z.enum(["active", "pending", "suspended", "inactive", "archived"]),
        subscriptionStatus: z.enum(["active", "demo", "expired", "inactive"]),
        demoEndDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await perm(context, "businesses.manage");
    check(
      await db
        .from("businesses")
        .update({
          setup_completed: data.setupCompleted,
          account_status: data.accountStatus,
          subscription_status: data.subscriptionStatus,
          demo_end_date: data.demoEndDate,
        })
        .eq("id", data.businessId),
    );
    return { ok: true };
  });

export const assignBusinessPlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        action: z.enum(["assign", "extend", "renew", "cancel"]),
        planId: z.string().max(30).optional(),
        expiresAt: z.string().datetime().nullable().optional(),
        months: z.number().int().min(1).max(60).optional(),
        billingInterval: z.enum(["month", "year", "custom", "none"]).optional(),
        customPrice: z.number().min(0).max(100_000_000).nullable().optional(),
        notes: z.string().max(500).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await perm(context, "payments.manage");
    const { data: cur, error: curErr } = await db
      .from("business_plans")
      .select("*")
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (curErr) throw new Error(planErrorMessage(curErr.message));
    const now = new Date().toISOString();
    if (data.action === "assign") {
      if (!data.planId) throw new Error("Choose a plan");
      const { data: p, error: pErr } = await db
        .from("plans")
        .select("id, status, is_custom, custom_business_id")
        .eq("id", data.planId)
        .maybeSingle();
      if (pErr) throw new Error(planErrorMessage(pErr.message));
      if (!p || p.status === "archived") throw new Error("That plan isn't available");
      if (p.is_custom && p.custom_business_id !== data.businessId)
        throw new Error("That custom plan belongs to another business");
      check(
        await db.from("business_plans").upsert(
          {
            business_id: data.businessId,
            plan_id: data.planId,
            expires_at: data.expiresAt ?? null,
            billing_interval: data.billingInterval ?? "month",
            custom_price: data.customPrice ?? null,
            notes: data.notes ?? "",
            started_at: now,
            updated_by: context.userId,
            updated_at: now,
          },
          { onConflict: "business_id" },
        ),
      );
    } else {
      if (!cur) throw new Error("This business has no plan assigned yet");
      if (data.action === "cancel") {
        check(
          await db
            .from("business_plans")
            .update({ expires_at: now, updated_by: context.userId, updated_at: now })
            .eq("business_id", data.businessId),
        );
      } else {
        const months = data.months ?? (cur.billing_interval === "year" ? 12 : 1);
        const base = data.action === "renew" ? null : cur.expires_at;
        check(
          await db
            .from("business_plans")
            .update({
              expires_at: extendUntil(base ?? cur.expires_at, months),
              updated_by: context.userId,
              updated_at: now,
            })
            .eq("business_id", data.businessId),
        );
      }
    }
    await db.from("subscription_history").insert({
      business_id: data.businessId,
      action: `admin.${data.action}`,
      plan_id: data.planId ?? cur?.plan_id ?? null,
      details: { months: data.months ?? null, notes: data.notes ?? "" },
      actor_id: context.userId,
    });
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: data.businessId,
      action: `subscription.${data.action}`,
      details: { plan: data.planId ?? cur?.plan_id },
    });
    return { ok: true };
  });

export const saveBusinessOverride = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: bid,
        kind: z.enum(["limit", "feature"]),
        key: z.string().regex(/^[a-z0-9_]{2,60}$/),
        valueInt: z.number().int().min(0).max(10_000_000).nullable().default(null),
        unlimited: z.boolean().default(false),
        enabled: z.boolean().nullable().default(null),
        reason: z.string().max(300).default(""),
        expiresAt: z.string().datetime().nullable().default(null),
        remove: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await perm(context, "access.manage");
    if (data.remove) {
      check(
        await db
          .from("business_overrides")
          .delete()
          .eq("business_id", data.businessId)
          .eq("kind", data.kind)
          .eq("key", data.key),
      );
    } else {
      if (data.kind === "limit" && !data.unlimited && data.valueInt === null)
        throw new Error("Enter a number or choose unlimited");
      if (data.kind === "feature" && data.enabled === null) throw new Error("Choose on or off");
      check(
        await db.from("business_overrides").upsert(
          {
            business_id: data.businessId,
            kind: data.kind,
            key: data.key,
            value_int: data.kind === "limit" ? data.valueInt : null,
            unlimited: data.kind === "limit" ? data.unlimited : false,
            enabled: data.kind === "feature" ? data.enabled : null,
            mode: data.kind === "feature" ? (data.enabled ? "enable" : "disable") : null,
            reason: data.reason,
            expires_at: data.expiresAt,
            created_by: context.userId,
          },
          { onConflict: "business_id,kind,key" },
        ),
      );
    }
    await db.from("subscription_history").insert({
      business_id: data.businessId,
      action: data.remove ? "override.removed" : "override.set",
      details: {
        kind: data.kind,
        key: data.key,
        value: data.valueInt,
        unlimited: data.unlimited,
        enabled: data.enabled,
        until: data.expiresAt,
        reason: data.reason,
      },
      actor_id: context.userId,
    });
    return { ok: true };
  });
