import { createFileRoute, notFound } from "@tanstack/react-router";
import { IndiaNotFound, notFoundHead } from "@/components/marketing/IndiaPage";
import { districtHead, DistrictView } from "@/components/marketing/PlacePages";
import { LangPage, makeSite } from "@/components/marketing/SiteLang";
import { getDistrictMandals } from "@/lib/india.functions";
import { isPlaceSlug, resolveDistrict } from "@/lib/india-places";
import { bundleForLang } from "@/lib/site-bundles";
import type { SiteLang } from "@/lib/site-i18n";

// /<lang>/india/<state>/district/<district> — translated district page.
export const Route = createFileRoute("/$lang/india/$state_/district/$district")({
  staticData: { sitemap: false }, // listed by the per-state sitemaps
  loader: async ({ params }) => {
    const bundle = await bundleForLang(params.lang);
    if (!bundle || !isPlaceSlug(params.state) || !isPlaceSlug(params.district) || !resolveDistrict(params.state, params.district)) throw notFound();
    const mandals = await getDistrictMandals({ data: { state: params.state, district: params.district } });
    if (!mandals) throw notFound();
    return { bundle, mandals };
  },
  head: ({ params, loaderData }) => {
    const p = resolveDistrict(params.state, params.district);
    return p && loaderData ? districtHead(p.state, p.district, makeSite(params.lang as SiteLang, loaderData.bundle)) : notFoundHead();
  },
  notFoundComponent: IndiaNotFound,
  component: function Page() {
    const { lang, state, district } = Route.useParams();
    const { bundle, mandals } = Route.useLoaderData();
    const p = resolveDistrict(state, district)!;
    return <LangPage lang={lang as SiteLang} bundle={bundle}><DistrictView state={p.state} district={p.district} mandals={mandals} /></LangPage>;
  },
});
