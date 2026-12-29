import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createPublicClient } from "./public-client.server";
import {
  formatMobileFromLoginEmail,
  isEmailIdentifier,
  isMobileLoginEmail,
  isValidWalletMobile,
  mobileLoginEmail,
  normalizeMobile,
  normalizeMobileWithDialCode,
  passwordStrongEnough,
  signedInByEmailLink,
  signInServiceDown,
  SIGN_IN_UNAVAILABLE,
  tempPasswordExpired,
} from "./account-rules";

const WRONG = "Wrong email/mobile number or password.";

async function sha256(text: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Owner/admin sign-in with an email address OR an assigned mobile number. Rate-limited per visitor+identifier,
 * refuses expired temporary passwords, and returns the session tokens for the browser to store.
 */
export const signInWithIdentifier = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ identifier: z.string().trim().min(3).max(255), password: z.string().min(1).max(200) }).parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { resolveLoginByMobile } = await import("./mobile-auth.server");
    const ip = getRequestHeader("cf-connecting-ip") ?? getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const isEmail = isEmailIdentifier(data.identifier);
    const normalizedId = isEmail ? data.identifier.toLowerCase() : normalizeMobile(data.identifier);
    const { data: allowed, error: rateErr } = await supabaseAdmin.rpc("allow_login_attempt", {
      _key_hash: await sha256(`${ip}|${normalizedId}`),
    });
    if (rateErr != null) throw new Error(SIGN_IN_UNAVAILABLE);
    if (allowed !== true) throw new Error("Too many sign-in attempts. Please wait 15 minutes and try again.");

    let email = normalizedId;
    if (!isEmail) {
      let resolved: Awaited<ReturnType<typeof resolveLoginByMobile>>;
      try {
        resolved = await resolveLoginByMobile(supabaseAdmin, normalizedId);
      } catch {
        throw new Error(SIGN_IN_UNAVAILABLE);
      }
      email = resolved?.email ?? mobileLoginEmail(normalizedId);
    }

    const { data: auth, error } = await createPublicClient().auth.signInWithPassword({ email, password: data.password });
    if (error || !auth.session) {
      if (signInServiceDown(error)) throw new Error(SIGN_IN_UNAVAILABLE);
      if (error?.message?.toLowerCase().includes("confirm")) throw new Error("Please confirm your email first, then sign in.");
      throw new Error(WRONG);
    }
    const { data: acc } = await supabaseAdmin
      .from("owner_accounts")
      .select("must_change_password, temp_password_expires_at")
      .eq("user_id", auth.session.user.id)
      .maybeSingle();
    if (acc && tempPasswordExpired(acc.must_change_password, acc.temp_password_expires_at, new Date())) {
      { await supabaseAdmin.auth.admin.signOut(auth.session.access_token, "local").catch(() => undefined); throw new Error("Your temporary password has expired. Please ask your admin for a new one."); }
    }
    const { data: staffLogin } = await supabaseAdmin
      .from("staff_members")
      .select("must_change_password, temp_password_expires_at")
      .is("deleted_at", null)
      .eq("login_email", email)
      .eq("must_change_password", true)
      .limit(1);
    const sl = staffLogin?.[0];
    if (sl && tempPasswordExpired(sl.must_change_password, sl.temp_password_expires_at, new Date())) {
      // Never lock out a Master Admin or active platform admin because of a test staff record.
      const [masterRole, platformAdmin] = await Promise.all([
        supabaseAdmin.from("user_roles").select("id").eq("user_id", auth.session.user.id).eq("role", "admin").limit(1),
        supabaseAdmin.from("platform_admins").select("id").eq("user_id", auth.session.user.id).eq("active", true).limit(1),
      ]);
      const isPlatformAdmin = (masterRole.data?.length ?? 0) > 0 || (platformAdmin.data?.length ?? 0) > 0;
      if (!isPlatformAdmin) {
        await supabaseAdmin.auth.admin.signOut(auth.session.access_token, "local").catch(() => undefined);
        throw new Error("Your temporary password has expired. Please ask your manager for a new one.");
      }
    }

    return { access_token: auth.session.access_token, refresh_token: auth.session.refresh_token };
  });

