import { describe, expect, it } from "vitest";
import { cleanStaffCode, staffReviewLink, verifyQrStaff, withQrStaff } from "@/lib/staff-review-link";

const A = "aaaaaaaaaaaa";
const B = "bbbbbbbbbbbb";
const page = (bid: string, code: string, name: string) => ({ business_id: bid, staff: { code, name, designation: "Waiter", photo: "" } });

describe("staff QR review link", () => {
  it("builds a link that carries the public staff code, not a private ID", () => {
    expect(staffReviewLink("https://x.app/", "445571", A)).toBe("https://x.app/r/445571?staff=aaaaaaaaaaaa");
  });

  it("scanning Staff A's QR selects Staff A and Staff B's selects Staff B", () => {
    const a = verifyQrStaff(page("445571", A, "Staff A"), "445571", A);
    const b = verifyQrStaff(page("445571", B, "Staff B"), "445571", B);
    expect(a.state === "ok" && a.staff.name).toBe("Staff A");
    expect(b.state === "ok" && b.staff.name).toBe("Staff B");
  });

  it("rejects a staff code that belongs to another business", () => {
    expect(verifyQrStaff(page("111111", A, "Staff A"), "445571", A).state).toBe("invalid");
  });

  it("rejects missing, replaced or switched-off codes instead of falling back", () => {
    expect(verifyQrStaff(null, "445571", A).state).toBe("invalid");
    expect(verifyQrStaff(page("445571", B, "Staff B"), "445571", A).state).toBe("invalid");
  });

  it("ignores malformed codes in the URL", () => {
    expect(cleanStaffCode("not-a-code")).toBeNull();
    expect(cleanStaffCode(A)).toBe(A);
  });

  it("puts the scanned staff member first without duplicating them", () => {
    const list = withQrStaff([{ name: "Owner", gender: "", role: "Owner" }, { name: "Staff A", gender: "", role: "" }], { code: A, name: "Staff A", designation: "Waiter", photo: "" });
    expect(list.map((m) => m.name)).toEqual(["Staff A", "Owner"]);
  });

  it("preserves recorded gender and role from matching team entry (case-insensitive) when scanning QR", () => {
    const list = withQrStaff(
      [
        { name: "Owner", gender: "Male", role: "Owner" },
        { name: "Dr. Priya", gender: "Female", role: "Orthodontist" },
      ],
      { code: A, name: "dr. priya ", designation: "", photo: "" },
    );
    expect(list).toEqual([
      { name: "Dr. Priya", gender: "Female", role: "Orthodontist" },
      { name: "Owner", gender: "Male", role: "Owner" },
    ]);
  });
});

import { teamQrStaff } from "@/lib/staff-review-link";
describe("staff review QR (?src) from Staff QR & invitations", () => {
  it("chooses the linked team member", () => {
    expect(teamQrStaff({ state: "ok", name: "Kavya Menon", role: "Stylist" })).toEqual({ state: "ok", staff: { code: "", name: "Kavya Menon", designation: "Stylist", photo: "" } });
  });
  it("a switched-off staff QR chooses nobody and says so", () => {
    expect(teamQrStaff({ state: "inactive" })).toEqual({ state: "invalid" });
  });
  it("campaign or unknown codes are attribution only", () => {
    expect(teamQrStaff(null)).toBeNull();
    expect(teamQrStaff({ state: "unlinked" })).toBeNull();
  });
});
