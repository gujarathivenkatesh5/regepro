// Pure security rules for Smart NFC Attendance, Location Restriction & Anti-Fraud Verification.
// Reuses haversineMeters from footfall-rules.ts — zero duplicated geometry math.
// Covered by src/test/nfc-attendance-rules.test.ts.
import { haversineMeters } from "./footfall-rules";

export const ATTENDANCE_RADIUS_PRESETS = [20, 30, 50, 75, 100, 150, 200] as const;

export type AttendanceDecision = "accepted" | "rejected" | "flagged";

export type VerifyAttendanceInput = {
  // Location config
  branchLat: number | null;
  branchLng: number | null;
  radiusMeters: number;
  maxGpsAccuracyM: number;
  maxReadingAgeSec: number;
  requireNfc: boolean;
  requireGps: boolean;
  // Employee assignment
  branchAssigned: boolean;
  assignmentValidToday: boolean;
  // GPS factor
  gpsGranted: boolean;
  empLat: number | null;
  empLng: number | null;
  gpsAccuracyM: number | null;
  readingAgeSec: number | null;
  mockGpsFlag?: boolean;
  // NFC factor
  nfcTagRegistered: boolean;
  nfcTagStatus: "active" | "revoked" | "expired" | "missing";
  tokenValid: boolean;
  tokenExpired: boolean;
  tokenAlreadyConsumed: boolean;
  // Anti-fraud check
  duplicateClockIn?: boolean;
  prevLat?: number | null;
  prevLng?: number | null;
  minutesSincePrevCheckIn?: number | null;
};

export type VerifyAttendanceResult = {
  decision: AttendanceDecision;
  nfcVerified: boolean;
  gpsVerified: boolean;
  distanceMeters: number | null;
  rejectionReason: string;
  riskFlags: string[];
};

/**
 * Backend 2FA physical-presence verifier:
 * - Neither NFC alone nor GPS alone passes when both are required.
 * - Rejects revoked/expired/replayed NFC tokens, unassigned branches, stale/inaccurate/outside GPS.
 * - Flags implausible travel (> 180 km/h) or mock GPS indicators for manager review without auto-penalty.
 */
