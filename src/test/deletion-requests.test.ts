import { describe, expect, it } from "vitest";
import { cleanSearch, completionText, dependencyLines, nextStep, requestActions, requestBlockReason, reviewerLabel } from "@/lib/deletion-requests";

const owner = { userId: "o", isAdmin: false, canManage: true };
const staff = { userId: "s", isAdmin: false, canManage: false };
const admin = { userId: "a", isAdmin: true, canManage: true };

describe("deletion requests", () => {
  it("needs a record, a real reason and the typed confirmation", () => {
    expect(requestBlockReason({ type: "customer", subjectId: "", reason: "Customer asked us to", confirm: "C-1" })).toMatch(/Choose/);
    expect(requestBlockReason({ type: "customer", subjectId: "x", reason: "too short", confirm: "C-1" })).toMatch(/at least 10/);
    expect(requestBlockReason({ type: "customer", subjectId: "x", reason: "Customer asked us to", confirm: " " })).toMatch(/confirmation/);
    expect(requestBlockReason({ type: "business", subjectId: "", reason: "We are closing the shop", confirm: "BIZ-1" })).toBeNull();
  });
  it("lets the business decide customer and staff requests, and only the admin decide owner and closure requests", () => {
    const biz = { status: "pending", reviewer_scope: "business", requested_by: "s" } as const;
    const plat = { status: "pending", reviewer_scope: "platform", requested_by: "o" } as const;
    expect(requestActions(biz, owner).decide).toBe(true);
    expect(requestActions(biz, staff).decide).toBe(false);
    expect(requestActions(plat, owner).decide).toBe(false);
    expect(requestActions(plat, admin).decide).toBe(true);
    expect(reviewerLabel("platform")).toBe("ReviewGeniePro admin");
  });
  it("lets the requester cancel an open request but never a closed one", () => {
    expect(requestActions({ status: "pending", reviewer_scope: "platform", requested_by: "o" }, owner).cancel).toBe(true);
    expect(requestActions({ status: "approved", reviewer_scope: "business", requested_by: "s" }, staff).cancel).toBe(true);
    expect(requestActions({ status: "completed", reviewer_scope: "business", requested_by: "s" }, staff).cancel).toBe(false);
    expect(requestActions({ status: "rejected", reviewer_scope: "business", requested_by: "s" }, owner).decide).toBe(false);
  });
  it("offers a completion check only after approval", () => {
    expect(requestActions({ status: "pending", reviewer_scope: "business", requested_by: "s" }, owner).verify).toBe(false);
    expect(requestActions({ status: "approved", reviewer_scope: "business", requested_by: "s" }, owner).verify).toBe(true);
    expect(requestActions({ status: "approved", reviewer_scope: "business", requested_by: "x" }, staff).verify).toBe(false);
  });
  it("says that approval removes nothing by itself", () => {
    expect(nextStep({ status: "approved", subject_type: "customer" })).toMatch(/nothing removed yet/);
    expect(nextStep({ status: "approved", subject_type: "business" })).toMatch(/Deleted items/);
    expect(nextStep({ status: "pending", subject_type: "business" })).toBeNull();
  });
  it("reports completion only from a verified report and never claims files or backups", () => {
    expect(completionText(null)).toBeNull();
    expect(completionText({ verified: false, state: "customer_record_removed" })).toBeNull();
    const text = completionText({ verified: true, state: "business_in_deleted_items" });
    expect(text).toMatch(/Deleted items/);
    expect(text).toMatch(/backup copies are not covered/);
  });
  it("lists only linked records that exist", () => {
    expect(dependencyLines({ loyalty_cards: 2, vouchers: 0, has_login: true })).toEqual(["2 stamp cards", "has a staff login"]);
    expect(dependencyLines(null)).toEqual([]);
  });
  it("strips filter characters from search text", () => {
    expect(cleanSearch("Ravi,(x)%")).toBe("Ravix");
    expect(cleanSearch("a@b.in")).toBe("a@b.in");
  });
});
