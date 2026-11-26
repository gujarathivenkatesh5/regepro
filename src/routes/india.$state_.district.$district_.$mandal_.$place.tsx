import { createFileRoute, notFound } from "@tanstack/react-router";
import { IndiaNotFound } from "@/components/marketing/IndiaPage";
import { placeHead, PlaceView } from "@/components/marketing/PlacePages";
import { getPlace } from "@/lib/india.functions";
import { isPlaceSlug, resolveDistrict } from "@/lib/india-places";

// /india/<state>/district/<district>/<mandal>/<place> — one town, village or neighbourhood.
export const Route = createFileRoute("/india/$state_/district/$district_/$mandal_/$place")({
  staticData: { sitemap: false }, // listed by the per-state sitemaps
  loader: async ({ params }) => {
    const ok = [params.state, params.district, params.mandal, params.place].every(isPlaceSlug) && resolveDistrict(params.state, params.district);
    if (!ok) throw notFound();
    const data = await getPlace({ data: { state: params.state, district: params.district, mandal: params.mandal, place: params.place } });
    if (!data) throw notFound();
    return data;
  },
  head: ({ params, loaderData }) => {
    const p = resolveDistrict(params.state, params.district);
    return p && loaderData ? placeHead(p.state, p.district, loaderData.mandal, loaderData.place) : { meta: [{ title: "Page not found | Business Growth OS" }, { name: "robots", content: "noindex" }] };
  },
  notFoundComponent: IndiaNotFound,
  component: function Page() {
    const { state, district } = Route.useParams();
    const data = Route.useLoaderData();
    const p = resolveDistrict(state, district)!;
    return <PlaceView state={p.state} district={p.district} {...data} />;
  },
});
