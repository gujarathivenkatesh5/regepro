// Server-side Email, SMS & WhatsApp OTP Login for ReviewGeniePro.
// Uses hashed single-use challenges in public.auth_otp_challenges (never plaintext),
// then exchanges a GoTrue magiclink token server-side for a real Supabase session.
import crypto from "node:crypto";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  cleanOtpCode,
  isEmailIdentifier,
  isMobileLoginEmail,
  isValidOtpCode,
  normalizeMobile,
  tempPasswordExpired,
} from "./account-rules";
import { BRAND } from "./brand";
import { emailConfigured, sendEmail } from "./email.server";
import { renderBrandedEmailHtml } from "./email-layout";
import { smsConfigured, sendSmsMessage, sendWhatsappMessage, whatsappConfigured } from "./messaging.server";
import { findExistingAuthUser, resolveLoginByMobile } from "./mobile-auth.server";
import { createPublicClient } from "./public-client.server";

export type OtpChannel = "email" | "sms" | "whatsapp";

function otpHmacSecret(): string {
  const s =
    process.env["OTP_SECRET"] ||
    process.env["AI_KEYS_SECRET"] ||
    process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!s) throw new Error("OTP signing secret is not configured on the server.");
  return s;
}

function hashValue(value: string): string {
  return crypto.createHmac("sha256", otpHmacSecret()).update(value).digest("hex");
}

function generateSixDigitOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

function decodeJwtSessionId(accessToken: string): string | null {
  try {
    const parts = accessToken.split(".");
    if (parts.length < 2 || !parts[1]) return null;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as {
      session_id?: unknown;
    };
    return typeof payload.session_id === "string" && payload.session_id.trim()
      ? payload.session_id.trim()
      : null;
  } catch {
    return null;
  }
}

function normalizeIdentifier(raw: string): { kind: "email" | "mobile"; key: string } {
  const trimmed = raw.trim();
  if (isEmailIdentifier(trimmed)) {
    return { kind: "email", key: trimmed.toLowerCase() };
  }
  const digits = normalizeMobile(trimmed);
  if (digits.length < 10 || digits.length > 15) {
    throw new Error("Enter a valid email address or mobile number (with country code if outside India).");
  }
  return { kind: "mobile", key: digits };
}

function maskEmail(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  if (!domain) return email;
  const shown = local.length <= 2 ? `${local[0] ?? "*"}*` : `${local.slice(0, 2)}***`;
  return `${shown}@${domain}`;
}

function maskMobile(digits: string): string {
  const tail = digits.slice(-4);
  return `+${"*".repeat(Math.max(0, digits.length - 4))}${tail}`;
}

function extractMobileForUser(
  rawInput: string,
  meta: Record<string, unknown> | null | undefined,
): string {
  if (!isEmailIdentifier(rawInput)) return normalizeMobile(rawInput);
  const metaMobile = typeof meta?.["wallet_mobile"] === "string" ? meta["wallet_mobile"] : "";
  return metaMobile ? normalizeMobile(metaMobile) : "";
}

export const otpChannelAvailability = createServerFn({ method: "GET" })
  .handler(async (): Promise<{ email: boolean; sms: boolean; whatsapp: boolean }> => ({
    email: emailConfigured(),
    sms: smsConfigured(),
    whatsapp: whatsappConfigured(),
  }));

