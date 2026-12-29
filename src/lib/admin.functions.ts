import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  generateTempPassword,
  isMobileLoginEmail,
  isValidMobile,
  mobileLoginEmail,
  mobileLookupVariants,
  normalizeMobile,
  passwordStrongEnough,
  TEMP_PASSWORD_DAYS,
} from "./account-rules";
import { EMAIL_RE } from "./review-rules";
import { deletionVerified } from "./deletion-rules";
import { removeBusinessBucketFiles, type CleanupStorageDb } from "./storage-cleanup.server";
import { readAllPages } from "./complete-read";

const businessId = z.string().regex(BUSINESS_ID_RE);

type Ctx = { supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: boolean | null; error?: { message: string } | null }> }; userId: string };

/** Every action here is admin-only; the role is checked on the server with the caller's own session. */
async function adminClient(context: Ctx) {
  const { data, error } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (error) throw new Error("Couldn't verify admin access. Please try again.");
  if (!data) throw new Error("Only the admin can do this.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

type AdminDb = Awaited<ReturnType<typeof adminClient>>;

async function writeAuditLog(
  admin: AdminDb,
  row: {
    actor_id: string;
    action: string;
    business_id?: string;
    details?: Record<string, unknown>;
  },
) {
  const { error } = await admin.from("audit_logs").insert(row as never);
  if (error) {
    console.error("[admin] audit_logs insert failed:", row.action, error.message);
  }
}

/** Another business's owner login that already uses this email or mobile (excluding one user). */
async function findClash(admin: AdminDb, email: string, mobile: string, exceptUserId?: string) {
  const targetEmail = email.toLowerCase();
  const escapedEmail = targetEmail.replace(/[\\%_]/g, "\\$&");
  const { data: byEmail, error: emailErr } = await admin
    .from("owner_accounts")
    .select("user_id, business_id, login_email")
    .ilike("login_email", escapedEmail);
  if (emailErr) throw new Error(`Couldn't check existing owner emails: ${emailErr.message}`);
  const hit = (byEmail ?? []).find(
    (r) => r.user_id !== exceptUserId && r.login_email.toLowerCase() === targetEmail,
  );
  if (hit) return hit.business_id;
  if (mobile) {
    const variants = mobileLookupVariants(mobile);
    const { data: byMobile, error: mobileErr } = await admin
      .from("owner_accounts")
      .select("user_id, business_id")
      .in("mobile", variants);
    if (mobileErr) throw new Error(`Couldn't check existing owner mobile numbers: ${mobileErr.message}`);
    const m = (byMobile ?? []).find((r) => r.user_id !== exceptUserId);
    if (m) return m.business_id;
  }
  return null;
}

function expiry() {
  return new Date(Date.now() + TEMP_PASSWORD_DAYS * 86_400_000).toISOString();
}

const ownerFields = z
  .object({
    fullName: z.string().trim().max(120).default(""),
    email: z.string().trim().toLowerCase().max(255).default(""),
    mobile: z.string().trim().max(20).default(""),
  })
  .refine((v) => !!v.email || !!v.mobile, { message: "Enter the owner's email or mobile number." })
  .refine((v) => !v.email || EMAIL_RE.test(v.email), { message: "Enter a valid owner email." })
  .refine((v) => !v.mobile || isValidMobile(v.mobile), { message: "Enter a valid mobile number." });

/**
 * Create the owner's login for a business. The password (typed or generated) is shown to the admin only in this
 * response and is never stored by the app. The owner must change it at first sign-in.
 */
export const createOwnerAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId,
        password: z.string().max(200).default(""),
        sendEmail: z.boolean().default(true),
        owner: ownerFields,
      })
      .refine((v) => !v.password || passwordStrongEnough(v.password), {
        message: "Initial password needs 8+ characters with a letter and a number (or leave it empty to generate one).",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const { findExistingAuthUser, resolveLoginByMobile, syncAuthWalletMobileMeta } = await import("./mobile-auth.server");
    const mobile = data.owner.mobile ? normalizeMobile(data.owner.mobile) : "";
    const email = data.owner.email || mobileLoginEmail(mobile);

    const { data: existing, error: existingErr } = await admin.from("owner_accounts").select("business_id").eq("business_id", data.businessId).maybeSingle();
    if (existingErr) throw new Error(`Couldn't check existing owner login: ${existingErr.message}`);
    if (existing) throw new Error("This business already has an owner login. Use “Change owner details” or “Remove owner access” first.");

    const clash = await findClash(admin, email, mobile);
    if (clash) {
      throw new Error(`This email or mobile already has an owner login (business #${clash}). Link extra businesses with the “Owner email” field instead.`);
    }

    // If an auth user already exists by email or mobile (e.g. wallet signup or self-registered user),
    // link that existing account cleanly without overwriting its password!
    let existingAuth = await findExistingAuthUser(admin, email);
    if (!existingAuth && mobile) {
      const resolved = await resolveLoginByMobile(admin, mobile);
      if (resolved?.email) existingAuth = await findExistingAuthUser(admin, resolved.email);
    }

    if (existingAuth) {
      const link = await admin.from("business_owners").upsert({ business_id: data.businessId, email: existingAuth.email });
      if (link.error) throw new Error("Couldn't link this owner to the business. Please try again.");
      const { data: ownAcc, error: ownAccErr } = await admin
        .from("owner_accounts")
        .select("user_id, mobile, business_id")
        .eq("user_id", existingAuth.id)
        .maybeSingle();
      if (ownAccErr) throw new Error(`Couldn't check existing owner account: ${ownAccErr.message}`);
      if (!ownAcc) {
        const { error: insErr } = await admin.from("owner_accounts").insert({
          user_id: existingAuth.id,
          business_id: data.businessId,
          full_name: data.owner.fullName || String(existingAuth.userMetadata["full_name"] ?? ""),
          login_email: existingAuth.email,
          mobile,
          must_change_password: false,
          temp_password_expires_at: null,
          credentials_delivered: true,
        });
        if (insErr) throw new Error(`Couldn't save owner login details: ${insErr.message}`);
      } else if (mobile && !ownAcc.mobile) {
        const { error: updErr } = await admin.from("owner_accounts").update({ mobile, updated_at: new Date().toISOString() }).eq("user_id", existingAuth.id);
        if (updErr) throw new Error(`Couldn't update owner mobile: ${updErr.message}`);
      }
      if (mobile) {
        await syncAuthWalletMobileMeta(admin, existingAuth.id, mobile);
      }
      await writeAuditLog(admin, {
        actor_id: context.userId,
        business_id: data.businessId,
        action: "owner.linked_existing_account",
        details: { email: existingAuth.email, mobile },
      });
      return {
        linkedExisting: true,
        loginEmail: existingAuth.email,
        mobile,
        password: null as string | null,
        emailSent: false,
        emailError: null as string | null,
        emailProvider: null as string | null,
        fallbackUsed: false,
      };
    }

    const password = data.password || generateTempPassword();
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: data.owner.fullName,
        ...(mobile ? { wallet_mobile: `+${mobile}` } : {}),
      },
    });

    if (created.error || !created.data.user) {
      const msg = created.error?.message?.toLowerCase() ?? "";
      if (msg.includes("already") || msg.includes("exists") || msg.includes("registered")) {
        if (isMobileLoginEmail(email)) {
          throw new Error("A login for this mobile number already exists. Use a different mobile number or manage the existing owner login.");
        }
        // The person already has their own account: link the business, never overwrite their password.
        const link = await admin.from("business_owners").upsert({ business_id: data.businessId, email });
        if (link.error) throw new Error("Couldn't link this owner to the business. Please try again.");
        await writeAuditLog(admin, { actor_id: context.userId, business_id: data.businessId, action: "owner.linked_existing_account", details: { email } });
        return {
          linkedExisting: true,
          loginEmail: email,
          mobile,
          password: null as string | null,
          emailSent: false,
          emailError: null as string | null,
          emailProvider: null as string | null,
          fallbackUsed: false,
        };
      }
      console.error("createUser failed", created.error?.message);
      throw new Error("Couldn't create the owner login. Please check the details and try again.");
    }

    const userId = created.data.user.id;
    const { data: biz, error: bizErr } = await admin.from("businesses").select("name").eq("id", data.businessId).maybeSingle();
    if (bizErr) console.error("[createOwnerAccount] businesses lookup failed:", bizErr.message);
    const canEmail = data.sendEmail && !isMobileLoginEmail(email);
    const ins = await admin.from("owner_accounts").insert({
      user_id: userId,
      business_id: data.businessId,
      full_name: data.owner.fullName,
      login_email: email,
      mobile,
      must_change_password: true,
      temp_password_expires_at: expiry(),
      credentials_delivered: false,
    });
    if (ins.error) {
      await admin.auth.admin.deleteUser(userId);
      throw new Error("Couldn't save the owner login. Please try again.");
    }
    const link = await admin.from("business_owners").upsert({ business_id: data.businessId, email });
    if (link.error) {
      await admin.from("owner_accounts").delete().eq("user_id", userId);
      await admin.auth.admin.deleteUser(userId);
      throw new Error("Owner login was created, but linking it to the business failed. Please try again.");
    }
    const mail = canEmail
      ? await sendCredentialsEmail({
          to: email,
          badge: "Owner Login",
          heading: `Welcome to ${biz?.name?.trim() || "ReviewGeniePro"}`,
          subject: `Your owner login for ${biz?.name?.trim() || "ReviewGeniePro"}`,
          greeting: data.owner.fullName ? `Hi ${data.owner.fullName},` : "Hello,",
          intro: `Your owner login for ${biz?.name?.trim() || "your business"} (${data.businessId}) is ready.`,
          password,
          note: `Please change this temporary password at first sign-in (expires in ${TEMP_PASSWORD_DAYS} days).`,
          template: "owner_login",
          actorId: context.userId,
        })
      : { emailSent: false, emailError: null as string | null, emailProvider: null as string | null, fallbackUsed: false };
    if (mail.emailSent) {
      const { error: delivErr } = await admin.from("owner_accounts").update({ credentials_delivered: true }).eq("user_id", userId);
      if (delivErr) console.error("[createOwnerAccount] credentials_delivered update failed:", delivErr.message);
    }
    await writeAuditLog(admin, {
      actor_id: context.userId,
      business_id: data.businessId,
      action: "owner.created",
      details: { email, mobile, generated_password: !data.password, email_sent: mail.emailSent, provider: mail.emailProvider, fallback_used: mail.fallbackUsed },
    });
    return { linkedExisting: false, loginEmail: email, mobile, password, ...mail };
  });

