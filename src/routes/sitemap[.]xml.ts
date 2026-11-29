import { createFileRoute } from "@tanstack/react-router";

const BASE_URL = "https://bright-review-replies.lovable.app";

/** Sitemap index: main pages only (district, mandal and village pages were retired). */
export const Route = createFileRoute("/sitemap.xml")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: () => {
        const maps = ["/sitemap-main.xml"];
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${maps.map((m) => `  <sitemap><loc>${BASE_URL}${m}</loc></sitemap>`).join("\n")}\n</sitemapindex>\n`;
        return new Response(xml, { headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" } });
      },
    },
  },
});
