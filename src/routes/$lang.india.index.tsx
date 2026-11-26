import { createFileRoute, notFound } from "@tanstack/react-router";
import { indiaHubHead, IndiaHubView } from "@/components/marketing/CatalogPages";
import { notFoundHead } from "@/components/marketing/IndiaPage";
import { LangPage, makeSite } from "@/components/marketing/SiteLang";
import { bundleForLang } from "@/lib/site-bundles";
import type { SiteLang } from "@/lib/site-i18n";

// /<lang>/india — translated India hub.
export const Route = createFileRoute("/$lang/india/")({
  staticData: { sitemap: false }, // listed by sitemap-main.xml for every language
  loader: async ({ params }) => { const bundle = await bundleForLang(params.lang); if (!bundle) throw notFound(); return { bundle }; },
  head: ({ params, loaderData }) => loaderData ? indiaHubHead(makeSite(params.lang as SiteLang, loaderData.bundle)) : notFoundHead(),
  component: function Page() {
    const { lang } = Route.useParams();
    return <LangPage lang={lang as SiteLang} bundle={Route.useLoaderData().bundle}><IndiaHubView /></LangPage>;
  },
});
