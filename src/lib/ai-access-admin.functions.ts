// AI Access Management (admin): per-account-level mode switches, default Hybrid order, and each business's
// assigned mode. Caller must hold "ai.manage"; every change is written to audit_logs.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { ACCESS_MODES, ACCOUNT_LEVELS, effectiveStoredMode, enabledModes, levelsForBusiness, modeBlockMessage, normalizePreferredMode, type ModePolicyRow, type StoredMode } from "./ai-access-modes";
import { platformAiApproved } from "./ai-discovery-rules";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import type { UntypedDbClient } from "./untyped-db";

type Ctx = { supabase: unknown; userId: string };
type Db = UntypedDbClient;
async function aiAdmin(context: Ctx): Promise<Db> {
  if (!(await hasPlatformPermOrMaster(context, "ai.manage"))) throw new Error("Only an admin with AI access can do this.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}
function ok<T>(r: { data: T; error: { message: string } | null }, what: string): T { if (r.error) { console.error(what, r.error.message); throw new Error(`${what} could not be loaded or saved.`); } return r.data; }

export type BusinessAccessRow = {
  id: string; bid: string; name: string; accountStatus: string; parents: string[];
  aiEnabled: boolean; allowByok: boolean; allowPlatform: boolean; mode: StoredMode; chosenMode: StoredMode | null; hybridOrder: string | null;
  workingKeys: number; monthRequests: number; monthlyQuota: number | null; blocked: string | null;
};

export const getAiAccessManagement = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ search: z.string().trim().max(80).default(""), page: z.number().int().min(0).max(10_000).default(0) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiAdmin(context);
    const pageSize = 25;
    let bq = db.from("businesses").select("id, bid, name, account_status", { count: "exact" }).is("deleted_at", null).is("archived_at", null).neq("account_status", "archived").order("name").range(data.page * pageSize, data.page * pageSize + pageSize - 1);
    if (data.search) bq = bq.or(`name.ilike.%${data.search.replace(/[%,()]/g, " ")}%,bid.ilike.%${data.search.replace(/[%,()]/g, " ")}%`);
    const [pol, st, biz] = await Promise.all([
      db.from("ai_access_mode_policy").select("account_level, mode, enabled, updated_at"),
      db.from("ai_platform_settings").select("hybrid_order").eq("id", 1).maybeSingle(),
      bq,
    ]);
    const rows = ok(pol, "AI access settings") as (ModePolicyRow & { updated_at: string })[];
    const platform = ok(st, "AI platform settings") as { hybrid_order: string } | null;
    const businesses = (ok(biz, "Businesses") ?? []) as { id: string; bid: string; name: string; account_status: string }[];
    const ids = businesses.map((b) => b.id);
    const month = new Date().toISOString().slice(0, 7);
    const [acc, keys, counters, links] = ids.length ? await Promise.all([
      db.from("business_ai_access").select("business_id, ai_enabled, allow_byok, allow_platform, preferred_mode, hybrid_order, monthly_request_quota, platform_approved_by, platform_approved_at, platform_approval_expires_at").in("business_id", ids),
      db.from("ai_provider_keys").select("business_id, active, last_test_ok").eq("scope", "business").in("business_id", ids),
      db.from("ai_business_counters").select("business_id, month, month_requests").in("business_id", ids),
      db.from("business_group_members").select("business_id, group_id").eq("status", "active").in("business_id", ids),
    ]) : [{ data: [], error: null }, { data: [], error: null }, { data: [], error: null }, { data: [], error: null }];
    const linkRows = (ok(links, "Organization links") ?? []) as { business_id: string; group_id: string }[];
    const groupIds = [...new Set(linkRows.map((l) => l.group_id))];
    const groups = groupIds.length ? (ok(await db.from("business_groups").select("id, kind").in("id", groupIds).eq("status", "active").is("deleted_at", null).is("archived_at", null), "Organizations") ?? []) as { id: string; kind: string }[] : [];
    const kindOf = new Map(groups.map((g) => [g.id, g.kind]));
    type A = { business_id: string; ai_enabled: boolean; allow_byok: boolean; allow_platform: boolean; preferred_mode: StoredMode | null; hybrid_order: string | null; monthly_request_quota: number | null; platform_approved_by: string | null; platform_approved_at: string | null; platform_approval_expires_at: string | null };
    const accMap = new Map(((ok(acc, "AI access") ?? []) as A[]).map((a) => [a.business_id, a]));
    const keyRows = (ok(keys, "AI keys") ?? []) as { business_id: string; active: boolean; last_test_ok: boolean | null }[];
    const ctrMap = new Map(((ok(counters, "AI usage") ?? []) as { business_id: string; month: string; month_requests: number }[]).map((c) => [c.business_id, c]));
    const list: BusinessAccessRow[] = businesses.map((b) => {
      const a = accMap.get(b.id);
      const approved = a ? platformAiApproved(a) : false;
      const allowByok = a?.allow_byok ?? true;
      const base = {
        allow_byok: allowByok,
        allow_platform: approved,
        preferred_mode: normalizePreferredMode({ allow_byok: allowByok, allow_platform: approved, preferred_mode: a?.preferred_mode ?? null }),
      };
      const parents = linkRows.filter((l) => l.business_id === b.id).map((l) => kindOf.get(l.group_id)).filter((k): k is string => !!k);
      const mode = effectiveStoredMode(base);
      const enabled = enabledModes(rows, levelsForBusiness(parents));
      const ctr = ctrMap.get(b.id);
      return {
        id: b.id, bid: b.bid, name: b.name, accountStatus: b.account_status, parents,
        aiEnabled: a?.ai_enabled ?? true, allowByok: base.allow_byok, allowPlatform: approved, mode, chosenMode: a?.preferred_mode ?? null, hybridOrder: a?.hybrid_order ?? null,
        workingKeys: keyRows.filter((k) => k.business_id === b.id && k.active && k.last_test_ok === true).length,
        monthRequests: ctr?.month === month ? ctr.month_requests : 0, monthlyQuota: a?.monthly_request_quota ?? null,
        blocked: (a?.ai_enabled ?? true) ? modeBlockMessage(mode, enabled) : "AI is switched off for this business.",
      };
    });
    return { policy: rows.map((r) => ({ level: r.account_level, mode: r.mode, enabled: r.enabled })), hybridOrder: platform?.hybrid_order === "managed_first" ? "managed_first" : "own_first", businesses: list, total: (biz as { count: number | null }).count ?? list.length, pageSize };
  });

