import { describe, expect, it } from "vitest";
import { businessIdentifierRows, displayBusinessId } from "@/lib/business-identifiers";

describe("business identifiers", () => {
  it("shows only one Business ID, and it is the BIZ code", () => {
    const rows = businessIdentifierRows({ id: "123456", bid: "BIZ-TFSH4RGK" });
    expect(rows).toEqual([{ label: "Business ID", value: "BIZ-TFSH4RGK" }]);
  });
  it("never shows the internal number when a BIZ code exists", () => {
    expect(displayBusinessId({ id: "123456", bid: "BIZ-TFSH4RGK" })).toBe("BIZ-TFSH4RGK");
  });
});
