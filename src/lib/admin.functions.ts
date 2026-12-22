import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  generateTempPassword,
  isValidMobile,
  mobileLoginEmail,
  normalizeMobile,
  passwordStrongEnough,
  TEMP_PASSWORD_DAYS,
} from "./account-rules";
import { EMAIL_RE } from "./review-rules";
import { deletionVerified, storageRemovalCounts } from "./deletion-rules";

const businessId = z.string().regex(BUSINESS_ID_RE);

type Ctx = { supabase: { rpc: (fn: "has_role", args: { _user_id: string; _role: "admin" }) => PromiseLike<{ data: boolean | null }> }; userId: string };

/** Every action here is admin-only; the role is checked on the server with the caller's own session. */
async function adminClient(context: Ctx) {
  const { data } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
  if (!data) throw new Error("Only the admin can do this.");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

type AdminDb = Awaited<ReturnType<typeof adminClient>>;

/** Another business's owner login that already uses this email or mobile (excluding one user). */
async function findClash(admin: AdminDb, email: string, mobile: string, exceptUserId?: string) {
  const { data: byEmail } = await admin.from("owner_accounts").select("user_id, business_id, login_email");
  const hit = (byEmail ?? []).find(
    (r) => r.user_id !== exceptUserId && r.login_email.toLowerCase() === email.toLowerCase(),
  );
  if (hit) return hit.business_id;
  if (mobile) {
    const { data: byMobile } = await admin.from("owner_accounts").select("user_id, business_id").eq("mobile", mobile);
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
      .object({ businessId, password: z.string().max(200).default(""), owner: ownerFields })
      .refine((v) => !v.password || passwordStrongEnough(v.password), {
        message: "Initial password needs 8+ characters with a letter and a number (or leave it empty to generate one).",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const mobile = data.owner.mobile ? normalizeMobile(data.owner.mobile) : "";
    const email = data.owner.email || mobileLoginEmail(mobile);

    const { data: existing } = await admin.from("owner_accounts").select("business_id").eq("business_id", data.businessId).maybeSingle();
    if (existing) throw new Error("This business already has an owner login. Use “Change owner details” or “Remove owner access” first.");

    const clash = await findClash(admin, email, mobile);
    if (clash) {
      throw new Error(`This email or mobile already has an owner login (business #${clash}). Link extra businesses with the “Owner email” field instead.`);
    }

    const password = data.password || generateTempPassword();
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: data.owner.fullName },
    });

    if (created.error || !created.data.user) {
      const msg = created.error?.message?.toLowerCase() ?? "";
      if (msg.includes("already") || msg.includes("exists") || msg.includes("registered")) {
        // The person already has their own account: link the business, never overwrite their password.
        const link = await admin.from("business_owners").upsert({ business_id: data.businessId, email });
        if (link.error) throw new Error("Couldn't link this owner to the business. Please try again.");
        await admin.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "owner.linked_existing_account", details: { email } });
        return { linkedExisting: true, loginEmail: email, mobile, password: null as string | null };
      }
      console.error("createUser failed", created.error?.message);
      throw new Error("Couldn't create the owner login. Please check the details and try again.");
    }

    const userId = created.data.user.id;
    const ins = await admin.from("owner_accounts").insert({
      user_id: userId,
      business_id: data.businessId,
      full_name: data.owner.fullName,
      login_email: email,
      mobile,
      must_change_password: true,
      temp_password_expires_at: expiry(),
    });
    if (ins.error) {
      await admin.auth.admin.deleteUser(userId);
      throw new Error("Couldn't save the owner login. Please try again.");
    }
    const link = await admin.from("business_owners").upsert({ business_id: data.businessId, email });
    if (link.error) throw new Error("Owner login was created, but linking it to the business failed. Please try again.");
    await admin.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: data.businessId,
      action: "owner.created",
      details: { email, mobile, generated_password: !data.password },
    });
    return { linkedExisting: false, loginEmail: email, mobile, password };
  });

