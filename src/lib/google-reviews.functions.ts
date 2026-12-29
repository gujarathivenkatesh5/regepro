import { BUSINESS_ID_RE } from "@/lib/business-id";
// Google Business Profile review sync + reply publishing. Owners/managers act only on their own business
// (can_manage_business with their session, RLS on every write). Google calls use only the business's own
// Google connection and the location its owner selected; Master Admin never links customer profiles.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { canPublishToGoogle } from "./google-reviews";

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
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { oauthAppReadiness } = await import("./social/providers");
    const [platRes, adminRes, appRes, connRes] = await Promise.all([
      sb.from("review_platforms").select("last_synced_at, sync_error").eq("business_id", data.businessId).eq("platform_key", "google").is("branch_id", null).maybeSingle(),
      sb.rpc("has_role", { _user_id: context.userId, _role: "admin" }),
      supabaseAdmin.from("integration_credentials").select("client_id, secrets_ciphertext, secrets_iv, redirect_uri, revoked_at, oauth_config").eq("provider", "oauth_app_google_profile").eq("scope", "platform").is("revoked_at", null).maybeSingle(),
      supabaseAdmin.from("integration_credentials").select("label, account_id, status, last_error, last_success_at").eq("business_id", data.businessId).eq("provider", "owner_oauth_google_profile").eq("scope", "business").is("revoked_at", null).maybeSingle(),
    ]);
    if (platRes.error) throw new Error(`Could not load Google platform status: ${platRes.error.message}`);
    if (adminRes.error) throw new Error(`Could not verify account role: ${adminRes.error.message}`);
    if (appRes.error) throw new Error(`Could not load Google OAuth configuration: ${appRes.error.message}`);
    if (connRes.error) throw new Error(`Could not load business Google connection: ${connRes.error.message}`);
    const row = platRes.data;
    const isAdmin = Boolean(adminRes.data);
    const app = appRes.data;
    const conn = connRes.data;
    const readiness = oauthAppReadiness("google_profile", app ? { ...app, oauth_config: (app.oauth_config ?? {}) as { enabled?: boolean; approved?: boolean } } : null);
    return {
      configured: readiness.ready,
      missing: isAdmin ? readiness.missing : [],
      connected: Boolean(conn),
      isAdmin,
      expired: conn?.status === "error",
      linked: Boolean(conn?.account_id),
      linkedTitle: conn?.account_id ? conn.label || "Google location" : "",
      lastSynced: row?.last_synced_at ?? null,
      error: conn?.last_error || row?.sync_error || "",
    };
  });

/** @deprecated Disabled stub kept for compatibility; Master Admin cannot discover customer Google profiles. */
export const listGoogleProfiles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<{ref: string; title: string; address: string}[]> => {
    throw new Error("Master Admin cannot discover or assign customer Google accounts. Owner-scoped Google authorization is required.");
  });

/** @deprecated Disabled stub kept for compatibility; owners must authorize and pick their own Google location. */
export const linkGoogleProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; ref: string; title: string }) => z.object({ businessId, ref: z.string().max(300), title: z.string().max(200) }).parse(d))
  .handler(async () => { throw new Error("Business owners must authorize and select their own Google locations; admin linking is disabled."); });

export const syncGoogleReviews = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { businessId: string; pageToken?: string | undefined }) =>
    z.object({ businessId, pageToken: z.string().trim().max(2000).optional() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertManager(context.supabase, data.businessId);
    const { syncBusinessGoogle } = await import("./google.server");
    return syncBusinessGoogle(context.supabase, data.businessId, { pageToken: data.pageToken });
  });

