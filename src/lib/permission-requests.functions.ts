import { BUSINESS_ID_RE } from "@/lib/business-id";
// Permissions Center: owners see why each feature is on/off and request access; admins approve or deny.
// Owner calls verify can_manage_business with the caller's session; decisions verify access.manage.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { planDefault, resolvePermission, type CatalogueEntry } from "./access-control";
import { DEFAULT_ACCESS } from "./ai-hub-rules";
import { readAllPages } from "./complete-read";
import { approvalExpiry, explainAiKeys, explainBlock, isValidRequestKey, SPECIAL_REQUEST_KEYS, type BlockExplanation } from "./permission-requests";

type Rpc = { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
const bizId = z.string().regex(BUSINESS_ID_RE);

async function mustManage(ctx: { supabase: unknown }, businessId: string) {
  const { data, error } = await (ctx.supabase as Rpc).rpc("can_manage_business", { _business_id: businessId });
  if (error || data !== true) throw new Error("You can't manage this business.");
}
async function mustAccessAdmin(ctx: { supabase: unknown; userId: string }) {
  if (!(await hasPlatformPermOrMaster(ctx, "access.manage"))) throw new Error("Missing permission: Access Control. Ask the Super Admin to add it to your admin role (Admin → Admin Team & Roles).");
}

export type AccessRow = { key: string; label: string; category: string; allowed: boolean; planIncludes: boolean; explanation: BlockExplanation; pending: boolean };

/** Every permission for one business with the reason it's on or off, plus this business's requests. */
export const myAccessOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string }) => z.object({ businessId: bizId }).parse(d))
  .handler(async ({ data, context }) => {
    await mustManage(context, data.businessId);
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const id = data.businessId;
    const [cat, flags, biz, ovs, links, rules, planId, ai, reqs] = await Promise.all([
      sa.from("access_permissions").select("key, category, label, parent_feature, plan_gated, enforcement, position").order("category").order("position"),
      sa.from("feature_flags").select("key, enabled").like("key", "module.%"),
      sa.from("businesses").select("account_status").eq("id", id).maybeSingle(),
      sa.from("business_overrides").select("key, mode, enabled, expires_at").eq("business_id", id).eq("kind", "feature"),
      sa.from("business_group_members").select("group_id").eq("business_id", id).eq("status", "active"),
      sa.from("user_permission_overrides").select("key, expires_at").eq("business_id", id).eq("user_id", context.userId),
      sa.rpc("business_plan_id", { _business_id: id }),
      sa.from("business_ai_access").select("allow_byok,hub_permissions,allow_platform,platform_approved_by,platform_approved_at,platform_approval_expires_at").eq("business_id", id).maybeSingle(),
      readAllPages((from, to) => sa.from("permission_requests").select("id,permission_key,reason,requested_days,status,decision_note,expires_at,created_at,decided_at,requester_email").eq("business_id", id).order("created_at", { ascending: false }).order("id").range(from, to)).then((data) => ({ data, error: null })),
    ]);
    for (const r of [cat, flags, biz, ovs, links, rules, ai, reqs]) if (r.error) throw new Error("Permissions could not be loaded. Please try again.");
    const groupIds = (links.data ?? []).map((l) => l.group_id);
    const pols = groupIds.length ? await sa.from("organization_permissions").select("key, mode, expires_at").in("group_id", groupIds) : { data: [], error: null };
    if (pols.error) throw new Error("Permissions could not be loaded. Please try again.");
    const { data: plan } = await sa.from("plans").select("id, name, features").eq("id", String(planId.data ?? "trial")).maybeSingle();
    const planFeatures = (plan?.features ?? null) as string[] | null;
    const switches: Record<string, boolean> = {};
    for (const f of flags.data ?? []) switches[f.key.slice(7)] = f.enabled;
    const pending = new Set((reqs.data ?? []).filter((r) => r.status === "pending").map((r) => r.permission_key));
    const rows: AccessRow[] = (cat.data ?? []).map((c) => {
      const entry = c as CatalogueEntry;
      const decision = resolvePermission({ key: c.key, accountStatus: biz.data?.account_status ?? "active", catalogue: entry, platformSwitches: switches, overrides: (ovs.data ?? []) as never, orgPolicies: (pols.data ?? []) as never, userRestrictions: rules.data ?? [], planFeatures });
      const planIncludes = planDefault(entry, c.key, planFeatures);
      return { key: c.key, label: c.label, category: c.category, allowed: decision.allowed, planIncludes, explanation: explainBlock(decision, planIncludes), pending: pending.has(c.key) };
    });
    const aiAccess = { ...DEFAULT_ACCESS, ...(ai.data ?? {}) } as { allow_byok: boolean; hub_permissions: string[] };
    const aiExp = explainAiKeys({ allow_byok: aiAccess.allow_byok, hub_permissions: aiAccess.hub_permissions ?? [] });
    const special = SPECIAL_REQUEST_KEYS[0];
    rows.unshift({ key: special.key, label: special.label, category: special.category, allowed: aiExp.cause === "none", planIncludes: true, explanation: aiExp, pending: pending.has(special.key) });
    const { platformAiApproved } = await import("./ai-discovery-rules");
    const platformAllowed = ai.data ? platformAiApproved(ai.data) : false;
    rows.unshift({ key: "ai.platform_usage", label: "Use administrator-funded AI", category: "ai", allowed: platformAllowed, planIncludes: true, pending: pending.has("ai.platform_usage"), explanation: platformAllowed ? explainBlock({ allowed: true, source: "override" }, true) : { cause: "admin", title: "Administrator approval required", message: "Your own AI keys are the default. Request approval to use administrator-funded AI.", canRequest: true, fix: null } });
    return { plan: { id: plan?.id ?? String(planId.data ?? "trial"), name: plan?.name ?? "Trial" }, rows, requests: reqs.data ?? [] };
  });

