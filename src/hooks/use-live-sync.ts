import { useCallback, useEffect, useId, useRef } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  CALENDAR_MUTATED_EVENT,
  LIVE_SYNC_CHANNEL_NAME,
  LIVE_SYNC_LOCAL_EVENT,
  LIVE_SYNC_STORAGE_KEY,
  REALTIME_TABLE_DOMAIN_MAP,
  parseLiveSyncPayload,
  queryKeysForLiveSync,
  recordLiveSyncTimestamp,
  setLiveSyncStatusState,
  useLiveSyncStatus,
  type LiveSyncDomain,
} from "@/lib/live-sync";

export { useLiveSyncStatus };

export interface UseLiveAppSyncOptions {
  businessId?: string | null | undefined;
  userId?: string | null | undefined;
  isAdmin?: boolean | undefined;
  qc?: QueryClient | undefined;
  enabled?: boolean | undefined;
}

const REALTIME_BUSINESS_TABLES = [
  "staff_tasks",
  "leads",
  "crm_activities",
  "appointments",
  "customer_orders",
  "kot_tickets",
  "industry_module_records",
  "studio_shoots",
  "room_reservations",
  "queue_tokens",
  "support_tickets",
  "automation_runs",
  "webhook_deliveries",
  "attendance_qr_events",
  "ai_provider_keys",
  "ai_model_key_tests",
  "ai_feature_routes",
  "business_ai_access",
  "business_ai_branch_settings",
  "business_ai_task_settings",
  "ai_model_test_runs",
  "ai_key_batch_jobs",
] as const;

const REALTIME_GLOBAL_AI_TABLES = [
  "ai_providers",
  "ai_models",
  "ai_routes",
  "ai_platform_settings",
  "ai_access_mode_policy",
] as const;

const REALTIME_ADMIN_AI_TABLES = [
  "ai_providers",
  "ai_provider_keys",
  "ai_models",
  "ai_model_key_tests",
  "ai_feature_routes",
  "ai_routes",
  "ai_platform_settings",
  "business_ai_access",
  "ai_access_mode_policy",
  "business_ai_branch_settings",
  "business_ai_task_settings",
  "ai_model_test_runs",
  "ai_key_batch_jobs",
] as const;

const DEBOUNCE_MS = 150;

/**
 * Mounts centralized real-time + multi-tab + Service Worker + network recovery sync
 * for an authenticated workspace, business console, staff workplace, or admin dashboard.
 */
