// Server-only Google Business Profile access through the Lovable connector gateway, plus the shared
// review sync used by owners ("Sync now") and the scheduled job. Never import from browser code.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { GOOGLE_LOCATION_RE, SYNC_MAX_PAGES, mapGoogleReview, syncPatch, type GoogleReview } from "./google-reviews";

type Sb = SupabaseClient<Database>;
/** Shared workspace Google accounts must never act for customer businesses. */
export function googleConnected(): boolean { return false; }
export async function gbpFetch<T>(_path: string, _init: { method?: string; body?: unknown } = {}): Promise<T> {
  throw new Error("Business-owned Google authorization is required. Shared platform Google accounts are disabled for business operations.");
}

export type GoogleLocation = { ref: string; title: string; address: string };

export async function listGoogleLocations(): Promise<GoogleLocation[]> {
  const out: GoogleLocation[] = [];
  let accPage: string | undefined;
  for (let i = 0; i < 5; i++) {
    const acc = await gbpFetch<{ accounts?: { name: string }[]; nextPageToken?: string }>(`/account_management/v1/accounts${accPage ? `?pageToken=${encodeURIComponent(accPage)}` : ""}`);
    for (const a of acc.accounts ?? []) {
      let locPage: string | undefined;
      for (let j = 0; j < 10; j++) {
        const q = `readMask=name,title,storefrontAddress&pageSize=100${locPage ? `&pageToken=${encodeURIComponent(locPage)}` : ""}`;
        const loc = await gbpFetch<{ locations?: { name: string; title?: string; storefrontAddress?: { addressLines?: string[]; locality?: string } }[]; nextPageToken?: string }>(`/business_information/v1/${a.name}/locations?${q}`);
        for (const l of loc.locations ?? []) {
          const ref = `${a.name}/${l.name}`;
          if (GOOGLE_LOCATION_RE.test(ref)) out.push({ ref, title: l.title ?? "", address: [...(l.storefrontAddress?.addressLines ?? []), l.storefrontAddress?.locality ?? ""].filter(Boolean).join(", ") });
        }
        locPage = loc.nextPageToken;
        if (!locPage) break;
      }
    }
    accPage = acc.nextPageToken;
    if (!accPage) break;
  }
  return out;
}

/** Pulls Google reviews into review_inbox for one business. Works with the owner's client or the admin client. */
export async function syncBusinessGoogle(sb: Sb, businessId: string): Promise<{ added: number; updated: number }> {
  if (!googleConnected()) throw new Error("Business-owned Google authorization is required; shared-account sync is disabled.");
  const { data: platform } = await sb.from("review_platforms").select("id, external_ref").eq("business_id", businessId).eq("platform_key", "google").is("branch_id", null).maybeSingle();
  if (!platform?.external_ref || !GOOGLE_LOCATION_RE.test(platform.external_ref)) throw new Error("This business isn't linked to a Google profile yet");
  let added = 0, updated = 0;
  try {
    const { data: existingRows } = await sb.from("review_inbox").select("id, external_id, rating, review_text, reply_text, reply_status").eq("business_id", businessId).eq("source", "google").not("external_id", "is", null).limit(5000);
    const existing = new Map((existingRows ?? []).map((r) => [r.external_id!, r]));
    let page: string | undefined;
    for (let i = 0; i < SYNC_MAX_PAGES; i++) {
      const res = await gbpFetch<{ reviews?: GoogleReview[]; nextPageToken?: string }>(`/my_business/v4/${platform.external_ref}/reviews?pageSize=50${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`);
      const fresh = [];
      for (const g of res.reviews ?? []) {
        const m = mapGoogleReview(g);
        if (!m) continue;
        const cur = existing.get(m.external_id);
        if (cur) {
          const patch = syncPatch(cur, m);
          if (patch) { const { error } = await sb.from("review_inbox").update(patch).eq("id", cur.id); if (!error) updated++; }
        } else {
          fresh.push({
            business_id: businessId, source: "google", external_id: m.external_id, reviewer_name: m.reviewer_name, rating: m.rating,
            review_text: m.review_text, review_date: m.review_date, escalated: m.rating <= 2,
            ...(m.reply_text ? { reply_text: m.reply_text, reply_status: "posted", posted_at: m.replied_at, published_via: "google" } : {}),
          });
        }
      }
      if (fresh.length) {
        const { error } = await sb.from("review_inbox").upsert(fresh, { onConflict: "business_id,source,external_id", ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        added += fresh.length;
      }
      page = res.nextPageToken;
      if (!page) break;
    }
    await sb.from("review_platforms").update({ last_synced_at: new Date().toISOString(), sync_error: "" }).eq("id", platform.id);
  } catch (e) {
    await sb.from("review_platforms").update({ sync_error: (e instanceof Error ? e.message : "Sync failed").slice(0, 500) }).eq("id", platform.id);
    throw e;
  }
  return { added, updated };
}
