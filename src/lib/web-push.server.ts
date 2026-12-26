// Self-hosted Web Push delivery service using VAPID keys.
// Never logs private keys, subscription auth secrets, or throws when unconfigured.
import { sendNotification } from "web-push";

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushAction {
  action: string;
  title: string;
  url?: string;
  icon?: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string;
  icon?: string;
  badge?: string;
  tag?: string;
  image?: string;
  requireInteraction?: boolean;
  silent?: boolean;
  vibrate?: number[];
  actions?: WebPushAction[];
  badgeCount?: number;
  urgency?: "very-low" | "low" | "normal" | "high";
  ttl?: number;
  topic?: string;
}

export interface WebPushSendResult {
  ok: boolean;
  configured: boolean;
  statusCode?: number;
  error?: string;
  gone?: boolean;
}

const DEFAULT_VAPID_SUBJECT = "mailto:hello@reviewgeniepro.in";
const DEFAULT_TTL_SECONDS = 86_400; // 24h so sleeping mobile devices still receive alerts.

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

  const body: Record<string, unknown> = {
    title: payload.title,
    body: payload.body,
    icon: payload.icon ?? "/android-chrome-192x192.png",
    badge: payload.badge ?? "/favicon-48x48.png",
    ...(payload.tag ? { tag: payload.tag } : {}),
    ...(payload.url ? { url: payload.url } : {}),
    ...(payload.image ? { image: payload.image } : {}),
    ...(typeof payload.requireInteraction === "boolean" ? { requireInteraction: payload.requireInteraction } : {}),
    ...(typeof payload.silent === "boolean" ? { silent: payload.silent } : {}),
    ...(Array.isArray(payload.vibrate) && payload.vibrate.length > 0 ? { vibrate: payload.vibrate.slice(0, 8) } : {}),
    ...(Array.isArray(payload.actions) && payload.actions.length > 0 ? { actions: payload.actions.slice(0, 2) } : {}),
    ...(typeof payload.badgeCount === "number" && Number.isFinite(payload.badgeCount)
      ? { badgeCount: Math.max(0, Math.floor(payload.badgeCount)) }
      : {}),
  };

  const ttl =
    typeof payload.ttl === "number" && Number.isFinite(payload.ttl)
      ? Math.max(60, Math.min(2_419_200, Math.floor(payload.ttl)))
      : DEFAULT_TTL_SECONDS;

  try {
    const res = await sendNotification(
      {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh,
          auth: sub.auth,
        },
      },
      JSON.stringify(body),
      {
        vapidDetails: {
          subject: vapid.subject,
          publicKey: vapid.publicKey,
          privateKey: vapid.privateKey,
        },
        TTL: ttl,
        ...(payload.urgency ? { urgency: payload.urgency } : {}),
        ...(payload.topic ? { topic: payload.topic.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 32) } : {}),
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
