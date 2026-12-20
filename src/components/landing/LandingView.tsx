import { useRef, useState, type FormEvent } from "react";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import {
  CheckCircle2,
  Facebook,
  Instagram,
  Linkedin,
  Mail,
  MapPin,
  MessageCircle,
  Phone,
  Send,
  Twitter,
  Youtube,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ctaEvent, ctaHref, phoneDigits, type Cta } from "@/lib/growth-rules";
import { safeImage, youtubeEmbed, type Section } from "@/lib/landing";
import { getBusinessType } from "@/lib/business-types";
import { CategoryIcon } from "@/components/icons/CategoryIcon";
import { ItemIcon } from "@/components/icons/ItemIcon";
import { CustomLinksList } from "@/components/shared/CustomLinksList";
import type { CustomLinkRow } from "@/lib/custom-links";

export type LandingBusiness = {
  id: string;
  name: string;
  location: string;
  address: string;
  city: string;
  state: string;
  postal_code: string;
  business_type: string;
  custom_business_type_name: string;
  description: string;
  logo_url: string;
  phone: string;
  whatsapp: string;
  business_email: string;
  website: string;
  facebook: string;
  instagram: string;
  youtube: string;
  twitter: string;
  linkedin: string;
  maps_direction_link: string;
};

export type LeadInput = {
  name: string;
  phone: string;
  email: string;
  interest: string;
  message: string;
  preferredContact: "" | "call" | "whatsapp" | "email";
  preferredTime: string;
  answer: string;
  question: string;
  consent: true;
};

type Props = {
  business: LandingBusiness;
  page: { title: string; sections: Section[]; primary_cta: Cta; secondary_cta: Cta };
  customLinks?: readonly CustomLinkRow[];
  preview?: boolean;
  onTrack?: (event: ReturnType<typeof ctaEvent>) => void;
  onLead?: (v: LeadInput) => Promise<void>;
};

function CtaButton({
  cta,
  business,
  variant,
  onTrack,
  preview,
}: {
  cta: Cta;
  business: LandingBusiness;
  variant: "hero" | "glass";
  onTrack?: Props["onTrack"];
  preview?: boolean;
}) {
  const href = ctaHref(cta, business);
  if (!href || cta.kind === "none") return null;
  const external = href.startsWith("http");
  const Icon =
    cta.kind === "call"
      ? Phone
      : cta.kind === "whatsapp"
        ? MessageCircle
        : cta.kind === "directions"
          ? MapPin
          : Send;
  return (
    <Button asChild variant={variant} size="lg">
      <a
        href={preview && cta.kind !== "form" ? undefined : href}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        onClick={() => !preview && onTrack?.(ctaEvent(cta.kind))}
      >
        <Icon /> {cta.label || "Contact us"}
      </a>
    </Button>
  );
}

