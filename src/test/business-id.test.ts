import { describe, expect, it } from "vitest";
import { businessIdSchema, isBusinessId, normalizeBusinessIdInput } from "@/lib/business-id";

describe("business IDs", () => {
  it("accepts ten-character uppercase alphanumeric IDs", () => {
    expect(businessIdSchema.parse("AB23CD45EF")).toBe("AB23CD45EF");
    expect(isBusinessId("AB23CD45E")).toBe(false);
    expect(isBusinessId("AB23CD45EF6")).toBe(false);
  });
  it("preserves existing numeric and alphanumeric six-character IDs", () => {
    expect(isBusinessId("123456")).toBe(true);
    expect(isBusinessId("AB23CD")).toBe(true);
    expect(isBusinessId("12345")).toBe(false);
  });
  it("keeps letters in entry fields and limits input to ten characters", () => {
    expect(normalizeBusinessIdInput("ab23 cd45-ef99")).toBe("AB23CD45EF");
  });
});