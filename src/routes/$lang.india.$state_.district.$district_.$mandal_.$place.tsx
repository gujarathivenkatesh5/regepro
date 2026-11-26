import { createFileRoute, notFound } from "@tanstack/react-router";
import { IndiaNotFound, notFoundHead } from "@/components/marketing/IndiaPage";
import { placeHead, PlaceView } from "@/components/marketing/PlacePages";
import { LangPage, makeSite } from "@/components/marketing/SiteLang";
import { getPlace } from "@/lib/india.functions";
import { isPlaceSlug, resolveDistrict } from "@/lib/india-places";
import { bundleForLang } from "@/lib/site-bundles";
import type { SiteLang } from "@/lib/site-i18n";

// /<lang>/india/<state>/district/<district>/<mandal>/<place> — translated village / town page.
export const Route = createFileRoute("/$lang/india/$state_/district/$district_/$mandal_/$place")({
  staticData: { sitemap: false }, // reachable through links and hreflang; English versions are in the sitemaps
  loader: async ({ params }) => {
    const bundle = await bundleForLang(params.lang);
    const ok = bundle && [params.state, params.district, params.mandal, params.place].every(isPlaceSlug) && resolveDistrict(params.state, params.district);
    if (!ok) throw notFound();
    const data = await getPlace({ data: { state: params.state, district: params.district, mandal: params.mandal, place: params.place } });
    if (!data) throw notFound();
    return { bundle, ...data };
  },
  head: ({ params, loaderData }) => {
    const p = resolveDistrict(params.state, params.district);
    return p && loaderData ? placeHead(p.state, p.district, loaderData.mandal, loaderData.place, makeSite(params.lang as SiteLang, loaderData.bundle)) : notFoundHead();
  },
  notFoundComponent: IndiaNotFound,
  component: function Page() {
    const { lang, state, district } = Route.useParams();
    const { bundle, ...data } = Route.useLoaderData();
    const p = resolveDistrict(state, district)!;
    return <LangPage lang={lang as SiteLang} bundle={bundle}><PlaceView state={p.state} district={p.district} {...data} /></LangPage>;
  },
});
