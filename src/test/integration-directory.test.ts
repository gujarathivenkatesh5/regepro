import { describe, expect, it } from "vitest";
import { integrationStatus, searchIntegrations } from "@/lib/integration-directory";

describe("integration directory status", () => {
  it("only marks a Google profile connected when this business is actually linked", () => {
    const google = searchIntegrations("Google Business Profile", "All categories")[0];
    expect(google).toBeDefined();
    if (!google) return;
    expect(integrationStatus(google, { googleAvailable: true, googleLinked: false }).label).toBe("Platform account available");
    expect(integrationStatus(google, { googleAvailable: true, googleLinked: true }).label).toBe("Connected for this business");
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