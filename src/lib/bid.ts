// Public Business ID (BID): permanent code used only for public links and QR codes.
// The database generates and protects it; these helpers only check and format it.

export const BID_RE = /^BIZ-[A-HJ-NP-Z2-9]{8}$/;

/** Uppercases and trims what someone typed or scanned, so "biz-7k9p2x8m " still works. */
export function normaliseBid(value: unknown): string {
  return typeof value === "string" ? value.trim().toUpperCase() : "";
}

export function isValidBid(value: unknown): boolean {
  return BID_RE.test(normaliseBid(value));
}

/** Review link printed on QR codes. `src` marks where the visit came from (attribution only). */
export function reviewLink(origin: string, bid: string, src?: string): string {
  const base = `${origin.replace(/\/+$/, "")}/review/${bid}`;
  return src ? `${base}?src=${encodeURIComponent(src)}` : base;
}

export function businessLink(origin: string, bid: string): string {
  return `${origin.replace(/\/+$/, "")}/business/${bid}`;
}
