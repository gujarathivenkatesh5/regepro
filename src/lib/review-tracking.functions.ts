import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createPublicClient } from "./public-client.server";
import { BUSINESS_ID_RE } from "./business-id";
import { REVIEW_TRACKING_EVENTS, type TrackingReport } from "./review-tracking";
import type { LocationReport } from "./review-locations";

export const recordReviewEvent = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), draftId: z.string().uuid(), token: z.string().uuid(), destinationId: z.string().max(40).default(""), event: z.enum(REVIEW_TRACKING_EVENTS), finalText: z.string().trim().max(4000).nullable().default(null) }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { visitorHash } = await import("./visitor.server");
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: await visitorHash(`rev-evt:${data.businessId}`),
      _action: "review_track_event",
      _limit: 90,
      _minutes: 10,
    });
    if (gate.error || gate.data !== true) return { ok: false };
    const { data: ok, error } = await createPublicClient().rpc("record_review_event", { _business_id: data.businessId, _id: data.draftId, _token: data.token, _destination: data.destinationId, _event: data.event, ...(data.finalText === null ? {} : { _final_text: data.finalText }) });
    if (error || ok !== true) throw new Error("Your review is still here, but this progress update couldn't be saved. Please retry saving it.");
    return { ok: true };
  });

export const recordReviewLinkOpen = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), destinationId: z.string().min(1).max(40), sessionId: z.string().uuid(), locationId: z.string().uuid().nullable().default(null) }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { visitorHash } = await import("./visitor.server");
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: await visitorHash(`rev-open:${data.businessId}`),
      _action: "review_link_open",
      _limit: 60,
      _minutes: 10,
    });
    if (gate.error || gate.data !== true) return { ok: false };
    const { data: ok, error } = await createPublicClient().rpc("record_review_link_open", { _business_id: data.businessId, _destination: data.destinationId, _session: data.sessionId, ...(data.locationId ? { _location: data.locationId } : {}) });
    if (error || ok !== true) throw new Error("This platform click couldn't be recorded.");
    return { ok: true };
  });

export const recordReviewLinkReturn = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE), destinationId: z.string().min(1).max(40), sessionId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { visitorHash } = await import("./visitor.server");
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: await visitorHash(`rev-ret:${data.businessId}`),
      _action: "review_link_return",
      _limit: 60,
      _minutes: 10,
    });
    if (gate.error || gate.data !== true) return { ok: false };
    const { data: ok, error } = await createPublicClient().rpc("record_review_link_return", { _business_id: data.businessId, _destination: data.destinationId, _session: data.sessionId });
    if (error || ok !== true) throw new Error("Your return update couldn't be recorded.");
    return { ok: true };
  });

export const getReviewTrackingReport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE).nullable().default(null), since: z.string().datetime().default("2000-01-01T00:00:00Z"), until: z.string().datetime(), page: z.number().int().min(0).max(100000).default(0) }).parse(d))
  .handler(async ({ data, context }): Promise<TrackingReport> => {
    const { data: report, error } = await context.supabase.rpc("review_tracking_report", { ...(data.businessId === null ? {} : { _business_id: data.businessId }), _since: data.since, _until: data.until, _page: data.page });
    if (error || !report) throw new Error("Review tracking couldn't be loaded. Check your business access and try again.");
    return report as unknown as TrackingReport;
  });

/** Location-wise sessions for one business (owner) or every business (Master Admin); authorization is decided in the database. */
export const getReviewLocationReport = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ businessId: z.string().regex(BUSINESS_ID_RE).nullable().default(null), since: z.string().datetime().default("2000-01-01T00:00:00Z"), until: z.string().datetime(), platform: z.string().regex(/^[a-z0-9-]{0,40}$/).default("") }).parse(d))
  .handler(async ({ data, context }): Promise<LocationReport> => {
    const { data: report, error } = await context.supabase.rpc("review_location_report", { ...(data.businessId === null ? {} : { _business_id: data.businessId }), _since: data.since, _until: data.until, _platform: data.platform });
    if (error || !report) throw new Error("Location performance couldn't be loaded. Check your business access and try again.");
    return report as unknown as LocationReport;
  });
