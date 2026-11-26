import { createFileRoute } from "@tanstack/react-router";
import { productsIndexHead, ProductsIndexView } from "@/components/marketing/CatalogPages";

export const Route = createFileRoute("/products/")({
  staticData: { sitemap: true },
  head: () => productsIndexHead(),
  component: ProductsIndexView,
});