/** Issue a new temporary password (reset, never reveal). Optionally emails it and always returns once as fallback. */
export const resetOwnerPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z.object({ businessId, sendEmail: z.boolean().default(true) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const [{ data: acc, error: accErr }, { data: biz, error: bizErr }] = await Promise.all([
      admin.from("owner_accounts").select("user_id, full_name, login_email").eq("business_id", data.businessId).maybeSingle(),
      admin.from("businesses").select("name").eq("id", data.businessId).maybeSingle(),
    ]);
    if (accErr) throw new Error(`Couldn't load owner login details: ${accErr.message}`);
    if (bizErr) throw new Error(`Couldn't load business details: ${bizErr.message}`);
    if (!acc) throw new Error("This business has no owner login yet.");
    const password = generateTempPassword();
    const { error } = await admin.auth.admin.updateUserById(acc.user_id, { password });
    if (error) throw new Error("Couldn't reset the password. Please try again.");
    const canEmail = data.sendEmail && !isMobileLoginEmail(acc.login_email);
    const mail = canEmail
      ? await sendCredentialsEmail({
          to: acc.login_email,
          badge: "Password Reset",
          heading: `Your ${biz?.name?.trim() || "ReviewGeniePro"} password was reset`,
          subject: `New temporary password for ${biz?.name?.trim() || "ReviewGeniePro"}`,
          greeting: acc.full_name ? `Hi ${acc.full_name},` : "Hello,",
          intro: `An administrator issued a new temporary password for ${biz?.name?.trim() || "your business"} (${data.businessId}).`,
          password,
          note: `Please change this temporary password at sign-in (expires in ${TEMP_PASSWORD_DAYS} days).`,
          template: "owner_password_reset",
          actorId: context.userId,
        })
      : { emailSent: false, emailError: null as string | null, emailProvider: null as string | null, fallbackUsed: false };
    const upd = await admin
      .from("owner_accounts")
      .update({
        must_change_password: true,
        temp_password_expires_at: expiry(),
        credentials_delivered: mail.emailSent,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", acc.user_id);
    if (upd.error) throw new Error("The password was reset, but saving the temporary-password status failed. Please try again.");
    await writeAuditLog(admin, {
      actor_id: context.userId,
      business_id: data.businessId,
      action: "owner.password_reset",
      details: { email_sent: mail.emailSent, provider: mail.emailProvider, fallback_used: mail.fallbackUsed },
    });
    return { password, ...mail };
  });

/** Change the owner's name, login email or mobile. */
export const updateOwnerAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, owner: ownerFields }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const { data: acc, error: accErr } = await admin.from("owner_accounts").select("user_id, login_email, mobile").eq("business_id", data.businessId).maybeSingle();
    if (accErr) throw new Error(`Couldn't load owner login details: ${accErr.message}`);
    if (!acc) throw new Error("This business has no owner login yet.");
    const mobile = data.owner.mobile ? normalizeMobile(data.owner.mobile) : "";
    const email = data.owner.email || mobileLoginEmail(mobile);

    const clash = await findClash(admin, email, mobile, acc.user_id);
    if (clash) throw new Error(`That email or mobile is already used by business #${clash}.`);

    if (email !== acc.login_email.toLowerCase()) {
      const { error } = await admin.auth.admin.updateUserById(acc.user_id, { email, email_confirm: true });
      if (error) throw new Error("Couldn't change the login email. It may already be in use.");
    }
    const upd = await admin
      .from("owner_accounts")
      .update({ full_name: data.owner.fullName, login_email: email, mobile, updated_at: new Date().toISOString() })
      .eq("user_id", acc.user_id);
    if (upd.error) throw new Error("Couldn't save the updated owner details. Please try again.");
    const prevEmail = acc.login_email.toLowerCase();
    const link = await admin.from("business_owners").upsert({ business_id: data.businessId, email });
    if (link.error) throw new Error("Owner details were saved, but updating business access failed. Please try again.");
    if (email !== prevEmail) {
      const { error: delPrevErr } = await admin.from("business_owners").delete().eq("business_id", data.businessId).eq("email", prevEmail);
      if (delPrevErr) throw new Error("Owner details were saved, but removing the previous email's access failed. Please retry.");
    }
    // Keep user_metadata.wallet_mobile and active staff login_mobile synced so email & mobile login always match.
    const { syncAuthWalletMobileMeta } = await import("./mobile-auth.server");
    await syncAuthWalletMobileMeta(admin, acc.user_id, mobile);
    const { error: staffSyncErr } = await admin
      .from("staff_members")
      .update({ login_mobile: mobile, ...(email !== acc.login_email.toLowerCase() ? { login_email: email } : {}) })
      .eq("user_id", acc.user_id)
      .is("deleted_at", null);
    if (staffSyncErr) console.error("[updateOwnerAccount] staff_members sync failed:", staffSyncErr.message);
    await writeAuditLog(admin, {
      actor_id: context.userId,
      business_id: data.businessId,
      action: "owner.updated",
      details: { email_changed: email !== acc.login_email.toLowerCase(), mobile_changed: mobile !== acc.mobile },
    });
    return { ok: true };
  });

