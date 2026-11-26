import { createFileRoute, notFound } from "@tanstack/react-router";
import { productHead, ProductNotFound, ProductPageView } from "@/components/marketing/CatalogPages";
import { catalogBySlug } from "@/lib/catalog";

export const Route = createFileRoute("/products/$slug")({
  staticData: { sitemap: true },
  loader: ({ params }) => {
    if (!catalogBySlug(params.slug)) throw notFound();
    return { slug: params.slug };
  },
  head: ({ params }) => productHead(catalogBySlug(params.slug)),
  notFoundComponent: ProductNotFound,
  component: function ProductPage() {
    const { slug } = Route.useParams();
    return <ProductPageView slug={slug} />;
  },
});
