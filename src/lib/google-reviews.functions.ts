import { BUSINESS_ID_RE } from "@/lib/business-id";
// Google Business Profile review sync + reply publishing. Owners/managers act only on their own business
// (can_manage_business with their session, RLS on every write); linking a business to a Google profile is
// admin-only because the connected Google account can manage many clients' profiles.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { GOOGLE_LOCATION_RE, canPublishToGoogle } from "./google-reviews";

const businessId = z.string().regex(BUSINESS_ID_RE);

async function assertManager(sb: { rpc: (fn: "can_manage_business", a: { _business_id: string }) => PromiseLike<{ data: boolean | null }> }, id: string) {
  const { data } = await sb.rpc("can_manage_business", { _business_id: id });
  if (!data) throw new Error("You can't manage this business");
}

export const getGoogleStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string }) => z.object({ businessId }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    await assertManager(sb, data.businessId);
    const { googleConnected } = await import("./google.server");
    const [{ data: row }, { data: isAdmin }] = await Promise.all([
      sb.from("review_platforms").select("external_ref, external_title, last_synced_at, sync_error").eq("business_id", data.businessId).eq("platform_key", "google").is("branch_id", null).maybeSingle(),
      sb.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
    ]);
    return {
      connected: googleConnected(),
      isAdmin: Boolean(isAdmin),
      linkedTitle: row?.external_ref ? row.external_title || "Google profile" : "",
      linked: Boolean(row?.external_ref),
      lastSynced: row?.last_synced_at ?? null,
      error: row?.sync_error ?? "",
    };
  });

export const listGoogleProfiles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data: isAdmin } = await context.supabase.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Only the platform admin can see the connected Google profiles");
    const { listGoogleLocations } = await import("./google.server");
    return listGoogleLocations();
  });

export const linkGoogleProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; ref: string; title: string }) =>
    z.object({ businessId, ref: z.string().regex(GOOGLE_LOCATION_RE).or(z.literal("")), title: z.string().max(200) }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const { data: isAdmin } = await sb.rpc("has_role", { _user_id: context.userId, _role: "admin" });
    if (!isAdmin) throw new Error("Only the platform admin can link a Google profile");
    const { error } = await sb.from("review_platforms").upsert(
      { business_id: data.businessId, branch_id: null, platform_key: "google", name: "Google", is_custom: false, external_ref: data.ref, external_title: data.ref ? data.title : "", sync_error: "" },
      { onConflict: "business_id,platform_key,branch_id" },
    );
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const syncGoogleReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string }) => z.object({ businessId }).parse(d))
  .handler(async ({ data, context }) => {
    await assertManager(context.supabase, data.businessId);
    const { syncBusinessGoogle } = await import("./google.server");
    return syncBusinessGoogle(context.supabase, data.businessId);
  });

export const publishGoogleReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { reviewId: string }) => z.object({ reviewId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const { data: review } = await sb.from("review_inbox").select("*").eq("id", data.reviewId).maybeSingle();
    if (!review) throw new Error("Review not found");
    await assertManager(sb, review.business_id);
    const bad = canPublishToGoogle(review);
    if (bad) throw new Error(bad);
    const { data: platform } = await sb.from("review_platforms").select("external_ref").eq("business_id", review.business_id).eq("platform_key", "google").is("branch_id", null).maybeSingle();
    if (!platform?.external_ref || !GOOGLE_LOCATION_RE.test(platform.external_ref)) throw new Error("This business isn't linked to a Google profile yet");
    const { gbpFetch } = await import("./google.server");
    const text = review.reply_text.trim();
    try {
      await gbpFetch(`/my_business/v4/${platform.external_ref}/reviews/${encodeURIComponent(review.external_id!)}/reply`, { method: "PUT", body: { comment: text } });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Publishing failed";
      await sb.from("review_inbox").update({ publish_error: msg.slice(0, 500) }).eq("id", review.id);
      throw e;
    }
    const now = new Date().toISOString();
    const upd = await sb.from("review_inbox").update({
      reply_status: "posted", posted_at: now, published_via: "google", publish_error: "",
      ...(review.approved_at ? {} : { approved_at: now, approved_by: context.userId }),
    }).eq("id", review.id);
    const hist = await sb.from("review_response_history").insert({ review_id: review.id, business_id: review.business_id, kind: "posted", response_text: text, created_by: context.userId });
    if (upd.error || hist.error) throw new Error("The reply was published to Google, but saving its local status failed. Please refresh to check.");
    return { ok: true, postedAt: now };
  });
