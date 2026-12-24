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
    await checkRateLimit(supabaseAdmin, normalized);

    let loginEmail = mobileLoginEmail(normalized);
    const { data: acc, error: accErr } = await supabaseAdmin
      .from("owner_accounts")
      .select("login_email")
      .eq("mobile", normalized)
      .maybeSingle();
    if (accErr) throw new Error(SIGN_IN_UNAVAILABLE);
    if (acc?.login_email) {
      loginEmail = acc.login_email;
    } else {
      const { data: staff, error: staffErr } = await supabaseAdmin
        .from("staff_members")
        .select("login_email")
        .eq("login_mobile", normalized)
        .neq("login_email", "")
        .limit(1);
      if (staffErr) throw new Error(SIGN_IN_UNAVAILABLE);
      if (staff?.[0]?.login_email) loginEmail = staff[0].login_email;
    }

    const { data: auth, error } = await createPublicClient().auth.signInWithPassword({ email: loginEmail, password: data.password });
    if (error || !auth.session) {
      if (signInServiceDown(error)) throw new Error(SIGN_IN_UNAVAILABLE);
      throw new Error(WRONG);
    }

    const [{ data: ownerMeta }, { data: staffMeta }] = await Promise.all([
      supabaseAdmin.from("owner_accounts").select("must_change_password, temp_password_expires_at").eq("login_email", loginEmail).maybeSingle(),
      supabaseAdmin.from("staff_members").select("must_change_password, temp_password_expires_at").eq("login_email", loginEmail).eq("must_change_password", true).limit(1),
    ]);
    if (ownerMeta && tempPasswordExpired(ownerMeta.must_change_password, ownerMeta.temp_password_expires_at, new Date())) {
      await supabaseAdmin.auth.admin.signOut(auth.session.access_token).catch(() => undefined);
      throw new Error("Your temporary password has expired. Please ask your admin for a new one.");
    }
    const sl = staffMeta?.[0];
    if (sl && tempPasswordExpired(sl.must_change_password, sl.temp_password_expires_at, new Date())) {
      await supabaseAdmin.auth.admin.signOut(auth.session.access_token).catch(() => undefined);
      throw new Error("Your temporary password has expired. Please ask your manager for a new one.");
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
    await checkRateLimit(supabaseAdmin, `signup:${normalized}`);

    const [{ data: ownerMatch, error: ownerErr }, { data: staffMatch, error: staffErr }] = await Promise.all([
      supabaseAdmin.from("owner_accounts").select("user_id").eq("mobile", normalized).limit(1).maybeSingle(),
      supabaseAdmin.from("staff_members").select("id").eq("login_mobile", normalized).is("deleted_at", null).limit(1).maybeSingle(),
    ]);
    if (ownerErr || staffErr) throw new Error(SIGN_IN_UNAVAILABLE);
    if (ownerMatch || staffMatch) throw new Error(SIGNUP_CONFLICT);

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
