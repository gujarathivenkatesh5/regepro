import { createFileRoute, Link } from "@tanstack/react-router";
import { BadgeIndianRupee, Link2, QrCode, ShieldCheck, Wallet } from "lucide-react";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { canonical } from "@/lib/seo";

const TITLE = "Affiliate programme — earn by referring businesses | ReviewGeniePro";
const DESC = "Join the ReviewGeniePro affiliate programme. Share your link or QR code, refer local businesses and earn commission on every real paid plan.";

export const Route = createFileRoute("/affiliate-program")({
  staticData: { sitemap: true },
  head: () => ({
    meta: [
      { title: TITLE }, { name: "description", content: DESC },
      { property: "og:title", content: TITLE }, { property: "og:description", content: DESC }, { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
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
  return (
    <div className="min-h-screen"><AppHeader />
      <main className="mx-auto grid max-w-5xl gap-10 px-4 py-12">
        <section className="grid gap-4 text-center">
          <h1 className="text-4xl font-bold tracking-tight md:text-5xl">Refer local businesses. Earn commission.</h1>
          <p className="mx-auto max-w-2xl text-lg text-muted-foreground">ReviewGeniePro helps businesses collect more Google reviews with QR codes, NFC and AI writing help. Introduce it to shops, clinics, salons and restaurants you know, and earn on every paid plan.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="hero" size="lg" asChild><Link to="/auth" search={{ redirect: "/affiliate" }}>Join the programme</Link></Button>
            <Button variant="glass" size="lg" asChild><Link to="/affiliate">I'm already an affiliate</Link></Button>
          </div>
        </section>
        <section className="grid gap-4 sm:grid-cols-2">
          {STEPS.map((s) => <div key={s.title} className="rounded-xl border border-border bg-card p-5"><s.icon className="mb-3 size-6 text-primary" aria-hidden /><h2 className="font-semibold">{s.title}</h2><p className="mt-1 text-sm text-muted-foreground">{s.body}</p></div>)}
        </section>
        <section className="grid gap-2 rounded-xl border border-border bg-card p-5 text-sm text-muted-foreground">
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground"><QrCode className="size-5" aria-hidden />Fair rules</h2>
          <p>Commission is paid only on real, completed payments by businesses that registered through your link or coupon within 30 days. Self-referrals, fake sign-ups and refunded payments do not earn commission. Affiliates never get access to businesses' data.</p>
        </section>
      </main>
    </div>
  );
}
