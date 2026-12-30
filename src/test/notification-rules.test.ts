import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BIZ_ID = "BIZ1234567";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const NOTIF_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const NOTIF_2 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2";
const TABLE_ID = "22222222-2222-4222-8222-222222222222";
const ORDER_1 = "33333333-3333-4333-8333-333333333331";
const ORDER_2 = "33333333-3333-4333-8333-333333333332";

interface QueryLogEntry {
  table: string;
  op: "select" | "insert" | "update" | "delete" | "upsert";
  payload?: unknown;
  filters: { method: string; args: unknown[] }[];
}

const state = vi.hoisted(() => ({
  logs: [] as QueryLogEntry[],
  tableResponder: null as
    | null
    | ((entry: QueryLogEntry) => { data?: unknown; error?: { message: string } | null; count?: number | null }),
  rpcResponder: null as
    | null
    | ((fn: string, args?: Record<string, unknown>) => { data?: unknown; error?: { message: string } | null }),
  clientNotifs: [] as {
    id: string;
    kind: string;
    title: string;
    body: string;
    link: string;
    read_at: string | null;
    created_at: string;
    business_id: string | null;
  }[],
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  navigate: vi.fn(),
}));

function makeQueryBuilder(table: string) {
  const entry: QueryLogEntry = { table, op: "select", filters: [] };
  const chain: Record<string, unknown> = {};
  chain["select"] = (...args: unknown[]) => {
    entry.filters.push({ method: "select", args });
    return chain;
  };
  chain["insert"] = (payload: unknown) => {
    entry.op = "insert";
    entry.payload = payload;
    return chain;
  };
  chain["update"] = (payload: unknown) => {
    entry.op = "update";
    entry.payload = payload;
    return chain;
  };
  chain["upsert"] = (payload: unknown) => {
    entry.op = "upsert";
    entry.payload = payload;
    return chain;
  };
  chain["delete"] = () => {
    entry.op = "delete";
    return chain;
  };
  for (const method of [
    "eq",
    "neq",
    "in",
    "is",
    "not",
    "gte",
    "lte",
    "gt",
    "lt",
    "ilike",
    "or",
    "contains",
    "order",
    "limit",
    "range",
  ]) {
    chain[method] = (...args: unknown[]) => {
      entry.filters.push({ method, args });
      return chain;
    };
  }
  const resolveResult = () => {
    state.logs.push(entry);
    if (state.tableResponder) {
      const res = state.tableResponder(entry);
      return { data: res.data ?? null, error: res.error ?? null, count: res.count ?? null };
    }
    return { data: [], error: null, count: 0 };
  };
  chain["maybeSingle"] = () => Promise.resolve(resolveResult());
  chain["single"] = () => Promise.resolve(resolveResult());
  chain["then"] = (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) =>
    Promise.resolve(resolveResult()).then(onFulfilled, onRejected);
  return chain;
}

const defaultCtx = {
  userId: USER_ID,
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }) },
    rpc: async (fn: string, args?: Record<string, unknown>) =>
      state.rpcResponder ? state.rpcResponder(fn, args) : { data: true, error: null },
    from: (t: string) => makeQueryBuilder(t),
  },
};

vi.mock("@tanstack/react-start", () => ({
  useServerFn: (fn: unknown) => fn,
  createServerFn: () => {
    let validator: ((d: unknown) => unknown) | null = null;
    const chain = {
      middleware: () => chain,
      inputValidator: (fn: (d: unknown) => unknown) => {
        validator = fn;
        return chain;
      },
      handler: (fn: (args: { data: unknown; context: unknown }) => unknown) =>
        async (args?: { data?: unknown; context?: unknown }) => {
          const parsed = validator ? validator(args?.data) : args?.data;
          return fn({ data: parsed, context: args?.context ?? defaultCtx });
        },
    };
    return chain;
  },
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) =>
    createElement("a", { href: to }, children),
  useNavigate: () => state.navigate,
}));

vi.mock("@/integrations/supabase/auth-middleware", () => ({ requireSupabaseAuth: {} }));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: (table: string) => makeQueryBuilder(table),
  },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    channel: () => ({
      on: () => ({ subscribe: () => ({}) }),
    }),
    removeChannel: async () => {},
  },
}));

