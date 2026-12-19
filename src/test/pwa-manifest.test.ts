import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("complete platform installation", () => {
  const manifest = JSON.parse(readFileSync("public/site.webmanifest", "utf8")) as { id: string; start_url: string; scope: string };

  it("launches the platform home rather than customer Wallet", () => {
    expect(manifest.start_url).toBe("/");
  });

  it("keeps the existing app identity and whole-platform scope", () => {
    expect(manifest.id).toBe("/");
    expect(manifest.scope).toBe("/");
  });
});