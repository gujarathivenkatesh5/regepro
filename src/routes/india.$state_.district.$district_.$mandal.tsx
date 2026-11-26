import { createFileRoute, notFound } from "@tanstack/react-router";
import { IndiaNotFound } from "@/components/marketing/IndiaPage";
import { mandalHead, MandalView } from "@/components/marketing/PlacePages";
import { getMandal } from "@/lib/india.functions";
import { isPlaceSlug, resolveDistrict } from "@/lib/india-places";

// /india/<state>/district/<district>/<mandal> — every town and village of one mandal / taluk / tehsil.
export const Route = createFileRoute("/india/$state_/district/$district_/$mandal")({
  staticData: { sitemap: false }, // listed by the per-state sitemaps
  loader: async ({ params }) => {
    const ok = [params.state, params.district, params.mandal].every(isPlaceSlug) && resolveDistrict(params.state, params.district);
    if (!ok) throw notFound();
    const data = await getMandal({ data: { state: params.state, district: params.district, mandal: params.mandal } });
    if (!data) throw notFound();
    return data;
  },
  head: ({ params, loaderData }) => {
    const p = resolveDistrict(params.state, params.district);
    return p && loaderData ? mandalHead(p.state, p.district, loaderData.mandal) : { meta: [{ title: "Page not found | Business Growth OS" }, { name: "robots", content: "noindex" }] };
  },
  notFoundComponent: IndiaNotFound,
  component: function Page() {
    const { state, district } = Route.useParams();
    const data = Route.useLoaderData();
    const p = resolveDistrict(state, district)!;
    return <MandalView state={p.state} district={p.district} {...data} />;
  },
});
