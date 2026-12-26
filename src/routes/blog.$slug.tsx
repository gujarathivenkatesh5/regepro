import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { Crumbs } from "@/components/marketing/ProductDetail";
import { postBySlug } from "@/lib/blog";
import { catalogBySlug } from "@/lib/catalog";
import { brandSocialImageMeta, breadcrumbLd, canonical, jsonLdScript, SITE_NAME, SITE_URL } from "@/lib/seo";

export const Route = createFileRoute("/blog/$slug")({
  staticData: { sitemap: true },
  loader: ({ params }) => { if (!postBySlug(params.slug)) throw notFound(); return null; },
  head: ({ params }) => {
    const p = postBySlug(params.slug);
    if (!p) return { meta: [{ title: "Article not found | ReviewGeniePro" }, { name: "robots", content: "noindex" }] };
    const path = `/blog/${p.slug}`;
    const title = `${p.title} | ReviewGeniePro`;
    return {
      meta: [
        { title }, { name: "description", content: p.description },
        { property: "og:title", content: title }, { property: "og:description", content: p.description },
        { property: "og:type", content: "article" }, { name: "twitter:card", content: "summary_large_image" },
        ...brandSocialImageMeta(),
      ],
      links: [canonical(path)],
      scripts: [
        jsonLdScript({ "@context": "https://schema.org", "@type": "Article", headline: p.title, description: p.description, datePublished: p.published, author: { "@type": "Organization", name: SITE_NAME }, publisher: { "@type": "Organization", name: SITE_NAME }, mainEntityOfPage: `${SITE_URL}${path}` }),
        jsonLdScript(breadcrumbLd([{ name: "Home", path: "/" }, { name: "Blog", path: "/blog" }, { name: p.title, path }])),
      ],
    };
  },
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center px-4 text-center">
      <div><h1 className="text-2xl font-bold">Article not found</h1><Link to="/blog" className="mt-3 inline-block text-primary hover:underline">See all articles</Link></div>
    </div>
  ),
  component: Article,
});

function Article() {
  const { slug } = Route.useParams();
  const p = postBySlug(slug)!;
  const related = p.related.map(catalogBySlug).filter((c) => !!c);
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-4 pb-16">
        <Crumbs trail={[
          { name: "Home", to: <Link to="/" className="hover:text-foreground">Home</Link> },
          { name: "Blog", to: <Link to="/blog" className="hover:text-foreground">Blog</Link> },
          { name: p.title },
        ]} />
        <article className="py-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">{p.category} · {p.readMinutes} min read · {new Date(p.published).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}</p>
          <h1 className="mt-2 text-4xl font-extrabold">{p.title}</h1>
          <p className="mt-4 text-lg text-muted-foreground">{p.description}</p>
          {p.sections.map((s) => (
            <section key={s.heading} className="mt-8">
              <h2 className="text-2xl font-bold">{s.heading}</h2>
              {s.paragraphs.map((para) => <p key={para} className="mt-3 leading-relaxed text-foreground/90">{para}</p>)}
            </section>
          ))}
        </article>
        {related.length > 0 && (
          <aside className="glass rounded-2xl p-6">
            <h2 className="text-lg font-semibold">Tools that help</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {related.map((r) => <Button key={r!.slug} asChild variant="outline" size="sm"><Link to="/products/$slug" params={{ slug: r!.slug }}>{r!.name}</Link></Button>)}
            </div>
          </aside>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
