import { MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { Crumbs, ProductDetail } from "@/components/marketing/ProductDetail";
import { EN_SITE, LanguageSwitcher, useSite, type Site } from "@/components/marketing/SiteLang";
import { INDIA_STATES, locationProducts, type IndiaPage } from "@/lib/india-locations";
import { breadcrumbLd, canonical, faqLd, jsonLdScript, SITE_URL } from "@/lib/seo";
import { districtBySlug, districtPath, districtsOf } from "@/lib/india-places";
import { alternateLinks, isRtl } from "@/lib/site-i18n";

/** English path of an India page (prefix with site.href for other languages). */
export function indiaPath(p: IndiaPage): string {
  switch (p.type) {
    case "state": return `/india/${p.state.slug}`;
    case "india-product": return `/india/${p.product.slug}`;
    case "city": return `/india/${p.state.slug}/${p.city.slug}`;
    case "state-product": return `/india/${p.state.slug}/${p.product.slug}`;
    case "city-product": return `/india/${p.state.slug}/${p.city.slug}/${p.product.slug}`;
  }
}
function placeName(p: IndiaPage, site: Site): string {
  if (p.type === "india-product") return site.place("India");
  if (p.type === "city" || p.type === "city-product") return p.city.name === p.state.name ? site.place(p.city.name) : `${site.place(p.city.name)}, ${site.place(p.state.name)}`;
  return site.place(p.state.name);
}
function rawPlace(p: IndiaPage): string {
  return p.type === "india-product" ? "India" : "city" in p ? p.city.name : p.state.name;
}
function trail(p: IndiaPage, site: Site): { name: string; path: string }[] {
  const t = [{ name: site.t("home"), path: "/" }, { name: site.t("india"), path: site.href("/india") }];
  if (p.type === "india-product") return [...t, { name: site.item(p.product).name, path: site.href(indiaPath(p)) }];
  t.push({ name: site.place(p.state.name), path: site.href(`/india/${p.state.slug}`) });
  if (p.type === "city" || p.type === "city-product") t.push({ name: site.place(p.city.name), path: site.href(`/india/${p.state.slug}/${p.city.slug}`) });
  if (p.type === "state-product" || p.type === "city-product") t.push({ name: site.item(p.product).name, path: site.href(indiaPath(p)) });
  return t;
}

export function notFoundHead(site: Site = EN_SITE) {
  return { meta: [{ title: `${site.t("page_not_found")} | Business Growth OS` }, { name: "robots", content: "noindex" }] };
}

export function indiaHead(p: IndiaPage | null, site: Site = EN_SITE) {
  if (!p) return notFoundHead(site);
  const place = placeName(p, site);
  const product = "product" in p ? site.item(p.product) : undefined;
  const title = product ? site.t("product_place_title", { name: product.name, place }) : site.t("place_title", { place });
  const desc = product
    ? site.t("product_place_desc", { name: product.name, place, tagline: product.tagline })
    : site.t("place_desc", { place });
  const path = indiaPath(p);
  return {
    meta: [
      { title }, { name: "description", content: desc.slice(0, 160) },
      { property: "og:title", content: title }, { property: "og:description", content: desc.slice(0, 160) },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
    ],
    links: [canonical(site.href(path)), ...alternateLinks(SITE_URL, path)],
    scripts: [jsonLdScript(breadcrumbLd(trail(p, site))), ...(product ? [jsonLdScript(faqLd(product.faqs))] : [])],
  };
}

export function IndiaNotFound() {
  const site = useSite();
  return (
    <div className="grid min-h-screen place-items-center px-4 text-center">
      <div><h1 className="text-2xl font-bold">{site.t("page_not_found")}</h1><a href={site.href("/india")} className="mt-3 inline-block text-primary hover:underline">{site.t("browse_india")}</a></div>
    </div>
  );
}

function Chip({ to, children }: { to: string; children: ReactNode }) {
  return <a href={to} className="rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">{children}</a>;
}

export function IndiaPageView({ page }: { page: IndiaPage }) {
  const site = useSite();
  const { t, href } = site;
  const place = placeName(page, site);
  const tr = trail(page, site);
  const products = locationProducts();
  const languages = page.type === "india-product" ? undefined : page.state.languages;
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main dir={isRtl(site.lang) ? "rtl" : undefined} className="mx-auto max-w-6xl px-4 pb-16">
        <Crumbs trail={tr.map((x, i) => i === tr.length - 1 ? { name: x.name } : { name: x.name, to: <a href={x.path} className="hover:text-foreground">{x.name}</a> })} />
        <LanguageSwitcher path={indiaPath(page)} />
        {"product" in page ? (
          <>
            <ProductDetail item={page.product} place={place} {...(languages ? { languages } : {})} note={site.availability(rawPlace(page))} />
            <section className="mt-10">
              <h2 className="text-xl font-semibold">{t("name_other_places", { name: site.item(page.product).name })}</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {page.type === "india-product" && INDIA_STATES.map((s) => <Chip key={s.slug} to={href(`/india/${s.slug}/${page.product.slug}`)}>{site.place(s.name)}</Chip>)}
                {page.type !== "india-product" && page.state.cities.filter((c) => !("city" in page) || c.slug !== page.city.slug).map((c) => <Chip key={c.slug} to={href(`/india/${page.state.slug}/${c.slug}/${page.product.slug}`)}>{site.place(c.name)}</Chip>)}
              </div>
            </section>
          </>
        ) : (
          <>
            <section className="py-10">
              <p className="flex items-center gap-1 text-sm font-semibold uppercase tracking-wider text-primary"><MapPin className="size-4" /> {page.type === "state" && page.state.kind === "ut" ? t("kicker_ut") : page.type === "state" ? t("kicker_state") : t("kicker_city")}</p>
              <h1 className="mt-2 max-w-3xl text-4xl font-extrabold sm:text-5xl">{t("place_h1", { place })}</h1>
              <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{t("place_intro", { place })}</p>
              <p className="mt-3 max-w-2xl text-sm text-muted-foreground">{site.availability(rawPlace(page))}</p>
              <p className="mt-2 text-sm text-muted-foreground">{t("drafts_available", { languages: site.languageNames(page.state.languages) })}</p>
            </section>
            <section>
              <h2 className="text-2xl font-bold">{t("products_for", { place })}</h2>
              <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {products.map((p) => { const lp = site.item(p); return (
                  <a key={p.slug} href={href(page.type === "city" ? `/india/${page.state.slug}/${page.city.slug}/${p.slug}` : `/india/${page.state.slug}/${p.slug}`)} className="glass block rounded-2xl p-5 transition hover:-translate-y-0.5">
                    <h3 className="font-semibold">{lp.name}</h3>
                    <p className="mt-1 text-sm text-muted-foreground">{lp.tagline}</p>
                  </a>
                ); })}
              </div>
            </section>
            <section className="mt-10">
              <h2 className="text-xl font-semibold">{t(page.type === "state" ? "cities_in" : "other_cities_in", { state: site.place(page.state.name) })}</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {page.state.cities.filter((c) => page.type !== "city" || c.slug !== page.city.slug).map((c) => <Chip key={c.slug} to={href(`/india/${page.state.slug}/${c.slug}`)}>{site.place(c.name)}</Chip>)}
                <Chip to={href("/india")}>{t("all_states")}</Chip>
              </div>
            </section>
            {page.type === "state" && districtsOf(page.state.slug).length > 0 && (
              <section className="mt-10">
                <h2 className="text-xl font-semibold">{t("all_districts_in", { state: site.place(page.state.name) })}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{t("open_district")}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {districtsOf(page.state.slug).map((d) => <Chip key={d.slug} to={href(districtPath(page.state.slug, d.slug))}>{site.place(d.name)} <span className="text-xs">({site.number(d.villages)})</span></Chip>)}
                </div>
              </section>
            )}
            {page.type === "city" && districtBySlug(page.state.slug, page.city.slug) && (
              <p className="mt-6 text-sm"><a href={href(districtPath(page.state.slug, page.city.slug))} className="text-primary hover:underline">{t("see_district", { city: site.place(page.city.name) })}</a></p>
            )}
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
