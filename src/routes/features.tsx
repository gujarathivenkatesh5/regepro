import { createFileRoute, Link } from "@tanstack/react-router";
import { BarChart3, Building2, CalendarCheck, FileText, Globe, Handshake, Mail, MessageCircle, MessageSquare, MessageSquareLock, QrCode, Reply, Sparkles, Star, Users, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { brandSocialImageMeta, breadcrumbLd, canonical, jsonLdScript } from "@/lib/seo";

const TITLE = "Features — Reviews, CRM, Staff Attendance & QR Marketing | ReviewGeniePro";
const DESC = "Every ReviewGeniePro feature: AI-assisted Google reviews, private feedback, review replies, QR codes, landing pages, CRM and quotations, staff attendance, leave and multi-branch management.";

export const Route = createFileRoute("/features")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESC },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESC },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
    links: [canonical("/features")],
    scripts: [jsonLdScript(breadcrumbLd([{ name: "Home", path: "/" }, { name: "Features", path: "/features" }]))],
  }),
  component: FeaturesPage,
});

const GROUPS = [
  {
    title: "Reputation management", items: [
      { icon: Star, name: "AI review writer (Indian + global)", text: "Indian businesses get English, Indian English, and Indian languages by default — plus 18 optional international languages owners can enable anytime." },
      { icon: Globe, name: "Multi-platform review destinations", text: "Send customers to Google, Justdial, Zomato, Swiggy, Practo, Tripadvisor, Facebook, Booking.com, MakeMyTrip, Goibibo, IndiaMART, Sulekha, G2, Capterra, WeddingWire, and 30+ custom review platforms." },
      { icon: MessageSquareLock, name: "Private feedback", text: "Customers can also send feedback straight to the owner, with consent, duplicate checks and an inbox." },
      { icon: Reply, name: "Review reply studio", text: "Draft polite replies by rating, edit and approve them, and keep a full history." },
      { icon: BarChart3, name: "Review insights", text: "See what customers mention most, by service and staff, with suggestions clearly labelled as AI." },
      { icon: QrCode, name: "Staff QR reviews & scorecards", text: "Individual printable QR cards for each team member with verified attribution, moderation controls and performance scorecards." },
    ],
  },
  {
    title: "Marketing & growth", items: [
      { icon: QrCode, name: "Universal QR Maker", text: "Create and download print-ready PNG and SVG QR codes for any URL, vCard contact, Maps location, WhatsApp, Wi-Fi, email, phone, SMS, or plain text." },
      { icon: QrCode, name: "QR codes & posters", text: "Permanent business links, staff and campaign QR codes, printable posters in six sizes, scan tracking." },
      { icon: Globe, name: "Locations, virtual & service areas", text: "Manage physical branches, virtual/online services, and service coverage areas with dedicated QR codes, review links, and per-location performance analytics." },
      { icon: Sparkles, name: "Local SEO & keyword insights", text: "Target city, area, and service keywords with SEO audits, directory listings, landing pages, and natural review phrasing grounded in real customer choices." },
      { icon: Globe, name: "Landing page builder", text: "Templates, an AI writer and enquiry forms on fast public pages with search-friendly titles." },
      { icon: Sparkles, name: "AI content studio & AI Chat", text: "Saved AI Chat workspaces, social posts, offers and messages written from your real business details — with support for your own AI provider keys." },
      { icon: FileText, name: "Promotions, offers & digital card", text: "Claimable promotional offers with redemption tracking, plus a shareable digital business card with one-tap call and directions." },
      { icon: Mail, name: "Email marketing & invitations", text: "Direct consented review invitations, gift card and voucher emails, branded white-label senders, background delivery queue, and DNS SPF/DMARC/MX checks (requires SMTP or Resend)." },
      { icon: MessageSquare, name: "SMS marketing & DLT readiness", text: "One-tap consented SMS review handoffs in 5 languages, SMS QR codes, bulk campaign contact import, and optional SMS gateway webhook support for DLT-approved automated alerts." },
      { icon: MessageCircle, name: "WhatsApp marketing & share flows", text: "Consented WhatsApp invitations, WhatsApp QR codes, digital shop enquiries, voucher/referral PNG share cards, booking reminders, and optional Meta Cloud API integration." },
      { icon: Handshake, name: "Agencies, affiliates & ambassadors", text: "Live white-label partner storefronts and affiliate commission programme with QR tracking; dedicated Student Ambassador portal is planned (students start via Affiliates today)." },
    ],
  },
  {
    title: "Sales & CRM", items: [
      { icon: Workflow, name: "Lead pipeline", text: "Eight stages, lead scores, duplicate warnings, CSV import, round-robin assignment and lost reasons." },
      { icon: Users, name: "Customer 360", text: "Customer codes, tags, consent and a complete timeline of calls, quotes and stage changes." },
      { icon: FileText, name: "Quotations", text: "Line items with tax and discount, totals calculated by the system, printable quotes." },
      { icon: BarChart3, name: "Sales reports & targets", text: "Results by source and team member, monthly targets and a weighted forecast." },
    ],
  },
  {
    title: "Team & operations", items: [
      { icon: CalendarCheck, name: "Attendance & leave", text: "Staff check in from their phone with location checks, apply for leave and request corrections." },
      { icon: Users, name: "Roles, permissions & credentials", text: "Granular view, add, edit, delete, archive, and restore permissions for every module — plus direct one-time password creation and sharing for owners, staff, and admins." },
      { icon: Globe, name: "URL Redirect Manager", text: "Master Admin 301/302/307/308 redirect controls keep published QR codes and old links working seamlessly without interruptions." },
      { icon: Building2, name: "Multi-business, agencies & enterprises", text: "Manage 50+ business categories, multiple branches, departments, and agency or enterprise groups from one login." },
      { icon: BarChart3, name: "Activity log & recovery center", text: "Every important change is recorded, with soft-delete recovery and audit trails for admins." },
    ],
  },
];

function FeaturesPage() {
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <section className="py-12">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">Platform features</p>
          <h1 className="mt-2 max-w-3xl text-4xl font-extrabold sm:text-5xl">Everything a growing business needs, in one app</h1>
          <p className="mt-4 max-w-2xl text-lg text-muted-foreground">ReviewGeniePro brings reviews, marketing, sales and your team together, so you stop juggling spreadsheets and separate tools.</p>
        </section>
        {GROUPS.map((g) => (
          <section key={g.title} className="mt-10">
            <h2 className="text-2xl font-bold">{g.title}</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {g.items.map((i) => (
                <article key={i.name} className="glass rounded-2xl p-5">
                  <i.icon className="size-6 text-primary" />
                  <h3 className="mt-3 font-semibold">{i.name}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{i.text}</p>
                </article>
              ))}
            </div>
          </section>
        ))}
        <section className="glass mt-12 flex flex-col items-start justify-between gap-4 rounded-3xl p-8 md:flex-row md:items-center">
          <div><h2 className="text-2xl font-bold">Get Started Today</h2><p className="mt-1 text-muted-foreground">7-day free trial. Set up in minutes.</p></div>
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="hero"><Link to="/register">Start free trial</Link></Button>
            <Button asChild variant="glass"><Link to="/marketing-guide">Email, SMS &amp; WhatsApp Guide</Link></Button>
            <Button asChild variant="outline"><Link to="/contact">Request a Free Consultation</Link></Button>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
