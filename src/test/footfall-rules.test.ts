import { describe, expect, it } from "vitest";
import {
  buildFootfallRecommendations,
  DEFAULT_OCCASIONS,
  evaluateGeofenceEntry,
  FOOTFALL_TEMPLATES,
  hasValidCoords,
  haversineMeters,
  matchesSegment,
  parseCoord,
  renderTemplate,
} from "@/lib/footfall-rules";

describe("Footfall, Proximity & Retention Engine rules", () => {
  it("provides all 18 campaign templates and Indian festival calendar defaults", () => {
    expect(FOOTFALL_TEMPLATES).toHaveLength(18);
    expect(DEFAULT_OCCASIONS.some((o) => o.name === "Diwali")).toBe(true);
  });

  it("validates coordinates strictly without treating blank input as (0, 0)", () => {
    expect(hasValidCoords(17.385, 78.4867)).toBe(true);
    expect(hasValidCoords(0, 0)).toBe(true);
    expect(hasValidCoords(null, 78.4867)).toBe(false);
    expect(hasValidCoords("", "")).toBe(false);
    expect(hasValidCoords("   ", "78.4867")).toBe(false);
    expect(hasValidCoords(91, 0)).toBe(false);
    expect(hasValidCoords(0, -181)).toBe(false);
    expect(parseCoord("", -90, 90)).toBeNull();
    expect(parseCoord("17.385", -90, 90)).toBe(17.385);
    expect(parseCoord("95", -90, 90)).toBeNull();
    expect(parseCoord("abc", -180, 180)).toBeNull();
  });

  it("computes haversine distance accurately in metres", () => {
    const same = haversineMeters(17.385, 78.4867, 17.385, 78.4867);
    expect(same).toBe(0);
    const short = haversineMeters(17.385, 78.4867, 17.3895, 78.4867);
    expect(short).toBeGreaterThan(450);
    expect(short).toBeLessThan(550);
  });

  it("blocks geofence alerts without explicit location permission, consent, or within limits", () => {
    const base = {
      proximityEnabled: true,
      campaignActive: true,
      distanceMeters: 200,
      radiusMeters: 500,
      locationPermission: true,
      proximityConsent: true,
      isQuietHour: false,
      isDuplicate: false,
      alertsSentLast7Days: 0,
      maxAlertsPerWeek: 2,
    };
    expect(evaluateGeofenceEntry(base)).toBe("eligible");
    expect(evaluateGeofenceEntry({ ...base, locationPermission: false })).toBe("suppressed_no_location");
    expect(evaluateGeofenceEntry({ ...base, proximityConsent: false })).toBe("suppressed_no_consent");
    expect(evaluateGeofenceEntry({ ...base, isQuietHour: true })).toBe("suppressed_quiet_hours");
    expect(evaluateGeofenceEntry({ ...base, isDuplicate: true })).toBe("suppressed_duplicate");
    expect(evaluateGeofenceEntry({ ...base, alertsSentLast7Days: 2 })).toBe("suppressed_freq_cap");
    expect(evaluateGeofenceEntry({ ...base, distanceMeters: 800 })).toBe("suppressed_inactive");
  });

  it("renders notification template variables and evaluates multi-condition segments", () => {
    expect(
      renderTemplate("Hi {{customer_name}}, visit {{business_name}} for {{offer}}!", {
        customer_name: "Ananya",
        business_name: "Grand Palace",
        offer: "10% off",
      }),
    ).toBe("Hi Ananya, visit Grand Palace for 10% off!");

    expect(
      matchesSegment(
        { visits: 4, daysSinceLastVisit: 45, optedIn: true, branchIds: ["b1"] },
        { minVisits: 3, inactiveDays: 30, optedInOnly: true, branchId: "b1" },
      ),
    ).toBe(true);
    expect(
      matchesSegment(
        { visits: 4, daysSinceLastVisit: 45, optedIn: false, branchIds: ["b1"] },
        { optedInOnly: true },
      ),
    ).toBe(false);
  });

  it("produces honest data-grounded footfall recommendations", () => {
    const recs = buildFootfallRecommendations({
      totalMembers: 20,
      inactive30d: 8,
      visitsLast7d: 5,
      visitsPrev7d: 12,
      rewardsIssued: 10,
      rewardsRedeemed: 2,
      upcomingBirthdays7d: 2,
      activeCampaigns: 0,
    });
    expect(recs.map((r) => r.id)).toEqual(["reactivate", "slow_week", "low_redemption", "birthdays", "first_campaign"]);
  });
});
