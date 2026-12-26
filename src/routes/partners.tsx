import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowRight,
  Building2,
  Calculator,
  CheckCircle2,
  Copy,
  Globe,
  Handshake,
  Loader2,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { supabase } from "@/integrations/supabase/client";
import { useBrand } from "@/hooks/use-brand";
import { cleanCampaignCode } from "@/lib/brand-contact";
import { buildResellerPitch, calculateResellerEconomics, formatPaise } from "@/lib/reseller-rules";
import { brandSocialImageMeta, canonical } from "@/lib/seo";

const TITLE = "Agency & White-Label Partners — ReviewGeniePro";
const DESC = "Launch your own branded Google review & loyalty SaaS under your agency domain, set your own pricing, and keep up to 80% recurring margin.";

export const Route = createFileRoute("/partners")({
  staticData: { sitemap: true },
  validateSearch: (s: Record<string, unknown>): { src?: string } =>
    typeof s["src"] === "string" && s["src"] ? { src: cleanCampaignCode(s["src"]) } : {},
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
    links: [canonical("/partners")],
  }),
  component: PartnersPage,
});

function PartnersPage() {
  const { src } = Route.useSearch();
  const { settings } = useBrand();

  const [clients, setClients] = useState(25);
  const [retailRupees, setRetailRupees] = useState(1499);
  const [wholesaleRupees, setWholesaleRupees] = useState(299);
  const [agencyName, setAgencyName] = useState("Your Agency");

  const econ = calculateResellerEconomics({
    retailMonthlyPaise: Math.max(0, retailRupees) * 100,
    wholesaleMonthlyPaise: Math.max(0, wholesaleRupees) * 100,
    activeClients: Math.max(1, clients),
    seatLimit: Math.max(10, clients),
  });

  const samplePitch = buildResellerPitch({
    agencyName,
    businessName: "Local Clinic",
    city: "your city",
    category: "Clinic",
    monthlyPricePaise: Math.max(0, retailRupees) * 100,
    currency: "INR",
  });

  const [f, setF] = useState({
    name: "",
    phone: "",
    email: "",
    agency: "",
    message: "",
    consent: false,
  });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!f.consent) {
      toast.error("Please agree to be contacted.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await supabase.rpc("submit_brand_enquiry", {
        _name: f.name.trim(),
        _phone: f.phone.trim(),
        _email: f.email.trim(),
        _business: f.agency.trim(),
        _interest: "Partner With Us",
        _message: `${f.message.trim()}\nCalculator target: ${clients} clients @ ₹${retailRupees}/mo (est. net profit ${formatPaise(econ.netProfitMrrPaise, "INR")}/mo)`.trim(),
        _campaign: src || "partners",
        _consent: true,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      setDone(true);
      toast.success("Partner enquiry submitted!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send enquiry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <section className="py-12 text-center">
          <Badge variant="secondary" className="mb-3">
            <Handshake className="mr-1 size-3.5" /> Agency &amp; White-Label Program
          </Badge>
          <h1 className="mx-auto max-w-3xl text-4xl font-extrabold sm:text-5xl">
            Sell Review &amp; Growth Software Under Your Own Brand
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">
            Get a custom domain storefront, custom retail pricing tiers, automated outreach pitch generator, and full client management — backed by {settings.brand_name}.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button asChild variant="hero" size="lg">
              <a href="#partner-enquiry">Apply as a Partner <ArrowRight /></a>
            </Button>
            <Button asChild variant="glass" size="lg">
              <Link to="/affiliate-program">Prefer referrals? Affiliate Programme</Link>
            </Button>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-3">
          {[
            { icon: Globe, title: "Your Brand & Domain", text: "White-label logo, colors, custom domain with DNS TXT verification, and branded email sender." },
            { icon: Sparkles, title: "Your Retail Plans", text: "Package AI reviews, loyalty cards, QR scorecards & CRM at any monthly or annual price you choose." },
            { icon: Building2, title: "Public Agency Storefront", text: "Share your live storefront link with prospects, capture WhatsApp leads, and close faster." },
          ].map((item) => (
            <div key={item.title} className="glass rounded-2xl p-5">
              <item.icon className="size-6 text-primary" />
              <h2 className="mt-3 text-lg font-semibold">{item.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{item.text}</p>
            </div>
          ))}
        </section>

        <section className="glass mt-10 grid gap-6 rounded-3xl p-6 lg:grid-cols-2 lg:p-8">
          <div className="grid gap-4">
            <div className="flex items-center gap-2">
              <Calculator className="size-5 text-primary" />
              <h2 className="text-2xl font-bold">Agency Margin &amp; ARR Calculator</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              Model your recurring agency revenue using real wholesale-to-retail margins.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="pt-clients">Active clients (<span className="tabular-nums">{clients}</span>)</Label>
                <Input
                  id="pt-clients"
                  type="range"
                  min={1}
                  max={250}
                  value={clients}
                  onChange={(e) => setClients(Number(e.target.value))}
                  className="border-0 bg-transparent px-0 shadow-none accent-primary focus-visible:ring-0"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pt-agency">Your agency name (for pitch)</Label>
                <Input
                  id="pt-agency"
                  value={agencyName}
                  onChange={(e) => setAgencyName(e.target.value)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pt-retail">Retail price / client / mo (₹)</Label>
                <Input
                  id="pt-retail"
                  type="number"
                  min={0}
                  value={retailRupees}
                  onChange={(e) => setRetailRupees(Number(e.target.value) || 0)}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pt-whole">Est. wholesale cost / mo (₹)</Label>
                <Input
                  id="pt-whole"
                  type="number"
                  min={0}
                  value={wholesaleRupees}
                  onChange={(e) => setWholesaleRupees(Number(e.target.value) || 0)}
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="text-xs text-muted-foreground">Gross MRR</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums">{formatPaise(econ.grossMrrPaise, "INR")}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="text-xs text-muted-foreground">Net Profit / mo</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-success">{formatPaise(econ.netProfitMrrPaise, "INR")}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="text-xs text-muted-foreground">Projected ARR</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums text-primary">{formatPaise(econ.projectedArrPaise, "INR")}</p>
              </div>
              <div className="rounded-xl border border-border bg-card p-3">
                <p className="text-xs text-muted-foreground">Margin</p>
                <p className="mt-1 font-display text-lg font-bold tabular-nums">{econ.marginPercent}%</p>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-card/70 p-5">
            <div className="grid gap-2">
              <h3 className="font-semibold">Ready-to-send client pitch preview</h3>
              <p className="text-xs text-muted-foreground">Subject: {samplePitch.subject}</p>
              <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-border bg-background p-3 font-sans text-xs text-muted-foreground">
                {samplePitch.whatsappText}
              </pre>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (!navigator.clipboard?.writeText) {
                    toast.error("Copy is unavailable in this browser");
                    return;
                  }
                  void navigator.clipboard
                    .writeText(samplePitch.whatsappText)
                    .then(() => toast.success("WhatsApp pitch copied"))
                    .catch(() => toast.error("Could not copy WhatsApp pitch"));
                }}
              >
                <Copy className="size-3.5" /> Copy WhatsApp pitch
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (!navigator.clipboard?.writeText) {
                    toast.error("Copy is unavailable in this browser");
                    return;
                  }
                  void navigator.clipboard
                    .writeText(`Subject: ${samplePitch.subject}\n\n${samplePitch.body}`)
                    .then(() => toast.success("Email pitch copied"))
                    .catch(() => toast.error("Could not copy email pitch"));
                }}
              >
                <Copy className="size-3.5" /> Copy email pitch
              </Button>
            </div>
          </div>
        </section>

        <section id="partner-enquiry" className="glass mt-10 rounded-3xl p-6 lg:p-8">
          {done ? (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto size-12 text-success" />
              <h2 className="mt-3 text-2xl font-bold">Partner request received!</h2>
              <p className="mt-2 text-muted-foreground">
                Our partnerships team will reach out with wholesale seat pricing and white-label onboarding.
              </p>
            </div>
          ) : (
            <form onSubmit={submit} className="grid gap-4">
              <div>
                <h2 className="text-2xl font-bold">Launch your white-label workspace</h2>
                <p className="text-sm text-muted-foreground">
                  Tell us about your agency or franchise network and we&apos;ll unlock reseller pricing.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="pe-name">Your name *</Label>
                  <Input id="pe-name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pe-phone">WhatsApp / mobile *</Label>
                  <Input id="pe-phone" required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pe-email">Work email</Label>
                  <Input id="pe-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="pe-agency">Agency / company name</Label>
                  <Input id="pe-agency" value={f.agency} onChange={(e) => setF({ ...f, agency: e.target.value })} />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="pe-msg">Tell us about your clients</Label>
                <Textarea id="pe-msg" rows={3} placeholder="Cities served, client niches, and expected rollout timeline…" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
              </div>
              <label className="flex items-start gap-2 text-sm text-muted-foreground">
                <Checkbox className="mt-0.5 shrink-0" checked={f.consent} onCheckedChange={(v) => setF({ ...f, consent: v === true })} />
                <span>I agree to be contacted by {settings.brand_name} regarding agency partnership pricing.</span>
              </label>
              <Button type="submit" variant="hero" className="w-fit" disabled={busy}>
                {busy && <Loader2 className="animate-spin" />} Request Partner Onboarding
              </Button>
            </form>
          )}
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
