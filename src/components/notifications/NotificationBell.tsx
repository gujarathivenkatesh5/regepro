import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bell, Check, CheckCheck, ExternalLink, RefreshCw, Settings2, Trash2, Volume2, VolumeX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";
import { toast } from "sonner";
import {
  clearBellNotifications,
  deleteBellNotification,
  markBellNotificationsRead,
} from "@/lib/notifications.functions";
import {
  LIVE_SYNC_CHANNEL_NAME,
  LIVE_SYNC_LOCAL_EVENT,
  emitLiveSync,
  parseLiveSyncPayload,
  recordLiveSyncTimestamp,
} from "@/lib/live-sync";
import { NOTIFICATION_KINDS, notificationHref, type NotificationRow } from "@/lib/notification-rules";
import {
  loadSoundPrefs,
  playNotificationSound,
  saveSoundPrefs,
  unlockNotificationAudio,
  type NotificationSoundPreset,
} from "@/lib/notification-sound";

type BrowserNotifPermission = NotificationPermission | "unsupported";

function readBrowserNotifPermission(): BrowserNotifPermission {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

// In-app notifications are written only by database triggers; each person sees and clears only their own.
export function NotificationBell({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [soundPrefs, setSoundPrefs] = useState(() => loadSoundPrefs());
  const [notifPermission, setNotifPermission] = useState<BrowserNotifPermission>(() => readBrowserNotifPermission());
  const prevUnreadRef = useRef<number | null>(null);
  const seededUserRef = useRef<string | null>(null);
  const alertedIdsRef = useRef<Set<string>>(new Set());
  const lastSoundAtRef = useRef<number>(0);
  const deleteBellFn = useServerFn(deleteBellNotification);
  const clearBellFn = useServerFn(clearBellNotifications);
  const markBellReadFn = useServerFn(markBellNotificationsRead);
  const key = ["notifications", userId];
  const { data = [], error, isLoading, isSuccess, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => { const r = await db.from("notifications").select("id, kind, title, body, link, read_at, created_at, business_id").eq("user_id", userId).order("created_at", { ascending: false }).limit(50); if (r.error) throw new Error(r.error.message); return (r.data ?? []) as NotificationRow[]; },
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const prefs = useQuery({ queryKey: ["notification-prefs", userId], enabled: settings, queryFn: async () => { const r = await db.from("notification_prefs").select("kind, enabled").eq("user_id", userId); if (r.error) throw new Error(r.error.message); return (r.data ?? []) as { kind: string; enabled: boolean }[]; } });
  const unreadQuery = useQuery({
    queryKey: ["notification-unread", userId],
    queryFn: async () => { const r = await db.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", userId).is("read_at", null); if (r.error) throw new Error(r.error.message); return r.count ?? 0; },
    refetchInterval: 15_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
  const unread = unreadQuery.data ?? 0;

  const triggerAlertSound = () => {
    const now = Date.now();
    if (now - lastSoundAtRef.current < 1000) return;
    lastSoundAtRef.current = now;
    void playNotificationSound("notification");
  };

  useEffect(() => {
    if (prevUnreadRef.current !== null && unread > prevUnreadRef.current) {
      triggerAlertSound();
      void qc.invalidateQueries({ queryKey: ["notifications", userId] });
    }
    prevUnreadRef.current = unread;
  }, [unread, qc, userId]);

  useEffect(() => {
    if (seededUserRef.current !== userId) {
      seededUserRef.current = null;
      alertedIdsRef.current.clear();
    }
    if (!isSuccess || error) return;
    if (seededUserRef.current !== userId) {
      for (const row of data) alertedIdsRef.current.add(row.id);
      seededUserRef.current = userId;
      return;
    }

    const freshUnread = data.filter((row) => !row.read_at && !alertedIdsRef.current.has(row.id));
    for (const row of data) alertedIdsRef.current.add(row.id);
    if (freshUnread.length === 0) return;

    triggerAlertSound();

    if (
      typeof window !== "undefined" &&
      "Notification" in window &&
      Notification.permission === "granted" &&
      typeof document !== "undefined" &&
      document.visibilityState === "hidden"
    ) {
      for (const n of freshUnread.slice(0, 3)) {
        const safeUrl = notificationHref(n.link) ?? "/";
        const body = n.body || "You have a new notification.";
        const tag = `rgp-notif-${n.id}`;
        try {
          if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
            navigator.serviceWorker.controller.postMessage({
              type: "SHOW_LOCAL_NOTIFICATION",
              title: n.title,
              body,
              url: safeUrl,
              tag,
              badgeCount: Math.max(unread, freshUnread.length),
            });
          } else {
            new Notification(n.title, {
              body,
              icon: "/android-chrome-192x192.png",
              badge: "/favicon-48x48.png",
              tag,
            });
          }
        } catch {
          // Ignore notification dispatch failures on restricted platforms.
        }
      }
    }
  }, [data, error, isSuccess, unread, userId]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const refreshNotifications = () => {
      recordLiveSyncTimestamp("notifications");
      void Promise.all([
        qc.invalidateQueries({ queryKey: ["notifications", userId] }),
        qc.invalidateQueries({ queryKey: ["notification-unread", userId] }),
      ]);
    };

    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase
        .channel(`notif-bell-${userId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "notifications",
            filter: `user_id=eq.${userId}`,
          },
          () => {
            refreshNotifications();
          },
        )
        .subscribe(() => undefined);
    } catch {
      channel = null;
    }

    let bc: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        bc = new BroadcastChannel(LIVE_SYNC_CHANNEL_NAME);
        bc.onmessage = (event: MessageEvent) => {
          const parsed = parseLiveSyncPayload(event.data);
          if (!parsed) return;
          if (parsed.userId && parsed.userId !== userId) return;
          if (parsed.domains.includes("notifications") || parsed.domains.includes("all")) {
            refreshNotifications();
          }
        };
      }
    } catch {
      bc = null;
    }

    const onLocalSync = (event: Event) => {
      const parsed = parseLiveSyncPayload((event as CustomEvent).detail);
      if (!parsed) return;
      if (parsed.userId && parsed.userId !== userId) return;
      if (parsed.domains.includes("notifications") || parsed.domains.includes("all")) {
        refreshNotifications();
      }
    };

    const onResume = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      refreshNotifications();
    };

    window.addEventListener(LIVE_SYNC_LOCAL_EVENT, onLocalSync);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("focus", onResume);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onResume);
    }

    return () => {
      window.removeEventListener(LIVE_SYNC_LOCAL_EVENT, onLocalSync);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("focus", onResume);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onResume);
      }
      if (channel) {
        try {
          void supabase.removeChannel(channel);
        } catch {
          // Ignore disconnect errors on unmount.
        }
      }
      if (bc) {
        try {
          bc.close();
        } catch {
          // Ignore channel close failures.
        }
      }
    };
  }, [qc, userId]);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
    const onSw = (event: MessageEvent) => {
      if (event.data && typeof event.data === "object" && event.data.type === "RGP_PUSH_RECEIVED") {
        triggerAlertSound();
        void Promise.all([qc.invalidateQueries({ queryKey: ["notifications", userId] }), qc.invalidateQueries({ queryKey: ["notification-unread", userId] })]);
      }
    };
    navigator.serviceWorker.addEventListener("message", onSw);
    return () => navigator.serviceWorker.removeEventListener("message", onSw);
  }, [qc, userId]);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const nav = navigator as Navigator & {
      setAppBadge?: (count?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    try {
      if (unread > 0 && typeof nav.setAppBadge === "function") {
        void nav.setAppBadge(Math.min(999, unread)).catch(() => undefined);
      } else if (unread === 0 && typeof nav.clearAppBadge === "function") {
        void nav.clearAppBadge().catch(() => undefined);
      }
      if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: "SET_APP_BADGE", count: unread });
      }
    } catch {
      // Badging API unavailable in this browser.
    }
  }, [unread]);
  const reload = async () => { await Promise.all([qc.invalidateQueries({ queryKey: key }), qc.invalidateQueries({ queryKey: ["notification-unread", userId] })]); };
  async function action(work: () => PromiseLike<{ error: { message: string } | null }>, refresh: () => unknown) { try { const r = await work(); if (r.error) throw new Error(r.error.message); await refresh(); return true; } catch { toast.error("The notification change could not be saved."); return false; } }
  async function markAll() {
    if (bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await markBellReadFn({ data: {} });
      qc.setQueryData<NotificationRow[]>(key, (prev) =>
        (prev ?? []).map((n) => (n.read_at ? n : { ...n, read_at: res.readAt })),
      );
      qc.setQueryData<number>(["notification-unread", userId], 0);
      emitLiveSync({ userId, domains: ["notifications"] });
      void reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark notifications as read.");
    } finally {
      setBulkBusy(false);
    }
  }
  async function markOne(id: string) {
    const existing = data.find((n) => n.id === id);
    if (existing?.read_at) return true;
    setBusyId(id);
    try {
      const res = await markBellReadFn({ data: { id } });
      qc.setQueryData<NotificationRow[]>(key, (prev) =>
        (prev ?? []).map((n) => (n.id === id && !n.read_at ? { ...n, read_at: res.readAt } : n)),
      );
      qc.setQueryData<number>(["notification-unread", userId], (prev) =>
        Math.max(0, (prev ?? 0) - res.updated),
      );
      emitLiveSync({ userId, domains: ["notifications"] });
      void reload();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark notification as read.");
      return false;
    } finally {
      setBusyId((cur) => (cur === id ? null : cur));
    }
  }
  async function deleteOne(id: string) {
    const target = data.find((n) => n.id === id);
    setBusyId(id);
    try {
      await deleteBellFn({ data: { id } });
      qc.setQueryData<NotificationRow[]>(key, (prev) => (prev ?? []).filter((n) => n.id !== id));
      if (target && !target.read_at) {
        qc.setQueryData<number>(["notification-unread", userId], (prev) => Math.max(0, (prev ?? 0) - 1));
      }
      toast.success("Notification deleted");
      emitLiveSync({ userId, domains: ["notifications"] });
      void reload();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete notification.");
      return false;
    } finally {
      setBusyId((cur) => (cur === id ? null : cur));
    }
  }
  async function clearRead() {
    if (bulkBusy) return;
    setBulkBusy(true);
    try {
      const res = await clearBellFn({ data: { mode: "read" } });
      qc.setQueryData<NotificationRow[]>(key, (prev) => (prev ?? []).filter((n) => !n.read_at));
      toast.success(
        res.deleted > 0
          ? `Cleared ${res.deleted} read notification${res.deleted === 1 ? "" : "s"}`
          : "No read notifications to clear",
      );
      emitLiveSync({ userId, domains: ["notifications"] });
      void reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear read notifications.");
    } finally {
      setBulkBusy(false);
    }
  }
  async function clearAll() {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    if (bulkBusy) return;
    setBulkBusy(true);
    try {
      await clearBellFn({ data: { mode: "all" } });
      setConfirmClear(false);
      qc.setQueryData<NotificationRow[]>(key, []);
      qc.setQueryData<number>(["notification-unread", userId], 0);
      toast.success("Cleared all notifications");
      emitLiveSync({ userId, domains: ["notifications"] });
      void reload();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear notifications.");
    } finally {
      setBulkBusy(false);
    }
  }
  async function setPref(kind: string, enabled: boolean) { await action(() => db.from("notification_prefs").upsert({ user_id: userId, kind, enabled }), () => qc.invalidateQueries({ queryKey: ["notification-prefs", userId] })); }
  async function requestBrowserAlerts() {
    if (typeof window === "undefined" || !("Notification" in window)) {
      toast.error("Browser notifications are not supported on this device.");
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPermission(result);
      if (result === "granted") {
        toast.success("Device alerts enabled.");
      } else {
        toast.info(`Notification permission: ${result}.`);
      }
    } catch {
      toast.error("Could not request notification permission.");
    }
  }
  return (
    <Popover open={open} onOpenChange={(value) => { setOpen(value); setConfirmClear(false); if (value) { setNotifPermission(readBrowserNotifPermission()); void reload(); } }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="icon" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className="relative h-9 w-9 rounded-lg">
          <Bell className="size-4" />
          {unread > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold text-primary-foreground tabular-nums">{unread > 99 ? "99+" : unread}</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="z-50 w-[22rem] max-w-[calc(100vw-1rem)] border border-border bg-card p-0 text-card-foreground shadow-xl">
        <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-border px-3 py-2">
          <p className="text-sm font-medium">{settings ? "Notification settings" : "Notifications"}</p>
          <div className="flex flex-wrap items-center gap-1">
            {!settings && <Button type="button" size="icon" variant="ghost" className="size-8" title="Refresh" aria-label="Refresh notifications" onClick={() => void reload()}><RefreshCw /></Button>}
            {!settings && <Button type="button" size="icon" variant="ghost" className="size-8" title="Mark all read" aria-label="Mark all as read" disabled={bulkBusy || !unread} onClick={() => void markAll()}><CheckCheck /></Button>}
            {!settings && <Button type="button" size="icon" variant="ghost" className="size-8" title="Clear read notifications" aria-label="Clear read notifications" disabled={bulkBusy || !data.some((n) => !!n.read_at)} onClick={() => void clearRead()}><Trash2 /></Button>}
            {!settings && data.length > 0 && (
              <Button type="button" size="sm" variant={confirmClear ? "destructive" : "ghost"} className="h-8 px-2 text-xs" disabled={bulkBusy} onClick={() => void clearAll()}>
                {confirmClear ? "Confirm?" : "Clear all"}
              </Button>
            )}
            <Button type="button" size="icon" variant="ghost" className="size-8" title="Notification settings" aria-label="Notification settings" onClick={() => { setNotifPermission(readBrowserNotifPermission()); setSettings(!settings); }}><Settings2 /></Button>
          </div>
        </div>
        {(settings ? prefs.error : error || unreadQuery.error) ? <div role="alert" className="space-y-2 p-4"><p className="text-sm text-destructive">Notifications could not be loaded.</p><Button type="button" variant="outline" size="sm" onClick={() => void (settings ? prefs.refetch() : Promise.all([refetch(), unreadQuery.refetch()]))}>Retry</Button></div> : (settings ? prefs.isLoading : isLoading) ? <p className="p-4 text-sm text-muted-foreground">Loading…</p> : settings ? (
          <div className="grid gap-3 p-3">
            <div className="space-y-2 rounded-lg border border-border bg-surface-alt/60 p-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-medium">
                  {soundPrefs.enabled ? <Volume2 className="size-3.5 text-primary" /> : <VolumeX className="size-3.5 text-muted-foreground" />}
                  Notification sounds
                </span>
                <Switch
                  aria-label="Enable notification sounds"
                  checked={soundPrefs.enabled}
                  onCheckedChange={(on) => {
                    const next = saveSoundPrefs({ enabled: on });
                    setSoundPrefs(next);
                    if (on) {
                      void unlockNotificationAudio().then(() => playNotificationSound("notification", { force: true }));
                    }
                  }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  aria-label="Notification sound style"
                  className="h-7 rounded border border-border bg-card px-2 text-xs"
                  value={soundPrefs.preset}
                  onChange={(e) => {
                    const preset = e.target.value as NotificationSoundPreset;
                    const next = saveSoundPrefs({ preset });
                    setSoundPrefs(next);
                    void unlockNotificationAudio().then(() => playNotificationSound("notification", { force: true, presetOverride: preset }));
                  }}
                >
                  <option value="chime">Chime (default)</option>
                  <option value="bell">Bright Bell</option>
                  <option value="soft">Soft Tone</option>
                  <option value="urgent">Urgent Alert</option>
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 px-2 text-[11px]"
                  onClick={() => void unlockNotificationAudio().then(() => playNotificationSound("notification", { force: true }))}
                >
                  <Volume2 className="size-3" /> Test chime
                </Button>
              </div>
            </div>
            <div className="space-y-2 rounded-lg border border-border bg-surface-alt/60 p-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">Device alerts &amp; permissions</span>
                <Badge
                  variant={
                    notifPermission === "granted"
                      ? "success"
                      : notifPermission === "denied"
                        ? "destructive"
                        : "outline"
                  }
                >
                  {notifPermission === "granted"
                    ? "Allowed"
                    : notifPermission === "denied"
                      ? "Blocked"
                      : notifPermission === "unsupported"
                        ? "Unsupported"
                        : "Not enabled"}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {notifPermission === "default" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => void requestBrowserAlerts()}
                  >
                    Enable alerts
                  </Button>
                )}
                <Link
                  to="/account"
                  hash="permissions"
                  onClick={() => setOpen(false)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
                >
                  Full Web App Permissions <ExternalLink className="size-3" aria-hidden />
                </Link>
              </div>
            </div>
            <ul className="grid gap-2">{NOTIFICATION_KINDS.map((k) => {
              const on = prefs.data?.find((p) => p.kind === k.kind)?.enabled ?? true;
              return <li key={k.kind} className="flex items-center justify-between gap-2 text-sm"><span>{k.label}</span><Switch aria-label={k.label} className="shrink-0" checked={on} onCheckedChange={(c) => setPref(k.kind, c)} /></li>;
            })}</ul>
          </div>
        ) : data.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">You're all caught up.</p> : (
          <ul className="max-h-[min(24rem,65dvh)] overflow-y-auto">{data.map((n) => {
            const href = notificationHref(n.link);
            const itemBusy = bulkBusy || busyId === n.id;
            const body = <><p className={`text-sm ${n.read_at ? "" : "font-medium"}`}>{n.title}</p>{n.body ? <p className="line-clamp-2 text-xs text-muted-foreground">{n.body}</p> : null}<p className="text-[11px] text-muted-foreground">{new Date(n.created_at).toLocaleString()}</p></>;
            return <li key={n.id} className={`flex items-start justify-between gap-2 border-b border-border/60 px-3 py-2 ${n.read_at ? "" : "bg-primary/5"}`}>
              <div className="min-w-0 flex-1">
                {href ? (
                  <a
                    href={href}
                    className="block"
                    onClick={(event) => {
                      event.preventDefault();
                      void markOne(n.id).then((ok) => {
                        if (ok) {
                          setOpen(false);
                          void navigate({ href });
                        }
                      });
                    }}
                  >
                    {body}
                  </a>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    className="block h-auto w-full whitespace-normal p-0 text-left"
                    onClick={() => void markOne(n.id)}
                  >
                    {body}
                  </Button>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                {!n.read_at && (
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7 text-muted-foreground hover:text-foreground"
                    title="Mark as read"
                    aria-label="Mark notification as read"
                    disabled={itemBusy}
                    onClick={(e) => {
                      e.stopPropagation();
                      void markOne(n.id);
                    }}
                  >
                    <Check className="size-3.5" />
                  </Button>
                )}
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-7 text-muted-foreground hover:text-destructive"
                  title="Delete notification"
                  aria-label="Delete notification"
                  disabled={itemBusy}
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteOne(n.id);
                  }}
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            </li>;
          })}</ul>
        )}
      </PopoverContent>
    </Popover>
  );
}
