import { describe, expect, it } from "vitest";
import { canUseVisits, packCodeFrom, packState, remainingVisits } from "@/lib/visit-packs";

const now = Date.parse("2026-12-12T12:00:00Z");
const base = { status: "active", visits_total: 5, visits_used: 2, expires_at: null as string | null };

describe("visit packs", () => {
  it("shows visits left as total minus used", () => {
    expect(remainingVisits(base)).toBe(3);
  });
  it("refunded beats expired beats used up", () => {
    expect(packState({ ...base, status: "refunded", expires_at: "2026-01-01T00:00:00Z" }, now)).toBe("refunded");
    expect(packState({ ...base, visits_used: 5, expires_at: "2026-01-01T00:00:00Z" }, now)).toBe("expired");
    expect(packState({ ...base, visits_used: 5 }, now)).toBe("used_up");
    expect(packState(base, now)).toBe("active");
  });
  it("refuses using more visits than are left, or on expired and refunded packs", () => {
    expect(canUseVisits(base, 3, now)).toBe(true);
    expect(canUseVisits(base, 4, now)).toBe(false);
    expect(canUseVisits({ ...base, expires_at: "2026-12-12T11:59:00Z" }, 1, now)).toBe(false);
    expect(canUseVisits({ ...base, status: "refunded" }, 1, now)).toBe(false);
  });
  it("reads the code from a scanned pack link or typed code", () => {
    expect(packCodeFrom("https://www.reviewgeniepro.in/visit-pack/ab12cd34")).toBe("AB12CD34");
    expect(packCodeFrom(" gtdxdj8s ")).toBe("GTDXDJ8S");
    expect(packCodeFrom("bad code!")).toBeNull();
  });
});
