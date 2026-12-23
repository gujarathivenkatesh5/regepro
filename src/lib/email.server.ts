// Self-hosted transactional & auth email service (replaces @lovable.dev/email-js).
// Supports SMTP (nodemailer) and optional Resend-compatible HTTP API.
// Logs every delivery attempt into public.email_logs and supports white-label sender overrides.
import { createHash } from "node:crypto";
import * as React from "react";
import { render } from "@react-email/render";
import nodemailer, { type Transporter } from "nodemailer";
import { SignupEmail } from "./email-templates/signup";
import { InviteEmail } from "./email-templates/invite";
import { MagicLinkEmail } from "./email-templates/magic-link";
import { RecoveryEmail } from "./email-templates/recovery";
import { EmailChangeEmail } from "./email-templates/email-change";
import { ReauthenticationEmail } from "./email-templates/reauthentication";
import { BRAND } from "./brand";

export type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
  fromName?: string;
  fromEmail?: string;
  template?: string;
  groupId?: string | null;
  createdBy?: string | null;
  logId?: string | null;
};

export type AuthEmailType =
  "signup" | "invite" | "magiclink" | "recovery" | "email_change" | "reauthentication";

export function activeEmailProvider(): "smtp" | "resend" | "none" {
  if (
    process.env["SMTP_HOST"]?.trim() &&
    (process.env["SMTP_FROM"]?.trim() || process.env["EMAIL_FROM"]?.trim())
  ) {
    return "smtp";
  }
  if (process.env["RESEND_API_KEY"]?.trim()) return "resend";
  return "none";
}

export function emailConfigured(): boolean {
  return activeEmailProvider() !== "none";
}

export function defaultFromAddress(): { name: string; email: string } {
  return {
    name: (process.env["SMTP_FROM_NAME"] || BRAND.sender.name).trim(),
    email: (process.env["SMTP_FROM"] || process.env["EMAIL_FROM"] || BRAND.sender.email).trim(),
  };
}

let cachedTransporterKey = "";
let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter {
  const host = (process.env["SMTP_HOST"] ?? "").trim();
  const port = Number(process.env["SMTP_PORT"] ?? 587);
  const secure = process.env["SMTP_SECURE"] === "true" || port === 465;
  const user = (process.env["SMTP_USER"] ?? "").trim();
  const pass = process.env["SMTP_PASS"] ?? "";
  const keyHash = createHash("sha256").update(`${host}|${port}|${secure}|${user}|${pass}`).digest("hex");
  if (cachedTransporter && cachedTransporterKey === keyHash) return cachedTransporter;
  cachedTransporter = nodemailer.createTransport({
    host,
    port,
    secure,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 25_000,
    ...(user ? { auth: { user, pass } } : {}),
  });
  cachedTransporterKey = keyHash;
  return cachedTransporter;
}

async function logEmailRow(row: {
  recipient: string;
  subject: string;
  template: string;
  provider: "smtp" | "resend" | "queue" | "none";
  status: "queued" | "sent" | "failed";
  message_id?: string | null;
  error?: string | null;
  group_id?: string | null;
  created_by?: string | null;
  sent_at?: string | null;
  log_id?: string | null;
}): Promise<string | null> {
  try {
    const { getPg, pgConfigured } = await import("./pg.server");
    if (!pgConfigured()) return null;
    const sql = getPg();
    if (row.log_id) {
      const updated = (await sql`
        UPDATE public.email_logs
        SET provider = ${row.provider},
            status = ${row.status},
            message_id = ${row.message_id ?? null},
            error = ${row.error ? row.error.slice(0, 500) : null},
            sent_at = ${row.sent_at ?? null}
        WHERE id = ${row.log_id}::uuid
        RETURNING id
      `) as unknown as Array<{ id: string }>;
      if (updated.length > 0) return updated[0]!.id;
    }
    const inserted = (await sql`
      INSERT INTO public.email_logs (recipient, subject, template, provider, status, message_id, error, group_id, created_by, sent_at)
      VALUES (
        ${row.recipient.slice(0, 255)},
        ${row.subject.slice(0, 300)},
        ${row.template.slice(0, 80)},
        ${row.provider},
        ${row.status},
        ${row.message_id ?? null},
        ${row.error ? row.error.slice(0, 500) : null},
        ${row.group_id ?? null},
        ${row.created_by ?? null},
        ${row.sent_at ?? null}
      )
      RETURNING id
    `) as unknown as Array<{ id: string }>;
    return inserted[0]?.id ?? null;
  } catch (err) {
    console.warn("[email] log write skipped:", err instanceof Error ? err.message : err);
    return null;
  }
}

