import { describe, expect, it } from "vitest";
import { calculateWorkedMinutes, verifyAttendancePresence, type VerifyAttendanceInput } from "@/lib/nfc-attendance-rules";

const VALID: VerifyAttendanceInput = {
  branchLat: 17.385,
  branchLng: 78.4867,
  radiusMeters: 50,
  maxGpsAccuracyM: 30,
  maxReadingAgeSec: 120,
  requireNfc: true,
  requireGps: true,
  branchAssigned: true,
  assignmentValidToday: true,
  gpsGranted: true,
  empLat: 17.3851,
  empLng: 78.4867,
  gpsAccuracyM: 12,
  readingAgeSec: 5,
  nfcTagRegistered: true,
  nfcTagStatus: "active",
  tokenValid: true,
  tokenExpired: false,
  tokenAlreadyConsumed: false,
};

describe("Smart NFC + GPS Attendance Verification", () => {
  it("TEST 1: accepts valid registered NFC tag + fresh accurate GPS inside geofence", () => {
    const r = verifyAttendancePresence(VALID);
    expect(r.decision).toBe("accepted");
    expect(r.nfcVerified).toBe(true);
    expect(r.gpsVerified).toBe(true);
    expect(r.distanceMeters!).toBeLessThan(25);
  });

  it("TEST 2 & 7: rejects valid NFC tag outside geofence or from another city", () => {
    expect(verifyAttendancePresence({ ...VALID, empLat: 17.39, empLng: 78.4867 }).decision).toBe("rejected");
    const otherCity = verifyAttendancePresence({ ...VALID, empLat: 12.9716, empLng: 77.5946 });
    expect(otherCity.decision).toBe("rejected");
    expect(otherCity.riskFlags).toContain("outside_geofence");
  });

  it("TEST 3 & 14: rejects unregistered or revoked NFC tags even inside geofence", () => {
    expect(verifyAttendancePresence({ ...VALID, nfcTagRegistered: false, nfcTagStatus: "missing" }).riskFlags).toContain("unregistered_nfc");
    expect(verifyAttendancePresence({ ...VALID, nfcTagStatus: "revoked" }).riskFlags).toContain("revoked_nfc");
  });

  it("TEST 4 & 5: rejects expired/replayed tokens and duplicate clock-ins", () => {
    expect(verifyAttendancePresence({ ...VALID, tokenExpired: true }).riskFlags).toContain("replayed_token");
    expect(verifyAttendancePresence({ ...VALID, tokenAlreadyConsumed: true }).riskFlags).toContain("replayed_token");
    expect(verifyAttendancePresence({ ...VALID, duplicateClockIn: true }).decision).toBe("rejected");
  });

  it("TEST 6, 8 & 9: rejects unauthorized branch, poor GPS accuracy, stale fix, or denied permission", () => {
    expect(verifyAttendancePresence({ ...VALID, branchAssigned: false }).riskFlags).toContain("unauthorized_branch");
    expect(verifyAttendancePresence({ ...VALID, gpsAccuracyM: 85 }).riskFlags).toContain("insufficient_accuracy");
    expect(verifyAttendancePresence({ ...VALID, readingAgeSec: 300 }).riskFlags).toContain("stale_gps");
    expect(verifyAttendancePresence({ ...VALID, gpsGranted: false }).decision).toBe("rejected");
  });

  it("flags mock GPS and implausible travel for manager review without rejecting", () => {
    const r = verifyAttendancePresence({
      ...VALID,
      mockGpsFlag: true,
      prevLat: 12.9716,
      prevLng: 77.5946,
      minutesSincePrevCheckIn: 10,
    });
    expect(r.decision).toBe("flagged");
    expect(r.riskFlags).toContain("mock_gps_indicator");
    expect(r.riskFlags).toContain("implausible_travel");
  });

  it("TEST 13: calculates worked minutes minus break accurately", () => {
    expect(calculateWorkedMinutes("2026-12-20T09:00:00Z", "2026-12-20T17:30:00Z", 30)).toBe(480);
  });
});
