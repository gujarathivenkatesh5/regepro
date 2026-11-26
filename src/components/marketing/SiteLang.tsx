import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { Languages } from "lucide-react";
import type { CatalogItem } from "@/lib/catalog";
import { COMPANY } from "@/lib/company";
import { fill, langPath, SITE_LANGS, siteSource, type SiteBundle, type SiteLang, type UiKey } from "@/lib/site-i18n";

export interface Site {
  lang: SiteLang;
  t: (key: UiKey, vars?: Record<string, string | number>) => string;
  item: (c: CatalogItem) => CatalogItem;
  place: (name: string) => string;
  href: (path: string) => string;
  languageNames: (names: string[]) => string;
  availability: (rawPlace: string) => string;
  number: (n: number) => string;
}

export function makeSite(lang: SiteLang, bundle: SiteBundle): Site {
  const t: Site["t"] = (key, vars) => fill(bundle.ui[key], vars);
  const place = (name: string) => bundle.places[name] ?? name;
  return {
    lang, t, place,
    item: (c) => ({ ...c, ...(bundle.catalog[c.slug] ?? {}) }),
    href: (path) => langPath(lang, path),
    languageNames: (names) => names.map((n) => (lang === "en" ? n : SITE_LANGS.find((l) => l.name === n)?.native ?? n)).join(", "),
    availability: (raw) => raw === COMPANY.city || raw === COMPANY.region
      ? t("availability_home", { place: place(raw), city: place(COMPANY.city), region: place(COMPANY.region) })
      : t("availability", { place: place(raw) }),
    number: (n) => n.toLocaleString("en-IN"),
  };
}

export const EN_SITE = makeSite("en", siteSource());
const Ctx = createContext<Site>(EN_SITE);
export function SiteLangProvider({ site, children }: { site: Site; children: ReactNode }) { return <Ctx.Provider value={site}>{children}</Ctx.Provider>; }
export function useSite(): Site { return useContext(Ctx); }

/** Links to the same page in every language. `path` is the English path. */
export function LanguageSwitcher({ path }: { path: string }) {
  const site = useSite();
  return (
    <nav aria-label={site.t("language")} className="mt-4 flex flex-wrap items-center gap-1.5 text-xs">
      <Languages className="size-4 text-muted-foreground" aria-hidden />
      {SITE_LANGS.map((l) => (
        <a key={l.code} href={langPath(l.code, path)} hrefLang={l.code} lang={l.code}
          aria-current={l.code === site.lang ? "page" : undefined}
          className={`rounded-full border px-2.5 py-1 ${l.code === site.lang ? "border-primary text-primary" : "border-border text-muted-foreground hover:text-foreground"}`}>
          {l.native}
        </a>
      ))}
    </nav>
  );
}

/** Wraps a translated page: builds the Site for the route's language bundle. */
export function LangPage({ lang, bundle, children }: { lang: SiteLang; bundle: SiteBundle; children: ReactNode }) {
  return <SiteLangProvider site={makeSite(lang, bundle)}>{children}</SiteLangProvider>;
}
