// Server-side permission check with the caller's own session (RLS-backed definer function).
type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };
export async function requirePermission(sb: unknown, businessId: string, permission: string): Promise<void> {
  const { data } = await (sb as Rpc).rpc("has_business_permission", { _business_id: businessId, _permission: permission });
  if (!data) throw new Error("You don't have permission for this in this business");
}