export const setCredentialsDelivered = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, delivered: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const upd = await admin.from("owner_accounts").update({ credentials_delivered: data.delivered }).eq("business_id", data.businessId);
    if (upd.error) throw new Error("Couldn't update the delivery status. Please try again.");
    await writeAuditLog(admin, { actor_id: context.userId, business_id: data.businessId, action: "owner.credentials_delivered", details: { delivered: data.delivered } });
    return { ok: true };
  });

/** Remove the owner's access to this business (their login stays, but can no longer manage it). */
export const removeOwnerAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    // Owner access (business_owners) goes first: it is what actually lets them manage the business.
    const owners = await admin.from("business_owners").delete().eq("business_id", data.businessId);
    if (owners.error) throw new Error("Couldn't remove the owner's access. Nothing was changed — please try again.");
    const accounts = await admin.from("owner_accounts").delete().eq("business_id", data.businessId);
    if (accounts.error) throw new Error("The owner can no longer manage this business, but their login details couldn't be cleared. Please try again.");
    await writeAuditLog(admin, { actor_id: context.userId, business_id: data.businessId, action: "owner.access_removed" });
    return { ok: true };
  });

/** Permanently remove a business that is already in Deleted items, after the exact ID is typed. Also removes its stored files. */
export const purgeBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, confirm: z.string().max(20) }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const [countRes, docsRes] = await Promise.all([
      admin.from("staff_documents").select("id", { count: "exact", head: true }).eq("business_id", data.businessId),
      readAllPages((from, to) =>
        admin
          .from("staff_documents")
          .select("file_path")
          .eq("business_id", data.businessId)
          .order("id", { ascending: true })
          .range(from, to),
      ).then(
        (rows) => ({ data: rows, error: null as Error | null }),
        (err: unknown) => ({ data: null, error: err instanceof Error ? err : new Error(String(err)) }),
      ),
    ]);
    if (countRes.error || countRes.count == null || docsRes.error || docsRes.data == null || docsRes.data.length !== countRes.count) {
      throw new Error("Could not completely list the business's files. Nothing was removed.");
    }
    const docs = docsRes.data;
    const { count: qr, error: qrErr } = await admin.from("smart_codes" as never).select("id", { count: "exact", head: true }).eq("business_id", data.businessId);
    if (qrErr) console.error("purgeBusiness: smart_codes count failed", qrErr.message);
    const { error } = await context.supabase.rpc("purge_business", { _business_id: data.businessId, _typed_id: data.confirm });
    if (error) throw new Error(error.message.replace(/^loyalty_protected: /, ""));
    const paths = (docs ?? []).map((d) => d.file_path).filter(Boolean);
    let filesLeft = 0;
    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100);
      const { error: rmError } = await admin.storage.from("hr-documents").remove(chunk);
      if (rmError) { filesLeft += chunk.length; console.error("purgeBusiness: storage cleanup failed", rmError.message); }
    }
    const hrRemoved = paths.length - filesLeft;
    const [receipts, designAssets] = await Promise.all([
      removeBusinessBucketFiles(admin as unknown as CleanupStorageDb, "finance-receipts", data.businessId),
      removeBusinessBucketFiles(admin as unknown as CleanupStorageDb, "design-assets", data.businessId),
    ]);
    const verification = await admin.from("businesses").select("id", { count: "exact", head: true }).eq("id", data.businessId);
    const totalFilesLeft = filesLeft + receipts.left + designAssets.left;
    return {
      qrRetired: qr ?? 0,
      filesRemoved: hrRemoved + receipts.removed + designAssets.removed,
      filesLeft: totalFilesLeft,
      verified: deletionVerified(verification),
      hrAndReceiptCleanupVerified: filesLeft === 0 && receipts.verified,
      designAssetsRemoved: designAssets.removed,
      designAssetsLeft: designAssets.left,
      designAssetsCleanupVerified: designAssets.verified,
    };
  });

