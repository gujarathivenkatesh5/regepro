import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { Button } from "@/components/ui/button";
import { GENERAL_FAQ, brandSocialImageMeta, breadcrumbLd, canonical, faqLd, jsonLdScript } from "@/lib/seo";

const TITLE = "Frequently Asked Questions | ReviewGeniePro";
const DESC = "Answers about ReviewGeniePro: how it works, which businesses can use it, free trial, honest reviews, data safety and getting started.";

export const Route = createFileRoute("/faq")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESC },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESC },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
    links: [canonical("/faq")],
    scripts: [jsonLdScript(faqLd(GENERAL_FAQ)), jsonLdScript(breadcrumbLd([{ name: "Home", path: "/" }, { name: "FAQ", path: "/faq" }]))],
  }),
  component: FaqPage,
});

function FaqPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-4 pb-16">
        <h1 className="py-10 text-4xl font-extrabold">Frequently asked questions</h1>
        <div className="grid gap-3">
          {GENERAL_FAQ.map((f) => (
            <details key={f.q} className="glass group rounded-2xl p-5">
              <summary className="cursor-pointer list-none text-lg font-semibold">{f.q}</summary>
              <p className="mt-3 text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
        <div className="mt-10 flex flex-wrap gap-3">
          <Button asChild variant="hero"><Link to="/contact">Contact Our Team</Link></Button>
          <Button asChild variant="outline"><Link to="/features">Explore Our Services</Link></Button>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
