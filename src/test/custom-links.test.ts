import { describe, expect, it } from "vitest";
import { filterPublicCustomLinks, normalizeCustomLinkUrl, validateCustomLinks, type CustomLinkRow } from "@/lib/custom-links";
import { buildWhatsAppShareUrl } from "@/lib/qr-share";

const baseLink = (overrides: Partial<CustomLinkRow> = {}): CustomLinkRow => ({
  title: "Our Website",
  url: "https://example.com",
  link_type: "website",
  custom_type: "",
  icon: "globe",
  display_order: 0,
  is_public: true,
  is_active: true,
  open_in_new_tab: true,
  ...overrides,
});

describe("custom links validation", () => {
  it("normalizes bare domains by adding https://", () => {
    expect(normalizeCustomLinkUrl("example.com/book")).toEqual({ ok: true, url: "https://example.com/book" });
  });

  it("rejects javascript: and data: URLs", () => {
    expect(normalizeCustomLinkUrl("javascript:alert(1)").ok).toBe(false);
    expect(normalizeCustomLinkUrl("data:text/html,<script>alert(1)</script>").ok).toBe(false);
  });

  it("rejects duplicate URLs and empty titles", () => {
    const dup = validateCustomLinks([baseLink({ title: "One" }), baseLink({ title: "Two" })]);
    expect(dup.ok).toBe(false);
    const empty = validateCustomLinks([baseLink({ title: "   " })]);
    expect(empty.ok).toBe(false);
  });

  it("filters out private or inactive links and sorts by display_order", () => {
    const out = filterPublicCustomLinks([
      baseLink({ title: "Second", url: "https://example.com/2", display_order: 2 }),
      baseLink({ title: "Hidden", url: "https://example.com/h", display_order: 0, is_public: false }),
      baseLink({ title: "Disabled", url: "https://example.com/d", display_order: 0, is_active: false }),
      baseLink({ title: "First", url: "https://example.com/1", display_order: 1 }),
    ]);
    expect(out.map((l) => l.title)).toEqual(["First", "Second"]);
  });
});

describe("QR WhatsApp share URL", () => {
  it("encodes the destination URL into a wa.me link", () => {
    const share = buildWhatsAppShareUrl("https://example.com/r/abc", "My Cafe");
    expect(share.startsWith("https://wa.me/?text=")).toBe(true);
    expect(decodeURIComponent(share)).toContain("https://example.com/r/abc");
    expect(decodeURIComponent(share)).toContain("My Cafe");
  });
});