import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { reportCloudFailure } from "./lib/cloud-health-store";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  const queryClient = new QueryClient({
    // Every failed read or save is shown to the service monitor; it ignores ordinary refusals.
    queryCache: new QueryCache({ onError: reportCloudFailure }),
    mutationCache: new MutationCache({ onError: reportCloudFailure }),
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
  });

  return router;
};
