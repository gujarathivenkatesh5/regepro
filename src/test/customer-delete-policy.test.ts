import { describe, expect, it } from "vitest";
import { deleteBlocked, deleteError, deleteMessage, effectivePolicy, DELETE_MESSAGES } from "@/lib/customer-delete-policy";

const item = { kind: "balance_card" as const, code: "ABC123", label: "Gift", type: "gift" };
describe("customer deletion policy", () => {
  it("keeps loyalty history by default and never blocks", () => {
    const p = { policy: "RETAIN_LOYALTY_HISTORY" as const, active: [item], linked: 1 };
    expect(deleteBlocked(p)).toBe(false);
    expect(deleteMessage(p)).toBe(DELETE_MESSAGES.RETAIN_LOYALTY_HISTORY);
  });
  it("blocks only while active items exist under the strict rule", () => {
    expect(deleteBlocked({ policy: "PREVENT_DELETION_WHILE_ACTIVE", active: [item], linked: 1 })).toBe(true);
    expect(deleteBlocked({ policy: "PREVENT_DELETION_WHILE_ACTIVE", active: [], linked: 1 })).toBe(false);
  });
  it("warns that the cascade rule removes cards", () => {
    expect(deleteMessage({ policy: "CASCADE_DELETE_ASSOCIATED_ACCOUNTS", active: [], linked: 2 })).toContain("permanently remove");
  });
  it("falls back to the platform default when the owner's choice isn't permitted", () => {
    expect(effectivePolicy("CASCADE_DELETE_ASSOCIATED_ACCOUNTS", ["RETAIN_LOYALTY_HISTORY"], "RETAIN_LOYALTY_HISTORY")).toBe("RETAIN_LOYALTY_HISTORY");
    expect(effectivePolicy("PREVENT_DELETION_WHILE_ACTIVE", ["RETAIN_LOYALTY_HISTORY", "PREVENT_DELETION_WHILE_ACTIVE"], "RETAIN_LOYALTY_HISTORY")).toBe("PREVENT_DELETION_WHILE_ACTIVE");
    expect(effectivePolicy(null, ["RETAIN_LOYALTY_HISTORY"], "RETAIN_LOYALTY_HISTORY")).toBe("RETAIN_LOYALTY_HISTORY");
  });
  it("never shows a raw database error", () => {
    expect(deleteError(new Error("customer_has_active_loyalty"))).toBe(DELETE_MESSAGES.PREVENT_DELETION_WHILE_ACTIVE);
    expect(deleteError(new Error('update or delete on table "customers" violates foreign key constraint'))).not.toContain("constraint");
  });
});
