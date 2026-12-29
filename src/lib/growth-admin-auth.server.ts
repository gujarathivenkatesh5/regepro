/**
 * Server-side authorization guard for Growth & Revenue admin endpoints.
 * Verifies Master Admin (`has_role`) OR delegated `growth.manage` (`has_platform_permission`)
 * through the caller's JWT client before returning `supabaseAdmin`.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type RpcClient = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export async function requireGrowthAdmin(context: {
  supabase: unknown;
  userId: string;
}): Promise<{ db: SupabaseClient<Database>; isMasterAdmin: boolean }> {
  const client = context.supabase as RpcClient;
  // Call via the client receiver because the Supabase client reads `this.rest` inside rpc().
  const [masterRes, growthRes] = await Promise.all([
    client.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    client.rpc("has_platform_permission", { _perm: "growth.manage" }),
  ]);
  const isMasterAdmin = masterRes.data === true;
  if (masterRes.error) throw new Error(masterRes.error.message);
  if (!isMasterAdmin) {
    if (growthRes.error) throw new Error(growthRes.error.message);
    if (growthRes.data !== true) {
      throw new Error("Missing permission: Growth & Revenue. The Super Admin can add it in Admin → Admin Team & Roles.");
    }
  }
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return { db: supabaseAdmin, isMasterAdmin };
}

/** Mirrors Postgres `caller_belongs_to_business` for anti-self-credit / anti-self-approve guards. */
export async function userBelongsToBusiness(
  db: SupabaseClient<Database>,
  userId: string,
  businessId: string,
): Promise<boolean> {
  const [memberRes, staffRes, authRes] = await Promise.all([
    db.from("business_members").select("id").eq("business_id", businessId).eq("user_id", userId).limit(1).maybeSingle(),
    db.from("staff_members").select("id").eq("business_id", businessId).eq("user_id", userId).is("deleted_at", null).limit(1).maybeSingle(),
    db.auth.admin.getUserById(userId),
  ]);
  if (memberRes.error) throw new Error(`Couldn't verify business membership: ${memberRes.error.message}`);
  if (staffRes.error) throw new Error(`Couldn't verify staff membership: ${staffRes.error.message}`);
  if (authRes.error) throw new Error(`Couldn't verify user account: ${authRes.error.message}`);
  if (memberRes.data || staffRes.data) return true;
  const email = authRes.data?.user?.email?.trim().toLowerCase();
  if (!email) return false;
  const ownerRes = await db.from("business_owners").select("business_id").eq("business_id", businessId).ilike("email", email).limit(1).maybeSingle();
  if (ownerRes.error) throw new Error(`Couldn't verify business ownership: ${ownerRes.error.message}`);
  return Boolean(ownerRes.data);
}
