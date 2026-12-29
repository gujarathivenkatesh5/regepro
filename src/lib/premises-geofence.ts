import { z } from "zod";
import { hasValidCoords, haversineMeters } from "./footfall-rules";

export const DEFAULT_PREMISES_RADIUS_METERS = 150;
export const MIN_PREMISES_RADIUS_METERS = 20;
export const MAX_PREMISES_RADIUS_METERS = 5000;
export const PREMISES_RADIUS_PRESETS = [30, 50, 75, 100, 150, 250, 500, 1000] as const;

export const callerCoordsSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().min(0).max(50_000).nullable().optional(),
});

export type CallerCoords = z.infer<typeof callerCoordsSchema>;

export type PremisesFeatureKind = "table_order" | "attendance" | "loyalty";

export interface PremisesConfig {
  businessId: string;
  businessName: string;
  locationLabel: string;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
  configured: boolean;
}

export type PremisesCheckResult =
  | {
      ok: true;
      distanceMeters: number;
      radiusMeters: number;
    }
  | {
      ok: false;
      code:
        | "premises_not_configured"
        | "location_required"
        | "insufficient_accuracy"
        | "outside_premises";
      distanceMeters: number | null;
      radiusMeters: number;
      message: string;
    };

export function clampPremisesRadius(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_PREMISES_RADIUS_METERS;
  return Math.round(
    Math.min(MAX_PREMISES_RADIUS_METERS, Math.max(MIN_PREMISES_RADIUS_METERS, n)),
  );
}

export function extractPremisesRadiusFromTerminology(raw: unknown): number {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return DEFAULT_PREMISES_RADIUS_METERS;
  }
  const val = (raw as Record<string, unknown>)["_premises_radius_m"];
  return clampPremisesRadius(val);
}

function featureDisplayName(feature: PremisesFeatureKind): string {
  switch (feature) {
    case "table_order":
      return "table orders & table service";
    case "attendance":
      return "staff attendance check-in/out";
    case "loyalty":
      return "loyalty rewards & check-ins";
  }
}

/**
 * HARD RULE: Location verification uses ONLY the primary business premises pin
 * (`businesses.latitude` & `businesses.longitude`) configured in Business Setup.
 * Never trusts branch overrides or client-supplied target coordinates.
 */
export function verifyCallerWithinBusinessPremises(input: {
  premises: Pick<PremisesConfig, "businessName" | "latitude" | "longitude" | "radiusMeters">;
  caller: CallerCoords | null | undefined;
  feature: PremisesFeatureKind;
  maxAccuracyMeters?: number;
}): PremisesCheckResult {
  const radiusMeters = clampPremisesRadius(input.premises.radiusMeters);
  const featLabel = featureDisplayName(input.feature);
  const bizLabel = input.premises.businessName.trim() || "this business";

  if (!hasValidCoords(input.premises.latitude, input.premises.longitude)) {
    return {
      ok: false,
      code: "premises_not_configured",
      distanceMeters: null,
      radiusMeters,
      message: `Business Setup location premises coordinates are not pinned yet. Ask ${bizLabel} to set their premises pin in Business Setup before using ${featLabel}.`,
    };
  }

  if (!input.caller || !hasValidCoords(input.caller.lat, input.caller.lng)) {
    return {
      ok: false,
      code: "location_required",
      distanceMeters: null,
      radiusMeters,
      message: `Location access is required for ${featLabel}. Allow GPS location on your device and try again.`,
    };
  }

  const maxAcc = input.maxAccuracyMeters ?? Math.max(800, radiusMeters * 3);
  if (
    input.caller.accuracy != null &&
    Number.isFinite(input.caller.accuracy) &&
    input.caller.accuracy > maxAcc
  ) {
    return {
      ok: false,
      code: "insufficient_accuracy",
      distanceMeters: null,
      radiusMeters,
      message: `GPS accuracy is too coarse (±${Math.round(input.caller.accuracy)}m; need ±${Math.round(maxAcc)}m or better). Turn on high-accuracy GPS and retry.`,
    };
  }

  const distanceMeters = haversineMeters(
    Number(input.premises.latitude),
    Number(input.premises.longitude),
    input.caller.lat,
    input.caller.lng,
  );

  if (distanceMeters > radiusMeters) {
    return {
      ok: false,
      code: "outside_premises",
      distanceMeters,
      radiusMeters,
      message: `You are ${distanceMeters}m away from ${bizLabel}'s Business Setup premises (allowed within ${radiusMeters}m). Please visit the business premises to use ${featLabel}.`,
    };
  }

  return {
    ok: true,
    distanceMeters,
    radiusMeters,
  };
}