vi.mock("@/lib/db", () => ({
  db: {
    from: (table: string) => {
      if (table === "notifications") {
        let headMode = false;
        let isUnread = false;
        const c: Record<string, unknown> = {};
        c["select"] = (_cols?: string, opts?: { head?: boolean }) => {
          headMode = Boolean(opts?.head);
          return c;
        };
        c["eq"] = () => c;
        c["is"] = (_col: string, val: unknown) => {
          if (val === null) isUnread = true;
          return c;
        };
        c["order"] = () => c;
        c["limit"] = () => c;
        c["then"] = (res: (v: unknown) => unknown) => {
          if (headMode && isUnread) {
            const count = state.clientNotifs.filter((n) => !n.read_at).length;
            return Promise.resolve({ data: null, error: null, count }).then(res);
          }
          return Promise.resolve({
            data: state.clientNotifs,
            error: null,
            count: state.clientNotifs.length,
          }).then(res);
        };
        return c;
      }
      return makeQueryBuilder(table);
    },
  },
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => state.toastSuccess(...args),
    error: (...args: unknown[]) => state.toastError(...args),
    info: vi.fn(),
  },
}));

vi.mock("@/lib/industry-capabilities.functions", () => ({
  assertBusinessCapability: vi.fn(async () => undefined),
}));

vi.mock("@/components/ops/common", () => ({
  useBusinessLocale: () => ({
    businessName: "Test Bistro",
    currency: "INR",
    symbol: "₹",
    taxLabel: "GST",
    country: "IN",
    locale: "en-IN",
    format: (n: number) => `₹${Number(n).toFixed(2)}`,
  }),
  useBusinessCategoryMeta: () => ({
    businessType: "food_beverage",
    industryCategory: null,
    customBusinessTypeName: null,
    name: "Test Bistro",
    isFood: true,
    defaultIndustryKey: "services" as const,
    defaultBlueprintKeys: ["restaurant"],
  }),
}));

vi.mock("@/components/ops/ThermalPrinterSettingsDialog", () => ({
  ThermalPrinterSettingsDialog: () => null,
}));

vi.mock("@/lib/thermal-printer-client", () => ({
  printThermalKot: vi.fn(),
  printThermalOrder: vi.fn(),
}));

import { NOTIFICATION_KINDS, notificationHref, unreadCount } from "@/lib/notification-rules";
import {
  clearBellNotifications,
  deleteBellNotification,
  markBellNotificationsRead,
} from "@/lib/notifications.functions";
import {
  dismissTableCall,
  getOpsWorkspace,
  getStaffOpsPulse,
  recordPosPayment,
  resolveActiveWaiterCalls,
  updateOrderDispatchStatus,
  updateTableStatus,
} from "@/lib/ops-suite.functions";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { RunnerPassScreen } from "@/components/ops/RunnerDispatchPanel";

function mount(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rendered = render(createElement(QueryClientProvider, { client: qc }, ui));
  return { ...rendered, qc };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.logs = [];
  state.tableResponder = null;
  state.rpcResponder = (fn) => {
    if (fn === "view_as_active_for") return { data: false, error: null };
    return { data: true, error: null };
  };
  state.clientNotifs = [
    {
      id: NOTIF_1,
      kind: "order",
      title: "New table call",
      body: "Table T1 asked for help",
      link: `/manage/${BIZ_ID}?tab=runner_pass`,
      read_at: null,
      created_at: "2026-12-30T06:00:00Z",
      business_id: BIZ_ID,
    },
    {
      id: NOTIF_2,
      kind: "order",
      title: "Earlier alert",
      body: "Already checked",
      link: "",
      read_at: "2026-12-30T05:00:00Z",
      created_at: "2026-12-30T04:00:00Z",
      business_id: BIZ_ID,
    },
  ];
});

afterEach(cleanup);

