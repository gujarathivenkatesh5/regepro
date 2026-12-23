import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { businessPromotionAccess, platformPromotionAccess, requirePromotionWrite } from "./promotion-access";
import { promotionSettingsSchema } from "./promotion-configuration";
import { readAllPages } from "./complete-read";

export const savePromotionSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ offerId: z.string().uuid(), settings: promotionSettingsSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const read = await db.from("promotion_offers").select("id,business_id,deleted_at,used_count").eq("id", data.offerId).maybeSingle();
    if (read.error || !read.data || read.data.deleted_at) throw new Error("Offer unavailable.");
    const offer = read.data;
    if (offer.business_id) requirePromotionWrite((await businessPromotionAccess(context.supabase, offer.business_id)).canManage);
    else requirePromotionWrite((await platformPromotionAccess(context.supabase, context.userId)).canWrite);
    const s = data.settings;
    if (s.maxUses !== null && s.maxUses < offer.used_count) throw new Error("Usage limit cannot be below existing redemptions.");
    const { data: saved, error } = await db.from("promotion_offers").update({ title: s.title, description: s.description, campaign_name: s.campaignName, discount_type: s.discountType, discount_value: s.discountValue, min_purchase_paise: s.minPurchasePaise, max_discount_paise: s.maxDiscountPaise, max_uses: s.maxUses, per_customer_limit: s.perCustomerLimit, visibility: s.visibility, assigned_customer: s.assignedCustomer, terms: s.terms, starts_at: s.startsAt, expires_at: s.expiresAt, updated_at: new Date().toISOString() }).eq("id", offer.id).is("deleted_at", null).select("id");
    if (error) throw new Error(error.message);
    if (saved.length !== 1) throw new Error("The offer changed. Reload before saving.");
    await db.from("audit_logs").insert({
      actor_id: context.userId,
      business_id: offer.business_id,
      action: "promotion.settings_updated",
      details: { id: offer.id, title: s.title, visibility: s.visibility, discount_type: s.discountType, discount_value: s.discountValue },
    });
    return { ok: true };
  });

export const getPromotionHistory = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ offerId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin: db } = await import("@/integrations/supabase/client.server");
    const read = await db.from("promotion_offers").select("id,business_id").eq("id", data.offerId).maybeSingle();
    if (read.error || !read.data) throw new Error("Offer unavailable.");
    if (read.data.business_id) await businessPromotionAccess(context.supabase, read.data.business_id);
    else await platformPromotionAccess(context.supabase, context.userId);
    const [events, claims, redemptions, changes] = await Promise.all([
      readAllPages((from, to) => db.from("promotion_events").select("event,source,created_at,actor_id").eq("offer_id", data.offerId).order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("promotion_claims").select("status,claimed_at,redeemed_at,claimant_name").eq("offer_id", data.offerId).order("claimed_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("promotion_redemptions").select("status,created_at,reference,discount_paise,reversed_at,reverse_reason").eq("offer_id", data.offerId).order("created_at", { ascending: false }).order("id").range(from, to)),
      readAllPages((from, to) => db.from("audit_logs").select("action,created_at,details").eq("details->>id", data.offerId).like("action", "promotion.%").order("created_at", { ascending: false }).order("id").range(from, to)),
    ]);
    return { events, claims, redemptions, changes };
  });