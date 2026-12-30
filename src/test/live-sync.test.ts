import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const channelHandlers: Record<string, Array<() => void>> = {};
const channelSubscribeMock = vi.fn((cb?: (status: string) => void) => {
  cb?.("SUBSCRIBED");
  return { unsubscribe: vi.fn() };
});
const removeChannelMock = vi.fn().mockResolvedValue("ok");

const channelMock = vi.fn((_name: string) => {
  const builder = {
    on: vi.fn((_type: string, filter: { table?: string }, cb: () => void) => {
      const tbl = filter?.table ?? "unknown";
      const list = channelHandlers[tbl] ?? [];
      list.push(cb);
      channelHandlers[tbl] = list;
      return builder;
    }),
    subscribe: channelSubscribeMock,
  };
  return builder;
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: (name: string) => channelMock(name),
    removeChannel: (ch: unknown) => removeChannelMock(ch),
  },
}));

import { useLiveAppSync } from "@/hooks/use-live-sync";
import {
  CALENDAR_MUTATED_EVENT,
  LIVE_SYNC_CHANNEL_NAME,
  LIVE_SYNC_STORAGE_KEY,
  REALTIME_TABLE_DOMAIN_MAP,
  emitLiveSync,
  getLastLiveSyncAt,
  getLiveSyncSnapshot,
  parseLiveSyncPayload,
  queryKeysForLiveSync,
  recordLiveSyncTimestamp,
  subscribeLiveSyncTimestamp,
  type LiveSyncDomain,
} from "@/lib/live-sync";

function serializeKeys(keys: readonly (readonly unknown[])[]): string[] {
  return keys.map((k) => JSON.stringify(k));
}