export function useLiveAppSync({
  businessId,
  userId,
  isAdmin = false,
  qc,
  enabled = true,
}: UseLiveAppSyncOptions): void {
  const queryClient = useQueryClient(qc);
  const instanceId = useId().replace(/[:]/g, "");
  const bid = typeof businessId === "string" && businessId.trim() ? businessId.trim() : null;
  const uid = typeof userId === "string" && userId.trim() ? userId.trim() : null;

  const scopeRef = useRef({ bid, uid, isAdmin, queryClient });
  scopeRef.current = { bid, uid, isAdmin, queryClient };

  const pendingDomainsRef = useRef<Set<LiveSyncDomain>>(new Set());
  const pendingExtraKeysRef = useRef<Map<string, readonly unknown[]>>(new Map());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushInvalidations = useCallback(() => {
    timerRef.current = null;
    const domains = Array.from(pendingDomainsRef.current);
    const extraKeys = Array.from(pendingExtraKeysRef.current.values());
    pendingDomainsRef.current.clear();
    pendingExtraKeysRef.current.clear();
    if (domains.length === 0 && extraKeys.length === 0) return;

    const { bid: activeBid, uid: activeUid, queryClient: activeQc } = scopeRef.current;
    const keys = queryKeysForLiveSync(domains, activeBid, activeUid);
    const seen = new Set<string>();
    const allKeys: (readonly unknown[])[] = [];
    for (const key of [...keys, ...extraKeys]) {
      const sig = JSON.stringify(key);
      if (!seen.has(sig)) {
        seen.add(sig);
        allKeys.push(key);
      }
    }
    recordLiveSyncTimestamp(domains[0] ?? null);
    void Promise.all(allKeys.map((queryKey) => activeQc.invalidateQueries({ queryKey })));
  }, []);

  const scheduleSync = useCallback(
    (domains: readonly LiveSyncDomain[], extraKeys?: readonly (readonly unknown[])[]) => {
      if (domains.length === 0 && (!extraKeys || extraKeys.length === 0)) return;
      for (const d of domains) pendingDomainsRef.current.add(d);
      if (extraKeys) {
        for (const k of extraKeys) {
          pendingExtraKeysRef.current.set(JSON.stringify(k), k);
        }
      }
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flushInvalidations, DEBOUNCE_MS);
    },
    [flushInvalidations],
  );

  const activeScopeDomains = useCallback((): LiveSyncDomain[] => {
    const { bid: activeBid, uid: activeUid, isAdmin: activeAdmin } = scopeRef.current;
    const out: LiveSyncDomain[] = [];
    if (activeBid) {
      out.push("calendar", "tasks", "crm", "orders", "ops", "shoots", "bookings", "rooms", "logs", "ai");
    }
    if (activeUid) {
      out.push("notifications");
    }
    if (activeAdmin) {
      out.push("admin", "logs", "ai");
    }
    return out;
  }, []);

  // Multi-tab, calendar bridge, visibility, network reconnect & Service Worker signals
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return;

    setLiveSyncStatusState({
      online: typeof navigator !== "undefined" ? navigator.onLine !== false : true,
    });

    const matchesScope = (payloadBid: string | null | undefined, payloadUid: string | null | undefined) => {
      const { bid: activeBid, uid: activeUid, isAdmin: activeAdmin } = scopeRef.current;
      if (payloadBid && activeBid && payloadBid !== activeBid) return false;
      if (payloadBid && !activeBid && !activeAdmin) return false;
      if (payloadUid && activeUid && payloadUid !== activeUid) return false;
      return true;
    };

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== "undefined") {
        channel = new BroadcastChannel(LIVE_SYNC_CHANNEL_NAME);
        channel.onmessage = (event: MessageEvent) => {
          const parsed = parseLiveSyncPayload(event.data);
          if (!parsed || !matchesScope(parsed.businessId, parsed.userId)) return;
          scheduleSync(parsed.domains);
        };
      }
    } catch {
      channel = null;
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== LIVE_SYNC_STORAGE_KEY || !event.newValue) return;
      const parsed = parseLiveSyncPayload(event.newValue);
      if (!parsed || !matchesScope(parsed.businessId, parsed.userId)) return;
      scheduleSync(parsed.domains);
    };

    const onLocalSync = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      const parsed = parseLiveSyncPayload(detail);
      if (!parsed || !matchesScope(parsed.businessId, parsed.userId)) return;
      scheduleSync(parsed.domains);
    };

    const onCalendarMutated = (event: Event) => {
      const detail = (event as CustomEvent<{ businessId?: string } | undefined>).detail;
      const { bid: activeBid } = scopeRef.current;
      if (detail?.businessId && activeBid && detail.businessId !== activeBid) return;
      if (activeBid) scheduleSync(["calendar", "tasks"]);
    };

    const onVisibility = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        scheduleSync(activeScopeDomains());
      }
    };

    const onOnline = () => {
      setLiveSyncStatusState({ online: true });
      scheduleSync(activeScopeDomains());
    };

    const onOffline = () => {
      setLiveSyncStatusState({ online: false, realtimeConnected: false });
    };

    const onSwMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== "object") return;
      const type = (data as { type?: unknown }).type;
      if (
        type === "RGP_BACKGROUND_SYNC" ||
        type === "RGP_PERIODIC_SYNC" ||
        type === "RGP_PUSH_RECEIVED"
      ) {
        if (type === "RGP_PUSH_RECEIVED") {
          const domains = activeScopeDomains();
          scheduleSync(domains.length ? domains : ["notifications"]);
        } else {
          scheduleSync(activeScopeDomains());
        }
      }
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener(LIVE_SYNC_LOCAL_EVENT, onLocalSync);
    window.addEventListener(CALENDAR_MUTATED_EVENT, onCalendarMutated);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    const sw = typeof navigator !== "undefined" && "serviceWorker" in navigator ? navigator.serviceWorker : null;
    try {
      sw?.addEventListener?.("message", onSwMessage);
    } catch {
      // Service worker messaging unavailable.
    }

    return () => {
      if (channel) {
        try {
          channel.close();
        } catch {
          // Ignore close failures.
        }
      }
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(LIVE_SYNC_LOCAL_EVENT, onLocalSync);
      window.removeEventListener(CALENDAR_MUTATED_EVENT, onCalendarMutated);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      try {
        sw?.removeEventListener?.("message", onSwMessage);
      } catch {
        // Ignore cleanup failures.
      }
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [enabled, scheduleSync, activeScopeDomains]);

  // Supabase Realtime user notifications channel
  useEffect(() => {
    if (!enabled || !uid || typeof window === "undefined") return;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase
        .channel(`rgp-live-user-${uid}-${instanceId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "notifications",
            filter: `user_id=eq.${uid}`,
          },
          () => {
            scheduleSync(["notifications"]);
          },
        )
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            setLiveSyncStatusState({ realtimeConnected: true });
            recordLiveSyncTimestamp("notifications");
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            setLiveSyncStatusState({ realtimeConnected: false });
          }
        });
    } catch {
      channel = null;
    }

    return () => {
      if (channel) {
        try {
          void supabase.removeChannel(channel);
        } catch {
          // Ignore transport cleanup errors.
        }
      }
    };
  }, [enabled, uid, instanceId, scheduleSync]);

  // Supabase Realtime business operational + CRM channel
  useEffect(() => {
    if (!enabled || !bid || typeof window === "undefined") {
      const { uid: activeUid, isAdmin: activeAdmin } = scopeRef.current;
      if (!bid && !activeUid && !activeAdmin) setLiveSyncStatusState({ realtimeConnected: false });
      return;
    }

    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      let builder = supabase.channel(`rgp-live-biz-${bid}-${instanceId}`);
      for (const table of REALTIME_BUSINESS_TABLES) {
        builder = builder.on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table,
            filter: `business_id=eq.${bid}`,
          },
          () => {
            const mapped = REALTIME_TABLE_DOMAIN_MAP[table] ?? ["ops"];
            const extra =
              table === "support_tickets" ? ([["records", "support_tickets", bid]] as const) : undefined;
            scheduleSync(mapped, extra);
          },
        );
      }
      for (const table of REALTIME_GLOBAL_AI_TABLES) {
        builder = builder.on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table,
          },
          () => {
            scheduleSync(REALTIME_TABLE_DOMAIN_MAP[table] ?? ["ai"]);
          },
        );
      }
      channel = builder.subscribe((status) => {
        if (status === "SUBSCRIBED") {
          setLiveSyncStatusState({ realtimeConnected: true });
          recordLiveSyncTimestamp("ops");
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          setLiveSyncStatusState({ realtimeConnected: false });
        }
      });
    } catch {
      channel = null;
    }

    return () => {
      setLiveSyncStatusState({ realtimeConnected: false });
      if (channel) {
        try {
          void supabase.removeChannel(channel);
        } catch {
          // Ignore transport cleanup errors.
        }
      }
    };
  }, [enabled, bid, instanceId, scheduleSync]);

  // Supabase Realtime admin log cleanup & AI platform channel
  useEffect(() => {
    if (!enabled || !isAdmin || typeof window === "undefined") return;

    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      let builder = supabase
        .channel(`rgp-live-admin-logs-${uid ?? "anon"}-${instanceId}`)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "log_cleanup_runs",
          },
          () => {
            scheduleSync(["logs"]);
          },
        )
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "ai_log_cleanup_runs",
          },
          () => {
            scheduleSync(["logs"]);
          },
        );
      for (const table of REALTIME_ADMIN_AI_TABLES) {
        builder = builder.on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table,
          },
          () => {
            scheduleSync(["ai"]);
          },
        );
      }
      channel = builder.subscribe((status) => {
          if (status === "SUBSCRIBED") {
            setLiveSyncStatusState({ realtimeConnected: true });
            recordLiveSyncTimestamp("logs");
          }
        });
    } catch {
      channel = null;
    }

    return () => {
      if (channel) {
        try {
          void supabase.removeChannel(channel);
        } catch {
          // Ignore transport cleanup errors.
        }
      }
    };
  }, [enabled, isAdmin, uid, instanceId, scheduleSync]);
}
