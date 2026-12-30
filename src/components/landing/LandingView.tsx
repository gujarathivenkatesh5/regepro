import { Link } from "@tanstack/react-router";
import { DynamicEnquiryForm } from "@/components/landing/DynamicEnquiryForm";
import type { MappedLeadPayload } from "@/lib/enquiry-fields";
import { PlatformSupportCta } from "@/components/brand/BrandContact";
import {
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
import { Button } from "@/components/ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ctaEvent, ctaHref, phoneDigits, type Cta } from "@/lib/growth-rules";
import { safeExternalLink, safeImage, youtubeEmbed, type Section } from "@/lib/landing";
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
  country?: string | null;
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

export type LeadInput = MappedLeadPayload;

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
    <Button asChild variant={variant} size="lg" className="h-auto min-h-10 max-w-full whitespace-normal py-2 text-center">
      <a
        href={preview && cta.kind !== "form" ? undefined : href}
        target={external ? "_blank" : undefined}
        rel={external ? "noopener noreferrer" : undefined}
        onClick={() => !preview && onTrack?.(ctaEvent(cta.kind))}
      >
        <Icon className="shrink-0" /> {cta.label || "Contact us"}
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
      case "announcement": {
        if (!s.title) return null;
        const tone = s.settings["tone"] ?? "brand";
        const toneClass =
          tone === "success"
            ? "bg-success text-success-foreground"
            : tone === "warning"
              ? "bg-warning text-warning-foreground"
              : tone === "muted"
                ? "bg-muted text-foreground border border-border"
                : "bg-brand text-primary-foreground";
        const href = safeExternalLink(s.settings["linkUrl"] ?? "");
        const bar = (
          <div className={`rounded-xl px-4 py-2 text-center text-sm font-semibold ${toneClass}`}>
            {s.title}
          </div>
        );
        return href && !preview ? (
          <a
            href={href}
            target={href.startsWith("http") ? "_blank" : undefined}
            rel={href.startsWith("http") ? "noopener noreferrer" : undefined}
            className="block transition-opacity hover:opacity-90"
          >
            {bar}
          </a>
        ) : (
          bar
        );
      }
      case "hero": {
        const bg = safeImage(s.settings["bgImage"] ?? "");
        const left = s.settings["align"] === "left";
        const overlay = s.settings["overlay"] ?? "soft";
        const badge = (s.settings["badge"] ?? "").trim();
        return (
          <div
            className={`relative overflow-hidden rounded-3xl px-5 py-10 md:px-10 md:py-16 ${
              left ? "text-left" : "text-center"
            } ${bg ? "text-white" : ""}`}
            style={
              bg
                ? {
                    backgroundImage: `url("${bg}")`,
                    backgroundSize: "cover",
                    backgroundPosition: "center",
                  }
                : undefined
            }
          >
            {bg && (
              <div
                aria-hidden
                className={`absolute inset-0 ${overlay === "strong" ? "bg-black/65" : overlay === "none" ? "bg-black/30" : "bg-black/45"}`}
              />
            )}
            <div className={`relative z-10 ${left ? "max-w-2xl" : "mx-auto max-w-3xl"}`}>
              {badge && (
                <span
                  className={`mb-4 inline-flex items-center rounded-full px-3.5 py-1 text-xs font-semibold ${
                    bg
                      ? "bg-white/20 text-white backdrop-blur-sm"
                      : "bg-primary/12 text-primary ring-1 ring-primary/20"
                  }`}
                >
                  {badge}
                </span>
              )}
              <HeroHeading className="text-4xl font-extrabold leading-tight md:text-5xl">
                {s.title || business.name}
              </HeroHeading>
              {s.subtitle && (
                <p
                  className={`mt-4 max-w-2xl text-lg ${left ? "" : "mx-auto"} ${
                    bg ? "text-white/90" : "text-muted-foreground"
                  }`}
                >
                  {s.subtitle}
                </p>
              )}
              {s.body && (
                <p className={`mt-3 max-w-2xl whitespace-pre-line ${left ? "" : "mx-auto"}`}>
                  {s.body}
                </p>
              )}
              <div className={`mt-6 ${left ? "flex flex-wrap justify-start gap-3" : ""}`}>
                {left ? (
                  <>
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
                  </>
                ) : (
                  ctas
                )}
              </div>
            </div>
          </div>
        );
      }
      case "stats":
        if (!s.items.length && !preview) return null;
        return (
          <div>
            {heading}
            {sub}
            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              {s.items.map((it, i) => (
                <div
                  key={i}
                  className="glass rounded-2xl p-4 text-center"
                >
                  <p className="font-display text-2xl font-bold tracking-tight text-primary sm:text-3xl">
                    {it.extra || "—"}
                  </p>
                  <p className="mt-1 text-xs font-medium text-muted-foreground">{it.title}</p>
                </div>
              ))}
            </div>
          </div>
        );
      case "banner_cta": {
        const customUrl = safeExternalLink(s.settings["buttonUrl"] ?? "");
        const customLabel = (s.settings["buttonLabel"] ?? "").trim();
        return (
          <div className="rounded-3xl bg-brand px-6 py-10 text-center text-primary-foreground shadow-sm md:px-10">
            {s.title && <h2 className="text-2xl font-bold md:text-3xl">{s.title}</h2>}
            {s.subtitle && <p className="mx-auto mt-2 max-w-2xl opacity-90">{s.subtitle}</p>}
            {s.body && <p className="mx-auto mt-2 max-w-2xl whitespace-pre-line opacity-90">{s.body}</p>}
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {customLabel && customUrl ? (
                <Button asChild size="lg" variant="secondary">
                  <a
                    href={preview && !customUrl.startsWith("#") ? undefined : customUrl}
                    target={customUrl.startsWith("http") ? "_blank" : undefined}
                    rel={customUrl.startsWith("http") ? "noopener noreferrer" : undefined}
                  >
                    <Send /> {customLabel}
                  </a>
                </Button>
              ) : (
                ctas
              )}
            </div>
          </div>
        );
      }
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
                    <div className="flex flex-wrap items-start justify-between gap-2">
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
        if (!s.body && !s.settings["code"] && !s.settings["discount"] && !preview) return null;
        return (
          <div className="rounded-2xl border-2 border-dashed border-primary/60 p-6 text-center">
            {s.settings["discount"] && (
              <span className="mb-3 inline-block rounded-full bg-primary px-3.5 py-1 text-xs font-bold uppercase tracking-wider text-primary-foreground">
                {s.settings["discount"]}
              </span>
            )}
            {heading}
            {sub}
            {body}
            {s.settings["code"] && (
              <p className="mt-4 inline-block max-w-full break-all rounded-xl bg-primary/15 px-4 py-2 font-mono text-lg font-bold tracking-wider">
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
              {business.phone && phoneDigits(business.phone, business.country) && (
                <a
                  className="flex items-center gap-2 hover:underline"
                  href={preview ? undefined : `tel:+${phoneDigits(business.phone, business.country)}`}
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
          <DynamicEnquiryForm
            section={s}
            whatsapp={business.whatsapp || business.phone}
            country={business.country}
            businessName={business.name}
            {...(preview ? { preview } : {})}
            {...(onLead ? { onLead } : {})}
          />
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
            className="size-11 rounded-xl border border-border bg-card object-contain p-0.5"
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
          if (!node) return null;
          const bgStyle = s.settings["bgStyle"] ?? "default";
          const spacing = s.settings["spacing"] ?? "normal";
          const align = s.settings["align"] ?? "inherit";
          const wrapClass = [
            "animate-rise scroll-mt-6",
            bgStyle === "muted"
              ? "rounded-3xl bg-muted/40 p-5 md:p-8"
              : bgStyle === "card"
                ? "rounded-3xl border border-border bg-card p-5 shadow-sm md:p-8"
                : bgStyle === "primary"
                  ? "rounded-3xl border border-primary/20 bg-primary/5 p-5 md:p-8"
                  : "",
            spacing === "compact" ? "py-2" : spacing === "spacious" ? "py-6 md:py-10" : "",
            align === "center" ? "text-center" : align === "left" ? "text-left" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <section
              key={s.id}
              id={
                s.type === "lead_form"
                  ? visible.find((section) => section.type === "lead_form")?.id === s.id
                    ? "enquiry"
                    : `enquiry-${s.id}`
                  : undefined
              }
              className={wrapClass}
            >
              {node}
            </section>
          );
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
      <footer className="border-t border-border px-4 py-6 text-center text-xs text-muted-foreground">
        © {new Date().getFullYear()} {business.name} · Page by{" "}
        <Link to="/" className="text-primary hover:underline">
          ReviewGeniePro
        </Link>
      </footer>
    </div>
  );
}
