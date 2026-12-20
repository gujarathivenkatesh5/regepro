// Server-only Google review sync used by owners ("Sync now") and the scheduled job. Every call uses the
// business's own Google connection (src/lib/social/owner-google.server.ts). Never import from browser code.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { SYNC_MAX_PAGES, mapGoogleReview, syncPatch, type GoogleReview } from "./google-reviews";

type Sb = SupabaseClient<Database>;
/** Shared workspace Google accounts must never act for customer businesses. */
export function googleConnected(): boolean { return false; }
export async function gbpFetch<T>(_path: string, _init: { method?: string; body?: unknown } = {}): Promise<T> {
  throw new Error("Business-owned Google authorization is required. Shared platform Google accounts are disabled for business operations.");
}

/** Pulls Google reviews into review_inbox for one business using that business's OWN Google connection
 * and the location its owner selected. Works with the owner's client or the admin client (scheduled job). */
export async function syncBusinessGoogle(sb: Sb, businessId: string): Promise<{ added: number; updated: number }> {
  const { ownerGoogle } = await import("./social/owner-google.server");
  const g = await ownerGoogle(businessId);
  if (!g.locationRef) throw new Error("Choose your Google location under Integrations & Social Media → Connected accounts first.");
  const { data: platform } = await sb.from("review_platforms").select("id").eq("business_id", businessId).eq("platform_key", "google").is("branch_id", null).maybeSingle();
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const mark = async (patch: { last_synced_at?: string; sync_error: string }) => {
    if (platform) await sb.from("review_platforms").update(patch).eq("id", platform.id);
    const credPatch = patch.sync_error
      ? { status: "error", last_error: patch.sync_error }
      : { status: "ok", last_error: "", last_success_at: new Date().toISOString() };
    const { error: credErr } = await supabaseAdmin
      .from("integration_credentials")
      .update(credPatch)
      .eq("business_id", businessId)
      .eq("scope", "business")
      .eq("provider", "owner_oauth_google_profile")
      .is("revoked_at", null);
    if (credErr) console.error("Failed to update Google sync status:", credErr.message);
  };
  let added = 0, updated = 0;
  try {
    const { data: existingRows } = await sb.from("review_inbox").select("id, external_id, rating, review_text, reply_text, reply_status").eq("business_id", businessId).eq("source", "google").not("external_id", "is", null).limit(5000);
    const existing = new Map((existingRows ?? []).map((r) => [r.external_id!, r]));
    const seenNew = new Set<string>();
    let page: string | undefined;
    for (let i = 0; i < SYNC_MAX_PAGES; i++) {
      const res = await g.fetch<{ reviews?: GoogleReview[]; nextPageToken?: string }>(`/my_business/v4/${g.locationRef}/reviews?pageSize=50${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
      const fresh = [];
      for (const r of res.reviews ?? []) {
        const m = mapGoogleReview(r);
        if (!m) continue;
        const cur = existing.get(m.external_id);
        if (cur) {
          const patch = syncPatch(cur, m);
          if (patch) { const { error } = await sb.from("review_inbox").update(patch).eq("id", cur.id); if (!error) updated++; }
        } else {
          if (seenNew.has(m.external_id)) continue;
          seenNew.add(m.external_id);
          fresh.push({
            business_id: businessId, source: "google", external_id: m.external_id, reviewer_name: m.reviewer_name, rating: m.rating,
            review_text: m.review_text, review_date: m.review_date, escalated: m.rating <= 2,
            ...(m.reply_text ? { reply_text: m.reply_text, reply_status: "posted", posted_at: m.replied_at, published_via: "google" } : {}),
          });
        }
      }
      if (fresh.length) {
        // ignoreDuplicates keeps previously imported reviews (CSV or earlier syncs) untouched.
        const { error } = await sb.from("review_inbox").upsert(fresh, { onConflict: "business_id,source,external_id", ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        added += fresh.length;
      }
      page = res.nextPageToken;
      if (!page) break;
    }
    await mark({ last_synced_at: new Date().toISOString(), sync_error: "" });
  } catch (e) {
    await mark({ sync_error: (e instanceof Error ? e.message : "Sync failed").slice(0, 500) });
    throw e;
  }
  return { added, updated };
}