const PRIMARY_ROOT_ADMIN_EMAIL = "gujarathivenkatesh5@gmail.com";

const MAX_AUTH_USER_PAGES = 200;

async function listAllAuthUsers(admin: AdminDb) {
  const users: Array<{
    id: string;
    email?: string | null;
    email_confirmed_at?: string | null;
    last_sign_in_at?: string | null;
    created_at?: string | null;
    user_metadata?: Record<string, unknown>;
  }> = [];
  for (let page = 1; page <= MAX_AUTH_USER_PAGES; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    const batch = data?.users ?? [];
    if (batch.length === 0) break;
    users.push(...batch);
    if (batch.length < 1000) break;
    if (page === MAX_AUTH_USER_PAGES) {
      throw new Error(`Auth user list exceeded safety cap (${MAX_AUTH_USER_PAGES * 1000} users).`);
    }
  }
  return users;
}

async function sendCredentialsEmail(args: {
  to: string;
  badge: string;
  heading: string;
  subject: string;
  greeting: string;
  intro: string;
  password?: string | null;
  note?: string;
  ctaLabel?: string;
  template: string;
  actorId: string;
}): Promise<{
  emailSent: boolean;
  emailError: string | null;
  emailProvider: string | null;
  fallbackUsed: boolean;
}> {
  try {
    const { emailConfigured, sendEmail } = await import("./email.server");
    if (!emailConfigured()) {
      return {
        emailSent: false,
        emailError: "Email sending (SMTP/Resend) is not configured on this server. Share the details manually using Copy.",
        emailProvider: null,
        fallbackUsed: false,
      };
    }
    const { BRAND } = await import("./brand");
    const { renderBrandedEmailHtml } = await import("./email-layout");
    const origin = (process.env["APP_ORIGIN"] || BRAND.website).replace(/\/+$/, "");
    const loginUrl = `${origin}/auth`;
    const body =
      `${args.greeting}\n\n` +
      `${args.intro}\n` +
      (args.note ? `${args.note}\n` : "") +
      `\nSign in at: ${loginUrl}\nEmail: ${args.to}\n` +
      (args.password
        ? `One-time temporary password: ${args.password}\n\nPlease change this password after signing in.`
        : `\nSign in using your existing password (or use Forgot password if needed).`);
    const result = await sendEmail({
      to: args.to,
      subject: args.subject,
      text: body,
      html: renderBrandedEmailHtml({
        badge: args.badge,
        heading: args.heading,
        previewText: args.subject,
        body,
        cta: { label: args.ctaLabel ?? "Sign in", url: loginUrl },
        meta: `Login email: ${args.to}`,
      }),
      template: args.template,
      createdBy: args.actorId,
    });
    return {
      emailSent: true,
      emailError: null,
      emailProvider: result.provider,
      fallbackUsed: result.fallbackUsed,
    };
  } catch (err) {
    return {
      emailSent: false,
      emailError: err instanceof Error ? err.message : "Could not send email.",
      emailProvider: null,
      fallbackUsed: false,
    };
  }
}

