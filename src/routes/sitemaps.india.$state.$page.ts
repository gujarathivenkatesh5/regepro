import { createFileRoute } from "@tanstack/react-router";
import { createPublicClient } from "@/lib/public-client.server";
import { stateBySlug } from "@/lib/india-locations";
import { districtPath, districtsOf, INDEX_LOCALITY_PAGES, mandalPath, placePath, SITEMAP_PAGE, sitemapPages } from "@/lib/india-places";
import { sitemapXML, type SitemapEntry } from "@/lib/sitemap";
import { langPath, TRANSLATED_LANGS } from "@/lib/site-i18n";

const BASE_URL = "https://bright-review-replies.lovable.app/";

/** /sitemaps/india/<state>/0 = district + mandal pages in every language; /1, /2 … = village pages (45,000 each). */
export const Route = createFileRoute("/sitemaps/india/$state/$page")({
  staticData: { sitemap: false },
  server: {
    handlers: {
      GET: async ({ params }) => {
        const state = stateBySlug(params.state);
        const page = /^\d{1,3}$/.test(params.page) ? Number(params.page) : -1;
        if (!INDEX_LOCALITY_PAGES || !state || page < 0 || page >= sitemapPages(state.slug)) return new Response("Not found", { status: 404 });
        const sb = createPublicClient();
        const entries: SitemapEntry[] = [];
        const everyLang = (path: string) => { entries.push({ path }); for (const l of TRANSLATED_LANGS) entries.push({ path: langPath(l, path) }); };
        if (page === 0) {
          for (const d of districtsOf(state.slug)) everyLang(districtPath(state.slug, d.slug));
          for (let from = 0; ; from += 1000) {
            const { data, error } = await sb.from("india_mandals").select("district_slug, slug").eq("state_slug", state.slug).order("id").range(from, from + 999);
            if (error) throw error;
            for (const m of data) everyLang(mandalPath(state.slug, m.district_slug, m.slug));
            if (data.length < 1000) break;
          }
        } else {
          const { data, error } = await sb.rpc("india_place_paths", { p_state: state.slug, p_offset: (page - 1) * SITEMAP_PAGE, p_limit: SITEMAP_PAGE });
          if (error) throw error;
          for (const line of (data ?? "").split("\n")) {
            const [d, m, p] = line.split("/");
            if (d && m && p) entries.push({ path: placePath(state.slug, d, m, p) });
          }
        }
        return new Response(sitemapXML(BASE_URL, entries), { headers: { "Content-Type": "application/xml", "Cache-Control": "public, max-age=86400" } });
      },
    },
  },
});
