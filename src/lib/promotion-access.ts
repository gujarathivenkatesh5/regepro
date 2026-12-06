export type PermissionClient = {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

async function allowed(client: PermissionClient, name: string, args: Record<string, unknown>) {
  // Call through the receiver: the Cloud client uses `this.rest` internally.
  const result = await client.rpc(name, args);
  if (result.error) throw new Error(result.error.message);
  return result.data === true;
}

export async function platformPromotionAccess(rawClient: unknown, userId: string) {
  const client = rawClient as PermissionClient;
  const [master, view, manage, approve, report, growth, payments] = await Promise.all([
    allowed(client, "has_role", { _user_id: userId, _role: "admin" }),
    ...["promotions.view", "promotions.manage", "promotions.approve", "promotions.export", "growth.manage", "payments.manage"].map(
      (permission) => allowed(client, "has_platform_permission", { _perm: permission }),
    ),
  ]);
  const canWrite = Boolean(master || manage || growth || payments);
  const canApprove = Boolean(canWrite || approve);
  const canExport = Boolean(canWrite || report);
  if (!canWrite && !canApprove && !canExport && !view) throw new Error("Missing permission to access Promotions.");
  return { canWrite, canApprove, canExport };
}

export async function businessPromotionAccess(rawClient: unknown, businessId: string) {
  const client = rawClient as PermissionClient;
  const checks = await Promise.all([
    ["promotions.view", "promotions.create", "promotions.manage", "promotions.redeem", "promotions.approve", "promotions.reports", "loyalty.manage"],
    ["promotions.create", "promotions.manage", "loyalty.manage"],
    ["promotions.manage", "loyalty.manage"],
    ["promotions.redeem", "loyalty.manage"],
    ["promotions.reports", "loyalty.manage"],
    ["promotions.approve", "promotions.manage", "loyalty.manage"],
  ].map((permissions) => allowed(client, "has_any_business_permission", { _business_id: businessId, _permissions: permissions })));
  const [canView, canCreate, canManage, canRedeem, canExport, canApprove] = checks;
  if (!canView) throw new Error("Not authorized for this business's promotions.");
  return { canCreate: Boolean(canCreate), canManage: Boolean(canManage), canRedeem: Boolean(canRedeem), canExport: Boolean(canExport), canApprove: Boolean(canApprove) };
}

/** Approvers may activate pending/paused offers, never revive revoked, expired or deleted records. */
export function promotionStatusAllowed(canManage: boolean, canApprove: boolean, status: string | undefined, softDelete: boolean | undefined, currentStatus: string, deleted: boolean) {
  return canManage || Boolean(canApprove && status === "active" && !softDelete && !deleted && ["draft", "pending", "scheduled", "paused"].includes(currentStatus));
}

export function requirePromotionWrite(canWrite: boolean) {
  if (!canWrite) throw new Error("Read-only promotion access.");
}