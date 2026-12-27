// Loads the business's own saved location for place-name protection (server only, service role).
import { protectedPlaces, type PlaceSource, type ProtectedPlaces } from "./place-names";
import type { UntypedDbClient } from "./untyped-db";

type Db = UntypedDbClient;

const EMPTY: ProtectedPlaces = { names: [], places: [], summary: "" };

/** Never throws: a failed read still gives the always-on rules (with "no location on record"). */
export async function loadProtectedPlaces(db: Db, businessId: string): Promise<ProtectedPlaces> {
  try {
    const [b, br] = await Promise.all([
      db.from("businesses").select("name, location, address, city, district, state, country").eq("id", businessId).maybeSingle(),
      db.from("branches").select("name, city, address").eq("business_id", businessId).eq("is_active", true).is("deleted_at", null).order("position").limit(20),
    ]);
    if (b.error) console.error("place_protection_business_read_failed", b.error.message);
    if (br.error) console.error("place_protection_branch_read_failed", br.error.message);
    const row = (b.data ?? {}) as PlaceSource;
    return protectedPlaces({ ...row, branches: (br.data ?? []) as NonNullable<PlaceSource["branches"]> });
  } catch (error) {
    console.error("place_protection_read_failed", error instanceof Error ? error.message : error);
    return EMPTY;
  }
}
