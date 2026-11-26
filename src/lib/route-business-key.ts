// Public pages accept the official Business ID (BIZ-XXXXXXXX) in the address; older internal numbers keep working.
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { isValidBid, normaliseBid } from "@/lib/bid";
import { resolveBid } from "@/lib/public.functions";

/** Internal key for a page address segment, or null when it matches no open business. */
export async function routeBusinessKey(param: string): Promise<string | null> {
  const bid = normaliseBid(param);
  if (isValidBid(bid)) return (await resolveBid({ data: { bid } })).id ?? null;
  return BUSINESS_ID_RE.test(param) ? param : null;
}
