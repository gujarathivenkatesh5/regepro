import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Globe,
  Loader2,
  SearchCheck,
  Sparkles,
  Star,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { supabase } from "@/integrations/supabase/client";
import { useBrand } from "@/hooks/use-brand";
import { cleanCampaignCode } from "@/lib/brand-contact";
import { storedReferral } from "@/lib/referral-capture";
import { brandSocialImageMeta, canonical } from "@/lib/seo";
import { runPublicPresenceAudit, type PresenceCheckResult } from "@/lib/audit-public.functions";

const TITLE = "Free Google Review & Local Presence Score — ReviewGeniePro";
const DESC = "Get an instant score for your Google reviews, star rating, and website SEO readiness — plus a 90-day review growth projection.";

export const Route = createFileRoute("/audit")({
  staticData: { sitemap: true },
  validateSearch: (s: Record<string, unknown>): { src?: string; ref?: string } => {
    const out: { src?: string; ref?: string } = {};
    if (typeof s["src"] === "string" && s["src"]) {
      const c = cleanCampaignCode(s["src"]);
      if (c) out.src = c;
    }
    if (typeof s["ref"] === "string" && s["ref"]) out.ref = String(s["ref"]).trim().slice(0, 30);
    return out;
  },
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
    links: [canonical("/audit")],
  }),
  component: AuditPage,
});

