// Regenerates src/content/site-i18n/<code>.json from the English source (src/lib/site-i18n.ts).
// Run: npx tsx scripts/translate-site.ts [codes...]   (needs OPENAI_API_KEY, GEMINI_API_KEY, or ANTHROPIC_API_KEY). Review output before publishing.
// Only some page texts changed? npx tsx scripts/translate-site.ts --keys=key1,key2 [codes...] retranslates just those
// keys into the existing bundles (and drops keys the English source no longer has).
import { generateResponse } from "../src/lib/ai-builtin.server";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { placeholders, siteSource, SITE_LANGS, TRANSLATED_LANGS, type SiteBundle } from "../src/lib/site-i18n";

const MODEL = "openai/gpt-6.1-terra";
const src = siteSource();
const args = process.argv.slice(2);
const keysArg = args.find((a) => a.startsWith("--keys="));
const onlyKeys = keysArg ? keysArg.slice(7).split(",").filter(Boolean) : null;
const codes = args.filter((a) => !a.startsWith("--"));
const wanted = codes.length ? codes : TRANSLATED_LANGS;

function shape(a: unknown, b: unknown, path = ""): string | null {
  if (typeof a === "string") {
    if (typeof b !== "string" || !b.trim()) return `${path}: missing`;
    return placeholders(a).join() === placeholders(b).join() ? null : `${path}: placeholders changed`;
  }
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return `${path}: list length`;
    for (let i = 0; i < a.length; i++) { const e = shape(a[i], b[i], `${path}[${i}]`); if (e) return e; }
    return null;
  }
  if (a && typeof a === "object") {
    if (!b || typeof b !== "object") return `${path}: not an object`;
    for (const k of Object.keys(a)) { const e = shape((a as never)[k], (b as never)[k], `${path}.${k}`); if (e) return e; }
    return null;
  }
  return null;
}

async function translate<T>(part: T, language: string, kind: string): Promise<T> {
  const rules = [
    `Translate the JSON values below from English into ${language} for a software company's public website aimed at small businesses in India.`,
    "Return ONLY the JSON object with exactly the same keys, nesting and list lengths. Do not translate keys.",
    "Keep every {placeholder} exactly as written. Keep these in Latin letters: ReviewGeniePro, Business Growth OS, Google, WhatsApp, QR, CRM, HRMS, ERP, SEO, AI, PIN, CSV, data.gov.in.",
    "Use natural, simple, everyday language a shop owner would use; keep the meaning exact and do not add or remove claims.",
    kind === "places" ? "These are Indian place names: write each in the usual native script of the language (transliterate), not a literal translation." : "",
  ].filter(Boolean).join("\n");
  for (let attempt = 1; attempt <= 3; attempt++) {
    const r = await generateResponse({ model: MODEL, input: `${rules}\n\n${JSON.stringify(part, null, 1)}`, reasoning: { effort: "low" } });
    const text = ((r.output ?? []) as Array<{ type?: string; content?: Array<{ text?: string }> }>)
      .flatMap((o) => (o.type === "message" ? (o.content ?? []).map((c) => c.text ?? "") : []))
      .join("");
    try {
      const json = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```\s*$/g, "").trim());
      const err = shape(part, json);
      if (!err) return json as T;
      console.warn(`${language} ${kind} attempt ${attempt}: ${err}`);
    } catch { console.warn(`${language} ${kind} attempt ${attempt}: not JSON`); }
  }
  throw new Error(`${language} ${kind}: failed`);
}

async function someKeys(code: string, keys: string[]) {
  const language = SITE_LANGS.find((l) => l.code === code)!.name;
  const file = `src/content/site-i18n/${code}.json`;
  if (!existsSync(file)) return one(code);
  const bundle = JSON.parse(readFileSync(file, "utf8")) as SiteBundle;
  const part = Object.fromEntries(keys.map((k) => [k, (src.ui as Record<string, string>)[k]!]));
  const done = await translate(part, language, "ui");
  const ui = Object.fromEntries(Object.keys(src.ui).map((k) => [k, (done as Record<string, string>)[k] ?? (bundle.ui as Record<string, string>)[k]]));
  writeFileSync(file, JSON.stringify({ ...bundle, ui }, null, 1) + "\n");
  console.log("updated", code, keys.length, "texts");
}

async function one(code: string) {
  const language = SITE_LANGS.find((l) => l.code === code)!.name;
  const slugs = Object.keys(src.catalog);
  const groups = [slugs.slice(0, 6), slugs.slice(6, 12), slugs.slice(12)];
  const [ui, places, ...cats] = await Promise.all([
    translate(src.ui, language, "ui"),
    translate(src.places, language, "places"),
    ...groups.map((g, i) => translate(Object.fromEntries(g.map((s) => [s, src.catalog[s]!])), language, `catalog${i}`)),
  ]);
  const bundle: SiteBundle = { ui, places, catalog: Object.assign({}, ...cats) };
  writeFileSync(`src/content/site-i18n/${code}.json`, JSON.stringify(bundle, null, 1) + "\n");
  console.log("wrote", code);
}

mkdirSync("src/content/site-i18n", { recursive: true });
const queue = [...wanted];
// One language at a time (the gateway rate-limits bursts); a failed language is retried after a pause.
const tries: Record<string, number> = {};
for (let c; (c = queue.shift()); ) {
  try { await (onlyKeys ? someKeys(c, onlyKeys) : one(c)); } catch (e) {
    console.error(c, String(e));
    if ((tries[c] = (tries[c] ?? 0) + 1) < 4) { queue.push(c); await new Promise((r) => setTimeout(r, 30_000)); }
  }
}
