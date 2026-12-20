// Master Admin Email & Domain Center server functions.
// Never exposes SMTP passwords or API keys; performs real DNS SPF/DMARC/MX lookups and test deliveries.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

async function requireAdminPerm(supabase: SupabaseClient<Database>) {
  const { data } = await supabase.rpc("has_platform_permission", { _perm: "activity.view" });
  if (!data) throw new Error("Missing admin permission for Email & Domain Center.");
}

export const emailCenterStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({ checkDns: z.boolean().optional(), domain: z.string().max(253).optional() })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await requireAdminPerm(context.supabase);
    const { activeEmailProvider, checkEmailDns, defaultFromAddress, emailConfigured } =
      await import("./email.server");
    const from = defaultFromAddress();
    const senderDomain = (
      data.domain?.trim() ||
      from.email.split("@")[1] ||
      "reviewgeniepro.app"
    ).toLowerCase();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const logsRes = await supabaseAdmin
      .from("email_logs" as never)
      .select(
        "id, recipient, subject, template, provider, status, message_id, error, created_at, sent_at",
      )
      .order("created_at", { ascending: false })
      .limit(50);

    const logs = ((logsRes.error ? [] : logsRes.data) ?? []) as Array<{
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
    return {
      configured: emailConfigured(),
      provider: activeEmailProvider(),
      from,
      senderDomain,
      smtpHost: (process.env["SMTP_HOST"] ?? "").trim() ? "Configured" : "",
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
    await requireAdminPerm(context.supabase);
    const { enqueueEmail, sendEmail } = await import("./email.server");
    const payload = {
      to: data.to,
      subject: "ReviewGeniePro — Email Delivery Test",
      text: "This is a live test email from your self-hosted ReviewGeniePro Email & Domain Center.",
      html: `<div style="font-family:Inter,Arial,sans-serif;padding:24px;background:#f8fafc;color:#0f172a">
        <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;padding:24px">
          <h2 style="margin:0 0 8px">ReviewGeniePro Email Test</h2>
          <p style="margin:0 0 12px;color:#475569">Your self-hosted email transport is working properly.</p>
          <p style="margin:0;font-size:12px;color:#64748b">Sent at ${new Date().toISOString()}</p>
        </div>
      </div>`,
      template: "admin_test",
      createdBy: context.userId,
    };
    if (data.useQueue) {
      const r = await enqueueEmail(payload);
      return {
        ok: true,
        mode: r.queued ? "queued" : "direct",
        ...(r.jobId ? { jobId: r.jobId } : {}),
      };
    }
    const r = await sendEmail(payload);
    return {
      ok: true,
      mode: "direct",
      provider: r.provider,
      ...(r.messageId ? { messageId: r.messageId } : {}),
    };
  });
