import { describe, expect, it } from "vitest";
import {
  getTonePattern,
  normalizeSoundPrefs,
} from "@/lib/notification-sound";
import {
  clampPremisesRadius,
  DEFAULT_PREMISES_RADIUS_METERS,
  extractPremisesRadiusFromTerminology,
  verifyCallerWithinBusinessPremises,
} from "@/lib/premises-geofence";

describe("notification sounds", () => {
  it("normalizes preferences with safe bounds and defaults", () => {
    expect(normalizeSoundPrefs()).toEqual({ enabled: true, preset: "chime", volume: 0.55 });
    expect(normalizeSoundPrefs({ enabled: false, preset: "urgent", volume: 5 })).toEqual({
      enabled: false,
      preset: "urgent",
      volume: 1,
    });
  });

  it("generates distinct tone sequences per notification kind and preset", () => {
    const urgent = getTonePattern("waiter_call", "chime");
    const order = getTonePattern("order", "bell");
    const soft = getTonePattern("notification", "soft");
    expect(urgent.length).toBeGreaterThanOrEqual(4);
    expect(order.length).toBe(3);
    expect(soft.length).toBe(2);
  });
});

describe("business setup premises location hard rules", () => {
  const premises = {
    businessName: "Udipi's Upahar",
    latitude: 15.828126,
    longitude: 78.037279,
    radiusMeters: 150,
  };

  it("clamps radius cleanly between 20m and 5000m and extracts from terminology jsonb", () => {
    expect(clampPremisesRadius(undefined)).toBe(DEFAULT_PREMISES_RADIUS_METERS);
    expect(clampPremisesRadius(5)).toBe(20);
    expect(clampPremisesRadius(99999)).toBe(5000);
    expect(extractPremisesRadiusFromTerminology({ _premises_radius_m: 250 })).toBe(250);
  });

  it("fails closed when Business Setup coordinates are not pinned", () => {
    const res = verifyCallerWithinBusinessPremises({
      premises: { ...premises, latitude: null, longitude: null },
      caller: { lat: 15.8281, lng: 78.0372, accuracy: 15 },
      feature: "table_order",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("premises_not_configured");
  });

  it("fails closed when caller GPS is missing", () => {
    const res = verifyCallerWithinBusinessPremises({
      premises,
      caller: null,
      feature: "attendance",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("location_required");
  });

  it("rejects callers outside the Business Setup premises radius", () => {
    // ~1.1km north of premises
    const res = verifyCallerWithinBusinessPremises({
      premises,
      caller: { lat: 15.8381, lng: 78.0373, accuracy: 10 },
      feature: "loyalty",
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("outside_premises");
      expect(res.distanceMeters).toBeGreaterThan(900);
    }
  });

  it("allows callers accurately located inside the Business Setup premises radius", () => {
    // ~18m away
    const res = verifyCallerWithinBusinessPremises({
      premises,
      caller: { lat: 15.82825, lng: 78.03735, accuracy: 12 },
      feature: "table_order",
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.distanceMeters).toBeLessThanOrEqual(50);
  });
});
