import { describe, expect, it } from "vitest";
import { buildQrSvg } from "@/lib/qr-art";
import { staffArtTextColors, staffCardHtml, staffCardTextColor } from "@/lib/staff-qr-card";
import { sheetTextColor } from "@/components/smart-connect/print";

const design = { url: "https://reviewgeniepro.in/a/ABC123", colour: "#111827", message: "Scan to Review This Staff Member", bid: "Vishnu Dental", businessName: "Ravi", logoUrl: "", showLogo: false, platformLine: "Powered by Business Growth OS" };

describe("staff QR card text colours", () => {
  it("uses the chosen colour and falls back to the default for missing or invalid ones", () => {
    expect(staffCardTextColor({ name: "#B91C1C" }, "name")).toBe("#b91c1c");
    expect(staffCardTextColor({ name: "red; background:url(x)" }, "name")).toBe("#111827");
    expect(staffCardTextColor(undefined, "role")).toBe("#4b5563");
  });

  it("prints each text in its own colour without touching the QR modules", () => {
    const html = staffCardHtml({ name: "Ravi", role: "Hygienist", businessName: "Vishnu Dental", logoUrl: "", colors: { headline: "#1d4ed8", role: "#15803d" }, design: { ...design, textColors: staffArtTextColors({ name: "#7c3aed" }) } });
    expect(html).toContain('<h1 style="color:#1d4ed8">');
    expect(html).toContain('class="role" style="color:#15803d"');
    expect(html).toContain('fill="#7c3aed"');
    expect(html).toMatch(/<path d="[^"]+" fill="#111827"\/>/);
  });

  it("passes only chosen colours into the QR artwork", () => {
    expect(staffArtTextColors({ call: "#ea580c", headline: "#000000" })).toEqual({ message: "#ea580c" });
    const svg = buildQrSvg({ ...design, textColors: { platform: "#0e7490" } });
    expect(svg).toContain('fill="#0e7490"');
    expect(svg).toContain('fill="#555555"');
  });
});

describe("stock print sheet text colours", () => {
  it("keeps captions and codes black unless a valid colour is chosen", () => {
    expect(sheetTextColor({}, "caption")).toBe("#000000");
    expect(sheetTextColor({ code: "#1D4ED8" }, "code")).toBe("#1d4ed8");
    expect(sheetTextColor({ code: "blue" }, "code")).toBe("#000000");
  });
});
