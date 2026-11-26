import { describe, expect, it } from "vitest";
import { discoveredModelRows, discoverySaveErrorMessage, platformAiApproved, providerConnectionChanged } from "@/lib/ai-discovery-rules";
import { DEFAULT_ACCESS } from "@/lib/ai-hub-rules";

describe("own-key discovery and approvals", () => {
  it("defaults to own keys and never grants platform-funded AI implicitly", () => {
    expect(DEFAULT_ACCESS.allow_platform).toBe(false);
    expect(DEFAULT_ACCESS.allow_byok).toBe(true);
    expect(DEFAULT_ACCESS.preferred_mode).toBe("byok");
    expect(platformAiApproved({ allow_platform: true })).toBe(false);
  });
  it("requires recorded approval and honors its expiry", () => {
    const approval = { allow_platform: true, platform_approved_by: "admin", platform_approved_at: "2026-11-26T00:00:00Z", platform_approval_expires_at: "2026-11-27T00:00:00Z" };
    expect(platformAiApproved(approval, Date.parse("2026-11-26T12:00:00Z"))).toBe(true);
    expect(platformAiApproved(approval, Date.parse("2026-11-27T00:00:00Z"))).toBe(false);
    expect(platformAiApproved({ ...approval, allow_platform: false })).toBe(false);
  });
  it("discovers every unique model without activating any", () => {
    const ids = Array.from({ length: 1501 }, (_, i) => `model-${i}`);
    const rows = discoveredModelRows("provider", [...ids, "model-0"]);
    expect(rows).toHaveLength(1501);
    expect(rows.every((r) => r.status === "pending" && r.test_status === "untested")).toBe(true);
    expect(rows.at(-1)?.model_id).toBe("model-1500");
  });
  it("saves live and agent-style listings using model types accepted by the catalogue", () => {
    const rows = discoveredModelRows("provider", ["gpt-realtime", "deep-research-preview-04-2026"]);
    expect(rows.map((row) => row.model_type)).toEqual(["audio", "other"]);
  });
  it("explains model catalogue constraint failures without exposing provider row data", () => {
    expect(discoverySaveErrorMessage({ code: "23514", message: 'violates check constraint "ai_models_model_type_check"' }))
      .toBe("The provider returned a model type unsupported by the AI catalogue.");
    expect(discoverySaveErrorMessage({ code: "23514", message: 'violates check constraint "ai_models_model_id_check"' }))
      .toBe("The provider returned a model ID longer than the AI catalogue allows.");
    expect(discoverySaveErrorMessage({ code: "42501", message: "provider data must not be returned" }))
      .toBe("The discovered models could not be saved (database error 42501).");
  });
  it("invalidates verification for every request-affecting provider setting", () => {
    const before: Record<string, unknown> = {
      protocol: "openai", base_url: "https://api.example.com/v1", auth_header: "bearer", timeout_ms: 45000,
      max_retries: 1, default_model: "model-a", org_id: null, project_id: null, region: null, api_version: null,
      chat_path: null, models_path: null, extra_headers: { "x-org": "one" },
    };
    for (const field of ["protocol", "base_url", "auth_header", "timeout_ms", "max_retries", "default_model", "org_id", "project_id", "region", "api_version", "chat_path", "models_path", "extra_headers"]) {
      expect(providerConnectionChanged(before, { [field]: field === "extra_headers" ? { "x-org": "two" } : `changed-${field}` }), field).toBe(true);
    }
    expect(providerConnectionChanged(before, { extra_headers: { "x-org": "one" } })).toBe(false);
    expect(providerConnectionChanged(before, { name: "Display name only" })).toBe(false);
  });
});