export function verifyAttendancePresence(input: VerifyAttendanceInput): VerifyAttendanceResult {
  const riskFlags: string[] = [];

  if (input.duplicateClockIn) {
    return {
      decision: "rejected",
      nfcVerified: false,
      gpsVerified: false,
      distanceMeters: null,
      rejectionReason: "Duplicate clock-in prevented: you are already clocked in.",
      riskFlags: [],
    };
  }

  if (!input.branchAssigned || !input.assignmentValidToday) {
    return {
      decision: "rejected",
      nfcVerified: false,
      gpsVerified: false,
      distanceMeters: null,
      rejectionReason: "Attendance rejected: You are not assigned to this workplace branch.",
      riskFlags: ["unauthorized_branch"],
    };
  }

  // Factor 1: NFC Tag + Dynamic One-Time Token
  let nfcVerified = false;
  if (input.requireNfc) {
    if (!input.nfcTagRegistered || input.nfcTagStatus === "missing") {
      return {
        decision: "rejected",
        nfcVerified: false,
        gpsVerified: false,
        distanceMeters: null,
        rejectionReason: "Attendance rejected: NFC token is invalid or unregistered.",
        riskFlags: ["unregistered_nfc"],
      };
    }
    if (input.nfcTagStatus === "revoked") {
      return {
        decision: "rejected",
        nfcVerified: false,
        gpsVerified: false,
        distanceMeters: null,
        rejectionReason: "Attendance rejected: This NFC tag has been revoked.",
        riskFlags: ["revoked_nfc"],
      };
    }
    if (input.nfcTagStatus === "expired" || input.tokenExpired) {
      return {
        decision: "rejected",
        nfcVerified: false,
        gpsVerified: false,
        distanceMeters: null,
        rejectionReason: "Attendance rejected: NFC challenge token has expired.",
        riskFlags: ["replayed_token"],
      };
    }
    if (input.tokenAlreadyConsumed) {
      return {
        decision: "rejected",
        nfcVerified: false,
        gpsVerified: false,
        distanceMeters: null,
        rejectionReason: "Attendance rejected: Challenge token was already used (replay blocked).",
        riskFlags: ["replayed_token"],
      };
    }
    if (!input.tokenValid) {
      return {
        decision: "rejected",
        nfcVerified: false,
        gpsVerified: false,
        distanceMeters: null,
        rejectionReason: "Attendance rejected: NFC challenge signature verification failed.",
        riskFlags: ["unregistered_nfc"],
      };
    }
    nfcVerified = true;
  }

  // Factor 2: Fresh, Accurate, Inside-Geofence GPS
  let gpsVerified = false;
  let distanceMeters: number | null = null;
  if (input.requireGps) {
    if (!input.gpsGranted || input.empLat == null || input.empLng == null) {
      return {
        decision: "rejected",
        nfcVerified,
        gpsVerified: false,
        distanceMeters: null,
        rejectionReason:
          "Attendance rejected: Your location could not be verified. Enable GPS permission.",
        riskFlags: [],
      };
    }
    if (input.readingAgeSec != null && input.readingAgeSec > input.maxReadingAgeSec) {
      return {
        decision: "rejected",
        nfcVerified,
        gpsVerified: false,
        distanceMeters: null,
        rejectionReason: "Attendance rejected: Location reading is stale. Capture a fresh GPS fix.",
        riskFlags: ["stale_gps"],
      };
    }
    if (input.gpsAccuracyM != null && input.gpsAccuracyM > input.maxGpsAccuracyM) {
      return {
        decision: "rejected",
        nfcVerified,
        gpsVerified: false,
        distanceMeters: null,
        rejectionReason: `Insufficient GPS accuracy (${Math.round(input.gpsAccuracyM)}m; need ${input.maxGpsAccuracyM}m or better). Please retry outdoors or near a window.`,
        riskFlags: ["insufficient_accuracy"],
      };
    }
    if (input.branchLat == null || input.branchLng == null) {
      return {
        decision: "rejected",
        nfcVerified,
        gpsVerified: false,
        distanceMeters: null,
        rejectionReason: "Branch GPS coordinates are not configured yet.",
        riskFlags: [],
      };
    }
    distanceMeters = haversineMeters(input.branchLat, input.branchLng, input.empLat, input.empLng);
    if (distanceMeters > input.radiusMeters) {
      return {
        decision: "rejected",
        nfcVerified,
        gpsVerified: false,
        distanceMeters,
        rejectionReason: `Attendance rejected: You are ${distanceMeters}m away (outside the ${input.radiusMeters}m authorized workplace zone).`,
        riskFlags: ["outside_geofence"],
      };
    }
    gpsVerified = true;

    // Anti-spoofing risk signals (flag for manager review, never auto-punish)
    if (input.mockGpsFlag) riskFlags.push("mock_gps_indicator");
    if (
      input.prevLat != null &&
      input.prevLng != null &&
      input.minutesSincePrevCheckIn != null &&
      input.minutesSincePrevCheckIn > 0
    ) {
      const movedMeters = haversineMeters(input.prevLat, input.prevLng, input.empLat, input.empLng);
      const speedKmh = movedMeters / 1000 / (input.minutesSincePrevCheckIn / 60);
      if (movedMeters > 5000 && speedKmh > 180) {
        riskFlags.push("implausible_travel");
      }
    }
  }

  return {
    decision: riskFlags.length > 0 ? "flagged" : "accepted",
    nfcVerified,
    gpsVerified,
    distanceMeters,
    rejectionReason: "",
    riskFlags,
  };
}

export function calculateWorkedMinutes(
  clockInIso: string,
  clockOutIso: string,
  breakMinutes = 0,
): number {
  const diffMs = new Date(clockOutIso).getTime() - new Date(clockInIso).getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 0;
  return Math.max(0, Math.round(diffMs / 60_000) - Math.max(0, Math.round(breakMinutes)));
}
