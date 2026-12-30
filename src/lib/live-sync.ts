// Centralized multi-tab & cross-device Live Sync registry and event bus.
// Maps operational, CRM, booking, calendar, notification and admin domains to React Query keys
// and safely broadcasts changes via BroadcastChannel, localStorage fallback, and Service Worker sync.
import { useSyncExternalStore } from "react";

export type LiveSyncDomain =
  | "calendar"
  | "tasks"
  | "crm"
  | "leads"
  | "orders"
  | "ops"
  | "shoots"
  | "bookings"
  | "rooms"
  | "loyalty"
  | "notifications"
  | "admin"
  | "logs"
  | "ai"
  | "all";

export const LIVE_SYNC_CHANNEL_NAME = "rgp-live-sync";
export const LIVE_SYNC_STORAGE_KEY = "rgp:live-sync-ping";
export const LIVE_SYNC_LOCAL_EVENT = "rgp:live-sync";
export const CALENDAR_MUTATED_EVENT = "rgp:calendar-mutated";

const CONCRETE_DOMAINS: readonly Exclude<LiveSyncDomain, "all">[] = [
  "calendar",
  "tasks",
  "crm",
  "leads",
  "orders",
  "ops",
  "shoots",
  "bookings",
  "rooms",
  "loyalty",
  "notifications",
  "admin",
  "logs",
  "ai",
];

export const LIVE_SYNC_DOMAINS: readonly LiveSyncDomain[] = [...CONCRETE_DOMAINS, "all"];

const VALID_DOMAIN_SET = new Set<string>([...CONCRETE_DOMAINS, "all"]);

export function isLiveSyncDomain(value: unknown): value is LiveSyncDomain {
  return typeof value === "string" && VALID_DOMAIN_SET.has(value);
}

/**
 * Postgres table -> affected LiveSyncDomain list used by Supabase Realtime subscriptions.
 */
export const REALTIME_TABLE_DOMAIN_MAP: Record<string, LiveSyncDomain[]> = {
  staff_tasks: ["tasks", "calendar"],
  leads: ["leads", "crm", "calendar"],
  crm_activities: ["crm", "leads", "calendar"],
  quotations: ["crm", "leads", "calendar", "ops"],
  appointments: ["bookings", "calendar", "ops"],
  customer_orders: ["orders", "ops"],
  kot_tickets: ["orders", "ops"],
  shop_orders: ["orders", "ops"],
  industry_module_records: ["ops", "shoots", "calendar"],
  studio_shoots: ["shoots", "ops", "calendar"],
  projects: ["ops", "shoots", "calendar"],
  project_items: ["ops", "tasks", "calendar"],
  universal_project_days: ["ops", "shoots", "calendar"],
  universal_project_sessions: ["ops", "shoots", "calendar"],
  workflow_items: ["ops", "tasks", "calendar"],
  workflows: ["ops", "calendar"],
  module_categories: ["ops", "calendar"],
  category_workflow_stages: ["ops", "calendar"],
  business_feature_configs: ["ops", "calendar"],
  room_reservations: ["rooms", "ops", "calendar"],
  rooms: ["rooms", "ops", "calendar"],
  room_bookings: ["rooms", "ops", "calendar"],
  bookings: ["bookings", "calendar", "ops"],
  restaurant_reservations: ["bookings", "ops", "calendar"],
  queue_tokens: ["bookings", "ops"],
  support_tickets: ["ops", "notifications"],
  notifications: ["notifications"],
  staff_members: ["ops", "tasks", "crm", "calendar"],
  leave_requests: ["tasks", "calendar"],
  shifts: ["tasks", "calendar"],
  invoices: ["ops", "crm", "calendar"],
  customers: ["crm", "leads"],
  products: ["ops", "orders"],
  stock_movements: ["ops"],
  stock_levels: ["ops"],
  inventory_items: ["ops"],
  subscription_payments: ["orders", "ops", "admin"],
  business_plans: ["orders", "ops", "admin"],
  subscription_plan_changes: ["orders", "ops", "admin"],
  loyalty_programs: ["loyalty"],
  loyalty_cards: ["loyalty"],
  loyalty_card_events: ["loyalty"],
  loyalty_accounts: ["loyalty"],
  loyalty_account_events: ["loyalty"],
  loyalty_transactions: ["loyalty"],
  loyalty_transactions_ext: ["loyalty"],
  visit_packs: ["loyalty"],
  loyalty_visit_packs: ["loyalty"],
  loyalty_visit_pack_events: ["loyalty"],
  customer_vouchers: ["loyalty"],
  customer_voucher_events: ["loyalty"],
  spin_cards: ["loyalty"],
  loyalty_spin_cards: ["loyalty"],
  challenge_cards: ["loyalty"],
  loyalty_challenge_cards: ["loyalty"],
  wallet_passes: ["loyalty"],
  loyalty_account_wallet_passes: ["loyalty"],
  visit_pack_wallet_passes: ["loyalty"],
  customer_voucher_wallet_passes: ["loyalty"],
  wallet_sync_queue: ["loyalty"],
  loyalty_referrals: ["loyalty"],
  loyalty_gifts: ["loyalty"],
  loyalty_ledger: ["loyalty"],
  customer_points: ["loyalty", "crm"],
  log_cleanup_runs: ["logs"],
  ai_log_cleanup_runs: ["logs"],
  automation_runs: ["logs"],
  webhook_deliveries: ["logs"],
  attendance_qr_events: ["logs"],
  ai_providers: ["ai"],
  ai_provider_keys: ["ai"],
  ai_models: ["ai"],
  ai_model_key_tests: ["ai"],
  ai_feature_routes: ["ai"],
  ai_routes: ["ai"],
  ai_platform_settings: ["ai"],
  business_ai_access: ["ai"],
  ai_access_mode_policy: ["ai"],
  business_ai_branch_settings: ["ai"],
  business_ai_task_settings: ["ai"],
  ai_model_test_runs: ["ai"],
  ai_key_batch_jobs: ["ai"],
};

