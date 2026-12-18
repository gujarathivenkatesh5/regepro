import { createPublicClient } from "./public-client.server";
import { NO_LOCATIONS, parsePublicLocations, type PublicLocations } from "./review-locations";

/** Reads only what customers may see; throws on a failed read so callers decide how to degrade. */
export async function readPublicLocations(businessId: string): Promise<PublicLocations> {
  const { data, error } = await createPublicClient().rpc("public_review_locations", { _business_id: businessId });
  if (error) {
    console.error("Public review location lookup failed", error.message);
    throw new Error("Couldn't load this business's locations.");
  }
  return data ? parsePublicLocations(data) : NO_LOCATIONS;
}
