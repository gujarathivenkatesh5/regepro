// Server functions for Master Admin & business-owner custom AI model selection, check frequency, and feature overrides.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster, isMasterAdmin } from "./admin-perms.server";
import { BUSINESS_ID_RE } from "./business-id";
import { aiHubPermissionAllowed, DEFAULT_ACCESS } from "./ai-hub-rules";
import {
  businessCustomPolicyPatchSchema,
  customAiPolicySchema,
  DEFAULT_CUSTOM_AI_POLICY,
  resolveEffectivePolicy,
} from "./ai-custom-policy";
import {
  clearBusinessCustomPolicy,
  loadBusinessCustomPolicy,
  loadPlatformCustomPolicy,
  saveBusinessCustomPolicy,
  savePlatformCustomPolicy,
} from "./ai-custom-policy.server";
import type { UntypedDbClient } from "./untyped-db";

type Ctx = { supabase: unknown; userId: string };
type Db = UntypedDbClient;

async function aiAdmin(context: Ctx): Promise<Db> {
  if (!(await hasPlatformPermOrMaster(context, "ai.manage"))) {
    throw new Error("Only an admin with AI access can change platform AI logic.");
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as unknown as Db;
}

async function aiBusinessMgr(context: Ctx, businessId: string, needEdit = false): Promise<Db> {
  const master = await isMasterAdmin(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const db = supabaseAdmin as unknown as Db;
  if (master) return db;
  const { data } = await (
    context.supabase as { rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }> }
  ).rpc("can_manage_business", { _business_id: businessId });
  if (!data) throw new Error("You can't manage this business.");
  if (needEdit) {
    const ba = await db.from("business_ai_access").select("hub_permissions").eq("business_id", businessId).maybeSingle();
    const perms = ((ba.data as { hub_permissions?: string[] } | null)?.hub_permissions) ?? DEFAULT_ACCESS.hub_permissions;
    if (!aiHubPermissionAllowed(perms, "routes")) {
      throw new Error("Missing permission: edit AI routing rules for this business.");
    }
  }
  return db;
}

export const getCustomAiPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await aiAdmin(context);
    const policy = await loadPlatformCustomPolicy(db);
    return { policy };
  });

export const saveCustomAiPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => customAiPolicySchema.parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiAdmin(context);
    const policy = await savePlatformCustomPolicy(db, data, context.userId);
    return { ok: true, policy };
  });

export const resetCustomAiPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await aiAdmin(context);
    const policy = await savePlatformCustomPolicy(db, DEFAULT_CUSTOM_AI_POLICY, context.userId);
    return { ok: true, policy };
  });

export const getBusinessCustomAiPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiBusinessMgr(context, data.businessId, false);
    const [platform, business] = await Promise.all([
      loadPlatformCustomPolicy(db),
      loadBusinessCustomPolicy(data.businessId),
    ]);
    return {
      platform,
      business,
      canCustomize: platform.allowBusinessCustomPolicy,
      effective: resolveEffectivePolicy({ platform, business, feature: "review" }),
    };
  });

export const saveBusinessCustomAiPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        patch: businessCustomPolicyPatchSchema,
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const db = await aiBusinessMgr(context, data.businessId, true);
    const platform = await loadPlatformCustomPolicy(db);
    if (!platform.allowBusinessCustomPolicy && !(await isMasterAdmin(context))) {
      throw new Error("Master Admin has locked custom AI routing overrides for businesses.");
    }
    const business = await saveBusinessCustomPolicy(db, data.businessId, data.patch, context.userId);
    return { ok: true, business };
  });

export const resetBusinessCustomAiPolicy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE) }).parse(d))
  .handler(async ({ data, context }) => {
    const db = await aiBusinessMgr(context, data.businessId, true);
    await clearBusinessCustomPolicy(db, data.businessId, context.userId);
    return { ok: true };
  });