function keysForSingleDomain(
  domain: Exclude<LiveSyncDomain, "all">,
  businessId: string | null,
  userId: string | null,
): (readonly unknown[])[] {
  switch (domain) {
    case "calendar":
      return businessId
        ? [["role-calendar", businessId], ["staff-assigned-work", businessId]]
        : [];
    case "tasks":
      return [
        ...(businessId
          ? [
              ["staff-tasks", businessId],
              ["role-calendar", businessId],
              ["staff-ops-pulse", businessId],
              ["staff-assigned-work", businessId],
              ["workflows", businessId],
            ]
          : []),
        ["my-day"],
      ];
    case "crm":
    case "leads":
      return businessId
        ? [
            ["leads", businessId],
            ["crm-leads-board", businessId],
            ["crm-refs", businessId],
            ["quotations", businessId],
            ["crm-followups", businessId],
            ["ready-followups", businessId],
            ["crm-activities", businessId],
            ["sales-report", businessId],
            ["work-assigned-leads-count", businessId],
            ["role-calendar", businessId],
            ["customers", businessId],
            ["invoices", businessId],
          ]
        : [];
    case "orders":
      return businessId
        ? [
            ["ops", "orders", businessId],
            ["order-kot-badges", businessId],
            ["ops-suite", businessId],
            ["staff-ops-pulse", businessId],
            ["billing", businessId],
            ["subscription-status", businessId],
            ["entitlements", businessId],
            ["pending-payments", businessId],
            ["dashboard-pending-payments"],
          ]
        : [];
    case "ops":
      return [
        ...(businessId
          ? [
              ["ops-suite", businessId],
              ["staff-ops-pulse", businessId],
              ["role-calendar", businessId],
              ["uni-projects", businessId],
              ["uni-timeline", businessId],
              ["uni-project-team", businessId],
              ["staff-projects", businessId],
              ["staff-assigned-work", businessId],
              ["project-detail"],
              ["records", "projects", businessId],
              ["universal-ops", businessId],
              ["customisation-state", businessId],
              ["mod-cats", businessId],
              ["cwf-stages", businessId],
              ["workflows", businessId],
              ["overview", businessId],
              ["overview-ops", businessId],
              ["stock", businessId],
              ["ops", "menu", businessId],
              ["ops", "tables", businessId],
              ["billing", businessId],
              ["subscription-status", businessId],
              ["entitlements", businessId],
              ["manage", businessId],
            ]
          : []),
        ["workplaces"],
      ];
    case "shoots":
      return businessId
        ? [
            ["ops", "shoots", businessId],
            ["role-calendar", businessId],
            ["universal-ops", businessId],
            ["uni-timeline", businessId],
            ["staff-projects", businessId],
            ["staff-assigned-work", businessId],
          ]
        : [];
    case "bookings":
      return businessId
        ? [
            ["appt-day", businessId],
            ["records", "appointments", businessId],
            ["queue", businessId],
            ["role-calendar", businessId],
          ]
        : [];
    case "rooms":
      return businessId
        ? [
            ["ops", "rooms", businessId],
            ["role-calendar", businessId],
          ]
        : [];
    case "loyalty":
      return [
        ...(businessId
          ? [
              ["loyalty-programs", businessId],
              ["loyalty-cards", businessId],
              ["visit-packs", businessId],
              ["customer-vouchers", businessId],
              ["loyalty-accounts", businessId],
              ["wallet-passes", businessId],
              ["overview", businessId],
              ["manage", businessId],
              ["loyalty", businessId],
              ["stamp-cards", businessId],
              ["stamppass-suite", businessId],
              ["card-holders", businessId],
              ["stamp-referrals", businessId],
              ["unified-wallets", businessId],
              ["business-wallet-passes", businessId],
              ["footfall-engine", businessId],
              ["loyalty-counter-terminals", businessId],
            ]
          : []),
        ["loyalty-account-detail"],
        ["wallet-cards"],
        ["stamp-card"],
        ["owner-wallet-status"],
        ["admin-wallets"],
        ["workplaces"],
      ];
    case "notifications":
      return [
        ...(userId
          ? [
              ["notifications", userId],
              ["notification-unread", userId],
            ]
          : []),
        ["admin-notifications"],
      ];
    case "admin":
      return [
        ["master-bi"],
        ["admin-businesses"],
        ["admin-notifications"],
        ["admin-wallets"],
        ["admin-digital-wallets"],
        ["admin-wallet-status"],
        ["admin-loyalty-overview"],
        ["unified-wallets"],
      ];
    case "logs":
      return [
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
        ...(businessId
          ? [
              ["activity", businessId],
              ["automations", businessId],
              ["webhook-deliveries", businessId],
              ["business-ai", businessId],
              ["smart-nfc-attendance", businessId],
              ["growth", businessId],
              ["redirects", businessId],
            ]
          : []),
      ];
    case "ai":
      return [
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
        ...(businessId
          ? [
              ["my-ai", businessId],
              ["my-ai-overview", businessId],
              ["my-ai-speed", businessId],
              ["my-ai-models", businessId],
              ["my-ai-logs", businessId],
              ["my-ai-custom-policy", businessId],
              ["ai-branches", businessId],
              ["business-ai-task-settings", businessId],
              ["ai-batch-providers", businessId],
              ["ai-batch-history", businessId],
              ["ai-model-run", businessId],
              ["ai-onboarding", businessId],
              ["my-access", businessId],
              ["business-ai", businessId],
              ["setup-ai-guidance", businessId],
              ["ai-settings", businessId],
              ["reply-settings", businessId],
            ]
          : []),
      ];
  }
}

