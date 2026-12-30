import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Activity,
  Bell,
  Bluetooth,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  ClipboardPaste,
  Database,
  Globe,
  HardDrive,
  Loader2,
  LocateFixed,
  Mic,
  Nfc,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sun,
  Usb,
  Volume2,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  detectBrowserEnv,
  formatStorageBytes,
  getCapabilitiesForProfile,
  getPermissionLabel,
  getPermissionRecoveryGuide,
  measureLocalWalletUsageBytes,
  normalizePermissionState,
  summarizePermissions,
  type BrowserCapabilityKey,
  type BrowserEnvInfo,
  type PermissionProfile,
  type PermissionStateValue,
} from "@/lib/browser-permissions";
import { detectMobileNfcSupport } from "@/lib/smart-connect";
import {
  loadSoundPrefs,
  notificationAudioSupported,
  playNotificationSound,
  saveSoundPrefs,
  unlockNotificationAudio,
} from "@/lib/notification-sound";
import {
  connectBluetoothPrinter,
  connectSerialPrinter,
  supportsWebBluetooth,
  supportsWebSerial,
} from "@/lib/thermal-printer-client";
import { cn } from "@/lib/utils";

type SyncManagerLike = {
  register: (tag: string) => Promise<void>;
  getTags?: () => Promise<string[]>;
};

type PeriodicSyncManagerLike = {
  register: (tag: string, options?: { minInterval: number }) => Promise<void>;
  getTags?: () => Promise<string[]>;
};

type ExtendedSwRegistration = ServiceWorkerRegistration & {
  sync?: SyncManagerLike;
  periodicSync?: PeriodicSyncManagerLike;
};

type ExtendedNavigator = Navigator & {
  standalone?: boolean;
  setAppBadge?: (count?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
  wakeLock?: {
    request: (type: "screen") => Promise<{
      released: boolean;
      release: () => Promise<void>;
      addEventListener: (name: "release", fn: () => void) => void;
    }>;
  };
};

type DeviceMotionPermissionConstructor = typeof DeviceMotionEvent & {
  requestPermission?: () => Promise<"granted" | "denied">;
};

export interface LiveGeoReading {
  lat: number;
  lng: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  updatedAt: number;
}

export interface BrowserPermissionsCardProps {
  /** Compact mode starts collapsed to a summary header (ideal for Customer Wallet). */
  compact?: boolean;
  /** Controls which capabilities and storage checks are probed and rendered. */
  profile?: PermissionProfile;
  title?: string;
  description?: string;
  /** Optional hook to also sync server Web Push subscription when Notifications are granted (owner console only). */
  onEnablePushSubscription?: () => Promise<void> | void;
  /** Optional hook invoked when high-accuracy GPS coordinates are captured. */
  onLocationCaptured?: (lat: number, lng: number, accuracy: number) => void;
  className?: string;
}

const DEFAULT_ENV: BrowserEnvInfo = {
  isIos: false,
  isAndroid: false,
  isMobile: false,
  browser: "other",
  isSecureContext: true,
  isStandalone: false,
  needsIosHomeScreenForPush: false,
};

function badgeForState(state: PermissionStateValue): {
  label: string;
  variant: "default" | "secondary" | "outline" | "destructive";
  icon: ReactNode;
} {
  switch (state) {
    case "granted":
      return {
        label: "Allowed",
        variant: "default",
        icon: <CheckCircle2 className="size-3" />,
      };
    case "denied":
      return {
        label: "Blocked",
        variant: "destructive",
        icon: <XCircle className="size-3" />,
      };
    case "prompt":
      return {
        label: "Ask / Ready",
        variant: "secondary",
        icon: <Activity className="size-3" />,
      };
    case "unsupported":
      return {
        label: "Unsupported",
        variant: "outline",
        icon: null,
      };
    default:
      return {
        label: "Unknown",
        variant: "outline",
        icon: null,
      };
  }
}

async function queryPermissionSafe(name: string): Promise<PermissionStateValue> {
  if (typeof navigator === "undefined" || !("permissions" in navigator)) return "unknown";
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return normalizePermissionState(status.state);
  } catch {
    return "unknown";
  }
}

async function getActiveSwRegistration(): Promise<ExtendedSwRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    const existing = regs.find((r) => r.active || r.waiting || r.installing) ?? null;
    if (existing) return existing as ExtendedSwRegistration;
    return null;
  } catch {
    return null;
  }
}

async function ensureSwRegistration(): Promise<ExtendedSwRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  const existing = await getActiveSwRegistration();
  if (existing?.active) return existing;
  if (!window.isSecureContext) return existing;
  try {
    const reg =
      existing ??
      (await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }));
    if (reg.active) return reg as ExtendedSwRegistration;
    const ready = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 6000)),
    ]);
    return (ready ?? reg) as ExtendedSwRegistration;
  } catch {
    return existing;
  }
}

