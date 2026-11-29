import { describe, expect, it } from "vitest";
import { businessLink, isValidBid, normaliseBid, reviewLink } from "@/lib/bid";
import { activityLabel, limitState, qrColourScannable } from "@/lib/plan-limits";

describe("business ID (BID)", () => {
  it("accepts the BIZ- plus 8 characters format", () => {
    expect(isValidBid("BIZ-7K9P2X8M")).toBe(true);
    expect(isValidBid("biz-7k9p2x8m ")).toBe(true);
  });
  it("rejects look-alike characters (0, O, 1, I) and wrong lengths", () => {
    expect(isValidBid("BIZ-7K9P2X8O")).toBe(false);
    expect(isValidBid("BIZ-7K9P2X81")).toBe(false);
    expect(isValidBid("BIZ-7K9P2X8")).toBe(false);
    expect(isValidBid("123456")).toBe(false);
  });
  it("builds short public links", () => {
    expect(normaliseBid(" biz-a82m5q9t")).toBe("BIZ-A82M5Q9T");
    expect(reviewLink("https://x.app/", "BIZ-A82M5Q9T")).toBe("https://x.app/review/BIZ-A82M5Q9T");
    expect(reviewLink("https://x.app", "BIZ-A82M5Q9T", "qr")).toBe("https://x.app/review/BIZ-A82M5Q9T?src=qr");
    expect(businessLink("https://x.app", "BIZ-A82M5Q9T")).toBe("https://x.app/business/BIZ-A82M5Q9T");
  });
});

describe("plan limits", () => {
  it("is reached when usage equals the limit", () => {
    expect(limitState(1, 1).reached).toBe(true);
    expect(limitState(0, 1).reached).toBe(false);
    expect(limitState(3, 5).label).toBe("3 of 5");
  });
  it("never reaches an unlimited plan", () => {
    expect(limitState(10000, null).reached).toBe(false);
  });
});

describe("QR colour", () => {
  it("allows dark colours and refuses light ones", () => {
    expect(qrColourScannable("#000000")).toBe(true);
    expect(qrColourScannable("#1e3a8a")).toBe(true);
    expect(qrColourScannable("#ffff00")).toBe(false);
    expect(qrColourScannable("nope")).toBe(false);
  });
});

describe("activity labels", () => {
  it("describes organisation changes in plain words", () => {
    expect(activityLabel("branch.created")).toBe("Branch added");
    expect(activityLabel("plan.updated")).toBe("Plan changed");
  });
});
