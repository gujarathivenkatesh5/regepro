/**
 * Server-side helpers for resolving mobile numbers across owner_accounts, active staff_members,
 * internal @mobile.reviewgeniepro.invalid logins, and auth.users user_metadata.wallet_mobile.
 */
import { mobileLoginEmail, mobileLookupVariants, normalizeMobile } from "./account-rules";

type AdminClient = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
type RpcLike = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

export type ResolvedMobileLogin = {
  userId: string | null;
  email: string;
  source: "owner_accounts" | "staff_members" | "auth_mobile" | "auth_meta";
};

function isMissingRpcError(err: { message?: string } | null | undefined): boolean {
  const m = String(err?.message ?? "").toLowerCase();
  return m.includes("could not find the function") || m.includes("does not exist") || m.includes("pgrst202");
}

/**
 * Resolves a normalized mobile number to its login email (and user_id when known).
 * Throws only on genuine database/service failures — returns null when no account matches.
 */
export async function resolveLoginByMobile(
  admin: AdminClient,
  mobileInput: string,
): Promise<ResolvedMobileLogin | null> {
  const normalized = normalizeMobile(mobileInput);
  if (normalized.length < 10 || normalized.length > 15) return null;

  const rpcRes = await (admin as unknown as RpcLike).rpc("resolve_login_email_by_mobile", {
    _digits: normalized,
  });
  if (!rpcRes.error) {
    const row = rpcRes.data as { user_id?: string | null; email?: string; source?: string } | null;
    if (row && typeof row.email === "string" && row.email.trim()) {
      const src =
        row.source === "owner_accounts" ||
        row.source === "staff_members" ||
        row.source === "auth_mobile" ||
        row.source === "auth_meta"
          ? row.source
          : "owner_accounts";
      return {
        userId: row.user_id ?? null,
        email: row.email.toLowerCase(),
        source: src,
      };
    }
    return null;
  }

  if (!isMissingRpcError(rpcRes.error)) {
    throw new Error(rpcRes.error.message);
  }

  // Fallback before SQL 30 is applied: match common legacy formats + active staff only.
  const variants = mobileLookupVariants(normalized);
  const { data: acc, error: accErr } = await admin
    .from("owner_accounts")
    .select("user_id, login_email")
    .in("mobile", variants)
    .limit(1)
    .maybeSingle();
  if (accErr) throw new Error(accErr.message);
  if (acc?.login_email) {
    return { userId: acc.user_id, email: acc.login_email.toLowerCase(), source: "owner_accounts" };
  }

  const { data: staff, error: staffErr } = await admin
    .from("staff_members")
    .select("user_id, login_email")
    .is("deleted_at", null)
    .in("login_mobile", variants)
    .neq("login_email", "")
    .limit(1);
  if (staffErr) throw new Error(staffErr.message);
  if (staff?.[0]?.login_email) {
    return {
      userId: staff[0].user_id ?? null,
      email: staff[0].login_email.toLowerCase(),
      source: "staff_members",
    };
  }

  return null;
}

/**
 * Looks up an existing auth.users row by email via SQL 30's O(1) service-role RPC,
 * falling back to paginated auth.admin.listUsers if SQL 30 hasn't been deployed yet.
 */
export async function findExistingAuthUser(
  admin: AdminClient,
  rawEmail: string,
): Promise<{ id: string; email: string; userMetadata: Record<string, unknown> } | null> {
  const target = rawEmail.trim().toLowerCase();
  if (!target) return null;

  const rpcRes = await (admin as unknown as RpcLike).rpc("find_auth_user_by_email", {
    _email: target,
  });
  if (!rpcRes.error) {
    const row = rpcRes.data as {
      id?: string;
      email?: string;
      raw_user_meta_data?: Record<string, unknown>;
    } | null;
    if (row?.id && row.email) {
      return {
        id: row.id,
        email: row.email.toLowerCase(),
        userMetadata: row.raw_user_meta_data ?? {},
      };
    }
    return null;
  }

  if (!isMissingRpcError(rpcRes.error)) {
    throw new Error(rpcRes.error.message);
  }

  // Fallback before SQL 30 is applied.
  const perPage = 1000;
  for (let page = 1; page <= 20; page++) {
    const res = await admin.auth.admin.listUsers({ page, perPage });
    if (res.error) throw new Error(res.error.message);
    const users = res.data?.users ?? [];
    const hit = users.find((u) => (u.email ?? "").toLowerCase() === target);
    if (hit) {
      return {
        id: hit.id,
        email: (hit.email ?? target).toLowerCase(),
        userMetadata: (hit.user_metadata as Record<string, unknown>) ?? {},
      };
    }
    if (users.length < perPage) break;
  }
  return null;
}

/**
 * Checks whether a normalized mobile number is already bound to a different user across
 * owner_accounts, active staff_members, internal mobile emails, or wallet_mobile metadata.
 */
export async function mobileInUseByOther(
  admin: AdminClient,
  mobileInput: string,
  exceptUserId?: string,
): Promise<{ userId: string | null; email: string } | null> {
  const normalized = normalizeMobile(mobileInput);
  if (normalized.length < 10 || normalized.length > 15) return null;

  const resolved = await resolveLoginByMobile(admin, normalized);
  if (resolved) {
    if (!exceptUserId || resolved.userId !== exceptUserId) {
      return { userId: resolved.userId, email: resolved.email };
    }
  }

  // Double-check the internal synthetic mobile address as well in case fallback mode ran.
  const synthetic = mobileLoginEmail(normalized);
  const authHit = await findExistingAuthUser(admin, synthetic);
  if (authHit && (!exceptUserId || authHit.id !== exceptUserId)) {
    return { userId: authHit.id, email: authHit.email };
  }
  return null;
}

/** Keeps auth.users.user_metadata.wallet_mobile synced with normalized mobile (or removes if blank). */
export async function syncAuthWalletMobileMeta(
  admin: AdminClient,
  userId: string,
  normalizedMobile: string,
): Promise<void> {
  const existing = await admin.auth.admin.getUserById(userId);
  if (existing.error || !existing.data.user) return;
  const meta = { ...((existing.data.user.user_metadata as Record<string, unknown>) ?? {}) };
  if (normalizedMobile) meta["wallet_mobile"] = `+${normalizedMobile}`;
  else delete meta["wallet_mobile"];
  await admin.auth.admin.updateUserById(userId, { user_metadata: meta }).catch(() => undefined);
}
