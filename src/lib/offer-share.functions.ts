// Authenticated server function for Master Admin / authorized Growth & Payments admins
// to email a generated voucher, coupon, or gift card directly using existing SMTP/Resend failover.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { buildOfferShareLink, buildOfferShareMessage, offerKindLabel } from "./offer-share";
import { invitationOrigin } from "./public-origin";

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export const sendOfferShareEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        toEmail: z.string().trim().email("Enter a valid recipient email").max(255),
        recipientName: z.string().trim().max(120).optional(),
        code: z.string().trim().min(2).max(40),
        title: z.string().trim().max(120).optional(),
        valueLabel: z.string().trim().min(1).max(120),
        kind: z.enum(["coupon", "voucher", "gift"]).default("voucher"),
        expiresAt: z.string().nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const rpc = (
      context.supabase as {
        rpc: (f: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown }>;
      }
    ).rpc.bind(context.supabase);
    const [isAdmin, canGrowth, canPay] = await Promise.all([
      rpc("has_role", { _user_id: context.userId, _role: "admin" }),
      rpc("has_platform_permission", { _perm: "growth.manage" }),
      rpc("has_platform_permission", { _perm: "payments.manage" }),
    ]);
    if (!isAdmin.data && !canGrowth.data && !canPay.data) {
      throw new Error("Missing permission to share vouchers or coupons.");
    }
    const origin = invitationOrigin();
    const code = data.code.toUpperCase();
    const kindText = offerKindLabel(data.kind);
    const link = buildOfferShareLink(origin, code);
    const details = {
      code,
      valueLabel: data.valueLabel,
      kind: data.kind,
      ...(data.title ? { title: data.title } : {}),
      ...(data.expiresAt ? { expiresAt: data.expiresAt } : {}),
      ...(data.recipientName ? { recipientName: data.recipientName } : {}),
    };
    const text = buildOfferShareMessage(details, link);
    const subject = `Your ReviewGeniePro ${kindText}: ${data.valueLabel} (${code})`;
    const expiryHtml = data.expiresAt
      ? `<p style="margin:12px 0 0;font-size:13px;color:#64748b;">Valid until ${escHtml(new Date(data.expiresAt).toLocaleDateString("en-IN", { dateStyle: "medium" }))}</p>`
      : "";
    const html = `
      <div style="font-family:Inter,Arial,sans-serif;max-width:560px;margin:0 auto;padding:24px;background:#f8fafc;color:#0f172a;">
        <div style="background:#0f172a;color:#f8fafc;border-radius:16px;padding:28px;text-align:center;">
          <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#93c5fd;">ReviewGeniePro ${escHtml(kindText)}</div>
          ${data.title ? `<div style="margin-top:8px;font-size:16px;color:#cbd5e1;">${escHtml(data.title)}</div>` : ""}
          <div style="margin-top:12px;font-size:32px;font-weight:800;color:#ffffff;">${escHtml(data.valueLabel)}</div>
          <div style="margin:18px auto 0;display:inline-block;padding:10px 20px;border:1px dashed #60a5fa;border-radius:10px;font-family:monospace;font-size:20px;font-weight:700;letter-spacing:2px;color:#bfdbfe;">${escHtml(code)}</div>
          ${expiryHtml}
        </div>
        <div style="padding:20px 4px;font-size:14px;line-height:1.6;">
          <p style="margin:0 0 12px;">${escHtml(data.recipientName ? `Hi ${data.recipientName},` : "Hi,")}</p>
          <p style="margin:0 0 16px;">Use code <strong>${escHtml(code)}</strong> when registering your business (works right alongside your free trial) or on your Plan &amp; billing page. Discounts are deducted before Razorpay checkout.</p>
          <p style="margin:20px 0;"><a href="${escHtml(link)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px;">Claim ${escHtml(kindText)} Now</a></p>
          <p style="margin:0;font-size:12px;color:#64748b;">Link: ${escHtml(link)}</p>
        </div>
      </div>
    `;
    const { sendEmail } = await import("./email.server");
    const result = await sendEmail({
      to: data.toEmail,
      subject,
      html,
      text,
      template: "offer_share",
      createdBy: context.userId,
    });
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("audit_logs").insert({
      actor_id: context.userId,
      action: "offer.shared_email",
      details: { kind: data.kind, code, to: data.toEmail, provider: result.provider },
    });
    return { ok: true, provider: result.provider };
  });
