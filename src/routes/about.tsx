import { createFileRoute, Link } from "@tanstack/react-router";
import { BarChart3, MessageCircle, Phone, Star, Users, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CallLink, SiteFooter, SiteHeader, WhatsAppLink } from "@/components/brand/BrandContact";
import { useBrand } from "@/hooks/use-brand";
import { displayPhone } from "@/lib/brand-contact";

export const Route = createFileRoute("/about")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: "About Us — ReviewGeniePro" },
      { name: "description", content: "ReviewGeniePro helps Indian businesses grow: Google reviews, CRM, staff attendance and more in one place. Call +91 88852 88817." },
      { property: "og:title", content: "About Us — ReviewGeniePro" },
      { property: "og:description", content: "One platform for reviews, sales, staff and growth. Partner With Us — call +91 88852 88817." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AboutPage,
});

const PILLARS = [
  { icon: Star, title: "Reputation", text: "Genuine AI-assisted Google reviews, private feedback and reply drafts you approve." },
  { icon: Users, title: "Team", text: "Staff logins, roles, attendance with location checks, leave and shifts." },
  { icon: Workflow, title: "Sales & CRM", text: "Leads, pipeline, follow-ups, quotations and customer history." },
  { icon: BarChart3, title: "Growth", text: "Landing pages, QR campaigns, content studio and clear reports." },
];

function AboutPage() {
  const { settings, numbers } = useBrand();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <section className="py-12">
          <h1 className="max-w-3xl text-4xl font-extrabold sm:text-5xl">About {settings.brand_name}: growth tools for businesses worldwide</h1>
          {settings.tagline && <p className="mt-3 max-w-3xl text-xl font-semibold text-primary">{settings.tagline}</p>}
          <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
            We build simple, honest tools for local businesses, franchises and agencies across India — so owners spend less time on admin and more time with customers.
          </p>
        </section>
        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PILLARS.map((p) => (
            <div key={p.title} className="glass rounded-2xl p-5">
              <p.icon className="size-6 text-primary" />
              <h2 className="mt-3 text-lg font-semibold">{p.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{p.text}</p>
            </div>
          ))}
        </section>
        <section className="glass mt-10 flex flex-col items-start justify-between gap-4 rounded-3xl p-8 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-bold">Partner With Us</h2>
            <p className="mt-1 text-muted-foreground">Agencies, resellers and franchise groups — talk to our team{numbers.call ? ` on ${displayPhone(numbers.call)}` : ""}.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="hero"><Link to="/partners">Agency &amp; White-Label Partners</Link></Button>
            <Button asChild variant="glass"><Link to="/affiliate-program">Affiliate Programme</Link></Button>
            {numbers.call && <Button asChild variant="outline"><CallLink><Phone /> Call Our Marketing Team</CallLink></Button>}
            {numbers.whatsapp && <Button asChild variant="outline"><WhatsAppLink><MessageCircle /> WhatsApp</WhatsAppLink></Button>}
            <Button asChild variant="ghost"><Link to="/contact">Contact Our Team</Link></Button>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