/** Change own password. Needs the current (or temporary) password; clears the "must change" flag. */
export const changeMyPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ currentPassword: z.string().min(1).max(200), newPassword: z.string().max(200) })
      .refine((v) => passwordStrongEnough(v.newPassword), { message: "Use at least 8 characters with a letter and a number." })
      .refine((v) => v.newPassword !== v.currentPassword, { message: "Choose a password different from the current one." })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const email = String((context.claims as { email?: string }).email ?? "");
    if (!email) throw new Error("This account has no email address.");
    const check = await createPublicClient().auth.signInWithPassword({ email, password: data.currentPassword });
    if (check.error) {
      if (signInServiceDown(check.error)) throw new Error("The service is temporarily unavailable. Your password was not changed. Please try again shortly.");
      throw new Error("Your current password is not correct.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await supabaseAdmin.auth.admin.updateUserById(context.userId, { password: data.newPassword });
    if (error) throw new Error("Couldn't change the password. Please try again.");
    const [ownerUpd, staffUpd] = await Promise.all([
      supabaseAdmin
      .from("owner_accounts")
      .update({ must_change_password: false, temp_password_expires_at: null, updated_at: new Date().toISOString() })
      .eq("user_id", context.userId),
      supabaseAdmin.from("staff_members").update({ must_change_password: false, temp_password_expires_at: null }).eq("user_id", context.userId),
    ]);
    if (ownerUpd.error || staffUpd.error) throw new Error("Your password was changed, but clearing the temporary-password status failed. Please try again.");
    await supabaseAdmin.from("audit_logs").insert({ actor_id: context.userId, action: "account.password_changed" });
    return { ok: true };
  });

/** After a password reset by email link the owner has set a new password themselves; clear their own flag. */
export const clearMyTemporaryPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // Only a session opened from the emailed reset link may clear the flag; a temporary-password sign-in may not.
    if (!signedInByEmailLink(context.claims)) throw new Error("Please change your password on the Account page.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const claims = context.claims as {
      session_id?: unknown;
      amr?: Array<string | { method?: unknown; timestamp?: unknown }>;
    };
    const amrList = Array.isArray(claims.amr) ? claims.amr : [];
    const hasRecoveryMethod = amrList.some((x) => {
      const method = typeof x === "string" ? x : x?.method;
      return method === "recovery";
    });
    const sessionId = typeof claims.session_id === "string" && claims.session_id.trim() ? claims.session_id.trim() : null;
    if (sessionId) {
      const { data: otpHit, error: otpErr } = await supabaseAdmin
        .from("audit_logs")
        .select("id")
        .eq("actor_id", context.userId)
        .eq("action", "auth.otp_login")
        .filter("details->>session_id", "eq", sessionId)
        .limit(1);
      if (otpErr) throw new Error("Couldn't verify your sign-in method. Please try again.");
      if ((otpHit?.length ?? 0) > 0) {
        throw new Error("Please change your password on the Account page.");
      }
    } else if (!hasRecoveryMethod) {
      const otpTimestamps = amrList
        .map((x) => (typeof x === "object" && x ? Number(x.timestamp) : NaN))
        .filter((n) => Number.isFinite(n) && n > 0);
      if (otpTimestamps.length > 0) {
        const latest = Math.max(...otpTimestamps);
        const { data: otpHit, error: otpErr } = await supabaseAdmin
          .from("audit_logs")
          .select("id")
          .eq("actor_id", context.userId)
          .eq("action", "auth.otp_login")
          .gte("created_at", new Date((latest - 60) * 1000).toISOString())
          .lte("created_at", new Date((latest + 60) * 1000).toISOString())
          .limit(1);
        if (otpErr) throw new Error("Couldn't verify your sign-in method. Please try again.");
        if ((otpHit?.length ?? 0) > 0) {
          throw new Error("Please change your password on the Account page.");
        }
      }
    }
    const [ownerUpd, staffUpd] = await Promise.all([
      supabaseAdmin
      .from("owner_accounts")
      .update({ must_change_password: false, temp_password_expires_at: null, updated_at: new Date().toISOString() })
      .eq("user_id", context.userId),
      supabaseAdmin.from("staff_members").update({ must_change_password: false, temp_password_expires_at: null }).eq("user_id", context.userId),
    ]);
    if (ownerUpd.error || staffUpd.error) throw new Error("Couldn't clear the temporary-password status. Please try again.");
    await supabaseAdmin.from("audit_logs").insert({ actor_id: context.userId, action: "account.password_reset_by_email" });
    return { ok: true };
  });

