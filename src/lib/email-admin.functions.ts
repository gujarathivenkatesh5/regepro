// Master Admin Email & Domain Center server functions.
// Never exposes SMTP passwords or API keys; performs real DNS SPF/DMARC/MX lookups and test deliveries.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

async function requireAdminPerm(supabase: SupabaseClient<Database>, userId: string) {
  const [isMaster, hasPerm] = await Promise.all([
    supabase.rpc("has_role", { _user_id: userId, _role: "admin" }),
    supabase.rpc("has_platform_permission", { _perm: "activity.view" }),
  ]);
  if (isMaster.data !== true && hasPerm.data !== true) {
    throw new Error("Missing admin permission for Email & Domain Center.");
  }
}

export const emailCenterStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ checkDns: z.boolean().optional(), domain: z.string().max(253).optional() })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await requireAdminPerm(context.supabase, context.userId);
    const {
      activeEmailProvider,
      checkEmailDns,
      configuredEmailProviders,
      defaultFromAddress,
      emailConfigured,
      fallbackEmailProvider,
      resendConfigured,
      smtpConfigured,
    } = await import("./email.server");
    const { redisConfigured } = await import("./redis.server");
    const from = defaultFromAddress();
    const senderDomain = (
      data.domain?.trim() ||
      from.email.split("@")[1] ||
      "reviewgeniepro.in"
    ).toLowerCase();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const logsRes = await supabaseAdmin
      .from("email_logs" as never)
      .select(
        "id, recipient, subject, template, provider, status, message_id, error, created_at, sent_at",
      )
      .order("created_at", { ascending: false })
      .limit(50);

    if (logsRes.error) {
      throw new Error(`Could not load email logs: ${logsRes.error.message}`);
    }
    const logs = (logsRes.data ?? []) as Array<{
      id: string;
      recipient: string;
      subject: string;
      template: string;
      provider: string;
      status: string;
      message_id: string | null;
      error: string | null;
      created_at: string;
      sent_at: string | null;
    }>;

    const dns = data.checkDns ? await checkEmailDns(senderDomain) : null;
    const smtpHostSet = Boolean((process.env["SMTP_HOST"] ?? "").trim());
    const smtpFromSet = Boolean(
      (process.env["SMTP_FROM"] || process.env["EMAIL_FROM"] || "").trim(),
    );
    return {
      configured: emailConfigured(),
      provider: activeEmailProvider(),
      fallbackProvider: fallbackEmailProvider(),
      providers: {
        ordered: configuredEmailProviders(),
        smtp: smtpConfigured(),
        resend: resendConfigured(),
        missingSmtpFrom: smtpHostSet && !smtpFromSet,
        queueConfigured: redisConfigured(),
      },
      from,
      senderDomain,
      smtpHost: smtpHostSet ? "Configured" : "",
      dns,
      stats: {
        total: logs.length,
        sent: logs.filter((l) => l.status === "sent").length,
        queued: logs.filter((l) => l.status === "queued").length,
        failed: logs.filter((l) => l.status === "failed").length,
      },
      logs,
    };
  });

export const sendAdminTestEmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        to: z.string().trim().email("Enter a valid recipient email").max(255),
        useQueue: z.boolean().default(false),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAdminPerm(context.supabase, context.userId);
    const { enqueueEmail, sendEmail } = await import("./email.server");
    const { renderBrandedEmailHtml } = await import("./email-layout");
    const { BRAND } = await import("./brand");
    const sentAt = new Date().toISOString();
    const payload = {
      to: data.to,
      subject: `${BRAND.name} — Email Delivery Test`,
      text: `This is a live test email from your ${BRAND.name} Email & Domain Center. Sent at ${sentAt}.`,
      html: renderBrandedEmailHtml({
        badge: "System Test",
        heading: "Email delivery is working",
        previewText: `Live test email from ${BRAND.name}`,
        body: `This is a live test email sent from your ${BRAND.name} Email & Domain Center.\n\nIf you can read this message, your SMTP or Resend transport is properly configured and delivering emails.`,
        meta: `Sent at ${sentAt} · Mode: ${data.useQueue ? "BullMQ worker queue" : "Direct send"}`,
      }),
      template: "admin_test",
      createdBy: context.userId,
    };
    if (data.useQueue) {
      const r = await enqueueEmail(payload);
      return {
        ok: true,
        mode: r.queued ? "queued" : "direct",
        ...(r.jobId ? { jobId: r.jobId } : {}),
        ...(r.provider ? { provider: r.provider } : {}),
        fallbackUsed: Boolean(r.fallbackUsed),
        ...(r.primaryError ? { primaryError: r.primaryError } : {}),
      };
    }
    const r = await sendEmail(payload);
    return {
      ok: true,
      mode: "direct",
      provider: r.provider,
      fallbackUsed: r.fallbackUsed,
      ...(r.primaryError ? { primaryError: r.primaryError } : {}),
      ...(r.messageId ? { messageId: r.messageId } : {}),
    };
  });

export const previewAuthEmailTemplate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        type: z.enum([
          "recovery",
          "signup",
          "magiclink",
          "invite",
          "email_change",
          "reauthentication",
        ]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await requireAdminPerm(context.supabase, context.userId);
    const { renderAuthEmail } = await import("./email.server");
    const { BRAND } = await import("./brand");
    const origin = (process.env["APP_ORIGIN"] || BRAND.website).replace(/\/+$/, "");
    const rendered = await renderAuthEmail(data.type, {
      email: "customer@example.com",
      old_email: "old@example.com",
      new_email: "new@example.com",
      url: `${origin}/reset-password`,
      token: "482916",
      siteName: BRAND.name,
      siteUrl: origin,
    });
    return { type: data.type, subject: rendered.subject, html: rendered.html };
  });
