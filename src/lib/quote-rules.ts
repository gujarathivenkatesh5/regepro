import { localDateYmd, roundMoney } from "./ops-rules";

// Quote helpers: the business's own price list (from its products, menu, booking services, setup services and studio packages — no invented prices),
// discount maths and conversion rules. Tested in src/test/quote-rules.test.ts.
export type PriceItemSource = "product" | "menu" | "service" | "package" | "setup";
export type QuoteItemKind = "service" | "product" | "package";

export type PriceItem = {
  name: string;
  description: string;
  price: number;
  unit: string;
  tax: number | null;
  productId: string | null;
  source: PriceItemSource;
  itemType?: QuoteItemKind;
};

export function inferItemTypeFromSource(source: PriceItemSource | string | undefined): QuoteItemKind {
  if (source === "product" || source === "menu") return "product";
  if (source === "package") return "package";
  return "service";
}

/** First entry wins per name (products first, as they carry unit and tax), empty names and bad prices dropped. */
export function buildPriceList(groups: PriceItem[][]): PriceItem[] {
  const seen = new Set<string>();
  const out: PriceItem[] = [];
  for (const g of groups) for (const x of g) {
    const k = x.name.trim().toLowerCase();
    if (!k || seen.has(k) || !Number.isFinite(x.price) || x.price < 0) continue;
    seen.add(k);
    out.push({
      ...x,
      name: x.name.trim(),
      itemType: x.itemType ?? inferItemTypeFromSource(x.source),
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function findPrice(list: PriceItem[], name: string): PriceItem | undefined {
  const k = name.trim().toLowerCase();
  return k ? list.find((p) => p.name.toLowerCase() === k) : undefined;
}

/** True when a percentage discount exceeds 100%. */
export function discountPercentTooHigh(type: "amount" | "percent", value: number): boolean {
  return type === "percent" && Number.isFinite(value) && value > 100;
}

/** Discount amount and validation flag from a type + value (same rule as the database). */
export function calcQuoteDiscount(
  subtotal: number,
  type: "amount" | "percent",
  value: number,
): { amount: number; discountPercentTooHigh: boolean } {
  const raw = Number(value);
  const v = Number.isFinite(raw) ? Math.max(0, raw) : 0;
  const tooHigh = discountPercentTooHigh(type, v);
  const amount = type === "percent" ? roundMoney((subtotal * Math.min(v, 100)) / 100) : roundMoney(v);
  return { amount, discountPercentTooHigh: tooHigh };
}

/** Discount amount from a type + value (same rule as the database). */
export function discountAmount(subtotal: number, type: "amount" | "percent", value: number): number {
  return calcQuoteDiscount(subtotal, type, value).amount;
}

export function canConvertToInvoice(q: { status: string; invoice_id: string | null }): boolean {
  return q.status === "accepted" && !q.invoice_id;
}

export function quoteShareUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, "")}/q/${token}`;
}

/** Customers may answer only a sent, unexpired quote. */
export function canCustomerDecide(q: { status: string; valid_until: string | null }, today: string = localDateYmd()): boolean {
  return q.status === "sent" && (!q.valid_until || q.valid_until >= today);
}