describe("notifications", () => {
  it("offers separate preferences for access decisions and AI alerts", () => {
    expect(NOTIFICATION_KINDS.some((item) => item.kind === "access_request")).toBe(true);
    expect(NOTIFICATION_KINDS.some((item) => item.kind === "ai_alert")).toBe(true);
  });
  it("counts only unread", () => {
    expect(unreadCount([{ read_at: null }, { read_at: "2026-01-01" }, { read_at: null }])).toBe(2);
  });
  it("follows only same-site links", () => {
    expect(notificationHref("/manage/123456?tab=approvals")).toBe("/manage/123456?tab=approvals");
    expect(notificationHref("https://evil.example")).toBeNull();
    expect(notificationHref("//evil.example")).toBeNull();
    expect(notificationHref("")).toBeNull();
  });
});

describe("bell notification server functions", () => {
  it("deletes a single notification scoped strictly to user_id", async () => {
    state.tableResponder = () => ({ data: [{ id: NOTIF_1 }], error: null });
    const res = await deleteBellNotification({ data: { id: NOTIF_1 } });
    expect(res).toEqual({ ok: true, deleted: 1 });
    const log = state.logs.find((l) => l.table === "notifications" && l.op === "delete");
    expect(log).toBeDefined();
    expect(log?.filters).toContainEqual({ method: "eq", args: ["id", NOTIF_1] });
    expect(log?.filters).toContainEqual({ method: "eq", args: ["user_id", USER_ID] });
  });

  it("clears read or all notifications scoped strictly to user_id", async () => {
    state.tableResponder = () => ({ data: [{ id: NOTIF_2 }], error: null });
    const readRes = await clearBellNotifications({ data: { mode: "read" } });
    expect(readRes).toEqual({ ok: true, deleted: 1 });
    const readLog = state.logs[0];
    expect(readLog?.filters).toContainEqual({ method: "eq", args: ["user_id", USER_ID] });
    expect(readLog?.filters).toContainEqual({ method: "not", args: ["read_at", "is", null] });

    state.logs = [];
    state.tableResponder = () => ({ data: [{ id: NOTIF_1 }, { id: NOTIF_2 }], error: null });
    const allRes = await clearBellNotifications({ data: { mode: "all" } });
    expect(allRes).toEqual({ ok: true, deleted: 2 });
    const allLog = state.logs[0];
    expect(allLog?.filters).toContainEqual({ method: "eq", args: ["user_id", USER_ID] });
    expect(allLog?.filters.some((f) => f.method === "not")).toBe(false);
  });

  it("marks one or all unread notifications as read via supabaseAdmin", async () => {
    state.tableResponder = () => ({ data: [{ id: NOTIF_1 }], error: null });
    const singleRes = await markBellNotificationsRead({ data: { id: NOTIF_1 } });
    expect(singleRes.ok).toBe(true);
    expect(singleRes.updated).toBe(1);
    const singleLog = state.logs[0];
    expect(singleLog?.op).toBe("update");
    expect(singleLog?.filters).toContainEqual({ method: "eq", args: ["user_id", USER_ID] });
    expect(singleLog?.filters).toContainEqual({ method: "eq", args: ["id", NOTIF_1] });
    expect(singleLog?.filters).toContainEqual({ method: "is", args: ["read_at", null] });

    state.logs = [];
    const allRes = await markBellNotificationsRead({ data: {} });
    expect(allRes.ok).toBe(true);
    const allLog = state.logs[0];
    expect(allLog?.filters.some((f) => f.method === "eq" && f.args[0] === "id")).toBe(false);
  });
});

