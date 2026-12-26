import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { brandSocialImageMeta, breadcrumbLd, canonical, industryList, industrySlug, jsonLdScript } from "@/lib/seo";
import { CategoryIcon } from "@/components/icons/CategoryIcon";

const TITLE = "Industries We Serve — Review & Growth Solutions | ReviewGeniePro";
const DESC = "Review, CRM and staff tools tailored for restaurants, clinics, salons, jewellers, photographers, schools, retail, real estate and 20+ more industries.";

export const Route = createFileRoute("/industries/")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESC },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESC },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
    links: [canonical("/industries")],
    scripts: [jsonLdScript(breadcrumbLd([{ name: "Home", path: "/" }, { name: "Industries", path: "/industries" }]))],
  }),
  component: IndustriesPage,
});

function IndustriesPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <section className="py-12">
          <h1 className="text-4xl font-extrabold sm:text-5xl">Built for your industry</h1>
          <p className="mt-4 max-w-2xl text-lg text-muted-foreground">Each category comes with ready-made services, staff roles and review wording that fits how your customers talk.</p>
        </section>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {industryList().map((t) => (
            <Link key={t.id} to="/industries/$slug" params={{ slug: industrySlug(t.id) }} className="glass rounded-2xl p-5 transition-transform hover:-translate-y-0.5">
              <CategoryIcon id={t.id} className="size-7 text-primary" />
              <h2 className="mt-2 font-semibold">{t.label}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t.services.slice(0, 3).map((s) => s.name).join(" · ")}</p>
            </Link>
          ))}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
