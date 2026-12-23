// Self-hosted auth email webhook replacing @lovable.dev/email-js.
// Requires dedicated INTERNAL_EMAIL_SECRET (timing-safe comparison).
// Validates recipient email and link origin to prevent phishing/open-relay abuse.
import { createFileRoute } from "@tanstack/react-router";
import { createHash, timingSafeEqual } from "node:crypto";
import { renderAuthEmail, sendEmail, type AuthEmailType } from "@/lib/email.server";

const ALLOWED_TYPES = new Set<AuthEmailType>([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "reauthentication",
]);

const ALLOWED_LINK_HOSTS = new Set(["reviewgeniepro.app", "www.reviewgeniepro.app", "reviewgeniepro.in", "www.reviewgeniepro.in"]);

function authorized(request: Request): boolean {
  const secret = (process.env["INTERNAL_EMAIL_SECRET"] ?? "").trim();
  if (!secret) return false;
  const auth = request.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return false;
  const provided = auth.slice(7).trim();
  const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();
  return provided.length > 0 && timingSafeEqual(digest(provided), digest(secret));
}

function validEmail(value: string): boolean {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validActionUrl(value: string | undefined): boolean {
  if (!value) return true;
  try {
    const u = new URL(value);
    const configured = process.env["APP_ORIGIN"] ? new URL(process.env["APP_ORIGIN"]).hostname : null;
    return u.protocol === "https:" && (ALLOWED_LINK_HOSTS.has(u.hostname) || (configured !== null && u.hostname === configured));
  } catch {
    return false;
  }
}

export const Route = createFileRoute("/lovable/email/auth/webhook")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      POST: async ({ request }) => {
        if (!authorized(request)) {
          return Response.json({ error: "Unauthorized" }, { status: 401 });
        }
        let body: {
          type?: string;
          email?: string;
          url?: string;
          new_email?: string;
          old_email?: string;
          token?: string;
        };
        try {
          body = (await request.json()) as typeof body;
        } catch {
          return Response.json({ error: "Invalid JSON" }, { status: 400 });
        }
        const type = String(body.type ?? "") as AuthEmailType;
        if (!ALLOWED_TYPES.has(type) || !body.email || !validEmail(body.email)) {
          return Response.json({ error: "Invalid email type or recipient" }, { status: 400 });
        }
        if (!validActionUrl(body.url)) {
          return Response.json({ error: "Invalid confirmation URL" }, { status: 400 });
        }
        try {
          const rendered = await renderAuthEmail(type, {
            email: body.email,
            ...(body.url ? { url: body.url } : {}),
            ...(body.new_email ? { new_email: body.new_email } : {}),
            ...(body.old_email ? { old_email: body.old_email } : {}),
            ...(body.token ? { token: body.token } : {}),
          });
          const result = await sendEmail({
            to: body.email,
            subject: rendered.subject,
            text: rendered.text,
            html: rendered.html,
            template: `auth_${type}`,
          });
          return Response.json(result);
        } catch (err) {
          console.error("[auth-email-webhook] send failed:", err instanceof Error ? err.message : err);
          return Response.json({ error: "Email delivery failed" }, { status: 502 });
        }
      },
    },
  },
});
