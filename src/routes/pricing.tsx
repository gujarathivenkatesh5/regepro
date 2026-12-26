import { createFileRoute, Link } from "@tanstack/react-router";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NeedHelpLine, SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { PUBLIC_PLANS, mergePlanPrices, planPriceLabel } from "@/lib/pricing";
import { publicPlanPrices } from "@/lib/pricing.functions";
import { SITE_NAME, SITE_URL, brandSocialImageMeta, breadcrumbLd, canonical, jsonLdScript } from "@/lib/seo";

const TITLE = "Pricing — ReviewGeniePro plans";
const DESC = "Compare ReviewGeniePro plans and choose available monthly or annual billing. Plan prices and availability follow the current plan settings.";

export const Route = createFileRoute("/pricing")({
  staticData: { sitemap: true },
  loader: async () => mergePlanPrices(PUBLIC_PLANS, await publicPlanPrices()).filter((p) => p.isPublic !== false),
  head: ({ loaderData }) => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESC },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESC },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
    links: [canonical("/pricing")],
    scripts: [
      jsonLdScript({
        "@context": "https://schema.org", "@type": "Product", name: SITE_NAME, url: `${SITE_URL}/pricing`,
        offers: (loaderData ?? PUBLIC_PLANS).filter((p) => p.price !== null).map((p) => ({ "@type": "Offer", name: p.name, price: p.price, priceCurrency: "INR", url: `${SITE_URL}/pricing` })),
      }),
      jsonLdScript(breadcrumbLd([{ name: "Home", path: "/" }, { name: "Pricing", path: "/pricing" }])),
    ],
  }),
  component: PricingPage,
});

function PricingPage() {
  const plans = Route.useLoaderData();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <section className="py-12 text-center">
          <h1 className="text-4xl font-extrabold sm:text-5xl">Simple pricing that grows with you</h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">Choose a plan for your business. Monthly and annual options appear when available; prices are shown in Indian rupees.</p>
        </section>
        {plans.length === 0 ? (
          <div className="glass mx-auto max-w-lg rounded-2xl p-8 text-center">
            <h2 className="text-lg font-semibold">Plans are currently unavailable</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Contact our team for current pricing and tailored setup options for your business.
            </p>
            <Button asChild variant="hero" className="mt-4">
              <Link to="/contact">Contact Our Team</Link>
            </Button>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {plans.map((p) => (
              <article key={p.id} className={`glass relative flex min-w-0 flex-col rounded-2xl p-5 ${p.popular ? "ring-2 ring-primary" : ""}`}>
                {p.popular && p.active && (p.cta === "contact" || p.price !== null || p.annual !== null) && <Badge className="absolute -top-3 left-5">Most popular</Badge>}
                <h2 className="text-lg font-semibold">{p.name}</h2>
                {p.tagline && <p className="text-sm text-muted-foreground">{p.tagline}</p>}
                <p className="mt-4 text-3xl font-extrabold tabular-nums">{p.price !== null ? planPriceLabel(p) : p.annual !== null ? `₹${p.annual.toLocaleString("en-IN")}/year` : planPriceLabel(p)}</p>
                {p.price !== null && p.annual ? <p className="text-xs text-muted-foreground tabular-nums">or ₹{p.annual.toLocaleString("en-IN")}/year{p.price && p.annual < p.price * 12 ? ` (save ₹${(p.price * 12 - p.annual).toLocaleString("en-IN")})` : ""}</p> : null}
                {p.trialDays ? <p className="mt-1 text-xs text-muted-foreground tabular-nums">{p.trialDays}-day trial</p> : null}
                {p.features.length > 0 ? (
                  <ul className="mt-4 grid flex-1 gap-2 text-sm">
                    {p.features.map((f, idx) => <li key={`${idx}-${f}`} className="flex min-w-0 items-start gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /><span className="min-w-0 break-words">{f}</span></li>)}
                  </ul>
                ) : (
                  <div className="flex-1" />
                )}
                <div className="mt-5 grid gap-2">
                  {p.cta === "contact" ? <Button asChild variant={p.popular ? "hero" : "outline"}><Link to="/contact">Contact Our Team</Link></Button> : <>
                    {p.active && p.price !== null && <Button asChild variant={p.popular ? "hero" : "outline"}><Link to="/register" search={{ plan: p.id, months: 1 }}>{p.price === 0 ? "Start free" : "Choose monthly"}</Link></Button>}
                    {p.active && p.annual !== null && <Button asChild variant="outline"><Link to="/register" search={{ plan: p.id, months: 12 }} className="tabular-nums">Choose yearly · ₹{p.annual.toLocaleString("en-IN")}</Link></Button>}
                    {p.active && p.price === null && p.annual === null && <Button variant="outline" disabled>Not available online</Button>}
                    {!p.active && <Button variant="outline" disabled>Currently unavailable</Button>}
                  </>}
                </div>
              </article>
            ))}
          </div>
        )}
        <p className="mt-8 text-center text-sm text-muted-foreground">After signing up, pay online by UPI, card or net banking from Plan & billing in your dashboard. Agency, Enterprise and White Label are set up with our team.</p>
        <NeedHelpLine className="mt-2 text-center" />
      </main>
      <SiteFooter />
    </div>
  );
}
