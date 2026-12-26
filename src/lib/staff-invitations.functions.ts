// Server function to email a pending staff invitation link via ReviewGeniePro SMTP/Resend.
// Checks staff.manage permission (branch-scoped) and logs delivery in public.email_logs + audit_logs.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { isMasterAdmin } from "./admin-perms.server";
import { BUSINESS_ID_RE } from "./business-id";
import { BRAND } from "./brand";

export const sendStaffInvitationEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        invitationId: z.string().uuid(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: inv, error: invErr } = await supabaseAdmin
      .from("staff_invitations")
      .select("id, business_id, branch_id, role_id, full_name, email, job_title, token, status, expires_at")
      .eq("id", data.invitationId)
      .eq("business_id", data.businessId)
      .maybeSingle();
    if (invErr || !inv) throw new Error("Invitation not found.");

    const master = await isMasterAdmin(context);
    if (!master) {
      const { data: allowed } = await context.supabase.rpc("has_business_permission", {
        _business_id: inv.business_id,
        _permission: "staff.manage",
        ...(inv.branch_id ? { _branch_id: inv.branch_id } : {}),
      });
      if (!allowed) throw new Error("You don't have permission to send staff invitations.");
    }
    if (inv.status !== "pending") throw new Error("Only pending invitations can be emailed.");
    if (Date.parse(inv.expires_at) < Date.now()) {
      throw new Error("This invitation has expired. Create a new invitation instead.");
    }

    const email = inv.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("This invitation doesn't have a valid email address.");
    }

    const [{ data: biz }, { data: role }] = await Promise.all([
      supabaseAdmin.from("businesses").select("name").eq("id", inv.business_id).maybeSingle(),
      inv.role_id
        ? supabaseAdmin.from("business_roles").select("name").eq("id", inv.role_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const businessName = biz?.name?.trim() || BRAND.name;
    const roleLabel = role?.name?.trim() || inv.job_title?.trim() || "team member";
    const origin = (process.env["APP_ORIGIN"] || BRAND.website).replace(/\/+$/, "");
    const inviteUrl = `${origin}/invite/${inv.token}`;
    const expiresLabel = new Date(inv.expires_at).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });

    const { emailConfigured, sendEmail } = await import("./email.server");
    if (!emailConfigured()) {
      throw new Error("Email sending is not configured on the server. Copy the invite link instead.");
    }

    const { renderBrandedEmailHtml } = await import("./email-layout");
    const subject = `You're invited to join ${businessName} on ${BRAND.name}`;
    const body =
      `Hi ${inv.full_name},\n\n` +
      `You have been invited to join ${businessName} as ${roleLabel}.\n\n` +
      `Click the button below to sign in or create your account using ${email} and accept your invitation.\n\n` +
      `If the button doesn't open, copy this link into your browser:\n${inviteUrl}\n\n` +
      `This invitation expires on ${expiresLabel}.`;

    const res = await sendEmail({
      to: email,
      subject,
      text: body,
      html: renderBrandedEmailHtml({
        badge: "Team Invitation",
        heading: `Join ${businessName}`,
        previewText: `${businessName} invited you to join as ${roleLabel}`,
        body,
        cta: { label: "Accept Invitation", url: inviteUrl },
        meta: `Invited email: ${email} · Expires ${expiresLabel}`,
      }),
      template: "staff_invitation",
      createdBy: context.userId,
    });

    await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: inv.business_id,
      action: "staff.invitation_emailed",
      details: { invitation_id: inv.id, email, provider: res.provider, fallback_used: res.fallbackUsed },
    });

    return { ok: true, email, provider: res.provider, fallbackUsed: res.fallbackUsed, inviteUrl };
  });
