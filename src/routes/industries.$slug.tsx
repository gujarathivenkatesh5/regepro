import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { CheckCircle2, MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CallLink, SiteFooter, SiteHeader, WhatsAppLink } from "@/components/brand/BrandContact";
import { brandSocialImageMeta, breadcrumbLd, canonical, faqLd, industryBySlug, industryFaq, industryList, industrySlug, jsonLdScript } from "@/lib/seo";
import { CategoryIcon, ServiceIcon } from "@/components/icons/CategoryIcon";

export const Route = createFileRoute("/industries/$slug")({
  staticData: { sitemap: true },
  loader: ({ params }) => {
    const t = industryBySlug(params.slug);
    if (!t) throw notFound();
    return { id: t.id };
  },
  head: ({ params, loaderData }) => {
    const t = loaderData ? industryBySlug(params.slug) : undefined;
    if (!t) return { meta: [{ title: "Industry not found | ReviewGeniePro" }, { name: "robots", content: "noindex" }] };
    const title = `Google Reviews & Growth Tools for ${t.label} | ReviewGeniePro`;
    const desc = `Get more genuine Google reviews, handle feedback, manage leads and staff for your ${t.label.toLowerCase()} business. QR codes, AI review drafts, CRM and attendance in one app.`;
    const path = `/industries/${params.slug}`;
    return {
      meta: [
        { title }, { name: "description", content: desc },
        { property: "og:title", content: title }, { property: "og:description", content: desc },
        { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
        ...brandSocialImageMeta(),
      ],
      links: [canonical(path)],
      scripts: [
        jsonLdScript(faqLd(industryFaq(t))),
        jsonLdScript(breadcrumbLd([{ name: "Home", path: "/" }, { name: "Industries", path: "/industries" }, { name: t.label, path }])),
      ],
    };
  },
  notFoundComponent: () => (
    <div className="grid min-h-screen place-items-center px-4 text-center">
      <div><h1 className="text-2xl font-bold">Industry not found</h1><Link to="/industries" className="mt-3 inline-block text-primary hover:underline">See all industries</Link></div>
    </div>
  ),
  component: IndustryPage,
});

function IndustryPage() {
  const { slug } = Route.useParams();
  const t = industryBySlug(slug)!;
  const faq = industryFaq(t);
  const others = industryList().filter((o) => o.id !== t.id).slice(0, 6);
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <nav aria-label="Breadcrumb" className="pt-6 text-sm text-muted-foreground">
          <Link to="/" className="hover:text-foreground">Home</Link> / <Link to="/industries" className="hover:text-foreground">Industries</Link> / <span className="text-foreground">{t.label}</span>
        </nav>
        <section className="py-10">
          <CategoryIcon id={t.id} className="size-10 text-primary" />
          <h1 className="mt-3 max-w-3xl text-4xl font-extrabold sm:text-5xl">More Google reviews and happier customers for {t.label.toLowerCase()}</h1>
          <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
            {t.label} businesses use ReviewGeniePro to turn happy visits into genuine Google reviews, hear unhappy customers privately, follow up every enquiry and keep the team on track.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild variant="hero" size="lg"><Link to="/register">Start 7-day free trial</Link></Button>
            <Button asChild variant="glass" size="lg"><CallLink><Phone /> Call Our Team</CallLink></Button>
            <Button asChild variant="outline" size="lg"><WhatsAppLink><MessageCircle /> WhatsApp</WhatsAppLink></Button>
          </div>
        </section>

        <section className="grid gap-6 md:grid-cols-2">
          <div className="glass rounded-2xl p-6">
            <h2 className="text-xl font-semibold">Ready-made for {t.label.toLowerCase()}</h2>
            <p className="mt-1 text-sm text-muted-foreground">Customers choose from services like these when they write a review:</p>
            <ul className="mt-4 grid gap-2">
              {t.services.map((s) => <li key={s.name} className="flex items-center gap-2"><ServiceGlyph name={s.name} /> {s.name}</li>)}
            </ul>
          </div>
          <div className="glass rounded-2xl p-6">
            <h2 className="text-xl font-semibold">What you get</h2>
            <ul className="mt-4 grid gap-2 text-sm">
              {[
                "QR codes and posters for your counter, tables or reception",
                `Staff QR codes for ${t.roles.slice(0, 3).join(", ").toLowerCase()} — named only when the customer confirms`,
                "Private feedback inbox and review reply drafts",
                "Leads, follow-ups and quotations",
                "Staff logins with attendance and leave",
                "Landing page and digital business card",
              ].map((x) => <li key={x} className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> {x}</li>)}
            </ul>
          </div>
        </section>

        <section className="mt-12">
          <h2 className="text-2xl font-bold">Questions from {t.label.toLowerCase()} owners</h2>
          <div className="mt-4 grid gap-3">
            {faq.map((f) => (
              <details key={f.q} className="glass rounded-2xl p-5">
                <summary className="cursor-pointer list-none font-semibold">{f.q}</summary>
                <p className="mt-3 text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="mt-12">
          <h2 className="text-xl font-semibold">Other industries</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {others.map((o) => (
              <Link key={o.id} to="/industries/$slug" params={{ slug: industrySlug(o.id) }} className="rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"><CategoryIcon id={o.id} className="mr-1 inline size-4 align-[-2px] text-primary" />{o.label}</Link>
            ))}
            <Link to="/industries" className="rounded-full border border-border px-3 py-1.5 text-sm text-primary">All industries →</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function ServiceGlyph({ name }: { name: string }) { return <ServiceIcon name={name} className="size-4 text-primary" />; }
