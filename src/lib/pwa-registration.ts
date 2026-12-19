import { mayRegisterPwa } from "./pwa-context";

/** Only registrar. No private HTML or business transactions are put into offline storage. */
export async function registerAppOfflineSupport(): Promise<void> {
  if (!("serviceWorker" in navigator)) return;
  const allowed = mayRegisterPwa(import.meta.env.PROD, window.location.hostname.toLowerCase(), window.self !== window.top, new URLSearchParams(window.location.search).get("sw") === "off");
  if (!allowed) {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.filter((registration) => [registration.active, registration.waiting, registration.installing]
      .some((worker) => worker && new URL(worker.scriptURL).pathname === "/sw.js"))
      .map((registration) => registration.unregister()));
    return;
  }
  const { registerSW } = await import("virtual:pwa-register");
  registerSW({
    immediate: true,
    onOfflineReady: () => window.dispatchEvent(new Event("reviewgeniepro-offline-ready")),
    onRegisterError: () => window.dispatchEvent(new Event("reviewgeniepro-offline-error")),
  });
}