/**
 * Customer loyalty wallet authentication using a mobile number (India + international) and password.
 * Uses the same internal `@mobile.reviewgeniepro.invalid` login email convention and `allow_login_attempt`
 * rate limit as owner/staff sign-in — no SMS OTP provider required.
 *
 * Security rule (`src/lib/AGENTS.md`): cards are NEVER auto-linked by phone match. Customers still link
 * their own cards exclusively via `wallet_link_card(_code)` with the card's private code.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import {
  isValidWalletMobile,
  mobileLoginEmail,
  normalizeMobileWithDialCode,
  passwordStrongEnough,
  signInServiceDown,
  SIGN_IN_UNAVAILABLE,
  tempPasswordExpired,
} from "./account-rules";

const WRONG = "Wrong mobile number or password.";
const SIGNUP_CONFLICT = "Unable to complete sign-up with this mobile number. Try signing in or contact support.";

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const mobileSignInSchema = z.object({
  mobile: z.string().trim().min(7).max(30),
  dialCode: z.string().trim().regex(/^\d{1,4}$/).default("91"),
  password: z.string().min(1).max(200),
});

const mobileSignUpSchema = z.object({
  mobile: z.string().trim().min(7).max(30),
  dialCode: z.string().trim().regex(/^\d{1,4}$/).default("91"),
  password: z.string().min(1).max(200),
  name: z.string().trim().max(120).optional().default(""),
});

async function checkRateLimit(supabaseAdmin: Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"], key: string) {
  const ip = getRequestHeader("cf-connecting-ip") ?? getRequestHeader("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const { data: allowed, error } = await supabaseAdmin.rpc("allow_login_attempt", {
    _key_hash: await sha256(`wallet|${ip}|${key}`),
  });
  if (error != null) throw new Error(SIGN_IN_UNAVAILABLE);
  if (allowed !== true) throw new Error("Too many attempts. Please wait 15 minutes and try again.");
}

export const walletSignInWithMobile = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => mobileSignInSchema.parse(d))
  .handler(async ({ data }) => {
    const normalized = normalizeMobileWithDialCode(data.mobile, data.dialCode);
    if (!isValidWalletMobile(normalized)) throw new Error("Please enter a valid mobile number.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { resolveLoginByMobile } = await import("./mobile-auth.server");
    await checkRateLimit(supabaseAdmin, normalized);

    let loginEmail = mobileLoginEmail(normalized);
    try {
      const resolved = await resolveLoginByMobile(supabaseAdmin, normalized);
      if (resolved?.email) loginEmail = resolved.email;
    } catch {
      throw new Error(SIGN_IN_UNAVAILABLE);
    }

    const { data: auth, error } = await createPublicClient().auth.signInWithPassword({ email: loginEmail, password: data.password });
    if (error || !auth.session) {
      if (signInServiceDown(error)) throw new Error(SIGN_IN_UNAVAILABLE);
      throw new Error(WRONG);
    }

    const [{ data: ownerMeta }, { data: staffMeta }] = await Promise.all([
      supabaseAdmin.from("owner_accounts").select("must_change_password, temp_password_expires_at").eq("user_id", auth.session.user.id).maybeSingle(),
      supabaseAdmin.from("staff_members").select("must_change_password, temp_password_expires_at").is("deleted_at", null).eq("login_email", loginEmail).eq("must_change_password", true).limit(1),
    ]);
    if (ownerMeta && tempPasswordExpired(ownerMeta.must_change_password, ownerMeta.temp_password_expires_at, new Date())) {
      await supabaseAdmin.auth.admin.signOut(auth.session.access_token).catch(() => undefined);
      throw new Error("Your temporary password has expired. Please ask your admin for a new one.");
    }
    const sl = staffMeta?.[0];
    if (sl && tempPasswordExpired(sl.must_change_password, sl.temp_password_expires_at, new Date())) {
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

export const walletSignUpWithMobile = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => mobileSignUpSchema.parse(d))
  .handler(async ({ data }) => {
    const normalized = normalizeMobileWithDialCode(data.mobile, data.dialCode);
    if (!isValidWalletMobile(normalized)) throw new Error("Please enter a valid mobile number.");
    if (!passwordStrongEnough(data.password)) {
      throw new Error("Use at least 8 characters with a letter and a number.");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { mobileInUseByOther } = await import("./mobile-auth.server");
    await checkRateLimit(supabaseAdmin, `signup:${normalized}`);

    let clash: Awaited<ReturnType<typeof mobileInUseByOther>>;
    try {
      clash = await mobileInUseByOther(supabaseAdmin, normalized);
    } catch {
      throw new Error(SIGN_IN_UNAVAILABLE);
    }
    if (clash) throw new Error(SIGNUP_CONFLICT);

    const loginEmail = mobileLoginEmail(normalized);
    const created = await supabaseAdmin.auth.admin.createUser({
      email: loginEmail,
      password: data.password,
      email_confirm: true,
      user_metadata: {
        wallet_mobile: `+${normalized}`,
        ...(data.name ? { full_name: data.name } : {}),
      },
    });
    if (created.error) {
      if (/already|exists|registered/i.test(created.error.message)) throw new Error(SIGNUP_CONFLICT);
      throw new Error("Couldn't create your wallet right now. Please try again.");
    }

    const { data: auth, error } = await createPublicClient().auth.signInWithPassword({ email: loginEmail, password: data.password });
    if (error || !auth.session) {
      if (signInServiceDown(error)) throw new Error(SIGN_IN_UNAVAILABLE);
      throw new Error("Wallet created — please switch to Sign in with your mobile number and password.");
    }
    return { access_token: auth.session.access_token, refresh_token: auth.session.refresh_token };
  });