/** Ask the administrator for one permission, optionally for a number of days. */
export const requestPermission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; key: string; reason: string; days: number | null }) => z.object({ businessId: bizId, key: z.string().max(60), reason: z.string().trim().min(5, "Add a short reason (at least 5 characters)").max(500), days: z.number().int().min(1).max(365).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    await mustManage(context, data.businessId);
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const cat = await readAllPages((from, to) =>
      sa.from("access_permissions").select("key").order("key").range(from, to),
    );
    if (!isValidRequestKey(data.key, cat.map((c) => c.key))) throw new Error("This permission can't be requested.");
    const email = typeof context.claims?.email === "string" ? context.claims.email : "";
    const { error } = await (context.supabase as unknown as { from: (t: string) => { insert: (r: unknown) => PromiseLike<{ error: { message: string } | null }> } })
      .from("permission_requests").insert({ business_id: data.businessId, requested_by: context.userId, requester_email: email.slice(0, 320), permission_key: data.key, reason: data.reason, requested_days: data.days });
    if (error) throw new Error(/duplicate|unique/i.test(error.message) ? "A request for this permission is already waiting for the administrator." : "The request couldn't be sent.");
    return { ok: true };
  });

export const cancelPermissionRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string }) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const { data: row, error } = await db.from("permission_requests").update({ status: "cancelled" }).eq("id", data.id).eq("status", "pending").select("id").maybeSingle();
    if (error || !row) throw new Error("Only your own waiting requests can be cancelled.");
    return { ok: true };
  });

/** Admin list of requests with business names. */
export const listPermissionRequests = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { status: "pending" | "all" }) => z.object({ status: z.enum(["pending", "all"]) }).parse(d))
  .handler(async ({ data, context }) => {
    await mustAccessAdmin(context);
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const [reqs, catalogue] = await Promise.all([readAllPages((from, to) => {
      let q = sa.from("permission_requests").select("id,business_id,permission_key,reason,requested_days,status,decision_note,expires_at,created_at,decided_at,requester_email").order("created_at", { ascending: false }).order("id");
      if (data.status === "pending") q = q.eq("status", "pending");
      return q.range(from, to);
    }), sa.from("access_permissions").select("key,label,plan_gated,parent_feature")]);
    if (catalogue.error) throw new Error("Requests could not be loaded.");
    const cat = catalogue.data;
    const ids = [...new Set((reqs ?? []).map((r) => r.business_id))];
    const bizRes = ids.length
      ? await sa.from("businesses").select("id, name, bid").in("id", ids)
      : { data: [], error: null };
    if (bizRes.error) throw new Error("Requests could not be loaded.");
    const names = new Map((bizRes.data ?? []).map((b) => [b.id, b]));
    const catByKey = new Map((cat ?? []).map((c) => [c.key, c]));
    const labels = new Map<string, string>([
      ...(cat ?? []).map((c) => [c.key, c.label] as [string, string]),
      ...SPECIAL_REQUEST_KEYS.map((s) => [s.key, s.label] as [string, string]),
    ]);
    const gatedBizIds = [
      ...new Set(
        (reqs ?? [])
          .filter((r) => catByKey.get(r.permission_key)?.plan_gated)
          .map((r) => r.business_id),
      ),
    ];
    const planIdByBiz = new Map<string, string>();
    for (let i = 0; i < gatedBizIds.length; i += 20) {
      const batch = gatedBizIds.slice(i, i + 20);
      const resolved = await Promise.all(
        batch.map(async (id) => {
          const { data: pid, error } = await sa.rpc("business_plan_id", { _business_id: id });
          if (error) throw new Error("Requests could not be loaded.");
          return [id, String(pid ?? "trial")] as const;
        }),
      );
      for (const [id, pid] of resolved) planIdByBiz.set(id, pid);
    }
    const uniquePlanIds = [...new Set(planIdByBiz.values())];
    const planFeaturesById = new Map<string, string[] | null>();
    if (uniquePlanIds.length > 0) {
      const planRes = await sa.from("plans").select("id, features").in("id", uniquePlanIds);
      if (planRes.error) throw new Error("Requests could not be loaded.");
      for (const p of planRes.data ?? []) {
        planFeaturesById.set(p.id, (p.features ?? null) as string[] | null);
      }
    }
    return (reqs ?? []).map((r) => {
      const c = catByKey.get(r.permission_key);
      const planIncludes =
        !c || !c.plan_gated
          ? true
          : planDefault(
              c as CatalogueEntry,
              c.key,
              planFeaturesById.get(planIdByBiz.get(r.business_id) ?? "trial") ?? null,
            );
      return {
        ...r,
        label: labels.get(r.permission_key) ?? r.permission_key,
        business_name: names.get(r.business_id)?.name ?? r.business_id,
        bid: names.get(r.business_id)?.bid ?? null,
        plan_includes: planIncludes,
      };
    });
  });

/** Approve (applies the permission, optionally time-limited) or deny a request. */
export const decidePermissionRequest = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { id: string; approve: boolean; days: number | null; note: string }) => z.object({ id: z.string().uuid(), approve: z.boolean(), days: z.number().int().min(1).max(365).nullable(), note: z.string().max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const result = await context.supabase.rpc("decide_permission_request_input", { _id: data.id, _approve: data.approve, ... (data.days === null ? {} : { _days: data.days }), _note: data.note });
    if (result.error) throw new Error("The decision could not be saved: " + result.error.message);
    return { ok: true };
  });
