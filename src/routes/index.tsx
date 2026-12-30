import { createFileRoute, Link } from "@tanstack/react-router";
import { MessageCircle, MessageSquareLock, Phone, QrCode, Sparkles, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CallLink, SiteFooter, SiteHeader, WhatsAppLink } from "@/components/brand/BrandContact";
import { useBrand } from "@/hooks/use-brand";
import { displayPhone } from "@/lib/brand-contact";
import { GENERAL_FAQ, brandSocialImageMeta, canonical, faqLd, industryList, industrySlug, jsonLdScript, organizationLd, websiteLd } from "@/lib/seo";
import { useSession } from "@/hooks/use-auth";
import { CategoryIcon } from "@/components/icons/CategoryIcon";

export const Route = createFileRoute("/")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "ReviewGeniePro — Collect honest Google reviews and grow your business" },
      {
        name: "description",
        content:
          "Every customer can reach Google Reviews at every rating. Optional AI drafts use only customer-selected details, and private feedback is available too.",
      },
      { property: "og:title", content: "ReviewGeniePro — Collect honest Google reviews and grow your business" },
      {
        property: "og:description",
        content: "Every customer can reach Google Reviews at every rating, with optional AI drafts and private feedback.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
    links: [canonical("/")],
    scripts: [jsonLdScript(organizationLd()), jsonLdScript(websiteLd()), jsonLdScript(faqLd(GENERAL_FAQ.slice(0, 4)))],
  }),
  component: Landing,
});

const STEPS = [
  { icon: QrCode, title: "Scan", text: "Customers scan your QR stand or tap your NFC card." },
  { icon: Star, title: "Rate", text: "They pick a star rating and the service they enjoyed." },
  { icon: Sparkles, title: "Draft", text: "Optional AI suggestions use only the details customers choose and can be edited." },
  { icon: MessageSquareLock, title: "Choose", text: "Google Reviews stays available at every rating; private feedback is another option." },
];

function Landing() {
  const { user } = useSession();
  const { numbers } = useBrand();
  return (
    <div className="min-h-dvh bg-background">
      <SiteHeader />

      <main className="mx-auto max-w-6xl pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(6rem+env(safe-area-inset-bottom,0px))]">
        <section className="grid items-center gap-12 py-16 md:grid-cols-[1.1fr_0.9fr] md:py-24">
          <div className="animate-rise">
            <p className="mb-4 inline-flex items-center gap-2 rounded-pill border border-border bg-card px-3 py-1 text-xs text-muted-foreground">
              <Star className="size-3 fill-star text-star" /> Built for local &amp; global businesses
            </p>
            <h1 className="text-4xl font-extrabold leading-[1.05] sm:text-6xl">
              Every customer can share an <span className="text-gradient">honest Google review.</span>
            </h1>
            <p className="mt-6 max-w-xl text-lg text-muted-foreground">
              Customers choose what to share. Google Reviews remains available at every rating, and optional AI drafts use only customer-selected details.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild variant="hero" size="xl">
                <Link to="/demo">
                  Build free QR preview
                </Link>
              </Button>
              <Button asChild variant="glass" size="xl">
                <Link to="/r/$businessId" params={{ businessId: "123456" }}>
                  Try the demo review page
                </Link>
              </Button>
              {!user && <Button asChild variant="hero" size="xl"><Link to="/register">Register your business</Link></Button>}
              <Button asChild variant="glass" size="xl">
                <Link to={user ? "/dashboard" : "/auth"}>Business owner login</Link>
              </Button>
            </div>
          </div>

          <div className="animate-rise rounded-2xl border border-border bg-card p-6 [animation-delay:120ms]">
            <p className="text-sm text-muted-foreground">Example review draft · illustrative only</p>
            <div className="my-4 flex max-w-full flex-wrap items-center gap-1">
              {[1, 2, 3, 4, 5].map((i) => (
                <Star key={i} className="size-6 shrink-0 fill-star text-star sm:size-7" />
              ))}
            </div>
            <p className="leading-relaxed">
              A customer-selected review draft appears here. Customers can edit every word before sharing it.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-2 text-center text-xs text-muted-foreground">
              <span className="rounded-lg bg-secondary px-3 py-2">Example only</span>
              <span className="rounded-lg bg-brand px-3 py-2 font-semibold text-primary-foreground">
                Opening Google…
              </span>
            </div>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((s) => (
            <div key={s.title} className="rounded-2xl border border-border bg-card p-5">
              <s.icon className="size-6 text-primary" />
              <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{s.text}</p>
            </div>
          ))}
        </section>

        <section className="mt-16">
          <h2 className="text-2xl font-bold sm:text-3xl">Made for every kind of local business</h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {industryList().slice(0, 12).map((t) => (
              <Link key={t.id} to="/industries/$slug" params={{ slug: industrySlug(t.id) }} className="rounded-pill border border-border bg-card px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"><CategoryIcon id={t.id} className="mr-1 inline size-4 align-[-2px] text-primary" />{t.label}</Link>
            ))}
            <Link to="/industries" className="rounded-pill border border-border bg-card px-3 py-1.5 text-sm text-primary">All industries →</Link>
          </div>
        </section>

        <section className="mt-16">
          <h2 className="text-2xl font-bold sm:text-3xl">Questions owners ask</h2>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {GENERAL_FAQ.slice(0, 4).map((f) => (
              <div key={f.q} className="rounded-2xl border border-border bg-card p-5"><h3 className="font-semibold">{f.q}</h3><p className="mt-2 text-sm text-muted-foreground">{f.a}</p></div>
            ))}
          </div>
          <Link to="/faq" className="mt-3 inline-block text-sm text-primary hover:underline">More answers →</Link>
        </section>

        <section className="mt-12 flex flex-col items-start justify-between gap-6 rounded-2xl border border-border bg-surface-alt p-6 sm:p-8 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-bold sm:text-3xl">Grow Your Business With Us</h2>
            <p className="mt-2 text-muted-foreground">
              Request a free consultation{numbers.call ? <> — call our team on <CallLink className="font-semibold text-primary hover:underline" /></> : ""}.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {numbers.call && <Button asChild variant="hero" size="lg"><CallLink><Phone /> {displayPhone(numbers.call)}</CallLink></Button>}
            {numbers.whatsapp && <Button asChild variant="glass" size="lg"><WhatsAppLink><MessageCircle /> Chat on WhatsApp</WhatsAppLink></Button>}
            <Button asChild variant="outline" size="lg" className="h-auto min-h-10 max-w-full whitespace-normal py-2 text-center"><Link to="/contact">Request a Free Consultation</Link></Button>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
