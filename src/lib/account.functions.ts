import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createPublicClient } from "./public-client.server";
import { signedInByEmailLink, isEmailIdentifier, normalizeMobile, passwordStrongEnough, signInServiceDown, SIGN_IN_UNAVAILABLE, tempPasswordExpired } from "./account-rules";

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
    const ip = getRequestHeader("cf-connecting-ip") ?? getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    const { data: allowed, error: rateErr } = await supabaseAdmin.rpc("allow_login_attempt", {
      _key_hash: await sha256(`${ip}|${data.identifier.toLowerCase()}`),
    });
    if (rateErr != null) throw new Error(SIGN_IN_UNAVAILABLE);
    if (allowed !== true) throw new Error("Too many sign-in attempts. Please wait 15 minutes and try again.");

    let email = data.identifier.toLowerCase();
    if (!isEmailIdentifier(data.identifier)) {
      const { data: acc, error: accError } = await supabaseAdmin
        .from("owner_accounts")
        .select("login_email")
        .eq("mobile", normalizeMobile(data.identifier))
        .maybeSingle();
      // A failed lookup is a service problem, never proof that the number is unknown.
      if (accError) throw new Error(SIGN_IN_UNAVAILABLE);
      if (acc) email = acc.login_email;
      else {
        const { data: staff, error: staffError } = await supabaseAdmin
          .from("staff_members")
          .select("login_email")
          .eq("login_mobile", normalizeMobile(data.identifier))
          .neq("login_email", "")
          .limit(1);
        if (staffError) throw new Error(SIGN_IN_UNAVAILABLE);
        if (!staff?.[0]) throw new Error(WRONG);
        email = staff[0].login_email;
      }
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
      .eq("login_email", email)
      .maybeSingle();
    if (acc && tempPasswordExpired(acc.must_change_password, acc.temp_password_expires_at, new Date())) {
      { await supabaseAdmin.auth.admin.signOut(auth.session.access_token).catch(() => undefined); throw new Error("Your temporary password has expired. Please ask your admin for a new one."); }
    }
    const { data: staffLogin } = await supabaseAdmin
      .from("staff_members")
      .select("must_change_password, temp_password_expires_at")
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
        await supabaseAdmin.auth.admin.signOut(auth.session.access_token).catch(() => undefined);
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
