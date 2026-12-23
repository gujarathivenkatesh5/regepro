/** Browser-side service monitor: enters "unavailable" only on a real outage and re-checks with growing gaps. */
import { answerSuggestsOutage, classifyFailure, failureInputFrom, isOutage, probeDelayMs, watchedRequest } from "./cloud-health";

export type CloudStatus = "ok" | "offline" | "cloud_unavailable";
export type CloudHealth = { status: CloudStatus; since: number | null; checking: boolean };

let state: CloudHealth = { status: "ok", since: null, checking: false };
const listeners = new Set<() => void>();
const recoveryListeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let attempt = 0;
let timeouts = 0;
let wired = false;

function set(next: Partial<CloudHealth>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

export function subscribeCloudHealth(listener: () => void): () => void {
  wire();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function getCloudHealth(): CloudHealth { return state; }
const SERVER_STATE: CloudHealth = { status: "ok", since: null, checking: false };
export function getServerCloudHealth(): CloudHealth { return SERVER_STATE; }
export function onCloudRecovered(listener: () => void): () => void {
  recoveryListeners.add(listener);
  return () => { recoveryListeners.delete(listener); };
}

async function fetchOk(url: string, headers?: Record<string, string>): Promise<boolean> {
  const controller = new AbortController();
  const abort = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      ...(headers ? { headers } : {}),
      cache: "no-store",
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(abort);
  }
}

async function probe(): Promise<boolean> {
  const url = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined;
  // Prefer same-origin /api/health when GoTrue health is unavailable or rate-limited
  // so auth throttling or CORS quirks never trigger a false "cloud unavailable" banner.
  if (url && key) {
    const authOk = await fetchOk(`${url.replace(/\/+$/, "")}/auth/v1/health`, { apikey: key });
    if (authOk) return true;
  }
  return fetchOk("/api/health");
}

function schedule() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => { void checkCloudNow(); }, probeDelayMs(attempt));
}

/** One reconnect check; safe to call from a button. */
export async function checkCloudNow(): Promise<void> {
  if (typeof window === "undefined" || state.checking) return;
  if (!navigator.onLine) { set({ status: "offline", since: state.since ?? Date.now() }); return; }
  set({ checking: true });
  const healthy = await probe();
  if (healthy) {
    if (timer) clearTimeout(timer);
    timer = null; attempt = 0; timeouts = 0;
    const wasDown = state.status !== "ok";
    set({ status: "ok", since: null, checking: false });
    if (wasDown) recoveryListeners.forEach((listener) => listener());
    return;
  }
  attempt += 1;
  set({ status: "cloud_unavailable", since: state.since ?? Date.now(), checking: false });
  schedule();
}

/** Tell the monitor about a failed request. Ordinary refusals are ignored. */
export function reportCloudFailure(error: unknown): void {
  if (typeof window === "undefined") return;
  const input = failureInputFrom(error, navigator.onLine);
  const kind = classifyFailure(input);
  if (kind === "none") {
    timeouts = 0;
    // A server call that failed without saying why may hide an outage: confirm quietly, show nothing if healthy.
    if (input.status === undefined && !input.code) suspectCloudFailure();
    return;
  }
  if (kind === "timeout") timeouts += 1;
  if (!isOutage(kind, timeouts)) return;
  if (state.status !== "ok") return;
  if (kind === "offline") { set({ status: "offline", since: Date.now() }); return; }
  // Confirm with one direct check before telling anyone the service is down.
  void checkCloudNow();
}

let lastSuspect = 0;
/** Something looked like an outage: confirm with one health check, at most every 30 seconds. Shows nothing if healthy. */
export function suspectCloudFailure(): void {
  if (typeof window === "undefined" || state.status !== "ok") return;
  const now = Date.now();
  if (now - lastSuspect < 30_000) return;
  lastSuspect = now;
  void checkCloudNow();
}

/**
 * Watches every browser request to the backend and to this app's server calls, so
 * screens that handle their own errors (sign-in, counter buttons, toasts) are covered
 * without changing them. It never alters a request or its answer.
 */
function watchFetch() {
  const marked = window as unknown as { __rgpFetchWatched?: boolean };
  if (marked.__rgpFetchWatched) return;
  marked.__rgpFetchWatched = true;
  const original = window.fetch.bind(window);
  const backendUrl = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
  window.fetch = async (input, init) => {
    let watched: ReturnType<typeof watchedRequest> = null;
    try {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      watched = watchedRequest(url, backendUrl, window.location.origin);
    } catch { /* unreadable request: not watched */ }
    try {
      const response = await original(input, init);
      if (watched && response.ok && state.status === "cloud_unavailable") {
        if (timer) clearTimeout(timer);
        timer = null;
        attempt = 0;
        timeouts = 0;
        set({ status: "ok", since: null, checking: false });
        recoveryListeners.forEach((listener) => listener());
      } else if (answerSuggestsOutage(watched, response.status)) {
        suspectCloudFailure();
      }
      return response;
    } catch (error) {
      const aborted = error instanceof DOMException && error.name === "AbortError";
      if (watched && !aborted) {
        if (!navigator.onLine) set({ status: "offline", since: state.since ?? Date.now() });
        else suspectCloudFailure();
      }
      throw error;
    }
  };
}

function wire() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  watchFetch();
  window.addEventListener("offline", () => set({ status: "offline", since: state.since ?? Date.now() }));
  window.addEventListener("online", () => { attempt = 0; void checkCloudNow(); });
  if (!navigator.onLine) set({ status: "offline", since: Date.now() });
}
