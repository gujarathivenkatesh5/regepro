import { createFileRoute, notFound } from "@tanstack/react-router";
import { indiaHead, IndiaNotFound, IndiaPageView } from "@/components/marketing/IndiaPage";
import { resolveIndiaPage } from "@/lib/india-locations";

// /india/<state>/<city>/<product>
export const Route = createFileRoute("/india/$state_/$city_/$product")({
  staticData: { sitemap: false }, // listed by sitemap.xml from allIndiaPaths()
  loader: ({ params }) => { if (!resolveIndiaPage(params.state, params.city, params.product)) throw notFound(); return null; },
  head: ({ params }) => indiaHead(resolveIndiaPage(params.state, params.city, params.product)),
  notFoundComponent: IndiaNotFound,
  component: function Page() {
    const { state, city, product } = Route.useParams();
    return <IndiaPageView page={resolveIndiaPage(state, city, product)!} />;
  },
});
