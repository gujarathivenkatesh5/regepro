import { z } from "zod";

export const promotionSettingsSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500),
  campaignName: z.string().trim().max(120),
  discountType: z.enum(["percent", "fixed", "free_service", "bogo", "cashback", "wallet_credit", "upgrade", "bundle"]),
  discountValue: z.number().int().min(0).max(100_000_000),
  minPurchasePaise: z.number().int().min(0),
  maxDiscountPaise: z.number().int().min(0).nullable(),
  maxUses: z.number().int().min(1).nullable(),
  perCustomerLimit: z.number().int().min(1),
  visibility: z.enum(["public", "private", "invite_only"]),
  assignedCustomer: z.string().trim().max(160),
  terms: z.string().trim().max(500),
  startsAt: z.string().datetime({ offset: true }).nullable(),
  expiresAt: z.string().datetime({ offset: true }).nullable(),
}).refine((p) => p.discountType !== "percent" || p.discountValue <= 100, "Percentage cannot exceed 100")
  .refine((p) => !p.startsAt || !p.expiresAt || Date.parse(p.expiresAt) > Date.parse(p.startsAt), "Expiry must follow start")
  .refine((p) => p.visibility !== "invite_only" || !!p.assignedCustomer, "Assign a customer for invite-only vouchers");

export type PromotionSettings = z.infer<typeof promotionSettingsSchema>;