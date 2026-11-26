import { createFileRoute, notFound } from "@tanstack/react-router";
import { IndiaNotFound } from "@/components/marketing/IndiaPage";
import { districtHead, DistrictView } from "@/components/marketing/PlacePages";
import { getDistrictMandals } from "@/lib/india.functions";
import { isPlaceSlug, resolveDistrict } from "@/lib/india-places";

// /india/<state>/district/<district> — every mandal / taluk / tehsil of one district.
export const Route = createFileRoute("/india/$state_/district/$district")({
  staticData: { sitemap: false }, // listed by the per-state sitemaps
  loader: async ({ params }) => {
    const place = isPlaceSlug(params.state) && isPlaceSlug(params.district) ? resolveDistrict(params.state, params.district) : null;
    if (!place) throw notFound();
    const mandals = await getDistrictMandals({ data: { state: params.state, district: params.district } });
    if (!mandals) throw notFound();
    return { mandals };
  },
  head: ({ params }) => {
    const p = resolveDistrict(params.state, params.district);
    return p ? districtHead(p.state, p.district) : { meta: [{ title: "Page not found | Business Growth OS" }, { name: "robots", content: "noindex" }] };
  },
  notFoundComponent: IndiaNotFound,
  component: function Page() {
    const { state, district } = Route.useParams();
    const { mandals } = Route.useLoaderData();
    const p = resolveDistrict(state, district)!;
    return <DistrictView state={p.state} district={p.district} mandals={mandals} />;
  },
});