async function sendAdminAccessEmail(args: {
  to: string;
  roleLabel: string;
  password?: string | null;
  note?: string;
  actorId: string;
}) {
  const { BRAND } = await import("./brand");
  return sendCredentialsEmail({
    to: args.to,
    badge: args.roleLabel,
    heading: `${args.roleLabel} Access Granted`,
    subject: `Your ${BRAND.name} ${args.roleLabel} access`,
    greeting: "Hello,",
    intro: `You have been granted ${args.roleLabel} access on ${BRAND.name}.`,
    ...(args.password !== undefined ? { password: args.password } : {}),
    ...(args.note ? { note: `Note: ${args.note}` } : {}),
    ctaLabel: "Sign in to Admin",
    template: "admin_invite",
    actorId: args.actorId,
  });
}

/**
 * Create or reset the login password for a platform admin (Master Admin, Super Admin, Finance Admin, Auditor, or custom role).
 * Optionally emails the one-time credentials via configured SMTP/Resend and honestly reports delivery outcome.
 */
export const setPlatformAdminPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        email: z.string().trim().toLowerCase().max(255).refine((v) => EMAIL_RE.test(v), {
          message: "Enter a valid admin email.",
        }),
        password: z.string().max(200).default(""),
        sendEmail: z.boolean().default(true),
        roleLabel: z.string().trim().max(80).default("Admin"),
      })
      .refine((v) => !v.password || passwordStrongEnough(v.password), {
        message: "Password needs 8+ characters with a letter and a number (or leave empty to generate one).",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const password = data.password || generateTempPassword();
    const users = await listAllAuthUsers(admin);
    const existing = users.find((u) => (u.email ?? "").toLowerCase() === data.email);
    if (!existing) {
      throw new Error(
        "No account was found for that email address. Invite them as a platform admin first before setting a password.",
      );
    }
    const created = false;
    if (existing.id === context.userId) {
      throw new Error("Change your own password from Account settings instead.");
    }
    if ((existing.email ?? "").toLowerCase() === PRIMARY_ROOT_ADMIN_EMAIL.toLowerCase()) {
      throw new Error("The primary root Master Admin password cannot be overwritten here.");
    }
    const [{ data: roleRow, error: roleErr }, { data: adminAssign, error: assignErr }] = await Promise.all([
      admin.from("user_roles").select("role").eq("user_id", existing.id).eq("role", "admin").maybeSingle(),
      admin.from("platform_admins").select("user_id").eq("user_id", existing.id).maybeSingle(),
    ]);
    if (roleErr) throw new Error(`Couldn't verify target admin role: ${roleErr.message}`);
    if (assignErr) throw new Error(`Couldn't verify target platform admin record: ${assignErr.message}`);
    if (!roleRow && !adminAssign) {
      throw new Error("That account is not a platform admin. Use the owner/staff password reset tools instead.");
    }
    const { error } = await admin.auth.admin.updateUserById(existing.id, {
      password,
    });
    if (error) throw new Error(error.message);
    const mail = data.sendEmail
      ? await sendAdminAccessEmail({
          to: data.email,
          roleLabel: data.roleLabel || "Admin",
          password,
          actorId: context.userId,
        })
      : { emailSent: false, emailError: null, emailProvider: null, fallbackUsed: false };
    await writeAuditLog(admin, {
      actor_id: context.userId,
      action: "platform_admin.password_set",
      details: { email: data.email, created, email_sent: mail.emailSent },
    });
    return { email: data.email, password, created, ...mail };
  });

/**
 * Invite or add ANY platform admin — including Master Admin (__master__, Main Admin only!) —
 * whether or not they already have an account. Sends a branded invite email when SMTP/Resend is configured.
 */
