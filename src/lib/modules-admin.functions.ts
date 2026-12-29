// Master Admin → Modules & Features. Reading needs Access Control permission; changing a platform-wide switch or
// plan control is for the main Master Admin only. Writes use the service role after that check and are audit-logged.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { MODULE_CATALOG, catalogueRow, registeredModules, isPlanFeatureKey } from "./module-catalog";
import { FEATURE_KEYS } from "./entitlements";

type Rpc = { supabase: { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown }> }; userId: string };
async function canRead(ctx: Rpc) {
  if (!(await hasPlatformPermOrMaster(ctx, "access.manage"))) throw new Error("Missing permission: Access Control. The Super Admin can add it in Admin → Admin Team & Roles.");
}
async function isMaster(ctx: Rpc) {
  const { data } = await ctx.supabase.rpc("has_role", { _user_id: ctx.userId, _role: "admin" });
  return !!data;
}

/** Everything the Modules & Features screen shows. Also registers any module that is in the code list but not yet in the database. */
export const modulesOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const ctx = context as unknown as Rpc;
    await canRead(ctx);
    const master = await isMaster(ctx);
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    // Automatic registration: add missing rows (never touching plan control of existing rows), refresh metadata.
    const { data: existing, error: exErr } = await sa.from("access_permissions").select("key, plan_gated, area, status, label");
    if (exErr) throw new Error("Couldn't read the module list. Please try again.");
    const have = new Map((existing ?? []).map((r) => [r.key, r]));
    const rows = registeredModules().map((e, i) => catalogueRow(e, 1000 + i));
    const missing = rows.filter((r) => !have.has(r.key));
    if (missing.length) {
      const { error: missErr } = await sa.from("access_permissions").upsert(missing, { onConflict: "key", ignoreDuplicates: true });
      if (missErr) throw new Error(`Couldn't register new modules: ${missErr.message}`);
    }
    for (const r of rows) {
      const h = have.get(r.key);
      if (h && (h.area !== r.area || h.status !== r.status || h.label !== r.label)) {
        const { error: updErr } = await sa.from("access_permissions").update({ area: r.area, status: r.status, label: r.label, updated_at: new Date().toISOString() }).eq("key", r.key);
        if (updErr) throw new Error(`Couldn't refresh module metadata for ${r.key}: ${updErr.message}`);
      }
    }
    const [catRes, flagsRes, plansRes, overridesRes, businessesRes, historyRes] = await Promise.all([
      sa.from("access_permissions").select("key, plan_gated, area, status, updated_at").not("area", "is", null),
      sa.from("feature_flags").select("key, enabled").like("key", "module.%"),
      sa.from("plans").select("id, name, status, features").neq("status", "archived").order("position", { ascending: true }),
      sa.from("business_overrides").select("key, mode, enabled, expires_at").eq("kind", "feature"),
      sa.from("businesses").select("id", { count: "exact", head: true }).is("deleted_at", null),
      sa.from("admin_action_audit").select("id, created_at, action, target_id, target_label, prev_status, new_status, reason").eq("module", "admin").in("action", ["module.switch", "module.plan_control"]).order("created_at", { ascending: false }).limit(30),
    ]);
    if (catRes.error) throw new Error(`Couldn't load module catalog: ${catRes.error.message}`);
    if (flagsRes.error) throw new Error(`Couldn't load module switches: ${flagsRes.error.message}`);
    if (plansRes.error) throw new Error(`Couldn't load plans: ${plansRes.error.message}`);
    if (overridesRes.error) throw new Error(`Couldn't load business overrides: ${overridesRes.error.message}`);
    if (businessesRes.error) throw new Error(`Couldn't count businesses: ${businessesRes.error.message}`);
    if (historyRes.error) throw new Error(`Couldn't load module history: ${historyRes.error.message}`);
    const cat = catRes.data;
    const flags = flagsRes.data;
    const plans = plansRes.data;
    const overrides = overridesRes.data;
    const businesses = businessesRes.count;
    const history = historyRes.data;
    const switches: Record<string, boolean> = {};
    for (const f of flags ?? []) switches[f.key.slice(7)] = f.enabled;
    const now = Date.now();
    const custom: Record<string, { on: number; off: number }> = {};
    for (const o of overrides ?? []) {
      if (o.expires_at && Date.parse(o.expires_at) <= now) continue;
      const c = (custom[o.key] ??= { on: 0, off: 0 });
      const on = o.mode ? o.mode === "enable" : o.enabled === true;
      if (on) c.on++; else c.off++;
    }
    return {
      master,
      inDatabase: Object.fromEntries((cat ?? []).map((r) => [r.key, { planGated: r.plan_gated, updatedAt: r.updated_at }])) as Record<string, { planGated: boolean; updatedAt: string }>,
      switches, custom, businesses: businesses ?? 0,
      plans: (plans ?? []).map((p) => ({ id: p.id, name: p.name, features: (p.features ?? null) as string[] | null })),
      history: history ?? [], registeredNow: missing.length,
    };
  });