/** Issue a new temporary password (reset, never reveal). Shown once to the admin. */
export const resetOwnerPassword = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const { data: acc } = await admin.from("owner_accounts").select("user_id").eq("business_id", data.businessId).maybeSingle();
    if (!acc) throw new Error("This business has no owner login yet.");
    const password = generateTempPassword();
    const { error } = await admin.auth.admin.updateUserById(acc.user_id, { password });
    if (error) throw new Error("Couldn't reset the password. Please try again.");
    const upd = await admin
      .from("owner_accounts")
      .update({ must_change_password: true, temp_password_expires_at: expiry(), credentials_delivered: false, updated_at: new Date().toISOString() })
      .eq("user_id", acc.user_id);
    if (upd.error) throw new Error("The password was reset, but saving the temporary-password status failed. Please try again.");
    await admin.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "owner.password_reset" });
    return { password };
  });

/** Change the owner's name, login email or mobile. */
export const updateOwnerAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, owner: ownerFields }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const { data: acc } = await admin.from("owner_accounts").select("user_id, login_email, mobile").eq("business_id", data.businessId).maybeSingle();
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
    const link = await admin.from("business_owners").upsert({ business_id: data.businessId, email });
    if (link.error) throw new Error("Owner details were saved, but updating business access failed. Please try again.");
    await admin.from("audit_logs").insert({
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
    await admin.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "owner.credentials_delivered", details: { delivered: data.delivered } });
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
    await admin.from("audit_logs").insert({ actor_id: context.userId, business_id: data.businessId, action: "owner.access_removed" });
    return { ok: true };
  });

/** Permanently remove a business that is already in Deleted items, after the exact ID is typed. Also removes its stored files. */
export const purgeBusiness = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId, confirm: z.string().max(20) }).parse(d))
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const { data: docs, error: docsError, count: docsCount } = await admin.from("staff_documents").select("file_path", { count: "exact" }).eq("business_id", data.businessId);
    if (docsError || docsCount == null || docs == null || docs.length !== docsCount) throw new Error("Could not completely list the business's files. Nothing was removed.");
    const { count: qr } = await admin.from("smart_codes" as never).select("id", { count: "exact", head: true }).eq("business_id", data.businessId);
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
    const { data: receipts, error: receiptListError } = await admin.storage.from("finance-receipts").list(data.businessId, { limit: 1000 });
    const receiptPaths = (receipts ?? []).map((f) => `${data.businessId}/${f.name}`);
    let receiptsRemoved = 0;
    if (receiptPaths.length) {
      const result = await admin.storage.from("finance-receipts").remove(receiptPaths);
      const outcome = storageRemovalCounts(receiptPaths.length, result.error);
      filesLeft += outcome.left; receiptsRemoved = outcome.removed;
    }
    const verification = await admin.from("businesses").select("id", { count: "exact", head: true }).eq("id", data.businessId);
    return { qrRetired: qr ?? 0, filesRemoved: hrRemoved + receiptsRemoved, filesLeft, verified: deletionVerified(verification), hrAndReceiptCleanupVerified: !receiptListError && receipts != null && receipts.length < 1000 && filesLeft === 0 };
  });

/**
 * Create or reset the login password for a platform admin (Super Admin, Finance Admin, Auditor, or custom role).
 * Because OAuth is disconnected, the admin can set or generate a temporary password directly, auto-confirm email,
 * and share the credentials once. The password is never stored or logged by the app.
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
      })
      .refine((v) => !v.password || passwordStrongEnough(v.password), {
        message: "Password needs 8+ characters with a letter and a number (or leave empty to generate one).",
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const admin = await adminClient(context);
    const password = data.password || generateTempPassword();
    const { data: listed, error: listErr } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    if (listErr) throw new Error(listErr.message);
    const existing = (listed?.users ?? []).find((u) => (u.email ?? "").toLowerCase() === data.email);
    let created = false;
    if (existing) {
      const { error } = await admin.auth.admin.updateUserById(existing.id, {
        password,
        email_confirm: true,
      });
      if (error) throw new Error(error.message);
    } else {
      const { error } = await admin.auth.admin.createUser({
        email: data.email,
        password,
        email_confirm: true,
      });
      if (error) throw new Error(error.message);
      created = true;
    }
    return { email: data.email, password, created };
  });
