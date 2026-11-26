import { createFileRoute, notFound } from "@tanstack/react-router";
import { IndiaNotFound, notFoundHead } from "@/components/marketing/IndiaPage";
import { mandalHead, MandalView } from "@/components/marketing/PlacePages";
import { LangPage, makeSite } from "@/components/marketing/SiteLang";
import { getMandal } from "@/lib/india.functions";
import { isPlaceSlug, resolveDistrict } from "@/lib/india-places";
import { bundleForLang } from "@/lib/site-bundles";
import type { SiteLang } from "@/lib/site-i18n";

// /<lang>/india/<state>/district/<district>/<mandal> — translated mandal page.
export const Route = createFileRoute("/$lang/india/$state_/district/$district_/$mandal")({
  staticData: { sitemap: false }, // listed by the per-state sitemaps
  loader: async ({ params }) => {
    const bundle = await bundleForLang(params.lang);
    const ok = bundle && [params.state, params.district, params.mandal].every(isPlaceSlug) && resolveDistrict(params.state, params.district);
    if (!ok) throw notFound();
    const data = await getMandal({ data: { state: params.state, district: params.district, mandal: params.mandal } });
    if (!data) throw notFound();
    return { bundle, ...data };
  },
  head: ({ params, loaderData }) => {
    const p = resolveDistrict(params.state, params.district);
    return p && loaderData ? mandalHead(p.state, p.district, loaderData.mandal, makeSite(params.lang as SiteLang, loaderData.bundle)) : notFoundHead();
  },
  notFoundComponent: IndiaNotFound,
  component: function Page() {
    const { lang, state, district } = Route.useParams();
    const { bundle, ...data } = Route.useLoaderData();
    const p = resolveDistrict(state, district)!;
    return <LangPage lang={lang as SiteLang} bundle={bundle}><MandalView state={p.state} district={p.district} {...data} /></LangPage>;
  },
});