/** Returns the caller's synced email & mobile login identifiers across owner, staff, and auth metadata. */
export const getMyLoginIdentifiers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [authUser, ownerRow, staffRow] = await Promise.all([
      supabaseAdmin.auth.admin.getUserById(context.userId),
      supabaseAdmin.from("owner_accounts").select("mobile, login_email").eq("user_id", context.userId).maybeSingle(),
      supabaseAdmin.from("staff_members").select("login_mobile").eq("user_id", context.userId).is("deleted_at", null).neq("login_mobile", "").limit(1),
    ]);
    const authEmail = (authUser.data.user?.email ?? String((context.claims as { email?: string }).email ?? "")).toLowerCase();
    const metaRaw = String((authUser.data.user?.user_metadata as Record<string, unknown> | undefined)?.["wallet_mobile"] ?? "");
    const fromOwner = ownerRow.data?.mobile ? normalizeMobile(ownerRow.data.mobile) : "";
    const fromStaff = staffRow.data?.[0]?.login_mobile ? normalizeMobile(staffRow.data[0].login_mobile) : "";
    const fromMeta = metaRaw ? normalizeMobile(metaRaw) : "";
    const fromSynthetic = isMobileLoginEmail(authEmail)
      ? (formatMobileFromLoginEmail(authEmail) ?? "").replace(/\D/g, "")
      : "";
    const mobile = fromOwner || fromStaff || fromMeta || fromSynthetic;
    return {
      loginEmail: authEmail,
      realEmail: isMobileLoginEmail(authEmail) ? "" : authEmail,
      mobile,
      isMobileOnlyEmail: isMobileLoginEmail(authEmail),
      requiresPasswordConfirm: !signedInByEmailLink(context.claims),
    };
  });

/**
 * Safely links or updates a mobile number on the signed-in user's existing account so they can
 * sign in with either email OR mobile number across /auth and /wallet.
 * Never allows taking over a number bound to another account.
 */
export const linkMobileToMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        mobile: z.string().trim().min(7).max(30),
        dialCode: z.string().trim().regex(/^\d{1,4}$/).default("91"),
        currentPassword: z.string().max(200).default(""),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const normalized = normalizeMobileWithDialCode(data.mobile, data.dialCode);
    if (!isValidWalletMobile(normalized)) {
      throw new Error("Enter a valid mobile number (with country code).");
    }

    const email = String((context.claims as { email?: string }).email ?? "").toLowerCase();
    if (isMobileLoginEmail(email)) {
      throw new Error("Your login email is already tied to your mobile number. Ask an admin to change it.");
    }
    if (!signedInByEmailLink(context.claims)) {
      if (!data.currentPassword) {
        throw new Error("Enter your current password to confirm linking this mobile number.");
      }
      if (!email) throw new Error("This account has no email address.");
      const check = await createPublicClient().auth.signInWithPassword({ email, password: data.currentPassword });
      if (check.error) {
        if (signInServiceDown(check.error)) throw new Error(SIGN_IN_UNAVAILABLE);
        throw new Error("Your current password is not correct.");
      }
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { mobileInUseByOther, syncAuthWalletMobileMeta } = await import("./mobile-auth.server");
    const clash = await mobileInUseByOther(supabaseAdmin, normalized, context.userId);
    if (clash) {
      throw new Error("This mobile number is already linked to another account. Contact support if it belongs to you.");
    }

    const [{ data: ownerRow }, ownerUpd, staffUpd] = await Promise.all([
      supabaseAdmin.from("owner_accounts").select("user_id, business_id").eq("user_id", context.userId).maybeSingle(),
      supabaseAdmin
        .from("owner_accounts")
        .update({ mobile: normalized, updated_at: new Date().toISOString() })
        .eq("user_id", context.userId),
      supabaseAdmin
        .from("staff_members")
        .update({ login_mobile: normalized })
        .eq("user_id", context.userId)
        .is("deleted_at", null),
    ]);
    if (ownerUpd.error) {
      if (ownerUpd.error.code === "23505") {
        throw new Error("This mobile number is already linked to another owner account.");
      }
      throw new Error("Couldn't save your mobile number right now. Please try again.");
    }
    if (staffUpd.error) {
      throw new Error("Couldn't sync your mobile number to your staff login. Please try again.");
    }
    await syncAuthWalletMobileMeta(supabaseAdmin, context.userId, normalized);
    await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: ownerRow?.business_id ?? null,
      action: "account.mobile_linked",
      details: { mobile_suffix: normalized.slice(-4) },
    });
    return { ok: true, mobile: normalized };
  });
