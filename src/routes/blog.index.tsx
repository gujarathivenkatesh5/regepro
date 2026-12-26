import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { BLOG_POSTS } from "@/lib/blog";
import { brandSocialImageMeta, breadcrumbLd, canonical, jsonLdScript } from "@/lib/seo";

const TITLE = "Blog & Guides — Google Reviews, Local SEO, CRM and Staff | ReviewGeniePro";
const DESC = "Practical guides for Indian local businesses: getting genuine Google reviews, replying to reviews, QR placement, lead follow-up and payroll basics.";

export const Route = createFileRoute("/blog/")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESC },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESC },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
    links: [canonical("/blog")],
    scripts: [jsonLdScript(breadcrumbLd([{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }]))],
  }),
  component: BlogIndex,
});

function BlogIndex() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-4xl px-4 pb-16">
        <section className="py-12">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Blog & guides</p>
          <h1 className="mt-2 text-4xl font-extrabold sm:text-5xl">Grow your local business, step by step</h1>
        </section>
        <div className="grid gap-4">
          {BLOG_POSTS.map((p) => (
            <Link key={p.slug} to="/blog/$slug" params={{ slug: p.slug }} className="glass block rounded-2xl p-6 transition hover:-translate-y-0.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">{p.category} · {p.readMinutes} min read</p>
              <h2 className="mt-2 text-xl font-semibold">{p.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{p.description}</p>
            </Link>
          ))}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