export const requestLoginOtp = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        identifier: z.string().trim().min(4).max(255),
        channel: z.enum(["email", "sms", "whatsapp"]).default("email"),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const parsed = normalizeIdentifier(data.identifier);
    const channel: OtpChannel = data.channel;

    // Honest provider availability checks before generating/consuming a challenge (no internal env var names leaked)
    if (channel === "email" && !emailConfigured()) {
      throw new Error("Email OTP is temporarily unavailable. Please sign in with your password.");
    }
    if (channel === "sms" && !smsConfigured()) {
      throw new Error("SMS OTP is temporarily unavailable. Please choose another sign-in method.");
    }
    if (channel === "whatsapp" && !whatsappConfigured()) {
      throw new Error("WhatsApp OTP is temporarily unavailable. Please choose another sign-in method.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { getRequestIP } = await import("@tanstack/react-start/server");
    const rpc = (supabaseAdmin as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc.bind(supabaseAdmin);
    const ip = getRequestIP({ xForwardedFor: true }) ?? "unknown";
    const ipHash = hashValue(`ip:${ip}`);
    const identHash = hashValue(`id:${parsed.kind}:${parsed.key}`);

    // Resolve existing account (supports real emails, owner_accounts, staff_members, and mobile-only wallet accounts)
    let userId: string | null = null;
    let loginEmail = "";
    let deliveryMobile = parsed.kind === "mobile" ? parsed.key : "";

    if (parsed.kind === "email") {
      const hit = await findExistingAuthUser(supabaseAdmin, parsed.key);
      if (hit) {
        userId = hit.id;
        loginEmail = hit.email;
        const userRes = await supabaseAdmin.auth.admin.getUserById(hit.id);
        deliveryMobile = extractMobileForUser(parsed.key, userRes.data.user?.user_metadata);
      }
    } else {
      const resolved = await resolveLoginByMobile(supabaseAdmin, parsed.key);
      if (resolved?.userId) {
        userId = resolved.userId;
        loginEmail = resolved.email;
      }
    }

    // Never leak whether a mobile identifier maps to an account or reveal an unentered email/mobile.
    const maskedTarget =
      channel === "email"
        ? parsed.kind === "email"
          ? maskEmail(parsed.key)
          : "your linked email address"
        : parsed.kind === "mobile"
          ? maskMobile(parsed.key)
          : "your linked mobile number";

    // Rate-limit even when the account doesn't exist so attackers cannot enumerate or spam
    const otp = generateSixDigitOtp();
    const codeHash = hashValue(`otp:${identHash}:${otp}`);
    const issueRes = await rpc("issue_auth_otp", {
      _identifier_hash: identHash,
      _channel: channel,
      _user_id: userId,
      _login_email: loginEmail,
      _code_hash: codeHash,
      _ip_hash: ipHash,
      _ttl_seconds: 600,
    });
    if (issueRes.error) {
      throw new Error("Could not create OTP challenge right now. Please try again.");
    }
    const issued = (issueRes.data ?? {}) as { ok?: boolean; reason?: string; expires_in?: number };
    if (!issued.ok) {
      if (issued.reason === "cooldown") {
        throw new Error("Please wait 60 seconds before requesting another OTP.");
      }
      if (issued.reason === "rate_limited" || issued.reason === "ip_rate_limited") {
        throw new Error("Too many OTP requests. Please wait 15 minutes and try again.");
      }
      throw new Error("Could not send OTP right now. Please try again.");
    }

    // If no matching account exists, return generic success to avoid account enumeration.
    if (!userId || !loginEmail) {
      return { ok: true, channel, maskedTarget, expiresInSeconds: issued.expires_in ?? 600 };
    }

    const messageText = `Your ${BRAND.name} sign-in OTP is ${otp}. It expires in 10 minutes. Never share this code with anyone.`;

    try {
      if (channel === "email") {
        // Return generic success for mobile-only accounts so attackers cannot enumerate account types.
        if (isMobileLoginEmail(loginEmail)) {
          return { ok: true, channel, maskedTarget, expiresInSeconds: issued.expires_in ?? 600 };
        }
        await sendEmail({
          to: loginEmail,
          subject: `Your ${BRAND.name} login code: ${otp}`,
          text: messageText,
          html: renderBrandedEmailHtml({
            badge: "One-Time Sign-In Code",
            heading: `Your login code is ${otp}`,
            previewText: `${otp} is your ${BRAND.name} sign-in code (expires in 10 minutes).`,
            body: `Use the 6-digit code below to sign in to ${BRAND.name}.\n\n    ${otp}\n\nThis code expires in 10 minutes and can only be used once. If you didn't request this, you can safely ignore this email.`,
            meta: "Never share your OTP with anyone.",
          }),
          template: "login_otp",
          createdBy: userId,
        });
      } else {
        if (!deliveryMobile) {
          // Check owner_accounts / staff_members mobile if not stored in auth metadata
          const [{ data: ownerRow }, { data: staffRow }] = await Promise.all([
            supabaseAdmin.from("owner_accounts").select("mobile").eq("user_id", userId).maybeSingle(),
            supabaseAdmin.from("staff_members").select("login_mobile").eq("user_id", userId).is("deleted_at", null).neq("login_mobile", "").limit(1).maybeSingle(),
          ]);
          deliveryMobile = normalizeMobile(ownerRow?.mobile || staffRow?.login_mobile || "");
        }
        if (!deliveryMobile) {
          return { ok: true, channel, maskedTarget, expiresInSeconds: issued.expires_in ?? 600 };
        }
        if (channel === "sms") {
          await sendSmsMessage({ to: `+${deliveryMobile}`, text: messageText, purpose: "login_otp" });
        } else {
          await sendWhatsappMessage({ to: deliveryMobile, text: messageText, otpCode: otp });
        }
      }
    } catch (err) {
      // Log provider errors server-side without returning account-existence differences to callers.
      console.error("[otp-auth] OTP delivery failed:", {
        channel,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    return { ok: true, channel, maskedTarget, expiresInSeconds: issued.expires_in ?? 600 };
  });

export const verifyLoginOtp = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        identifier: z.string().trim().min(4).max(255),
        code: z.string().trim().min(4).max(12),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const parsed = normalizeIdentifier(data.identifier);
    const code = cleanOtpCode(data.code);
    if (!isValidOtpCode(code)) {
      throw new Error("Enter the 6-digit OTP code.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const rpc = (supabaseAdmin as unknown as { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> }).rpc.bind(supabaseAdmin);
    const identHash = hashValue(`id:${parsed.kind}:${parsed.key}`);
    const codeHash = hashValue(`otp:${identHash}:${code}`);

    const res = await rpc("consume_auth_otp", {
      _identifier_hash: identHash,
      _code_hash: codeHash,
    });
    if (res.error) throw new Error("Could not verify OTP right now. Please try again.");
    const outcome = (res.data ?? {}) as {
      ok?: boolean;
      reason?: string;
      remaining?: number;
      user_id?: string | null;
      login_email?: string;
      channel?: string;
    };

    if (!outcome.ok) {
      if (outcome.reason === "expired") throw new Error("This OTP has expired. Request a new code.");
      if (outcome.reason === "too_many_attempts") throw new Error("Too many wrong attempts. Request a new OTP.");
      if (outcome.reason === "invalid_code") {
        throw new Error(
          typeof outcome.remaining === "number" && outcome.remaining > 0
            ? `Incorrect OTP. ${outcome.remaining} attempt${outcome.remaining === 1 ? "" : "s"} left.`
            : "Incorrect OTP code.",
        );
      }
      throw new Error("Invalid or expired OTP code. Request a new one.");
    }

    if (!outcome.user_id || !outcome.login_email) {
      throw new Error("No account was found for that email or mobile number.");
    }

    // Refuse expired temporary passwords before minting a session (mirrors signInWithIdentifier).
    const now = new Date();
    const { data: acc, error: accErr } = await supabaseAdmin
      .from("owner_accounts")
      .select("must_change_password, temp_password_expires_at")
      .eq("user_id", outcome.user_id)
      .maybeSingle();
    if (accErr) throw new Error("Could not verify account status. Please try again.");
    if (acc && tempPasswordExpired(acc.must_change_password, acc.temp_password_expires_at, now)) {
      throw new Error("Your temporary password has expired. Please ask your admin for a new one.");
    }
    const [staffByUser, staffByEmail] = await Promise.all([
      supabaseAdmin
        .from("staff_members")
        .select("must_change_password, temp_password_expires_at")
        .is("deleted_at", null)
        .eq("user_id", outcome.user_id)
        .eq("must_change_password", true)
        .limit(1),
      supabaseAdmin
        .from("staff_members")
        .select("must_change_password, temp_password_expires_at")
        .is("deleted_at", null)
        .eq("login_email", outcome.login_email.toLowerCase())
        .eq("must_change_password", true)
        .limit(1),
    ]);
    if (staffByUser.error || staffByEmail.error) {
      throw new Error("Could not verify account status. Please try again.");
    }
    const staffLogin = staffByUser.data?.[0] ?? staffByEmail.data?.[0];
    if (staffLogin && tempPasswordExpired(staffLogin.must_change_password, staffLogin.temp_password_expires_at, now)) {
      const [masterRole, platformAdmin] = await Promise.all([
        supabaseAdmin.from("user_roles").select("id").eq("user_id", outcome.user_id).eq("role", "admin").limit(1),
        supabaseAdmin.from("platform_admins").select("id").eq("user_id", outcome.user_id).eq("active", true).limit(1),
      ]);
      if (masterRole.error || platformAdmin.error) {
        throw new Error("Could not verify account status. Please try again.");
      }
      const isPlatformAdmin = (masterRole.data?.length ?? 0) > 0 || (platformAdmin.data?.length ?? 0) > 0;
      if (!isPlatformAdmin) {
        throw new Error("Your temporary password has expired. Please ask your manager for a new one.");
      }
    }

    // Mint a real GoTrue session via admin generateLink + server-side verifyOtp
    const linkRes = await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email: outcome.login_email,
    });
    const hashedToken = linkRes.data?.properties?.hashed_token;
    if (linkRes.error || !hashedToken) {
      throw new Error("Could not start your session after OTP verification. Please try again.");
    }

    const publicClient = createPublicClient();
    const verifyRes = await publicClient.auth.verifyOtp({
      token_hash: hashedToken,
      type: "magiclink",
    });
    const session = verifyRes.data?.session;
    if (verifyRes.error || !session) {
      throw new Error("Session exchange failed after OTP verification. Please try again.");
    }

    const sessionId = decodeJwtSessionId(session.access_token);
    const { error: auditErr } = await supabaseAdmin.from("audit_logs").insert({
      actor_id: outcome.user_id,
      action: "auth.otp_login",
      details: {
        channel: outcome.channel ?? "email",
        identifier_kind: parsed.kind,
        ...(sessionId ? { session_id: sessionId } : {}),
      },
    });
    if (auditErr) {
      await supabaseAdmin.auth.admin.signOut(session.access_token, "local").catch(() => undefined);
      throw new Error("Could not finish starting your session. Please try again.");
    }

    return {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    };
  });
