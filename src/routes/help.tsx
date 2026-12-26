import { createFileRoute, Link } from "@tanstack/react-router";
import { BookOpen, HelpCircle, Megaphone, MessageCircle, QrCode, ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CallLink, SiteFooter, SiteHeader, WhatsAppLink } from "@/components/brand/BrandContact";
import { brandSocialImageMeta, breadcrumbLd, canonical, jsonLdScript } from "@/lib/seo";

const TITLE = "Help & Support — ReviewGeniePro";
const DESC = "Get started with ReviewGeniePro: connect your AI provider, set up your business profile, print staff QR cards, and reach our support team.";

export const Route = createFileRoute("/help")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESC },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESC },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
    links: [canonical("/help")],
    scripts: [jsonLdScript(breadcrumbLd([{ name: "Home", path: "/" }, { name: "Help & Support", path: "/help" }]))],
  }),
  component: HelpPage,
});

const GUIDES = [
  { icon: Sparkles, title: "1. Connect AI & complete setup", text: "Add and test your AI provider key, choose your business category, and add your services and team members." },
  { icon: QrCode, title: "2. Share review & staff QR cards", text: "Download printable business and staff QR cards so customers can leave authentic Google reviews or private feedback." },
  { icon: BookOpen, title: "3. Run daily operations", text: "Track leads, quotations, bookings, attendance, promotions and AI Chat from one dashboard." },
  { icon: ShieldCheck, title: "4. Manage access & safety", text: "Assign custom staff roles, branch permissions and recovery controls without sharing owner credentials." },
  { icon: Megaphone, title: "5. Email, SMS & WhatsApp guide", text: "Complete basics-to-depth handbook with templates for businesses, agencies, affiliates, student ambassadors, and marketers." },
];

function HelpPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-4 pb-16">
        <section className="py-12">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Help & support</p>
          <h1 className="mt-2 text-4xl font-extrabold sm:text-5xl">How can we help your team?</h1>
          <p className="mt-3 max-w-2xl text-muted-foreground">Quick-start guides for setting up ReviewGeniePro, plus direct ways to reach our support team.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Button asChild variant="hero"><Link to="/faq"><HelpCircle /> Browse FAQ</Link></Button>
            <Button asChild variant="glass"><Link to="/marketing-guide"><Megaphone /> Marketing Guide</Link></Button>
            <Button asChild variant="glass"><Link to="/contact"><MessageCircle /> Contact support</Link></Button>
            <Button asChild variant="ghost"><Link to="/auth">Sign in to dashboard</Link></Button>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-2">
          {GUIDES.map((g) => (
            <div key={g.title} className="glass rounded-2xl p-6">
              <g.icon className="size-6 text-primary" />
              <h2 className="mt-3 text-lg font-bold">{g.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{g.text}</p>
            </div>
          ))}
        </section>

        <section className="glass mt-10 rounded-3xl p-8 text-center">
          <h2 className="text-2xl font-bold">Need direct assistance?</h2>
          <p className="mt-2 text-sm text-muted-foreground">Talk to our team for onboarding help, QR printing, or plan questions.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <WhatsAppLink variant="hero">
              <MessageCircle /> Chat on WhatsApp
            </WhatsAppLink>
            <CallLink variant="outline" />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}