const keySchema = z.string().regex(/^[a-z_]{2,50}$/);
const known = new Set<string>([...MODULE_CATALOG.filter((e) => !e.core && e.status !== "planned").map((e) => e.key), ...FEATURE_KEYS.map((f) => f.key)]);

/** Switch a module (or a whole plan feature) on or off for every business. Main Master Admin only. */
export const setModuleSwitch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string; enabled: boolean; reason: string }) => z.object({ key: keySchema, enabled: z.boolean(), reason: z.string().trim().min(3, "Add a short reason").max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Rpc;
    if (!(await isMaster(ctx))) throw new Error("Only the Master Admin can switch modules for the whole platform.");
    if (!known.has(data.key)) throw new Error("This module can't be switched off.");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const flagKey = `module.${data.key}`;
    const { data: before, error: beforeErr } = await sa.from("feature_flags").select("enabled").eq("key", flagKey).maybeSingle();
    if (beforeErr) throw new Error(`Couldn't read current switch state: ${beforeErr.message}`);
    const label = MODULE_CATALOG.find((e) => e.key === data.key)?.label ?? FEATURE_KEYS.find((f) => f.key === data.key)?.label ?? data.key;
    const { error } = await sa.from("feature_flags").upsert({ key: flagKey, label: label.slice(0, 120), description: data.reason.slice(0, 500), enabled: data.enabled, updated_at: new Date().toISOString() }, { onConflict: "key" });
    if (error) throw new Error("Couldn't save the switch. Please try again.");
    const { error: auditErr } = await sa.from("admin_action_audit").insert({ actor_id: ctx.userId, actor_role: "master_admin", module: "admin", action: "module.switch", target_type: "module", target_id: data.key, target_label: label, prev_status: before ? (before.enabled ? "on" : "off") : "on", new_status: data.enabled ? "on" : "off", reason: data.reason, result: "ok" });
    if (auditErr) console.error("[modules-admin] audit insert failed:", auditErr.message);
    return { ok: true };
  });

/** Decide whether a module follows subscription plans (via its plan feature) or stays available to every plan. Main Master Admin only. */
export const setModulePlanControl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { key: string; planGated: boolean; reason: string }) => z.object({ key: keySchema, planGated: z.boolean(), reason: z.string().trim().min(3, "Add a short reason").max(300) }).parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as unknown as Rpc;
    if (!(await isMaster(ctx))) throw new Error("Only the Master Admin can change which plans include a module.");
    const e = MODULE_CATALOG.find((x) => x.key === data.key);
    if (!e || e.core || e.status === "planned") throw new Error("This module isn't controlled by plans.");
    if (isPlanFeatureKey(e.key)) throw new Error("This section is itself a plan feature; choose it in Subscription Plans.");
    if (!e.parent) throw new Error("This module isn't tied to a plan feature yet, so plans can't include or exclude it.");
    const { supabaseAdmin: sa } = await import("@/integrations/supabase/client.server");
    const { data: before, error: beforeErr } = await sa.from("access_permissions").select("plan_gated").eq("key", data.key).maybeSingle();
    if (beforeErr) throw new Error(`Couldn't read current plan control setting: ${beforeErr.message}`);
    if (!before) throw new Error("Open Modules & Features again so the module is registered first.");
    const { error } = await sa.from("access_permissions").update({ plan_gated: data.planGated, updated_at: new Date().toISOString() }).eq("key", data.key);
    if (error) throw new Error("Couldn't save. Please try again.");
    const { error: auditErr } = await sa.from("admin_action_audit").insert({ actor_id: ctx.userId, actor_role: "master_admin", module: "admin", action: "module.plan_control", target_type: "module", target_id: data.key, target_label: e.label, prev_status: before.plan_gated ? "plan" : "all_plans", new_status: data.planGated ? "plan" : "all_plans", reason: data.reason, result: "ok" });
    if (auditErr) console.error("[modules-admin] audit insert failed:", auditErr.message);
    return { ok: true };
  });
