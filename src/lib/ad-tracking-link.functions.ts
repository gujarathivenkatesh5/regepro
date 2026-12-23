// Authenticated helper to attach an anonymous visitor_id attribution record to the caller's own account/business.
// Never exposes global ad settings or other visitors' records.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { BUSINESS_ID_RE } from "./business-id";
import { lookupAttributionForEntity, recordAndDispatchAdEvent, upsertAdAttribution } from "./ad-conversions.server";
import { PRIMARY_TRACKED_DOMAIN } from "./ad-tracking-rules";

export const linkMyAdAttribution = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        visitorId: z.string().trim().min(8).max(100),
        businessId: z.string().regex(BUSINESS_ID_RE).optional(),
        eventName: z.enum(["CompleteRegistration", "AccountCreated", "BusinessProfileCompleted", "StartTrial"]).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    if (data.businessId) {
      const { data: allowed } = await context.supabase.rpc("can_manage_business", {
        _business_id: data.businessId,
      });
      if (!allowed) throw new Error("Not allowed to link this business.");
    }
    await upsertAdAttribution({
      visitorId: data.visitorId,
      userId: context.userId,
      ...(data.businessId ? { businessId: data.businessId } : {}),
    });
    if (data.eventName) {
      const attr = await lookupAttributionForEntity({
        businessId: data.businessId ?? null,
        userId: context.userId,
      });
      const eventId =
        data.businessId
          ? `${data.eventName}:${data.businessId}`
          : `${data.eventName}:${context.userId}`;
      await recordAndDispatchAdEvent({
        eventId,
        eventName: data.eventName,
        domain: PRIMARY_TRACKED_DOMAIN,
        source: "server",
        visitorId: data.visitorId,
        userId: context.userId,
        businessId: data.businessId ?? null,
        consentGranted: attr.consentGranted,
        touch: attr.touch,
      });
    }
    return { ok: true };
  });
