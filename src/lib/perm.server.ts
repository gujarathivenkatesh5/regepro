// Server-side permission check with the caller's own session (RLS-backed definer function).
// When `userId` is supplied, Master Admin (`has_role('admin')`) bypasses per-business denials.
type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };
export async function requirePermission(sb: unknown, businessId: string, permission: string, userId?: string): Promise<void> {
  const client = sb as Rpc;
  if (userId) {
    const [masterRes, permRes] = await Promise.all([
      client.rpc("has_role", { _user_id: userId, _role: "admin" }),
      client.rpc("has_business_permission", { _business_id: businessId, _permission: permission }),
    ]);
    if (masterRes.data === true || permRes.data === true) return;
    throw new Error("You don't have permission for this in this business");
  }
  const { data } = await client.rpc("has_business_permission", { _business_id: businessId, _permission: permission });
  if (!data) throw new Error("You don't have permission for this in this business");
}