describe("live-sync core registry & event bus", () => {
  const origBroadcastChannel = globalThis.BroadcastChannel;
  const origLocalStorageDesc = Object.getOwnPropertyDescriptor(window, "localStorage");
  const origServiceWorker = navigator.serviceWorker;

  beforeEach(() => {
    vi.restoreAllMocks();
    channelMock.mockClear();
    channelSubscribeMock.mockClear();
    removeChannelMock.mockClear();
    for (const k of Object.keys(channelHandlers)) {
      delete channelHandlers[k];
    }
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(globalThis, "BroadcastChannel", {
      configurable: true,
      writable: true,
      value: origBroadcastChannel,
    });
    if (origLocalStorageDesc) {
      Object.defineProperty(window, "localStorage", origLocalStorageDesc);
    }
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      writable: true,
      value: origServiceWorker,
    });
  });

  it("maps every LiveSyncDomain cleanly to exact React Query keys", () => {
    const bid = "BIZ123";
    const uid = "USR456";

    expect(queryKeysForLiveSync(["calendar"], bid, uid)).toEqual([["role-calendar", bid]]);
    expect(queryKeysForLiveSync(["tasks"], bid, uid)).toEqual([
      ["staff-tasks", bid],
      ["role-calendar", bid],
      ["staff-ops-pulse", bid],
      ["my-day"],
    ]);
    expect(queryKeysForLiveSync(["crm"], bid, uid)).toEqual([
      ["leads", bid],
      ["crm-followups", bid],
      ["ready-followups", bid],
      ["crm-activities", bid],
      ["sales-report", bid],
      ["work-assigned-leads-count", bid],
      ["role-calendar", bid],
    ]);
    expect(queryKeysForLiveSync(["leads"], bid, uid)).toEqual(
      queryKeysForLiveSync(["crm"], bid, uid),
    );
    expect(queryKeysForLiveSync(["orders"], bid, uid)).toEqual([
      ["ops", "orders", bid],
      ["order-kot-badges", bid],
      ["ops-suite", bid],
      ["staff-ops-pulse", bid],
    ]);
    expect(queryKeysForLiveSync(["ops"], bid, uid)).toEqual([
      ["ops-suite", bid],
      ["staff-ops-pulse", bid],
      ["role-calendar", bid],
    ]);
    expect(queryKeysForLiveSync(["shoots"], bid, uid)).toEqual([
      ["ops", "shoots", bid],
      ["role-calendar", bid],
      ["universal-ops", bid],
    ]);
    expect(queryKeysForLiveSync(["bookings"], bid, uid)).toEqual([
      ["appt-day", bid],
      ["records", "appointments", bid],
      ["queue", bid],
      ["role-calendar", bid],
    ]);
    expect(queryKeysForLiveSync(["rooms"], bid, uid)).toEqual([
      ["ops", "rooms", bid],
      ["role-calendar", bid],
    ]);
    expect(queryKeysForLiveSync(["notifications"], bid, uid)).toEqual([
      ["notifications", uid],
      ["notification-unread", uid],
      ["admin-notifications"],
    ]);
    expect(queryKeysForLiveSync(["admin"], bid, uid)).toEqual([
      ["master-bi"],
      ["admin-businesses"],
      ["admin-notifications"],
    ]);
    expect(queryKeysForLiveSync(["logs"], bid, uid)).toEqual([
      ["log-retention-center"],
      ["log-retention-single"],
      ["audit-logs"],
      ["ai-log-mgmt"],
      ["ai-log-info"],
      ["ai-request-logs"],
      ["ai-usage-summary"],
      ["ai-overview"],
      ["ai-diagnostics"],
      ["background-jobs"],
      ["ad-tracking-admin"],
      ["email-domain-admin"],
      ["api-tower"],
      ["bulk-qr"],
      ["admin-notifications"],
      ["sc"],
      ["url-redirects"],
      ["activity", bid],
      ["automations", bid],
      ["webhook-deliveries", bid],
      ["business-ai", bid],
      ["smart-nfc-attendance", bid],
      ["growth", bid],
      ["redirects", bid],
    ]);
    expect(queryKeysForLiveSync(["ai"], bid, uid)).toEqual([
      ["ai-setup"],
      ["ai-overview"],
      ["ai-access-mgmt"],
      ["ai-model-speed"],
      ["ai-custom-policy-platform"],
      ["ai-diagnostics"],
      ["ai-catalogue"],
      ["ai-playground-admin-setup"],
      ["ai-usage-summary"],
      ["ai-usage-meta"],
      ["ai-request-logs"],
      ["ai-log-mgmt"],
      ["ai-onboarding-policy"],
      ["live-writing-prefs"],
      ["ai-model-run", "platform"],
      ["ai-batch-providers"],
      ["ai-batch-history"],
      ["my-ai", bid],
      ["my-ai-overview", bid],
      ["my-ai-speed", bid],
      ["my-ai-models", bid],
      ["my-ai-logs", bid],
      ["my-ai-custom-policy", bid],
      ["ai-branches", bid],
      ["business-ai-task-settings", bid],
      ["ai-batch-providers", bid],
      ["ai-batch-history", bid],
      ["ai-model-run", bid],
      ["ai-onboarding", bid],
      ["my-access", bid],
      ["business-ai", bid],
      ["setup-ai-guidance", bid],
      ["ai-settings", bid],
      ["reply-settings", bid],
    ]);
  });

  it("produces strictly duplicate-free key lists across overlapping domains and 'all'", () => {
    const combined = queryKeysForLiveSync(
      ["calendar", "tasks", "crm", "leads", "orders", "ops", "shoots", "bookings", "rooms", "notifications", "admin", "logs", "ai"],
      "BIZ1",
      "USR1",
    );
    const allExpanded = queryKeysForLiveSync(["all"], "BIZ1", "USR1");
    const serializedCombined = serializeKeys(combined);
    const serializedAll = serializeKeys(allExpanded);

    expect(new Set(serializedCombined).size).toBe(combined.length);
    expect(new Set(serializedAll).size).toBe(allExpanded.length);
    expect(serializedAll).toEqual(serializedCombined);
  });

  it("omits businessId/userId-scoped keys safely when null or empty", () => {
    expect(queryKeysForLiveSync(["calendar", "orders", "bookings", "rooms"], null, null)).toEqual([]);
    expect(queryKeysForLiveSync(["ai"], null, null)).toEqual([
      ["ai-setup"],
      ["ai-overview"],
      ["ai-access-mgmt"],
      ["ai-model-speed"],
      ["ai-custom-policy-platform"],
      ["ai-diagnostics"],
      ["ai-catalogue"],
      ["ai-playground-admin-setup"],
      ["ai-usage-summary"],
      ["ai-usage-meta"],
      ["ai-request-logs"],
      ["ai-log-mgmt"],
      ["ai-onboarding-policy"],
      ["live-writing-prefs"],
      ["ai-model-run", "platform"],
      ["ai-batch-providers"],
      ["ai-batch-history"],
    ]);
    expect(queryKeysForLiveSync(["tasks", "notifications", "admin"], "", "")).toEqual([
      ["my-day"],
      ["admin-notifications"],
      ["master-bi"],
      ["admin-businesses"],
    ]);
  });

  it("covers all 13 operational, CRM, booking, shoot, room, queue, support & notification tables in REALTIME_TABLE_DOMAIN_MAP", () => {
    const expectedTables = [
      "staff_tasks",
      "leads",
      "crm_activities",
      "appointments",
      "customer_orders",
      "kot_tickets",
      "industry_module_records",
      "studio_shoots",
      "room_reservations",
      "restaurant_reservations",
      "queue_tokens",
      "support_tickets",
      "notifications",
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

    const validDomains = new Set<LiveSyncDomain>([
      "calendar",
      "tasks",
      "crm",
      "leads",
      "orders",
      "ops",
      "shoots",
      "bookings",
      "rooms",
      "notifications",
      "admin",
      "logs",
      "ai",
      "all",
    ]);

    for (const table of expectedTables) {
      const mapped = REALTIME_TABLE_DOMAIN_MAP[table];
      expect(mapped, `missing mapping for ${table}`).toBeDefined();
      expect(mapped!.length).toBeGreaterThan(0);
      for (const domain of mapped!) {
        expect(validDomains.has(domain)).toBe(true);
      }
      const keys = queryKeysForLiveSync(mapped!, "BIZ1", "USR1");
      expect(keys.length).toBeGreaterThan(0);
    }
  });

  it("emitLiveSync safely degrades when BroadcastChannel, localStorage, and ServiceWorker are missing or throw", () => {
    Object.defineProperty(globalThis, "BroadcastChannel", {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      writable: true,
      value: {
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
        getItem: () => null,
        removeItem: () => {},
      },
    });
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      writable: true,
      value: undefined,
    });

    expect(() => emitLiveSync({ businessId: "BIZ1", domains: ["orders", "ops"] })).not.toThrow();
    expect(getLastLiveSyncAt()).toBeTypeOf("number");
  });

  it("emitLiveSync safely handles BroadcastChannel throwing and rejecting serviceWorker.ready", async () => {
    Object.defineProperty(globalThis, "BroadcastChannel", {
      configurable: true,
      writable: true,
      value: class BrokenBroadcastChannel {
        constructor() {
          throw new Error("Not allowed");
        }
      },
    });
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      writable: true,
      value: {
        ready: Promise.reject(new Error("SW failed")),
      },
    });

    expect(() => emitLiveSync({ businessId: "BIZ2", domains: ["tasks"] })).not.toThrow();
    await Promise.resolve();
  });

  it("emitLiveSync broadcasts via BroadcastChannel, localStorage ping, and background sync registration", async () => {
    const postMessage = vi.fn();
    const close = vi.fn();
    const channelNames: string[] = [];

    Object.defineProperty(globalThis, "BroadcastChannel", {
      configurable: true,
      writable: true,
      value: class MockBroadcastChannel {
        constructor(name: string) {
          channelNames.push(name);
        }
        postMessage = postMessage;
        close = close;
      },
    });

    const store = new Map<string, string>();
    const setItemSpy = vi.fn((k: string, v: string) => {
      store.set(k, v);
    });
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      writable: true,
      value: {
        setItem: setItemSpy,
        getItem: (k: string) => store.get(k) ?? null,
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
    const syncRegister = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      writable: true,
      value: {
        ready: Promise.resolve({
          sync: { register: syncRegister },
        }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });

    emitLiveSync({ businessId: "BIZ9", userId: "USR9", domains: ["orders", "orders", "ops"] });

    expect(channelNames).toEqual([LIVE_SYNC_CHANNEL_NAME]);
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage.mock.calls[0]?.[0]).toMatchObject({
      businessId: "BIZ9",
      userId: "USR9",
      domains: ["orders", "ops"],
    });
    expect(close).toHaveBeenCalledTimes(1);

    expect(setItemSpy).toHaveBeenCalledWith(LIVE_SYNC_STORAGE_KEY, expect.any(String));
    const storedRaw = setItemSpy.mock.calls.at(-1)?.[1];
    const parsed = parseLiveSyncPayload(storedRaw);
    expect(parsed).toMatchObject({
      businessId: "BIZ9",
      userId: "USR9",
      domains: ["orders", "ops"],
    });

    await Promise.resolve();
    expect(syncRegister).toHaveBeenCalledWith("reviewgeniepro-sync");
  });

  it("notifies reactive timestamp subscribers and unsubscribes cleanly", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeLiveSyncTimestamp(listener);

    const ts = recordLiveSyncTimestamp("bookings", 1_700_000_000_123);
    expect(ts).toBe(1_700_000_000_123);
    expect(getLastLiveSyncAt()).toBe(1_700_000_000_123);
    expect(getLiveSyncSnapshot()).toMatchObject({
      lastSyncedAt: 1_700_000_000_123,
      lastDomain: "bookings",
    });
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    recordLiveSyncTimestamp("rooms", 1_700_000_000_456);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("useLiveAppSync hook", () => {
  it("debounces burst events (150ms), reacts to calendar/SW/visibility/online events, and tolerates realtime errors", () => {
    vi.useFakeTimers();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries").mockResolvedValue(undefined);

    const swListeners: Array<(ev: MessageEvent) => void> = [];
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      writable: true,
      value: {
        addEventListener: (_type: string, fn: (ev: MessageEvent) => void) => swListeners.push(fn),
        removeEventListener: vi.fn(),
        ready: Promise.resolve({}),
      },
    });

    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);

    const { unmount } = renderHook(
      () => useLiveAppSync({ businessId: "BIZ77", userId: "USR77", qc }),
      { wrapper },
    );

    // Subscribed to both user notifications and business realtime tables
    expect(channelMock).toHaveBeenCalledTimes(2);
    expect(channelHandlers["notifications"]).toHaveLength(1);
    expect(channelHandlers["staff_tasks"]).toHaveLength(1);
    expect(channelHandlers["kot_tickets"]).toHaveLength(1);

    // Burst of calendar + realtime events within 150ms collapses into one deduplicated invalidation batch
    act(() => {
      window.dispatchEvent(new CustomEvent(CALENDAR_MUTATED_EVENT, { detail: { businessId: "BIZ77" } }));
      channelHandlers["staff_tasks"]?.[0]?.();
      channelHandlers["kot_tickets"]?.[0]?.();
    });
    expect(invalidateSpy).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(160);
    });

    const calledKeys = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(calledKeys).toContain(JSON.stringify(["role-calendar", "BIZ77"]));
    expect(calledKeys).toContain(JSON.stringify(["staff-tasks", "BIZ77"]));
    expect(calledKeys).toContain(JSON.stringify(["ops", "orders", "BIZ77"]));
    expect(calledKeys).toContain(JSON.stringify(["staff-ops-pulse", "BIZ77"]));
    expect(new Set(calledKeys).size).toBe(calledKeys.length);

    // Service worker push received message triggers notification invalidation
    invalidateSpy.mockClear();
    act(() => {
      for (const listener of swListeners) {
        listener({ data: { type: "RGP_PUSH_RECEIVED" } } as MessageEvent);
      }
      vi.advanceTimersByTime(160);
    });
    const swKeys = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(swKeys).toContain(JSON.stringify(["notifications", "USR77"]));
    expect(swKeys).toContain(JSON.stringify(["notification-unread", "USR77"]));

    // Realtime channel error callbacks never throw or crash UI
    expect(() => {
      const statusCb = channelSubscribeMock.mock.calls[0]?.[0];
      statusCb?.("CHANNEL_ERROR");
      statusCb?.("TIMED_OUT");
    }).not.toThrow();

    unmount();
    expect(removeChannelMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("subscribes to AI realtime tables for business and admin scopes and invalidates 'ai' query keys", () => {
    for (const k of Object.keys(channelHandlers)) delete channelHandlers[k];
    vi.useFakeTimers();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries").mockResolvedValue(undefined);
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(QueryClientProvider, { client: qc }, children);

    const bizHook = renderHook(
      () => useLiveAppSync({ businessId: "BIZ88", userId: "USR88", qc }),
      { wrapper },
    );

    expect(channelHandlers["ai_provider_keys"]).toHaveLength(1);
    expect(channelHandlers["ai_models"]).toHaveLength(1);
    expect(channelHandlers["business_ai_access"]).toHaveLength(1);

    act(() => {
      channelHandlers["ai_provider_keys"]?.[0]?.();
      vi.advanceTimersByTime(160);
    });

    const bizKeys = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(bizKeys).toContain(JSON.stringify(["my-ai", "BIZ88"]));
    expect(bizKeys).toContain(JSON.stringify(["my-ai-models", "BIZ88"]));
    expect(bizKeys).toContain(JSON.stringify(["my-ai-speed", "BIZ88"]));
    expect(bizKeys).toContain(JSON.stringify(["ai-setup"]));
    bizHook.unmount();

    for (const k of Object.keys(channelHandlers)) delete channelHandlers[k];
    invalidateSpy.mockClear();

    const adminHook = renderHook(
      () => useLiveAppSync({ userId: "ADM1", isAdmin: true, qc }),
      { wrapper },
    );
    expect(channelHandlers["ai_platform_settings"]).toHaveLength(1);
    expect(channelHandlers["ai_access_mode_policy"]).toHaveLength(1);

    act(() => {
      channelHandlers["ai_platform_settings"]?.[0]?.();
      vi.advanceTimersByTime(160);
    });

    const adminKeys = invalidateSpy.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(adminKeys).toContain(JSON.stringify(["ai-setup"]));
    expect(adminKeys).toContain(JSON.stringify(["ai-model-speed"]));
    expect(adminKeys).toContain(JSON.stringify(["ai-access-mgmt"]));

    adminHook.unmount();
    vi.useRealTimers();
  });
});
