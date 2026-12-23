// Public, zero-secret browser pixel configuration endpoint.
// Strictly enforces allowed_domains (returns enabled:false & empty pixels on reviewgeniepro.app or unlisted hosts).
import { createFileRoute } from "@tanstack/react-router";
import { getPublicAdConfig } from "@/lib/ad-conversions.server";

export const Route = createFileRoute("/api/public/ad-config")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ request }) => {
        const host =
          request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
          request.headers.get("host") ||
          new URL(request.url).hostname;
        const cfg = await getPublicAdConfig(host);
        return Response.json(cfg, {
          headers: {
            "cache-control": "public, max-age=120",
            "x-content-type-options": "nosniff",
          },
        });
      },
    },
  },
});
