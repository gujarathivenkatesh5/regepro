// Pure helpers for browser permissions, PWA capabilities, and OS recovery guidance.
// No window/navigator mutation here so every helper is safely unit-testable.

export type PermissionStateValue = "granted" | "prompt" | "denied" | "unsupported" | "unknown";

export type PermissionProfile = "full" | "staff" | "wallet";

export type BrowserCapabilityKey =
  | "notifications"
  | "audio_output"
  | "geolocation"
  | "camera"
  | "microphone"
  | "background_sync"
  | "periodic_sync"
  | "persistent_storage"
  | "clipboard_write"
  | "clipboard_read"
  | "wake_lock"
  | "bluetooth"
  | "serial_usb"
  | "app_badge"
  | "device_motion"
  | "web_nfc";

export const WALLET_MINIMAL_CAPABILITIES: readonly BrowserCapabilityKey[] = [
  "notifications",
  "audio_output",
  "background_sync",
  "clipboard_write",
  "clipboard_read",
  "app_badge",
];

const STAFF_CAPABILITIES: readonly BrowserCapabilityKey[] = [
  "notifications",
  "audio_output",
  "geolocation",
  "camera",
  "microphone",
  "background_sync",
  "clipboard_write",
  "clipboard_read",
  "wake_lock",
  "app_badge",
  "device_motion",
  "web_nfc",
  "bluetooth",
  "serial_usb",
];

const ALL_BROWSER_CAPABILITIES: readonly BrowserCapabilityKey[] = [
  "notifications",
  "audio_output",
  "geolocation",
  "camera",
  "microphone",
  "background_sync",
  "periodic_sync",
  "persistent_storage",
  "clipboard_write",
  "clipboard_read",
  "wake_lock",
  "bluetooth",
  "serial_usb",
  "app_badge",
  "device_motion",
  "web_nfc",
];

export function getCapabilitiesForProfile(
  profile: PermissionProfile = "full",
): BrowserCapabilityKey[] {
  if (profile === "wallet") return [...WALLET_MINIMAL_CAPABILITIES];
  if (profile === "staff") return [...STAFF_CAPABILITIES];
  return [...ALL_BROWSER_CAPABILITIES];
}

export function measureLocalWalletUsageBytes(
  storage?: Pick<Storage, "length" | "key" | "getItem"> | null,
): number {
  const store =
    storage === undefined
      ? typeof window !== "undefined"
        ? window.localStorage
        : null
      : storage;
  if (!store) return 0;
  try {
    let total = 0;
    const enc = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;
    const len = Number(store.length) || 0;
    for (let i = 0; i < len; i += 1) {
      const key = store.key(i);
      if (typeof key !== "string" || !key.startsWith("rgp.wallet.")) continue;
      const val = store.getItem(key);
      if (val === null) continue;
      if (enc) {
        total += enc.encode(key).length + enc.encode(val).length;
      } else {
        total += key.length + val.length;
      }
    }
    return total;
  } catch {
    return 0;
  }
}

export type BrowserName = "chrome" | "edge" | "safari" | "firefox" | "samsung" | "other";

export interface BrowserEnvInfo {
  isIos: boolean;
  isAndroid: boolean;
  isMobile: boolean;
  browser: BrowserName;
  isSecureContext: boolean;
  isStandalone: boolean;
  needsIosHomeScreenForPush: boolean;
}

export function detectBrowserEnv(input: {
  userAgent: string;
  isSecureContext: boolean;
  isStandalone: boolean;
}): BrowserEnvInfo {
  const ua = input.userAgent || "";
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua));
  const isAndroid = /Android/i.test(ua);
  const isMobile = isIos || isAndroid || /Mobile/i.test(ua);
  let browser: BrowserName = "other";
  if (/Edg\//i.test(ua)) browser = "edge";
  else if (/SamsungBrowser/i.test(ua)) browser = "samsung";
  else if (/Firefox|FxiOS/i.test(ua)) browser = "firefox";
  else if (/Chrome|CriOS/i.test(ua)) browser = "chrome";
  else if (/Safari/i.test(ua)) browser = "safari";
  return {
    isIos,
    isAndroid,
    isMobile,
    browser,
    isSecureContext: input.isSecureContext,
    isStandalone: input.isStandalone,
    needsIosHomeScreenForPush: isIos && !input.isStandalone,
  };
}

export function normalizePermissionState(value: unknown): PermissionStateValue {
  if (value === "granted" || value === "prompt" || value === "denied") return value;
  if (value === "default") return "prompt";
  if (value === "unsupported") return "unsupported";
  return "unknown";
}

export function formatStorageBytes(bytes: number | null | undefined): string {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

export function summarizePermissions(states: Partial<Record<BrowserCapabilityKey, PermissionStateValue>>): {
  granted: number;
  denied: number;
  prompt: number;
  unsupported: number;
  requestableTotal: number;
} {
  let granted = 0;
  let denied = 0;
  let prompt = 0;
  let unsupported = 0;
  for (const val of Object.values(states)) {
    if (val === "granted") granted++;
    else if (val === "denied") denied++;
    else if (val === "prompt") prompt++;
    else if (val === "unsupported") unsupported++;
  }
  return {
    granted,
    denied,
    prompt,
    unsupported,
    requestableTotal: granted + denied + prompt,
  };
}

export function getPermissionLabel(key: BrowserCapabilityKey): string {
  switch (key) {
    case "notifications":
      return "Notifications";
    case "audio_output":
      return "Notification Sounds";
    case "geolocation":
      return "Location (GPS)";
    case "camera":
      return "Camera";
    case "microphone":
      return "Microphone";
    case "background_sync":
      return "Background Sync";
    case "periodic_sync":
      return "Periodic Sync";
    case "persistent_storage":
      return "Persistent Storage";
    case "clipboard_write":
      return "Clipboard Copy";
    case "clipboard_read":
      return "Clipboard Paste";
    case "wake_lock":
      return "Screen Wake Lock";
    case "bluetooth":
      return "Bluetooth Thermal Printer";
    case "serial_usb":
      return "USB / Serial Printer";
    case "app_badge":
      return "App Icon Badge";
    case "device_motion":
      return "Motion Sensors";
    case "web_nfc":
      return "Web NFC";
  }
}

export function getPermissionRecoveryGuide(key: BrowserCapabilityKey, env: BrowserEnvInfo): string {
  const label = getPermissionLabel(key);
  if (!env.isSecureContext) {
    return `${label} requires HTTPS (or localhost). Open the published https:// site to enable it.`;
  }
  if (key === "notifications" && env.needsIosHomeScreenForPush) {
    return "On iPhone/iPad, tap Share → Add to Home Screen, open the installed app, then allow Notifications.";
  }
  if (env.isIos) {
    return `Open iOS Settings → Safari (or ReviewGeniePro) → allow ${label}, then return and refresh.`;
  }
  if (env.isAndroid && (env.browser === "chrome" || env.browser === "edge" || env.browser === "samsung")) {
    return `Tap the tune/lock icon beside the address bar → Permissions → set ${label} to Allow, then reload.`;
  }
  if (env.browser === "safari") {
    return `Open Safari → Settings for This Website → change ${label} to Allow, then reload.`;
  }
  if (env.browser === "firefox") {
    return `Click the permissions/shield icon in the address bar → clear Blocked for ${label}, then try again.`;
  }
  return `Click the lock/tune icon in the address bar → Site settings → allow ${label}, then refresh status.`;
}
