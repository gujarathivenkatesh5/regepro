import { describe, expect, it } from "vitest";
import { PROVIDER_REGISTRY, endpointProblem, filterRegistry, isCallable, registryEntry } from "@/lib/ai/provider-registry";

describe("AI provider registry", () => {
  it("has unique slugs and names", () => {
    expect(new Set(PROVIDER_REGISTRY.map((p) => p.slug)).size).toBe(PROVIDER_REGISTRY.length);
    expect(new Set(PROVIDER_REGISTRY.map((p) => p.name)).size).toBe(PROVIDER_REGISTRY.length);
  });
  it("gives every callable provider an https address and every listed one none", () => {
    for (const p of PROVIDER_REGISTRY) {
      if (isCallable(p)) expect(p.baseUrl).toMatch(/^https:\/\//);
      else expect(p.baseUrl).toBe("");
    }
  });
  it("presets are never self-contradictory", () => {
    for (const p of PROVIDER_REGISTRY.filter(isCallable)) expect(endpointProblem(p.protocol!, p.baseUrl)).toBeNull();
  });
  it("uses Google's native Gemini protocol with an API-key header", () => {
    const g = registryEntry("gemini")!;
    expect(g.protocol).toBe("gemini");
    expect(g.baseUrl).toBe("https://generativelanguage.googleapis.com/v1beta");
  });
  it("flags the Gemini address used with OpenAI sign-in", () => {
    expect(endpointProblem("openai", "https://generativelanguage.googleapis.com/v1beta")).toMatch(/Gemini protocol/);
    expect(endpointProblem("custom", "https://generativelanguage.googleapis.com/v1beta")).toMatch(/Gemini protocol/);
    expect(endpointProblem("openai", "https://generativelanguage.googleapis.com/v1beta/openai/")).toBeNull();
    expect(endpointProblem("gemini", "https://generativelanguage.googleapis.com/v1beta/openai")).toMatch(/OpenAI-style/);
  });
  it("rejects OpenAI authentication at the official Anthropic endpoint", () => {
    expect(endpointProblem("openai", "https://api.anthropic.com/v1")).toMatch(/Anthropic protocol/);
  });
  it("marks signed/per-account providers as directory-only", () => {
    for (const s of ["amazon-bedrock", "vertex-ai", "azure-openai"]) expect(isCallable(registryEntry(s)!)).toBe(false);
  });
  it("filters by search, category, integration and capability", () => {
    expect(filterRegistry(PROVIDER_REGISTRY, { search: "groq" }).map((p) => p.slug)).toEqual(["groq"]);
    expect(filterRegistry(PROVIDER_REGISTRY, { category: "video" }).every((p) => p.category === "video")).toBe(true);
    expect(filterRegistry(PROVIDER_REGISTRY, { integration: "native" }).map((p) => p.slug).sort()).toEqual(["anthropic", "gemini", "openai"]);
    expect(filterRegistry(PROVIDER_REGISTRY, { capability: "embeddings" }).some((p) => p.slug === "voyage")).toBe(true);
  });
});
