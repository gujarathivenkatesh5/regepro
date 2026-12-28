import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { generateTempPassword, isMobileLoginEmail, isValidMobile, mobileLoginEmail, normalizeMobile, passwordStrongEnough, TEMP_PASSWORD_DAYS } from "./account-rules";
import { EMAIL_RE } from "./review-rules";

type Caller = { supabase: import("@supabase/supabase-js").SupabaseClient<import("@/integrations/supabase/types").Database>; userId: string };

/** Load the staff row with the caller's own session (RLS) and require staff.manage for its branch. Master Admin bypasses branch/View-As gates. */
async function authorise(context: Caller, staffId: string) {
  const master = await isMasterAdmin(context);
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const reader = master ? supabaseAdmin : context.supabase;
  const { data: staff } = await reader
    .from("staff_members")
    .select("id, business_id, branch_id, full_name, user_id, email, login_email, login_created_here")
    .eq("id", staffId)
    .maybeSingle();
  if (!staff) throw new Error("Staff member not found.");
  if (!master) {
    const { data: ok } = await context.supabase.rpc("has_business_permission", {
      _business_id: staff.business_id,
      _permission: "staff.manage",
      ...(staff.branch_id ? { _branch_id: staff.branch_id } : {}),
    });
    if (!ok) throw new Error("You are not allowed to manage this staff member's login.");
  }
  return { staff, admin: supabaseAdmin };
}

function expiry() {
  return new Date(Date.now() + TEMP_PASSWORD_DAYS * 86_400_000).toISOString();
}

/**
 * Create a login for a staff member (email or mobile). The temporary password is returned once and never stored.
 * If the email/mobile already has an account, the staff record is linked to it and no password is changed.
 */