export function BrowserPermissionsCard({
  compact = false,
  profile = "full",
  title,
  description,
  onEnablePushSubscription,
  onLocationCaptured,
  className,
}: BrowserPermissionsCardProps) {
  const allowedKeys = useMemo(() => getCapabilitiesForProfile(profile), [profile]);
  const allowedSet = useMemo(() => new Set<BrowserCapabilityKey>(allowedKeys), [allowedKeys]);
  const resolvedTitle =
    title ??
    (profile === "wallet"
      ? "Wallet Alerts & Essential Permissions"
      : "Full Web App Permissions & Device Capabilities");
  const resolvedDescription =
    description ??
    (profile === "wallet"
      ? "Minimal permissions for reward notifications, alert chimes, offline pass sync & code copy — lightweight cache only."
      : "Check and enable Notifications, Location (GPS), Camera, Microphone, Background Sync, Periodic Sync, Persistent Storage, Wake Lock, Clipboard, Motion, and App Badging.");

  const [expanded, setExpanded] = useState(!compact);
  const [env, setEnv] = useState<BrowserEnvInfo>(DEFAULT_ENV);
  const [states, setStates] = useState<Partial<Record<BrowserCapabilityKey, PermissionStateValue>>>({});
  const [swState, setSwState] = useState<"active" | "pending" | "missing" | "unsupported">("unsupported");
  const [storageInfo, setStorageInfo] = useState<{ usage: number | null; quota: number | null; persisted: boolean }>({
    usage: null,
    quota: null,
    persisted: false,
  });
  const [walletBytes, setWalletBytes] = useState<number>(() =>
    profile === "wallet" ? measureLocalWalletUsageBytes() : 0,
  );
  const [syncTags, setSyncTags] = useState<string[]>([]);
  const [periodicTags, setPeriodicTags] = useState<string[]>([]);
  const [geoReading, setGeoReading] = useState<LiveGeoReading | null>(null);
  const [geoWatching, setGeoWatching] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [mediaInfo, setMediaInfo] = useState<{ camera?: string; microphone?: string }>({});
  const [lastSyncSignal, setLastSyncSignal] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [enableAllBusy, setEnableAllBusy] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ released: boolean; release: () => Promise<void> } | null>(null);

  const refreshAll = useCallback(async () => {
    if (typeof window === "undefined") return;
    const nav = navigator as ExtendedNavigator;
    const standalone =
      window.matchMedia?.("(display-mode: standalone), (display-mode: fullscreen)").matches || nav.standalone === true;
    const detected = detectBrowserEnv({
      userAgent: nav.userAgent ?? "",
      isSecureContext: Boolean(window.isSecureContext),
      isStandalone: standalone,
    });
    setEnv(detected);

    if (profile === "wallet") {
      setWalletBytes(measureLocalWalletUsageBytes());
    }

    const next: Partial<Record<BrowserCapabilityKey, PermissionStateValue>> = {};

    // Notifications
    if (allowedSet.has("notifications")) {
      if (!("Notification" in window)) {
        next.notifications = "unsupported";
      } else {
        next.notifications = normalizePermissionState(Notification.permission);
      }
    }

    // Geolocation
    if (allowedSet.has("geolocation")) {
      if (!("geolocation" in navigator)) {
        next.geolocation = "unsupported";
      } else {
        const qGeo = await queryPermissionSafe("geolocation");
        next.geolocation = qGeo === "unknown" ? "prompt" : qGeo;
      }
    }

    // Camera & Microphone
    if (allowedSet.has("camera") || allowedSet.has("microphone")) {
      const hasMedia = Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function");
      if (!hasMedia) {
        if (allowedSet.has("camera")) next.camera = "unsupported";
        if (allowedSet.has("microphone")) next.microphone = "unsupported";
      } else {
        const [qCam, qMic] = await Promise.all([
          allowedSet.has("camera") ? queryPermissionSafe("camera") : Promise.resolve<PermissionStateValue>("unknown"),
          allowedSet.has("microphone") ? queryPermissionSafe("microphone") : Promise.resolve<PermissionStateValue>("unknown"),
        ]);
        if (allowedSet.has("camera")) next.camera = qCam === "unknown" ? "prompt" : qCam;
        if (allowedSet.has("microphone")) next.microphone = qMic === "unknown" ? "prompt" : qMic;
      }
    }

    // Service Worker & Sync / Periodic Sync
    if (allowedSet.has("notifications") || allowedSet.has("background_sync") || allowedSet.has("periodic_sync")) {
      if (!("serviceWorker" in navigator)) {
        setSwState("unsupported");
        if (allowedSet.has("background_sync")) next.background_sync = "unsupported";
        if (allowedSet.has("periodic_sync")) next.periodic_sync = "unsupported";
      } else {
        const reg = await getActiveSwRegistration();
        setSwState(reg?.active ? "active" : reg ? "pending" : "missing");
        if (allowedSet.has("background_sync")) {
          const hasSync = reg ? "sync" in reg : "SyncManager" in window;
          if (hasSync) {
            const tags = (await reg?.sync?.getTags?.().catch(() => [])) ?? [];
            setSyncTags(tags);
            next.background_sync = tags.length > 0 ? "granted" : "prompt";
          } else {
            next.background_sync = "unsupported";
          }
        }
        if (allowedSet.has("periodic_sync")) {
          const hasPeriodic = reg ? "periodicSync" in reg : "PeriodicSyncManager" in window;
          if (hasPeriodic) {
            const qPeriodic = await queryPermissionSafe("periodic-background-sync");
            const pTags = (await reg?.periodicSync?.getTags?.().catch(() => [])) ?? [];
            setPeriodicTags(pTags);
            next.periodic_sync =
              pTags.length > 0 || qPeriodic === "granted"
                ? "granted"
                : qPeriodic === "denied"
                  ? "denied"
                  : "prompt";
          } else {
            next.periodic_sync = "unsupported";
          }
        }
      }
    }

    // Persistent Storage (strictly omitted in wallet/staff profiles so 10 GB origin quota is never probed)
    if (allowedSet.has("persistent_storage")) {
      if (navigator.storage && typeof navigator.storage.persisted === "function") {
        try {
          const [persisted, estimate] = await Promise.all([
            navigator.storage.persisted(),
            typeof navigator.storage.estimate === "function"
              ? navigator.storage.estimate()
              : Promise.resolve({ usage: undefined, quota: undefined }),
          ]);
          setStorageInfo({
            persisted,
            usage: typeof estimate.usage === "number" ? estimate.usage : null,
            quota: typeof estimate.quota === "number" ? estimate.quota : null,
          });
          next.persistent_storage = persisted ? "granted" : "prompt";
        } catch {
          next.persistent_storage = "unknown";
        }
      } else {
        next.persistent_storage = "unsupported";
      }
    } else {
      setStorageInfo({ usage: null, quota: null, persisted: false });
    }

    // Clipboard
    if (allowedSet.has("clipboard_write") || allowedSet.has("clipboard_read")) {
      if (!navigator.clipboard) {
        if (allowedSet.has("clipboard_write")) next.clipboard_write = "unsupported";
        if (allowedSet.has("clipboard_read")) next.clipboard_read = "unsupported";
      } else {
        const [cw, cr] = await Promise.all([
          allowedSet.has("clipboard_write") ? queryPermissionSafe("clipboard-write") : Promise.resolve<PermissionStateValue>("unknown"),
          allowedSet.has("clipboard_read") ? queryPermissionSafe("clipboard-read") : Promise.resolve<PermissionStateValue>("unknown"),
        ]);
        if (allowedSet.has("clipboard_write")) next.clipboard_write = cw === "unknown" ? "granted" : cw;
        if (allowedSet.has("clipboard_read")) next.clipboard_read = cr === "unknown" ? "prompt" : cr;
      }
    }

    // Wake Lock & App Badging
    if (allowedSet.has("wake_lock")) {
      next.wake_lock = "wakeLock" in nav ? (wakeLockRef.current && !wakeLockRef.current.released ? "granted" : "prompt") : "unsupported";
    }
    if (allowedSet.has("app_badge")) {
      next.app_badge = typeof nav.setAppBadge === "function" ? "granted" : "unsupported";
    }

    // Device Motion
    if (allowedSet.has("device_motion")) {
      if ("DeviceMotionEvent" in window) {
        const ctor = window.DeviceMotionEvent as DeviceMotionPermissionConstructor;
        next.device_motion = typeof ctor.requestPermission === "function" ? "prompt" : "granted";
      } else {
        next.device_motion = "unsupported";
      }
    }

    // Web NFC
    if (allowedSet.has("web_nfc")) {
      const nfc = detectMobileNfcSupport({
        hasNdefReader: "NDEFReader" in window,
        isSecureContext: Boolean(window.isSecureContext),
        userAgent: nav.userAgent ?? "",
      });
      next.web_nfc = nfc.supported ? "granted" : "unsupported";
    }

    // Notification Sounds / Web Audio
    if (allowedSet.has("audio_output")) {
      next.audio_output = notificationAudioSupported()
        ? loadSoundPrefs().enabled
          ? "granted"
          : "prompt"
        : "unsupported";
    }

    // Bluetooth & USB Serial Printers
    if (allowedSet.has("bluetooth")) {
      next.bluetooth = supportsWebBluetooth() ? "prompt" : "unsupported";
    }
    if (allowedSet.has("serial_usb")) {
      next.serial_usb = supportsWebSerial() ? "prompt" : "unsupported";
    }

    setStates(next);
  }, [allowedSet, profile]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Listen for live SW messages (sync/periodicsync/push rotation) & PermissionStatus changes.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      if (data.type === "RGP_BACKGROUND_SYNC") {
        setLastSyncSignal(`Background sync fired (${new Date().toLocaleTimeString()})`);
      } else if (data.type === "RGP_PERIODIC_SYNC") {
        setLastSyncSignal(`Periodic sync fired (${new Date().toLocaleTimeString()})`);
      } else if (data.type === "RGP_PUSH_SUBSCRIPTION_CHANGED") {
        void refreshAll();
      }
    };
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onMessage);
    }

    const cleanups: Array<() => void> = [];
    if ("permissions" in navigator) {
      for (const name of ["notifications", "geolocation", "camera", "microphone"] as const) {
        if (!allowedSet.has(name)) continue;
        void navigator.permissions
          .query({ name: name as PermissionName })
          .then((status) => {
            const onChange = () => void refreshAll();
            status.addEventListener("change", onChange);
            cleanups.push(() => status.removeEventListener("change", onChange));
          })
          .catch(() => undefined);
      }
    }
    return () => {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onMessage);
      }
      cleanups.forEach((fn) => fn());
    };
  }, [allowedSet, refreshAll]);

  // Clean up GPS watcher and Wake Lock on unmount.
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && "geolocation" in navigator) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        void wakeLockRef.current.release().catch(() => undefined);
        wakeLockRef.current = null;
      }
    };
  }, []);

  const scopedStates = useMemo(() => {
    const out: Partial<Record<BrowserCapabilityKey, PermissionStateValue>> = {};
    for (const key of allowedKeys) {
      const val = states[key];
      if (val !== undefined) out[key] = val;
    }
    return out;
  }, [allowedKeys, states]);

  const summary = useMemo(() => summarizePermissions(scopedStates), [scopedStates]);

  const requestNotifications = useCallback(async (silent = false): Promise<boolean> => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      if (!silent) toast.error("Notifications are not supported in this browser.");
      return false;
    }
    if (env.needsIosHomeScreenForPush) {
      if (!silent) toast.info("On iPhone/iPad, tap Share → Add to Home Screen first to enable Web Push.");
      return false;
    }
    setBusyKey("notifications");
    try {
      const result = await Notification.requestPermission();
      setStates((prev) => ({ ...prev, notifications: normalizePermissionState(result) }));
      if (result === "granted") {
        await ensureSwRegistration();
        if (onEnablePushSubscription) {
          await onEnablePushSubscription();
        }
        if (!silent) toast.success("Notifications enabled.");
        return true;
      }
      if (!silent) toast.warning(`Notification permission: ${result}.`);
      return false;
    } catch (err) {
      if (!silent) toast.error(err instanceof Error ? err.message : "Could not enable notifications.");
      return false;
    } finally {
      setBusyKey(null);
      void refreshAll();
    }
  }, [env.needsIosHomeScreenForPush, onEnablePushSubscription, refreshAll]);

  const sendLocalTestNotification = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      toast.error("Notifications are not supported here.");
      return;
    }
    setBusyKey("test_notification");
    try {
      if (Notification.permission !== "granted") {
        const ok = await requestNotifications(true);
        if (!ok) {
          toast.warning("Allow notifications first to display the test alert.");
          return;
        }
      }
      const reg = await ensureSwRegistration();
      const options = {
        body: "Alerts, vibration, icon, badge, and action buttons are ready on this device.",
        icon: "/android-chrome-192x192.png",
        badge: "/favicon-48x48.png",
        tag: "reviewgeniepro-device-test",
        renotify: true,
        vibrate: [120, 60, 120],
        data: { url: window.location.pathname + window.location.search },
        actions: [
          { action: "open", title: "Open app" },
          { action: "dismiss", title: "Dismiss" },
        ],
      };
      if (reg?.active) {
        reg.active.postMessage({
          type: "SHOW_LOCAL_NOTIFICATION",
          title: "ReviewGeniePro device alert",
          ...options,
        });
        toast.success("Local service worker notification triggered.");
      } else {
        new Notification("ReviewGeniePro device alert", {
          body: options.body,
          icon: options.icon,
          badge: options.badge,
          tag: options.tag,
        });
        toast.success("Local browser notification triggered.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not show test notification.");
    } finally {
      setBusyKey(null);
    }
  }, [requestNotifications]);

  const requestLocation = useCallback(async (silent = false): Promise<boolean> => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      if (!silent) toast.error("Geolocation is not supported in this browser.");
      return false;
    }
    setBusyKey("geolocation");
    return new Promise<boolean>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const reading: LiveGeoReading = {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: Math.round(pos.coords.accuracy),
            speed: pos.coords.speed,
            heading: pos.coords.heading,
            updatedAt: pos.timestamp,
          };
          setGeoReading(reading);
          setStates((prev) => ({ ...prev, geolocation: "granted" }));
          onLocationCaptured?.(reading.lat, reading.lng, reading.accuracy);
          if (!silent) toast.success(`Location allowed (±${reading.accuracy}m accuracy).`);
          setBusyKey(null);
          resolve(true);
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            setStates((prev) => ({ ...prev, geolocation: "denied" }));
          }
          if (!silent) {
            const msg =
              err.code === err.PERMISSION_DENIED
                ? "Location blocked by browser. Use the recovery steps below."
                : err.code === err.TIMEOUT
                  ? "GPS lookup timed out. Move near a window or try again."
                  : "Unable to get GPS coordinates right now.";
            toast.error(msg);
          }
          setBusyKey(null);
          resolve(false);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      );
    });
  }, [onLocationCaptured]);

  const toggleLiveGps = useCallback(() => {
    if (typeof window === "undefined" || !("geolocation" in navigator)) {
      toast.error("Geolocation is not supported in this browser.");
      return;
    }
    if (geoWatching && watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
      setGeoWatching(false);
      toast.info("Foreground live GPS stopped.");
      return;
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const reading: LiveGeoReading = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
          speed: pos.coords.speed,
          heading: pos.coords.heading,
          updatedAt: pos.timestamp,
        };
        setGeoReading(reading);
        setStates((prev) => ({ ...prev, geolocation: "granted" }));
        onLocationCaptured?.(reading.lat, reading.lng, reading.accuracy);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setStates((prev) => ({ ...prev, geolocation: "denied" }));
          setGeoWatching(false);
          if (watchIdRef.current !== null) {
            navigator.geolocation.clearWatch(watchIdRef.current);
            watchIdRef.current = null;
          }
          toast.error("Location permission blocked.");
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 },
    );
    watchIdRef.current = id;
    setGeoWatching(true);
    toast.success("Live foreground GPS started (pauses when you leave this page).");
  }, [geoWatching, onLocationCaptured]);

  const requestMedia = useCallback(async (kind: "camera" | "microphone", silent = false): Promise<boolean> => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      if (!silent) toast.error(`${kind === "camera" ? "Camera" : "Microphone"} access is not supported here.`);
      return false;
    }
    setBusyKey(kind);
    try {
      const constraints: MediaStreamConstraints =
        kind === "camera" ? { video: { facingMode: "environment" }, audio: false } : { audio: true, video: false };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const track = kind === "camera" ? stream.getVideoTracks()[0] : stream.getAudioTracks()[0];
      const label = track?.label ? track.label.slice(0, 60) : kind === "camera" ? "Ready" : "Ready";
      // Immediately release hardware tracks so camera/mic indicator turns off right away.
      stream.getTracks().forEach((t) => t.stop());
      setMediaInfo((prev) => ({ ...prev, [kind]: label }));
      setStates((prev) => ({ ...prev, [kind]: "granted" }));
      if (!silent) toast.success(`${kind === "camera" ? "Camera" : "Microphone"} allowed and released.`);
      return true;
    } catch (err) {
      const name = err && typeof err === "object" && "name" in err ? String(err.name) : "";
      if (name === "NotAllowedError" || name === "PermissionDeniedError") {
        setStates((prev) => ({ ...prev, [kind]: "denied" }));
      }
      if (!silent) {
        const msg =
          name === "NotFoundError"
            ? `No ${kind} hardware detected on this device.`
            : name === "NotAllowedError" || name === "PermissionDeniedError"
              ? `${kind === "camera" ? "Camera" : "Microphone"} permission was blocked.`
              : err instanceof Error
                ? err.message
                : `Could not access ${kind}.`;
        toast.error(msg);
      }
      return false;
    } finally {
      setBusyKey(null);
    }
  }, []);

  const requestBackgroundSync = useCallback(async (silent = false): Promise<boolean> => {
    setBusyKey("background_sync");
    try {
      const reg = await ensureSwRegistration();
      if (!reg?.sync) {
        if (!silent) toast.info("Background Sync is only supported in Chromium browsers (Chrome/Edge/Android).");
        return false;
      }
      await reg.sync.register("reviewgeniepro-sync");
      const tags = (await reg.sync.getTags?.().catch(() => ["reviewgeniepro-sync"])) ?? ["reviewgeniepro-sync"];
      setSyncTags(tags.length > 0 ? tags : ["reviewgeniepro-sync"]);
      setStates((prev) => ({ ...prev, background_sync: "granted" }));
      if (!silent) toast.success("Background Sync registered.");
      return true;
    } catch (err) {
      if (!silent) toast.error(err instanceof Error ? err.message : "Could not register Background Sync.");
      return false;
    } finally {
      setBusyKey(null);
    }
  }, []);

  const requestPeriodicSync = useCallback(async (silent = false): Promise<boolean> => {
    setBusyKey("periodic_sync");
    try {
      const reg = await ensureSwRegistration();
      if (!reg?.periodicSync) {
        if (!silent) toast.info("Periodic Background Sync requires an installed Chrome/Edge PWA.");
        return false;
      }
      await reg.periodicSync.register("reviewgeniepro-refresh", { minInterval: 12 * 60 * 60 * 1000 });
      const tags = (await reg.periodicSync.getTags?.().catch(() => ["reviewgeniepro-refresh"])) ?? ["reviewgeniepro-refresh"];
      setPeriodicTags(tags.length > 0 ? tags : ["reviewgeniepro-refresh"]);
      setStates((prev) => ({ ...prev, periodic_sync: "granted" }));
      if (!silent) toast.success("Periodic Background Sync registered (12h minimum interval).");
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Periodic Background Sync was not granted by the browser.";
      if (!silent) toast.info(`${msg} (Install the PWA and use it regularly for Chrome/Edge to allow it.)`);
      return false;
    } finally {
      setBusyKey(null);
    }
  }, []);

  const requestPersistentStorage = useCallback(async (silent = false): Promise<boolean> => {
    if (!allowedSet.has("persistent_storage")) return false;
    if (typeof navigator === "undefined" || !navigator.storage?.persist) {
      if (!silent) toast.info("Persistent Storage API is not available here.");
      return false;
    }
    setBusyKey("persistent_storage");
    try {
      const granted = await navigator.storage.persist();
      const est = await navigator.storage.estimate?.().catch(() => ({ usage: undefined, quota: undefined }));
      setStorageInfo({
        persisted: granted,
        usage: typeof est?.usage === "number" ? est.usage : storageInfo.usage,
        quota: typeof est?.quota === "number" ? est.quota : storageInfo.quota,
      });
      setStates((prev) => ({ ...prev, persistent_storage: granted ? "granted" : "prompt" }));
      if (!silent) {
        if (granted) toast.success("Persistent Storage enabled.");
        else toast.info("Browser declined persistent storage for now (usually granted automatically once installed or bookmarked).");
      }
      return granted;
    } catch (err) {
      if (!silent) toast.error(err instanceof Error ? err.message : "Could not request persistent storage.");
      return false;
    } finally {
      setBusyKey(null);
    }
  }, [allowedSet, storageInfo.quota, storageInfo.usage]);

  const toggleWakeLock = useCallback(async () => {
    const nav = navigator as ExtendedNavigator;
    if (!nav.wakeLock) {
      toast.info("Screen Wake Lock is not supported in this browser.");
      return;
    }
    setBusyKey("wake_lock");
    try {
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        await wakeLockRef.current.release();
        wakeLockRef.current = null;
        setWakeLockActive(false);
        setStates((prev) => ({ ...prev, wake_lock: "prompt" }));
        toast.info("Screen Wake Lock released.");
      } else {
        const sentinel = await nav.wakeLock.request("screen");
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        setStates((prev) => ({ ...prev, wake_lock: "granted" }));
        sentinel.addEventListener("release", () => {
          setWakeLockActive(false);
          setStates((prev) => ({ ...prev, wake_lock: "prompt" }));
        });
        toast.success("Screen Wake Lock active — ideal for QR displays & counter kiosks.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not acquire Screen Wake Lock.");
    } finally {
      setBusyKey(null);
    }
  }, []);

  const testClipboardWrite = useCallback(async () => {
    if (!navigator.clipboard?.writeText) {
      toast.error("Clipboard API unavailable.");
      return;
    }
    setBusyKey("clipboard_write");
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setStates((prev) => ({ ...prev, clipboard_write: "granted" }));
      toast.success("Clipboard write verified.");
    } catch {
      toast.error("Clipboard write blocked in this context.");
    } finally {
      setBusyKey(null);
    }
  }, []);

  const testClipboardRead = useCallback(async () => {
    if (!navigator.clipboard?.readText) {
      toast.error("Clipboard read API unavailable.");
      return;
    }
    setBusyKey("clipboard_read");
    try {
      await navigator.clipboard.readText();
      setStates((prev) => ({ ...prev, clipboard_read: "granted" }));
      toast.success("Clipboard paste permission allowed.");
    } catch {
      setStates((prev) => ({ ...prev, clipboard_read: "denied" }));
      toast.error("Clipboard paste permission was blocked by the browser.");
    } finally {
      setBusyKey(null);
    }
  }, []);

  const requestMotionPermission = useCallback(async () => {
    if (typeof window === "undefined" || !("DeviceMotionEvent" in window)) {
      toast.info("Motion sensors are not supported on this device.");
      return;
    }
    const ctor = window.DeviceMotionEvent as DeviceMotionPermissionConstructor;
    if (typeof ctor.requestPermission !== "function") {
      setStates((prev) => ({ ...prev, device_motion: "granted" }));
      toast.success("Motion sensors are already available.");
      return;
    }
    setBusyKey("device_motion");
    try {
      const res = await ctor.requestPermission();
      setStates((prev) => ({ ...prev, device_motion: res }));
      if (res === "granted") toast.success("Motion sensor access granted.");
      else toast.warning("Motion sensor access denied.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not request motion sensor access.");
    } finally {
      setBusyKey(null);
    }
  }, []);

  const enableAllRecommended = useCallback(async () => {
    setEnableAllBusy(true);
    const results: string[] = [];
    try {
      if (allowedSet.has("notifications") && states.notifications !== "granted" && states.notifications !== "unsupported") {
        const ok = await requestNotifications(true);
        results.push(`Notifications: ${ok ? "Allowed" : "Skipped/Blocked"}`);
      }
      if (allowedSet.has("geolocation") && states.geolocation !== "granted" && states.geolocation !== "unsupported") {
        const ok = await requestLocation(true);
        results.push(`Location: ${ok ? "Allowed" : "Skipped/Blocked"}`);
      }
      if (allowedSet.has("camera") && states.camera !== "granted" && states.camera !== "unsupported") {
        const ok = await requestMedia("camera", true);
        results.push(`Camera: ${ok ? "Allowed" : "Skipped/Blocked"}`);
      }
      if (allowedSet.has("microphone") && states.microphone !== "granted" && states.microphone !== "unsupported") {
        const ok = await requestMedia("microphone", true);
        results.push(`Microphone: ${ok ? "Allowed" : "Skipped/Blocked"}`);
      }
      if (allowedSet.has("persistent_storage") && states.persistent_storage !== "granted" && states.persistent_storage !== "unsupported") {
        const ok = await requestPersistentStorage(true);
        results.push(`Storage: ${ok ? "Persisted" : "Standard"}`);
      }
      if (allowedSet.has("background_sync") && states.background_sync !== "unsupported") {
        const ok = await requestBackgroundSync(true);
        results.push(`Background Sync: ${ok ? "Registered" : "Unavailable"}`);
      }
      if (allowedSet.has("periodic_sync") && states.periodic_sync !== "unsupported") {
        const ok = await requestPeriodicSync(true);
        results.push(`Periodic Sync: ${ok ? "Registered" : "PWA install required"}`);
      }
      if (allowedSet.has("audio_output") && notificationAudioSupported()) {
        saveSoundPrefs({ enabled: true });
        const audioOk = await unlockNotificationAudio();
        if (audioOk) void playNotificationSound("notification", { force: true });
        results.push(`Sounds: ${audioOk ? "Active" : "Saved ON"}`);
      }
      await refreshAll();
      toast.success(results.length > 0 ? results.join(" · ") : "All supported permissions are already configured.");
    } finally {
      setEnableAllBusy(false);
    }
  }, [
    allowedSet,
    refreshAll,
    requestBackgroundSync,
    requestLocation,
    requestMedia,
    requestNotifications,
    requestPeriodicSync,
    requestPersistentStorage,
    states,
  ]);

  const rows: Array<{
    key: BrowserCapabilityKey;
    icon: ReactNode;
    detail: string;
    actions: ReactNode;
  }> = [
    {
      key: "notifications",
      icon: <Bell className="size-4 text-primary" />,
      detail: env.needsIosHomeScreenForPush
        ? "iPhone/iPad requires Add to Home Screen before Web Push alerts work."
        : `Service worker: ${swState}. Supports icons, badge, vibration, and action buttons.`,
      actions: (
        <div className="flex flex-wrap gap-1.5">
          {states.notifications !== "unsupported" && states.notifications !== "granted" && (
            <Button type="button" size="sm" variant="hero" disabled={busyKey !== null || enableAllBusy} onClick={() => void requestNotifications()}>
              {busyKey === "notifications" ? <Loader2 className="size-3.5 animate-spin" /> : null}
              Allow
            </Button>
          )}
          <Button type="button" size="sm" variant="outline" disabled={busyKey !== null || states.notifications === "unsupported"} onClick={() => void sendLocalTestNotification()}>
            {busyKey === "test_notification" ? <Loader2 className="size-3.5 animate-spin" /> : null}
            Test alert
          </Button>
        </div>
      ),
    },
    {
      key: "audio_output",
      icon: <Volume2 className="size-4 text-primary" />,
      detail: "Plays audible chimes for new orders, staff & bill requests, preparation updates, loyalty wins, and unread alerts.",
      actions: (
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant={states.audio_output === "granted" ? "outline" : "hero"}
            disabled={busyKey !== null || states.audio_output === "unsupported"}
            onClick={() => {
              saveSoundPrefs({ enabled: true });
              void unlockNotificationAudio().then(() => playNotificationSound("notification", { force: true })).then(() => {
                setStates((prev) => ({ ...prev, audio_output: "granted" }));
                toast.success("Notification sounds enabled & tested.");
              });
            }}
          >
            <Volume2 className="size-3.5" /> {states.audio_output === "granted" ? "Test Sound" : "Enable & Test Sound"}
          </Button>
          {states.audio_output === "granted" && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                saveSoundPrefs({ enabled: false });
                setStates((prev) => ({ ...prev, audio_output: "prompt" }));
                toast.info("Notification sounds muted.");
              }}
            >
              Mute
            </Button>
          )}
        </div>
      ),
    },
    {
      key: "geolocation",
      icon: <LocateFixed className="size-4 text-primary" />,
      detail: geoReading
        ? `Lat ${geoReading.lat.toFixed(5)}, Lng ${geoReading.lng.toFixed(5)} (±${geoReading.accuracy}m)${geoWatching ? " · Live tracking ON" : ""}`
        : "High-accuracy GPS for branch geofencing, attendance check-in, and nearby offers.",
      actions: (
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" variant={states.geolocation === "granted" ? "outline" : "hero"} disabled={busyKey !== null || states.geolocation === "unsupported"} onClick={() => void requestLocation()}>
            {busyKey === "geolocation" ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {states.geolocation === "granted" ? "Refresh GPS" : "Allow GPS"}
          </Button>
          <Button size="sm" variant={geoWatching ? "default" : "outline"} disabled={states.geolocation === "unsupported"} onClick={toggleLiveGps}>
            {geoWatching ? "Stop live" : "Live GPS"}
          </Button>
        </div>
      ),
    },
    {
      key: "camera",
      icon: <Camera className="size-4 text-primary" />,
      detail: mediaInfo.camera
        ? `Verified: ${mediaInfo.camera} (released immediately after check)`
        : "For scanning loyalty QR codes, counter verification, and photo uploads.",
      actions: (
        <Button size="sm" variant={states.camera === "granted" ? "outline" : "secondary"} disabled={busyKey !== null || states.camera === "unsupported"} onClick={() => void requestMedia("camera")}>
          {busyKey === "camera" ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {states.camera === "granted" ? "Re-verify" : "Allow Camera"}
        </Button>
      ),
    },
    {
      key: "microphone",
      icon: <Mic className="size-4 text-primary" />,
      detail: mediaInfo.microphone
        ? `Verified: ${mediaInfo.microphone} (released immediately after check)`
        : "For voice-to-text notes and spoken review capture where enabled.",
      actions: (
        <Button size="sm" variant={states.microphone === "granted" ? "outline" : "secondary"} disabled={busyKey !== null || states.microphone === "unsupported"} onClick={() => void requestMedia("microphone")}>
          {busyKey === "microphone" ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {states.microphone === "granted" ? "Re-verify" : "Allow Mic"}
        </Button>
      ),
    },
    {
      key: "background_sync",
      icon: <RefreshCw className="size-4 text-primary" />,
      detail: syncTags.length > 0
        ? `Registered tags: ${syncTags.join(", ")}. Triggers dashboard refresh when back online.`
        : "Registers one-shot Background Sync (Chrome/Edge/Android) to wake open tabs on reconnect.",
      actions: (
        <Button size="sm" variant="outline" disabled={busyKey !== null || states.background_sync === "unsupported"} onClick={() => void requestBackgroundSync()}>
          {busyKey === "background_sync" ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Register sync
        </Button>
      ),
    },
    {
      key: "periodic_sync",
      icon: <Globe className="size-4 text-primary" />,
      detail: periodicTags.length > 0
        ? `Active: ${periodicTags.join(", ")} (min interval 12h).`
        : "Periodic Background Sync (installed Chrome/Edge PWA only; OS decides exact schedule).",
      actions: (
        <Button size="sm" variant="outline" disabled={busyKey !== null || states.periodic_sync === "unsupported"} onClick={() => void requestPeriodicSync()}>
          {busyKey === "periodic_sync" ? <Loader2 className="size-3.5 animate-spin" /> : null}
          Enable periodic
        </Button>
      ),
    },
    {
      key: "persistent_storage",
      icon: <HardDrive className="size-4 text-primary" />,
      detail: `Used ${formatStorageBytes(storageInfo.usage)} of ${formatStorageBytes(storageInfo.quota)} · ${storageInfo.persisted ? "Protected from automatic eviction" : "Best-effort storage"}.`,
      actions: (
        <Button size="sm" variant="outline" disabled={busyKey !== null || states.persistent_storage === "unsupported"} onClick={() => void requestPersistentStorage()}>
          {busyKey === "persistent_storage" ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {storageInfo.persisted ? "Verified" : "Protect storage"}
        </Button>
      ),
    },
    {
      key: "wake_lock",
      icon: <Sun className="size-4 text-primary" />,
      detail: wakeLockActive
        ? "Screen will stay awake while this tab remains open."
        : "Keeps the screen awake for QR display stands, kiosks, and attendance stations.",
      actions: (
        <Button size="sm" variant={wakeLockActive ? "default" : "outline"} disabled={busyKey !== null || states.wake_lock === "unsupported"} onClick={() => void toggleWakeLock()}>
          {wakeLockActive ? "Release lock" : "Keep awake"}
        </Button>
      ),
    },
    {
      key: "clipboard_write",
      icon: <ClipboardCopy className="size-4 text-primary" />,
      detail: "Fast copy for review links, pass codes, and QR URLs.",
      actions: (
        <Button size="sm" variant="outline" disabled={busyKey !== null || states.clipboard_write === "unsupported"} onClick={() => void testClipboardWrite()}>
          Test copy
        </Button>
      ),
    },
    {
      key: "clipboard_read",
      icon: <ClipboardPaste className="size-4 text-primary" />,
      detail: "Allows pasting pass codes or links with one tap when you click paste.",
      actions: (
        <Button size="sm" variant="outline" disabled={busyKey !== null || states.clipboard_read === "unsupported"} onClick={() => void testClipboardRead()}>
          {states.clipboard_read === "granted" ? "Allowed" : "Allow paste"}
        </Button>
      ),
    },
    {
      key: "device_motion",
      icon: <Smartphone className="size-4 text-primary" />,
      detail: "Optional accelerometer/orientation access on supported mobile devices.",
      actions: states.device_motion === "prompt" ? (
        <Button size="sm" variant="outline" disabled={busyKey !== null} onClick={() => void requestMotionPermission()}>
          Allow motion
        </Button>
      ) : null,
    },
    {
      key: "app_badge",
      icon: <Database className="size-4 text-primary" />,
      detail: states.app_badge === "granted"
        ? "Home screen / taskbar icon badge auto-syncs with unread notification bell count."
        : "Icon badging is available in installed PWAs on Chrome, Edge, macOS, and iOS.",
      actions: null,
    },
    {
      key: "web_nfc",
      icon: <Nfc className="size-4 text-primary" />,
      detail: states.web_nfc === "granted"
        ? "Web NFC (NDEFReader) is supported on this Android Chrome device."
        : "Web NFC writing requires Android Chrome over HTTPS (iOS Safari restricts direct web NFC writing).",
      actions: null,
    },
    {
      key: "bluetooth",
      icon: <Bluetooth className="size-4 text-primary" />,
      detail: states.bluetooth === "unsupported"
        ? "Web Bluetooth is unavailable on this browser (use Chrome/Edge on Android, macOS, or Windows for direct BLE 58mm thermal printing)."
        : "Connect pocket 58mm/80mm Bluetooth thermal receipt printers directly.",
      actions: states.bluetooth !== "unsupported" ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busyKey !== null}
          onClick={() => {
            setBusyKey("bluetooth");
            void connectBluetoothPrinter("default")
              .then((name) => {
                setStates((prev) => ({ ...prev, bluetooth: "granted" }));
                toast.success(`Paired ${name}`);
              })
              .catch((e) => toast.error(e instanceof Error ? e.message : "Bluetooth pairing cancelled"))
              .finally(() => setBusyKey(null));
          }}
        >
          <Bluetooth className="size-3.5" /> Pair Bluetooth
        </Button>
      ) : null,
    },
    {
      key: "serial_usb",
      icon: <Usb className="size-4 text-primary" />,
      detail: states.serial_usb === "unsupported"
        ? "Web Serial USB is unavailable on this browser (available in Chrome/Edge desktop)."
        : "Connect USB or serial ESC/POS thermal receipt printers directly.",
      actions: states.serial_usb !== "unsupported" ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busyKey !== null}
          onClick={() => {
            setBusyKey("serial_usb");
            void connectSerialPrinter("default")
              .then((label) => {
                setStates((prev) => ({ ...prev, serial_usb: "granted" }));
                toast.success(`Connected ${label}`);
              })
              .catch((e) => toast.error(e instanceof Error ? e.message : "USB Serial cancelled"))
              .finally(() => setBusyKey(null));
          }}
        >
          <Usb className="size-3.5" /> Connect USB
        </Button>
      ) : null,
    },
  ];

  const visibleRows = rows.filter((r) => allowedSet.has(r.key));

  const blockedKeys = (Object.entries(scopedStates) as Array<[BrowserCapabilityKey, PermissionStateValue]>)
    .filter(([, s]) => s === "denied")
    .map(([k]) => k);

  return (
    <section className={cn("rounded-xl border border-border bg-card p-4 sm:p-5", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="size-4 shrink-0 text-primary" />
            <h3 className="text-sm font-semibold text-foreground sm:text-base">{resolvedTitle}</h3>
            <Badge variant={summary.denied > 0 ? "destructive" : "default"} className="tabular-nums">
              {summary.granted}/{summary.requestableTotal || 0} allowed
            </Badge>
            {env.isStandalone && <Badge variant="secondary">Installed PWA</Badge>}
            {!env.isSecureContext && <Badge variant="destructive">HTTPS required</Badge>}
          </div>
          <p className="text-xs text-muted-foreground">{resolvedDescription}</p>
          {profile === "wallet" && (
            <p className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-alt px-2.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">
              Minimal wallet cache ({formatStorageBytes(walletBytes)} local · No 10 GB persistent quota)
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="hero" disabled={enableAllBusy || busyKey !== null} onClick={() => void enableAllRecommended()}>
            {enableAllBusy ? <Loader2 className="size-3.5 animate-spin" /> : <ShieldCheck className="size-3.5" />}
            Enable all supported
          </Button>
          <Button size="sm" variant="outline" disabled={busyKey !== null || enableAllBusy} onClick={() => void refreshAll()}>
            <RefreshCw className="size-3.5" /> Refresh
          </Button>
          {compact && (
            <Button size="sm" variant="ghost" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded}>
              {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              {expanded ? "Hide" : "Manage"}
            </Button>
          )}
        </div>
      </div>

      {env.needsIosHomeScreenForPush && (
        <p className="mt-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground">
          <strong>iPhone / iPad tip:</strong> Apple allows Web Push notifications only after installing the app. Tap{" "}
          <strong>Share → Add to Home Screen</strong>, launch ReviewGeniePro from your Home Screen, and enable alerts.
        </p>
      )}

      {lastSyncSignal && (
        <p className="mt-2 text-xs text-muted-foreground" role="status">
          {lastSyncSignal}
        </p>
      )}

      {expanded && (
        <div className="mt-4 space-y-3">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {visibleRows.map((row) => {
              const state = scopedStates[row.key] ?? "unknown";
              const badge = badgeForState(state);
              return (
                <div
                  key={row.key}
                  className="flex flex-col justify-between gap-2.5 rounded-xl border border-border bg-surface-alt/60 p-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-xs font-semibold text-foreground sm:text-sm">
                        {row.icon}
                        {getPermissionLabel(row.key)}
                      </span>
                      <Badge variant={badge.variant} className="gap-1">
                        {badge.icon}
                        {badge.label}
                      </Badge>
                    </div>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">{row.detail}</p>
                    {state === "denied" && (
                      <p className="text-[11px] font-medium text-destructive">
                        {getPermissionRecoveryGuide(row.key, env)}
                      </p>
                    )}
                  </div>
                  {row.actions && <div className="flex flex-wrap items-center gap-1.5">{row.actions}</div>}
                </div>
              );
            })}
          </div>

          {blockedKeys.length > 0 && (
            <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-foreground">
              <p className="font-semibold text-destructive">
                {blockedKeys.length} permission(s) are blocked by your browser or OS
              </p>
              <p className="mt-1 text-muted-foreground">
                Websites cannot override a blocked permission automatically. Click the lock/tune icon beside the address bar (or open OS Settings), set them to <strong>Allow</strong>, then click <strong>Refresh</strong>.
              </p>
            </div>
          )}

          <p className="text-[11px] text-muted-foreground">
            {profile === "wallet" ? (
              <>
                <strong>Browser &amp; Privacy Guarantee:</strong> Customer wallets only use lightweight local pass storage and essential alert permissions triggered by you.
              </>
            ) : (
              <>
                <strong>Browser &amp; Privacy Guarantee:</strong> All requests use official browser APIs triggered by you. Camera &amp; microphone tracks are stopped immediately after verification. Browsers never allow silent permission bypass or hidden background GPS on standard web pages.
              </>
            )}
          </p>
        </div>
      )}
    </section>
  );
}
