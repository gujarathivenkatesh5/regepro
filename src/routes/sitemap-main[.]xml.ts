import { createFileRoute } from "@tanstack/react-router";
import { getRouterInstance } from "@tanstack/react-start";
import { isSitemapRouteIncluded, sitemapPathForLocation, sitemapStaticPaths, sitemapXML, type SitemapEntry } from "@/lib/sitemap";
import { industryList, industrySlug } from "@/lib/seo";
import { CATALOG } from "@/lib/catalog";
import { BLOG_POSTS } from "@/lib/blog";
import { allIndiaPaths } from "@/lib/india-locations";
import { langPath, TRANSLATED_LANGS } from "@/lib/site-i18n";

const BASE_URL = "https://reviewgeniepro.in/";

export const Route = createFileRoute("/sitemap-main.xml")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async () => {
        const router = await getRouterInstance();
        const entries: SitemapEntry[] = sitemapStaticPaths(router).map((path) => ({ path }));

        const industryRoute = "/industries/$slug";
        if (isSitemapRouteIncluded(router.routesById[industryRoute])) {
          for (const t of industryList()) {
            const location = router.buildLocation({ to: "/industries/$slug", params: { slug: industrySlug(t.id) }, search: () => ({}), hash: "" });
            const path = sitemapPathForLocation(router, location, industryRoute);
            if (path) entries.push({ path });
          }
        }

        if (isSitemapRouteIncluded(router.routesById["/products/$slug"])) {
          for (const c of CATALOG) entries.push({ path: `/products/${c.slug}` });
        }
        if (isSitemapRouteIncluded(router.routesById["/blog/$slug"])) {
          for (const p of BLOG_POSTS) entries.push({ path: `/blog/${p.slug}`, lastmod: p.published });
        }
        // Location pages are listed from the curated India list (their routes opt out of auto-discovery).
        for (const path of allIndiaPaths()) entries.push({ path });
        // Translated copies of the product and India pages (one per AI-review language).
        const translatable = ["/products", ...CATALOG.map((c) => `/products/${c.slug}`), "/india", ...allIndiaPaths()];
        for (const lang of TRANSLATED_LANGS) for (const path of translatable) entries.push({ path: langPath(lang, path) });

        const landingRoute = "/p/$businessId/$slug";
        if (isSitemapRouteIncluded(router.routesById[landingRoute])) {
          const { createClient } = await import("@supabase/supabase-js");
          const key = process.env["SUPABASE_PUBLISHABLE_KEY"]!;
          const supabase = createClient(process.env["SUPABASE_URL"]!, key, {
            auth: { persistSession: false, autoRefreshToken: false },
            global: { fetch: (input, init) => {
              const headers = new Headers(init?.headers);
              if (key.startsWith("sb_") && headers.get("Authorization") === "Bearer " + key) headers.delete("Authorization");
              headers.set("apikey", key);
              return fetch(input, { ...init, headers });
            } },
          });
          const pageSize = 1000;
          for (let offset = 0; ; ) {
            const { data, error } = await supabase.from("landing_pages").select("id, business_id, slug, updated_at")
              .eq("status", "published").eq("noindex", false).is("deleted_at", null).order("id").range(offset, offset + pageSize - 1);
            if (error) throw error;
            if (data.length === 0) break;
            for (const row of data) {
              const location = router.buildLocation({ to: "/p/$businessId/$slug", params: { businessId: String(row.business_id), slug: row.slug }, search: () => ({}), hash: "" });
              const path = sitemapPathForLocation(router, location, landingRoute);
              if (path) entries.push({ path, ...(row.updated_at ? { lastmod: row.updated_at.slice(0, 10) } : {}) });
            }
            offset += data.length;
          }
        }

        if (entries.length === 0) {
          return new Response("No pages are included in this sitemap.", { status: 404, headers: { "Cache-Control": "no-store" } });
        }
        return new Response(sitemapXML(BASE_URL, entries), {
          headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=3600" },
        });
      },
    },
  },
});
