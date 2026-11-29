import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { IndiaNotFound } from "@/components/marketing/IndiaPage";
import { stateBySlug } from "@/lib/india-locations";

// Retired district / mandal / village page: the place records were removed, so old links move permanently to the state page.
export const Route = createFileRoute("/$lang/india/$state_/district/$district_/$mandal_/$place")({
  staticData: { sitemap: false },
  loader: ({ params }) => {
    if (!stateBySlug(params.state)) throw notFound();
    throw redirect({ to: "/$lang/india/$state", params: { lang: params.lang, state: params.state }, statusCode: 301 });
  },
  notFoundComponent: IndiaNotFound,
});
