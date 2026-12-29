import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BRAND, ICON_QUERY } from "@/lib/brand";
import { HIDE_BADGE_SCRIPT } from "@/lib/badge-script";
import { BRAND_LOGO_DATA_URL } from "@/components/brand/BrandQr";
import { brandSocialImageMeta, organizationLd, SITE_LOGO_URL, SITE_OG_IMAGE_URL } from "@/lib/seo";
import { renderErrorPage } from "@/lib/error-page";

describe("official ReviewGeniePro brand assets", () => {
  it("keeps every favicon, PWA, precomposed, and OG image asset present in public/", () => {
    const required = [
      "public/favicon.ico",
      "public/favicon.svg",
      "public/favicon-16x16.png",
      "public/favicon-32x32.png",
      "public/favicon-48x48.png",
      "public/apple-touch-icon.png",
      "public/apple-touch-icon-precomposed.png",
      "public/android-chrome-192x192.png",
      "public/android-chrome-512x512.png",
      "public/android-chrome-maskable-192x192.png",
      "public/android-chrome-maskable-512x512.png",
      "public/reviewgeniepro-logo.svg",
      "public/reviewgeniepro-logo-light.png",
      "public/reviewgeniepro-logo-dark.png",
      "public/reviewgeniepro-mark.png",
      "public/reviewgeniepro-mark-dark.png",
      `public${BRAND.ogImage}`,
    ];
    for (const file of required) {
      expect(existsSync(file), `${file} should exist`).toBe(true);
    }
  });

  it("versions every site.webmanifest icon URL with BRAND.iconVersion", () => {
    const manifest = JSON.parse(readFileSync("public/site.webmanifest", "utf8")) as {
      icons: Array<{ src: string }>;
    };
    expect(manifest.icons.length).toBeGreaterThanOrEqual(5);
    for (const icon of manifest.icons) {
      expect(icon.src.endsWith(ICON_QUERY), icon.src).toBe(true);
      const localPath = `public${icon.src.split("?")[0]}`;
      expect(existsSync(localPath), localPath).toBe(true);
    }
  });

  it("exposes official ReviewGeniePro logo and OG image metadata for SEO", () => {
    const org = organizationLd();
    expect(org.logo?.url).toBe(SITE_LOGO_URL);
    expect(org.image).toBe(SITE_OG_IMAGE_URL);
    const meta = brandSocialImageMeta();
    expect(meta.some((m) => m.property === "og:image" && m.content === SITE_OG_IMAGE_URL)).toBe(true);
    expect(meta.some((m) => m.name === "twitter:image" && m.content === SITE_OG_IMAGE_URL)).toBe(true);
  });

  it("uses the official ReviewGeniePro genie-lamp mark in BrandQr instead of the legacy sparkle or bubble icons", () => {
    const decoded = decodeURIComponent(BRAND_LOGO_DATA_URL);
    expect(decoded).not.toContain("#0891b2");
    expect(decoded).not.toContain("M143 88l14 28");
    expect(decoded).toContain("data:image/png;base64,");
  });

  it("strips Lovable badges and replaces injected Lovable favicon links, and brands the 500 error page", () => {
    expect(HIDE_BADGE_SCRIPT).toContain("lovable-badge");
    expect(HIDE_BADGE_SCRIPT).toContain(`link[rel*="icon"]`);
    expect(HIDE_BADGE_SCRIPT).toContain(`/favicon.svg${ICON_QUERY}`);
    const errHtml = renderErrorPage();
    expect(errHtml).toContain(`/favicon.ico${ICON_QUERY}`);
    expect(errHtml).toContain(`/favicon.svg${ICON_QUERY}`);
    expect(errHtml).toContain(`/apple-touch-icon-precomposed.png${ICON_QUERY}`);
    expect(errHtml).toContain(`/android-chrome-192x192.png${ICON_QUERY}`);
    expect(errHtml).not.toContain("M143 88l14 28");
  });
});
