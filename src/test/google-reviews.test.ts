import { describe, expect, it } from "vitest";
import { canPublishToGoogle, mapGoogleReview, syncPatch } from "@/lib/google-reviews";

describe("Google review sync", () => {
  it("maps star words and keeps the customer's original words", () => {
    const m = mapGoogleReview({ reviewId: "abc", starRating: "FOUR", reviewer: { displayName: "Asha" }, comment: "Bahut accha (Translated by Google) Very good", createTime: "2026-11-01T10:00:00Z" });
    expect(m).toMatchObject({ external_id: "abc", rating: 4, reviewer_name: "Asha", review_text: "Bahut accha", review_date: "2026-11-01", reply_text: null });
  });
  it("skips reviews without a star rating and hides anonymous names", () => {
    expect(mapGoogleReview({ reviewId: "x", starRating: "STAR_RATING_UNSPECIFIED" })).toBeNull();
    expect(mapGoogleReview({ reviewId: "x", starRating: "FIVE", reviewer: { displayName: "A Google user", isAnonymous: true } })?.reviewer_name).toBe("");
  });
  it("a Google reply marks the review posted; an unpublished draft is never overwritten", () => {
    const g = mapGoogleReview({ reviewId: "a", starRating: "FIVE", comment: "Nice", reviewReply: { comment: "Thanks!", updateTime: "2026-11-02T00:00:00Z" } })!;
    expect(syncPatch({ rating: 5, review_text: "Nice", reply_text: "draft", reply_status: "draft" }, g)).toMatchObject({ reply_status: "posted", reply_text: "Thanks!", published_via: "google" });
    const noReply = mapGoogleReview({ reviewId: "a", starRating: "FIVE", comment: "Nice" })!;
    expect(syncPatch({ rating: 5, review_text: "Nice", reply_text: "my draft", reply_status: "draft" }, noReply)).toBeNull();
  });
  it("publishing needs a synced Google review and an approved reply", () => {
    expect(canPublishToGoogle({ source: "google", external_id: "a", reply_status: "approved", reply_text: "Thanks" })).toBeNull();
    expect(canPublishToGoogle({ source: "google", external_id: "a", reply_status: "draft", reply_text: "Thanks" })).toMatch(/Approve/);
    expect(canPublishToGoogle({ source: "zomato", external_id: "a", reply_status: "approved", reply_text: "Thanks" })).not.toBeNull();
    expect(canPublishToGoogle({ source: "google", external_id: null, reply_status: "approved", reply_text: "Thanks" })).not.toBeNull();
  });
});
