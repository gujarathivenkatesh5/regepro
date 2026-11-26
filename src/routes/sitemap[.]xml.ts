import { createFileRoute } from "@tanstack/react-router";
import { INDIA_STATES } from "@/lib/india-locations";
import { INDEX_LOCALITY_PAGES, sitemapPages } from "@/lib/india-places";

const BASE_URL = "https://bright-review-replies.lovable.app";

/** Sitemap index: main pages + paged sitemaps per state for district, mandal and village pages (each under 50,000 URLs). */
export const Route = createFileRoute("/sitemap.xml")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: () => {
        const maps = ["/sitemap-main.xml"];
        if (INDEX_LOCALITY_PAGES) for (const s of INDIA_STATES) for (let p = 0; p < sitemapPages(s.slug); p++) maps.push(`/sitemaps/india/${s.slug}/${p}`);
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${maps.map((m) => `  <sitemap><loc>${BASE_URL}${m}</loc></sitemap>`).join("\n")}\n</sitemapindex>\n`;
        return new Response(xml, { headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" } });
      },
    },
  },
});
