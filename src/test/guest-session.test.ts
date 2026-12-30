import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  clearGuestSession,
  clearGuestShopOrders,
  getOrCreateGuestSession,
  guestCacheKey,
  guestCookieName,
  MAX_COOKIE_VALUE_BYTES,
  MAX_GUEST_ORDERS,
  parseGuestSession,
  readGuestSession,
  readGuestShopOrders,
  recordGuestOrder,
  recordGuestShopOrder,
  removeGuestOrder,
  serializeGuestSessionCookie,
  summarizeApplicableGuestBill,
  updateGuestProfile,
  type GuestBillOrderRow,
} from "@/lib/guest-session";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return [...store.keys()][index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function clearAllCookies(): void {
  const cookies = document.cookie ? document.cookie.split(";") : [];
  for (const c of cookies) {
    const eq = c.indexOf("=");
    const name = (eq > -1 ? c.slice(0, eq) : c).trim();
    if (name) {
      document.cookie = `${name}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
    }
  }
}

function makeUuid(n: number): string {
  const hex = n.toString(16).padStart(12, "0");
  return `00000000-0000-4000-8000-${hex}`;
}

function makeToken(n: number): string {
  return n.toString(16).padStart(32, "a");
}

describe("guest-session cache & cookies", () => {
  const origLocalStorageDesc = Object.getOwnPropertyDescriptor(window, "localStorage");

  beforeEach(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      writable: true,
      value: createMemoryStorage(),
    });
    clearAllCookies();
  });

  afterEach(() => {
    clearAllCookies();
    if (origLocalStorageDesc) {
      Object.defineProperty(window, "localStorage", origLocalStorageDesc);
    }
  });

  it("creates business-scoped guest session in both localStorage and document.cookie", () => {
    const bizA = getOrCreateGuestSession("BIZ0000001", { tableToken: "tbl-a1" });
    const bizB = getOrCreateGuestSession("BIZ0000002");

    expect(bizA.guestId).toMatch(/^GST-[A-Z0-9]+$/);
    expect(bizA.businessId).toBe("BIZ0000001");
    expect(bizA.tableToken).toBe("tbl-a1");
    expect(bizB.guestId).not.toBe(bizA.guestId);

    expect(window.localStorage.getItem(guestCacheKey("BIZ0000001"))).toBeTruthy();
    expect(window.localStorage.getItem(guestCacheKey("BIZ0000002"))).toBeTruthy();
    expect(document.cookie).toContain(`${guestCookieName("BIZ0000001")}=`);
    expect(document.cookie).toContain(`${guestCookieName("BIZ0000002")}=`);
  });

  it("hydrates from cookie when localStorage cache is empty or corrupt and writes back to cache", () => {
    const created = recordGuestOrder(
      "BIZ0000001",
      {
        orderId: makeUuid(1),
        orderToken: makeToken(1),
        placedAt: "2026-12-30T06:00:00.000Z",
        tableLabel: "T-04",
      },
      {
        customerName: "Asha Rao",
        customerPhone: "9876543210",
        customerAddress: "12 MG Road",
      },
    );

    // Wipe cache only, leaving cookie intact
    window.localStorage.removeItem(guestCacheKey("BIZ0000001"));
    expect(window.localStorage.getItem(guestCacheKey("BIZ0000001"))).toBeNull();

    const hydrated = readGuestSession("BIZ0000001");
    expect(hydrated).not.toBeNull();
    expect(hydrated?.guestId).toBe(created.guestId);
    expect(hydrated?.customerName).toBe("Asha Rao");
    expect(hydrated?.customerPhone).toBe("9876543210");
    expect(hydrated?.customerAddress).toBe("12 MG Road");
    expect(hydrated?.orders).toHaveLength(1);
    expect(hydrated?.orders[0]?.tableLabel).toBe("T-04");

    // Re-hydrated into localStorage cache
    expect(window.localStorage.getItem(guestCacheKey("BIZ0000001"))).toBeTruthy();

    // Corrupt cache also falls back to cookie
    window.localStorage.setItem(guestCacheKey("BIZ0000001"), "{broken json");
    const recovered = readGuestSession("BIZ0000001");
    expect(recovered?.guestId).toBe(created.guestId);
  });

  it("deduplicates repeated orderIds, preserves profile when blank patch passed, and caps at 15 orders", () => {
    updateGuestProfile("BIZ0000001", {
      customerName: "Vikram",
      customerPhone: "9988776655",
    });

    for (let i = 1; i <= 18; i++) {
      recordGuestOrder(
        "BIZ0000001",
        {
          orderId: makeUuid(i),
          orderToken: makeToken(i),
          placedAt: `2026-12-30T06:${String(i).padStart(2, "0")}:00.000Z`,
          tableLabel: `T-${i}`,
        },
        { customerName: "", customerPhone: "" },
      );
    }

    // Re-record order #5 with updated table label -> should deduplicate and move to front
    const latest = recordGuestOrder("BIZ0000001", {
      orderId: makeUuid(5),
      orderToken: makeToken(5),
      placedAt: "2026-12-30T07:00:00.000Z",
      tableLabel: "T-VIP",
    });

    expect(latest.customerName).toBe("Vikram");
    expect(latest.customerPhone).toBe("9988776655");
    expect(latest.orders).toHaveLength(MAX_GUEST_ORDERS);
    expect(latest.orders[0]?.orderId).toBe(makeUuid(5));
    expect(latest.orders[0]?.tableLabel).toBe("T-VIP");
    expect(latest.orders.filter((o) => o.orderId === makeUuid(5))).toHaveLength(1);

    // Cookie serialized size stays safely under 3KB
    const encodedCookie = serializeGuestSessionCookie(latest);
    expect(encodedCookie.length).toBeLessThanOrEqual(MAX_COOKIE_VALUE_BYTES);
  });

  it("removes a single tracked order and clears both cache & cookie on clearGuestSession", () => {
    recordGuestOrder("BIZ0000001", {
      orderId: makeUuid(1),
      orderToken: makeToken(1),
      placedAt: "2026-12-30T06:00:00.000Z",
    });
    recordGuestOrder("BIZ0000001", {
      orderId: makeUuid(2),
      orderToken: makeToken(2),
      placedAt: "2026-12-30T06:05:00.000Z",
    });

    const afterRemove = removeGuestOrder("BIZ0000001", makeUuid(1));
    expect(afterRemove?.orders.map((o) => o.orderId)).toEqual([makeUuid(2)]);

    clearGuestSession("BIZ0000001");
    expect(window.localStorage.getItem(guestCacheKey("BIZ0000001"))).toBeNull();
    expect(document.cookie).not.toContain(`${guestCookieName("BIZ0000001")}=`);
    expect(readGuestSession("BIZ0000001")).toBeNull();
  });

  it("rejects mismatched businessId or malformed session JSON in parseGuestSession", () => {
    const sess = getOrCreateGuestSession("BIZ0000001");
    const raw = JSON.stringify(sess);
    expect(parseGuestSession(raw, "BIZ0000001")?.guestId).toBe(sess.guestId);
    expect(parseGuestSession(raw, "BIZ9999999")).toBeNull();
    expect(parseGuestSession("not-json", "BIZ0000001")).toBeNull();
    expect(parseGuestSession(null, "BIZ0000001")).toBeNull();
  });

  it("tracks, deduplicates, and clears online store guest shop orders cleanly", () => {
    expect(readGuestShopOrders("BIZ0000001")).toEqual([]);
    recordGuestShopOrder("BIZ0000001", {
      orderId: makeUuid(1),
      orderToken: makeToken(1),
      placedAt: "2026-12-30T07:00:00.000Z",
    });
    const list = recordGuestShopOrder("BIZ0000001", {
      orderId: makeUuid(2),
      orderToken: makeToken(2),
      placedAt: "2026-12-30T07:05:00.000Z",
    });
    expect(list.map((o) => o.orderId)).toEqual([makeUuid(2), makeUuid(1)]);
    expect(readGuestShopOrders("BIZ0000001")).toHaveLength(2);

    clearGuestShopOrders("BIZ0000001");
    expect(readGuestShopOrders("BIZ0000001")).toEqual([]);
  });
});

describe("summarizeApplicableGuestBill", () => {
  const baseOrder = (overrides: Partial<GuestBillOrderRow>): GuestBillOrderRow => ({
    id: makeUuid(1),
    order_no: 101,
    status: "placed",
    payment_status: "unpaid",
    subtotal: 200,
    tax_total: 10,
    grand_total: 210,
    items: [{ name: "Masala Dosa", qty: 2, price: 100 }],
    created_at: "2026-12-30T06:00:00.000Z",
    mode: "dine_in",
    table_label: "T-01",
    token: makeToken(1),
    ...overrides,
  });

  it("includes unpaid active/served/completed-unpaid orders and excludes paid and cancelled orders", () => {
    const orders: GuestBillOrderRow[] = [
      baseOrder({ id: makeUuid(1), order_no: 101, status: "placed", payment_status: "unpaid", subtotal: 200, tax_total: 10, grand_total: 210 }),
      baseOrder({ id: makeUuid(2), order_no: 102, status: "preparing", payment_status: "unpaid", subtotal: 100, tax_total: 5, grand_total: 105 }),
      baseOrder({ id: makeUuid(3), order_no: 103, status: "served", payment_status: "unpaid", subtotal: 150, tax_total: 7.5, grand_total: 157.5 }),
      baseOrder({ id: makeUuid(4), order_no: 104, status: "completed", payment_status: "paid", subtotal: 300, tax_total: 15, grand_total: 315 }),
      baseOrder({ id: makeUuid(5), order_no: 105, status: "cancelled", payment_status: "unpaid", subtotal: 400, tax_total: 20, grand_total: 420 }),
      baseOrder({ id: makeUuid(6), order_no: 106, status: "completed", payment_status: "unpaid", subtotal: 50, tax_total: 2.5, grand_total: 52.5 }),
      baseOrder({ id: makeUuid(7), order_no: 107, status: "completed", payment_status: "refunded", subtotal: 90, tax_total: 4.5, grand_total: 94.5 }),
    ];

    const summary = summarizeApplicableGuestBill(orders);

    expect(summary.applicableOrders.map((o) => o.order_no)).toEqual([101, 102, 103, 106]);
    expect(summary.settledOrders.map((o) => o.order_no)).toEqual([104, 107]);
    expect(summary.cancelledOrders.map((o) => o.order_no)).toEqual([105]);
    expect(summary.activeInProgressCount).toBe(3);
    expect(summary.completedUnpaidCount).toBe(1);
    expect(summary.applicableSubtotal).toBe(500);
    expect(summary.applicableTax).toBe(25);
    expect(summary.applicableTotal).toBe(525);
    expect(summary.paidTotal).toBe(315);
  });

  it("respects partial payment balance_due and grand_total fallback", () => {
    const orders: GuestBillOrderRow[] = [
      baseOrder({
        id: makeUuid(10),
        order_no: 201,
        status: "served",
        payment_status: "partial",
        subtotal: 500,
        tax_total: 25,
        grand_total: 525,
        paid_amount: 200,
        balance_due: 325,
      }),
      baseOrder({
        id: makeUuid(11),
        order_no: 202,
        status: "placed",
        payment_status: "unpaid",
        subtotal: 120,
        tax_total: 6,
        grand_total: 0,
      }),
    ];

    const summary = summarizeApplicableGuestBill(orders);
    expect(summary.applicableTotal).toBe(451);
    expect(summary.applicableSubtotal).toBe(620);
    expect(summary.applicableTax).toBe(31);
  });
});
