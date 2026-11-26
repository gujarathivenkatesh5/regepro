import { createFileRoute } from "@tanstack/react-router";
import { indiaHubHead, IndiaHubView } from "@/components/marketing/CatalogPages";

export const Route = createFileRoute("/india/")({
  staticData: { sitemap: true },
  head: () => indiaHubHead(),
  component: IndiaHubView,
});
