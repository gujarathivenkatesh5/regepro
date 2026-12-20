import { describe, expect, it } from "vitest";
import { accountActionRight, allows, loyaltyAccess, sourceActionRight, LOYALTY_KEYS } from "@/lib/loyalty-access";
import { PERMISSIONS } from "@/lib/people-rules";

const staff = (...perms: string[]) => loyaltyAccess({ all: false, perms });

describe("loyalty staff rights", () => {
  it("gives owners and loyalty managers every right", () => {
    for (const a of [loyaltyAccess({ all: true, perms: [] }), staff("loyalty.manage")]) {
      expect(Object.values(a).every(Boolean)).toBe(true);
    }
  });
  it("a stamp-only person can add stamps and read cards, nothing else", () => {
    expect(staff("loyalty.earn")).toEqual({ manage: false, read: true, enrol: false, earn: true, redeem: false, sell: false, correct: false, referrals: false });
  });
  it("read-only access changes nothing", () => {
    const a = staff("loyalty.view");
    expect(a.read).toBe(true);
    expect([a.manage, a.enrol, a.earn, a.redeem, a.sell, a.correct, a.referrals].some(Boolean)).toBe(false);
  });
  it("someone without a loyalty right cannot read or act", () => {
    expect(Object.values(staff("crm.view", "promotions.redeem")).some(Boolean)).toBe(false);
  });
  it("loading money needs the selling right, awarding points the earning right", () => {
    expect(accountActionRight("credit", "prepaid")).toBe("sell");
    expect(accountActionRight("credit", "gift")).toBe("sell");
    expect(accountActionRight("credit", "points")).toBe("earn");
    expect(accountActionRight("redeem", "points")).toBe("redeem");
    expect(accountActionRight("adjust", "prepaid")).toBe("correct");
    expect(accountActionRight("reverse", "points")).toBe("correct");
    for (const k of ["details", "revoke", "restore"]) expect(accountActionRight(k, "points")).toBe("manage");
  });
  it("rule-based actions map to earn, sell and redeem", () => {
    expect(sourceActionRight("purchase")).toBe("earn");
    expect(sourceActionRight("top_up")).toBe("sell");
    expect(sourceActionRight("reward")).toBe("redeem");
    expect(sourceActionRight("anything")).toBe("manage");
    expect(allows(staff("loyalty.sell"), sourceActionRight("top_up"))).toBe(true);
    expect(allows(staff("loyalty.sell"), sourceActionRight("purchase"))).toBe(false);
  });
  it("every loyalty right can be put in a staff role", () => {
    const keys = PERMISSIONS.map((p) => p.key as string);
    for (const k of LOYALTY_KEYS) expect(keys).toContain(k);
  });
});