/**
 * Pure, duplicate-free map of LiveSyncDomain(s) to React Query invalidation keys.
 */
export function queryKeysForLiveSync(
  domains: readonly LiveSyncDomain[],
  businessId?: string | null,
  userId?: string | null,
): readonly (readonly unknown[])[] {
  const bid = typeof businessId === "string" && businessId.trim() ? businessId.trim() : null;
  const uid = typeof userId === "string" && userId.trim() ? userId.trim() : null;
  const expanded: Exclude<LiveSyncDomain, "all">[] = [];
  for (const domain of domains) {
    if (domain === "all") {
      expanded.push(...CONCRETE_DOMAINS);
    } else if (VALID_DOMAIN_SET.has(domain)) {
      expanded.push(domain);
    }
  }
  const seen = new Set<string>();
  const out: (readonly unknown[])[] = [];
  for (const domain of expanded) {
    for (const key of keysForSingleDomain(domain, bid, uid)) {
      const sig = JSON.stringify(key);
      if (!seen.has(sig)) {
        seen.add(sig);
        out.push(key);
      }
    }
  }
  return out;
}

export interface LiveSyncEventPayload {
  businessId?: string | null | undefined;
  userId?: string | null | undefined;
  domains: readonly LiveSyncDomain[];
  at: number;
}

export function parseLiveSyncPayload(raw: unknown): LiveSyncEventPayload | null {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    try {
      obj = JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== "object") return null;
  const rec = obj as Record<string, unknown>;
  if (!Array.isArray(rec["domains"])) return null;
  const domains = rec["domains"].filter(isLiveSyncDomain);
  if (domains.length === 0) return null;
  const businessId = typeof rec["businessId"] === "string" ? rec["businessId"] : null;
  const userId = typeof rec["userId"] === "string" ? rec["userId"] : null;
  const at = typeof rec["at"] === "number" && Number.isFinite(rec["at"]) ? rec["at"] : Date.now();
  return { businessId, userId, domains, at };
}

export interface LiveSyncSnapshot {
  lastSyncedAt: number | null;
  lastDomain: LiveSyncDomain | null;
  realtimeConnected: boolean;
  online: boolean;
}

const SERVER_SNAPSHOT: LiveSyncSnapshot = {
  lastSyncedAt: null,
  lastDomain: null,
  realtimeConnected: false,
  online: true,
};

let currentSnapshot: LiveSyncSnapshot = {
  lastSyncedAt: null,
  lastDomain: null,
  realtimeConnected: false,
  online: typeof navigator !== "undefined" ? navigator.onLine !== false : true,
};

const timestampListeners = new Set<() => void>();

function notifySnapshotListeners(): void {
  timestampListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // Ignore individual subscriber errors.
    }
  });
}

