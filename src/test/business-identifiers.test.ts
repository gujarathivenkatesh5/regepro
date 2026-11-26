import { describe, expect, it } from "vitest";
import { businessIdentifierRows, formatRecordRef } from "@/lib/business-identifiers";

describe("business identifiers", () => {
  it("shows the database ID as the one Business ID, first", () => {
    const rows = businessIdentifierRows({ id: "123456", bid: "BIZ-TFSH4RGK", recordRef: "BUSHCHSXKR" });
    expect(rows[0]).toMatchObject({ kind: "business_id", label: "Business ID", value: "123456", primary: true });
  });
  it("never labels the QR code or record reference as the Business ID", () => {
    const rows = businessIdentifierRows({ id: "123456", bid: "BIZ-TFSH4RGK", recordRef: "BUSHCHSXKR" });
    expect(rows.filter((r) => r.label === "Business ID").map((r) => r.value)).toEqual(["123456"]);
    expect(rows.find((r) => r.kind === "link_code")?.value).toBe("BIZ-TFSH4RGK");
    expect(rows.find((r) => r.kind === "record_ref")?.value).toBe("BUS-HCHSXKR");
  });
  it("omits aliases that do not exist", () => {
    expect(businessIdentifierRows({ id: "123456" }).map((r) => r.kind)).toEqual(["business_id"]);
  });
  it("formats record references with a dash", () => {
    expect(formatRecordRef("bushchsxkr")).toBe("BUS-HCHSXKR");
  });
});
