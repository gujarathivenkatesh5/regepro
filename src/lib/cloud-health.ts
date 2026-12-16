/**
 * Pure rules for telling a real service outage apart from an ordinary refusal.
 * Only outages may switch the app into "not saved to cloud" mode; validation,
 * permission, sign-in and business-rule errors never do.
 */
export type FailureKind = "offline" | "cloud_unavailable" | "timeout" | "none";

export type FailureInput = {
  status?: number | undefined;
  code?: string | undefined;
  message?: string | undefined;
  name?: string | undefined;
  online?: boolean | undefined;
};

const OUTAGE_STATUS = new Set([502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 527, 530, 540, 544]);
const NETWORK_TEXT = /failed to fetch|networkerror|load failed|network request failed|fetch failed|err_network|econnrefused|enotfound|getaddrinfo/i;
const TIMEOUT_TEXT = /timed? ?out|timeout|aborterror|the operation was aborted/i;
const PAUSED_TEXT = /project (is )?paused|backend is paused|service unavailable|temporarily unavailable|bad gateway|origin (dns|is unreachable)|upstream connect|error code: (10\d\d|5\d\d)/i;
/** Database, API and sign-in refusals: the service answered, so it is up. */
const ANSWERED_CODE = /^(PGRST\d+|\d{5}|[0-9A-Z]{5}|invalid_credentials|invalid_grant|user_not_found|email_not_confirmed|over_request_rate_limit|weak_password)$/;

export function classifyFailure(input: FailureInput): FailureKind {
  if (input.online === false) return "offline";
  const status = input.status;
  if (status !== undefined && status >= 400 && status < 500) return "none";
  if (input.code && ANSWERED_CODE.test(input.code)) return "none";
  if (status !== undefined && OUTAGE_STATUS.has(status)) return "cloud_unavailable";
  const text = `${input.name ?? ""} ${input.message ?? ""}`;
  if (NETWORK_TEXT.test(text)) return "cloud_unavailable";
  if (PAUSED_TEXT.test(text)) return "cloud_unavailable";
  if (TIMEOUT_TEXT.test(text)) return "timeout";
  return "none";
}

/** Reads the fields above out of whatever was thrown, without trusting its shape. */
export function failureInputFrom(error: unknown, online?: boolean): FailureInput {
  const out: FailureInput = {};
  if (online !== undefined) out.online = online;
  if (typeof error === "string") { out.message = error.slice(0, 500); return out; }
  if (!error || typeof error !== "object") return out;
  const record = error as Record<string, unknown>;
  const status = record["status"] ?? record["statusCode"];
  if (typeof status === "number") out.status = status;
  if (typeof record["code"] === "string") out.code = record["code"];
  if (typeof record["message"] === "string") out.message = record["message"].slice(0, 500);
  if (typeof record["name"] === "string") out.name = record["name"];
  return out;
}

/** A single slow answer is not an outage; two in a row are treated as one. */
export function isOutage(kind: FailureKind, consecutiveTimeouts: number): boolean {
  if (kind === "offline" || kind === "cloud_unavailable") return true;
  return kind === "timeout" && consecutiveTimeouts >= 2;
}

const PROBE_STEPS_MS = [15_000, 30_000, 60_000, 120_000, 300_000] as const;
/** Wait before the next reconnect check: grows to five minutes so a long outage is not hammered. */
export function probeDelayMs(attempt: number): number {
  const index = Math.min(Math.max(0, Math.floor(attempt)), PROBE_STEPS_MS.length - 1);
  return PROBE_STEPS_MS[index] ?? 300_000;
}

export type SaveState = "saved_locally" | "sync_pending" | "synced" | "sync_failed";
export const SAVE_STATE_LABEL: Record<SaveState, string> = {
  saved_locally: "Saved on this device only",
  sync_pending: "Waiting to sync",
  synced: "Synced to cloud",
  sync_failed: "Sync failed",
};
/** Only a confirmed cloud commit may be shown as saved to the cloud. */
export function isCloudSaved(state: SaveState): boolean {
  return state === "synced";
}

export type WatchedRequest = "backend" | "server" | null;
/** Which requests the monitor watches: the hosted backend and this app's own server calls (never the health check itself). */
export function watchedRequest(url: string, backendUrl: string | undefined, origin: string): WatchedRequest {
  const backend = backendUrl?.replace(/\/+$/, "");
  if (backend && url.startsWith(`${backend}/`)) return url.includes("/auth/v1/health") ? null : "backend";
  const path = url.startsWith(origin) ? url.slice(origin.length) : url.startsWith("/") ? url : "";
  return path.startsWith("/_serverFn/") ? "server" : null;
}
/**
 * Whether an answer is worth one confirming health check. A server-call 5xx may be an
 * ordinary fault, so it only ever triggers a check, never the notice by itself.
 */
export function answerSuggestsOutage(watched: WatchedRequest, status: number): boolean {
  if (watched === "backend") return classifyFailure({ status }) === "cloud_unavailable";
  if (watched === "server") return status >= 500;
  return false;
}
