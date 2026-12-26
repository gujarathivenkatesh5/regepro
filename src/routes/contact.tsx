import { useEffect, useMemo, useState, type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { toast } from "sonner";
import { CheckCircle2, Loader2, MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { supabase } from "@/integrations/supabase/client";
import { CallLink, SiteFooter, SiteHeader, WhatsAppLink } from "@/components/brand/BrandContact";
import { BrandQrCard, brandQrDesign } from "@/components/brand/BrandQr";
import { useBrand } from "@/hooks/use-brand";
import { cleanCampaignCode, displayPhone } from "@/lib/brand-contact";
import { publicOrigin } from "@/lib/public-origin";
import { brandSocialImageMeta } from "@/lib/seo";

export const Route = createFileRoute("/contact")({
  staticData: { sitemap: true },
  validateSearch: (s: Record<string, unknown>): { src?: string } => (typeof s["src"] === "string" && s["src"] ? { src: cleanCampaignCode(s["src"]) } : {}),
  head: () => ({
    meta: [
      { title: "Contact Our Team — ReviewGeniePro" },
      { name: "description", content: "Call or WhatsApp the ReviewGeniePro team on +91 88852 88817, or request a free consultation for your business." },
      { property: "og:title", content: "Contact Our Team — ReviewGeniePro" },
      { property: "og:description", content: "Call or WhatsApp +91 88852 88817 — request a free consultation and grow your business with us." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
  }),
  component: ContactPage,
});

const INTERESTS = ["Google reviews & reputation", "CRM & sales", "Staff & attendance", "Website & landing pages", "Partner With Us", "Something else"];

function ContactPage() {
  const { src } = Route.useSearch();
  const { settings, numbers } = useBrand();
  const [f, setF] = useState({ name: "", phone: "", email: "", business: "", interest: INTERESTS[0]!, message: "", consent: false });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(publicOrigin()), []);

  const qrs = useMemo(() => [
    numbers.whatsapp && { code: "whatsapp", title: "WhatsApp our team", cta: "Chat With Our Team on WhatsApp", phone: numbers.whatsapp },
    numbers.call && { code: "call", title: "Call our team", cta: "Call Our Marketing Team", phone: numbers.call },
    { code: "vcard", title: "Save our contact", cta: "Save Our Contact", phone: numbers.call },
  ].filter(Boolean) as { code: string; title: string; cta: string; phone: string | null }[], [numbers]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!f.consent) { toast.error("Please agree to be contacted"); return; }
    setBusy(true);
    try {
      const { error } = await supabase.rpc("submit_brand_enquiry", {
        _name: f.name, _phone: f.phone, _email: f.email, _business: f.business, _interest: f.interest, _message: f.message, _campaign: src ?? "", _consent: f.consent,
      });
      if (error) { toast.error(error.message); return; }
      setDone(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send your message. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <section className="py-10">
          <h1 className="text-4xl font-extrabold">Contact Our Team</h1>
          <p className="mt-3 max-w-2xl text-lg text-muted-foreground">Request a free consultation. Tell us about your business and we'll call you back — or reach us right now.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {numbers.call && <Button asChild variant="hero" size="lg"><CallLink><Phone /> <span className="tabular-nums">Call {displayPhone(numbers.call)}</span></CallLink></Button>}
            {numbers.whatsapp && <Button asChild variant="glass" size="lg"><WhatsAppLink><MessageCircle /> Chat With Our Team on WhatsApp</WhatsAppLink></Button>}
          </div>
        </section>

        <section className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="glass rounded-2xl p-6">
            {done ? (
              <div className="py-10 text-center">
                <CheckCircle2 className="mx-auto size-12 text-success" />
                <h2 className="mt-3 text-2xl font-bold">Thank you!</h2>
                <p className="mt-2 text-muted-foreground">Our team will contact you soon{numbers.call ? <> — or call us now on <CallLink className="text-primary underline" /></> : ""}.</p>
              </div>
            ) : (
              <form onSubmit={submit} className="grid gap-4">
                <h2 className="text-xl font-semibold">Request a Free Consultation</h2>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-1.5"><Label htmlFor="c-name">Your name *</Label><Input id="c-name" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
                  <div className="grid gap-1.5"><Label htmlFor="c-phone">Mobile number *</Label><Input id="c-phone" required inputMode="tel" maxLength={30} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></div>
                  <div className="grid gap-1.5"><Label htmlFor="c-email">Email</Label><Input id="c-email" type="email" maxLength={255} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
                  <div className="grid gap-1.5"><Label htmlFor="c-biz">Business name</Label><Input id="c-biz" maxLength={120} value={f.business} onChange={(e) => setF({ ...f, business: e.target.value })} /></div>
                </div>
                <div className="grid gap-1.5">
                  <Label>I'm interested in</Label>
                  <div className="flex flex-wrap gap-2">
                    {INTERESTS.map((i) => (
                      <button type="button" key={i} aria-pressed={f.interest === i} onClick={() => setF({ ...f, interest: i })}
                        className={`rounded-full border px-3 py-1.5 text-sm ${f.interest === i ? "border-primary bg-primary/15 text-foreground" : "border-border text-muted-foreground"}`}>{i}</button>
                    ))}
                  </div>
                </div>
                <div className="grid gap-1.5"><Label htmlFor="c-msg">Message</Label><Textarea id="c-msg" rows={4} maxLength={2000} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></div>
                <label className="flex items-start gap-2 text-sm text-muted-foreground">
                  <Checkbox className="mt-0.5 shrink-0" checked={f.consent} onCheckedChange={(v) => setF({ ...f, consent: v === true })} aria-label="I agree to be contacted" />
                  <span>I agree to be contacted by {settings.brand_name} by phone, WhatsApp or email about my enquiry.</span>
                </label>
                <Button type="submit" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} Send enquiry</Button>
              </form>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            {origin && qrs.map((q) => (
              <BrandQrCard key={q.code} title={q.title} fileName={`reviewgeniepro-${q.code}`} downloads={false}
                design={brandQrDesign(`${origin}/go/${q.code}`, q.cta, settings, q.phone)} />
            ))}
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
