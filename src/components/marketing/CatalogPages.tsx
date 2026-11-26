import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { Crumbs, ProductDetail, StatusBadge } from "@/components/marketing/ProductDetail";
import { EN_SITE, LanguageSwitcher, useSite, type Site } from "@/components/marketing/SiteLang";
import { CATALOG, catalogBySlug, type CatalogItem } from "@/lib/catalog";
import { INDIA_STATES, locationProducts } from "@/lib/india-locations";
import { totalDistricts, totalMandals, totalPlaces } from "@/lib/india-places";
import { breadcrumbLd, canonical, faqLd, jsonLdScript, SITE_URL } from "@/lib/seo";
import { alternateLinks, isRtl } from "@/lib/site-i18n";

function meta(title: string, desc: string) {
  return [
    { title }, { name: "description", content: desc.slice(0, 160) },
    { property: "og:title", content: title }, { property: "og:description", content: desc.slice(0, 160) },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ];
}
const links = (site: Site, path: string) => [canonical(site.href(path)), ...alternateLinks(SITE_URL, path)];

export function productsIndexHead(site: Site = EN_SITE) {
  return {
    meta: meta(site.t("products_title"), site.t("products_desc")),
    links: links(site, "/products"),
    scripts: [jsonLdScript(breadcrumbLd([{ name: site.t("home"), path: "/" }, { name: site.t("products"), path: site.href("/products") }]))],
  };
}

export function ProductsIndexView() {
  const site = useSite();
  const { t } = site;
  const items = CATALOG.map(site.item);
  const groups = [...new Set(items.map((c) => c.category))];
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main dir={isRtl(site.lang) ? "rtl" : undefined} className="mx-auto max-w-6xl px-4 pb-16">
        <LanguageSwitcher path="/products" />
        <section className="py-12">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">{t("products_kicker")}</p>
          <h1 className="mt-2 max-w-3xl text-4xl font-extrabold sm:text-5xl">{t("products_h1")}</h1>
          <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{t("products_sub")}</p>
          <a href={site.href("/india")} className="mt-4 inline-block text-primary hover:underline">{t("find_by_state")}</a>
        </section>
        {groups.map((g) => (
          <section key={g} className="mt-8">
            <h2 className="text-2xl font-bold">{g}</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.filter((c) => c.category === g).map((c) => (
                <a key={c.slug} href={site.href(`/products/${c.slug}`)} className="glass block rounded-2xl p-5 transition hover:-translate-y-0.5">
                  <StatusBadge item={c} />
                  <h3 className="mt-3 font-semibold">{c.name}</h3>
                  <p className="mt-1 text-sm text-muted-foreground">{c.tagline}</p>
                </a>
              ))}
            </div>
          </section>
        ))}
      </main>
      <SiteFooter />
    </div>
  );
}

export function productHead(source: CatalogItem | undefined, site: Site = EN_SITE) {
  if (!source) return { meta: [{ title: `${site.t("product_not_found")} | Business Growth OS` }, { name: "robots", content: "noindex" }] };
  const p = site.item(source);
  const title = `${p.name}${p.status === "coming_soon" ? ` (${site.t("coming_soon")})` : ""} | Business Growth OS`;
  const path = `/products/${p.slug}`;
  return {
    meta: meta(title, `${p.tagline}. ${p.description}`),
    links: links(site, path),
    scripts: [
      jsonLdScript(faqLd(p.faqs)),
      jsonLdScript(breadcrumbLd([{ name: site.t("home"), path: "/" }, { name: site.t("products"), path: site.href("/products") }, { name: p.name, path: site.href(path) }])),
      ...(p.status === "live" && p.kind === "product" ? [jsonLdScript({ "@context": "https://schema.org", "@type": "SoftwareApplication", name: p.name, applicationCategory: "BusinessApplication", operatingSystem: "Web", description: p.description, inLanguage: site.lang, url: `${SITE_URL}${site.href(path)}` })] : []),
    ],
  };
}

export function ProductNotFound() {
  const site = useSite();
  return (
    <div className="grid min-h-screen place-items-center px-4 text-center">
      <div><h1 className="text-2xl font-bold">{site.t("product_not_found")}</h1><a href={site.href("/products")} className="mt-3 inline-block text-primary hover:underline">{site.t("see_all_products")}</a></div>
    </div>
  );
}

export function ProductPageView({ slug }: { slug: string }) {
  const site = useSite();
  const source = catalogBySlug(slug)!;
  const p = site.item(source);
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main dir={isRtl(site.lang) ? "rtl" : undefined} className="mx-auto max-w-6xl px-4 pb-16">
        <Crumbs trail={[
          { name: site.t("home"), to: <a href="/" className="hover:text-foreground">{site.t("home")}</a> },
          { name: site.t("products"), to: <a href={site.href("/products")} className="hover:text-foreground">{site.t("products")}</a> },
          { name: p.name },
        ]} />
        <LanguageSwitcher path={`/products/${slug}`} />
        <ProductDetail item={source} />
        {p.status === "live" && p.kind === "product" && (
          <p className="mt-8 text-sm"><a href={site.href(`/india/${p.slug}`)} className="text-primary hover:underline">{site.t("across_india", { name: p.name })}</a></p>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}

export function indiaHubHead(site: Site = EN_SITE) {
  return {
    meta: meta(site.t("hub_title"), site.t("hub_desc")),
    links: links(site, "/india"),
    scripts: [jsonLdScript(breadcrumbLd([{ name: site.t("home"), path: "/" }, { name: site.t("india"), path: site.href("/india") }]))],
  };
}

export function IndiaHubView() {
  const site = useSite();
  const { t } = site;
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main dir={isRtl(site.lang) ? "rtl" : undefined} className="mx-auto max-w-6xl px-4 pb-16">
        <LanguageSwitcher path="/india" />
        <section className="py-12">
          <p className="text-sm font-semibold uppercase tracking-wider text-primary">{t("india")}</p>
          <h1 className="mt-2 max-w-3xl text-4xl font-extrabold sm:text-5xl">{t("hub_h1")}</h1>
          <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{t("hub_sub")}</p>
          <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{t("hub_cover", { districts: totalDistricts(), mandals: site.number(totalMandals()), localities: site.number(totalPlaces()) })}</p>
        </section>
        <section>
          <h2 className="text-2xl font-bold">{t("products_across_india")}</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {locationProducts().map((p) => <a key={p.slug} href={site.href(`/india/${p.slug}`)} className="rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">{t("name_in_india", { name: site.item(p).name })}</a>)}
          </div>
        </section>
        {(["state", "ut"] as const).map((k) => (
          <section key={k} className="mt-10">
            <h2 className="text-2xl font-bold">{k === "state" ? t("states") : t("uts")}</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {INDIA_STATES.filter((s) => s.kind === k).map((s) => (
                <a key={s.slug} href={site.href(`/india/${s.slug}`)} className="glass block rounded-2xl p-4 hover:-translate-y-0.5 transition">
                  <h3 className="font-semibold">{site.place(s.name)}</h3>
                  <p className="mt-1 text-xs text-muted-foreground">{s.cities.slice(0, 4).map((c) => site.place(c.name)).join(", ")}{s.cities.length > 4 ? "…" : ""}</p>
                </a>
              ))}
            </div>
          </section>
        ))}
      </main>
      <SiteFooter />
    </div>
  );
}
