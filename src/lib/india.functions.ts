import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { isPlaceSlug, resolveDistrict, type Mandal, type Place } from "./india-places";

const slug = z.string().refine(isPlaceSlug, "Invalid place");
const PLACE = "slug, name, pincode";
const MANDAL = "slug, name, villages";

/** Every mandal / tehsil of one district (largest has under 250). */
export const getDistrictMandals = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ state: slug, district: slug }).parse(d))
  .handler(async ({ data }): Promise<Mandal[] | null> => {
    if (!resolveDistrict(data.state, data.district)) return null;
    const { data: rows, error } = await createPublicClient().from("india_mandals").select(MANDAL)
      .eq("state_slug", data.state).eq("district_slug", data.district).order("name").limit(1000);
    if (error) throw new Error("Couldn't load mandals");
    return rows as Mandal[];
  });

async function mandalRow(state: string, district: string, mandal: string) {
  const { data, error } = await createPublicClient().from("india_mandals").select(MANDAL)
    .eq("state_slug", state).eq("district_slug", district).eq("slug", mandal).maybeSingle();
  if (error) throw new Error("Couldn't load this mandal");
  return data as Mandal | null;
}

/** One mandal and all its villages/towns (largest has about 1,500, read in pages of 1,000). */
export const getMandal = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ state: slug, district: slug, mandal: slug }).parse(d))
  .handler(async ({ data }): Promise<{ mandal: Mandal; places: Place[] } | null> => {
    if (!resolveDistrict(data.state, data.district)) return null;
    const mandal = await mandalRow(data.state, data.district, data.mandal);
    if (!mandal) return null;
    const sb = createPublicClient();
    const places: Place[] = [];
    for (let from = 0; from < 5000; from += 1000) {
      const { data: rows, error } = await sb.from("india_places").select(PLACE)
        .eq("state_slug", data.state).eq("district_slug", data.district).eq("mandal_slug", data.mandal)
        .order("name").order("slug").range(from, from + 999);
      if (error) throw new Error("Couldn't load villages");
      places.push(...(rows as Place[]));
      if (rows.length < 1000) break;
    }
    return { mandal, places };
  });

/** One village/town plus nearby places (same mandal, then same PIN code in the district). */
export const getPlace = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ state: slug, district: slug, mandal: slug, place: slug }).parse(d))
  .handler(async ({ data }): Promise<{ mandal: Mandal; place: Place; nearby: Place[]; samePin: (Place & { mandal_slug: string })[] } | null> => {
    if (!resolveDistrict(data.state, data.district)) return null;
    const sb = createPublicClient();
    const [mandal, row] = await Promise.all([
      mandalRow(data.state, data.district, data.mandal),
      sb.from("india_places").select(PLACE).eq("state_slug", data.state).eq("district_slug", data.district)
        .eq("mandal_slug", data.mandal).eq("slug", data.place).maybeSingle(),
    ]);
    if (row.error) throw new Error("Couldn't load this place");
    if (!mandal || !row.data) return null;
    const place = row.data as Place;
    const inMandal = () => sb.from("india_places").select(PLACE).eq("state_slug", data.state).eq("district_slug", data.district).eq("mandal_slug", data.mandal).neq("slug", place.slug);
    const [after, before, pin] = await Promise.all([
      inMandal().gte("name", place.name).order("name").limit(24),
      inMandal().lt("name", place.name).order("name", { ascending: false }).limit(16),
      place.pincode
        ? sb.from("india_places").select(`${PLACE}, mandal_slug`).eq("state_slug", data.state).eq("district_slug", data.district).eq("pincode", place.pincode).neq("mandal_slug", data.mandal).order("name").limit(20)
        : Promise.resolve({ data: [], error: null }),
    ]);
    const nearby = [...((before.data ?? []) as Place[]).reverse(), ...((after.data ?? []) as Place[])];
    return { mandal, place, nearby, samePin: (pin.data ?? []) as (Place & { mandal_slug: string })[] };
  });