export const invitePlatformAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        email: z.string().trim().toLowerCase().max(255).refine((v) => EMAIL_RE.test(v), {
          message: "Enter a valid email address.",
        }),
        roleId: z.string().min(1).max(64),
        note: z.string().trim().max(300).default(""),
        sendEmail: z.boolean().default(true),
        resetPassword: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const rpc = context.supabase.rpc.bind(context.supabase) as (
      fn: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: boolean | null; error?: { message: string } | null }>;
    const [isMasterRes, canManageRes] = await Promise.all([
      rpc("has_role", { _user_id: context.userId, _role: "admin" }),
      rpc("has_platform_permission", { _perm: "admins.manage" }),
    ]);
    if (isMasterRes.error) throw new Error("Couldn't verify admin access. Please try again.");
    const isCallerMaster = isMasterRes.data === true;
    const isMasterGrant = data.roleId === "__master__";
    if (isMasterGrant && !isCallerMaster) {
      throw new Error("Only a Master Admin can invite another Master Admin.");
    }
    if (!isCallerMaster) {
      if (canManageRes.error) throw new Error("Couldn't verify admin permissions. Please try again.");
      if (canManageRes.data !== true) {
        throw new Error("Only a Super Admin or Master Admin can invite admins.");
      }
    }

    const { supabaseAdmin: admin } = await import("@/integrations/supabase/client.server");
    let roleLabel = "Master Admin";
    if (!isMasterGrant) {
      const { data: roleRow, error: roleErr } = await admin
        .from("platform_admin_roles")
        .select("id, name, permissions, active")
        .eq("id", data.roleId)
        .maybeSingle();
      if (roleErr) throw new Error(`Couldn't load the selected role: ${roleErr.message}`);
      if (!roleRow) throw new Error("Selected role was not found.");
      if (!roleRow.active) throw new Error("That role is switched off.");
      const grantsSuper = (roleRow.permissions ?? []).includes("admins.manage");
      if (grantsSuper && !isCallerMaster) {
        throw new Error("Only a Master Admin can grant a Super Admin role.");
      }
      roleLabel = roleRow.name;
    }

    const users = await listAllAuthUsers(admin);
    const existing = users.find((u) => (u.email ?? "").toLowerCase() === data.email);
    if (
      existing &&
      data.resetPassword &&
      (existing.email ?? "").toLowerCase() === PRIMARY_ROOT_ADMIN_EMAIL.toLowerCase()
    ) {
      throw new Error("The primary root Master Admin password cannot be reset from Invite.");
    }
    let targetUserId = existing?.id ?? "";
    let created = false;
    let password: string | null = null;

    if (existing) {
      if (existing.id === context.userId) {
        throw new Error("You cannot change your own admin access.");
      }
      // Check Master Admin status BEFORE resetting any password (prevents delegated admin takeover).
      if (!isMasterGrant) {
        const { data: alreadyMaster, error: masterCheckErr } = await admin
          .from("user_roles")
          .select("id")
          .eq("user_id", existing.id)
          .eq("role", "admin")
          .maybeSingle();
        if (masterCheckErr) throw new Error(`Couldn't verify existing admin role: ${masterCheckErr.message}`);
        if (alreadyMaster) {
          throw new Error("This account already holds Master Admin access.");
        }
      }
      // Block peer Super Admins from resetting passwords or overwriting/demoting/re-enabling Super Admins.
      let existingDelegated: { id: string; role_id: string; active: boolean } | null = null;
      if (!isCallerMaster) {
        const { data: delRow, error: delCheckErr } = await admin
          .from("platform_admins")
          .select("id, role_id, active")
          .eq("user_id", existing.id)
          .maybeSingle();
        if (delCheckErr) throw new Error(`Couldn't verify target account: ${delCheckErr.message}`);
        existingDelegated = delRow;
        if (existingDelegated) {
          const { data: existingRole, error: existingRoleErr } = await admin
            .from("platform_admin_roles")
            .select("permissions")
            .eq("id", existingDelegated.role_id)
            .maybeSingle();
          if (existingRoleErr || !existingRole) {
            throw new Error(
              existingRoleErr
                ? `Couldn't verify target admin role: ${existingRoleErr.message}`
                : "Couldn't verify target admin role.",
            );
          }
          if ((existingRole.permissions ?? []).includes("admins.manage")) {
            throw new Error("Only a Master Admin can modify or reset a Super Admin account.");
          }
        }
      }
      if (data.resetPassword) {
        // Only allow resetting password for an existing admin account, or a Master Admin caller.
        if (!isCallerMaster && !existingDelegated) {
          throw new Error("Only a Master Admin can reset the password of an existing non-admin account.");
        }
        password = generateTempPassword();
        const { error: updErr } = await admin.auth.admin.updateUserById(existing.id, {
          password,
        });
        if (updErr) throw new Error(updErr.message);
      }
    } else {
      password = generateTempPassword();
      const { data: made, error: createErr } = await admin.auth.admin.createUser({
        email: data.email,
        password,
        email_confirm: true,
      });
      if (createErr || !made.user) throw new Error(createErr?.message || "Could not create user login.");
      targetUserId = made.user.id;
      created = true;
    }

    if (isMasterGrant) {
      const { error: urErr } = await admin
        .from("user_roles")
        .upsert({ user_id: targetUserId, role: "admin" }, { onConflict: "user_id,role" });
      if (urErr) throw new Error(urErr.message);
      // Clean up any lower delegated admin row if promoted to Master Admin.
      const { error: rmDelErr } = await admin.from("platform_admins").delete().eq("user_id", targetUserId);
      if (rmDelErr) {
        throw new Error(`Promoted to Master Admin, but failed to remove old delegated row: ${rmDelErr.message}`);
      }
    } else {
      // Ensure we don't accidentally downgrade a Master Admin via delegated invite.
      const { data: alreadyMaster, error: alreadyMasterErr } = await admin
        .from("user_roles")
        .select("id")
        .eq("user_id", targetUserId)
        .eq("role", "admin")
        .maybeSingle();
      if (alreadyMasterErr) throw new Error(`Couldn't verify existing admin role: ${alreadyMasterErr.message}`);
      if (alreadyMaster) {
        throw new Error("This account already holds Master Admin access.");
      }
      const { error: paErr } = await admin.from("platform_admins").upsert(
        {
          user_id: targetUserId,
          email: data.email,
          role_id: data.roleId,
          note: data.note,
          active: true,
          granted_by: context.userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );
      if (paErr) throw new Error(paErr.message);
    }

    const mail = data.sendEmail
      ? await sendAdminAccessEmail({
          to: data.email,
          roleLabel,
          password,
          note: data.note,
          actorId: context.userId,
        })
      : { emailSent: false, emailError: null, emailProvider: null, fallbackUsed: false };

    await writeAuditLog(admin, {
      actor_id: context.userId,
      action: isMasterGrant ? "platform_admin.master_invited" : "platform_admin.invited",
      details: { email: data.email, role: roleLabel, created, email_sent: mail.emailSent },
    });

    return {
      email: data.email,
      roleLabel,
      isMaster: isMasterGrant,
      created,
      password,
      ...mail,
    };
  });

/** Lists every account holding Master Admin (user_roles.role='admin'). Main Admin only. */
export const listMasterAdmins = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const admin = await adminClient(context);
    const [{ data: roles, error }, users] = await Promise.all([
      admin.from("user_roles").select("id, user_id, role").eq("role", "admin"),
      listAllAuthUsers(admin),
    ]);
    if (error) throw new Error(error.message);
    const byId = new Map(users.map((u) => [u.id, u]));
    return (roles ?? []).map((r) => {
      const u = byId.get(r.user_id);
      const email = (u?.email ?? "").toLowerCase();
      return {
        id: r.id,
        userId: r.user_id,
        email: email || r.user_id,
        confirmed: Boolean(u?.email_confirmed_at),
        lastSignInAt: u?.last_sign_in_at ?? null,
        isRoot: email === PRIMARY_ROOT_ADMIN_EMAIL,
        isSelf: r.user_id === context.userId,
      };
    });
  });

