/** Browser-side service monitor: enters "unavailable" only on a real outage and re-checks with growing gaps. */
import { classifyFailure, failureInputFrom, isOutage, probeDelayMs } from "./cloud-health";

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

async function probe(): Promise<boolean> {
  const url = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined;
  if (!url || !key) return false;
  const controller = new AbortController();
  const abort = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`${url.replace(/\/+$/, "")}/auth/v1/health`, { headers: { apikey: key }, cache: "no-store", signal: controller.signal });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(abort);
  }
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
  const kind = classifyFailure(failureInputFrom(error, navigator.onLine));
  if (kind === "none") { timeouts = 0; return; }
  if (kind === "timeout") timeouts += 1;
  if (!isOutage(kind, timeouts)) return;
  if (state.status !== "ok") return;
  if (kind === "offline") { set({ status: "offline", since: Date.now() }); return; }
  // Confirm with one direct check before telling anyone the service is down.
  void checkCloudNow();
}

function wire() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  window.addEventListener("offline", () => set({ status: "offline", since: state.since ?? Date.now() }));
  window.addEventListener("online", () => { attempt = 0; void checkCloudNow(); });
  if (!navigator.onLine) set({ status: "offline", since: Date.now() });
}
