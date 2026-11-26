import { createFileRoute, notFound } from "@tanstack/react-router";
import { indiaHead, IndiaNotFound, IndiaPageView } from "@/components/marketing/IndiaPage";
import { resolveIndiaPage } from "@/lib/india-locations";

// /india/<state> (state hub) or /india/<product> (India-wide product page).
export const Route = createFileRoute("/india/$state")({
  staticData: { sitemap: false }, // listed by sitemap.xml from allIndiaPaths()
  loader: ({ params }) => { if (!resolveIndiaPage(params.state)) throw notFound(); return null; },
  head: ({ params }) => indiaHead(resolveIndiaPage(params.state)),
  notFoundComponent: IndiaNotFound,
  component: function Page() {
    const { state } = Route.useParams();
    return <IndiaPageView page={resolveIndiaPage(state)!} />;
  },
});
