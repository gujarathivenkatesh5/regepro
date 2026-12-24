import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { parseAccess, type PlatformAccess, type PlatformPermission } from "./platform-admin";

export type RpcClient = Pick<SupabaseClient<Database>, "rpc">;
type Ctx = { supabase: RpcClient; userId: string };
export type PermResult = { db: Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"]; access: PlatformAccess; perms: string[] };

/**
 * Server-side permission gate for admin server functions: reads the caller's role with their own session, logs a denied
 * attempt to the permanent admin audit (outside the failed request), then hands back the service-role client.
 */
export async function requirePerm(context: Ctx, need: PlatformPermission | PlatformPermission[], meta: { module: "bulk" | "smart" | "admin"; action: string; target?: string }): Promise<PermResult> {
  const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
  const [roleRes, r] = await Promise.all([
    context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    context.supabase.rpc("my_platform_access"),
  ]);
  if (r.error && roleRes.data !== true) throw new Error("Could not check your admin permissions");
  const parsed = parseAccess(r.data);
  const access: PlatformAccess = roleRes.data === true ? parseAccess({ ...parsed, master: true }) : parsed;
  const list = Array.isArray(need) ? need : [need];
  const ok = access.master || list.some((p) => access.permissions.includes(p) || (p.startsWith("smart.") && access.permissions.includes("smart_connect.manage")));
  if (!ok) {
    await db.rpc("admin_audit", {
      _actor: context.userId, _perm: list.join(" | "), _module: meta.module, _action: meta.action, _target_type: meta.target ?? "", _target_id: "", _label: "",
      _batch: null as unknown as string, _campaign: null as unknown as string, _business: null as unknown as string, _prev: "", _new: "", _reason: "Permission denied", _result: "denied",
    });
    throw new Error(`You do not have permission for this action (${list.join(" or ")})`);
  }
  return { db, access, perms: access.permissions };
}

export function holds(res: Pick<PermResult, "access">, perm: PlatformPermission): boolean {
  return res.access.master || res.access.permissions.includes(perm);
}
