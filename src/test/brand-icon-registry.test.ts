import { describe, expect, it } from "vitest";
import {
  BRAND_ICON_STYLES,
  findIndustryIcon,
  findModuleIcon,
  findSocialBrandIcon,
  INDUSTRY_GROUPS,
  INDUSTRY_ICON_DIRECTORY,
  MODULE_ICON_DIRECTORY,
  SOCIAL_BRAND_ICONS,
} from "@/lib/brand-icon-registry";

const EMOJI_RE = /\p{Extended_Pictographic}/u;

describe("brand-icon-registry", () => {
  it("covers all 12 industry groups with unique slugs and zero emojis", () => {
    expect(INDUSTRY_GROUPS).toHaveLength(12);
    expect(INDUSTRY_ICON_DIRECTORY.length).toBeGreaterThanOrEqual(130);
    const slugs = new Set(INDUSTRY_ICON_DIRECTORY.map((i) => i.slug));
    expect(slugs.size).toBe(INDUSTRY_ICON_DIRECTORY.length);
    for (const entry of INDUSTRY_ICON_DIRECTORY) {
      expect(entry.lucide).toBeTruthy();
      expect(entry.accentFrom).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(entry.accentTo).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(EMOJI_RE.test(entry.label)).toBe(false);
      expect(EMOJI_RE.test(entry.lucide)).toBe(false);
    }
  });

  it("maps every major module group and all 18 social/platform brand icons", () => {
    expect(MODULE_ICON_DIRECTORY.length).toBeGreaterThanOrEqual(45);
    expect(SOCIAL_BRAND_ICONS).toHaveLength(18);
    expect(BRAND_ICON_STYLES).toHaveLength(8);
    expect(findSocialBrandIcon("whatsapp")?.label).toBe("WhatsApp");
    expect(findSocialBrandIcon("gbp")?.officialIntegration).toBe(true);
    expect(findSocialBrandIcon("tiktok")?.officialIntegration).toBe(false);
  });

  it("always returns safe fallback icons for unknown keys", () => {
    expect(findIndustryIcon("unknown_biz_xyz").slug).toBe("other_custom");
    expect(findModuleIcon("nonexistent_module").key).toBe("overview");
  });
});