export async function sendEmail(
  input: SendEmailInput,
): Promise<{ ok: boolean; messageId?: string; provider: string }> {
  const defaults = defaultFromAddress();
  const fromEmail = (input.fromEmail?.trim() || defaults.email).slice(0, 255);
  const fromName = (input.fromName?.trim() || defaults.name).slice(0, 120);
  const from = `${fromName} <${fromEmail}>`;
  const template = input.template ?? "custom";

  if (process.env["SMTP_HOST"]?.trim()) {
    try {
      const transporter = getTransporter();
      const info = await transporter.sendMail({
        from,
        to: input.to,
        subject: input.subject,
        html: input.html,
        ...(input.text ? { text: input.text } : {}),
        ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      });
      await logEmailRow({
        recipient: input.to,
        subject: input.subject,
        template,
        provider: "smtp",
        status: "sent",
        message_id: info.messageId ?? null,
        group_id: input.groupId ?? null,
        created_by: input.createdBy ?? null,
        sent_at: new Date().toISOString(),
        log_id: input.logId ?? null,
      });
      return { ok: true, messageId: info.messageId, provider: "smtp" };
    } catch (err) {
      await logEmailRow({
        recipient: input.to,
        subject: input.subject,
        template,
        provider: "smtp",
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
        group_id: input.groupId ?? null,
        created_by: input.createdBy ?? null,
        log_id: input.logId ?? null,
      });
      throw err;
    }
  }

  const resendKey = (process.env["RESEND_API_KEY"] ?? "").trim();
  if (resendKey) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${resendKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [input.to],
          subject: input.subject,
          html: input.html,
          ...(input.text ? { text: input.text } : {}),
          ...(input.replyTo ? { reply_to: input.replyTo } : {}),
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) {
        const msg = `Email delivery failed (${res.status}): ${(await res.text()).slice(0, 200)}`;
        throw new Error(msg);
      }
      const data = (await res.json()) as { id?: string };
      await logEmailRow({
        recipient: input.to,
        subject: input.subject,
        template,
        provider: "resend",
        status: "sent",
        message_id: data.id ?? null,
        group_id: input.groupId ?? null,
        created_by: input.createdBy ?? null,
        sent_at: new Date().toISOString(),
        log_id: input.logId ?? null,
      });
      return { ok: true, ...(data.id ? { messageId: data.id } : {}), provider: "resend" };
    } catch (err) {
      await logEmailRow({
        recipient: input.to,
        subject: input.subject,
        template,
        provider: "resend",
        status: "failed",
        error: err instanceof Error ? err.message : String(err),
        group_id: input.groupId ?? null,
        created_by: input.createdBy ?? null,
        log_id: input.logId ?? null,
      });
      throw err;
    }
  }

  const errMsg =
    "Email delivery is not configured. Set SMTP_HOST/SMTP_FROM or RESEND_API_KEY in .env.";
  await logEmailRow({
    recipient: input.to,
    subject: input.subject,
    template,
    provider: "none",
    status: "failed",
    error: errMsg,
    group_id: input.groupId ?? null,
    created_by: input.createdBy ?? null,
    log_id: input.logId ?? null,
  });
  throw new Error(errMsg);
}

/**
 * Enqueues email on BullMQ `rgp-notifications` queue when Redis is available;
 * falls back to direct send when running without Redis.
 */
