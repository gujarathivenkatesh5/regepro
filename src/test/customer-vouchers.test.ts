import { describe, expect, it } from "vitest";
import { canRedeem, offerText, usesLeft, voucherCodeFrom, voucherState } from "@/lib/customer-vouchers";

const now = Date.parse("2026-12-14T12:00:00Z");
const base = { status: "active", used_count: 0, max_uses: 1, valid_from: null, expires_at: null, min_order: 0 };

describe("customer vouchers", () => {
  it("cancelled beats everything", () => expect(voucherState({ ...base, status: "revoked", used_count: 1 }, now)).toBe("revoked"));
  it("expires exactly at its end time", () => expect(voucherState({ ...base, expires_at: "2026-12-14T12:00:00Z" }, now)).toBe("expired"));
  it("is used up after its last use", () => expect(voucherState({ ...base, used_count: 1 }, now)).toBe("used_up"));
  it("is not valid before its start", () => expect(voucherState({ ...base, valid_from: "2026-12-15T00:00:00Z" }, now)).toBe("scheduled"));
  it("uses left never negative", () => expect(usesLeft({ used_count: 5, max_uses: 3 })).toBe(0));
  it("refuses a bill below the minimum order", () => {
    expect(canRedeem({ ...base, min_order: 500 }, 400, now)).toBe(false);
    expect(canRedeem({ ...base, min_order: 500 }, 500, now)).toBe(true);
  });
  it("can't redeem a used voucher", () => expect(canRedeem({ ...base, used_count: 1 }, 0, now)).toBe(false));
  it("offer text", () => {
    expect(offerText({ kind: "discount", discount_type: "percent", value: 10, reward: "" }, String)).toBe("10% off");
    expect(offerText({ kind: "reward", discount_type: null, value: null, reward: "Free coffee" }, String)).toBe("Free coffee");
  });
  it("reads codes from links", () => {
    expect(voucherCodeFrom("https://reviewgeniepro.in/my-voucher/abcd2345XY")).toBe("ABCD2345XY");
    expect(voucherCodeFrom("bad code!")).toBeNull();
  });
});
