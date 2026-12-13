import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { businessPromotionAccess, platformPromotionAccess } from "./promotion-access";

export const recordPromotionShare = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ offerId: z.string().uuid(), source: z.enum(["copy_link", "copy_code", "whatsapp", "qr_download"]) }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: offer, error } = await context.supabase.from("promotion_offers").select("id,business_id,deleted_at").eq("id", data.offerId).maybeSingle();
    if (error || !offer || offer.deleted_at) throw new Error("Offer unavailable.");
    const access = offer.business_id ? await businessPromotionAccess(context.supabase, offer.business_id) : await platformPromotionAccess(context.supabase, context.userId);
    const canShare = "canWrite" in access ? access.canWrite : access.canCreate || access.canManage;
    if (!canShare) throw new Error("You need permission to create or manage promotions to share them.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const saved = await supabaseAdmin.from("promotion_events").insert({ offer_id: offer.id, business_id: offer.business_id, event: "shared", source: data.source, actor_id: context.userId });
    if (saved.error) throw new Error("Share opened, but its history could not be saved.");
    return { ok: true };
  });

export const recordPromotionView = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ code: z.string().trim().min(2).max(60), source: z.string().max(40).default("") }).parse(d))
  .handler(async ({ data }) => {
    const { createPublicClient } = await import("./public-client.server");
    const { visitorHash } = await import("./visitor.server");
    const { error } = await createPublicClient().rpc("track_promotion_view", { _code: data.code, _visitor_hash: await visitorHash(`offer:${data.code}`), _source: data.source });
    if (error) throw new Error("Could not record this offer view.");
    return { ok: true };
  });