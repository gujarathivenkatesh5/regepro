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
  loyaltyLogId?: string | null;
};

export type AuthEmailType =
  "signup" | "invite" | "magiclink" | "recovery" | "email_change" | "reauthentication";

export type EmailProvider = "smtp" | "resend";

export type SendEmailResult = {
  ok: true;
  messageId?: string;
  provider: EmailProvider;
  fallbackUsed: boolean;
  primaryError?: string;
};

export function smtpConfigured(): boolean {
  return Boolean(
    process.env["SMTP_HOST"]?.trim() &&
      (process.env["SMTP_FROM"]?.trim() || process.env["EMAIL_FROM"]?.trim()),
  );
}

export function resendConfigured(): boolean {
  return Boolean(process.env["RESEND_API_KEY"]?.trim());
}

/** Ordered list of configured delivery providers (primary first, fallback second). */
export function configuredEmailProviders(): EmailProvider[] {
  const smtp = smtpConfigured();
  const resend = resendConfigured();
  const rawOrder = (process.env["EMAIL_PROVIDER_ORDER"] ?? "smtp,resend")
    .split(",")
    .map((p) => p.trim().toLowerCase());
  const order: EmailProvider[] = [];
  for (const p of rawOrder) {
    if ((p === "smtp" || p === "resend") && !order.includes(p)) order.push(p);
  }
  if (!order.includes("smtp")) order.push("smtp");
  if (!order.includes("resend")) order.push("resend");
  return order.filter((p) => (p === "smtp" ? smtp : resend));
}

export function activeEmailProvider(): EmailProvider | "none" {
  return configuredEmailProviders()[0] ?? "none";
}

export function fallbackEmailProvider(): EmailProvider | "none" {
  return configuredEmailProviders()[1] ?? "none";
}

export function emailConfigured(): boolean {
  return configuredEmailProviders().length > 0;
}

export function defaultFromAddress(): { name: string; email: string } {
  return {
    name: (process.env["SMTP_FROM_NAME"] || BRAND.sender.name).trim(),
    email: (process.env["SMTP_FROM"] || process.env["EMAIL_FROM"] || BRAND.sender.email).trim(),
  };
}

let cachedTransporterKey = "";
let cachedTransporter: Transporter | null = null;

function resetTransporter() {
  cachedTransporter = null;
  cachedTransporterKey = "";
}

