// Self-hosted Web Push delivery service using VAPID keys.
// Never logs private keys, subscription auth secrets, or throws when unconfigured.
import { sendNotification } from "web-push";

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  icon?: string;
  badge?: string;
  tag?: string;
}

export interface WebPushSendResult {
  ok: boolean;
  configured: boolean;
  statusCode?: number;
  error?: string;
  gone?: boolean;
}

const DEFAULT_VAPID_SUBJECT = "mailto:hello@reviewgeniepro.in";

function getVapidConfig(): { publicKey: string; privateKey: string; subject: string } | null {
  const publicKey = (process.env["VAPID_PUBLIC_KEY"] ?? "").trim();
  const privateKey = (process.env["VAPID_PRIVATE_KEY"] ?? "").trim();
  if (!publicKey || !privateKey) return null;
  const subject = (process.env["VAPID_SUBJECT"] ?? "").trim() || DEFAULT_VAPID_SUBJECT;
  return { publicKey, privateKey, subject };
}

export function webPushConfigured(): boolean {
  return getVapidConfig() !== null;
}

export function getVapidPublicKeyValue(): string | null {
  const publicKey = (process.env["VAPID_PUBLIC_KEY"] ?? "").trim();
  return publicKey.length > 0 ? publicKey : null;
}

export async function sendWebPushNotification(
  sub: PushSubscriptionInput,
  payload: WebPushPayload,
): Promise<WebPushSendResult> {
  const vapid = getVapidConfig();
  if (!vapid) {
    return {
      ok: false,
      configured: false,
      error: "Web Push is not configured (set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY).",
    };
  }

  try {
    const res = await sendNotification(
      {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      },
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        icon: payload.icon ?? "/android-chrome-192x192.png",
        badge: payload.badge ?? "/favicon-48x48.png",
        ...(payload.tag ? { tag: payload.tag } : {}),
        ...(payload.url ? { url: payload.url } : {}),
      }),
      {
        vapidDetails: {
          subject: vapid.subject,
          publicKey: vapid.publicKey,
          privateKey: vapid.privateKey,
        },
        TTL: 3600,
      },
    );
    return {
      ok: res.statusCode >= 200 && res.statusCode < 300,
      configured: true,
      statusCode: res.statusCode,
    };
  } catch (err) {
    const statusCode =
      err && typeof err === "object" && "statusCode" in err && typeof err.statusCode === "number"
        ? err.statusCode
        : undefined;
    const gone = statusCode === 404 || statusCode === 410;
    const message = err instanceof Error ? err.message : "Web Push delivery failed.";
    return {
      ok: false,
      configured: true,
      ...(statusCode !== undefined ? { statusCode } : {}),
      error: message.slice(0, 300),
      ...(gone ? { gone: true } : {}),
    };
  }
}
