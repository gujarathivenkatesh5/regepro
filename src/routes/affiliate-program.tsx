import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { BadgeIndianRupee, Calculator, GraduationCap, Link2, QrCode, ShieldCheck, Wallet } from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { brandSocialImageMeta, canonical } from "@/lib/seo";

const TITLE = "Affiliate programme — earn by referring businesses | ReviewGeniePro";
const DESC = "Join the ReviewGeniePro affiliate programme. Share your link or QR code, refer local businesses and earn commission on every real paid plan.";

export const Route = createFileRoute("/affiliate-program")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESC },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESC }, { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      ...brandSocialImageMeta(),
    ],
    links: [canonical("/affiliate-program")],
  }),
  component: AffiliateProgramPage,
});

const STEPS = [
  { icon: ShieldCheck, title: "Apply in two minutes", body: "Create a free account, tell us how you'll promote us and how you'd like to be paid. Our team reviews every application." },
  { icon: Link2, title: "Share your link or QR", body: "Get a personal referral link, a downloadable QR code and, where agreed, your own coupon code for businesses." },
  { icon: BadgeIndianRupee, title: "Earn on real payments", body: "When a business you referred pays for a plan, your commission is recorded automatically. Refunded payments are reversed." },
  { icon: Wallet, title: "Get paid", body: "Request a payout once approved commission reaches the minimum. We pay by bank transfer or UPI and show the reference." },
];

function AffiliateProgramPage() {
  const [refsPerMonth, setRefsPerMonth] = useState(5);
  const [planPrice, setPlanPrice] = useState(999);
  const [commissionPct, setCommissionPct] = useState(20);
  const [recurring, setRecurring] = useState(true);

  const perSale = Math.round((Math.max(0, planPrice) * Math.max(0, Math.min(90, commissionPct))) / 100);
  const month1 = refsPerMonth * perSale;
  // Recurring: month k pays k * refsPerMonth active renewals; one-time: constant monthly payouts.
  const year1Total = recurring
    ? refsPerMonth * perSale * ((12 * 13) / 2)
    : refsPerMonth * perSale * 12;
  const month12 = recurring ? refsPerMonth * 12 * perSale : month1;

  return (
    <div className="min-h-screen"><SiteHeader />
      <main className="mx-auto grid max-w-5xl gap-10 px-4 py-12">
        <section className="grid gap-4 text-center">
          <h1 className="text-4xl font-bold tracking-tight md:text-5xl">Refer local businesses. Earn commission.</h1>
          <p className="mx-auto max-w-2xl text-lg text-muted-foreground">ReviewGeniePro helps businesses collect more Google reviews with QR codes, NFC and AI writing help. Introduce it to shops, clinics, salons and restaurants you know, and earn on every paid plan.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="hero" size="lg" asChild><Link to="/auth" search={{ redirect: "/affiliate" }}>Join the programme</Link></Button>
            <Button variant="glass" size="lg" asChild><Link to="/affiliate">I'm already an affiliate</Link></Button>
          </div>
        </section>
        <section className="glass grid gap-5 rounded-2xl p-6">
          <div className="flex items-center gap-2">
            <Calculator className="size-5 text-primary" aria-hidden />
            <h2 className="text-xl font-bold">Commission Earnings Calculator</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="ac-refs">New businesses / month (<span className="tabular-nums">{refsPerMonth}</span>)</Label>
              <input id="ac-refs" type="range" min={1} max={50} value={refsPerMonth} onChange={(e) => setRefsPerMonth(Number(e.target.value))} className="mt-2 h-2 w-full cursor-pointer accent-primary" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ac-price">Avg. monthly plan (₹)</Label>
              <Input id="ac-price" type="number" min={0} value={planPrice} onChange={(e) => setPlanPrice(Number(e.target.value) || 0)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="ac-pct">Commission %</Label>
              <Input id="ac-pct" type="number" min={1} max={90} value={commissionPct} onChange={(e) => setCommissionPct(Number(e.target.value) || 0)} />
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={recurring} onCheckedChange={setRecurring} />
            Recurring commission on renewals (vs first payment only)
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">Commission / sale</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums">₹{perSale.toLocaleString("en-IN")}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">{recurring ? "Month 12 monthly income" : "Monthly income"}</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-success">₹{month12.toLocaleString("en-IN")}</p>
            </div>
            <div className="rounded-xl border border-border bg-card p-4">
              <p className="text-xs text-muted-foreground">12-month total estimate</p>
              <p className="mt-1 font-display text-2xl font-bold tabular-nums text-primary">₹{year1Total.toLocaleString("en-IN")}</p>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">Illustrative projection only. Actual payouts depend on your approved commission rate, active renewals, and real completed payments.</p>
        </section>
        <section className="grid gap-4 sm:grid-cols-2">
          {STEPS.map((s) => <div key={s.title} className="rounded-xl border border-border bg-card p-5"><s.icon className="mb-3 size-6 text-primary" aria-hidden /><h2 className="font-semibold">{s.title}</h2><p className="mt-1 text-sm text-muted-foreground">{s.body}</p></div>)}
        </section>
        <section className="grid gap-3 rounded-xl border border-primary/30 bg-primary/5 p-5 text-sm">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground"><GraduationCap className="size-5 text-primary" aria-hidden />Student Ambassadors &amp; Field Sales</h2>
          <p className="text-muted-foreground">Our dedicated in-app Student Ambassador module (campus applications, territories, and leaderboards) is planned and not built yet. Today, college students and field reps can join the live Affiliate Programme above to get a personal referral link, downloadable QR code, and commission tracking on real paid plans.</p>
          <div><Button asChild size="sm" variant="outline"><Link to="/marketing-guide">Read the Student Ambassador &amp; Marketing Guide</Link></Button></div>
        </section>
        <section className="grid gap-2 rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground"><QrCode className="size-5" aria-hidden />Fair rules</h2>
          <p>Commission is paid only on real, completed payments by businesses that registered through your link or coupon within 30 days. Self-referrals, fake sign-ups and refunded payments do not earn commission. Affiliates never get access to businesses' data.</p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
