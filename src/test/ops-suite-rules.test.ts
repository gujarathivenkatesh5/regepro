import { describe, expect, it } from "vitest";
import {
  calculateGstBill,
  computeDrawerVariance,
  computeRecipeConsumption,
  deriveOrderStatusFromTickets,
  estimateWaitMinutes,
  INDUSTRY_MODULES,
  isTicketDelayed,
  isValidQrTokenFormat,
  reconcilePayments,
  splitItemsIntoStationTickets,
  TABLE_STATUS_META,
  TICKET_NEXT_STATUS,
} from "@/lib/ops-suite-rules";

describe("ops-suite-rules", () => {
  it("calculates tax-exclusive intra-state GST with service charge", () => {
    const bill = calculateGstBill([{ price: 500, qty: 2, taxRate: 5 }], 100, {
      defaultTaxRate: 5,
      pricesIncludeTax: false,
      interstateMode: false,
      serviceChargeEnabled: true,
      serviceChargePct: 10,
    });
    expect(bill.subtotal).toBe(1000);
    expect(bill.discount).toBe(100);
    expect(bill.taxableAmount).toBe(900);
    expect(bill.cgst).toBe(22.5);
    expect(bill.sgst).toBe(22.5);
    expect(bill.igst).toBe(0);
    expect(bill.serviceCharge).toBe(90);
    expect(bill.grandTotal).toBe(1035);
  });

  it("calculates tax-inclusive inter-state IGST accurately", () => {
    const bill = calculateGstBill([{ price: 118, qty: 1, taxRate: 18 }], 0, {
      defaultTaxRate: 18,
      pricesIncludeTax: true,
      interstateMode: true,
      serviceChargeEnabled: false,
      serviceChargePct: 0,
    });
    expect(bill.taxableAmount).toBe(100);
    expect(bill.igst).toBe(18);
    expect(bill.cgst).toBe(0);
    expect(bill.sgst).toBe(0);
    expect(bill.grandTotal).toBe(118);
  });

  it("splits order items into separate KOT and BOT station tickets", () => {
    const groups = splitItemsIntoStationTickets([
      {
        name: "Chicken Biryani",
        qty: 2,
        stationId: "st-main",
        stationName: "Main Kitchen",
        stationKind: "kot",
        targetPrepMin: 20,
      },
      {
        name: "Butter Naan",
        qty: 4,
        stationId: "st-tandoor",
        stationName: "Tandoor",
        stationKind: "kot",
        targetPrepMin: 10,
      },
      {
        name: "Cold Coffee",
        qty: 2,
        stationId: "st-bar",
        stationName: "Beverage Bar",
        stationKind: "bot",
        targetPrepMin: 5,
      },
    ]);
    expect(groups).toHaveLength(3);
    expect(groups.filter((g) => g.ticketKind === "kot")).toHaveLength(2);
    expect(groups.filter((g) => g.ticketKind === "bot")).toHaveLength(1);
  });

  it("computes recipe consumption including wastage percentage", () => {
    const out = computeRecipeConsumption(
      [
        { productId: "rice", qtyPerServing: 0.2, costPerUnit: 80 },
        { productId: "chicken", qtyPerServing: 0.25, costPerUnit: 240 },
      ],
      10,
      10,
      1,
    );
    expect(out.deductions[0]?.qtyToDeduct).toBe(2.2);
    expect(out.deductions[1]?.qtyToDeduct).toBe(2.75);
    expect(out.estimatedCostPerServing).toBe(83.6);
  });

  it("reconciles split, partial, and refunded payments cleanly", () => {
    expect(reconcilePayments(1000, []).paymentStatus).toBe("unpaid");
    const partial = reconcilePayments(1000, [
      { amount: 400, status: "verified" },
      { amount: 100, status: "refunded" },
    ]);
    expect(partial.paidTotal).toBe(300);
    expect(partial.refundedTotal).toBe(100);
    expect(partial.balance).toBe(700);
    expect(partial.paymentStatus).toBe("partial");
    const fullRefund = reconcilePayments(1000, [
      { amount: 400, status: "verified" },
      { amount: 400, status: "refunded" },
    ]);
    expect(fullRefund.paidTotal).toBe(0);
    expect(fullRefund.refundedTotal).toBe(400);
    expect(fullRefund.paymentStatus).toBe("refunded");
    const paid = reconcilePayments(1000, [
      { amount: 600, status: "verified" },
      { amount: 400, status: "verified" },
    ]);
    expect(paid.paymentStatus).toBe("paid");
    expect(paid.balance).toBe(0);
  });

  it("tracks cash drawer variance, ticket delay, wait time, QR format, and 10 industries", () => {
    expect(computeDrawerVariance(2000, 5000, 300, 6650)).toEqual({
      expectedCash: 6700,
      variance: -50,
    });
    expect(TICKET_NEXT_STATUS.new).toBe("accepted");
    expect(TICKET_NEXT_STATUS.ready).toBe("served");
    expect(Object.keys(TABLE_STATUS_META)).toHaveLength(11);
    const old = new Date(Date.now() - 25 * 60_000).toISOString();
    expect(isTicketDelayed(old, 15, "preparing")).toBe(true);
    expect(isTicketDelayed(old, 15, "ready")).toBe(false);
    expect(estimateWaitMinutes(3, 6, 25)).toBeGreaterThan(estimateWaitMinutes(3, 2, 25));
    expect(isValidQrTokenFormat("abc12345DEF")).toBe(true);
    expect(isValidQrTokenFormat("bad/../../x")).toBe(false);
    expect(INDUSTRY_MODULES).toHaveLength(10);
  });

  it("derives parent order and table status safely across mixed KOT and BOT tickets", () => {
    // Fast BOT ready while kitchen KOT is still cooking -> order stays preparing
    expect(deriveOrderStatusFromTickets([{ status: "ready" }, { status: "preparing" }])).toEqual({
      orderStatus: "preparing",
      tableStatus: "preparing",
    });
    // Both ready -> ready to serve
    expect(deriveOrderStatusFromTickets([{ status: "ready" }, { status: "served" }])).toEqual({
      orderStatus: "ready",
      tableStatus: "ready_to_serve",
    });
    // All non-cancelled served -> served
    expect(deriveOrderStatusFromTickets([{ status: "served" }, { status: "cancelled" }])).toEqual({
      orderStatus: "served",
      tableStatus: "occupied",
    });
    // All cancelled -> no status override
    expect(deriveOrderStatusFromTickets([{ status: "cancelled" }])).toEqual({
      orderStatus: null,
      tableStatus: null,
    });
  });
});
