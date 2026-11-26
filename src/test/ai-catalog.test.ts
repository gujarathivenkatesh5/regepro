import { describe, expect, it } from "vitest";
import { canAddKey, filterCatalog, integrationStatus, keyLooksWrong, matchesSearch, providerGroup, type CatalogProvider } from "@/lib/ai-catalog";

const p = (o: Partial<CatalogProvider>): CatalogProvider => ({ id: o.slug ?? "x", slug: "x", name: "X", categories: [], protocol: "openai", auth_header: "bearer", catalogue_only: false, ...o });

describe("provider catalogue", () => {
  it("groups providers by their first known category, custom gateways separately", () => {
    expect(providerGroup(p({ categories: ["first_party"] }))).toBe("language");
    expect(providerGroup(p({ categories: ["aggregator"] }))).toBe("aggregator");
    expect(providerGroup(p({ categories: ["self_hosted"] }))).toBe("self_hosted");
    expect(providerGroup(p({ categories: ["first_party"], business_owned: true }))).toBe("custom");
  });

  it("labels integration status honestly", () => {
    expect(integrationStatus(p({ slug: "openai" }))).toBe("native");
    expect(integrationStatus(p({ slug: "groq" }))).toBe("compatible");
    expect(integrationStatus(p({ protocol: "anthropic", slug: "anthropic-claude" }))).toBe("native");
    expect(integrationStatus(p({ catalogue_only: true, categories: ["audio"] }))).toBe("listed");
    expect(integrationStatus(p({ catalogue_only: true, categories: ["self_hosted"] }))).toBe("setup");
  });

  it("only offers keys for providers with an address and adapter", () => {
    expect(canAddKey(p({}))).toBe(true);
    expect(canAddKey(p({ catalogue_only: true }))).toBe(false);
  });

  it("finds providers by alias (Claude, Grok, Google AI Studio)", () => {
    expect(matchesSearch(p({ slug: "anthropic-claude", name: "Anthropic Claude" }), "claude")).toBe(true);
    expect(matchesSearch(p({ slug: "xai", name: "xAI" }), "grok")).toBe(true);
    expect(matchesSearch(p({ slug: "google-gemini-api", name: "Google Gemini API" }), "google ai studio")).toBe(true);
    expect(matchesSearch(p({ slug: "groq", name: "Groq" }), "claude")).toBe(false);
  });

  it("lists connectable providers before catalogue-only ones", () => {
    const out = filterCatalog([p({ slug: "a", name: "Alpha", catalogue_only: true }), p({ slug: "z", name: "Zeta" })], "", "all");
    expect(out.map((x) => x.name)).toEqual(["Zeta", "Alpha"]);
    expect(filterCatalog([p({ slug: "a", catalogue_only: true })], "", "all", true)).toHaveLength(0);
  });

  it("warns (never blocks) when a key doesn't look like the provider's format", () => {
    expect(keyLooksWrong(p({ slug: "openai" }), "AIzaSyFoo")).toBe(true);
    expect(keyLooksWrong(p({ slug: "openai" }), "sk-proj-abc")).toBe(false);
    expect(keyLooksWrong(p({ slug: "deepseek" }), "anything")).toBe(false);
  });
});
