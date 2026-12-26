import { describe, expect, it } from "vitest";
import {
  buildWalletMetadata,
  isValidOptionalDob,
  isValidOptionalEmail,
} from "@/lib/wallet-profile";

describe("wallet-profile helpers", () => {
  it("validates optional DOB accurately", () => {
    expect(isValidOptionalDob("", "2026-12-26")).toBe(true);
    expect(isValidOptionalDob("1995-08-15", "2026-12-26")).toBe(true);
    expect(isValidOptionalDob("2026-12-26", "2026-12-26")).toBe(true);
    expect(isValidOptionalDob("2026-12-27", "2026-12-26")).toBe(false);
    expect(isValidOptionalDob("2026-02-31", "2026-12-26")).toBe(false);
    expect(isValidOptionalDob("1899-12-31", "2026-12-26")).toBe(false);
    expect(isValidOptionalDob("15-08-1995", "2026-12-26")).toBe(false);
  });

  it("validates optional email accurately", () => {
    expect(isValidOptionalEmail("")).toBe(true);
    expect(isValidOptionalEmail("user@example.com")).toBe(true);
    expect(isValidOptionalEmail("bad-email")).toBe(false);
  });

  it("builds metadata patch omitting blank values", () => {
    expect(
      buildWalletMetadata({
        name: "  Ananya  ",
        email: "  ANANYA@EXAMPLE.COM ",
        mobileWithPlus: "+919876543210",
        dob: "",
      }),
    ).toEqual({
      full_name: "Ananya",
      wallet_email: "ananya@example.com",
      wallet_mobile: "+919876543210",
    });
  });
});
