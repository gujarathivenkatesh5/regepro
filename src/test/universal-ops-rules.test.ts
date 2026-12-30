import { describe, expect, it } from "vitest";
import {
  findAssetConflicts,
  findKitConflicts,
  getBlueprintAssetHints,
  getDocumentExpiryState,
  hasTimeOverlap,
  INDUSTRY_BLUEPRINTS,
  mergeBlueprintsForCategories,
} from "@/lib/universal-ops-rules";

describe("universal-ops-rules", () => {
  it("detects overlapping bookings and allows adjacent non-overlapping windows", () => {
    expect(
      hasTimeOverlap(
        { startAt: "2026-12-21T10:00:00Z", endAt: "2026-12-21T14:00:00Z" },
        { startAt: "2026-12-21T12:00:00Z", endAt: "2026-12-21T16:00:00Z" },
      ),
    ).toBe(true);
    expect(
      hasTimeOverlap(
        { startAt: "2026-12-21T10:00:00Z", endAt: "2026-12-21T14:00:00Z" },
        { startAt: "2026-12-21T14:00:00Z", endAt: "2026-12-21T18:00:00Z" },
      ),
    ).toBe(false);
  });

  it("prevents double-booking single assets and multi-asset equipment kits", () => {
    const existing = [
      {
        id: "a1",
        assetId: "cam-fx3",
        startAt: "2026-12-22T09:00:00Z",
        endAt: "2026-12-22T17:00:00Z",
        status: "reserved",
      },
      {
        id: "a2",
        assetId: "lens-24-70",
        startAt: "2026-12-22T09:00:00Z",
        endAt: "2026-12-22T17:00:00Z",
        status: "returned",
      },
    ];
    expect(
      findAssetConflicts(
        "cam-fx3",
        { startAt: "2026-12-22T12:00:00Z", endAt: "2026-12-22T15:00:00Z" },
        existing,
      ),
    ).toHaveLength(1);
    expect(
      findAssetConflicts(
        "lens-24-70",
        { startAt: "2026-12-22T12:00:00Z", endAt: "2026-12-22T15:00:00Z" },
        existing,
      ),
    ).toHaveLength(0);
    expect(
      findKitConflicts(
        ["cam-fx3", "lens-24-70"],
        { startAt: "2026-12-22T12:00:00Z", endAt: "2026-12-22T15:00:00Z" },
        existing,
      ),
    ).toEqual({ ok: false, conflictingAssetIds: ["cam-fx3"] });
  });

  it("classifies document expiry states accurately", () => {
    expect(getDocumentExpiryState(null, 30, "2026-12-20")).toBe("none");
    expect(getDocumentExpiryState("2026-12-19", 30, "2026-12-20")).toBe("expired");
    expect(getDocumentExpiryState("2027-01-10", 30, "2026-12-20")).toBe("expiring_soon");
    expect(getDocumentExpiryState("2027-06-01", 30, "2026-12-20")).toBe("valid");
  });

  it("provides all 24 industry blueprints and merges multi-industry accounts cleanly", () => {
    expect(INDUSTRY_BLUEPRINTS).toHaveLength(24);
    const merged = mergeBlueprintsForCategories(["photography", "events", "printing"]);
    expect(merged.modules).toContain("shoots");
    expect(merged.modules).toContain("projects");
    expect(merged.workflowStages.length).toBeGreaterThan(0);
    expect(merged.assetCategories).toContain("Camera");
    expect(merged.assetCategories).toContain("Stage");
    expect(merged.assetCategories).toContain("Digital Printer");

    const salonHints = getBlueprintAssetHints(["salon"]);
    expect(salonHints.defaultCategory).toBe("Salon Chair");
    expect(salonHints.assetNameExample).not.toContain("Sony FX3");
    expect(salonHints.showShootsLinker).toBe(false);
    expect(salonHints.itemLabelPlural).toContain("Equipment & Kits");
  });
});
