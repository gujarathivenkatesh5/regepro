import { describe, expect, it } from "vitest";
import {
  buildOrderContentKey,
  evaluateOrderIntervalGap,
  extractItemsSignatureFromOrderRow,
  makeOrderRequestId,
  normalizeOrderItemsSignature,
  normalizeOrderPhone,
  ORDER_PUBLIC_MIN_INTERVAL_SEC,
  ORDER_SAME_PAYLOAD_INTERVAL_SEC,
} from "@/lib/order-dedup";

describe("order deduplication & interval gap rules", () => {
  it("normalizes and merges order line items deterministically regardless of array order", () => {
    const a = normalizeOrderItemsSignature([
      { id: "item-b", qty: 1 },
      { id: "item-a", qty: 2 },
    ]);
    const b = normalizeOrderItemsSignature([
      { id: "item-a", qty: 1 },
      { id: "item-b", qty: 1 },
      { id: "item-a", qty: 1 },
    ]);
    expect(a).toBe(b);
    expect(extractItemsSignatureFromOrderRow([{ product_id: "item-a", qty: 2 }, { id: "item-b", qty: 1 }])).toBe(a);
  });

  it("normalizes phones across +91 / formatting variants", () => {
    expect(normalizeOrderPhone("+91 98765 43210")).toBe("9876543210");
    expect(normalizeOrderPhone("9876543210")).toBe("9876543210");
    expect(normalizeOrderPhone("")).toBe("");
  });

  it("blocks identical repeated orders within 60s for the same table or phone", () => {
    const now = 1_700_000_060_000;
    const sig = normalizeOrderItemsSignature([{ id: "dosa", qty: 2 }]);
    const res = evaluateOrderIntervalGap({
      recentOrders: [
        {
          id: "ord-1",
          orderNo: 108,
          createdAt: new Date(now - 22_000).toISOString(),
          status: "placed",
          mode: "dine_in",
          tableKey: "tbl-5",
          itemsSignature: sig,
          note: "Less spicy",
        },
      ],
      incomingItemsSignature: sig,
      incomingMode: "dine_in",
      incomingNote: "  less spicy ",
      incomingTableKey: "tbl-5",
      incomingActorKey: "other-phone-friend",
      minActorIntervalSec: ORDER_PUBLIC_MIN_INTERVAL_SEC,
      sameOrderIntervalSec: ORDER_SAME_PAYLOAD_INTERVAL_SEC,
      nowMs: now,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("duplicate_same_order");
      expect(res.retryAfterSec).toBe(38);
      expect(res.matchedOrderNo).toBe(108);
    }
  });

  it("enforces interval cooldown when same visitor/phone orders different items too quickly", () => {
    const now = 1_700_000_060_000;
    const res = evaluateOrderIntervalGap({
      recentOrders: [
        {
          id: "ord-1",
          orderNo: 109,
          createdAt: new Date(now - 6_000).toISOString(),
          status: "accepted",
          mode: "takeaway",
          phone: "+91 98765-43210",
          itemsSignature: normalizeOrderItemsSignature([{ id: "idli", qty: 1 }]),
        },
      ],
      incomingItemsSignature: normalizeOrderItemsSignature([{ id: "coffee", qty: 2 }]),
      incomingMode: "takeaway",
      incomingPhone: "9876543210",
      minActorIntervalSec: 15,
      sameOrderIntervalSec: 60,
      nowMs: now,
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.reason).toBe("interval_cooldown");
      expect(res.retryAfterSec).toBe(9);
    }
  });

  it("allows different friends at the same table to order different items without cooldown interference", () => {
    const now = 1_700_000_060_000;
    const res = evaluateOrderIntervalGap({
      recentOrders: [
        {
          id: "ord-1",
          orderNo: 110,
          createdAt: new Date(now - 4_000).toISOString(),
          status: "placed",
          mode: "dine_in",
          tableKey: "tbl-3",
          phone: "9999911111",
          actorKey: "visitor-A",
          itemsSignature: normalizeOrderItemsSignature([{ id: "biryani", qty: 1 }]),
        },
      ],
      incomingItemsSignature: normalizeOrderItemsSignature([{ id: "lassi", qty: 1 }]),
      incomingMode: "dine_in",
      incomingTableKey: "tbl-3",
      incomingPhone: "8888822222",
      incomingActorKey: "visitor-B",
      minActorIntervalSec: 15,
      sameOrderIntervalSec: 60,
      nowMs: now,
    });
    expect(res.ok).toBe(true);
  });

  it("ignores cancelled orders when checking interval gaps and allows re-ordering after cooldown", () => {
    const now = 1_700_000_120_000;
    const sig = normalizeOrderItemsSignature([{ id: "tea", qty: 2 }]);
    const cancelledBlock = evaluateOrderIntervalGap({
      recentOrders: [
        {
          id: "ord-cancelled",
          orderNo: 111,
          createdAt: new Date(now - 3_000).toISOString(),
          status: "cancelled",
          mode: "dine_in",
          tableKey: "tbl-1",
          itemsSignature: sig,
        },
      ],
      incomingItemsSignature: sig,
      incomingMode: "dine_in",
      incomingTableKey: "tbl-1",
      minActorIntervalSec: 15,
      sameOrderIntervalSec: 60,
      nowMs: now,
    });
    expect(cancelledBlock.ok).toBe(true);

    const expiredCooldown = evaluateOrderIntervalGap({
      recentOrders: [
        {
          id: "ord-old",
          orderNo: 112,
          createdAt: new Date(now - 65_000).toISOString(),
          status: "placed",
          mode: "dine_in",
          tableKey: "tbl-1",
          itemsSignature: sig,
        },
      ],
      incomingItemsSignature: sig,
      incomingMode: "dine_in",
      incomingTableKey: "tbl-1",
      minActorIntervalSec: 15,
      sameOrderIntervalSec: 60,
      nowMs: now,
    });
    expect(expiredCooldown.ok).toBe(true);
  });

  it("generates distinct non-empty request IDs and canonical content keys", () => {
    const k1 = makeOrderRequestId("qr");
    const k2 = makeOrderRequestId("qr");
    expect(k1).not.toBe(k2);
    expect(k1.startsWith("qr_")).toBe(true);
    expect(
      buildOrderContentKey({ mode: "DELIVERY", itemsSignature: "a=1", note: "  Gate  2 " }),
    ).toBe("delivery##a=1##gate 2");
  });
});
