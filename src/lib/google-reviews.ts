// Google Business Profile review sync rules (pure). Server code: src/lib/google.server.ts +
// src/lib/google-reviews.functions.ts. Covered by src/test/google-reviews.test.ts.

export const GOOGLE_LOCATION_RE = /^accounts\/[0-9A-Za-z_-]+\/locations\/[0-9A-Za-z_-]+$/;
export const GOOGLE_REPLY_MAX = 4096;
export const SYNC_MAX_PAGES = 10;

const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

export type GoogleReview = {
  name?: string;
  reviewId?: string;
  reviewer?: { displayName?: string; isAnonymous?: boolean };
  starRating?: string;
  comment?: string;
  createTime?: string;
  updateTime?: string;
  reviewReply?: { comment?: string; updateTime?: string };
};

export type MappedReview = {
  external_id: string;
  reviewer_name: string;
  rating: number;
  review_text: string;
  review_date: string;
  reply_text: string | null;
  replied_at: string | null;
};

/** Google review → inbox fields; null when it has no id or no 1–5 star rating. */
export function mapGoogleReview(g: GoogleReview): MappedReview | null {
  const id = g.reviewId || g.name?.split("/").pop() || "";
  const rating = STARS[g.starRating ?? ""] ?? 0;
  if (!id || !rating) return null;
  // Google appends machine translations after "(Translated by Google)"; keep the customer's own words.
  const original = (g.comment ?? "").split("(Original)").pop()!.split("(Translated by Google)")[0]!.trim();
  const date = (g.createTime ?? "").slice(0, 10);
  return {
    external_id: id.slice(0, 300),
    reviewer_name: (g.reviewer?.isAnonymous ? "" : g.reviewer?.displayName ?? "").slice(0, 120),
    rating,
    review_text: original.slice(0, 5000),
    review_date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10),
    reply_text: g.reviewReply?.comment ? g.reviewReply.comment.slice(0, 4000) : null,
    replied_at: g.reviewReply?.updateTime ?? null,
  };
}

export type SyncPatch = { rating?: number; review_text?: string; reply_text?: string; reply_status?: string; posted_at?: string | null; published_via?: string };

/** What a sync should write for a review that already exists in the inbox. */
export function syncPatch(
  existing: { rating: number; review_text: string; reply_text: string; reply_status: string },
  g: MappedReview,
): SyncPatch | null {
  const patch: SyncPatch = {};
  if (existing.rating !== g.rating) patch.rating = g.rating;
  if (existing.review_text !== g.review_text) patch.review_text = g.review_text;
  // A reply that exists on Google is the truth; never overwrite an owner's unpublished draft otherwise.
  if (g.reply_text && (existing.reply_status !== "posted" || existing.reply_text !== g.reply_text)) {
    patch.reply_text = g.reply_text;
    patch.reply_status = "posted";
    patch.posted_at = g.replied_at;
    patch.published_via = "google";
  }
  return Object.keys(patch).length ? patch : null;
}

/** Whether the app may publish this reply to Google. */
export function canPublishToGoogle(r: { source: string; external_id: string | null; reply_status: string; reply_text: string }): string | null {
  if (r.source !== "google" || !r.external_id) return "Only reviews synced from Google can be published from here";
  if (r.reply_status !== "approved" && r.reply_status !== "posted") return "Approve the reply first";
  const t = r.reply_text.trim();
  if (!t) return "Write a reply first";
  if (t.length > GOOGLE_REPLY_MAX) return "Google replies can be at most 4096 characters";
  return null;
}
