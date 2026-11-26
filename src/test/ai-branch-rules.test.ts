import { describe, expect, it } from "vitest";
import { keyMatchesScope, resolveBranchStrategy } from "@/lib/ai-branch-rules";

describe("branch AI isolation", () => {
  it("never uses another business's key", () => { expect(keyMatchesScope({ business_id: "100002", branch_ids: [] }, "100001", "branch-a")).toBe(false); });
  it("restricted keys require their assigned branch", () => {
    const key = { business_id: "100001", branch_ids: ["branch-a"] };
    expect(keyMatchesScope(key, "100001", "branch-a")).toBe(true);
    expect(keyMatchesScope(key, "100001", "branch-b")).toBe(false);
    expect(keyMatchesScope(key, "100001")).toBe(false);
  });
  it("business-wide keys work in any branch but group selection is enforced", () => {
    const key = { business_id: "100001", branch_ids: [], key_group: "reviews" };
    expect(keyMatchesScope(key, "100001", "branch-b", "reviews")).toBe(true);
    expect(keyMatchesScope(key, "100001", "branch-b", "sales")).toBe(false);
  });
  it("inherits business strategy unless the branch overrides it", () => {
    expect(resolveBranchStrategy("least_used", { key_strategy: null, routes: {} })).toBe("least_used");
    expect(resolveBranchStrategy("least_used", { key_strategy: "weighted", routes: {} })).toBe("weighted");
  });
});