import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { hasPlatformPermOrMaster } from "./admin-perms.server";
import { businessIdSchema } from "./business-id";
import { DEFAULT_ACCESS, canManageBusinessAiKeys, type BusinessAiAccess } from "./ai-hub-rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const scope = z.object({ businessId: businessIdSchema.optional() });
async function authorized(client: SupabaseClient<Database>, userId: string, businessId: string | undefined) {
  const isAiAdmin = await hasPlatformPermOrMaster({ supabase: client, userId }, "ai.manage");
  if (businessId) {
    if (!isAiAdmin) {
      const manage = await client.rpc("can_manage_business", { _business_id: businessId });
      if (manage.error || !manage.data) throw new Error("Business access denied.");
      for (const permission of ["view", "models", "keys", "routes"]) {
        const check = await client.rpc("business_ai_hub_allowed", { _business_id: businessId, _permission: permission });
        if (check.error || !check.data) throw new Error("Model testing and routing permissions are required.");
      }
    }
  } else {
    if (!isAiAdmin) throw new Error("Admin AI access denied.");
  }
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  let access: BusinessAiAccess | null = null;
  if (businessId) {
    const r = await db.from("business_ai_access").select("*").eq("business_id", businessId).maybeSingle();
    if (r.error) throw new Error("AI permissions could not be loaded.");
    const preferred = r.data?.preferred_mode;
    const current: BusinessAiAccess = { ...DEFAULT_ACCESS, ...r.data, preferred_mode: preferred === "byok" || preferred === "hybrid" || preferred === "platform" ? preferred : null };
    if (!isAiAdmin) {
      const { loadModePolicy } = await import("./ai-access-policy.server");
      const { ownKeysAllowedByPolicy } = await import("./ai-access-modes");
      if (!ownKeysAllowedByPolicy((await loadModePolicy(db as never, businessId)).enabled)) throw new Error("Own API keys (BYOK and Hybrid) are switched off for this account by the administrator.");
      if (!canManageBusinessAiKeys(current)) throw new Error("Own AI keys are not enabled for this business.");
    }
    access = isAiAdmin ? null : current;
  }
  return { db, access };
}
export const getAiModelRun = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => scope.parse(data))
  .handler(async ({ data, context }) => {
    const { db } = await authorized(context.supabase, context.userId, data.businessId);
    const { latestModelRun } = await import("./ai-model-runs.server");
    return latestModelRun(db, context.userId, data.businessId ?? null);
  });
export const runAiModelVerification = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => scope.extend({ runId: z.string().uuid().optional() }).parse(data))
  .handler(async ({ data, context }) => {
    const { db, access } = await authorized(context.supabase, context.userId, data.businessId);
    const { startModelRun, stepModelRun } = await import("./ai-model-runs.server");
    return data.runId ? stepModelRun(db, context.userId, data.businessId ?? null, data.runId, access) : startModelRun(db, context.userId, data.businessId ?? null, access);
  });