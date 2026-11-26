import { isTranslatedLang, siteSource, type SiteBundle, type SiteLang } from "@/lib/site-i18n";

const bundles = import.meta.glob<{ default: SiteBundle }>("../content/site-i18n/*.json");
/** Loads one language bundle (English is built in). Missing keys fall back to English. */
export async function loadSiteBundle(lang: SiteLang): Promise<SiteBundle> {
  const en = siteSource();
  if (lang === "en") return en;
  const load = bundles[`../content/site-i18n/${lang}.json`];
  if (!load) return en;
  const b = (await load()).default;
  return { ui: { ...en.ui, ...b.ui }, catalog: Object.fromEntries(Object.entries(en.catalog).map(([k, v]) => [k, { ...v, ...(b.catalog[k] ?? {}) }])), places: { ...en.places, ...b.places } };
}


/** For /<lang>/... routes: the bundle, or null when the prefix is not a translated language. */
export async function bundleForLang(lang: string): Promise<SiteBundle | null> {
  return isTranslatedLang(lang) ? loadSiteBundle(lang) : null;
}
