import { describe, expect, it } from "vitest";
import { friendlyDbError } from "@/lib/db-errors";

describe("friendlyDbError", () => {
  it("explains plan feature gates", () => {
    expect(friendlyDbError({ code: "42501", message: 'new row violates row-level security policy "feature gate landing" for table "landing_pages"' })).toMatch(/plan/);
  });
  it("explains duplicates", () => {
    expect(friendlyDbError({ code: "23505", message: "duplicate key" })).toMatch(/already in use/);
  });
  it("never echoes raw text", () => {
    expect(friendlyDbError({ code: "XX000", message: "internal boom" })).not.toMatch(/boom/);
  });
});