export const createStaffLogin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        staffId: z.string().uuid(),
        email: z.string().trim().toLowerCase().max(255).default(""),
        mobile: z.string().trim().max(20).default(""),
        password: z.string().max(200).default(""),
        sendEmail: z.boolean().default(true),
      })
      .refine((v) => !!v.email || !!v.mobile, { message: "Enter an email or a mobile number for the login." })
      .refine((v) => !v.email || EMAIL_RE.test(v.email), { message: "Enter a valid email." })
      .refine((v) => !v.mobile || isValidMobile(v.mobile), { message: "Enter a valid mobile number." })
      .refine((v) => !v.password || passwordStrongEnough(v.password), {
        message: "Password needs 8+ characters with a letter and a number (or leave it empty to generate one).",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { staff, admin } = await authorise(context as Caller, data.staffId);
    if (staff.user_id) throw new Error("This person already has a login.");
    const mobile = data.mobile ? normalizeMobile(data.mobile) : "";
    const loginEmail = data.email || mobileLoginEmail(mobile);
    const { findExistingAuthUser, resolveLoginByMobile, syncAuthWalletMobileMeta } = await import("./mobile-auth.server");
    const password = data.password || generateTempPassword();

    const created = await admin.auth.admin.createUser({
      email: loginEmail,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: staff.full_name,
        ...(mobile ? { wallet_mobile: `+${mobile}` } : {}),
      },
    });

    if (created.error || !created.data.user) {
      const msg = created.error?.message?.toLowerCase() ?? "";
      if (!(msg.includes("already") || msg.includes("exists") || msg.includes("registered"))) {
        console.error("createStaffLogin failed", created.error?.message);
        throw new Error("Couldn't create the login. Please check the details and try again.");
      }
      // Existing account (email, owner, staff, or mobile-only wallet account): link it, never touch its password.
      let existingId: string | null = null;
      let existingEmail = loginEmail;
      const authHit = await findExistingAuthUser(admin, loginEmail);
      if (authHit) {
        existingId = authHit.id;
        existingEmail = authHit.email;
      }
      if (!existingId && mobile) {
        const resolved = await resolveLoginByMobile(admin, mobile);
        if (resolved?.userId) {
          existingId = resolved.userId;
          existingEmail = resolved.email;
        }
      }
      if (!existingId) {
        const { data: s } = await admin.from("staff_members").select("user_id, login_email").is("deleted_at", null).eq("login_email", loginEmail).not("user_id", "is", null).limit(1);
        existingId = s?.[0]?.user_id ?? null;
        if (s?.[0]?.login_email) existingEmail = s[0].login_email;
      }
      if (!existingId) {
        const { data: o } = await admin.from("owner_accounts").select("user_id, login_email").eq("login_email", loginEmail).maybeSingle();
        existingId = o?.user_id ?? null;
        if (o?.login_email) existingEmail = o.login_email;
      }
      if (existingId) {
        const up = await admin
          .from("staff_members")
          .update({ user_id: existingId, status: "active", login_email: existingEmail, login_mobile: mobile })
          .eq("id", staff.id);
        if (up.error) throw new Error("That account is already linked to this business.");
        // Only sync wallet_mobile metadata when this account is strictly single-tenant and non-admin.
        if (mobile) {
          const [otherStaff, otherOwner, adminRole] = await Promise.all([
            admin.from("staff_members").select("id").eq("user_id", existingId).neq("id", staff.id).limit(1),
            admin.from("owner_accounts").select("user_id").eq("user_id", existingId).maybeSingle(),
            admin.from("user_roles").select("id").eq("user_id", existingId).eq("role", "admin").limit(1),
          ]);
          const exclusive =
            !otherStaff.error &&
            !otherOwner.error &&
            !adminRole.error &&
            (otherStaff.data?.length ?? 0) === 0 &&
            !otherOwner.data &&
            (adminRole.data?.length ?? 0) === 0;
          if (exclusive) {
            await syncAuthWalletMobileMeta(admin, existingId, mobile);
          }
        }
      } else if (data.email) {
        // A self-registered account: the email link connects them (now if confirmed, otherwise when they confirm).
        const { error: linkErr } = await admin.from("staff_members").update({ email: data.email, login_mobile: mobile }).eq("id", staff.id);
        if (linkErr) throw new Error("Couldn't save the staff login link. Please try again.");
      } else {
        throw new Error("That mobile number already has a login that can't be linked here.");
      }
      await admin.from("audit_logs").insert({ actor_id: context.userId, business_id: staff.business_id, action: "staff.login_linked", details: { name: staff.full_name, mobile } });
      return {
        linkedExisting: true,
        loginEmail: existingEmail,
        mobile,
        password: null as string | null,
        emailSent: false,
        emailError: null as string | null,
        emailProvider: null as string | null,
        fallbackUsed: false,
      };
    }

    const up = await admin
      .from("staff_members")
      .update({
        user_id: created.data.user.id,
        status: "active",
        ...(data.email ? { email: data.email } : {}),
        login_email: loginEmail,
        login_mobile: mobile,
        login_created_here: true,
        must_change_password: true,
        temp_password_expires_at: expiry(),
      })
      .eq("id", staff.id);
    if (up.error) {
      await admin.auth.admin.deleteUser(created.data.user.id);
      throw new Error("Couldn't save the login. Please try again.");
    }
    let emailSent = false;
    let emailError: string | null = null;
    let emailProvider: string | null = null;
    let fallbackUsed = false;
    if (data.sendEmail && data.email) {
      try {
        const { emailConfigured, sendEmail } = await import("./email.server");
        if (!emailConfigured()) {
          emailError = "Email sending is not configured on the server. Share the password manually.";
        } else {
          const { BRAND } = await import("./brand");
          const { renderBrandedEmailHtml } = await import("./email-layout");
          const { data: biz } = await admin.from("businesses").select("name").eq("id", staff.business_id).maybeSingle();
          const bizName = biz?.name?.trim() || BRAND.name;
          const origin = (process.env["APP_ORIGIN"] || BRAND.website).replace(/\/+$/, "");
          const body = `Hi ${staff.full_name},\n\nYour staff login for ${bizName} is ready.\n\nSign in at: ${origin}/auth\nEmail: ${data.email}\nTemporary password: ${password}\n\nPlease choose your own password at first sign-in (expires in ${TEMP_PASSWORD_DAYS} days).`;
          const sent = await sendEmail({
            to: data.email,
            subject: `Your staff login for ${bizName}`,
            text: body,
            html: renderBrandedEmailHtml({
              badge: "Staff Login",
              heading: `Welcome to ${bizName}`,
              previewText: `Your login details for ${bizName}`,
              body,
              cta: { label: "Sign in", url: `${origin}/auth` },
              meta: `Login email: ${data.email}`,
            }),
            template: "staff_login",
            createdBy: context.userId,
          });
          emailSent = true;
          emailProvider = sent.provider;
          fallbackUsed = sent.fallbackUsed;
        }
      } catch (err) {
        emailError = err instanceof Error ? err.message : "Could not send email.";
      }
    }
    await admin.from("audit_logs").insert({ actor_id: context.userId, business_id: staff.business_id, action: "staff.login_created", details: { name: staff.full_name, generated_password: !data.password, email_sent: emailSent, provider: emailProvider, fallback_used: fallbackUsed } });
    return { linkedExisting: false, loginEmail, mobile, password, emailSent, emailError, emailProvider, fallbackUsed };
  });

