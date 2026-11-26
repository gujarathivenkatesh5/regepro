import { createFileRoute, notFound } from "@tanstack/react-router";
import { indiaHead, IndiaNotFound, IndiaPageView, notFoundHead } from "@/components/marketing/IndiaPage";
import { LangPage, makeSite } from "@/components/marketing/SiteLang";
import { resolveIndiaPage } from "@/lib/india-locations";
import { bundleForLang } from "@/lib/site-bundles";
import type { SiteLang } from "@/lib/site-i18n";

// Translated India location page (same pages as the English /india/... routes).
export const Route = createFileRoute("/$lang/india/$state_/$city_/$product")({
  staticData: { sitemap: false }, // listed by sitemap-main.xml for every language
  loader: async ({ params }) => {
    const bundle = await bundleForLang(params.lang);
    if (!bundle || !resolveIndiaPage(params.state, params.city, params.product)) throw notFound();
    return { bundle };
  },
  head: ({ params, loaderData }) => loaderData ? indiaHead(resolveIndiaPage(params.state, params.city, params.product), makeSite(params.lang as SiteLang, loaderData.bundle)) : notFoundHead(),
  notFoundComponent: IndiaNotFound,
  component: function Page() {
    const { lang, state, city, product } = Route.useParams();
    return <LangPage lang={lang as SiteLang} bundle={Route.useLoaderData().bundle}><IndiaPageView page={resolveIndiaPage(state, city, product)!} /></LangPage>;
  },
});
