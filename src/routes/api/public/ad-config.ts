// Public, zero-secret browser pixel configuration endpoint.
// Strictly enforces allowed_domains (returns enabled:false & empty pixels on reviewgeniepro.app or unlisted hosts).
import { createFileRoute } from "@tanstack/react-router";
import { getPublicAdConfig, resolveTrackedRequestHost } from "@/lib/ad-conversions.server";

export const Route = createFileRoute("/api/public/ad-config")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request }) => {
        const host = resolveTrackedRequestHost(request);
        const cfg = await getPublicAdConfig(host);
        return Response.json(cfg, {
          headers: {
            "cache-control": "public, max-age=120",
            "vary": "Host",
            "x-content-type-options": "nosniff",
          },
        });
      },
    },
  },
});