/**
 * New temporary password for a login this business created. Refused for people who also own, manage or work for
 * another business (they use "Forgot password" instead), so one business can never take over another's account.
 */
export const resetStaffPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ staffId: z.string().uuid(), sendEmail: z.boolean().default(true) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { staff, admin } = await authorise(context as Caller, data.staffId);
    if (!staff.user_id || !staff.login_created_here) throw new Error("Only logins created here can be reset. The person can use “Forgot password”.");
    const uid = staff.user_id;
    const [others, owner, member, role, pAdmin] = await Promise.all([
      admin.from("staff_members").select("id").eq("user_id", uid).neq("id", staff.id).limit(1),
      admin.from("owner_accounts").select("user_id").eq("user_id", uid).maybeSingle(),
      admin.from("business_members").select("id").eq("user_id", uid).limit(1),
      admin.from("user_roles").select("id").eq("user_id", uid).limit(1),
      admin.from("platform_admins").select("id").eq("user_id", uid).eq("active", true).limit(1),
    ]);
    if (others.error || owner.error || member.error || role.error || pAdmin.error) {
      throw new Error("Couldn't verify whether this login is shared with another account. Please retry.");
    }
    if (
      (others.data?.length ?? 0) > 0 ||
      owner.data ||
      (member.data?.length ?? 0) > 0 ||
      (role.data?.length ?? 0) > 0 ||
      (pAdmin.data?.length ?? 0) > 0
    ) {
      throw new Error("This person's login is also used elsewhere. Ask them to use “Forgot password”.");
    }
    const password = generateTempPassword();
    const { error } = await admin.auth.admin.updateUserById(uid, { password });
    if (error) throw new Error("Couldn't reset the password. Please try again.");
    const upd = await admin.from("staff_members").update({ must_change_password: true, temp_password_expires_at: expiry() }).eq("id", staff.id);
    if (upd.error) throw new Error("The password was reset, but saving the temporary-password status failed. Please try again.");

    let emailSent = false;
    let emailError: string | null = null;
    let emailProvider: string | null = null;
    let fallbackUsed = false;
    const targetEmail = (staff.login_email || staff.email || "").trim().toLowerCase();
    if (data.sendEmail && targetEmail && !isMobileLoginEmail(targetEmail) && EMAIL_RE.test(targetEmail)) {
      try {
        const { emailConfigured, sendEmail } = await import("./email.server");
        if (!emailConfigured()) {
          emailError = "Email sending is not configured on the server. Share the password manually.";
        } else {
          const { BRAND } = await import("./brand");
          const { renderBrandedEmailHtml } = await import("./email-layout");
          const { data: biz } = await admin.from("businesses").select("name").eq("id", staff.business_id).maybeSingle();
          const bizName = biz?.name?.trim() || BRAND.name;
          const origin = (process.env["APP_ORIGIN"] || BRAND.website).replace(/\/+$/, "");
          const body = `Hi ${staff.full_name},\n\nYour staff password for ${bizName} was reset.\n\nSign in at: ${origin}/auth\nEmail: ${targetEmail}\nTemporary password: ${password}\n\nPlease choose your own password at sign-in (expires in ${TEMP_PASSWORD_DAYS} days).`;
          const sent = await sendEmail({
            to: targetEmail,
            subject: `New temporary password for ${bizName}`,
            text: body,
            html: renderBrandedEmailHtml({
              badge: "Password Reset",
              heading: `Password reset for ${bizName}`,
              previewText: `Your new temporary password for ${bizName}`,
              body,
              cta: { label: "Sign in", url: `${origin}/auth` },
              meta: `Login email: ${targetEmail}`,
            }),
            template: "staff_password_reset",
            createdBy: context.userId,
          });
          emailSent = true;
          emailProvider = sent.provider;
          fallbackUsed = sent.fallbackUsed;
        }
      } catch (err) {
        emailError = err instanceof Error ? err.message : "Could not send email.";
      }
    }

    await admin.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: staff.business_id,
      action: "staff.password_reset",
      details: { name: staff.full_name, email_sent: emailSent, provider: emailProvider, fallback_used: fallbackUsed },
    });
    return { password, emailSent, emailError, emailProvider, fallbackUsed };
  });