export function getLiveSyncSnapshot(): LiveSyncSnapshot {
  return currentSnapshot;
}

export function getServerLiveSyncSnapshot(): LiveSyncSnapshot {
  return SERVER_SNAPSHOT;
}

export function getLastLiveSyncAt(): number | null {
  return currentSnapshot.lastSyncedAt;
}

export function subscribeLiveSyncTimestamp(listener: () => void): () => void {
  timestampListeners.add(listener);
  return () => {
    timestampListeners.delete(listener);
  };
}

export function recordLiveSyncTimestamp(
  domain: LiveSyncDomain | null = null,
  at = Date.now(),
): number {
  const nextDomain = domain ?? currentSnapshot.lastDomain;
  if (currentSnapshot.lastSyncedAt === at && currentSnapshot.lastDomain === nextDomain) {
    return at;
  }
  currentSnapshot = {
    ...currentSnapshot,
    lastSyncedAt: at,
    lastDomain: nextDomain,
  };
  notifySnapshotListeners();
  return at;
}

export function setLiveSyncStatusState(
  patch: Partial<Pick<LiveSyncSnapshot, "realtimeConnected" | "online">>,
): void {
  const nextOnline = patch.online ?? currentSnapshot.online;
  const nextRealtime = patch.realtimeConnected ?? currentSnapshot.realtimeConnected;
  if (
    nextOnline === currentSnapshot.online &&
    nextRealtime === currentSnapshot.realtimeConnected
  ) {
    return;
  }
  currentSnapshot = {
    ...currentSnapshot,
    online: nextOnline,
    realtimeConnected: nextRealtime,
  };
  notifySnapshotListeners();
}

export function useLiveSyncStatus(): LiveSyncSnapshot {
  return useSyncExternalStore(
    subscribeLiveSyncTimestamp,
    getLiveSyncSnapshot,
    getServerLiveSyncSnapshot,
  );
}

/**
 * Compares previous and next cross-device domain stamps and returns only domains whose server stamp changed.
 */
export function diffLiveSyncStamps(
  prev: Readonly<Record<string, string | undefined>>,
  next: Readonly<Record<string, string | undefined>>,
): Exclude<LiveSyncDomain, "all">[] {
  const changed: Exclude<LiveSyncDomain, "all">[] = [];
  for (const domain of CONCRETE_DOMAINS) {
    const prevVal = prev[domain];
    const nextVal = next[domain];
    if (nextVal === undefined) continue;
    if (prevVal !== undefined && prevVal !== nextVal) {
      changed.push(domain);
    }
  }
  return changed;
}

/**
 * Emits a live sync ping across same-tab listeners, BroadcastChannel, localStorage fallback,
 * and Background Sync registration without throwing in unsupported or restricted browsers.
 */
export function emitLiveSync(opts: {
  businessId?: string | null | undefined;
  userId?: string | null | undefined;
  domains: readonly LiveSyncDomain[];
}): void {
  const domains = [...new Set(opts.domains.filter(isLiveSyncDomain))];
  if (domains.length === 0) return;

  const at = Date.now();
  const payload: LiveSyncEventPayload = {
    businessId: opts.businessId ?? null,
    userId: opts.userId ?? null,
    domains,
    at,
  };

  recordLiveSyncTimestamp(domains[0] ?? null, at);

  if (typeof window === "undefined") return;

  try {
    if (typeof BroadcastChannel !== "undefined") {
      const ch = new BroadcastChannel(LIVE_SYNC_CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // BroadcastChannel unavailable or blocked.
  }

  try {
    if (window.localStorage) {
      window.localStorage.setItem(
        LIVE_SYNC_STORAGE_KEY,
        JSON.stringify({ ...payload, nonce: Math.random().toString(36).slice(2, 8) }),
      );
    }
  } catch {
    // Storage blocked or quota exceeded.
  }

  try {
    if (typeof window.dispatchEvent === "function" && typeof CustomEvent !== "undefined") {
      window.dispatchEvent(new CustomEvent(LIVE_SYNC_LOCAL_EVENT, { detail: payload }));
    }
  } catch {
    // CustomEvent unavailable.
  }

  try {
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      try {
        navigator.serviceWorker.controller?.postMessage?.({
          type: "RGP_LIVE_SYNC_PING",
          payload,
        });
      } catch {
        // Service worker controller messaging unavailable.
      }
      if (navigator.serviceWorker?.ready) {
        void Promise.resolve(navigator.serviceWorker.ready)
          .then((reg) => {
            const syncMgr = (
              reg as ServiceWorkerRegistration & {
                sync?: { register?: (tag: string) => Promise<void> };
              }
            )?.sync;
            return syncMgr?.register?.("reviewgeniepro-sync");
          })
          .catch(() => undefined);
      }
    }
  } catch {
    // Background Sync API unavailable.
  }
}