export async function enqueueEmail(
  input: SendEmailInput,
): Promise<{ queued: boolean; jobId?: string; sent?: boolean }> {
  let queuedLogId: string | null = null;
  try {
    const { enqueueJob, QUEUE_NAMES } = await import("../worker/queues");
    // Pre-create the email log row so the worker updates this exact row instead of leaving a duplicate "queued" entry.
    queuedLogId = await logEmailRow({
      recipient: input.to,
      subject: input.subject,
      template: input.template ?? "custom",
      provider: "queue",
      status: "queued",
      group_id: input.groupId ?? null,
      created_by: input.createdBy ?? null,
    });
    const jobPayload = queuedLogId ? { ...input, logId: queuedLogId } : input;
    const jobId = await enqueueJob(
      QUEUE_NAMES.notifications,
      "email",
      jobPayload as unknown as Record<string, unknown>,
    );
    if (jobId) {
      if (queuedLogId) {
        await logEmailRow({
          recipient: input.to,
          subject: input.subject,
          template: input.template ?? "custom",
          provider: "queue",
          status: "queued",
          message_id: jobId,
          group_id: input.groupId ?? null,
          created_by: input.createdBy ?? null,
          log_id: queuedLogId,
        });
      }
      return { queued: true, jobId };
    }
  } catch (err) {
    console.warn(
      "[email] queue fallback to direct send:",
      err instanceof Error ? err.message : err,
    );
  }
  await sendEmail(queuedLogId ? { ...input, logId: queuedLogId } : input);
  return { queued: false, sent: true };
}

export type EmailDnsStatus = {
  domain: string;
  mxOk: boolean;
  mxRecords: string[];
  spfOk: boolean;
  spfRecord: string | null;
  dmarcOk: boolean;
  dmarcRecord: string | null;
  checkedAt: string;
};

/** Real DNS lookup for MX, SPF, and DMARC records on the configured sender domain. */
export async function checkEmailDns(domain: string): Promise<EmailDnsStatus> {
  const clean = domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "");
  const dns = await import("node:dns/promises");
  const result: EmailDnsStatus = {
    domain: clean,
    mxOk: false,
    mxRecords: [],
    spfOk: false,
    spfRecord: null,
    dmarcOk: false,
    dmarcRecord: null,
    checkedAt: new Date().toISOString(),
  };
  if (!clean) return result;
  try {
    const mx = await dns.resolveMx(clean);
    result.mxRecords = mx
      .sort((a, b) => a.priority - b.priority)
      .map((r) => `${r.exchange} (${r.priority})`);
    result.mxOk = mx.length > 0;
  } catch {
    result.mxOk = false;
  }
  try {
    const txt = await dns.resolveTxt(clean);
    const flat = txt.map((parts) => parts.join(""));
    const spf = flat.find((t) => t.toLowerCase().startsWith("v=spf1")) ?? null;
    result.spfRecord = spf;
    result.spfOk = Boolean(spf);
  } catch {
    result.spfOk = false;
  }
  try {
    const dmarcTxt = await dns.resolveTxt(`_dmarc.${clean}`);
    const flat = dmarcTxt.map((parts) => parts.join(""));
    const dmarc = flat.find((t) => t.toLowerCase().startsWith("v=dmarc1")) ?? null;
    result.dmarcRecord = dmarc;
    result.dmarcOk = Boolean(dmarc);
  } catch {
    result.dmarcOk = false;
  }
  return result;
}

