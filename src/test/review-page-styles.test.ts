import { describe, expect, it } from "vitest";
import { queryKeysForScope } from "@/lib/config-sync";
import { parseJourney } from "@/lib/review-journey";
import {
  adaptiveFlowPlan,
  allowOneClickBypass,
  categoryDefaultStyle,
  DEFAULT_ONE_CLICK_CONFIG,
  DEFAULT_PAGE_DESIGN,
  DEFAULT_REVIEW_PAGE_STYLE,
  detectCustomerLanguage,
  ONE_CLICK_PRESETS_MAX,
  parsePageDesign,
  resolveActiveStyle,
  resolveReviewFor,
  REVIEW_PAGE_STYLE_IDS,
  REVIEW_PAGE_STYLES,
  reviewDesignCssVars,
  reviewMotionAttrs,
} from "@/lib/review-page-styles";
import { buildReviewPrompt } from "@/lib/review-prompt";
import { DEFAULT_REVIEW_SETTINGS } from "@/lib/review-rules";

describe("public review page styles registry", () => {
  it("defines 10 distinct styles including previous Interactive Studio and One-Click Review", () => {
    expect(REVIEW_PAGE_STYLE_IDS).toHaveLength(10);
    expect(REVIEW_PAGE_STYLES).toHaveLength(10);
    expect(REVIEW_PAGE_STYLE_IDS).toContain("studio");
    expect(REVIEW_PAGE_STYLE_IDS).toContain("one_click");
    const ids = new Set(REVIEW_PAGE_STYLES.map((s) => s.id));
    expect(ids.size).toBe(10);
    for (const st of REVIEW_PAGE_STYLES) {
      expect(st.name.length).toBeGreaterThan(2);
      expect(st.description.length).toBeGreaterThan(20);
      expect(st.bestFor.length).toBeGreaterThan(5);
      expect(st.highlights.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("safely parses corrupt or partial settings and blocks unsafe URLs/fonts", () => {
    const locId = "11111111-2222-3333-4444-555555555555";
    const parsed = parsePageDesign({
      style: "invalid_style",
      locationOverrides: {
        [locId]: "voice",
        "not-a-uuid": "quick",
        "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee": "bogus",
      },
      custom: {
        primaryColor: "#26D9E8",
        secondaryColor: "red",
        backgroundMode: "neon",
        fontFamily: "Comic Evil Script",
        buttonStyle: "pill",
        cardStyle: "solid",
        coverImageUrl: "javascript:alert(1)",
        showLogo: false,
      },
    });
    expect(parsed.style).toBe(DEFAULT_REVIEW_PAGE_STYLE);
    expect(parsed.locationOverrides).toEqual({ [locId]: "voice" });
    expect(parsed.custom.primaryColor).toBe("#26d9e8");
    expect(parsed.custom.secondaryColor).toBe("");
    expect(parsed.custom.backgroundMode).toBe("auto");
    expect(parsed.custom.fontFamily).toBe("");
    expect(parsed.custom.buttonStyle).toBe("pill");
    expect(parsed.custom.cardStyle).toBe("solid");
    expect(parsed.custom.coverImageUrl).toBe("");
    expect(parsed.custom.showLogo).toBe(false);
  });

  it("inherits main business style unless a location override is configured", () => {
    const branchA = "11111111-1111-1111-1111-111111111111";
    const branchB = "22222222-2222-2222-2222-222222222222";
    const design = parsePageDesign({
      style: "cards",
      locationOverrides: { [branchA]: "voice" },
    });
    expect(resolveActiveStyle(design, null)).toBe("cards");
    expect(resolveActiveStyle(design, branchB)).toBe("cards");
    expect(resolveActiveStyle(design, branchA)).toBe("voice");
    expect(resolveActiveStyle(null, branchA)).toBe(DEFAULT_REVIEW_PAGE_STYLE);
  });

  it("round-trips pageDesign safely inside parseJourney without affecting star rules", () => {
    const j = parseJourney({
      ratingTitle: "Share your thoughts",
      stars: { 5: { first: "ai_review" } },
      pageDesign: {
        style: "conversational",
        custom: { primaryColor: "#5574ff", buttonStyle: "pill" },
      },
    });
    expect(j.ratingTitle).toBe("Share your thoughts");
    expect(j.pageDesign?.style).toBe("conversational");
    expect(j.pageDesign?.custom.buttonStyle).toBe("pill");
    const legacy = parseJourney({});
    expect(legacy.pageDesign).toEqual(DEFAULT_PAGE_DESIGN);
  });

  it("suggests universal category defaults and scoped CSS variables", () => {
    expect(categoryDefaultStyle("food_beverage")).toBe("cards");
    expect(categoryDefaultStyle("healthcare_wellness")).toBe("classic");
    expect(categoryDefaultStyle("travel_tourism")).toBe("conversational");
    expect(categoryDefaultStyle("home_services_repairs")).toBe("quick");
    expect(categoryDefaultStyle("photography_videography")).toBe("step_by_step");

    const vars = reviewDesignCssVars({
      ...DEFAULT_PAGE_DESIGN.custom,
      primaryColor: "#26d9e8",
      secondaryColor: "#5574ff",
      fontFamily: "Poppins",
    });
    expect(vars["--primary"]).toContain("oklch(");
    expect(vars["--gradient-brand"]).toContain("linear-gradient(");
    expect(vars["--rgp-review-font"]).toContain("Poppins");
  });

  it("adapts the Adaptive AI Journey plan to rating, category, and catalog size", () => {
    expect(
      adaptiveFlowPlan({
        businessType: "food_beverage",
        rating: 1,
        serviceCount: 10,
        staffCount: 4,
        checklistCount: 6,
        hasExperienceText: false,
        selectedServiceCount: 0,
        voiceSupported: true,
      }).leadMode,
    ).toBe("voice");

    expect(
      adaptiveFlowPlan({
        businessType: "healthcare_wellness",
        rating: 5,
        serviceCount: 5,
        staffCount: 3,
        checklistCount: 4,
        hasExperienceText: false,
        selectedServiceCount: 0,
      }).leadMode,
    ).toBe("chat");

    expect(
      adaptiveFlowPlan({
        businessType: "custom",
        rating: 5,
        serviceCount: 2,
        staffCount: 1,
        checklistCount: 2,
        hasExperienceText: false,
        selectedServiceCount: 0,
      }).leadMode,
    ).toBe("quick");
  });

  it("auto-detects customer language strictly inside owner-allowed settings", () => {
    // Existing & new businesses allow switching inside owner-permitted languages unless owner locks it off.
    expect(DEFAULT_PAGE_DESIGN.custom.allowCustomerLanguageChoice).toBe(true);
    // Single owner-chosen language always wins.
    expect(
      detectCustomerLanguage({ ...DEFAULT_REVIEW_SETTINGS, allowedLanguages: ["Telugu"] }, ["en-US"]),
    ).toBe("Telugu");
    // Explicit non-English owner default wins over browser locale.
    expect(
      detectCustomerLanguage({ ...DEFAULT_REVIEW_SETTINGS, defaultLanguage: "Hindi", allowedLanguages: ["English", "Hindi"] }, ["te-IN"]),
    ).toBe("Hindi");
    // Matches browser locale only when permitted by owner settings (Indian default blocks unopted French).
    expect(detectCustomerLanguage(DEFAULT_REVIEW_SETTINGS, ["fr-FR", "te-IN"])).toBe("Telugu");
    expect(detectCustomerLanguage(DEFAULT_REVIEW_SETTINGS, ["fr-FR"])).toBe("English");
    expect(
      detectCustomerLanguage({ ...DEFAULT_REVIEW_SETTINGS, allowedLanguages: ["English", "French"] }, ["fr-FR"]),
    ).toBe("French");
  });

  it("keeps public-review-design and public-review-config synced across config mutations", () => {
    for (const scope of ["journey", "ai_settings", "services", "team", "locations", "checklist", "all"] as const) {
      const keys = queryKeysForScope("BIZ-1", scope).map((k) => k[0]);
      expect(keys).toContain("public-review-design");
      expect(keys).toContain("public-review-config");
    }
  });

  it("parses and exposes owner-customizable animation and transition settings with safe defaults", () => {
    const legacy = parsePageDesign({});
    expect(legacy.custom.animationPreset).toBe("smooth");
    expect(legacy.custom.transitionStyle).toBe("slide");
    expect(legacy.custom.animationSpeed).toBe("normal");
    expect(legacy.custom.starAnimation).toBe(true);
    expect(legacy.custom.staggerItems).toBe(true);
    expect(legacy.custom.buttonShimmer).toBe(true);
    expect(legacy.custom.ambientGlow).toBe(true);

    const custom = parsePageDesign({
      custom: {
        animationPreset: "playful",
        transitionStyle: "bounce",
        animationSpeed: "fast",
        starAnimation: false,
        staggerItems: true,
        buttonShimmer: false,
        ambientGlow: false,
      },
    });
    expect(reviewMotionAttrs(custom.custom)).toEqual({
      "data-rgp-motion": "playful",
      "data-rgp-transition": "bounce",
      "data-rgp-speed": "fast",
      "data-rgp-stars": "off",
      "data-rgp-stagger": "on",
      "data-rgp-shimmer": "off",
      "data-rgp-glow": "off",
    });

    const invalid = parsePageDesign({
      custom: {
        animationPreset: "extreme_flash",
        transitionStyle: "spin_3d",
        animationSpeed: "ludicrous",
      },
    });
    expect(invalid.custom.animationPreset).toBe("smooth");
    expect(invalid.custom.transitionStyle).toBe("slide");
    expect(invalid.custom.animationSpeed).toBe("normal");
  });

  it("keeps askReviewFor owner-controlled (off by default) and passes perspective to the prompt", () => {
    expect(parsePageDesign({}).custom.askReviewFor).toBe(false);
    expect(parsePageDesign({ custom: { askReviewFor: true } }).custom.askReviewFor).toBe(true);
    expect(parsePageDesign({ custom: { askReviewFor: "yes" } }).custom.askReviewFor).toBe(false);

    expect(resolveReviewFor({ mode: "" })).toBeNull();
    expect(resolveReviewFor({ mode: "self" })).toEqual({ mode: "self" });
    expect(resolveReviewFor({ mode: "someone", relation: "My mother" })).toEqual({
      mode: "someone",
      relation: "My mother",
    });
    expect(resolveReviewFor({ mode: "someone", relation: "Other", note: "  my grandmother " })).toEqual({
      mode: "someone",
      relation: "my grandmother",
    });
    expect(resolveReviewFor({ mode: "someone", relation: "Injected value" })).toEqual({
      mode: "someone",
    });

    const basePrompt = {
      businessName: "Agape Dental Care",
      location: "Kurnool",
      businessType: "healthcare_wellness",
      isGenderSpecific: false,
      reviewerGender: "" as const,
      rating: 5,
      serviceName: "Dental Consultation",
      combinedServices: "Dental Consultation",
      serviceType: "one-time",
      serviceCategory: "Dental",
      staff: null,
      experience: "Very gentle visit",
      language: "English",
      tone: "natural" as const,
      length: "short" as const,
    };
    const withoutFor = buildReviewPrompt(basePrompt);
    expect(withoutFor).not.toContain("Who Received the Service");

    const selfPrompt = buildReviewPrompt({ ...basePrompt, reviewFor: { mode: "self" } });
    expect(selfPrompt).toContain("The reviewer themselves");

    const someonePrompt = buildReviewPrompt({
      ...basePrompt,
      reviewFor: { mode: "someone", relation: "My mother" },
    });
    expect(someonePrompt).toContain("Someone else (My mother)");
    expect(someonePrompt).toContain("NEVER claim the reviewer personally received the service");
  });

  it("supports owner-managed One-Click Review config and gates zero-selection drafts strictly to one_click", () => {
    const legacy = parsePageDesign({});
    expect(legacy.oneClick).toEqual(DEFAULT_ONE_CLICK_CONFIG);

    const parsed = parsePageDesign({
      style: "one_click",
      oneClick: {
        headline: "Instant Review",
        subtitle: "One tap and done",
        buttonLabel: "Write now",
        quickVibes: ["Fast & friendly", "Fast & friendly", "  Great quality ", "V3", "V4", "V5", "V6", "V7", "V8", "V9"],
        showOptionalDetails: false,
        showOptionsBar: false,
        defaultTone: "friendly",
        defaultLength: "short",
      },
    });
    expect(parsed.style).toBe("one_click");
    expect(parsed.oneClick.headline).toBe("Instant Review");
    expect(parsed.oneClick.quickVibes.length).toBeLessThanOrEqual(ONE_CLICK_PRESETS_MAX);
    expect(parsed.oneClick.quickVibes[0]).toBe("Fast & friendly");
    expect(parsed.oneClick.quickVibes[1]).toBe("Great quality");
    expect(parsed.oneClick.showOptionalDetails).toBe(false);
    expect(parsed.oneClick.showOptionsBar).toBe(false);

    expect(allowOneClickBypass("one_click", true)).toBe(true);
    expect(allowOneClickBypass("one_click", false)).toBe(false);
    expect(allowOneClickBypass("classic", true)).toBe(false);
    expect(allowOneClickBypass("quick", true)).toBe(false);

    const sparsePrompt = buildReviewPrompt({
      businessName: "Quick Cafe",
      location: "Hyderabad",
      businessType: "food_beverage",
      isGenderSpecific: false,
      reviewerGender: "" as const,
      rating: 5,
      serviceName: "",
      combinedServices: "",
      serviceType: "repeat",
      serviceCategory: "General",
      staff: null,
      experience: "",
      language: "English",
      tone: "natural" as const,
      length: "short" as const,
      oneClick: true,
    });
    expect(sparsePrompt).toContain("ONE-CLICK GENERAL VISIT MODE (STRICT)");
    expect(sparsePrompt).toContain("Do NOT invent specific services");
  });
});
