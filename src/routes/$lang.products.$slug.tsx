import { createFileRoute, notFound } from "@tanstack/react-router";
import { productHead, ProductNotFound, ProductPageView } from "@/components/marketing/CatalogPages";
import { notFoundHead } from "@/components/marketing/IndiaPage";
import { LangPage, makeSite } from "@/components/marketing/SiteLang";
import { catalogBySlug } from "@/lib/catalog";
import { bundleForLang } from "@/lib/site-bundles";
import type { SiteLang } from "@/lib/site-i18n";

// /<lang>/products/<slug> — translated product page.
export const Route = createFileRoute("/$lang/products/$slug")({
  staticData: { sitemap: false }, // listed by sitemap-main.xml for every language
  loader: async ({ params }) => {
    const bundle = await bundleForLang(params.lang);
    if (!bundle || !catalogBySlug(params.slug)) throw notFound();
    return { bundle };
  },
  head: ({ params, loaderData }) => loaderData ? productHead(catalogBySlug(params.slug), makeSite(params.lang as SiteLang, loaderData.bundle)) : notFoundHead(),
  notFoundComponent: ProductNotFound,
  component: function Page() {
    const { lang, slug } = Route.useParams();
    return <LangPage lang={lang as SiteLang} bundle={Route.useLoaderData().bundle}><ProductPageView slug={slug} /></LangPage>;
  },
});
