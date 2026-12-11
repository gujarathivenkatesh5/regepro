import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { CheckCircle2, Clock, MapPin, MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CallLink, WhatsAppLink } from "@/components/brand/BrandContact";
import { useSite } from "@/components/marketing/SiteLang";
import { relatedItems, type CatalogItem } from "@/lib/catalog";
import { BLOG_POSTS } from "@/lib/blog";

export function Crumbs({ trail }: { trail: { name: string; to?: ReactNode }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="pt-6 text-sm text-muted-foreground">
      {trail.map((t, i) => (
        <span key={i}>{i > 0 && " / "}{t.to ?? <span className="text-foreground">{t.name}</span>}</span>
      ))}
    </nav>
  );
}

export function StatusBadge({ item }: { item: CatalogItem }) {
  const { t } = useSite();
  return item.status === "live"
    ? <span className="rounded-full bg-success/15 px-2.5 py-0.5 text-xs font-semibold text-success">{t("available_now")}</span>
    : <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground"><Clock className="size-3" /> {t("coming_soon")}</span>;
}

/** `item` is the English catalogue entry; `place` is already in the page language. */
export function ProductDetail({ item: source, place, languages, note }: { item: CatalogItem; place?: string; languages?: string[]; note?: string }) {
  const site = useSite();
  const { t } = site;
  const item = site.item(source);
  const related = relatedItems(source).map(site.item);
  const posts = site.lang === "en" ? BLOG_POSTS.filter((p) => p.related.includes(item.slug)).slice(0, 3) : [];
  return (
    <>
      <section className="py-10">
        <StatusBadge item={item} />
        <h1 className="mt-3 max-w-3xl text-4xl font-extrabold sm:text-5xl">{place ? t("name_in_place", { name: item.name, place }) : item.name}</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{item.tagline}. {item.description}</p>
        {note && <p className="mt-4 flex max-w-2xl items-start gap-2 text-sm text-muted-foreground"><MapPin className="mt-0.5 size-4 shrink-0 text-primary" /> {note}</p>}
        <div className="mt-6 flex flex-wrap gap-3">
          {item.status === "live"
            ? <Button asChild variant="hero" size="lg"><Link to="/register">{t("start_trial")}</Link></Button>
            : <Button asChild variant="hero" size="lg"><Link to="/contact">{t("notify_me")}</Link></Button>}
          <Button asChild variant="glass" size="lg"><CallLink><Phone /> {t("call_team")}</CallLink></Button>
          <Button asChild variant="outline" size="lg"><WhatsAppLink><MessageCircle /> {t("whatsapp")}</WhatsAppLink></Button>
        </div>
      </section>

      <section className="grid gap-6 md:grid-cols-3">
        <div className="glass rounded-2xl p-6">
          <h2 className="text-xl font-semibold">{t("features")}</h2>
          <ul className="mt-4 grid gap-2 text-sm">{item.features.map((f) => <li key={f} className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" /> {f}</li>)}</ul>
        </div>
        <div className="glass rounded-2xl p-6">
          <h2 className="text-xl font-semibold">{place ? t("benefits_for", { place }) : t("benefits")}</h2>
          <ul className="mt-4 grid gap-2 text-sm">{item.benefits.map((f) => <li key={f} className="flex items-start gap-2"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" /> {f}</li>)}</ul>
        </div>
        <div className="glass rounded-2xl p-6">
          <h2 className="text-xl font-semibold">{t("how_it_works")}</h2>
          <ol className="mt-4 grid gap-2 text-sm">{item.howItWorks.map((f, i) => <li key={f} className="flex items-start gap-2"><span className="grid size-5 shrink-0 place-items-center rounded-full bg-primary text-xs text-primary-foreground">{i + 1}</span> {f}</li>)}</ol>
        </div>
      </section>

      {languages && languages.length > 0 && item.slug === "ai-review-writer" && (
        <p className="mt-6 text-sm text-muted-foreground">{t("drafts_in_place", { place: place ?? site.place("India"), languages: site.languageNames(languages) })}</p>
      )}

      <section className="mt-12">
        <h2 className="text-2xl font-bold">{t("questions")}</h2>
        <div className="mt-4 grid gap-3">
          {item.faqs.map((f) => (
            <details key={f.q} className="glass rounded-2xl p-5">
              <summary className="cursor-pointer list-none font-semibold">{f.q}</summary>
              <p className="mt-3 text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {related.length > 0 && (
        <section className="mt-12">
          <h2 className="text-xl font-semibold">{t("related")}</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {related.map((r) => <a key={r.slug} href={site.href(`/products/${r.slug}`)} className="rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">{r.name}</a>)}
            <a href={site.href("/products")} className="rounded-full border border-border px-3 py-1.5 text-sm text-primary">{t("all_products")}</a>
          </div>
        </section>
      )}
      {posts.length > 0 && (
        <section className="mt-8">
          <h2 className="text-xl font-semibold">Guides</h2>
          <ul className="mt-3 grid gap-2">{posts.map((p) => <li key={p.slug}><Link to="/blog/$slug" params={{ slug: p.slug }} className="text-primary hover:underline">{p.title}</Link></li>)}</ul>
        </section>
      )}
    </>
  );
}
