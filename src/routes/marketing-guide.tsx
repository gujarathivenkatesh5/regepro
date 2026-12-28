import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  CheckSquare,
  Copy,
  GraduationCap,
  Handshake,
  Mail,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Share2,
  ShieldCheck,
  Sparkles,
  Square,
  Users,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { languageLabel } from "@/lib/language-script";
import { SiteFooter, SiteHeader, CallLink, WhatsAppLink } from "@/components/brand/BrandContact";
import {
  AUDIENCE_PLAYBOOKS,
  CHANNEL_COMPARISON,
  LAUNCH_CHECKLIST,
  MARKETING_FUNDAMENTALS,
  MARKETING_GUIDE_FAQS,
  MARKETING_GUIDE_STATS,
  MESSAGE_TEMPLATES,
  MESSAGING_CHANNELS,
  type AudienceId,
  type MessagingChannelId,
  type TemplateAudience,
  type TemplateChannel,
} from "@/lib/marketing-playbook";
import { brandSocialImageMeta, breadcrumbLd, canonical, faqLd, jsonLdScript } from "@/lib/seo";

const TITLE = "Email, SMS & WhatsApp Marketing Guide — Businesses, Agencies, Affiliates & Students | ReviewGeniePro";
const DESC =
  "Complete beginner-to-pro public playbook covering Email, SMS (TRAI DLT), and WhatsApp marketing, plus step-by-step guides and templates for businesses, agencies, affiliates, student ambassadors, and marketing teams.";

export const Route = createFileRoute("/marketing-guide")({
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
    links: [canonical("/marketing-guide")],
    scripts: [
      jsonLdScript(
        breadcrumbLd([
          { name: "Home", path: "/" },
          { name: "Marketing Guide", path: "/marketing-guide" },
        ]),
      ),
      jsonLdScript(faqLd(MARKETING_GUIDE_FAQS)),
    ],
  }),
  component: MarketingGuidePage,
});

const CHANNEL_ICON = {
  email: Mail,
  sms: MessageSquare,
  whatsapp: MessageCircle,
} as const;

const AUDIENCE_ICON = {
  businesses: Building2,
  agencies: Handshake,
  affiliates: Share2,
  student_ambassadors: GraduationCap,
  marketers: Megaphone,
} as const;

const CHECKLIST_GROUPS = ["Compliance", "Email", "SMS", "WhatsApp", "Tracking & Launch"] as const;