function getTransporter(): Transporter {
  const host = (process.env["SMTP_HOST"] ?? "").trim();
  const port = Number(process.env["SMTP_PORT"] ?? 587);
  const secure = process.env["SMTP_SECURE"] === "true" || port === 465;
  const user = (process.env["SMTP_USER"] ?? "").trim();
  const pass = process.env["SMTP_PASS"] ?? "";
  const rejectUnauthorized = process.env["SMTP_TLS_REJECT_UNAUTHORIZED"] !== "false";
  const keyHash = createHash("sha256")
    .update(`${host}|${port}|${secure}|${user}|${pass}|${rejectUnauthorized}`)
    .digest("hex");
  if (cachedTransporter && cachedTransporterKey === keyHash) return cachedTransporter;
  cachedTransporter = nodemailer.createTransport({
    host,
    port,
    secure,
    tls: { rejectUnauthorized },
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
  only_if_queued?: boolean;
}): Promise<string | null> {
  try {
    const { getPg, pgConfigured } = await import("./pg.server");
    if (!pgConfigured()) return null;
    const sql = getPg();
    if (row.log_id) {
      const updated = (
        row.only_if_queued
          ? await sql`
              UPDATE public.email_logs
              SET provider = ${row.provider},
                  status = ${row.status},
                  message_id = ${row.message_id ?? null},
                  error = ${row.error ? row.error.slice(0, 500) : null},
                  sent_at = ${row.sent_at ?? null}
              WHERE id = ${row.log_id}::uuid AND status = 'queued'
              RETURNING id
            `
          : await sql`
              UPDATE public.email_logs
              SET provider = ${row.provider},
                  status = ${row.status},
                  message_id = ${row.message_id ?? null},
                  error = ${row.error ? row.error.slice(0, 500) : null},
                  sent_at = ${row.sent_at ?? null}
              WHERE id = ${row.log_id}::uuid
              RETURNING id
            `
      ) as unknown as Array<{ id: string }>;
      if (updated.length > 0 || row.only_if_queued) return updated[0]?.id ?? row.log_id;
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
    console.error("[email] log write failed:", err instanceof Error ? err.message : err);
    return null;
  }
}

async function sendViaSmtp(
  input: SendEmailInput,
  from: string,
): Promise<{ messageId?: string }> {
  const transporter = getTransporter();
  try {
    const info = await transporter.sendMail({
      from,
      to: input.to,
      subject: input.subject,
      html: input.html,
      ...(input.text ? { text: input.text } : {}),
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    });
    return info.messageId ? { messageId: info.messageId } : {};
  } catch (err) {
    // Discard cached socket/auth pool on error so the next send reconnects cleanly.
    resetTransporter();
    throw err;
  }
}

async function sendViaResend(
  input: SendEmailInput,
  fromName: string,
  defaultServerFromEmail: string,
): Promise<{ messageId?: string }> {
  const resendKey = (process.env["RESEND_API_KEY"] ?? "").trim();
  const explicitResendFrom = (process.env["RESEND_FROM"] ?? "").trim();
  const resendFromEmail = (explicitResendFrom || defaultServerFromEmail).slice(0, 255);
  const requestedFrom = input.fromEmail?.trim();
  if (requestedFrom) {
    const requestedDomain = requestedFrom.split("@")[1]?.toLowerCase() ?? "";
    const activeDomain = resendFromEmail.split("@")[1]?.toLowerCase() ?? "";
    if (!requestedDomain || requestedDomain !== activeDomain) {
      console.warn(
        `[email] Resend sending from configured sender ${resendFromEmail} instead of unverified input.fromEmail (${requestedFrom}).`,
      );
    }
  }
  const from = `${fromName} <${resendFromEmail}>`;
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
    const msg = `Resend delivery failed (${res.status}): ${(await res.text()).slice(0, 200)}`;
    throw new Error(msg);
  }
  const data = (await res.json()) as { id?: string };
  return data.id ? { messageId: data.id } : {};
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const defaults = defaultFromAddress();
  const fromEmail = (input.fromEmail?.trim() || defaults.email).slice(0, 255);
  const fromName = (input.fromName?.trim() || defaults.name).slice(0, 120);
  const smtpFrom = `${fromName} <${fromEmail}>`;
  const template = input.template ?? "custom";
  const providers = configuredEmailProviders();

  if (providers.length === 0) {
    const errMsg = process.env["SMTP_HOST"]?.trim()
      ? "Email delivery is incomplete: SMTP_HOST is set without SMTP_FROM/EMAIL_FROM (or configure RESEND_API_KEY)."
      : "Email delivery is not configured. Set SMTP_HOST + SMTP_FROM or RESEND_API_KEY in .env.";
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

  const failures: Array<{ provider: EmailProvider; message: string }> = [];
  for (let i = 0; i < providers.length; i++) {
    const provider = providers[i]!;
    const hasNext = i < providers.length - 1;
    try {
      const sent =
        provider === "smtp"
          ? await sendViaSmtp(input, smtpFrom)
          : await sendViaResend(input, fromName, defaults.email);
      await logEmailRow({
        recipient: input.to,
        subject: input.subject,
        template,
        provider,
        status: "sent",
        message_id: sent.messageId ?? null,
        error: failures.length > 0 ? `Delivered via fallback after ${failures[0]!.provider} failed: ${failures[0]!.message}` : null,
        group_id: input.groupId ?? null,
        created_by: input.createdBy ?? null,
        sent_at: new Date().toISOString(),
        log_id: input.logId ?? null,
      });
      return {
        ok: true,
        ...(sent.messageId ? { messageId: sent.messageId } : {}),
        provider,
        fallbackUsed: failures.length > 0,
        ...(failures.length > 0 ? { primaryError: `${failures[0]!.provider}: ${failures[0]!.message}` } : {}),
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failures.push({ provider, message });
      if (hasNext) {
        console.warn(`[email] ${provider} failed, trying fallback ${providers[i + 1]}:`, message);
        // Log the primary failure separately so input.logId stays available for the fallback attempt.
        await logEmailRow({
          recipient: input.to,
          subject: input.subject,
          template,
          provider,
          status: "failed",
          error: `Fallback triggered (${providers[i + 1]}): ${message}`,
          group_id: input.groupId ?? null,
          created_by: input.createdBy ?? null,
        });
      }
    }
  }

  const combined = failures.map((f) => `${f.provider}: ${f.message}`).join(" | ");
  const lastProvider = failures[failures.length - 1]?.provider ?? "none";
  await logEmailRow({
    recipient: input.to,
    subject: input.subject,
    template,
    provider: lastProvider,
    status: "failed",
    error: combined,
    group_id: input.groupId ?? null,
    created_by: input.createdBy ?? null,
    log_id: input.logId ?? null,
  });
  throw new Error(failures.length > 1 ? `All email providers failed (${combined})` : failures[0]!.message);
}

/**
 * Enqueues email on BullMQ `rgp-notifications` queue when Redis is available;
 * falls back to direct send (with SMTP -> Resend failover) when running without Redis.
 */
export async function enqueueEmail(
  input: SendEmailInput,
): Promise<{
  queued: boolean;
  jobId?: string;
  sent?: boolean;
  provider?: EmailProvider;
  fallbackUsed?: boolean;
  primaryError?: string;
}> {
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
        // Guard with status = 'queued' so a fast worker finishing before this update is never overwritten.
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
          only_if_queued: true,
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
  const result = await sendEmail(queuedLogId ? { ...input, logId: queuedLogId } : input);
  return {
    queued: false,
    sent: true,
    provider: result.provider,
    fallbackUsed: result.fallbackUsed,
    ...(result.primaryError ? { primaryError: result.primaryError } : {}),
  };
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