/** Removes a co-Master Admin role (never self or the primary root admin email). */
export const removeMasterAdmin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ userId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    if (data.userId === context.userId) throw new Error("You cannot remove your own Master Admin access.");
    const { data: targetUser, error: targetErr } = await admin.auth.admin.getUserById(data.userId);
    if (targetErr) throw new Error(`Couldn't verify target account: ${targetErr.message}`);
    const email = (targetUser?.user?.email ?? "").toLowerCase();
    if (email === PRIMARY_ROOT_ADMIN_EMAIL) {
      throw new Error("The primary root Master Admin account cannot be removed.");
    }
    const { error } = await admin.from("user_roles").delete().eq("user_id", data.userId).eq("role", "admin");
    if (error) throw new Error(error.message);
    await writeAuditLog(admin, {
      actor_id: context.userId,
      action: "platform_admin.master_removed",
      details: { user_id: data.userId, email },
    });
    return { ok: true };
  });

/**
 * Master Admin only: swap, upgrade, or downgrade ANY admin between Master Admin ("__master__")
 * and any delegated role (Super Admin, Finance Admin, Support Admin, Auditor, custom roles).
 * Protects the caller (self) and PRIMARY_ROOT_ADMIN_EMAIL from being downgraded or changed.
 */
export const changeAdminRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        targetRoleId: z.string().min(1).max(64),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    if (data.userId === context.userId) {
      throw new Error("You cannot change your own admin role.");
    }
    const { data: userRes, error: userErr } = await admin.auth.admin.getUserById(data.userId);
    if (userErr || !userRes?.user) {
      throw new Error(userErr?.message || "Target account not found.");
    }
    const email = (userRes.user.email ?? "").trim().toLowerCase();
    if (!email) {
      throw new Error("Target account has no email address.");
    }
    if (email === PRIMARY_ROOT_ADMIN_EMAIL) {
      throw new Error("The primary root Master Admin account always keeps full control and cannot be changed.");
    }

    const [{ data: masterRow, error: masterErr }, { data: delegatedRow, error: delErr }] = await Promise.all([
      admin.from("user_roles").select("id").eq("user_id", data.userId).eq("role", "admin").maybeSingle(),
      admin.from("platform_admins").select("id, email, role_id, active, note").eq("user_id", data.userId).maybeSingle(),
    ]);
    if (masterErr) throw new Error(masterErr.message);
    if (delErr) throw new Error(delErr.message);

    const toMaster = data.targetRoleId === "__master__";
    const fromMaster = Boolean(masterRow);

    let fromLabel = "None";
    if (fromMaster) {
      fromLabel = "Master Admin";
    } else if (delegatedRow?.role_id) {
      const { data: prevRole } = await admin
        .from("platform_admin_roles")
        .select("name")
        .eq("id", delegatedRow.role_id)
        .maybeSingle();
      fromLabel = prevRole?.name ?? "Delegated Admin";
    }

    let toLabel = "Master Admin";
    if (toMaster) {
      if (fromMaster && !delegatedRow) {
        return { ok: true, fromRole: fromLabel, toRole: toLabel, direction: "unchanged" as const };
      }
      const { error: upErr } = await admin
        .from("user_roles")
        .upsert({ user_id: data.userId, role: "admin" }, { onConflict: "user_id,role" });
      if (upErr) throw new Error(upErr.message);
      if (delegatedRow) {
        const { error: rmDelErr } = await admin.from("platform_admins").delete().eq("user_id", data.userId);
        if (rmDelErr) {
          throw new Error(`Promoted to Master Admin, but failed to remove old delegated row: ${rmDelErr.message}`);
        }
      }
    } else {
      const { data: nextRole, error: roleErr } = await admin
        .from("platform_admin_roles")
        .select("id, name, active")
        .eq("id", data.targetRoleId)
        .maybeSingle();
      if (roleErr) throw new Error(roleErr.message);
      if (!nextRole) throw new Error("Selected role was not found.");
      if (!nextRole.active) throw new Error("That role is switched off. Switch it on before assigning it.");
      toLabel = nextRole.name;

      if (!fromMaster && delegatedRow?.role_id === nextRole.id && delegatedRow.active === true) {
        return { ok: true, fromRole: fromLabel, toRole: toLabel, direction: "unchanged" as const };
      }

      // Write the delegated role first so a failure can never leave the user with zero access.
      const reactivated = !fromMaster && delegatedRow?.role_id === nextRole.id && delegatedRow.active === false;
      const { error: upDelErr } = await admin.from("platform_admins").upsert(
        {
          user_id: data.userId,
          email: delegatedRow?.email || email,
          role_id: nextRole.id,
          note: delegatedRow?.note ?? "",
          active: fromMaster || reactivated ? true : (delegatedRow?.active ?? true),
          granted_by: context.userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" },
      );
      if (upDelErr) throw new Error(upDelErr.message);

      if (fromMaster) {
        const { error: rmMasterErr } = await admin
          .from("user_roles")
          .delete()
          .eq("user_id", data.userId)
          .eq("role", "admin");
        if (rmMasterErr) {
          throw new Error(`Assigned ${toLabel}, but failed to remove Master Admin flag: ${rmMasterErr.message}`);
        }
      }
    }

    const direction = toMaster && !fromMaster ? "upgrade" : fromMaster && !toMaster ? "downgrade" : "swap";
    await writeAuditLog(admin, {
      actor_id: context.userId,
      action: "platform_admin.role_changed",
      details: {
        user_id: data.userId,
        email,
        from_role: fromLabel,
        to_role: toLabel,
        direction,
      },
    });
    return { ok: true, fromRole: fromLabel, toRole: toLabel, direction };
  });

