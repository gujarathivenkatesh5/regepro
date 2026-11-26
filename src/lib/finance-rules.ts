// Finance totals from the immutable ledger (verified payments +, processed refunds −). Pending/failed come from payment rows.
// Tested in src/test/finance-rules.test.ts.
export type LedgerRow = { business_id: string; kind: "payment" | "refund" | string; amount_paise: number; fee_paise: number; method: string | null; occurred_at: string };
export type PaymentRow = { status: string; amount_paise: number; failure_reason: string | null };

export function financeTotals(ledger: LedgerRow[], payments: PaymentRow[]) {
  const gross = ledger.filter((r) => r.kind === "payment").reduce((s, r) => s + r.amount_paise, 0);
  const refunds = -ledger.filter((r) => r.kind === "refund").reduce((s, r) => s + r.amount_paise, 0);
  const fees = ledger.reduce((s, r) => s + (r.fee_paise || 0), 0);
  return {
    gross, refunds, fees, net: gross - refunds, netAfterFees: gross - refunds - fees,
    successful: ledger.filter((r) => r.kind === "payment").length,
    pending: payments.filter((p) => p.status === "pending").length,
    pendingAmount: payments.filter((p) => p.status === "pending").reduce((s, p) => s + p.amount_paise, 0),
    failed: payments.filter((p) => p.status === "failed" || (p.status === "pending" && !!p.failure_reason)).length,
  };
}

/** Net amount grouped by a key (business, day YYYY-MM-DD, or payment method); biggest first. */
export function groupNet(ledger: LedgerRow[], by: "business" | "day" | "method"): { key: string; net: number; payments: number }[] {
  const m = new Map<string, { net: number; payments: number }>();
  for (const r of ledger) {
    const key = by === "business" ? r.business_id : by === "day" ? r.occurred_at.slice(0, 10) : (r.method || (r.kind === "refund" ? "refund" : "unknown"));
    const g = m.get(key) ?? { net: 0, payments: 0 };
    g.net += r.amount_paise; if (r.kind === "payment") g.payments++;
    m.set(key, g);
  }
  const out = [...m.entries()].map(([key, v]) => ({ key, ...v }));
  return by === "day" ? out.sort((a, b) => a.key.localeCompare(b.key)) : out.sort((a, b) => b.net - a.net);
}
