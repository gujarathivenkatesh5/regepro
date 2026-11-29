import { z } from "zod";

const limit = z.number().int().min(0).nullable();
export const marketingLimitsSchema = z.object({ voucher: limit, coupon: limit, campaign: limit, qr: limit, reach: limit });
export type MarketingLimits = z.infer<typeof marketingLimitsSchema>;
export const MARKETING_LIMITS = ["voucher", "coupon", "campaign", "qr", "reach"] as const;
export function marketingLimitReached(limit: number | null, used: number) {
  return limit !== null && used >= limit;
}