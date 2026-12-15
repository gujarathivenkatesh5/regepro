import { describe, expect, it } from "vitest";
import { deleteOutcome, depsSummary, programError } from "@/lib/loyalty-program-lifecycle";
const none = { status: "active", stamp_cards: 0, balance_cards: 0, visit_packs: 0, referrals: 0 };
describe("loyalty programme delete", () => {
  it("permanently deletes only when nothing depends on it", () => expect(deleteOutcome(none)).toBe("delete"));
  it("archives when any customer card, pack or referral exists", () => {
    expect(deleteOutcome({ ...none, stamp_cards: 1 })).toBe("archive");
    expect(deleteOutcome({ ...none, visit_packs: 2 })).toBe("archive");
    expect(depsSummary({ ...none, balance_cards: 1, referrals: 3 })).toBe("1 balance card, 3 referrals");
  });
  it("hides raw database errors", () => expect(programError(new Error('violates foreign key constraint "x"'))).not.toContain("constraint"));
});
