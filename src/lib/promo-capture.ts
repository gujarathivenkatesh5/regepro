// Remembers an offer, coupon, or voucher code from "?code=", "?promo=", "?voucher=", or "?offer="
// for 30 days so new users keep it across signup, email confirmation, free trial, and checkout.
import { COUPON_CODE_RE, normalizeCode } from "./growth-revenue";

const KEY = "bgos.promo";
const DAYS = 30;
const PARAM_NAMES = ["code", "promo", "voucher", "offer"] as const;

export function parsePromoCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const code = normalizeCode(raw);
  return COUPON_CODE_RE.test(code) ? code : null;
}

export function capturePromoCode(
  search: string,
  storage: Pick<Storage, "setItem">,
  now = Date.now(),
): string | null {
  const params = new URLSearchParams(search);
  for (const key of PARAM_NAMES) {
    const code = parsePromoCode(params.get(key));
    if (code) {
      storage.setItem(KEY, JSON.stringify({ code, at: now }));
      return code;
    }
  }
  return null;
}

export function storedPromoCode(storage: Pick<Storage, "getItem">, now = Date.now()): string | null {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? "null") as { code?: string; at?: number } | null;
    if (!v?.code || typeof v.at !== "number" || now - v.at > DAYS * 86_400_000) return null;
    return parsePromoCode(v.code);
  } catch {
    return null;
  }
}

export function clearPromoCode(storage: Pick<Storage, "removeItem">): void {
  storage.removeItem(KEY);
}
