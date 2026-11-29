import { describe, expect, it } from "vitest";
import { operationalQr, previousQrActive, permanentQrDeletionAllowed } from "@/lib/qr-lifecycle";

describe("QR lifecycle separation", () => {
  it("excludes deleted QR codes from every operational display", () => {
    expect(operationalQr({ deleted_at: "2026-11-29T00:00:00Z" })).toBe(false);
    expect(operationalQr({ deleted_at: null })).toBe(true);
  });
  it("excludes legacy removed and retired codes", () => {
    expect(operationalQr({ removed_at: "2026-11-29T00:00:00Z" })).toBe(false);
    expect(operationalQr({ retired_at: "2026-11-29T00:00:00Z" })).toBe(false);
  });
  it("keeps archived codes outside normal inventory", () => {
    expect(operationalQr({ archived_at: "2026-11-29T00:00:00Z" })).toBe(false);
  });
  it("never activates an inactive QR on restoration", () => {
    expect(previousQrActive(false)).toBe(false);
    expect(previousQrActive(true)).toBe(true);
    expect(previousQrActive(null)).toBe(false);
  });
  it("holds permanent deletion until a Master Admin and retention policy are present", () => {
    expect(permanentQrDeletionAllowed(true, false)).toBe(false);
    expect(permanentQrDeletionAllowed(false, true)).toBe(false);
    expect(permanentQrDeletionAllowed(true, true)).toBe(true);
  });
});