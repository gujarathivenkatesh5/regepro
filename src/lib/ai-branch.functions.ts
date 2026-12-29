import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { branchSettingsSchema } from "./ai-branch-rules";
import { canManageBusinessAiKeys, DEFAULT_ACCESS, isRunnableTextGenerationModel, modelAllowedForBusiness, providerAllowedForBusiness } from "./ai-hub-rules";
import { platformAiApproved } from "./ai-discovery-rules";
import { applyModePolicy } from "./ai-access-modes";
import { readAllPages } from "./complete-read";

const scope = z.object({ businessId: z.string().regex(BUSINESS_ID_RE) });
async function allowed(context: { supabase: SupabaseClient<Database>; userId: string }, businessId: string) {
  const master = await isMasterAdmin(context);
  if (!master) {
    const client = context.supabase;
    const access = await client.rpc("can_manage_business", { _business_id: businessId });
    if (access.error || !access.data) throw new Error("Business access denied.");
    for (const permission of ["view", "keys", "routes"]) {
      const result = await client.rpc("business_ai_hub_allowed", { _business_id: businessId, _permission: permission });
      if (result.error || !result.data) throw new Error("AI branch configuration is not permitted.");
    }
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

export const myAiBranches = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => scope.parse(data)).handler(async ({ data, context }) => {
    const db = await allowed(context, data.businessId);
    const branches = await readAllPages((from, to) => db.from("branches").select("id, name").eq("business_id", data.businessId).is("deleted_at", null).is("archived_at", null).order("name").order("id").range(from, to));
    const settings = await db.from("business_ai_branch_settings").select("branch_id, key_strategy, routes, updated_at").eq("business_id", data.businessId);
    const keys = await readAllPages((from, to) => db.from("ai_provider_keys").select("id, label, branch_ids").eq("business_id", data.businessId).eq("scope", "business").order("id").range(from, to));
    if (settings.error) throw new Error("Branch AI settings could not be loaded.");
    return { branches, keys, settings: settings.data.map((row) => ({ branchId: row.branch_id, updatedAt: row.updated_at, ...branchSettingsSchema.parse(row) })) };
  });

async function loadBusinessAccess(db: Awaited<ReturnType<typeof allowed>>, businessId: string) {
  const row = await db.from("business_ai_access").select("*").eq("business_id", businessId).maybeSingle();
  if (row.error) throw new Error("AI permissions could not be loaded.");
  const raw = { ...DEFAULT_ACCESS, ...(row.data ?? {}) };
  const { loadModePolicy } = await import("./ai-access-policy.server");
  const policy = await loadModePolicy(db as never, businessId);
  return applyModePolicy({ ...raw, allow_platform: platformAiApproved(raw) }, policy.enabled);
}

export const saveAiBranch = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => scope.extend({ branchId: z.string().uuid(), settings: branchSettingsSchema.nullable() }).parse(data))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await allowed(context, data.businessId);
    const bizAccess = await loadBusinessAccess(db, data.businessId);
    if (!master && !canManageBusinessAiKeys(bizAccess)) {
      throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    }
    const branch = await db.from("branches").select("id").eq("id", data.branchId).eq("business_id", data.businessId).single();
    if (branch.error || !branch.data) throw new Error("Branch access denied.");
    if (data.settings) {
      const { scopedModelRows } = await import("./ai-model-runs.server");
      for (const route of Object.values(data.settings.routes)) {
        for (const [provider, model] of [[route.provider_id, route.model], [route.backup_provider_id, route.backup_model]]) {
          if (!provider) continue;
          if (!master && (!providerAllowedForBusiness(bizAccess, provider) || !modelAllowedForBusiness(bizAccess, model ?? ""))) {
            throw new Error("Choose a permitted provider and a tested text-generation model.");
          }
          // Same rule as owner routes: connectable platform providers are allowed (business keys are tested); own gateways must be active.
          const p = await db.from("ai_providers").select("id, business_owned, business_id, active").eq("id", provider).eq("catalogue_only", false).is("deleted_at", null).single();
          const m = await db.from("ai_models").select("id, provider_id, model_id, status, model_type, test_status").eq("provider_id", provider).eq("model_id", model ?? "").eq("status", "enabled").single();
          if (p.error || m.error || !p.data || (p.data.business_owned && (p.data.business_id !== data.businessId || !p.data.active)) || !m.data) {
            throw new Error("Choose a permitted provider and a tested text-generation model.");
          }
          const [scoped] = await scopedModelRows(db, [m.data], data.businessId);
          if (!scoped || !isRunnableTextGenerationModel(scoped)) {
            throw new Error("Choose a permitted provider and a tested text-generation model.");
          }
        }
      }
    }
    const result = data.settings ? await db.from("business_ai_branch_settings").upsert({ business_id: data.businessId, branch_id: data.branchId, ...data.settings, updated_at: new Date().toISOString() }) : await db.from("business_ai_branch_settings").delete().eq("business_id", data.businessId).eq("branch_id", data.branchId);
    if (result.error) throw new Error("Branch AI settings could not be saved.");
    const audit = await db.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "ai.branch_settings_saved", details: { branch_id: data.branchId, inherited: !data.settings } });
    if (audit.error) throw new Error("Branch change audit could not be saved.");
    return { ok: true };
  });

export const assignAiKeyBranches = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => scope.extend({ keyId: z.string().uuid(), branchIds: z.array(z.string().uuid()) }).parse(data))
  .handler(async ({ data, context }) => {
    const master = await isMasterAdmin(context);
    const db = await allowed(context, data.businessId);
    if (!master && !canManageBusinessAiKeys(await loadBusinessAccess(db, data.businessId))) {
      throw new Error("Missing permission: Add & manage your own AI API keys. Request it in Settings → Access & permissions.");
    }
    for (const id of data.branchIds) {
      const branch = await db.from("branches").select("id").eq("id", id).eq("business_id", data.businessId).single();
      if (branch.error || !branch.data) throw new Error("Branch access denied.");
    }
    const result = await db.from("ai_provider_keys").update({ branch_ids: [...new Set(data.branchIds)] }).eq("id", data.keyId).eq("business_id", data.businessId).eq("scope", "business").select("id").single();
    if (result.error) throw new Error("Key branch assignment could not be saved.");
    await db.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "ai.key_branches_saved", details: { key_id: data.keyId, branch_ids: data.branchIds } });
    return { ok: true };
  });