export const publishGoogleReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { reviewId: string }) => z.object({ reviewId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const { data: review, error: reviewErr } = await sb.from("review_inbox").select("*").eq("id", data.reviewId).maybeSingle();
    if (reviewErr) throw new Error(`Could not load review: ${reviewErr.message}`);
    if (!review) throw new Error("Review not found");
    await assertManager(sb, review.business_id);
    const bad = canPublishToGoogle(review);
    if (bad) throw new Error(bad);
    const { ownerGoogle } = await import("./social/owner-google.server");
    const g = await ownerGoogle(review.business_id);
    if (!g.locationRef) throw new Error("Choose your Google location under Integrations & Social Media → Connected accounts first.");
    const text = review.reply_text.trim();
    const extId = String(review.external_id ?? "");
    if (review.source !== "google" || !/^[A-Za-z0-9_-]{1,300}$/.test(extId)) throw new Error("This review didn't come from your Google profile sync.");
    try {
      await g.fetch(`/my_business/v4/${g.locationRef}/reviews/${encodeURIComponent(extId)}`, { method: "GET" });
    } catch (e) {
      const status = (e as { status?: number } | null)?.status;
      if (status === 404) {
        throw new Error("This review wasn't found on your connected Google location. Sync reviews and try again.");
      }
      throw e;
    }
    try {
      await g.fetch(`/my_business/v4/${g.locationRef}/reviews/${encodeURIComponent(extId)}/reply`, { method: "PUT", body: { comment: text } });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Publishing failed";
      const { error: errSave } = await sb.from("review_inbox").update({ publish_error: msg.slice(0, 500) }).eq("id", review.id).eq("business_id", review.business_id);
      if (errSave) console.error("Failed to save Google publish_error:", errSave.message);
      throw e;
    }
    const now = new Date().toISOString();
    const upd = await sb.from("review_inbox").update({
      reply_status: "posted", posted_at: now, published_via: "google", publish_error: "",
      ...(review.approved_at ? {} : { approved_at: now, approved_by: context.userId }),
    }).eq("id", review.id).eq("business_id", review.business_id);
    const hist = await sb.from("review_response_history").insert({ review_id: review.id, business_id: review.business_id, kind: "posted", response_text: text, created_by: context.userId });
    if (upd.error || hist.error) throw new Error("The reply was published to Google, but saving its local status failed. Please refresh to check.");
    return { ok: true, postedAt: now };
  });

export const deleteGoogleReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { reviewId: string }) => z.object({ reviewId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const sb = context.supabase;
    const { data: review, error: reviewErr } = await sb.from("review_inbox").select("*").eq("id", data.reviewId).maybeSingle();
    if (reviewErr) throw new Error(`Could not load review: ${reviewErr.message}`);
    if (!review) throw new Error("Review not found");
    await assertManager(sb, review.business_id);
    const extId = String(review.external_id ?? "");
    if (review.source !== "google" || !/^[A-Za-z0-9_-]{1,300}$/.test(extId)) {
      throw new Error("Only reviews synced from Google can remove a reply on Google.");
    }
    if (review.published_via !== "google" || review.reply_status !== "posted") {
      throw new Error("No Google-published reply is recorded for this review.");
    }
    const { ownerGoogle } = await import("./social/owner-google.server");
    const g = await ownerGoogle(review.business_id);
    if (!g.locationRef) throw new Error("Choose your Google location under Integrations & Social Media → Connected accounts first.");
    try {
      await g.fetch(`/my_business/v4/${g.locationRef}/reviews/${encodeURIComponent(extId)}/reply`, { method: "DELETE" });
    } catch (e) {
      const status = (e as { status?: number } | null)?.status;
      if (status !== 404) throw e;
    }
    const upd = await sb.from("review_inbox").update({
      reply_text: "",
      reply_status: "unanswered",
      posted_at: null,
      published_via: "manual",
      publish_error: "",
    }).eq("id", review.id).eq("business_id", review.business_id);
    const hist = await sb.from("review_response_history").insert({
      review_id: review.id,
      business_id: review.business_id,
      kind: "edited",
      response_text: "[Reply removed from Google]",
      created_by: context.userId,
    });
    if (upd.error || hist.error) {
      throw new Error("The reply was removed on Google, but updating the local inbox failed. Please refresh to check.");
    }
    return { ok: true };
  });
