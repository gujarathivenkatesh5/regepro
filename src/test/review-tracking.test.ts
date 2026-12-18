import { describe, expect, it } from "vitest";
import { REVIEW_TRACKING_EVENTS, captureReviewProgress, reviewEventLabel, trackingConversion } from "@/lib/review-tracking";
import { PRESET_PLATFORMS, reviewDestinationClickSource, reviewDestinationTrackingCounts } from "@/lib/review-platforms";

describe("Universal review tracking", () => {
  for (const name of [...PRESET_PLATFORMS.map(p => p.name), "Custom business platform"]) {
    it(`${name}: opening is never approval or submission`, () => {
      expect(reviewEventLabel("review_platform_open", name)).toBe(`Opened ${name} (attempt)`);
      expect(reviewEventLabel("review_copied", name)).toBe("Copied");
      expect(reviewEventLabel("review_submission_confirmed", name)).toBe("Submission Confirmed (Customer Reported)");
    });
  }
  it("counts no conversion without opens and uses only explicit confirmations", () => {
    expect(trackingConversion(0, 0)).toBeNull();
    expect(trackingConversion(10, 0)).toBe(0);
    expect(trackingConversion(4, 1)).toBe(25);
  });
  it("does not offer an approved or verified-publication visitor event", () => {
    expect(REVIEW_TRACKING_EVENTS).not.toContain("approved");
    expect(REVIEW_TRACKING_EVENTS).not.toContain("review_verified");
  });
  it("retries the original draft callback even after a different draft is displayed", async () => {
    const written: string[] = [];
    let current = async () => { written.push("draft A"); };
    const retry = captureReviewProgress(current, "review_copied", undefined, "A's text");
    current = async () => { written.push("draft B"); };
    await retry();
    expect(written).toEqual(["draft A"]);
  });
  it("counts destination-keyed opens separately from legacy source clicks", () => {
    const id = "550e8400-e29b-41d4-a716-446655440000";
    expect(reviewDestinationTrackingCounts([
      { event: "review_platform_open", destination_id: id, source: "" },
      { event: "review_platform_open", destination_id: "another", source: "" },
      { event: "review_returned", destination_id: id, source: "" },
      { event: "review_destination_click", source: reviewDestinationClickSource(id) },
    ], id)).toEqual({ opens: 1, legacyClicks: 1 });
  });
});