export const saveAiModeSwitch = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ level: z.enum(ACCOUNT_LEVELS), mode: z.enum(ACCESS_MODES), enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiAdmin(context);
    if (data.level === "admin") {
      // Only the main platform admin may change platform-funded AI for admin accounts, so AI admins can't grant it to themselves.
      const { data: isMain } = await (context.supabase as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }> }).rpc("has_role", { _user_id: context.userId, _role: "admin" });
      if (!isMain) throw new Error("Only the main admin can change AI modes for admin accounts.");
    }
    ok(await db.from("ai_access_mode_policy").upsert({ account_level: data.level, mode: data.mode, enabled: data.enabled, updated_by: context.userId, updated_at: new Date().toISOString() }), "AI mode switch");
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai_mode_policy.update", details: data });
    return { ok: true };
  });

export const saveDefaultHybridOrder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ order: z.enum(["own_first", "managed_first"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiAdmin(context);
    ok(await db.from("ai_platform_settings").update({ hybrid_order: data.order, updated_at: new Date().toISOString() }).eq("id", 1), "Hybrid order");
    const { syncPlatformPolicyField } = await import("./ai-custom-policy.server");
    await syncPlatformPolicyField({ fallbackOrder: data.order });
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai_hybrid_order.update", details: data });
    return { ok: true };
  });

/** Assigns a business's AI mode. Granting a mode also grants what it needs (own keys and/or admin-managed models);
 * "off" switches AI off without deleting keys or settings. */
export const assignBusinessAiMode = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), mode: z.enum(["platform", "byok", "hybrid", "off"]), hybridOrder: z.enum(["own_first", "managed_first"]).nullable() }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiAdmin(context);
    const now = new Date().toISOString();
    const patch = data.mode === "off"
      ? { ai_enabled: false, hybrid_order: data.hybridOrder }
      : { ai_enabled: true, preferred_mode: data.mode, allow_byok: data.mode !== "platform", allow_platform: data.mode !== "byok", hybrid_order: data.hybridOrder,
          ...(data.mode !== "byok"
            ? { platform_approved_by: context.userId, platform_approved_at: now, platform_approval_expires_at: null }
            : { platform_approved_by: null, platform_approved_at: null, platform_approval_expires_at: null }) };
    ok(await db.from("business_ai_access").upsert({ business_id: data.businessId, ...patch, updated_by: context.userId, updated_at: now }), "Business AI mode");
    await db.from("audit_logs").insert({ actor_id: context.userId, action: "ai_mode.admin_assign", business_id: data.businessId, details: data });
    return { ok: true };
  });