export function LandingView({ business, page, customLinks = [], preview, onTrack, onLead }: Props) {
  const t = getBusinessType(business.business_type);
  const visible = page.sections.filter((s) => s.visible);
  const address =
    [business.address, business.city, business.state, business.postal_code]
      .filter(Boolean)
      .join(", ") || business.location;
  const mapQuery = encodeURIComponent(`${business.name} ${address}`.trim());

  const ctas = (
    <div className="flex flex-wrap justify-center gap-3">
      <CtaButton
        cta={page.primary_cta}
        business={business}
        variant="hero"
        {...(onTrack ? { onTrack } : {})}
        {...(preview ? { preview } : {})}
      />
      <CtaButton
        cta={page.secondary_cta}
        business={business}
        variant="glass"
        {...(onTrack ? { onTrack } : {})}
        {...(preview ? { preview } : {})}
      />
    </div>
  );

  function render(s: Section) {
    const HeroHeading =
      visible.find((section) => section.type === "hero")?.id === s.id ? "h1" : "h2";
    const heading = s.title ? <h2 className="text-2xl font-bold md:text-3xl">{s.title}</h2> : null;
    const sub = s.subtitle ? <p className="mt-2 text-muted-foreground">{s.subtitle}</p> : null;
    const body = s.body ? (
      <p className="mt-3 whitespace-pre-line leading-relaxed">{s.body}</p>
    ) : null;
    switch (s.type) {
      case "announcement":
        return s.title ? (
          <div className="rounded-xl bg-brand px-4 py-2 text-center text-sm font-semibold text-primary-foreground">
            {s.title}
          </div>
        ) : null;
      case "hero":
        return (
          <div className="py-8 text-center md:py-14">
            <HeroHeading className="text-4xl font-extrabold leading-tight md:text-5xl">
              {s.title || business.name}
            </HeroHeading>
            {s.subtitle && (
              <p className="mx-auto mt-4 max-w-2xl text-lg text-muted-foreground">{s.subtitle}</p>
            )}
            {s.body && <p className="mx-auto mt-3 max-w-2xl">{s.body}</p>}
            <div className="mt-6">{ctas}</div>
          </div>
        );
      case "about":
        if (!s.body && !s.subtitle && !preview) return null;
        return (
          <div>
            {heading}
            {sub}
            {body}
          </div>
        );
      case "services":
      case "products":
      case "pricing":
        if (!s.items.length && !s.body && !preview) return null;
        return (
          <div>
            {heading}
            {sub}
            {body}
            {s.items.length > 0 && (
              <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {s.items.map((it, i) => (
                  <div key={i} className="glass rounded-2xl p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="flex min-w-0 items-center gap-2 font-semibold">
                        {s.type !== "pricing" && (
                          <ItemIcon name={it.title} className="size-4 text-primary" />
                        )}
                        <span className="min-w-0">{it.title}</span>
                      </h3>
                      {it.extra && (
                        <span className="shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-sm font-semibold text-primary">
                          {it.extra}
                        </span>
                      )}
                    </div>
                    {it.text && (
                      <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">
                        {it.text}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      case "offer":
        if (!s.body && !s.settings["code"] && !preview) return null;
        return (
          <div className="rounded-2xl border-2 border-dashed border-primary/60 p-6 text-center">
            {heading}
            {sub}
            {body}
            {s.settings["code"] && (
              <p className="mt-4 inline-block rounded-xl bg-primary/15 px-4 py-2 font-mono text-lg font-bold tracking-wider">
                {s.settings["code"]}
              </p>
            )}
            {s.settings["validity"] && (
              <p className="mt-3 text-sm">Valid until: {s.settings["validity"]}</p>
            )}
            {s.settings["terms"] && (
              <p className="mt-1 text-xs text-muted-foreground">{s.settings["terms"]}</p>
            )}
          </div>
        );
      case "gallery": {
        const imgs = s.items
          .map((it) => ({ src: safeImage(it.extra), alt: it.title }))
          .filter((x) => x.src);
        if (!imgs.length && !preview) return null;
        return (
          <div>
            {heading}
            {imgs.length ? (
              <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-3">
                {imgs.map((im, i) => (
                  <img
                    key={i}
                    src={im.src}
                    alt={im.alt || `${business.name} photo ${i + 1}`}
                    loading="lazy"
                    className="aspect-square w-full rounded-xl object-cover"
                  />
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">
                Upload images or add image links to show a gallery.
              </p>
            )}
          </div>
        );
      }
      case "video": {
        const src = youtubeEmbed(s.settings["url"] ?? "");
        if (!src)
          return preview ? (
            <p className="text-sm text-muted-foreground">Add a YouTube link to show a video.</p>
          ) : null;
        return (
          <div>
            {heading}
            <div className="mt-4 aspect-video overflow-hidden rounded-2xl">
              <iframe
                src={src}
                title={s.title || "Video"}
                className="size-full"
                allow="accelerometer; encrypted-media; picture-in-picture"
                allowFullScreen
                loading="lazy"
              />
            </div>
          </div>
        );
      }
      case "testimonials":
        if (!s.items.length && !preview) return null;
        return (
          <div>
            {heading}
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {s.items.map((it, i) => (
                <figure key={i} className="glass rounded-2xl p-4">
                  <blockquote className="text-sm">“{it.text}”</blockquote>
                  <figcaption className="mt-2 text-xs font-semibold">— {it.title}</figcaption>
                </figure>
              ))}
            </div>
          </div>
        );
      case "faq":
        if (!s.items.length && !preview) return null;
        return (
          <div>
            {heading}
            <Accordion type="single" collapsible className="mt-3">
              {s.items.map((it, i) => (
                <AccordionItem key={i} value={`q${i}`}>
                  <AccordionTrigger className="text-left">{it.title}</AccordionTrigger>
                  <AccordionContent className="whitespace-pre-line">{it.text}</AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        );
      case "team":
        if (!s.items.length && !preview) return null;
        return (
          <div>
            {heading}
            {sub}
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {s.items.map((it, i) => (
                <div key={i} className="glass rounded-2xl p-4">
                  <h3 className="font-semibold">{it.title}</h3>
                  {it.extra && <p className="text-sm text-primary">{it.extra}</p>}
                  {it.text && <p className="mt-1 text-sm text-muted-foreground">{it.text}</p>}
                </div>
              ))}
            </div>
          </div>
        );
      case "facilities":
        if (!s.items.length && !preview) return null;
        return (
          <div>
            {heading}
            <ul className="mt-3 flex flex-wrap gap-2">
              {s.items.map((it, i) => (
                <li key={i} className="rounded-full border border-border px-3 py-1 text-sm">
                  {it.title}
                </li>
              ))}
            </ul>
          </div>
        );
      case "contact":
        return (
          <div>
            {heading}
            {sub}
            {body}
            <div className="mt-4 grid gap-2 text-sm">
              {address && (
                <p className="flex items-start gap-2">
                  <MapPin className="mt-0.5 size-4 text-primary" /> {address}
                </p>
              )}
              {business.phone && phoneDigits(business.phone) && (
                <a
                  className="flex items-center gap-2 hover:underline"
                  href={preview ? undefined : `tel:+${phoneDigits(business.phone)}`}
                  onClick={() => !preview && onTrack?.("phone_click")}
                >
                  <Phone className="size-4 text-primary" /> {business.phone}
                </a>
              )}
              {business.business_email && (
                <a
                  className="flex items-center gap-2 hover:underline"
                  href={`mailto:${business.business_email}`}
                >
                  <Mail className="size-4 text-primary" /> {business.business_email}
                </a>
              )}
            </div>
            <div className="mt-4">{ctas}</div>
          </div>
        );
      case "map":
        return address || business.name ? (
          <div>
            {heading}
            <div className="mt-4 aspect-video overflow-hidden rounded-2xl border border-border">
              <iframe
                title={`Map of ${business.name}`}
                className="size-full"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                src={`https://www.google.com/maps?q=${mapQuery}&output=embed`}
              />
            </div>
          </div>
        ) : null;
      case "social": {
        const links = [
          { href: business.instagram, icon: Instagram, label: "Instagram" },
          { href: business.facebook, icon: Facebook, label: "Facebook" },
          { href: business.youtube, icon: Youtube, label: "YouTube" },
          { href: business.twitter, icon: Twitter, label: "X" },
          { href: business.linkedin, icon: Linkedin, label: "LinkedIn" },
        ].filter((l) => /^https:\/\//.test(l.href));
        if (!links.length) return null;
        return (
          <div className="text-center">
            {heading}
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {links.map((l) => (
                <Button key={l.label} asChild variant="glass" size="sm">
                  <a href={l.href} target="_blank" rel="noopener noreferrer">
                    <l.icon /> {l.label}
                  </a>
                </Button>
              ))}
            </div>
          </div>
        );
      }
      case "lead_form":
        return (
          <LeadForm section={s} {...(preview ? { preview } : {})} {...(onLead ? { onLead } : {})} />
        );
      default:
        return null;
    }
  }

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-4">
        {business.logo_url ? (
          <img
            src={business.logo_url}
            alt={`${business.name} logo`}
            loading="eager"
            fetchPriority="high"
            className="size-11 rounded-xl border border-border object-cover"
          />
        ) : (
          <div className="grid size-11 place-items-center rounded-xl bg-brand text-2xl">
            <CategoryIcon id={t.id} className="size-6 text-primary-foreground" />
          </div>
        )}
        <div className="min-w-0">
          <p className="truncate font-bold">{business.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {business.custom_business_type_name || t.label}
            {business.location ? ` · ${business.location}` : ""}
          </p>
        </div>
        <div className="ml-auto hidden sm:block">
          <CtaButton
            cta={page.primary_cta}
            business={business}
            variant="hero"
            {...(onTrack ? { onTrack } : {})}
            {...(preview ? { preview } : {})}
          />
        </div>
      </header>
      <main className="mx-auto grid max-w-5xl gap-12 px-4 pb-24">
        {visible.map((s) => {
          const node = render(s);
          return node ? (
            <section
              key={s.id}
              id={
                s.type === "lead_form"
                  ? visible.find((section) => section.type === "lead_form")?.id === s.id
                    ? "enquiry"
                    : `enquiry-${s.id}`
                  : undefined
              }
              className="animate-rise scroll-mt-6"
            >
              {node}
            </section>
          ) : null;
        })}
        {customLinks.length > 0 && (
          <section className="mx-auto w-full max-w-2xl">
            <CustomLinksList links={customLinks} heading="Useful Links" />
          </section>
        )}
      </main>
      {!preview && (
        <div className="px-4 pb-8">
          <PlatformSupportCta />
        </div>
      )}
      <footer className="border-t border-border py-6 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} {business.name} · Page by{" "}
        <a href="/" className="text-primary hover:underline">
          ReviewGeniePro
        </a>
      </footer>
    </div>
  );
}

function LeadForm({
  section,
  preview,
  onLead,
}: {
  section: Section;
  preview?: boolean;
  onLead?: (v: LeadInput) => Promise<void>;
}) {
  const fieldId = (key: string) => `lf-${section.id}-${key}`;
  const interests = (section.settings["interests"] ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const askTime = /^y/i.test(section.settings["askTime"] ?? "");
  const question = (section.settings["question"] ?? "").trim();
  const [f, setF] = useState({
    name: "",
    phone: "",
    email: "",
    interest: "",
    message: "",
    preferredContact: "" as LeadInput["preferredContact"],
    preferredTime: "",
    answer: "",
  });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const sent = useRef(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (preview || !onLead || busy || sent.current) return;
    if (!f.name.trim() || (!f.phone.trim() && !f.email.trim())) {
      toast.error("Please add your name and a phone number or email.");
      return;
    }
    if (!consent) {
      toast.error("Please agree to be contacted about your enquiry.");
      return;
    }
    setBusy(true);
    try {
      await onLead({ ...f, question, consent: true });
      sent.current = true;
      setDone(true);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't send your enquiry");
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="glass rounded-2xl p-8 text-center">
        <CheckCircle2 className="mx-auto size-10 text-success" />
        <h2 className="mt-3 text-xl font-semibold">Thank you! Your enquiry was sent.</h2>
        <p className="mt-1 text-sm text-muted-foreground">The business will contact you soon.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="glass mx-auto grid max-w-2xl gap-4 rounded-2xl p-6">
      <div>
        <h2 className="text-2xl font-bold">{section.title || "Send an enquiry"}</h2>
        {section.subtitle && <p className="text-sm text-muted-foreground">{section.subtitle}</p>}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={fieldId("name")}>Name</Label>
          <Input
            id={fieldId("name")}
            required
            maxLength={120}
            value={f.name}
            onChange={(e) => setF({ ...f, name: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={fieldId("phone")}>Phone</Label>
          <Input
            id={fieldId("phone")}
            type="tel"
            maxLength={20}
            value={f.phone}
            onChange={(e) => setF({ ...f, phone: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={fieldId("email")}>Email</Label>
          <Input
            id={fieldId("email")}
            type="email"
            maxLength={255}
            value={f.email}
            onChange={(e) => setF({ ...f, email: e.target.value })}
          />
        </div>
        {interests.length > 0 && (
          <div className="grid gap-1.5 sm:col-span-2">
            <span className="text-sm font-medium">Interested in</span>
            <div className="flex flex-wrap gap-2">
              {interests.map((x) => (
                <button
                  key={x}
                  type="button"
                  aria-pressed={f.interest === x}
                  onClick={() => setF({ ...f, interest: f.interest === x ? "" : x })}
                  className={`rounded-full border px-3 py-1.5 text-sm ${f.interest === x ? "border-primary bg-primary/15" : "border-border bg-secondary/40 text-muted-foreground"}`}
                >
                  {x}
                </button>
              ))}
            </div>
          </div>
        )}
        {askTime && (
          <div className="grid gap-1.5">
            <Label htmlFor={fieldId("time")}>Preferred date / time</Label>
            <Input
              id={fieldId("time")}
              maxLength={80}
              value={f.preferredTime}
              onChange={(e) => setF({ ...f, preferredTime: e.target.value })}
              placeholder="e.g. Saturday morning"
            />
          </div>
        )}
        <div className="grid gap-1.5">
          <span className="text-sm font-medium">Contact me by</span>
          <div className="flex gap-2">
            {(["call", "whatsapp", "email"] as const).map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={f.preferredContact === c}
                onClick={() => setF({ ...f, preferredContact: f.preferredContact === c ? "" : c })}
                className={`rounded-full border px-3 py-1.5 text-sm capitalize ${f.preferredContact === c ? "border-primary bg-primary/15" : "border-border bg-secondary/40 text-muted-foreground"}`}
              >
                {c === "whatsapp" ? "WhatsApp" : c}
              </button>
            ))}
          </div>
        </div>
        {question && (
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor={fieldId("question")}>{question}</Label>
            <Input
              id={fieldId("question")}
              maxLength={500}
              value={f.answer}
              onChange={(e) => setF({ ...f, answer: e.target.value })}
            />
          </div>
        )}
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={fieldId("message")}>Message (optional)</Label>
          <Textarea
            id={fieldId("message")}
            rows={3}
            maxLength={2000}
            value={f.message}
            onChange={(e) => setF({ ...f, message: e.target.value })}
          />
        </div>
      </div>
      <label className="flex items-start gap-3 text-sm">
        <Checkbox
          checked={consent}
          onCheckedChange={(v) => setConsent(v === true)}
          className="mt-0.5"
        />
        <span>I agree that this business may contact me about my enquiry.</span>
      </label>
      <Button type="submit" variant="hero" size="lg" disabled={busy || preview}>
        <Send /> {busy ? "Sending…" : section.settings["button"] || "Send enquiry"}
      </Button>
      {preview && (
        <p className="text-center text-xs text-muted-foreground">
          Preview — the form works on the published page.
        </p>
      )}
    </form>
  );
}
