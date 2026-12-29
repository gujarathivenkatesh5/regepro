import { asUntypedDb } from "./untyped-db";
import { hasValidCoords } from "./footfall-rules";
import {
  clampPremisesRadius,
  extractPremisesRadiusFromTerminology,
  verifyCallerWithinBusinessPremises,
  type CallerCoords,
  type PremisesConfig,
  type PremisesFeatureKind,
} from "./premises-geofence";

/**
 * Loads the single source of truth for Business Setup Location Premises
 * (`businesses.latitude`, `businesses.longitude`, and `_premises_radius_m`
 * inside `business_feature_configs.custom_terminology`).
 */
export async function loadBusinessSetupPremises(businessId: string): Promise<PremisesConfig> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const udb = asUntypedDb(supabaseAdmin);

  const [bizRes, cfgRes] = await Promise.all([
    supabaseAdmin
      .from("businesses")
      .select("id, name, location, latitude, longitude")
      .eq("id", businessId)
      .maybeSingle(),
    udb
      .from<{ custom_terminology?: Record<string, unknown> | null }>("business_feature_configs")
      .select("custom_terminology")
      .eq("business_id", businessId)
      .maybeSingle(),
  ]);

  if (bizRes.error) {
    throw new Error(`Could not load business premises location: ${bizRes.error.message}`);
  }

  const biz = bizRes.data;
  const lat = biz?.latitude != null ? Number(biz.latitude) : null;
  const lng = biz?.longitude != null ? Number(biz.longitude) : null;
  const radiusMeters = cfgRes.error
    ? clampPremisesRadius(undefined)
    : extractPremisesRadiusFromTerminology(cfgRes.data?.custom_terminology);

  return {
    businessId,
    businessName: biz?.name ?? "",
    locationLabel: biz?.location ?? "",
    latitude: hasValidCoords(lat, lng) ? lat : null,
    longitude: hasValidCoords(lat, lng) ? lng : null,
    radiusMeters,
    configured: hasValidCoords(lat, lng),
  };
}

export async function saveBusinessSetupPremisesMeta(
  businessId: string,
  input: {
    latitude?: number | null | undefined;
    longitude?: number | null | undefined;
    radiusMeters?: number | undefined;
  },
): Promise<{ latitude: number | null; longitude: number | null; radiusMeters: number }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const udb = asUntypedDb(supabaseAdmin);

  const updateBiz: { latitude?: number | null; longitude?: number | null } = {};
  if (input.latitude !== undefined && input.longitude !== undefined) {
    const valid = hasValidCoords(input.latitude, input.longitude);
    updateBiz.latitude = valid ? Number(input.latitude) : null;
    updateBiz.longitude = valid ? Number(input.longitude) : null;
    const { error: bizErr } = await supabaseAdmin
      .from("businesses")
      .update(updateBiz)
      .eq("id", businessId);
    if (bizErr) {
      throw new Error(`Could not save Business Setup premises coordinates: ${bizErr.message}`);
    }
  }

  let radiusMeters = clampPremisesRadius(input.radiusMeters);
  if (input.radiusMeters !== undefined) {
    const existingCfg = await udb
      .from<{ custom_terminology?: Record<string, unknown> | null }>("business_feature_configs")
      .select("custom_terminology")
      .eq("business_id", businessId)
      .maybeSingle();

    const prevTerm =
      existingCfg.data?.custom_terminology &&
      typeof existingCfg.data.custom_terminology === "object" &&
      !Array.isArray(existingCfg.data.custom_terminology)
        ? existingCfg.data.custom_terminology
        : {};

    const nextTerm = {
      ...prevTerm,
      _premises_radius_m: radiusMeters,
    };

    const { error: cfgErr } = await udb.from("business_feature_configs").upsert(
      {
        business_id: businessId,
        custom_terminology: nextTerm,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "business_id" },
    );
    if (cfgErr) {
      console.error("[premises-geofence] save radius failed:", cfgErr.message);
    }
  } else {
    const current = await loadBusinessSetupPremises(businessId);
    radiusMeters = current.radiusMeters;
  }

  const latest = await loadBusinessSetupPremises(businessId);
  return {
    latitude: latest.latitude,
    longitude: latest.longitude,
    radiusMeters,
  };
}

/**
 * Throws a user-friendly Error if the business lacks Business Setup premises coords
 * or the caller did not share valid GPS inside the configured Business Setup premises.
 */
export async function requireCallerWithinBusinessPremises(input: {
  businessId: string;
  feature: PremisesFeatureKind;
  coords: CallerCoords | null | undefined;
  maxAccuracyMeters?: number;
}): Promise<{ distanceMeters: number; radiusMeters: number; premises: PremisesConfig }> {
  const premises = await loadBusinessSetupPremises(input.businessId);
  const verdict = verifyCallerWithinBusinessPremises({
    premises,
    caller: input.coords,
    feature: input.feature,
    ...(input.maxAccuracyMeters !== undefined
      ? { maxAccuracyMeters: input.maxAccuracyMeters }
      : {}),
  });
  if (!verdict.ok) {
    throw new Error(verdict.message);
  }
  return {
    distanceMeters: verdict.distanceMeters,
    radiusMeters: verdict.radiusMeters,
    premises,
  };
}
