import { describe, expect, it } from "vitest";
import { isPwaPreview, mayRegisterPwa } from "@/lib/pwa-context";

describe("offline app preview safety", () => {
  it.each(["localhost", "id-preview--project.lovable.app", "id-preview-6--project.lovable.app", "preview-abc123--shop.gpt-eng.com", "project--project-dev.lovable.app", "live.lovableproject-dev.com", "beta.lovable.dev", "live--68430528-a32c-4636-b4e7-56379525caed.workspace.lovable.app"])("rejects preview %s", (host) => {
    expect(isPwaPreview(host)).toBe(true);
    expect(mayRegisterPwa(true, host, false, false)).toBe(false);
  });
  it.each(["www.reviewgeniepro.in", "reviewgeniepro.app", "rudraads.lovable.app", "preview-v2--shop.example.com"])("allows published host %s", (host) => {
    expect(mayRegisterPwa(true, host, false, false)).toBe(true);
  });
  it("refuses development, embedded preview and the explicit kill switch", () => {
    expect(mayRegisterPwa(false, "reviewgeniepro.in", false, false)).toBe(false);
    expect(mayRegisterPwa(true, "reviewgeniepro.in", true, false)).toBe(false);
    expect(mayRegisterPwa(true, "reviewgeniepro.in", false, true)).toBe(false);
  });
});