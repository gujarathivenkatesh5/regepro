import type { Session } from "@supabase/supabase-js";

export type AuthGateDecision =
  | { kind: "allow"; user: Session["user"] }
  | { kind: "redirect" }
  | { kind: "retry"; reason: string };

const RETRYABLE_NAME_RE = /RetryableFetchError|AbortError|TimeoutError/i;
const RETRYABLE_MSG_RE =
  /failed to fetch|network|load failed|fetch failed|timed?\s*out|timeout|502|503|504|429|rate limit|service unavailable|bad gateway|gateway time-?out|lock.*timeout/i;

/** True when an auth failure is transient (offline, 5xx, 429, timeout, lock timeout) rather than an invalid/revoked session. */
export function isRetryableAuthError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const rec = error as { name?: unknown; message?: unknown; status?: unknown; __isAuthError?: unknown };
  if (typeof rec.status === "number") {
    if (rec.status === 0 || rec.status === 408 || rec.status === 429 || rec.status >= 500) return true;
    if (rec.status === 400 || rec.status === 401 || rec.status === 403) return false;
  }
  const name = typeof rec.name === "string" ? rec.name : "";
  const message = typeof rec.message === "string" ? rec.message : "";
  return RETRYABLE_NAME_RE.test(name) || RETRYABLE_MSG_RE.test(message);
}

/** True when localStorage still contains a Supabase auth session payload (never reads tokens into logs). */
export function hasPersistedSupabaseSession(storage: Pick<Storage, "length" | "key" | "getItem"> | null | undefined): boolean {
  if (!storage) return false;
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k || !/^sb-.*-auth-token$/.test(k)) continue;
      const raw = storage.getItem(k);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as { access_token?: unknown; refresh_token?: unknown; currentSession?: { access_token?: unknown } } | null;
      if (parsed && (typeof parsed.access_token === "string" || typeof parsed.refresh_token === "string" || typeof parsed.currentSession?.access_token === "string")) {
        return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Decides whether the authenticated route shell should allow navigation, redirect to /auth,
 * or hold on a retry card without discarding a valid session during transient outages.
 */
export function decideAuthGate(input: {
  session: Session | null;
  error: unknown;
  hasStoredSession: boolean;
  online: boolean;
}): AuthGateDecision {
  if (input.session?.user) return { kind: "allow", user: input.session.user };
  if (input.hasStoredSession && (!input.online || isRetryableAuthError(input.error))) {
    return {
      kind: "retry",
      reason: !input.online
        ? "You appear to be offline. Reconnect to continue without signing in again."
        : "We couldn't verify your session right now due to a temporary connection issue. Your sign-in is kept.",
    };
  }
  return { kind: "redirect" };
}