describe("NotificationBell UI", () => {
  it("renders per-card Delete & Mark read buttons and routes actions through server functions", async () => {
    state.tableResponder = (entry) => {
      if (entry.table === "notifications" && entry.op === "delete") {
        state.clientNotifs = state.clientNotifs.filter(
          (n) => !entry.filters.some((f) => f.method === "eq" && f.args[0] === "id" && f.args[1] === n.id),
        );
        return { data: [{ id: NOTIF_1 }], error: null };
      }
      if (entry.table === "notifications" && entry.op === "update") {
        return { data: [{ id: NOTIF_1 }], error: null };
      }
      return { data: [], error: null };
    };

    mount(createElement(NotificationBell, { userId: USER_ID }));
    fireEvent.click(await screen.findByRole("button", { name: /Notifications/i }));

    await waitFor(() => expect(screen.getByText("New table call")).toBeInTheDocument());
    expect(screen.getAllByRole("button", { name: "Delete notification" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Mark notification as read" })).toHaveLength(1);

    // Individual Delete button calls server delete and removes the item without navigating
    fireEvent.click(screen.getAllByRole("button", { name: "Delete notification" })[0]!);
    await waitFor(() => expect(screen.queryByText("New table call")).not.toBeInTheDocument());
    expect(state.navigate).not.toHaveBeenCalled();
    expect(state.toastSuccess).toHaveBeenCalledWith("Notification deleted");
  });

  it("shows error toast when server deletion fails", async () => {
    state.tableResponder = (entry) => {
      if (entry.table === "notifications" && entry.op === "delete") {
        return { data: null, error: { message: "Delete failed on server" } };
      }
      return { data: [], error: null };
    };

    mount(createElement(NotificationBell, { userId: USER_ID }));
    fireEvent.click(await screen.findByRole("button", { name: /Notifications/i }));
    await waitFor(() => expect(screen.getByText("New table call")).toBeInTheDocument());

    fireEvent.click(screen.getAllByRole("button", { name: "Delete notification" })[0]!);
    await waitFor(() => expect(state.toastError).toHaveBeenCalledWith("Delete failed on server"));
    expect(screen.getByText("New table call")).toBeInTheDocument();
  });
});

describe("resolveActiveWaiterCalls", () => {
  it("ignores waiter_assistance on cancelled or completed+paid orders unless raised strictly later", () => {
    const out = resolveActiveWaiterCalls({
      tables: [],
      orders: [
        {
          id: "o-cancelled",
          table_id: TABLE_ID,
          table_label: "T1",
          status: "cancelled",
          payment_status: "unpaid",
          created_at: "2026-12-30T05:00:00Z",
          updated_at: "2026-12-30T05:10:00Z",
        },
        {
          id: "o-paid",
          table_id: TABLE_ID,
          table_label: "T1",
          status: "completed",
          payment_status: "paid",
          created_at: "2026-12-30T05:00:00Z",
          updated_at: "2026-12-30T05:20:00Z",
        },
        {
          id: "o-comp-unpaid",
          table_id: TABLE_ID,
          table_label: "T1",
          status: "completed",
          payment_status: "unpaid",
          created_at: "2026-12-30T05:00:00Z",
          updated_at: "2026-12-30T05:30:00Z",
        },
        {
          id: "o-open",
          table_id: TABLE_ID,
          table_label: "T1",
          status: "preparing",
          payment_status: "unpaid",
          created_at: "2026-12-30T06:00:00Z",
        },
      ],
      callEvents: [
        { id: "ev-1", order_id: "o-cancelled", detail: "Cancelled", created_at: "2026-12-30T05:05:00Z" },
        { id: "ev-2", order_id: "o-paid", detail: "Paid", created_at: "2026-12-30T05:15:00Z" },
        { id: "ev-3", order_id: "o-comp-unpaid", detail: "Before complete", created_at: "2026-12-30T05:25:00Z" },
        { id: "ev-4", order_id: "o-comp-unpaid", detail: "After complete", created_at: "2026-12-30T05:35:00Z" },
        { id: "ev-5", order_id: "o-open", detail: "Open call", created_at: "2026-12-30T06:05:00Z" },
      ],
      ackEvents: [],
    });

    expect(out.map((c) => c.id)).toEqual(["ev-4", "ev-5"]);
  });

  it("drops stale bill_requested alerts when all table orders are completed+paid prior to or at settlement", () => {
    const stale = resolveActiveWaiterCalls({
      tables: [{ id: TABLE_ID, label: "T1", status: "bill_requested", updated_at: "2026-12-30T05:10:00Z" }],
      orders: [
        {
          id: ORDER_1,
          table_id: TABLE_ID,
          table_label: "T1",
          status: "completed",
          payment_status: "paid",
          created_at: "2026-12-30T05:00:00Z",
          updated_at: "2026-12-30T05:20:00Z",
        },
      ],
      callEvents: [],
      ackEvents: [],
    });
    expect(stale).toEqual([]);

    // Explicit bill request strictly after completion stays visible so staff can dismiss it
    const explicitAfter = resolveActiveWaiterCalls({
      tables: [{ id: TABLE_ID, label: "T1", status: "bill_requested", updated_at: "2026-12-30T05:30:00Z" }],
      orders: [
        {
          id: ORDER_1,
          table_id: TABLE_ID,
          table_label: "T1",
          status: "completed",
          payment_status: "paid",
          created_at: "2026-12-30T05:00:00Z",
          updated_at: "2026-12-30T05:20:00Z",
        },
      ],
      callEvents: [],
      ackEvents: [],
    });
    expect(explicitAfter).toHaveLength(1);
    expect(explicitAfter[0]?.kind).toBe("bill_requested");
  });
});

describe("ops-suite call dismissal and auto-resolution", () => {
  it("dismissTableCall acks direct & table calls and resets payment_pending table status only when requested", async () => {
    state.tableResponder = (entry) => {
      if (entry.table === "customer_orders" && entry.op === "select") {
        return { data: [{ id: ORDER_1 }, { id: ORDER_2 }], error: null };
      }
      if (entry.table === "order_status_events" && entry.op === "select") {
        const isCallQuery = entry.filters.some(
          (f) => f.method === "eq" && f.args[0] === "event_type" && f.args[1] === "waiter_assistance",
        );
        return {
          data: isCallQuery
            ? [{ order_id: ORDER_2, created_at: "2026-12-30T06:00:00Z" }]
            : [],
          error: null,
        };
      }
      if (entry.table === "dining_tables" && entry.op === "select") {
        return { data: { id: TABLE_ID, status: "payment_pending" }, error: null };
      }
      return { data: [], error: null };
    };

    const res = await dismissTableCall({
      data: {
        businessId: BIZ_ID,
        orderId: ORDER_1,
        tableId: TABLE_ID,
        kind: "payment_pending",
        clearTableStatus: true,
        nextTableStatus: "available",
      },
    });
    expect(res).toEqual({ ok: true, acknowledgedOrders: 2, tableCleared: true });

    const ackIns = state.logs.find(
      (l) => l.table === "order_status_events" && l.op === "insert",
    );
    expect(ackIns?.payload).toEqual([
      expect.objectContaining({ order_id: ORDER_1, event_type: "waiter_call_ack" }),
      expect.objectContaining({ order_id: ORDER_2, event_type: "waiter_call_ack" }),
    ]);

    const tblUpd = state.logs.find((l) => l.table === "dining_tables" && l.op === "update");
    expect(tblUpd?.payload).toMatchObject({
      status: "available",
      current_guests: 0,
      merged_into_id: null,
    });

    // Pure waiter_assistance with clearTableStatus: false preserves active occupied table
    state.logs = [];
    state.tableResponder = (entry) => {
      if (entry.table === "customer_orders" && entry.op === "select") {
        return { data: [{ id: ORDER_1 }], error: null };
      }
      if (entry.table === "dining_tables" && entry.op === "select") {
        return { data: { id: TABLE_ID, status: "occupied" }, error: null };
      }
      return { data: [], error: null };
    };
    const helpRes = await dismissTableCall({
      data: {
        businessId: BIZ_ID,
        orderId: ORDER_1,
        tableId: TABLE_ID,
        kind: "waiter_assistance",
        clearTableStatus: false,
      },
    });
    expect(helpRes).toEqual({ ok: true, acknowledgedOrders: 1, tableCleared: false });
    expect(state.logs.some((l) => l.table === "dining_tables" && l.op === "update")).toBe(false);
  });

  it("updateOrderDispatchStatus auto-acks pending calls and avoids trapping tables in bill_requested", async () => {
    state.tableResponder = (entry) => {
      if (entry.table === "customer_orders" && entry.op === "select") {
        const isSingle = entry.filters.some((f) => f.method === "eq" && f.args[0] === "id");
        if (isSingle) {
          return {
            data: { id: ORDER_1, status: "served", table_id: TABLE_ID, payment_status: "paid" },
            error: null,
          };
        }
        const isActiveRemaining = entry.filters.some((f) => f.method === "not");
        if (isActiveRemaining) return { data: [], error: null };
        return { data: [{ id: ORDER_1, status: "completed", payment_status: "paid" }], error: null };
      }
      if (entry.table === "order_status_events" && entry.op === "select") {
        const isCall = entry.filters.some(
          (f) => f.method === "eq" && f.args[0] === "event_type" && f.args[1] === "waiter_assistance",
        );
        return {
          data: isCall ? [{ order_id: ORDER_1, created_at: "2026-12-30T06:00:00Z" }] : [],
          error: null,
        };
      }
      if (entry.table === "dining_tables" && entry.op === "select") {
        return { data: { id: TABLE_ID, status: "bill_requested" }, error: null };
      }
      return { data: [], error: null };
    };

    await updateOrderDispatchStatus({
      data: { businessId: BIZ_ID, orderId: ORDER_1, status: "completed" },
    });

    const ackIns = state.logs.find(
      (l) =>
        l.table === "order_status_events" &&
        l.op === "insert" &&
        Array.isArray(l.payload),
    );
    expect(ackIns?.payload).toEqual([
      expect.objectContaining({ order_id: ORDER_1, event_type: "waiter_call_ack" }),
    ]);

    const tblUpd = state.logs.find((l) => l.table === "dining_tables" && l.op === "update");
    expect(tblUpd?.payload).toMatchObject({
      status: "available",
      current_guests: 0,
      merged_into_id: null,
    });
  });

  it("updateTableStatus and recordPosPayment auto-ack pending waiter_assistance events", async () => {
    state.tableResponder = (entry) => {
      if (entry.table === "customer_orders" && entry.op === "select") {
        return { data: [{ id: ORDER_1 }], error: null };
      }
      if (entry.table === "order_status_events" && entry.op === "select") {
        const isCall = entry.filters.some(
          (f) => f.method === "eq" && f.args[0] === "event_type" && f.args[1] === "waiter_assistance",
        );
        return {
          data: isCall ? [{ order_id: ORDER_1, created_at: "2026-12-30T06:00:00Z" }] : [],
          error: null,
        };
      }
      return { data: [], error: null };
    };

    await updateTableStatus({
      data: { businessId: BIZ_ID, tableId: TABLE_ID, status: "available" },
    });
    expect(
      state.logs.some(
        (l) =>
          l.table === "order_status_events" &&
          l.op === "insert" &&
          Array.isArray(l.payload) &&
          l.payload.some((p: Record<string, unknown>) => p["event_type"] === "waiter_call_ack"),
      ),
    ).toBe(true);

    // recordPosPayment auto-ack when paid
    state.logs = [];
    state.tableResponder = (entry) => {
      if (entry.table === "customer_orders" && entry.op === "select") {
        const isSingle = entry.filters.some((f) => f.method === "eq" && f.args[0] === "id");
        if (isSingle) {
          return {
            data: {
              id: ORDER_1,
              order_no: 101,
              table_id: TABLE_ID,
              status: "served",
              grand_total: 250,
              subtotal: 250,
              invoice_id: null,
              inventory_deducted_at: "2026-12-30T06:00:00Z",
              loyalty_awarded_at: "2026-12-30T06:00:00Z",
              customer_id: null,
              items: [],
            },
            error: null,
          };
        }
        return { data: [], error: null };
      }
      if (entry.table === "pos_payments" && entry.op === "select") {
        return { data: [{ amount: 250, status: "verified" }], error: null };
      }
      if (entry.table === "order_status_events" && entry.op === "select") {
        const isCall = entry.filters.some(
          (f) => f.method === "eq" && f.args[0] === "event_type" && f.args[1] === "waiter_assistance",
        );
        return {
          data: isCall ? [{ order_id: ORDER_1, created_at: "2026-12-30T06:00:00Z" }] : [],
          error: null,
        };
      }
      return { data: null, error: null };
    };

    await recordPosPayment({
      data: {
        businessId: BIZ_ID,
        orderId: ORDER_1,
        method: "upi",
        amount: 250,
        idempotencyKey: "pay-test-1234",
      },
    });
    expect(
      state.logs.some(
        (l) =>
          l.table === "order_status_events" &&
          l.op === "insert" &&
          Array.isArray(l.payload) &&
          l.payload.some((p: Record<string, unknown>) => p["event_type"] === "waiter_call_ack"),
      ),
    ).toBe(true);
  });

  it("RunnerPassScreen renders Delete/Clear actions on calls and payment_pending table cards", async () => {
    state.tableResponder = (entry) => {
      if (entry.table === "dining_tables" && entry.op === "select") {
        const isSingle = entry.filters.some((f) => f.method === "eq" && f.args[0] === "id");
        if (isSingle) return { data: { id: TABLE_ID, status: "payment_pending" }, error: null };
        return {
          data: [
            {
              id: TABLE_ID,
              business_id: BIZ_ID,
              branch_id: null,
              floor_id: null,
              label: "T1",
              token: "tok12345678",
              section_name: "Main",
              shape: "square",
              capacity: 4,
              pos_x: 0,
              pos_y: 0,
              status: "payment_pending",
              current_guests: 2,
              assigned_staff_id: null,
              service_charge_pct: 0,
              merged_into_id: null,
              is_active: true,
              updated_at: "2026-12-30T06:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (entry.table === "customer_orders" && entry.op === "select") {
        return {
          data: [
            {
              id: ORDER_1,
              business_id: BIZ_ID,
              order_no: 105,
              branch_id: null,
              table_id: TABLE_ID,
              session_id: null,
              table_label: "T1",
              customer_id: null,
              customer_name: "Walk-in",
              customer_phone: "",
              order_type: "dine_in",
              mode: "dine_in",
              items: [],
              subtotal: 100,
              discount: 0,
              service_charge: 0,
              cgst: 0,
              sgst: 0,
              igst: 0,
              tax_total: 0,
              grand_total: 100,
              status: "served",
              payment_status: "unpaid",
              invoice_id: null,
              inventory_deducted_at: null,
              loyalty_awarded_at: null,
              note: "",
              created_at: "2026-12-30T05:50:00Z",
              updated_at: "2026-12-30T05:55:00Z",
            },
          ],
          error: null,
        };
      }
      if (entry.table === "order_status_events" && entry.op === "select") {
        const isCall = entry.filters.some(
          (f) => f.method === "eq" && f.args[0] === "event_type" && f.args[1] === "waiter_assistance",
        );
        return {
          data: isCall
            ? [
                {
                  id: "ev-live-1",
                  order_id: ORDER_1,
                  event_type: "waiter_assistance",
                  detail: "Table T1: Waiter assistance requested",
                  created_at: "2026-12-30T06:00:00Z",
                },
              ]
            : [],
          error: null,
        };
      }
      if (entry.table === "tax_configurations" || entry.table === "platform_ops_modules") {
        return { data: null, error: null };
      }
      return { data: [], error: null };
    };

    // Smoke-check getOpsWorkspace & getStaffOpsPulse parity
    const ws = await getOpsWorkspace({ data: { businessId: BIZ_ID } });
    expect(ws.waiterCalls).toHaveLength(1);
    const pulse = await getStaffOpsPulse({ data: { businessId: BIZ_ID } });
    expect(pulse.waiterCalls).toBe(1);

    mount(createElement(RunnerPassScreen, { businessId: BIZ_ID, perms: { all: true, perms: [] } }));
    await waitFor(() => expect(screen.getByText("Table T1")).toBeInTheDocument());
    expect(screen.getByText("Payment pending")).toBeInTheDocument();

    // Waiter call has Delete button
    expect(screen.getByRole("button", { name: "Delete call for Table T1" })).toBeInTheDocument();

    // Table T1: Payment pending has "Clear & mark available" and "Mark cleaning"
    const clearBtn = screen.getByRole("button", { name: /Clear & mark available/i });
    expect(screen.getByRole("button", { name: /Mark cleaning/i })).toBeInTheDocument();
    fireEvent.click(clearBtn);

    await waitFor(() =>
      expect(state.toastSuccess).toHaveBeenCalledWith("Table cleared & available"),
    );
    expect(
      state.logs.some(
        (l) =>
          l.table === "dining_tables" &&
          l.op === "update" &&
          (l.payload as Record<string, unknown>)["status"] === "available",
      ),
    ).toBe(true);
  });
});