/** Lists auth accounts so Master Admin can safely find and delete stuck logins for clean re-registration. */
export const listAuthAccountsForDeletion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ search: z.string().max(160).default("") }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const [users, userRoles, pAdmins, pRoles, owners, staff] = await Promise.all([
      listAllAuthUsers(admin),
      readAllPages((from, to) => admin.from("user_roles").select("user_id, role").eq("role", "admin").order("id").range(from, to)),
      readAllPages((from, to) => admin.from("platform_admins").select("user_id, role_id, active").order("id").range(from, to)),
      readAllPages((from, to) => admin.from("platform_admin_roles").select("id, name").order("id").range(from, to)),
      readAllPages((from, to) => admin.from("owner_accounts").select("user_id, business_id").order("user_id").order("business_id").range(from, to)),
      readAllPages((from, to) => admin.from("staff_members").select("user_id, business_id").not("user_id", "is", null).is("deleted_at", null).order("id").range(from, to)),
    ]);
    const masterSet = new Set(userRoles.map((r) => r.user_id));
    const roleNameById = new Map(pRoles.map((r) => [r.id, r.name]));
    const pAdminByUser = new Map(pAdmins.map((a) => [a.user_id, a]));
    const ownerCounts = new Map<string, number>();
    for (const o of owners) ownerCounts.set(o.user_id, (ownerCounts.get(o.user_id) ?? 0) + 1);
    const staffCounts = new Map<string, number>();
    for (const s of staff) {
      if (s.user_id) staffCounts.set(s.user_id, (staffCounts.get(s.user_id) ?? 0) + 1);
    }

    const q = data.search.trim().toLowerCase();
    return users
      .map((u) => {
        const email = (u.email ?? "").toLowerCase();
        const pa = pAdminByUser.get(u.id);
        const fullName = String(u.user_metadata?.["full_name"] ?? "");
        const isRoot = email === PRIMARY_ROOT_ADMIN_EMAIL;
        const isSelf = u.id === context.userId;
        return {
          userId: u.id,
          email,
          fullName,
          confirmed: Boolean(u.email_confirmed_at),
          lastSignInAt: u.last_sign_in_at ?? null,
          createdAt: u.created_at ?? null,
          isMaster: masterSet.has(u.id),
          platformRole: pa ? `${roleNameById.get(pa.role_id) ?? "Admin"}${pa.active ? "" : " (off)"}` : null,
          ownerBusinesses: ownerCounts.get(u.id) ?? 0,
          staffCount: staffCounts.get(u.id) ?? 0,
          isProtected: isRoot || isSelf,
          isRoot,
          isSelf,
        };
      })
      .filter((r) => !q || `${r.email} ${r.fullName} ${r.platformRole ?? ""}`.toLowerCase().includes(q))
      .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""))
      .slice(0, 100);
  });

/**
 * Permanently removes a user's auth login and conflicting role/link records so they can
 * cleanly create a fresh account again. Preserves all businesses, reviews, feedback, and audit logs.
 */
export const deleteAuthAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        userId: z.string().uuid(),
        confirmEmail: z.string().trim().toLowerCase().max(255),
        removeOwnerLinks: z.boolean().default(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    if (data.userId === context.userId) {
      throw new Error("You cannot delete your own account.");
    }
    const { data: targetRes, error: getErr } = await admin.auth.admin.getUserById(data.userId);
    if (getErr || !targetRes?.user) throw new Error("Account not found.");
    const email = (targetRes.user.email ?? "").toLowerCase();
    if (email === PRIMARY_ROOT_ADMIN_EMAIL) {
      throw new Error("The primary root Master Admin account cannot be deleted.");
    }
    if (email !== data.confirmEmail) {
      throw new Error(`Type the exact email (${email}) to confirm deletion.`);
    }

    // Clear all auth-linked role/membership/staff pointers first so re-registration has zero clashes.
    const cleanupJobs: Array<{ table: string; req: PromiseLike<{ error: { message: string } | null }> }> = [
      { table: "platform_admins", req: admin.from("platform_admins").delete().eq("user_id", data.userId) },
      { table: "user_roles", req: admin.from("user_roles").delete().eq("user_id", data.userId) },
      { table: "owner_accounts", req: admin.from("owner_accounts").delete().eq("user_id", data.userId) },
      { table: "business_members", req: admin.from("business_members").delete().eq("user_id", data.userId) },
      { table: "account_controls", req: admin.from("account_controls").delete().eq("user_id", data.userId) },
      { table: "user_preferences", req: admin.from("user_preferences").delete().eq("user_id", data.userId) },
      {
        table: "staff_members",
        req: admin
          .from("staff_members")
          .update({
            user_id: null,
            status: "invited",
            login_email: "",
            login_mobile: "",
            login_created_here: false,
            must_change_password: false,
            temp_password_expires_at: null,
          })
          .eq("user_id", data.userId),
      },
    ];
    const cleanupResults = await Promise.all(
      cleanupJobs.map(async ({ table, req }) => ({ table, error: (await req).error })),
    );
    const cleanupErr = cleanupResults.find((r) => r.error);
    if (cleanupErr?.error) {
      throw new Error(`Could not clear linked ${cleanupErr.table} records: ${cleanupErr.error.message}`);
    }
    if (data.removeOwnerLinks && email) {
      const { error: ownerLinkErr } = await admin.from("business_owners").delete().ilike("email", email);
      if (ownerLinkErr) {
        throw new Error(`Could not detach owner email links: ${ownerLinkErr.message}`);
      }
    }

    const { error: delErr } = await admin.auth.admin.deleteUser(data.userId);
    if (delErr) throw new Error(`Could not delete login: ${delErr.message}`);

    await writeAuditLog(admin, {
      actor_id: context.userId,
      action: "account.deleted_for_reregister",
      details: { deleted_user_id: data.userId, email, removed_owner_links: data.removeOwnerLinks },
    });
    return { ok: true, email };
  });
