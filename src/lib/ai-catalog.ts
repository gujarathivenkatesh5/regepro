// Provider catalogue rules shared by the admin and business AI hubs: grouping, honest integration status,
// sign-in labels, key-format hints and search. Pure functions only (tested in src/test/ai-catalog.test.ts).

export type CatalogProvider = {
  id: string; slug: string | null; name: string; categories: string[]; protocol: string; auth_header: string;
  catalogue_only: boolean; is_custom?: boolean; business_owned?: boolean; active?: boolean; verification?: string;
  base_url?: string; notes?: string; docs_url?: string; region?: string | null; api_version?: string | null;
};

export const CATALOG_GROUPS = [
  { id: "language", label: "Language models" },
  { id: "aggregator", label: "Aggregators" },
  { id: "inference", label: "High-performance inference" },
  { id: "cloud", label: "Cloud & enterprise" },
  { id: "self_hosted", label: "Self-hosted" },
  { id: "image", label: "Image generation" },
  { id: "audio", label: "Speech & audio" },
  { id: "video", label: "Video generation" },
  { id: "embeddings", label: "Embeddings & documents" },
  { id: "custom", label: "Custom" },
] as const;
export type CatalogGroup = (typeof CATALOG_GROUPS)[number]["id"];

const CATEGORY_TO_GROUP: Record<string, CatalogGroup> = {
  first_party: "language", indic: "language", search: "language",
  aggregator: "aggregator", inference: "inference", cloud: "cloud", self_hosted: "self_hosted",
  image: "image", audio: "audio", video: "video", embeddings: "embeddings",
};

/** The one group a provider card is listed under. Custom/business gateways always go to "custom". */
export function providerGroup(p: Pick<CatalogProvider, "categories" | "is_custom" | "business_owned">): CatalogGroup {
  if (p.business_owned || p.is_custom) return "custom";
  for (const c of p.categories ?? []) { const g = CATEGORY_TO_GROUP[c]; if (g) return g; }
  return "language";
}

export type IntegrationStatus = "native" | "compatible" | "custom" | "setup" | "listed";
export const STATUS_LABEL: Record<IntegrationStatus, string> = {
  native: "Native integration",
  compatible: "Compatible endpoint",
  custom: "Custom configuration",
  setup: "Needs your own address",
  listed: "Listed — not connectable yet",
};

/** Honest status: only providers with a real adapter and address are offered for keys. */
export function integrationStatus(p: Pick<CatalogProvider, "catalogue_only" | "protocol" | "slug" | "is_custom" | "business_owned" | "categories">): IntegrationStatus {
  if (p.catalogue_only) return (p.categories ?? []).includes("self_hosted") ? "setup" : "listed";
  if (p.business_owned || p.is_custom || p.protocol === "custom") return "custom";
  if (p.protocol === "anthropic" || p.protocol === "gemini" || p.slug === "openai") return "native";
  return "compatible";
}

/** A key can be added only when the provider has a working adapter and address. */
export const canAddKey = (p: Pick<CatalogProvider, "catalogue_only">) => !p.catalogue_only;

const CAPS: Record<string, string[]> = {
  first_party: ["Text", "Chat", "Reasoning"], inference: ["Text", "Chat", "Fast responses"], aggregator: ["Many models"],
  image: ["Image generation"], audio: ["Speech"], video: ["Video generation"], embeddings: ["Embeddings"],
  search: ["Text", "Web-grounded answers"], indic: ["Indian languages"], cloud: ["Enterprise cloud"], self_hosted: ["Self-hosted"],
};
export function providerCapabilities(p: Pick<CatalogProvider, "categories">): string[] {
  return [...new Set((p.categories ?? []).flatMap((c) => CAPS[c] ?? []))];
}

export function authLabel(p: Pick<CatalogProvider, "protocol" | "auth_header">): string {
  if (p.protocol === "anthropic") return "API key (x-api-key)";
  if (p.protocol === "gemini") return "API key (Google)";
  if (p.auth_header === "x-api-key") return "API key (x-api-key)";
  if (p.auth_header === "api-key") return "API key (api-key header)";
  if (p.auth_header === "none") return "No key needed";
  return "API key (Bearer)";
}

/** Format hint for the key field. The pattern only warns; it never blocks saving. */
export function keyHint(p: Pick<CatalogProvider, "slug" | "protocol">): { placeholder: string; pattern: RegExp | null } {
  const bySlug: Record<string, [string, RegExp]> = {
    openai: ["sk-…", /^sk-/], "anthropic-claude": ["sk-ant-…", /^sk-ant-/], "google-gemini-api": ["AIza…", /^AIza/],
    groq: ["gsk_…", /^gsk_/], openrouter: ["sk-or-…", /^sk-or-/], xai: ["xai-…", /^xai-/],
    "hugging-face-inference-providers": ["hf_…", /^hf_/], "perplexity-api": ["pplx-…", /^pplx-/], nvidia: ["nvapi-…", /^nvapi-/], "nvidia-nim": ["nvapi-…", /^nvapi-/],
  };
  const hit = p.slug ? bySlug[p.slug] : undefined;
  if (hit) return { placeholder: hit[0], pattern: hit[1] };
  if (p.protocol === "anthropic") return { placeholder: "sk-ant-…", pattern: /^sk-ant-/ };
  if (p.protocol === "gemini") return { placeholder: "AIza…", pattern: /^AIza/ };
  return { placeholder: "API key", pattern: null };
}

export function keyLooksWrong(p: Pick<CatalogProvider, "slug" | "protocol">, key: string): boolean {
  const { pattern } = keyHint(p);
  return !!pattern && key.trim().length > 0 && !pattern.test(key.trim());
}

const ALIASES: Record<string, string[]> = {
  openai: ["chatgpt", "gpt", "openai images", "openai audio", "dall-e", "whisper"],
  "google-gemini-api": ["google ai studio", "gemini", "google"],
  "anthropic-claude": ["claude"], xai: ["grok"], "mistral-ai": ["mistral"], "perplexity-api": ["perplexity", "sonar"],
};

export function matchesSearch(p: Pick<CatalogProvider, "name" | "slug" | "categories">, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const hay = [p.name, p.slug ?? "", ...(p.categories ?? []), ...(p.slug ? ALIASES[p.slug] ?? [] : [])].join(" ").toLowerCase();
  return s.split(/\s+/).every((w) => hay.includes(w));
}

const STATUS_ORDER: Record<IntegrationStatus, number> = { native: 0, compatible: 1, custom: 2, setup: 3, listed: 4 };

/** Filters and sorts: connectable providers first, then by name. group "all" keeps every group. */
export function filterCatalog<T extends CatalogProvider>(list: T[], q: string, group: CatalogGroup | "all", connectableOnly = false): T[] {
  return list
    .filter((p) => (group === "all" || providerGroup(p) === group) && matchesSearch(p, q) && (!connectableOnly || canAddKey(p)))
    .sort((a, b) => STATUS_ORDER[integrationStatus(a)] - STATUS_ORDER[integrationStatus(b)] || a.name.localeCompare(b.name));
}

export function groupCounts(list: CatalogProvider[]): Record<CatalogGroup, number> {
  const out = Object.fromEntries(CATALOG_GROUPS.map((g) => [g.id, 0])) as Record<CatalogGroup, number>;
  for (const p of list) out[providerGroup(p)] += 1;
  return out;
}
