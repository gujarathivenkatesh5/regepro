import { Link } from "@tanstack/react-router";
import { MapPin } from "lucide-react";
import type { ReactNode } from "react";
import { SiteFooter, SiteHeader } from "@/components/brand/BrandContact";
import { Crumbs } from "@/components/marketing/ProductDetail";
import { EN_SITE, LanguageSwitcher, useSite, type Site } from "@/components/marketing/SiteLang";
import { locationProducts, type IndiaState } from "@/lib/india-locations";
import { districtPath, INDEX_LOCALITY_PAGES, mandalPath, OTHER_MANDAL, placePath, subdistrictUnit, type District, type Mandal, type Place } from "@/lib/india-places";
import { breadcrumbLd, canonical, jsonLdScript, SITE_URL } from "@/lib/seo";
import { alternateLinks, isRtl, type UiKey } from "@/lib/site-i18n";

type Crumb = { name: string; path: string };

function pageHead(title: string, desc: string, path: string, site: Site, trail: Crumb[]) {
  return {
    meta: [
      { title }, { name: "description", content: desc.slice(0, 160) },
      { property: "og:title", content: title }, { property: "og:description", content: desc.slice(0, 160) },
      { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
      ...(INDEX_LOCALITY_PAGES ? [] : [{ name: "robots", content: "noindex, follow" }]),
    ],
    links: [canonical(site.href(path)), ...alternateLinks(SITE_URL, path)],
    scripts: [jsonLdScript(breadcrumbLd(trail))],
  };
}

const unit = (state: IndiaState, site: Site) => site.t(`unit_${subdistrictUnit(state.slug)}` as UiKey);
const units = (state: IndiaState, site: Site) => site.t(`units_${subdistrictUnit(state.slug)}` as UiKey);
/** "Adoni mandal" / "Haveli taluk" / "Other places". */
export function mandalLabel(state: IndiaState, m: Pick<Mandal, "slug" | "name">, site: Site): string {
  return m.slug === OTHER_MANDAL ? site.t("other_places") : site.t("subdistrict_name", { mandal: m.name, unit: unit(state, site) });
}

function districtTrail(state: IndiaState, d: District, site: Site): Crumb[] {
  return [
    { name: site.t("home"), path: "/" }, { name: site.t("india"), path: site.href("/india") },
    { name: site.place(state.name), path: site.href(`/india/${state.slug}`) },
    { name: site.t("district_name", { district: site.place(d.name) }), path: site.href(districtPath(state.slug, d.slug)) },
  ];
}
function mandalTrail(state: IndiaState, d: District, m: Mandal, site: Site): Crumb[] {
  return [...districtTrail(state, d, site), { name: mandalLabel(state, m, site), path: site.href(mandalPath(state.slug, d.slug, m.slug)) }];
}
function area(state: IndiaState, d: District, m: Mandal, site: Site): string {
  const district = site.t("district_name", { district: site.place(d.name) });
  return m.slug === OTHER_MANDAL ? district : `${mandalLabel(state, m, site)}, ${district}`;
}
const sourceNote = (d: District, site: Site) => site.t(`source_note_${d.source}` as UiKey);

export function districtHead(state: IndiaState, d: District, site: Site = EN_SITE) {
  const v = { district: site.place(d.name), state: site.place(state.name), count: site.number(d.villages), mandals: site.number(d.mandals), units: units(state, site) };
  return pageHead(site.t("district_title", v), site.t("district_desc", v), districtPath(state.slug, d.slug), site, districtTrail(state, d, site));
}
export function mandalHead(state: IndiaState, d: District, m: Mandal, site: Site = EN_SITE) {
  const v = { mandal: mandalLabel(state, m, site), district: site.place(d.name), state: site.place(state.name), count: site.number(m.villages) };
  return pageHead(site.t("mandal_title", v), site.t("mandal_desc", v), mandalPath(state.slug, d.slug, m.slug), site, mandalTrail(state, d, m, site));
}
export function placeHead(state: IndiaState, d: District, m: Mandal, p: Place, site: Site = EN_SITE) {
  const path = placePath(state.slug, d.slug, m.slug, p.slug);
  const v = { name: p.name, mandal: mandalLabel(state, m, site), district: site.place(d.name), area: area(state, d, m, site), state: site.place(state.name) };
  return pageHead(site.t("locality_title", v), site.t("locality_desc", v), path, site, [...mandalTrail(state, d, m, site), { name: p.name, path: site.href(path) }]);
}

function Shell({ trail, path, children }: { trail: Crumb[]; path: string; children: ReactNode }) {
  const site = useSite();
  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main dir={isRtl(site.lang) ? "rtl" : undefined} className="mx-auto max-w-6xl px-4 pb-16">
        <Crumbs trail={trail.map((x, i) => i === trail.length - 1 ? { name: x.name } : { name: x.name, to: <a href={x.path} className="hover:text-foreground">{x.name}</a> })} />
        <LanguageSwitcher path={path} />
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

function Products({ state, place }: { state: IndiaState; place: string }) {
  const site = useSite();
  return (
    <section className="mt-10">
      <h2 className="text-2xl font-bold">{site.t("products_for_biz", { place })}</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {locationProducts().map((p) => { const lp = site.item(p); return (
          <a key={p.slug} href={site.href(`/india/${state.slug}/${p.slug}`)} className="glass block rounded-2xl p-5 transition hover:-translate-y-0.5">
            <h3 className="font-semibold">{lp.name}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{lp.tagline}</p>
          </a>
        ); })}
      </div>
      <div className="mt-6"><Link to="/auth" className="inline-flex rounded-xl bg-primary px-5 py-2.5 font-semibold text-primary-foreground">{site.t("start_trial")}</Link></div>
    </section>
  );
}

function Chip({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} className="rounded-full border border-border px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground">{children}</a>;
}

export function DistrictView({ state, district, mandals }: { state: IndiaState; district: District; mandals: Mandal[] }) {
  const site = useSite();
  const { t } = site;
  const dName = site.place(district.name);
  const count = mandals.reduce((n, m) => n + m.villages, 0);
  return (
    <Shell trail={districtTrail(state, district, site)} path={districtPath(state.slug, district.slug)}>
      <section className="py-10">
        <p className="flex items-center gap-1 text-sm font-semibold uppercase tracking-wider text-primary"><MapPin className="size-4" /> {t("district_kicker", { state: site.place(state.name) })}</p>
        <h1 className="mt-2 max-w-3xl text-4xl font-extrabold sm:text-5xl">{t("district_h1", { district: dName })}</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{t("district_intro", { district: dName, state: site.place(state.name), count: site.number(count), mandals: site.number(mandals.length), units: units(state, site) })}</p>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">{site.availability(district.name)}</p>
        <p className="mt-2 text-sm text-muted-foreground">{t("drafts_available", { languages: site.languageNames(state.languages) })}</p>
      </section>
      <Products state={state} place={t("district_name", { district: dName })} />
      <section className="mt-12">
        <h2 className="text-2xl font-bold">{t("subdistricts_in", { district: dName })}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("open_mandal")}</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {mandals.map((m) => (
            <a key={m.slug} href={site.href(mandalPath(state.slug, district.slug, m.slug))} className="glass flex items-center justify-between rounded-xl px-4 py-3 text-sm transition hover:-translate-y-0.5">
              <span className="font-medium">{mandalLabel(state, m, site)}</span><span className="text-xs text-muted-foreground">{site.number(m.villages)}</span>
            </a>
          ))}
        </div>
      </section>
      <p className="mt-10 text-xs text-muted-foreground">{sourceNote(district, site)}</p>
    </Shell>
  );
}

export function MandalView({ state, district, mandal, places }: { state: IndiaState; district: District; mandal: Mandal; places: Place[] }) {
  const site = useSite();
  const { t } = site;
  const dName = site.place(district.name);
  const label = mandalLabel(state, mandal, site);
  return (
    <Shell trail={mandalTrail(state, district, mandal, site)} path={mandalPath(state.slug, district.slug, mandal.slug)}>
      <section className="py-10">
        <p className="flex items-center gap-1 text-sm font-semibold uppercase tracking-wider text-primary"><MapPin className="size-4" /> {t("mandal_kicker", { unit: unit(state, site), district: dName })}</p>
        <h1 className="mt-2 max-w-3xl text-4xl font-extrabold sm:text-5xl">{t("mandal_h1", { mandal: label, district: dName })}</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{t("mandal_intro", { mandal: label, district: dName, state: site.place(state.name), count: site.number(places.length) })}</p>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">{site.availability(mandal.slug === OTHER_MANDAL ? district.name : mandal.name)}</p>
        <p className="mt-2 text-sm text-muted-foreground">{t("drafts_available", { languages: site.languageNames(state.languages) })}</p>
      </section>
      <Products state={state} place={label} />
      <section className="mt-12">
        <h2 className="text-2xl font-bold">{t("villages_in", { mandal: label })} <span className="text-base font-normal text-muted-foreground">({site.number(places.length)})</span></h2>
        <div className="mt-4 flex flex-wrap gap-2">
          {places.map((p) => <Chip key={p.slug} href={site.href(placePath(state.slug, district.slug, mandal.slug, p.slug))}>{p.name}{p.pincode && <span className="ms-1 text-xs">{p.pincode}</span>}</Chip>)}
        </div>
      </section>
      <p className="mt-8 text-sm"><a href={site.href(districtPath(state.slug, district.slug))} className="text-primary hover:underline">{t("other_subdistricts", { district: dName })} →</a></p>
      <p className="mt-10 text-xs text-muted-foreground">{sourceNote(district, site)}</p>
    </Shell>
  );
}

export function PlaceView({ state, district, mandal, place: p, nearby, samePin }: { state: IndiaState; district: District; mandal: Mandal; place: Place; nearby: Place[]; samePin: (Place & { mandal_slug: string })[] }) {
  const site = useSite();
  const { t } = site;
  const path = placePath(state.slug, district.slug, mandal.slug, p.slug);
  const trail = [...mandalTrail(state, district, mandal, site), { name: p.name, path: site.href(path) }];
  const dName = site.place(district.name);
  const label = mandalLabel(state, mandal, site);
  const mHref = site.href(mandalPath(state.slug, district.slug, mandal.slug));
  return (
    <Shell trail={trail} path={path}>
      <section className="py-10">
        <p className="flex items-center gap-1 text-sm font-semibold uppercase tracking-wider text-primary"><MapPin className="size-4" /> {p.name}{p.pincode ? ` · PIN ${p.pincode}` : ""}</p>
        <h1 className="mt-2 max-w-3xl text-4xl font-extrabold sm:text-5xl">{t("locality_h1", { name: p.name, district: dName })}</h1>
        <p className="mt-4 max-w-2xl text-lg text-muted-foreground">{t("locality_intro", { name: p.name, area: area(state, district, mandal, site), state: site.place(state.name) })}{p.pincode ? ` ${t("locality_pin", { pin: p.pincode })}` : ""}</p>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">{site.availability(p.name)}</p>
        <p className="mt-2 text-sm text-muted-foreground">{t("drafts_available", { languages: site.languageNames(state.languages) })}</p>
      </section>
      <dl className="glass grid max-w-2xl grid-cols-2 gap-4 rounded-2xl p-5 text-sm sm:grid-cols-4">
        <div><dt className="text-muted-foreground">{t("pin_code")}</dt><dd className="font-semibold">{p.pincode || "—"}</dd></div>
        <div><dt className="text-muted-foreground">{t("unit_label")}</dt><dd className="font-semibold"><a href={mHref} className="hover:underline">{mandal.slug === OTHER_MANDAL ? "—" : mandal.name}</a></dd></div>
        <div><dt className="text-muted-foreground">{t("district")}</dt><dd className="font-semibold"><a href={site.href(districtPath(state.slug, district.slug))} className="hover:underline">{dName}</a></dd></div>
        <div><dt className="text-muted-foreground">{t("state")}</dt><dd className="font-semibold"><a href={site.href(`/india/${state.slug}`)} className="hover:underline">{site.place(state.name)}</a></dd></div>
      </dl>
      <Products state={state} place={p.name} />
      {nearby.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl font-semibold">{t("nearby_in", { mandal: label })}</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {nearby.map((x) => <Chip key={x.slug} href={site.href(placePath(state.slug, district.slug, mandal.slug, x.slug))}>{x.name}</Chip>)}
            <Chip href={mHref}>{t("all_of", { district: label })}</Chip>
          </div>
        </section>
      )}
      {p.pincode && samePin.length > 0 && (
        <section className="mt-10">
          <h2 className="text-xl font-semibold">{t("also_under_pin", { pin: p.pincode })}</h2>
          <div className="mt-3 flex flex-wrap gap-2">{samePin.map((x) => <Chip key={`${x.mandal_slug}/${x.slug}`} href={site.href(placePath(state.slug, district.slug, x.mandal_slug, x.slug))}>{x.name}</Chip>)}</div>
        </section>
      )}
      <p className="mt-10 text-xs text-muted-foreground">{sourceNote(district, site)}</p>
    </Shell>
  );
}
