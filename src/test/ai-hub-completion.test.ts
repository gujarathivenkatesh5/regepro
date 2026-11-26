import { describe, expect, it } from "vitest";
import {
  capabilityAllowedForBusiness,
  CIRCUIT_BREAKER_THRESHOLD,
  isCircuitOpen,
  modelAllowedForBusiness,
  nextCircuitState,
  providerAllowedForBusiness,
  providerHealthStatus,
  redactErrorText,
  redactSecretHeaders,
  stripSecretHeaders,
} from "@/lib/ai-hub-rules";
import { buildStudioToolPrompt, STUDIO_TOOLS } from "@/lib/studio-prompts";

describe("AI Hub security & redaction", () => {
  it("masks secret-bearing headers and keeps non-secret headers", () => {
    const masked = redactSecretHeaders({ "x-api-key": "secret-123", "x-region": "ap-south-1", "X-Auth-Token": "tok-456" });
    expect(masked["x-api-key"]).toBe("••••••••");
    expect(masked["X-Auth-Token"]).toBe("••••••••");
    expect(masked["x-region"]).toBe("ap-south-1");
  });

  it("strips secret headers when duplicating a configuration", () => {
    const stripped = stripSecretHeaders({ "x-api-key": "secret-123", "x-org": "acme" });
    expect(stripped).toEqual({ "x-org": "acme" });
  });

  it("redacts bearer tokens, vendor keys, and secret query params from errors", () => {
    const raw = "Failed with Bearer abcdef1234567890 key sk-1234567890abcdef1234 and https://api.example.com?api_key=mysecret123";
    const clean = redactErrorText(raw);
    expect(clean).not.toContain("abcdef1234567890");
    expect(clean).not.toContain("sk-1234567890abcdef1234");
    expect(clean).not.toContain("mysecret123");
    expect(clean).toContain("[REDACTED]");
  });
});

describe("AI Hub circuit breaker & health status", () => {
  it("trips the circuit breaker at the failure threshold", () => {
    const now = 1_700_000_000_000;
    const first = nextCircuitState(0, now);
    expect(first.tripped).toBe(false);
    expect(first.circuit_open_until).toBeNull();
    const tripped = nextCircuitState(CIRCUIT_BREAKER_THRESHOLD - 1, now);
    expect(tripped.tripped).toBe(true);
    expect(isCircuitOpen(tripped.circuit_open_until, now + 1000)).toBe(true);
    expect(isCircuitOpen(tripped.circuit_open_until, now + 10 * 60_000)).toBe(false);
  });

  it("derives unified provider health statuses", () => {
    const now = 1_700_000_000_000;
    expect(providerHealthStatus({ active: false }, now)).toBe("disabled");
    expect(providerHealthStatus({ active: true, circuit_open_until: new Date(now + 60_000).toISOString() }, now)).toBe("failing");
    expect(providerHealthStatus({ active: true, consecutive_failures: 1 }, now)).toBe("degraded");
    expect(providerHealthStatus({ active: true, discovery_status: "unsupported" }, now)).toBe("discovery_unsupported");
    expect(providerHealthStatus({ active: true, last_test_ok: true }, now)).toBe("healthy");
    expect(providerHealthStatus({ active: true }, now)).toBe("untested");
  });
});

describe("Business AI allowlists", () => {
  it("allows everything when allowlists are empty and restricts when populated", () => {
    expect(providerAllowedForBusiness({ allowed_provider_ids: [] }, "p1")).toBe(true);
    expect(providerAllowedForBusiness({ allowed_provider_ids: ["p1"] }, "p1")).toBe(true);
    expect(providerAllowedForBusiness({ allowed_provider_ids: ["p1"] }, "p2")).toBe(false);
    expect(modelAllowedForBusiness({ allowed_model_ids: ["gpt-4o"] }, "gpt-4o")).toBe(true);
    expect(modelAllowedForBusiness({ allowed_model_ids: ["gpt-4o"] }, "claude-3")).toBe(false);
    expect(capabilityAllowedForBusiness({ allowed_capabilities: ["text"] }, "text")).toBe(true);
    expect(capabilityAllowedForBusiness({ allowed_capabilities: ["text"] }, "image")).toBe(false);
  });
});

describe("Studio AI tools prompts", () => {
  it("builds honest prompts for every new studio tool", () => {
    for (const t of STUDIO_TOOLS) {
      const prompt = buildStudioToolPrompt({ tool: t.id, businessName: "Pista House", category: "Bakery", location: "Hyderabad", input: "Sample input text", language: "English" });
      expect(prompt).toContain("Sample input text");
      expect(prompt).toContain("English");
    }
  });
});