export async function renderAuthEmail(
  type: AuthEmailType,
  data: {
    email: string;
    url?: string;
    new_email?: string;
    old_email?: string;
    token?: string;
    siteName?: string;
    siteUrl?: string;
  },
): Promise<{ subject: string; html: string; text: string }> {
  const siteUrl = (
    data.siteUrl ||
    process.env["APP_ORIGIN"] ||
    BRAND.website
  ).replace(/\/+$/, "");
  const verifyOrigin = (
    (/^https?:\/\//i.test(data.siteUrl ?? "") ? data.siteUrl : "") ||
    process.env["APP_ORIGIN"] ||
    BRAND.website
  ).replace(/\/+$/, "");
  const siteName = data.siteName || BRAND.name;
  const tokenProp = data.token ? { token: data.token } : {};
  switch (type) {
    case "signup": {
      const url = data.url ?? siteUrl;
      const verifyUrl = `${verifyOrigin}/auth?mode=verify&type=signup`;
      return {
        subject: `Confirm your email — ${siteName}`,
        text: `Confirm your email for ${siteName}: ${url}${data.token ? `\nOr enter code ${data.token} at ${verifyUrl}` : ""}`,
        html: await render(
          React.createElement(SignupEmail, {
            siteName,
            siteUrl,
            recipient: data.email,
            confirmationUrl: url,
            verifyUrl,
            ...tokenProp,
          }),
        ),
      };
    }
    case "invite": {
      const url = data.url ?? siteUrl;
      const verifyUrl = `${verifyOrigin}/auth?mode=verify&type=invite`;
      return {
        subject: `You've been invited to ${siteName}`,
        text: `You've been invited to join ${siteName}: ${url}${data.token ? `\nOr enter code ${data.token} at ${verifyUrl}` : ""}`,
        html: await render(
          React.createElement(InviteEmail, {
            siteName,
            siteUrl,
            confirmationUrl: url,
            verifyUrl,
            ...tokenProp,
          }),
        ),
      };
    }
    case "magiclink": {
      const url = data.url ?? siteUrl;
      const verifyUrl = `${verifyOrigin}/auth?mode=verify&type=email`;
      return {
        subject: data.token
          ? `Your ${siteName} sign-in code: ${data.token}`
          : `Your sign-in link — ${siteName}`,
        text: `Sign in to ${siteName}: ${url}${data.token ? `\nOr enter code ${data.token} at ${verifyUrl}` : ""}`,
        html: await render(
          React.createElement(MagicLinkEmail, {
            siteName,
            confirmationUrl: url,
            verifyUrl,
            ...tokenProp,
          }),
        ),
      };
    }
    case "recovery": {
      const url = data.url ?? siteUrl;
      const verifyUrl = `${verifyOrigin}/reset-password`;
      return {
        subject: `Reset your ${siteName} password`,
        text: `Reset your ${siteName} password: ${url}${data.token ? `\nOr enter code ${data.token} at ${verifyUrl}` : ""}`,
        html: await render(
          React.createElement(RecoveryEmail, {
            siteName,
            confirmationUrl: url,
            verifyUrl,
            ...tokenProp,
          }),
        ),
      };
    }
    case "email_change": {
      const url = data.url ?? siteUrl;
      const verifyUrl = `${verifyOrigin}/auth?mode=verify&type=email_change`;
      return {
        subject: `Confirm your new email — ${siteName}`,
        text: `Confirm changing your ${siteName} email from ${data.old_email ?? ""} to ${data.new_email ?? ""}: ${url}${data.token ? `\nOr enter code ${data.token} at ${verifyUrl}` : ""}`,
        html: await render(
          React.createElement(EmailChangeEmail, {
            siteName,
            oldEmail: data.old_email ?? "",
            email: data.email,
            newEmail: data.new_email ?? "",
            confirmationUrl: url,
            verifyUrl,
            ...tokenProp,
          }),
        ),
      };
    }
    case "reauthentication":
      return {
        subject: `Your ${siteName} verification code`,
        text: `Your ${siteName} verification code is: ${data.token ?? ""}`,
        html: await render(
          React.createElement(ReauthenticationEmail, {
            token: data.token ?? "",
          }),
        ),
      };
  }
}

export type GoTrueTemplateSlug =
  | "confirmation"
  | "signup"
  | "invite"
  | "magic_link"
  | "magiclink"
  | "recovery"
  | "email_change"
  | "reauthentication";

const GOTRUE_SLUG_TO_AUTH_TYPE: Record<GoTrueTemplateSlug, AuthEmailType> = {
  confirmation: "signup",
  signup: "signup",
  invite: "invite",
  magic_link: "magiclink",
  magiclink: "magiclink",
  recovery: "recovery",
  email_change: "email_change",
  reauthentication: "reauthentication",
};

/**
 * Renders an auth email template containing GoTrue Go-template placeholders
 * ({{ .ConfirmationURL }}, {{ .Token }}, {{ .Email }}, {{ .NewEmail }}, {{ .SiteURL }})
 * so self-hosted GoTrue (GOTRUE_MAILER_TEMPLATES_*) serves the exact same branded UI.
 */
export async function renderGoTrueTemplate(
  slug: string,
): Promise<{ subject: string; html: string } | null> {
  const normalized = slug.trim().toLowerCase().replace(/\.html$/, "") as GoTrueTemplateSlug;
  const authType = GOTRUE_SLUG_TO_AUTH_TYPE[normalized];
  if (!authType) return null;
  const rendered = await renderAuthEmail(authType, {
    email: "{{ .Email }}",
    old_email: "{{ .Email }}",
    new_email: "{{ .NewEmail }}",
    url: "{{ .ConfirmationURL }}",
    token: "{{ .Token }}",
    siteName: BRAND.name,
    siteUrl: "{{ .SiteURL }}",
  });
  return rendered;
}
