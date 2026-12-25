import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Download, ExternalLink, LayoutDashboard, Loader2, Megaphone, Share2, Tag, Users, Wallet } from "lucide-react";
import QRCode from "qrcode";
import { AppHeader } from "@/components/AppHeader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { SectionCard, Stat } from "@/components/manage/shared";
import { StatusBadge } from "@/components/ops/common";
import { formatInr } from "@/lib/billing-rules";
import { errorMessage } from "@/lib/db";
import { applyAffiliate, myAffiliate, requestAffiliatePayout } from "@/lib/growth-owner.functions";
import { invitationOrigin, publicOrigin } from "@/lib/public-origin";
import { AFFILIATE_STATUS_LABEL, affiliateLink, affiliateTotals, canRequestPayout } from "@/lib/affiliate-rules";
import { BENEFIT_LABELS, type Benefit } from "@/lib/growth-revenue";
import { AffiliateLeads } from "@/components/affiliate/AffiliateLeads";

export const Route = createFileRoute("/_authenticated/affiliate")({
  staticData: { sitemap: false },
  head: () => ({
    meta: [
      { title: "Affiliate dashboard — ReviewGeniePro" },
      { name: "description", content: "Refer businesses to ReviewGeniePro and earn commission on their real paid plans." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AffiliatePage,
});

const sel = "h-9 rounded-md border border-input bg-background px-2 text-sm";
const date = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN") : "");

function AffiliatePage() {
  const load = useServerFn(myAffiliate);
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ["my-affiliate"], queryFn: () => load() });
  return (
    <div className="min-h-screen"><AppHeader />
      <main className="mx-auto grid max-w-5xl gap-4 px-4 py-8">
        <div><h1 className="text-3xl font-bold">Affiliate programme</h1>
          <p className="text-muted-foreground">Earn commission when businesses you refer pay for a plan. Every commission is checked by our team and paid by bank transfer or UPI.</p></div>
        {isLoading ? <Loader2 className="animate-spin" aria-label="Loading" /> : error ? (
          <div role="alert" className="alert-clear-error flex flex-wrap items-center justify-between gap-2 rounded-xl border p-4 text-sm">
            <span>{errorMessage(error)}</span>
            <Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button>
          </div>
        )
          : !data?.affiliate || data.affiliate.status === "rejected" ? <ApplyForm data={data} />
          : <Dashboard data={data} />}
      </main>
    </div>
  );
}

type Data = Awaited<ReturnType<typeof myAffiliate>>;

function ApplyForm({ data }: { data: Data | undefined }) {
  const qc = useQueryClient(); const apply = useServerFn(applyAffiliate);
  const a = data?.affiliate;
  const [f, setF] = useState({ name: a?.name ?? "", phone: a?.phone ?? "", whatsapp: a?.whatsapp ?? "", city: a?.city ?? "", state: a?.state ?? "", country: a?.country ?? "India", organization: a?.organization ?? "", website: a?.website ?? "", channels: a?.channels ?? "", experience: a?.experience ?? "", reason: a?.join_reason ?? "", payoutNote: a?.payout_note ?? "" });
  const [terms, setTerms] = useState(false);
  useEffect(() => {
    if (!a) return;
    setF({
      name: a.name ?? "",
      phone: a.phone ?? "",
      whatsapp: a.whatsapp ?? "",
      city: a.city ?? "",
      state: a.state ?? "",
      country: a.country ?? "India",
      organization: a.organization ?? "",
      website: a.website ?? "",
      channels: a.channels ?? "",
      experience: a.experience ?? "",
      reason: a.join_reason ?? "",
      payoutNote: a.payout_note ?? "",
    });
  }, [a]);
  const m = useMutation({
    mutationFn: () => apply({ data: { ...f, acceptTerms: true } }),
    onSuccess: () => { toast.success("Application sent. We'll let you know once it's reviewed."); return qc.invalidateQueries({ queryKey: ["my-affiliate"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <SectionCard title={a ? "Apply again" : "Apply to become an affiliate"} description={`Standard commission is ${data?.defaultPercent ?? 10}% of what referred businesses pay. Payouts start from ${formatInr(data?.minPayoutPaise ?? 50000)}.`}>
      {a?.rejection_reason && <p className="mb-3 rounded-md border border-border bg-muted/40 p-2 text-sm">Your last application was not approved: {a.rejection_reason}</p>}
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
        <div className="grid gap-1.5"><Label htmlFor="af-name">Your or your company's name</Label><Input id="af-name" required minLength={2} maxLength={120} value={f.name} onChange={set("name")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="af-phone">Mobile number</Label><Input id="af-phone" required minLength={6} maxLength={30} inputMode="tel" value={f.phone} onChange={set("phone")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="af-wa">WhatsApp number</Label><Input id="af-wa" maxLength={20} inputMode="tel" value={f.whatsapp} onChange={set("whatsapp")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="af-org">Organization or company (optional)</Label><Input id="af-org" maxLength={150} value={f.organization} onChange={set("organization")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="af-city">City</Label><Input id="af-city" maxLength={100} value={f.city} onChange={set("city")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="af-state">State</Label><Input id="af-state" maxLength={100} value={f.state} onChange={set("state")} /></div>
        <div className="grid gap-1.5"><Label htmlFor="af-country">Country</Label><Input id="af-country" maxLength={80} value={f.country} onChange={set("country")} /></div>
        <div className="grid gap-1.5 md:col-span-2"><Label htmlFor="af-web">Website or social profile (optional)</Label><Input id="af-web" maxLength={300} value={f.website} onChange={set("website")} /></div>
        <div className="grid gap-1.5 md:col-span-2"><Label htmlFor="af-ch">How will you promote ReviewGeniePro?</Label><Textarea id="af-ch" rows={2} maxLength={500} value={f.channels} onChange={set("channels")} /></div>
        <div className="grid gap-1.5 md:col-span-2"><Label htmlFor="af-exp">Marketing or sales experience</Label><Textarea id="af-exp" rows={2} maxLength={500} value={f.experience} onChange={set("experience")} /></div>
        <div className="grid gap-1.5 md:col-span-2"><Label htmlFor="af-why">Why do you want to join?</Label><Textarea id="af-why" rows={2} maxLength={500} value={f.reason} onChange={set("reason")} /></div>
        <div className="grid gap-1.5 md:col-span-2"><Label htmlFor="af-note">Payout details (bank account or UPI ID)</Label><Textarea id="af-note" rows={2} maxLength={500} value={f.payoutNote} onChange={set("payoutNote")} /></div>
        <label className="flex cursor-pointer items-start gap-2 text-sm md:col-span-2"><Checkbox className="mt-1" checked={terms} onCheckedChange={(v) => setTerms(v === true)} />
          <span>I agree to the affiliate terms: commission is paid only on real paid plans, refunded payments are reversed, and self-referrals or misleading promotion end the account.</span></label>
        <Button type="submit" variant="hero" className="w-fit" disabled={m.isPending || !terms}>{m.isPending && <Loader2 className="animate-spin" />}Send application</Button>
      </form>
    </SectionCard>
  );
}

function Dashboard({ data }: { data: Data }) {
  const a = data.affiliate!;
  const [origin, setOrigin] = useState("");
  useEffect(() => { setOrigin(invitationOrigin()); }, []);
  const link = data.code && origin ? affiliateLink(origin, data.code) : "";
  const t = affiliateTotals(data.commissions, data.referrals, data.clicks);
  if (a.status !== "approved") {
    return <SectionCard title={a.name} actions={<StatusBadge value={a.status === "pending" ? "pending" : "inactive"} label={AFFILIATE_STATUS_LABEL[a.status] ?? a.status} />}>
      <p className="text-sm text-muted-foreground">{a.status === "pending" ? "We're reviewing your application. You'll get a notice here once it's decided." : `Your affiliate account isn't active.${a.rejection_reason ? ` Reason: ${a.rejection_reason}` : ""} Please contact support.`}</p>
    </SectionCard>;
  }
  return (
    <Tabs defaultValue="overview" className="grid gap-4">
      <div className="overflow-x-auto pb-1">
        <TabsList className="min-w-full sm:min-w-0">
          <TabsTrigger value="overview">
            <LayoutDashboard className="size-3.5" /> Overview
          </TabsTrigger>
          <TabsTrigger value="referrals">
            <Users className="size-3.5" /> Referrals &amp; Leads ({data.businesses.length})
          </TabsTrigger>
          <TabsTrigger value="coupons">
            <Tag className="size-3.5" /> Coupons ({data.coupons.length})
          </TabsTrigger>
          <TabsTrigger value="promokit">
            <Megaphone className="size-3.5" /> Promo Kit
          </TabsTrigger>
          <TabsTrigger value="payouts">
            <Wallet className="size-3.5" /> Commissions &amp; Payouts
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="overview" className="mt-0 grid gap-4">
        <SectionCard title={a.name} actions={<StatusBadge value="active" label="Approved" />}
          description={`Commission: ${a.commission_type === "percent" ? `${a.commission_value}% of the amount paid` : formatInr(Number(a.commission_value) * 100)}${a.recurring ? " on every payment" : " on the first payment"}. Referred businesses must register within 30 days of opening your link.`}>
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
            <div className="grid gap-2">
              <Label htmlFor="af-link">Your referral link</Label>
              <div className="flex gap-2"><Input id="af-link" readOnly value={link} className="text-xs" />
                <Button size="icon" variant="glass" aria-label="Copy link" disabled={!link} onClick={() => void navigator.clipboard.writeText(link).then(() => toast.success("Link copied"), () => toast.error("Could not copy link"))}><Copy /></Button>
                <Button size="icon" variant="glass" aria-label="Share on WhatsApp" disabled={!link} asChild><a href={`https://wa.me/?text=${encodeURIComponent(`Get more Google reviews with ReviewGeniePro: ${link}`)}`} target="_blank" rel="noreferrer"><Share2 /></a></Button>
              </div>
              <p className="text-xs text-muted-foreground">Referral code: <span className="font-mono">{data.code}</span></p>
            </div>
            {link && <ReferralQr link={link} code={data.code ?? "referral"} />}
          </div>
        </SectionCard>
        <AffiliateMetrics data={data} />
      </TabsContent>

      <TabsContent value="referrals" className="mt-0 grid gap-4">
        <SectionCard title="Businesses you referred" description="Registered through your link or code. Contact details stay private.">
          {data.businesses.length === 0 ? <p className="text-sm text-muted-foreground">No registered businesses yet.</p> :
          <ul className="grid gap-1 text-sm tabular-nums">{data.businesses.map((b) => <li key={b.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-border py-1.5">
            <span className="min-w-0 truncate"><span className="font-semibold">{b.name}</span>{b.city ? ` · ${b.city}` : ""} · {new Date(b.registered_at).toLocaleDateString()}</span>
            <span className="text-muted-foreground">{b.paying ? `Paying${b.plan ? ` · ${b.plan}` : ""} · ${formatInr(b.revenue_paise)}` : b.status === "demo" ? "Trial" : b.status || "Registered"}</span></li>)}</ul>}
        </SectionCard>
        <AffiliateLeads />
      </TabsContent>

      <TabsContent value="coupons" className="mt-0 grid gap-4">
        <SectionCard title="Your coupons" description="Businesses that pay with these codes count as your referrals.">
          {data.coupons.length > 0 ? (
            <ul className="grid gap-1 text-sm tabular-nums">{data.coupons.map((c) => <li key={c.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-border py-1.5">
              <span className="min-w-0"><span className="font-mono font-semibold">{c.code}</span> · {BENEFIT_LABELS[c.benefit as Benefit] ?? c.benefit} {c.benefit === "percent" ? `${c.value}%` : c.benefit === "fixed" ? formatInr(Number(c.value) * 100) : c.value}{c.expires_at ? ` · until ${date(c.expires_at)}` : ""}</span>
              <span className="text-muted-foreground">{c.used_count}{c.total_limit ? ` / ${c.total_limit}` : ""} uses · {c.status}</span></li>)}</ul>
          ) : (
            <p className="text-sm text-muted-foreground">No coupons assigned to your affiliate account yet.</p>
          )}
        </SectionCard>
      </TabsContent>

      <TabsContent value="promokit" className="mt-0 grid gap-4">
        {data.code && <PromoKit code={data.code} />}
      </TabsContent>

      <TabsContent value="payouts" className="mt-0 grid gap-4">
        <PayoutRequest data={data} approved={t.approved} />
        <SectionCard title="Commissions">{data.commissions.length ? <ul className="grid min-w-0 gap-1 text-sm tabular-nums">{data.commissions.map((c) => <li key={c.id} className="flex min-w-0 items-baseline justify-between gap-2 border-t border-border py-1"><span className="min-w-0 flex-1 break-words">{date(c.created_at)} · {c.status}{c.status === "pending" && c.hold_until ? ` · expected approval ${date(c.hold_until)}` : ""}</span><span className="shrink-0">{formatInr(c.amount_paise)}</span></li>)}</ul>
          : <p className="text-sm text-muted-foreground">No commissions yet. They appear automatically when a business you referred pays.</p>}</SectionCard>
        {data.payouts.length > 0 && <SectionCard title="Payouts received"><ul className="grid min-w-0 gap-1 text-sm tabular-nums">{data.payouts.map((p) => <li key={p.id} className="flex min-w-0 items-baseline justify-between gap-2 border-t border-border py-1"><span className="min-w-0 flex-1 break-words">{p.paid_on} · {p.method.replace("_", " ")} · {p.reference}</span><span className="shrink-0">{formatInr(p.amount_paise)}</span></li>)}</ul></SectionCard>}
      </TabsContent>
    </Tabs>
  );
}

function ReferralQr({ link, code }: { link: string; code: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => { void QRCode.toDataURL(link, { margin: 1, width: 512, errorCorrectionLevel: "M" }).then(setSrc); }, [link]);
  if (!src) return null;
  return <div className="grid justify-items-center gap-1"><img src={src} alt="QR code for your referral link" width={128} height={128} className="rounded-md border border-border bg-white p-1" />
    <Button size="sm" variant="ghost" asChild><a href={src} download={`reviewgeniepro-${code}.png`}><Download />Download QR</a></Button></div>;
}

const PROMO_TARGETS = [
  { path: "/", label: "Homepage" },
  { path: "/register", label: "Direct Sign-up" },
  { path: "/pricing", label: "Pricing Plans" },
  { path: "/audit", label: "Free Presence Audit" },
  { path: "/partners", label: "Agency Partners" },
] as const;

function PromoKit({ code }: { code: string }) {
  const [path, setPath] = useState<string>("/audit");
  const [interactiveOrigin, setInteractiveOrigin] = useState("");
  const [qrOrigin, setQrOrigin] = useState("");
  useEffect(() => {
    setInteractiveOrigin(invitationOrigin());
    setQrOrigin(publicOrigin());
  }, []);
  const copyLink = interactiveOrigin ? affiliateLink(interactiveOrigin, code, path) : "";
  const qrLink = qrOrigin ? affiliateLink(qrOrigin, code, path) : "";

  const templates = [
    {
      channel: "WhatsApp",
      text: `Hi! Want more 5-star Google reviews effortlessly? Check your business's free Local Presence Score in 15 seconds (no login): ${copyLink}`,
    },
    {
      channel: "Email",
      text: `Subject: Quick way to boost your Google reviews & local ranking\n\nHello,\n\nI wanted to share ReviewGeniePro — it helps local businesses collect genuine Google reviews with a simple QR stand + AI writing helper, route private feedback cleanly, and reward repeat customers.\n\nTry the free page here:\n${copyLink}\n\nHappy to walk you through it anytime!`,
    },
    {
      channel: "LinkedIn",
      text: `Local business owners: happy customers rarely leave a Google review because typing takes too long.\n\nReviewGeniePro fixes that in 10 seconds with QR + AI-assisted review drafting and private feedback routing.\n\nCheck it out here: ${copyLink}`,
    },
  ];

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Deep-link & QR Generator"
        description="Send prospects directly to the highest-converting page with your referral code automatically attached."
      >
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2">
              {PROMO_TARGETS.map((t) => (
                <Button
                  key={t.path}
                  size="sm"
                  variant={path === t.path ? "default" : "outline"}
                  onClick={() => setPath(t.path)}
                >
                  {t.label}
                </Button>
              ))}
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="pk-link">Tracked link</Label>
              <div className="flex gap-2">
                <Input id="pk-link" readOnly value={copyLink} className="text-xs" />
                <Button
                  size="icon"
                  variant="glass"
                  aria-label="Copy tracked link"
                  disabled={!copyLink}
                  onClick={() => void navigator.clipboard.writeText(copyLink).then(() => toast.success("Tracked link copied"), () => toast.error("Could not copy tracked link"))}
                >
                  <Copy />
                </Button>
                <Button size="icon" variant="glass" aria-label="Open tracked link" disabled={!copyLink} asChild>
                  <a href={copyLink} target="_blank" rel="noreferrer"><ExternalLink /></a>
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Interactive links use your active host; printable QR codes always use the public domain ({qrOrigin || "live"}).
              </p>
            </div>
          </div>
          {qrLink && <ReferralQr link={qrLink} code={`${code}-${path.replace(/\W+/g, "") || "home"}`} />}
        </div>
      </SectionCard>
      <div className="grid gap-4 md:grid-cols-3">
        {templates.map((tpl) => (
          <SectionCard key={tpl.channel} title={`${tpl.channel} Pitch`}>
            <pre className="min-h-36 whitespace-pre-wrap rounded-xl border border-border bg-background p-3 font-sans text-xs text-muted-foreground">
              {tpl.text}
            </pre>
            <div className="mt-3 flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={!copyLink}
                onClick={() => void navigator.clipboard.writeText(tpl.text).then(() => toast.success(`${tpl.channel} pitch copied`), () => toast.error("Could not copy pitch"))}
              >
                <Copy className="size-3.5" /> Copy
              </Button>
              {tpl.channel === "WhatsApp" && copyLink && (
                <Button size="sm" variant="hero" asChild>
                  <a href={`https://wa.me/?text=${encodeURIComponent(tpl.text)}`} target="_blank" rel="noreferrer">
                    <Share2 className="size-3.5" /> Send
                  </a>
                </Button>
              )}
            </div>
          </SectionCard>
        ))}
      </div>
    </div>
  );
}

function PayoutRequest({ data, approved }: { data: Data; approved: number }) {
  const qc = useQueryClient(); const req = useServerFn(requestAffiliatePayout);
  const open = data.requests.some((r) => r.status === "requested");
  const check = canRequestPayout({ status: data.affiliate!.status, approvedUnpaidPaise: approved, minPayoutPaise: data.minPayoutPaise, hasOpenRequest: open });
  const [f, setF] = useState({ method: "upi" as "upi" | "bank_transfer", details: data.affiliate!.payout_note ?? "" });
  const m = useMutation({
    mutationFn: () => req({ data: f }),
    onSuccess: () => { toast.success("Payout requested"); return qc.invalidateQueries({ queryKey: ["my-affiliate"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return <SectionCard title="Request a payout" description={`Minimum payout ${formatInr(data.minPayoutPaise)}. Our team sends the money and records the reference here.`}>
    {check.ok ? <form className="grid gap-3 md:grid-cols-[auto_minmax(0,1fr)_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
      <div className="grid gap-1.5"><Label htmlFor="po-m">Method</Label><select id="po-m" className={sel} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as "upi" })}><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option></select></div>
      <div className="grid gap-1.5"><Label htmlFor="po-d">UPI ID or bank details</Label><Input id="po-d" required minLength={5} maxLength={500} value={f.details} onChange={(e) => setF({ ...f, details: e.target.value })} /></div>
      <Button type="submit" variant="hero" disabled={m.isPending}>Request {formatInr(approved)}</Button>
    </form> : <p className="text-sm text-muted-foreground">{check.reason}</p>}
    {data.requests.length > 0 && <ul className="mt-3 grid gap-1 text-sm">{data.requests.map((r) => <li key={r.id} className="flex flex-wrap justify-between gap-2 border-t border-border py-1"><span>{date(r.created_at)} · {r.method.replace("_", " ")} · {r.status === "requested" ? "waiting" : r.status}{r.admin_note ? ` — ${r.admin_note}` : ""}</span><span>{formatInr(r.amount_paise)}</span></li>)}</ul>}
  </SectionCard>;
}

type Range = "all" | "30" | "90" | "365";
function AffiliateMetrics({ data }: { data: Awaited<ReturnType<typeof myAffiliate>> }) {
  const [range, setRange] = useState<Range>("all");
  const since = range === "all" ? 0 : Date.now() - Number(range) * 86_400_000;
  const inRange = (d: string) => new Date(d).getTime() >= since;
  const biz = data.businesses.filter((b) => inRange(b.registered_at));
  const comm = data.commissions.filter((c) => inRange(c.created_at));
  const pays = (data.paymentEvents ?? []).filter((p) => inRange(p.date));
  const sum = (st: string) => comm.filter((c) => c.status === st).reduce((t, c) => t + Number(c.amount_paise), 0);
  // Definitions: sign-ups = accounts created from the link; businesses = business records credited to you; paying = at least one paid payment; cancelled = expired/inactive; revenue = net paid payments dated in period.
  const m = {
    signups: data.signups.filter(inRange).length,
    businesses: biz.length,
    trial: biz.filter((b) => !b.paying && b.status === "demo").length,
    paying: biz.filter((b) => b.paying && b.status === "active").length,
    cancelled: biz.filter((b) => b.status === "expired" || b.status === "inactive").length,
    revenue: pays.reduce((t, p) => t + Number(p.net_paise ?? 0), 0),
  };
  return <div className="grid gap-3">
    <div className="flex items-center gap-2 text-sm"><Label htmlFor="af-range">Period</Label>
      <select id="af-range" className="h-9 rounded-md border border-input bg-background px-2" value={range} onChange={(e) => setRange(e.target.value as Range)}>
        <option value="all">All time</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option>
      </select></div>
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      <Stat label="Link visits" value={range === "30" ? data.clicks30 : data.clicks} hint={range === "all" || range === "30" ? undefined : "All time (visits are counted in total and last 30 days only)"} />
      <Stat label="Owner sign-ups" value={m.signups} />
      <Stat label="Businesses created" value={m.businesses} />
      <Stat label="Active trials" value={m.trial} />
      <Stat label="Paying businesses" value={m.paying} />
      <Stat label="Cancelled" value={m.cancelled} />
      <Stat label="Subscription revenue" value={formatInr(m.revenue)} />
      <Stat label="Pending commission" value={formatInr(sum("pending"))} />
      <Stat label="Approved commission" value={formatInr(sum("approved"))} />
      <Stat label="Paid commission" value={formatInr(sum("paid"))} />
    </div>
  </div>;
}
