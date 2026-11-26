import { describe, expect, it } from "vitest";
import { financeTotals, groupNet, type LedgerRow } from "@/lib/finance-rules";

const L = (o: Partial<LedgerRow>): LedgerRow => ({ business_id: "100001", kind: "payment", amount_paise: 49900, fee_paise: 0, method: "upi", occurred_at: "2026-11-20T10:00:00Z", ...o });

describe("finance totals come from verified ledger entries only", () => {
  const ledger = [L({ fee_paise: 1178 }), L({ amount_paise: 199900, method: "card", business_id: "100002", occurred_at: "2026-11-21T10:00:00Z" }), L({ kind: "refund", amount_paise: -20000, method: null })];
  const payments = [{ status: "pending", amount_paise: 99900, failure_reason: null }, { status: "pending", amount_paise: 49900, failure_reason: "Payment failed at Razorpay" }, { status: "paid", amount_paise: 49900, failure_reason: null }];
  it("gross, processed refunds, net and fees", () => {
    const t = financeTotals(ledger, payments);
    expect(t.gross).toBe(249800); expect(t.refunds).toBe(20000); expect(t.net).toBe(229800); expect(t.fees).toBe(1178); expect(t.netAfterFees).toBe(228622);
  });
  it("pending payments are counted separately and never as collected", () => {
    const t = financeTotals(ledger, payments);
    expect(t.pending).toBe(2); expect(t.pendingAmount).toBe(149800); expect(t.failed).toBe(1);
  });
  it("groups by business, day and method", () => {
    expect(groupNet(ledger, "business")[0]).toEqual({ key: "100002", net: 199900, payments: 1 });
    expect(groupNet(ledger, "method").find((g) => g.key === "upi")?.net).toBe(49900);
    expect(groupNet(ledger, "day").map((g) => g.key)).toEqual(["2026-11-20", "2026-11-21"]);
  });
});