function AuditPage() {
  const { src } = Route.useSearch();
  const { settings } = useBrand();
  const auditFn = useServerFn(runPublicPresenceAudit);

  const [form, setForm] = useState({
    businessName: "",
    city: "",
    category: "Clinic / Healthcare",
    website: "",
    reviewCount: "24",
    rating: "4.1",
  });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PresenceCheckResult | null>(null);
  const [refCode, setRefCode] = useState<string | null>(null);

  const [lead, setLead] = useState({ name: "", phone: "", email: "", consent: false });
  const [leadBusy, setLeadBusy] = useState(false);
  const [leadDone, setLeadDone] = useState(false);

  useEffect(() => {
    try {
      setRefCode(storedReferral(window.localStorage));
    } catch {
      /* storage unavailable */
    }
  }, []);

  async function runAudit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const r = await auditFn({
        data: {
          businessName: form.businessName.trim(),
          city: form.city.trim(),
          category: form.category.trim(),
          website: form.website.trim(),
          reviewCount: Math.max(0, Math.round(Number(form.reviewCount) || 0)),
          rating: Math.max(0, Math.min(5, Number(form.rating) || 0)),
        },
      });
      setResult(r);
      setLeadDone(false);
      toast.success("Your Local Presence Score is ready");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not run the audit right now.");
    } finally {
      setBusy(false);
    }
  }

  async function submitLead(e: FormEvent) {
    e.preventDefault();
    if (leadBusy || !result) return;
    if (!lead.consent) {
      toast.error("Please agree to be contacted about your audit report.");
      return;
    }
    setLeadBusy(true);
    try {
      const campaignTag = src || (refCode ? `audit-${refCode.toLowerCase()}` : "audit");
      const summaryMsg = [
        `Free Presence Audit Score: ${result.overallScore}/100 (Reviews: ${result.reviewScore}/100${result.websiteScore !== null ? `, Website: ${result.websiteScore}/100` : ""})`,
        `Current: ${form.reviewCount} reviews, ${form.rating}★ | City: ${form.city || "—"} | Category: ${form.category}`,
        form.website ? `Website: ${form.website}` : "",
        refCode ? `Affiliate ref: ${refCode}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const { error } = await supabase.rpc("submit_brand_enquiry", {
        _name: lead.name.trim(),
        _phone: lead.phone.trim(),
        _email: lead.email.trim(),
        _business: form.businessName.trim(),
        _interest: "Google reviews & reputation",
        _message: summaryMsg,
        _campaign: cleanCampaignCode(campaignTag) || "audit",
        _consent: true,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      setLeadDone(true);
      toast.success("Action plan requested — our team will reach out shortly!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send request.");
    } finally {
      setLeadBusy(false);
    }
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-16">
        <section className="py-10 text-center">
          <Badge variant="secondary" className="mb-3">
            <SearchCheck className="mr-1 size-3.5" /> Free Instant Audit
          </Badge>
          <h1 className="mx-auto max-w-3xl text-4xl font-extrabold sm:text-5xl">
            Free Google Review &amp; Local Presence Score
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-lg text-muted-foreground">
            Check how strongly your business stands out on Google Maps and search in 15 seconds — no login required.
          </p>
          {refCode && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-medium text-primary">
              <BadgeCheck className="size-3.5" /> Partner referral applied ({refCode})
            </p>
          )}
        </section>

        <section className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
          <form onSubmit={runAudit} className="glass grid gap-4 self-start rounded-2xl p-6">
            <h2 className="text-xl font-semibold">Tell us about your business</h2>
            <div className="grid gap-1.5">
              <Label htmlFor="au-name">Business name *</Label>
              <Input
                id="au-name"
                required
                maxLength={120}
                placeholder="e.g. Smile Care Dental Clinic"
                value={form.businessName}
                onChange={(e) => setForm({ ...form, businessName: e.target.value })}
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="au-city">City</Label>
                <Input
                  id="au-city"
                  maxLength={100}
                  placeholder="e.g. Austin, London, or Mumbai"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="au-cat">Category</Label>
                <Input
                  id="au-cat"
                  maxLength={80}
                  placeholder="e.g. Restaurant, Salon, Clinic"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="au-count">Current Google reviews</Label>
                <Input
                  id="au-count"
                  type="number"
                  min={0}
                  value={form.reviewCount}
                  onChange={(e) => setForm({ ...form, reviewCount: e.target.value })}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="au-rating">Current star rating (0–5)</Label>
                <Input
                  id="au-rating"
                  type="number"
                  step="0.1"
                  min={0}
                  max={5}
                  value={form.rating}
                  onChange={(e) => setForm({ ...form, rating: e.target.value })}
                />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="au-web">Website URL (optional — enables live SEO check)</Label>
              <Input
                id="au-web"
                maxLength={300}
                placeholder="https://yourbusiness.com"
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
              />
            </div>
            <Button type="submit" variant="hero" size="lg" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : <Sparkles />} Get My Free Score
            </Button>
          </form>

          <div className="grid gap-4">
            {!result ? (
              <div className="glass grid gap-3 rounded-2xl p-6 text-center">
                <TrendingUp className="mx-auto size-10 text-primary" />
                <h2 className="text-xl font-semibold">See your score &amp; 90-day growth projection</h2>
                <p className="text-sm text-muted-foreground">
                  We evaluate your review volume, star rating, and optional website homepage for mobile readiness, HTTPS, meta tags, and LocalBusiness schema.
                </p>
                <div className="mt-2 grid gap-2 text-left text-sm sm:grid-cols-2">
                  <div className="rounded-xl border border-border bg-card/60 p-3">
                    <p className="font-semibold">Instant Checklist</p>
                    <p className="text-xs text-muted-foreground">Actionable fixes ranked by impact on local rankings.</p>
                  </div>
                  <div className="rounded-xl border border-border bg-card/60 p-3">
                    <p className="font-semibold">Review Projection</p>
                    <p className="text-xs text-muted-foreground">Estimate how fast QR review flows can grow your rating.</p>
                  </div>
                </div>
              </div>
            ) : (
              <>
                <div className="glass grid gap-4 rounded-2xl p-6">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                        Local Presence Score
                      </p>
                      <h2 className="text-2xl font-bold">{form.businessName}</h2>
                    </div>
                    <div className="text-right">
                      <p className="font-display text-4xl font-extrabold tabular-nums text-primary">
                        {result.overallScore}
                        <span className="text-lg font-normal text-muted-foreground">/100</span>
                      </p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Reviews {result.reviewScore}/100
                        {result.websiteScore !== null ? ` · Website ${result.websiteScore}/100` : ""}
                      </p>
                    </div>
                  </div>
                  <Progress value={result.overallScore} />
                  {result.websiteError && (
                    <p className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-xs text-warning">
                      <AlertTriangle className="size-4 shrink-0" /> Website check skipped: {result.websiteError}
                    </p>
                  )}

                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-border bg-card p-3">
                      <p className="text-xs text-muted-foreground">Est. new reviews / mo</p>
                      <p className="mt-1 font-display text-2xl font-bold tabular-nums">
                        +{result.projection.projectedMonthlyReviews}
                      </p>
                    </div>
                    <div className="rounded-xl border border-border bg-card p-3">
                      <p className="text-xs text-muted-foreground">90-day review total</p>
                      <p className="mt-1 font-display text-2xl font-bold tabular-nums">
                        {result.projection.projectedReviews90d}
                      </p>
                    </div>
                    <div className="rounded-xl border border-border bg-card p-3">
                      <p className="text-xs text-muted-foreground">Projected 90-day rating</p>
                      <p className="mt-1 flex items-center gap-1 font-display text-2xl font-bold tabular-nums">
                        <Star className="size-4 text-primary" /> {result.projection.projectedRating90d}
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-2">
                    <h3 className="text-sm font-semibold">Actionable Checklist</h3>
                    {result.checklist.map((item) => (
                      <div
                        key={item.label}
                        className="flex items-start gap-2.5 rounded-xl border border-border bg-card/70 p-3 text-sm"
                      >
                        {item.ok ? (
                          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                        ) : (
                          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                        )}
                        <div>
                          <p className="font-medium">{item.label}</p>
                          <p className="text-xs text-muted-foreground">{item.tip}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {result.findings.length > 0 && (
                    <div className="grid gap-2">
                      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                        <Globe className="size-4 text-primary" /> Live Website Checks ({result.findings.length} opportunities)
                      </h3>
                      <ul className="grid gap-1.5 text-xs">
                        {result.findings.map((f, i) => (
                          <li key={`${f.title}-${i}`} className="rounded-lg border border-border bg-card/50 p-2.5">
                            <span className="font-semibold">{f.title}</span> — {f.fix}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="glass rounded-2xl p-6">
                  {leadDone ? (
                    <div className="space-y-3 text-center">
                      <CheckCircle2 className="mx-auto size-10 text-success" />
                      <h3 className="text-xl font-bold">Your custom action plan is on its way</h3>
                      <p className="text-sm text-muted-foreground">
                        Ready to launch right now? Create your free account and get your QR review stand live today.
                      </p>
                      <Button asChild variant="hero">
                        <Link to="/register" search={{ src: src || "audit" }}>
                          Start Free Trial <ArrowRight />
                        </Link>
                      </Button>
                    </div>
                  ) : (
                    <form onSubmit={submitLead} className="grid gap-3">
                      <div>
                        <h3 className="text-lg font-semibold">Get your custom growth plan &amp; demo QR</h3>
                        <p className="text-xs text-muted-foreground">
                          Our team will send a ready-to-scan preview for {form.businessName}.
                        </p>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <Input
                          required
                          placeholder="Your name *"
                          value={lead.name}
                          onChange={(e) => setLead({ ...lead, name: e.target.value })}
                        />
                        <Input
                          required
                          inputMode="tel"
                          placeholder="WhatsApp / mobile *"
                          value={lead.phone}
                          onChange={(e) => setLead({ ...lead, phone: e.target.value })}
                        />
                      </div>
                      <Input
                        type="email"
                        placeholder="Email (optional)"
                        value={lead.email}
                        onChange={(e) => setLead({ ...lead, email: e.target.value })}
                      />
                      <label className="flex items-start gap-2 text-xs text-muted-foreground">
                        <Checkbox
                          className="mt-0.5 shrink-0"
                          checked={lead.consent}
                          onCheckedChange={(v) => setLead({ ...lead, consent: v === true })}
                        />
                        <span>
                          I agree to be contacted by {settings.brand_name} about my audit report and free setup.
                        </span>
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <Button type="submit" variant="hero" disabled={leadBusy}>
                          {leadBusy && <Loader2 className="animate-spin" />} Send My Action Plan
                        </Button>
                        <Button asChild variant="outline">
                          <Link to="/register" search={{ src: src || "audit" }}>
                            Skip &amp; Start Free
                          </Link>
                        </Button>
                      </div>
                    </form>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