function MarketingGuidePage() {
  const [channelId, setChannelId] = useState<MessagingChannelId>("whatsapp");
  const [audienceId, setAudienceId] = useState<AudienceId>("businesses");
  const [tplChannel, setTplChannel] = useState<"all" | TemplateChannel>("all");
  const [tplAudience, setTplAudience] = useState<"all" | TemplateAudience>("all");
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});

  const activeChannel = MESSAGING_CHANNELS.find((c) => c.id === channelId) ?? MESSAGING_CHANNELS[0]!;
  const activeAudience = AUDIENCE_PLAYBOOKS.find((a) => a.id === audienceId) ?? AUDIENCE_PLAYBOOKS[0]!;

  const filteredTemplates = useMemo(
    () =>
      MESSAGE_TEMPLATES.filter(
        (t) =>
          (tplChannel === "all" || t.channel === tplChannel) &&
          (tplAudience === "all" || t.audience === tplAudience),
      ),
    [tplChannel, tplAudience],
  );

  const completedCount = LAUNCH_CHECKLIST.filter((c) => checkedIds[c.id]).length;

  function toggleCheck(id: string) {
    setCheckedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  function copyTemplate(title: string, text: string) {
    if (typeof navigator === "undefined" || !navigator.clipboard) {
      toast.error("Copy is unavailable in this browser");
      return;
    }
    void navigator.clipboard
      .writeText(text)
      .then(() => toast.success(`Copied: ${title}`))
      .catch(() => toast.error("Could not copy template"));
  }

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 pb-20">
        {/* Hero */}
        <section className="py-12 md:py-16">
          <Badge variant="secondary" className="mb-3">
            <BookOpen className="mr-1.5 size-3.5 text-primary" /> Public Knowledge &amp; Marketing Handbook
          </Badge>
          <h1 className="max-w-4xl text-4xl font-extrabold tracking-tight sm:text-5xl">
            Email, SMS &amp; WhatsApp Marketing — Explained From Basics to Full Depth
          </h1>
          <p className="mt-4 max-w-3xl text-lg text-muted-foreground">
            Practical, plain-language marketing knowledge built for everyone: local &amp; multi-branch businesses,
            white-label agencies, affiliates, student ambassadors, and marketing teams. Honest notes on what works
            out of the box, what needs third-party setup (SMTP, DLT, Meta API), and what is still planned.
          </p>

          <div className="mt-6 flex flex-wrap gap-2">
            {[
              { href: "#channels", label: "Email / SMS / WhatsApp" },
              { href: "#comparison", label: "Comparison table" },
              { href: "#audiences", label: "Audience playbooks" },
              { href: "#templates", label: "Copy-ready templates" },
              { href: "#fundamentals", label: "Basics to depth" },
              { href: "#checklist", label: "Launch checklist" },
              { href: "#faq", label: "FAQ" },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="rounded-full border border-border bg-card px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition hover:border-primary/50 hover:text-foreground"
              >
                {item.label}
              </a>
            ))}
          </div>

          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {MARKETING_GUIDE_STATS.map((s) => (
              <div key={s.label} className="glass rounded-2xl p-4">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">{s.label}</p>
                <p className="mt-1 text-base font-bold">{s.value}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Channel Deep Dives */}
        <section id="channels" className="scroll-mt-20 py-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">Part 1 · Channels</p>
              <h2 className="mt-1 text-3xl font-bold">Email, SMS &amp; WhatsApp In Depth</h2>
            </div>
            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Messaging channels">
              {MESSAGING_CHANNELS.map((c) => {
                const Icon = CHANNEL_ICON[c.id];
                const active = c.id === channelId;
                return (
                  <Button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    variant={active ? "hero" : "outline"}
                    size="sm"
                    onClick={() => setChannelId(c.id)}
                  >
                    <Icon className="size-4" />
                    {c.id === "whatsapp" ? "WhatsApp" : c.id === "sms" ? "SMS" : "Email"}
                  </Button>
                );
              })}
            </div>
          </div>

          <article className="glass mt-5 grid gap-6 rounded-3xl p-6 md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-5">
              <div className="max-w-3xl">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-2xl font-bold">{activeChannel.name}</h3>
                  <Badge variant={activeChannel.statusTone === "live" ? "default" : "secondary"}>
                    {activeChannel.statusLabel}
                  </Badge>
                </div>
                <p className="mt-2 text-muted-foreground">{activeChannel.tagline}</p>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-3">
              <div className="rounded-2xl border border-border bg-card p-5">
                <h4 className="flex items-center gap-2 font-semibold">
                  <Sparkles className="size-4 text-primary" /> Basics (Start Here)
                </h4>
                <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                  {activeChannel.basics.map((p) => (
                    <li key={p} className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-2xl border border-border bg-card p-5">
                <h4 className="flex items-center gap-2 font-semibold">
                  <ShieldCheck className="size-4 text-success" /> Built Into ReviewGeniePro Today
                </h4>
                <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                  {activeChannel.builtInToday.map((p) => (
                    <li key={p} className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-2xl border border-border bg-card p-5">
                <h4 className="flex items-center gap-2 font-semibold">
                  <BookOpen className="size-4 text-primary" /> Setup &amp; Provider Requirements
                </h4>
                <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                  {activeChannel.providerSetup.map((p) => (
                    <li key={p} className="flex gap-2">
                      <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      <span>{p}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {activeChannel.inDepthTopics.map((topic) => (
                <div key={topic.heading} className="rounded-2xl border border-border bg-background/60 p-5">
                  <h4 className="font-semibold">{topic.heading}</h4>
                  <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
                    {topic.points.map((pt) => (
                      <li key={pt}>{pt}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <div className="rounded-2xl border border-success/30 bg-success/5 p-5">
                <h4 className="font-semibold text-success">Best used for</h4>
                <ul className="mt-2.5 space-y-1.5 text-sm text-muted-foreground">
                  {activeChannel.bestFor.map((b) => (
                    <li key={b} className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
                <h4 className="font-semibold text-destructive">Avoid these mistakes</h4>
                <ul className="mt-2.5 space-y-1.5 text-sm text-muted-foreground">
                  {activeChannel.avoid.map((a) => (
                    <li key={a} className="flex gap-2">
                      <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                      <span>{a}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-border bg-card p-5">
                <h4 className="font-semibold">Key metrics to watch</h4>
                <dl className="mt-2.5 space-y-2 text-sm">
                  {activeChannel.keyMetrics.map((m) => (
                    <div key={m.metric}>
                      <dt className="font-medium text-foreground">{m.metric}</dt>
                      <dd className="text-xs text-muted-foreground">{m.meaning}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </div>
          </article>
        </section>

        {/* Channel Comparison Table */}
        <section id="comparison" className="scroll-mt-20 py-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Part 2 · Side-by-side</p>
          <h2 className="mt-1 text-3xl font-bold">Email vs SMS vs WhatsApp Comparison</h2>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
            Use all three together rather than forcing one channel to do everything.
          </p>
          <div className="glass mt-5 overflow-x-auto rounded-2xl">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="p-4 font-semibold">Factor</th>
                  <th className="p-4 font-semibold">Email</th>
                  <th className="p-4 font-semibold">SMS</th>
                  <th className="p-4 font-semibold">WhatsApp</th>
                </tr>
              </thead>
              <tbody>
                {CHANNEL_COMPARISON.map((row) => (
                  <tr key={row.factor} className="border-b border-border/60 last:border-b-0">
                    <td className="p-4 font-medium">{row.factor}</td>
                    <td className="p-4 text-muted-foreground">{row.email}</td>
                    <td className="p-4 text-muted-foreground">{row.sms}</td>
                    <td className="p-4 text-muted-foreground">{row.whatsapp}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Audience Playbooks */}
        <section id="audiences" className="scroll-mt-20 py-10">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">Part 3 · Audience Playbooks</p>
            <h2 className="mt-1 text-3xl font-bold">
              Step-by-Step Guides for Businesses, Agencies, Affiliates, Students &amp; Marketers
            </h2>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              Select your role below for a rough quick-start plan, exact channel mix, detailed workflows, and fair
              do&apos;s and don&apos;ts.
            </p>
          </div>

          <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="Audience playbooks">
            {AUDIENCE_PLAYBOOKS.map((a) => {
              const Icon = AUDIENCE_ICON[a.id];
              const active = a.id === audienceId;
              return (
                <Button
                  key={a.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  variant={active ? "hero" : "outline"}
                  size="sm"
                  onClick={() => setAudienceId(a.id)}
                >
                  <Icon className="size-4" />
                  {a.label}
                </Button>
              );
            })}
          </div>

          <article className="glass mt-5 grid gap-6 rounded-3xl p-6 md:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
              <div className="max-w-3xl">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-2xl font-bold">{activeAudience.label}</h3>
                  <Badge variant={activeAudience.statusTone === "live" ? "default" : "secondary"}>
                    {activeAudience.badge}
                  </Badge>
                </div>
                <p className="mt-2 text-lg font-medium text-foreground">{activeAudience.headline}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  <strong className="text-foreground">Who this is for:</strong> {activeAudience.whoIsThisFor}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="hero" size="sm">
                  <Link to={activeAudience.primaryCta.to}>{activeAudience.primaryCta.label}</Link>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link to={activeAudience.secondaryCta.to}>{activeAudience.secondaryCta.label}</Link>
                </Button>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-2">
              <div className="rounded-2xl border border-border bg-card p-5">
                <h4 className="font-semibold">Rough Quick-Start (First 5 Steps)</h4>
                <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
                  {activeAudience.roughQuickStart.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
              <div className="rounded-2xl border border-border bg-card p-5">
                <h4 className="font-semibold">Recommended Channel Mix</h4>
                <div className="mt-3 space-y-3 text-sm">
                  {activeAudience.channelMix.map((cm) => (
                    <div key={cm.channel} className="rounded-xl border border-border/70 bg-background/60 p-3">
                      <p className="font-semibold text-foreground">{cm.channel}</p>
                      <p className="mt-0.5 text-muted-foreground">{cm.whenToUse}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              {activeAudience.inDepthWorkflows.map((wf) => (
                <div key={wf.heading} className="rounded-2xl border border-border bg-background/60 p-5">
                  <h4 className="font-semibold">{wf.heading}</h4>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{wf.body}</p>
                </div>
              ))}
            </div>

            {activeAudience.industryNotes && (
              <div className="rounded-2xl border border-border bg-card p-5">
                <h4 className="flex items-center gap-2 font-semibold">
                  <Users className="size-4 text-primary" /> Industry-by-Industry Messaging Focus
                </h4>
                <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {activeAudience.industryNotes.map((note) => (
                    <div key={note.group} className="rounded-xl border border-border/70 bg-background/60 p-3.5 text-sm">
                      <p className="font-semibold">{note.group}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{note.focus}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-success/30 bg-success/5 p-5">
                <h4 className="font-semibold text-success">Do</h4>
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {activeAudience.dos.map((d) => (
                    <li key={d} className="flex gap-2">
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
                <h4 className="font-semibold text-destructive">Don&apos;t</h4>
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {activeAudience.donts.map((d) => (
                    <li key={d} className="flex gap-2">
                      <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </article>
        </section>

        {/* Copy-Ready Message Templates */}
        <section id="templates" className="scroll-mt-20 py-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">Part 4 · Scripts &amp; Templates</p>
              <h2 className="mt-1 text-3xl font-bold">Ready-to-Copy Message Templates</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Replace placeholders like <code className="rounded bg-muted px-1">[Business Name]</code> before sending.
                Every template follows neutral, consent-first rules.
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-2">
            {(["all", "whatsapp", "sms", "email"] as const).map((ch) => (
              <Button
                key={ch}
                type="button"
                size="sm"
                variant={tplChannel === ch ? "default" : "outline"}
                onClick={() => setTplChannel(ch)}
              >
                {ch === "all" ? "All channels" : ch === "whatsapp" ? "WhatsApp" : ch === "sms" ? "SMS" : "Email"}
              </Button>
            ))}
            <span className="mx-1 hidden self-center text-muted-foreground sm:inline">|</span>
            {(["all", "customers", "agencies", "affiliates", "ambassadors", "events"] as const).map((aud) => (
              <Button
                key={aud}
                type="button"
                size="sm"
                variant={tplAudience === aud ? "secondary" : "ghost"}
                onClick={() => setTplAudience(aud)}
              >
                {aud === "all"
                  ? "All audiences"
                  : aud === "ambassadors"
                    ? "Student Ambassadors"
                    : aud.charAt(0).toUpperCase() + aud.slice(1)}
              </Button>
            ))}
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {filteredTemplates.map((t) => {
              const Icon = CHANNEL_ICON[t.channel];
              const fullCopy = t.subject ? `Subject: ${t.subject}\n\n${t.body}` : t.body;
              return (
                <article key={t.id} className="glass flex flex-col justify-between gap-3 rounded-2xl p-5">
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-semibold">{t.title}</h3>
                      <div className="flex flex-wrap gap-1.5">
                        <Badge variant="outline" className="gap-1">
                          <Icon className="size-3" /> {t.channel.toUpperCase()}
                        </Badge>
                        <Badge variant="secondary">{languageLabel(t.language)}</Badge>
                      </div>
                    </div>
                    {t.subject && (
                      <p className="mt-2 text-xs font-medium text-foreground">Subject: {t.subject}</p>
                    )}
                    <pre className="mt-2 whitespace-pre-wrap rounded-xl border border-border bg-background p-3 font-sans text-xs leading-relaxed text-muted-foreground">
                      {t.body}
                    </pre>
                    <p className="mt-2 text-xs text-muted-foreground">{t.note}</p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="w-fit"
                    onClick={() => copyTemplate(t.title, fullCopy)}
                  >
                    <Copy className="size-3.5" /> Copy template
                  </Button>
                </article>
              );
            })}
            {filteredTemplates.length === 0 && (
              <div className="glass col-span-full rounded-2xl p-6 text-center text-sm text-muted-foreground">
                No templates match that filter yet. Switch back to &ldquo;All channels&rdquo; or &ldquo;All audiences&rdquo;.
              </div>
            )}
          </div>
        </section>

        {/* Fundamentals */}
        <section id="fundamentals" className="scroll-mt-20 py-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Part 5 · Fundamentals</p>
          <h2 className="mt-1 text-3xl font-bold">From Rough Basics to Pro Execution</h2>
          <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {MARKETING_FUNDAMENTALS.map((f) => (
              <article key={f.id} className="glass rounded-2xl p-5">
                <Badge variant="secondary" className="mb-2 text-[11px]">
                  {f.level}
                </Badge>
                <h3 className="text-lg font-semibold">{f.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{f.summary}</p>
                <ul className="mt-3 list-disc space-y-1.5 pl-4 text-xs text-muted-foreground">
                  {f.points.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        {/* Interactive Launch Checklist */}
        <section id="checklist" className="scroll-mt-20 py-10">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">Part 6 · Pre-Launch</p>
              <h2 className="mt-1 text-3xl font-bold">Interactive Marketing Launch Checklist</h2>
            </div>
            <Badge variant="outline" className="text-xs tabular-nums">
              {completedCount} / {LAUNCH_CHECKLIST.length} checked
            </Badge>
          </div>
          <div className="glass mt-5 grid gap-4 rounded-3xl p-6 md:grid-cols-2">
            {CHECKLIST_GROUPS.map((group) => (
              <div key={group} className="rounded-2xl border border-border bg-card p-4">
                <h3 className="text-sm font-semibold">{group}</h3>
                <div className="mt-2.5 space-y-2">
                  {LAUNCH_CHECKLIST.filter((item) => item.group === group).map((item) => {
                    const checked = Boolean(checkedIds[item.id]);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleCheck(item.id)}
                        className="flex w-full items-start gap-2.5 rounded-lg p-1.5 text-left text-sm transition hover:bg-muted/60"
                        aria-pressed={checked}
                      >
                        {checked ? (
                          <CheckSquare className="mt-0.5 size-4 shrink-0 text-success" />
                        ) : (
                          <Square className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        )}
                        <span className={checked ? "text-muted-foreground line-through" : "text-foreground"}>
                          {item.text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-20 py-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">Part 7 · Questions &amp; Answers</p>
          <h2 className="mt-1 text-3xl font-bold">Frequently Asked Questions</h2>
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {MARKETING_GUIDE_FAQS.map((f) => (
              <article key={f.q} className="glass rounded-2xl p-5">
                <h3 className="font-semibold">{f.q}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="glass mt-8 flex flex-col items-start justify-between gap-6 rounded-3xl p-8 md:flex-row md:items-center">
          <div>
            <h2 className="text-2xl font-bold sm:text-3xl">Ready to put this guide into action?</h2>
            <p className="mt-2 max-w-xl text-sm text-muted-foreground">
              Start as a business owner, launch a white-label agency, or refer local businesses as an affiliate or
              campus ambassador.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button asChild variant="hero">
              <Link to="/register">Start 7-day free trial</Link>
            </Button>
            <Button asChild variant="glass">
              <Link to="/partners">Agency Partners</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/affiliate-program">Affiliate &amp; Students</Link>
            </Button>
            <WhatsAppLink variant="glass">
              <MessageCircle /> WhatsApp
            </WhatsAppLink>
            <CallLink variant="outline" />
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
