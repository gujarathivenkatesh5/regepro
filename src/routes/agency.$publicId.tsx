import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { CheckCircle2, Loader2, Mail, MessageCircle, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { cleanCampaignCode, normaliseIndianMobile, waHref } from "@/lib/brand-contact";
import { formatPaise } from "@/lib/reseller-rules";
import { getPublicAgencyStorefront } from "@/lib/reseller-public.functions";

export const Route = createFileRoute("/agency/$publicId")({
  staticData: { sitemap: false },
  loader: ({ params }) => getPublicAgencyStorefront({ data: { publicId: params.publicId } }),
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.displayName} — Plans & Growth Solutions` : "Agency Storefront" },
      { name: "description", content: loaderData?.welcomeMessage || "Explore branded local growth and Google review plans." },
      { name: "robots", content: loaderData ? "index,follow" : "noindex" },
    ],
  }),
  component: AgencyStorefrontPage,
});

function AgencyStorefrontPage() {
  const agency = Route.useLoaderData();
  const [selectedPlan, setSelectedPlan] = useState("");
  const [f, setF] = useState({ name: "", phone: "", email: "", business: "", message: "", consent: false });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!agency) {
    return (
      <main className="grid min-h-screen place-items-center px-4">
        <div className="glass max-w-md rounded-2xl p-8 text-center">
          <h1 className="text-2xl font-bold">Storefront unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This partner storefront is not active or could not be found.
          </p>
          <Button asChild variant="hero" className="mt-4">
            <Link to="/">Back to home</Link>
          </Button>
        </div>
      </main>
    );
  }

  const accentStyle = agency.brandColor ? { color: agency.brandColor } : undefined;
  const waDigits = agency.supportWhatsapp ? normaliseIndianMobile(agency.supportWhatsapp) : "";
  const waLink = waDigits
    ? waHref(waDigits, `Hi ${agency.displayName}, I'm interested in your review & growth plans.`)
    : agency.supportWhatsapp.replace(/\D/g, "").length >= 10
      ? `https://wa.me/${agency.supportWhatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(`Hi ${agency.displayName}, I'm interested in your review & growth plans.`)}`
      : "";

  async function submitEnquiry(e: FormEvent) {
    e.preventDefault();
    if (busy || !agency) return;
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
        _business: f.business.trim(),
        _interest: selectedPlan ? `Agency plan: ${selectedPlan}` : `Agency storefront: ${agency.displayName}`,
        _message: `${f.message.trim()}\nStorefront: ${agency.displayName} (${agency.publicId})`.trim(),
        _campaign: cleanCampaignCode(`agency-${agency.publicId}`) || "agency",
        _consent: true,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      setDone(true);
      toast.success("Enquiry sent!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send enquiry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-border bg-card/60 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            {agency.logoUrl ? (
              <img
                src={agency.logoUrl}
                alt={agency.displayName}
                className="h-10 w-auto rounded-lg object-contain"
              />
            ) : (
              <Sparkles className="size-6 text-primary" style={accentStyle} />
            )}
            <span className="font-display text-lg font-bold">{agency.displayName}</span>
          </div>
          <div className="flex items-center gap-2">
            {waLink && (
              <Button asChild size="sm" variant="hero">
                <a href={waLink} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="size-4" /> WhatsApp
                </a>
              </Button>
            )}
            {agency.supportEmail && (
              <Button asChild size="sm" variant="outline" className="hidden sm:inline-flex">
                <a href={`mailto:${agency.supportEmail}`}>
                  <Mail className="size-4" /> Email
                </a>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12">
        <section className="text-center">
          <h1 className="mx-auto max-w-3xl text-4xl font-extrabold sm:text-5xl">
            Grow your reviews &amp; repeat customers with {agency.displayName}
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">
            {agency.welcomeMessage || "Turn happy walk-in customers into more Google reviews, repeat loyalty visits, and measurable growth — managed under one simple platform."}
          </p>
        </section>

        {agency.plans.length > 0 && (
          <section className="mt-10 grid gap-4 md:grid-cols-3">
            {agency.plans.map((p) => (
              <article key={p.id} className="glass flex flex-col justify-between gap-4 rounded-2xl p-6">
                <div className="grid gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-xl font-semibold">{p.name}</h2>
                    {p.badge && <Badge variant="secondary">{p.badge}</Badge>}
                  </div>
                  {p.description && <p className="text-sm text-muted-foreground">{p.description}</p>}
                  <p className="mt-2 font-display text-3xl font-extrabold tabular-nums">
                    {formatPaise(p.monthly_price_paise, agency.currency)}
                    <span className="text-sm font-normal text-muted-foreground">/mo</span>
                  </p>
                  {p.annual_price_paise > 0 && (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      or {formatPaise(p.annual_price_paise, agency.currency)}/year · {p.included_locations} location{p.included_locations === 1 ? "" : "s"}
                    </p>
                  )}
                  <ul className="mt-3 grid gap-2 text-sm">
                    {p.features.map((feat) => (
                      <li key={feat} className="flex min-w-0 items-start gap-2">
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                        <span className="min-w-0 break-words">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <Button
                  variant="hero"
                  onClick={() => {
                    setSelectedPlan(p.name);
                    document.getElementById("agency-enquiry")?.scrollIntoView({ behavior: "smooth" });
                  }}
                >
                  Choose {p.name}
                </Button>
              </article>
            ))}
          </section>
        )}

        <section id="agency-enquiry" className="glass mt-12 rounded-3xl p-6 lg:p-8">
          {done ? (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto size-12 text-success" />
              <h2 className="mt-3 text-2xl font-bold">Thank you!</h2>
              <p className="mt-2 text-muted-foreground">
                {agency.displayName} will contact you shortly to get your business set up.
              </p>
            </div>
          ) : (
            <form onSubmit={submitEnquiry} className="grid gap-4">
              <div>
                <h2 className="text-2xl font-bold">Get started with {agency.displayName}</h2>
                <p className="text-sm text-muted-foreground">
                  {selectedPlan ? `Selected plan: ${selectedPlan}` : "Request a personalized demo for your business."}
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="ag-name">Your name *</Label>
                  <Input id="ag-name" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="ag-phone">WhatsApp / mobile *</Label>
                  <Input id="ag-phone" required inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="ag-email">Email</Label>
                  <Input id="ag-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="ag-biz">Business name</Label>
                  <Input id="ag-biz" value={f.business} onChange={(e) => setF({ ...f, business: e.target.value })} />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="ag-msg">Message</Label>
                <Textarea id="ag-msg" rows={3} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
              </div>
              <label className="flex items-start gap-2 text-sm text-muted-foreground">
                <Checkbox className="mt-0.5 shrink-0" checked={f.consent} onCheckedChange={(v) => setF({ ...f, consent: v === true })} />
                <span>I agree to be contacted by {agency.displayName} about my enquiry.</span>
              </label>
              <Button type="submit" variant="hero" className="w-fit" disabled={busy}>
                {busy && <Loader2 className="animate-spin" />} Send enquiry
              </Button>
            </form>
          )}
        </section>
      </main>

      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-4 px-4">
          <span>© {new Date().getFullYear()} {agency.displayName}</span>
          {agency.termsUrl && /^https?:\/\//i.test(agency.termsUrl) && (
            <a href={agency.termsUrl} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Terms</a>
          )}
          {agency.privacyUrl && /^https?:\/\//i.test(agency.privacyUrl) && (
            <a href={agency.privacyUrl} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">Privacy</a>
          )}
          {!agency.hidePoweredBy && (
            <Link to="/" className="hover:text-foreground">Powered by ReviewGeniePro</Link>
          )}
        </div>
      </footer>
    </div>
  );
}
