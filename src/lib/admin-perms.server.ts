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

export type AnyRpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error?: { message: string } | null }>;
};

/**
 * Checks whether the caller is a Master Admin (`has_role('admin')`) OR holds any of the requested
 * platform permissions. Always calls `.rpc()` on the client receiver and never blocks a Master Admin
 * if `has_platform_permission` fails or returns false.
 */
export async function hasPlatformPermOrMaster(
  context: { supabase: unknown; userId: string },
  perms: string | readonly string[],
): Promise<boolean> {
  const client = context.supabase as AnyRpcClient;
  const list = Array.isArray(perms) ? perms : [perms];
  const [roleRes, ...permRes] = await Promise.all([
    client.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ...list.map((perm) => client.rpc("has_platform_permission", { _perm: perm })),
  ]);
  if (roleRes.data === true) return true;
  if (permRes.some((r) => r.data === true)) return true;
  if (permRes.length > 0 && permRes.every((r) => r.error)) {
    throw new Error("Could not verify your admin permissions. Please try again.");
  }
  if (roleRes.error && permRes.length === 0) {
    throw new Error("Could not verify your admin permissions. Please try again.");
  }
  return false;
}

/**
 * Returns true when the authenticated caller holds the root Master Admin role (`has_role('admin')`).
 * Always invokes `.rpc()` directly on the Supabase client receiver to preserve auth context.
 */
export async function isMasterAdmin(context: { supabase: unknown; userId?: string }): Promise<boolean> {
  if (!context.userId) return false;
  const client = context.supabase as AnyRpcClient;
  const res = await client.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  return res.data === true;
}
