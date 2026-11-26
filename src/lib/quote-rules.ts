// Quote helpers: the business's own price list (from its products, menu, booking services and studio packages — no invented prices),
// discount maths and conversion rules. Tested in src/test/quote-rules.test.ts.
export type PriceItem = { name: string; description: string; price: number; unit: string; tax: number | null; productId: string | null; source: "product" | "menu" | "service" | "package" };

/** First entry wins per name (products first, as they carry unit and tax), empty names and bad prices dropped. */
export function buildPriceList(groups: PriceItem[][]): PriceItem[] {
  const seen = new Set<string>();
  const out: PriceItem[] = [];
  for (const g of groups) for (const x of g) {
    const k = x.name.trim().toLowerCase();
    if (!k || seen.has(k) || !Number.isFinite(x.price) || x.price < 0) continue;
    seen.add(k); out.push({ ...x, name: x.name.trim() });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function findPrice(list: PriceItem[], name: string): PriceItem | undefined {
  const k = name.trim().toLowerCase();
  return k ? list.find((p) => p.name.toLowerCase() === k) : undefined;
}

/** Discount amount from a type + value (same rule as the database). */
export function discountAmount(subtotal: number, type: "amount" | "percent", value: number): number {
  const v = Math.max(0, Number(value) || 0);
  if (type === "percent") return Math.round(subtotal * Math.min(v, 100)) / 100;
  return v;
}

export function canConvertToInvoice(q: { status: string; invoice_id: string | null }): boolean {
  return q.status === "accepted" && !q.invoice_id;
}

export function quoteShareUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, "")}/q/${token}`;
}

/** Customers may answer only a sent, unexpired quote. */
export function canCustomerDecide(q: { status: string; valid_until: string | null }, today = new Date().toISOString().slice(0, 10)): boolean {
  return q.status === "sent" && (!q.valid_until || q.valid_until >= today);
}
