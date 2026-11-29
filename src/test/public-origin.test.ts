import { describe, expect, it } from "vitest";
import { PUBLISHED_ORIGIN, publicOriginFor } from "@/lib/public-origin";

describe("public links never use the login-protected preview address", () => {
  it("swaps the editor preview address for the live site", () => {
    expect(publicOriginFor("https://id-preview--29241ec2-4463-49f5-b153-add6bcbc5ca5.lovable.app")).toBe(PUBLISHED_ORIGIN);
    expect(publicOriginFor("https://29241ec2-4463-49f5-b153-add6bcbc5ca5.lovableproject.com")).toBe(PUBLISHED_ORIGIN);
    expect(publicOriginFor("http://localhost:8080")).toBe(PUBLISHED_ORIGIN);
  });
  it("uses the official domain for the published site and its aliases", () => {
    expect(PUBLISHED_ORIGIN).toBe("https://reviewgeniepro.in");
    expect(publicOriginFor("https://rudraads.lovable.app")).toBe("https://reviewgeniepro.in");
    expect(publicOriginFor("https://new-good.lovable.app")).toBe("https://reviewgeniepro.in");
    expect(publicOriginFor("https://www.reviewgeniepro.in")).toBe("https://reviewgeniepro.in");
    expect(publicOriginFor("https://reviewgeniepro.in/")).toBe("https://reviewgeniepro.in");
  });
  it("keeps other custom domains as is", () => {
    expect(publicOriginFor("https://reviews.example.com")).toBe("https://reviews.example.com");
  });
});
