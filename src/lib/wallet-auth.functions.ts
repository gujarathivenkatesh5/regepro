/**
 * Customer loyalty wallet authentication using a mobile number (India + international) and password,
 * plus optional email/cell/DOB profile management for both mobile and email wallet accounts.
 * Uses the same internal `@mobile.reviewgeniepro.invalid` login email convention and `allow_login_attempt`
 * rate limit as owner/staff sign-in — no SMS OTP provider required.
 *
 * Security rule (`src/lib/AGENTS.md`): cards are NEVER auto-linked by phone match. Customers still link
 * their own cards exclusively via `wallet_link_card(_code)` with the card's private code.
 */
import { createServerFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createPublicClient } from "./public-client.server";
import { asUntypedDb } from "./untyped-db";
import {
  isMobileLoginEmail,
  isValidWalletMobile,
  mobileLoginEmail,
  normalizeMobileWithDialCode,
  passwordStrongEnough,
  signInServiceDown,
  SIGN_IN_UNAVAILABLE,
  tempPasswordExpired,
} from "./account-rules";
import {
  buildWalletMetadata,
  isValidOptionalDob,
  isValidOptionalEmail,
} from "./wallet-profile";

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
  email: z.string().trim().max(255).optional().default(""),
  dob: z.string().trim().max(10).optional().default(""),
});

const walletProfileUpdateSchema = z.object({
  name: z.string().trim().max(120).optional().default(""),
  email: z.string().trim().max(255).optional().default(""),
  mobile: z.string().trim().max(30).optional().default(""),
  dialCode: z.string().trim().regex(/^\d{1,4}$/).default("91"),
  dob: z.string().trim().max(10).optional().default(""),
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
      await supabaseAdmin.auth.admin.signOut(auth.session.access_token, "local").catch(() => undefined);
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
        await supabaseAdmin.auth.admin.signOut(auth.session.access_token, "local").catch(() => undefined);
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
    if (!isValidOptionalEmail(data.email)) {
      throw new Error("Please enter a valid email address or leave it blank.");
    }
    if (!isValidOptionalDob(data.dob)) {
      throw new Error("Please enter a valid date of birth (not in the future) or leave it blank.");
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
    const meta = buildWalletMetadata({
      name: data.name,
      email: data.email,
      mobileWithPlus: `+${normalized}`,
      dob: data.dob,
    });
    const created = await supabaseAdmin.auth.admin.createUser({
      email: loginEmail,
      password: data.password,
      email_confirm: true,
      user_metadata: meta,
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

export const walletGetProfile = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const res = await supabaseAdmin.auth.admin.getUserById(context.userId);
    if (res.error || !res.data.user) {
      throw new Error("Could not load wallet profile.");
    }
    const u = res.data.user;
    const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
    const loginEmail = (u.email ?? "").toLowerCase();
    const isMobileOnly = isMobileLoginEmail(loginEmail);
    const rawEmail = isMobileOnly ? String(meta["wallet_email"] ?? "") : loginEmail;
    const rawMobile = String(meta["wallet_mobile"] ?? "");
    const rawName = String(meta["full_name"] ?? "");
    const rawDob = String(meta["wallet_dob"] ?? "");
    return {
      name: rawName,
      email: rawEmail,
      mobile: rawMobile,
      dob: /^\d{4}-\d{2}-\d{2}$/.test(rawDob) ? rawDob : "",
      isMobileOnlyEmail: isMobileOnly,
    };
  });

export const walletUpdateProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => walletProfileUpdateSchema.parse(d))
  .handler(async ({ data, context }) => {
    if (!isValidOptionalEmail(data.email)) {
      throw new Error("Please enter a valid email address or leave it blank.");
    }
    if (!isValidOptionalDob(data.dob)) {
      throw new Error("Please enter a valid date of birth (not in the future) or leave it blank.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { mobileInUseByOther } = await import("./mobile-auth.server");

    const cur = await supabaseAdmin.auth.admin.getUserById(context.userId);
    if (cur.error || !cur.data.user) {
      throw new Error("Could not load wallet profile.");
    }
    const existingMeta = { ...((cur.data.user.user_metadata ?? {}) as Record<string, unknown>) };
    const isMobileOnly = isMobileLoginEmail((cur.data.user.email ?? "").toLowerCase());

    let mobileWithPlus = "";
    if (data.mobile.trim()) {
      const normalized = normalizeMobileWithDialCode(data.mobile, data.dialCode);
      if (!isValidWalletMobile(normalized)) {
        throw new Error("Please enter a valid mobile number or leave it blank.");
      }
      const clash = await mobileInUseByOther(supabaseAdmin, normalized, context.userId);
      if (clash) {
        throw new Error("That mobile number is already linked to another account.");
      }
      mobileWithPlus = `+${normalized}`;
      existingMeta["wallet_mobile"] = mobileWithPlus;
    } else if (!isMobileOnly) {
      delete existingMeta["wallet_mobile"];
    }

    if (data.name.trim()) existingMeta["full_name"] = data.name.trim().slice(0, 120);
    else delete existingMeta["full_name"];

    if (isMobileOnly) {
      if (data.email.trim()) existingMeta["wallet_email"] = data.email.trim().toLowerCase().slice(0, 255);
      else delete existingMeta["wallet_email"];
    }

    const cleanDob = data.dob.trim();
    if (cleanDob) existingMeta["wallet_dob"] = cleanDob;
    else delete existingMeta["wallet_dob"];

    const upd = await supabaseAdmin.auth.admin.updateUserById(context.userId, {
      user_metadata: existingMeta,
    });
    if (upd.error) {
      throw new Error("Could not save wallet profile.");
    }

    // Best-effort sync (or clear) of optional DOB to linked loyalty cards' customer_consents records.
    const { data: linkedCards } = await supabaseAdmin
      .from("loyalty_cards")
      .select("business_id, customer_id")
      .eq("wallet_user_id", context.userId)
      .not("customer_id", "is", null)
      .limit(100);
    const untyped = asUntypedDb(supabaseAdmin);
    for (const lc of linkedCards ?? []) {
      if (!lc.customer_id) continue;
      try {
        if (cleanDob) {
          await untyped
            .from("customer_consents")
            .upsert(
              {
                business_id: lc.business_id,
                customer_id: lc.customer_id,
                birthday: cleanDob,
              },
              { onConflict: "business_id,customer_id" },
            );
        } else {
          await untyped
            .from("customer_consents")
            .update({ birthday: null })
            .eq("business_id", lc.business_id)
            .eq("customer_id", lc.customer_id);
        }
      } catch {
        // Best-effort sync; wallet metadata is already updated.
      }
    }

    return {
      ok: true,
      name: String(existingMeta["full_name"] ?? ""),
      email: isMobileOnly ? String(existingMeta["wallet_email"] ?? "") : String(cur.data.user.email ?? ""),
      mobile: String(existingMeta["wallet_mobile"] ?? ""),
      dob: cleanDob,
      isMobileOnlyEmail: isMobileOnly,
    };
  });
