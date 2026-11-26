import { describe, expect, it } from "vitest";
import { csvToReviews, customPlatformKey, matchPlatform, parseDate, platformOptions, platformStats, reviewDestinationClickCount, reviewDestinationClickSource, reviewPlatformCapability, suggestedFor, validateReviewDestinationUrl } from "@/lib/review-platforms";

describe("review platforms", () => {
  it("custom platform keys are safe slugs", () => {
    expect(customPlatformKey("Wedding Wire!")).toBe("c-wedding-wire");
    expect(customPlatformKey("@@@")).toBe("");
  });
  it("hidden presets drop out, enabled customs and already-used keys appear", () => {
    const rows = [
      { platform_key: "zomato", name: "Zomato", enabled: false, is_custom: false },
      { platform_key: "c-dineout", name: "Dineout", enabled: true, is_custom: true },
    ];
    const keys = platformOptions(rows, ["zomato"]).map((o) => o.value);
    expect(keys).toContain("c-dineout");
    expect(keys.filter((k) => k === "zomato")).toHaveLength(1);
    expect(platformOptions(rows).map((o) => o.value)).not.toContain("zomato");
  });
  it("matches platform names loosely", () => {
    expect(matchPlatform("Booking.com")).toBe("booking-com");
    expect(matchPlatform("GOOGLE")).toBe("google");
    expect(matchPlatform("Unknown site")).toBe("");
  });
  it("includes the major review directories as manual-link options", () => {
    const names = platformOptions([]).map((option) => option.label);
    expect(names).toContain("Yelp");
    expect(names).toContain("Bing Places");
    expect(names).toContain("Agoda");
    expect(names).toContain("Shopify product reviews");
  });
  it("suggests category platforms", () => {
    expect(suggestedFor("healthcare_wellness")).toEqual(["practo"]);
    expect(suggestedFor("unknown")).toEqual([]);
  });
  it("dates: ISO and Indian format, invalid rejected", () => {
    expect(parseDate("2026-11-05")).toBe("2026-11-05");
    expect(parseDate("05/11/2026")).toBe("2026-11-05");
    expect(parseDate("31/02/2026")).toBeNull();
  });
  it("CSV import skips rows without a 1-5 rating and falls back to the chosen platform", () => {
    const csv = "Platform,Name,Rating,Review,Date\nZomato,Asha,5,Great food,01/11/2026\nNowhere,Ravi,4,Good,\n,Bad,9,x,\n";
    const { reviews, skipped } = csvToReviews(csv, "google", [], "2026-11-23");
    expect(skipped).toBe(1);
    expect(reviews[0]).toEqual({ source: "zomato", reviewer_name: "Asha", rating: 5, review_text: "Great food", review_date: "2026-11-01" });
    expect(reviews[1]?.source).toBe("google");
    expect(reviews[1]?.review_date).toBe("2026-11-23");
  });
  it("per-platform stats", () => {
    const s = platformStats([
      { source: "google", rating: 5, reply_status: "posted", review_date: "2026-11-01" },
      { source: "google", rating: 4, reply_status: "unanswered", review_date: "2026-11-03" },
      { source: "zomato", rating: 2, reply_status: "unanswered", review_date: "2026-11-02" },
    ]);
    expect(s[0]).toEqual({ key: "google", count: 2, average: 4.5, unanswered: 1, lastDate: "2026-11-03" });
    expect(s[1]?.average).toBe(2);
  });
  it("accepts only safe HTTPS review destinations", () => {
    expect(validateReviewDestinationUrl("https://reviews.example.com/place")).not.toBeNull();
    expect(validateReviewDestinationUrl("http://reviews.example.com/place")).toBeNull();
    expect(validateReviewDestinationUrl("https://user:pass@example.com/review")).toBeNull();
  });
  it("keeps review clicks distinct from QR scans and counts them by destination", () => {
    const id = "550e8400-e29b-41d4-a716-446655440000";
    const source = reviewDestinationClickSource(id, "review-qr-abc123");
    expect(source).toBe("d550e8400e29b-review-qr-ab");
    expect(reviewDestinationClickCount([
      { event: "review_destination_click", source },
      { event: "review_destination_click", source: reviewDestinationClickSource(id) },
      { event: "qr_scan", source: "review-qr-abc123" },
    ], id)).toBe(2);
  });
  it("labels Google as the only live review sync", () => {
    expect(reviewPlatformCapability("google")).toBe("Live sync + public review link");
    expect(reviewPlatformCapability("yelp")).toBe("Public review link + manual import");
  });
});
