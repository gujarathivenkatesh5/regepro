import { createFileRoute, notFound } from "@tanstack/react-router";
import { indiaHead, IndiaNotFound, IndiaPageView } from "@/components/marketing/IndiaPage";
import { resolveIndiaPage } from "@/lib/india-locations";

// /india/<state>/<city> (city hub) or /india/<state>/<product> (state product page).
export const Route = createFileRoute("/india/$state_/$second")({
  staticData: { sitemap: false }, // listed by sitemap.xml from allIndiaPaths()
  loader: ({ params }) => { if (!resolveIndiaPage(params.state, params.second)) throw notFound(); return null; },
  head: ({ params }) => indiaHead(resolveIndiaPage(params.state, params.second)),
  notFoundComponent: IndiaNotFound,
  component: function Page() {
    const { state, second } = Route.useParams();
    return <IndiaPageView page={resolveIndiaPage(state, second)!} />;
  },
});
