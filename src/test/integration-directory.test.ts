import { describe, expect, it } from "vitest";
import { integrationStatus, searchIntegrations } from "@/lib/integration-directory";

describe("integration directory status", () => {
  it("shows Google as connected only after the business's own account is connected and a location chosen", () => {
    const google = searchIntegrations("Google Business Profile", "All categories")[0];
    expect(google).toBeDefined();
    if (!google) return;
    expect(integrationStatus(google, {}).tone).not.toBe("success");
    expect(integrationStatus(google, { googleConfigured: false }).label).toBe("Waiting for platform setup");
    expect(integrationStatus(google, { googleAvailable: true, googleLinked: false }).tone).not.toBe("success");
    expect(integrationStatus(google, { googleAvailable: true, googleLinked: true }).tone).toBe("success");
    expect(integrationStatus(google, { googleAvailable: true, googleLinked: true, googleCheckFailed: true }).tone).toBe("warning");
  });

  it("separates manual review links from business APIs and unsupported adapters", () => {
    const yelp = searchIntegrations("Yelp", "Review platforms")[0];
    const bedrock = searchIntegrations("AWS Bedrock", "AI providers")[0];
    expect(yelp).toBeDefined();
    expect(bedrock).toBeDefined();
    if (!yelp || !bedrock) return;
    expect(integrationStatus(yelp).label).toBe("Manual link / import");
    expect(integrationStatus(bedrock).label).toBe("No live adapter");
    expect(searchIntegrations("Tripadvisor", "Review platforms")).toHaveLength(1);
  });
});