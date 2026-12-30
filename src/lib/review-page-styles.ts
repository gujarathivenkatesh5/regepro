// Universal Public Review Page Styles & Design Customization Registry.
// Pure, framework-agnostic rules shared by:
//   - Owner dashboard ("Public Review Page Design" tab + live preview)
//   - Public review route (/r/$businessId, QR codes, NFC links, location overrides)
//   - All 10 customer-facing style components (one shared AI review engine, zero duplication)
import { z } from "zod";
import { SAFE_FONTS } from "./theme-catalog";
import { customColorVars, hexToOklch, readableTextOn } from "./theme";
import { detectBrowserReviewUiLanguage } from "./review-page-config";
import { languagesFor, type ReviewSettings } from "./review-rules";
import { LOGO_BGS, LOGO_FITS, LOGO_PADDINGS, LOGO_SHAPES, LOGO_SIZES } from "./logo-adjust";

export const REVIEW_PAGE_STYLE_IDS = [
  "studio",
  "classic",
  "quick",
  "one_click",
  "step_by_step",
  "conversational",
  "cards",
  "emoji",
  "voice",
  "adaptive",
] as const;
export type ReviewPageStyleId = (typeof REVIEW_PAGE_STYLE_IDS)[number];

export const BACKGROUND_MODES = ["auto", "light", "dark", "gradient"] as const;
export type BackgroundMode = (typeof BACKGROUND_MODES)[number];

export const BUTTON_STYLES = ["pill", "rounded", "sharp", "gradient"] as const;
export type ButtonStyle = (typeof BUTTON_STYLES)[number];

export const CARD_STYLES = ["glass", "solid", "outlined", "soft"] as const;
export type CardStyle = (typeof CARD_STYLES)[number];

export const ANIMATION_PRESETS = ["none", "subtle", "smooth", "lively", "playful"] as const;
export type AnimationPreset = (typeof ANIMATION_PRESETS)[number];

export const TRANSITION_STYLES = ["fade", "slide", "zoom", "bounce"] as const;
export type TransitionStyle = (typeof TRANSITION_STYLES)[number];

export const ANIMATION_SPEEDS = ["fast", "normal", "relaxed"] as const;
export type AnimationSpeed = (typeof ANIMATION_SPEEDS)[number];

export const REVIEW_FOR_MODES = ["", "self", "someone"] as const;
export type ReviewForMode = (typeof REVIEW_FOR_MODES)[number];

export const REVIEW_FOR_RELATIONS = [
  "My child",
  "My mother",
  "My father",
  "My spouse / partner",
  "A family member",
  "A friend / colleague",
  "Other",
] as const;

/** Normalizes optional "Who is this review for?" fields for both client and server checks. */
export function resolveReviewFor(input: {
  mode?: string | null | undefined;
  relation?: string | null | undefined;
  note?: string | null | undefined;
}): { mode: "self" | "someone"; relation?: string } | null {
  if (input.mode === "self") return { mode: "self" };
  if (input.mode !== "someone") return null;
  const rel = (input.relation ?? "").trim();
  const note = (input.note ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (rel === "Other") {
    return note ? { mode: "someone", relation: note } : { mode: "someone" };
  }
  const allowed = (REVIEW_FOR_RELATIONS as readonly string[]).includes(rel) ? rel : "";
  if (allowed) return { mode: "someone", relation: allowed };
  return note ? { mode: "someone", relation: note } : { mode: "someone" };
}

export type ReviewPageStyleMeta = {
  id: ReviewPageStyleId;
  name: string;
  tagline: string;
  description: string;
  bestFor: string;
  speedLabel: string;
  highlights: readonly string[];
};

export const REVIEW_PAGE_STYLES: readonly ReviewPageStyleMeta[] = [
  {
    id: "studio",
    name: "Interactive Studio",
    tagline: "Own-words & voice first, guided single scroll",
    description:
      "The previous upgraded studio layout: quick-jump step pills, voice + phrase starters on top, 2-column service cards, progressive highlights and collapsible team credit.",
    bestFor: "All businesses wanting the complete single-page studio",
    speedLabel: "Previous",
    highlights: ["Voice & own-words hero", "Quick-jump step pills", "Progressive cards & team"],
  },
  {
    id: "classic",
    name: "Classic Form",
    tagline: "Everything visible on one clean page",
    description:
      "Displays services, highlights, optional team credit, own-words box, language options and AI draft writer together on one familiar scrollable layout.",
    bestFor: "Clinics, offices, services & detailed visits",
    speedLabel: "Familiar",
    highlights: ["Single scrollable view", "All optional fields visible", "Zero surprises"],
  },
  {
    id: "quick",
    name: "Quick Review",
    tagline: "Fastest path from scan to draft",
    description:
      "A minimal one-screen sprint with essential quick taps, a short note box, compact language switch and an instant AI review button.",
    bestFor: "Busy counters, cafes, takeaways & retail",
    speedLabel: "10 sec",
    highlights: ["Ultra-low scrolling", "Instant quick taps", "Optional extras tucked away"],
  },
  {
    id: "one_click",
    name: "One-Click Review",
    tagline: "Tap once for a fast, natural AI draft",
    description:
      "Built for maximum speed: after picking stars, customers tap one prominent button (or an owner-set quick vibe) to draft a genuine overall-experience review immediately, with optional details tucked below.",
    bestFor: "High-footfall counters, walk-ins, events & mobile QR scans",
    speedLabel: "1 click",
    highlights: ["Single-tap generation", "Owner-managed vibe chips", "Optional details drawer"],
  },
  {
    id: "step_by_step",
    name: "Step-by-Step Interactive",
    tagline: "One joyful question at a time",
    description:
      "Guides customers through focused cards with an animated progress bar, Back/Next/Skip buttons, quick-jump pills and a review recipe summary.",
    bestFor: "Salons, studios, showrooms & most businesses",
    speedLabel: "Balanced",
    highlights: ["Animated progress bar", "Skippable focused cards", "Review recipe summary"],
  },
  {
    id: "conversational",
    name: "Conversational AI",
    tagline: "Feels like chatting with a friendly host",
    description:
      "Turns review collection into a natural chat thread with quick-reply chips, typed answers and voice notes — no stiff form boxes.",
    bestFor: "Boutiques, hospitality, coaching & creators",
    speedLabel: "Friendly",
    highlights: ["Chat-bubble flow", "Quick-reply chips", "Type or speak naturally"],
  },
  {
    id: "cards",
    name: "Interactive Cards",
    tagline: "Visual icon cards & rich touch selection",
    description:
      "Big tactile icon cards, expandable sub-option pills, visual highlight tiles and avatar team cards built for effortless thumb tapping.",
    bestFor: "Restaurants, jewellery, spas, events & retail",
    speedLabel: "Visual",
    highlights: ["Large icon cards", "Multi-select highlights", "Thumb-friendly grid"],
  },
  {
    id: "emoji",
    name: "Emoji & Reaction",
    tagline: "Tap reactions & mood icons in seconds",
    description:
      "Playful visual satisfaction icons and contextual follow-up reaction pills make sharing feedback effortless and expressive.",
    bestFor: "Youth brands, F&B, fitness & walk-in stores",
    speedLabel: "Playful",
    highlights: ["Reaction icon picker", "Smart follow-up chips", "High engagement"],
  },
  {
    id: "voice",
    name: "Voice Review",
    tagline: "Speak naturally, edit text, draft with AI",
    description:
      "Leads with a prominent microphone recorder and live editable transcript, with seamless text fallback when a mic is unavailable or denied.",
    bestFor: "Hands-busy visitors, seniors & regional speakers",
    speedLabel: "Hands-free",
    highlights: ["Speech-to-text hero", "Editable transcript", "Text fallback always ready"],
  },
  {
    id: "adaptive",
    name: "Adaptive AI Journey",
    tagline: "Dynamically shapes itself to each visit",
    description:
      "Chooses the smartest mix of quick taps, cards, voice prompts and short follow-ups based on business type, rating, catalog size and answers.",
    bestFor: "Multi-service brands & diverse customer groups",
    speedLabel: "Smart",
    highlights: ["Context-aware flow", "Skips redundant steps", "Adapts to every rating"],
  },
];

export const DEFAULT_REVIEW_PAGE_STYLE: ReviewPageStyleId = "step_by_step";

const HEX_RE = /^#[0-9a-f]{6}$/i;
const SAFE_HTTPS_RE = /^https:\/\/[^\s<>"]+$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ALLOWED_REVIEW_FONTS = ["", ...SAFE_FONTS] as const;

export const customDesignSchema = z.object({
  primaryColor: z.string().regex(HEX_RE).or(z.literal("")).catch(""),
  secondaryColor: z.string().regex(HEX_RE).or(z.literal("")).catch(""),
  backgroundMode: z.enum(BACKGROUND_MODES).catch("auto"),
  fontFamily: z.string().max(60).catch(""),
  buttonStyle: z.enum(BUTTON_STYLES).catch("rounded"),
  cardStyle: z.enum(CARD_STYLES).catch("glass"),
  welcomeTitle: z.string().max(120).catch(""),
  welcomeSubtitle: z.string().max(200).catch(""),
  coverImageUrl: z.string().max(500).catch(""),
  showLogo: z.boolean().catch(true),
  /** Owner-managed non-destructive logo framing adjustments (stored safely inside pageDesign JSON). */
  logoShape: z.enum(LOGO_SHAPES).catch("rounded"),
  logoFit: z.enum(LOGO_FITS).catch("contain"),
  logoSize: z.enum(LOGO_SIZES).catch("md"),
  logoPadding: z.enum(LOGO_PADDINGS).catch("none"),
  logoBg: z.enum(LOGO_BGS).catch("auto"),
  logoBorder: z.boolean().catch(true),
  logoShadow: z.boolean().catch(true),
  logoZoom: z.number().min(70).max(160).catch(100),
  logoOffsetX: z.number().min(-30).max(30).catch(0),
  logoOffsetY: z.number().min(-30).max(30).catch(0),
  /** True by default (matches existing businesses): auto-detect pre-selects, customers can switch inside owner's allowed list. */
  allowCustomerLanguageChoice: z.boolean().catch(true),
  /** Off by default: when enabled by the owner, asks whether the visit/service was for myself or someone else. */
  askReviewFor: z.boolean().catch(false),
  /** Owner-customizable review page animation & transition settings (zero migration; safe defaults). */
  animationPreset: z.enum(ANIMATION_PRESETS).catch("smooth"),
  transitionStyle: z.enum(TRANSITION_STYLES).catch("slide"),
  animationSpeed: z.enum(ANIMATION_SPEEDS).catch("normal"),
  starAnimation: z.boolean().catch(true),
  staggerItems: z.boolean().catch(true),
  buttonShimmer: z.boolean().catch(true),
  ambientGlow: z.boolean().catch(true),
});

export type ReviewPageCustomDesign = z.infer<typeof customDesignSchema>;

export const DEFAULT_CUSTOM_DESIGN: ReviewPageCustomDesign = {
  primaryColor: "",
  secondaryColor: "",
  backgroundMode: "auto",
  fontFamily: "",
  buttonStyle: "rounded",
  cardStyle: "glass",
  welcomeTitle: "",
  welcomeSubtitle: "",
  coverImageUrl: "",
  showLogo: true,
  logoShape: "rounded",
  logoFit: "contain",
  logoSize: "md",
  logoPadding: "none",
  logoBg: "auto",
  logoBorder: true,
  logoShadow: true,
  logoZoom: 100,
  logoOffsetX: 0,
  logoOffsetY: 0,
  allowCustomerLanguageChoice: true,
  askReviewFor: false,
  animationPreset: "smooth",
  transitionStyle: "slide",
  animationSpeed: "normal",
  starAnimation: true,
  staggerItems: true,
  buttonShimmer: true,
  ambientGlow: true,
};

export const ONE_CLICK_PRESETS_MAX = 8;

export const oneClickConfigSchema = z.object({
  headline: z.string().max(100).catch("Generate your review in 1 click"),
  subtitle: z.string().max(200).catch("Skip the typing — tap once for a fast, natural draft matched to your rating."),
  buttonLabel: z.string().max(60).catch("Generate review now"),
  /** Owner-managed quick-tap vibe pills; tapping any pill generates a review in 1 click using that vibe. */
  quickVibes: z.array(z.unknown()).catch([]),
  /** Show an expandable drawer below the button so customers can still add services, highlights or staff if they want. */
  showOptionalDetails: z.boolean().catch(true),
  /** Show compact Language / Length / Tone controls directly inside the One-Click card. */
  showOptionsBar: z.boolean().catch(true),
  /** Optional owner tone/length default specifically for One-Click mode (empty = inherit AI review settings). */
  defaultTone: z.string().max(32).catch(""),
  defaultLength: z.string().max(32).catch(""),
});

export type OneClickConfig = {
  headline: string;
  subtitle: string;
  buttonLabel: string;
  quickVibes: string[];
  showOptionalDetails: boolean;
  showOptionsBar: boolean;
  defaultTone: string;
  defaultLength: string;
};

export const DEFAULT_ONE_CLICK_CONFIG: OneClickConfig = {
  headline: "Generate your review in 1 click",
  subtitle: "Skip the typing — tap once for a fast, natural draft matched to your rating.",
  buttonLabel: "Generate review now",
  quickVibes: [],
  showOptionalDetails: true,
  showOptionsBar: true,
  defaultTone: "",
  defaultLength: "",
};

export const ORDER_REVIEW_BEHAVIORS = ["match_style", "dishes_and_keywords", "dishes_only"] as const;
export type OrderReviewBehavior = (typeof ORDER_REVIEW_BEHAVIORS)[number];
export const ORDER_REVIEW_KEYWORDS_MAX = 12;

export const DEFAULT_ORDER_KEYWORD_SUGGESTIONS = [
  "Freshly prepared",
  "Authentic taste",
  "Generous portions",
  "Neat packaging",
  "Timely service",
  "Value for money",
] as const;

export const orderReviewConfigSchema = z.object({
  /** Auto-select ordered items when a customer opens the review link after placing an order (?order=...&t=...). */
  autoSelectOrderedItems: z.boolean().catch(true),
  /** Controls how additional keywords are pre-populated alongside ordered items. */
  behavior: z.enum(ORDER_REVIEW_BEHAVIORS).catch("match_style"),
  /** Owner-managed additional keywords for post-order reviews (customers can always add or remove). */
  additionalKeywords: z.array(z.unknown()).catch([]),
});

export type OrderReviewConfig = {
  autoSelectOrderedItems: boolean;
  behavior: OrderReviewBehavior;
  additionalKeywords: string[];
};

export const DEFAULT_ORDER_REVIEW_CONFIG: OrderReviewConfig = {
  autoSelectOrderedItems: true,
  behavior: "match_style",
  additionalKeywords: [],
};

export function cleanOrderKeyword(raw: string): string {
  const clean = raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/["<>`{}[\]\\|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
  if (clean.length < 2) return "";
  if (/https?:\/\/|ignore\s+previous|system\s+prompt|act\s+as/i.test(clean)) return "";
  return clean;
}

/** Server- and client-safe gate: zero-selection one-click drafts are allowed only when the active style is `one_click`. */
export function allowOneClickBypass(
  activeStyle: ReviewPageStyleId,
  oneClickRequested?: boolean | null,
): boolean {
  return Boolean(oneClickRequested) && activeStyle === "one_click";
}

export type ReviewPageDesignConfig = {
  style: ReviewPageStyleId;
  locationOverrides: Record<string, ReviewPageStyleId>;
  custom: ReviewPageCustomDesign;
  oneClick: OneClickConfig;
  orderReview: OrderReviewConfig;
};

export const DEFAULT_PAGE_DESIGN: ReviewPageDesignConfig = {
  style: DEFAULT_REVIEW_PAGE_STYLE,
  locationOverrides: {},
  custom: DEFAULT_CUSTOM_DESIGN,
  oneClick: DEFAULT_ONE_CLICK_CONFIG,
  orderReview: DEFAULT_ORDER_REVIEW_CONFIG,
};

const isStyleId = (v: unknown): v is ReviewPageStyleId =>
  typeof v === "string" && (REVIEW_PAGE_STYLE_IDS as readonly string[]).includes(v);

/** Safely parses persisted pageDesign JSON; unknown/invalid fields fall back cleanly to defaults. */
export function parsePageDesign(raw: unknown): ReviewPageDesignConfig {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const style: ReviewPageStyleId = isStyleId(o["style"]) ? o["style"] : DEFAULT_REVIEW_PAGE_STYLE;

  const overrides: Record<string, ReviewPageStyleId> = {};
  const rawOverrides = o["locationOverrides"];
  if (rawOverrides && typeof rawOverrides === "object" && !Array.isArray(rawOverrides)) {
    let count = 0;
    for (const [k, v] of Object.entries(rawOverrides as Record<string, unknown>)) {
      if (count >= 100) break;
      if (UUID_RE.test(k) && isStyleId(v)) {
        overrides[k] = v;
        count++;
      }
    }
  }

  const rawCustom =
    o["custom"] && typeof o["custom"] === "object"
      ? (o["custom"] as Record<string, unknown>)
      : {};
  const parsedCustom = customDesignSchema.parse(rawCustom);
  const safeFont = (ALLOWED_REVIEW_FONTS as readonly string[]).includes(parsedCustom.fontFamily)
    ? parsedCustom.fontFamily
    : "";
  const safeCover = SAFE_HTTPS_RE.test(parsedCustom.coverImageUrl.trim())
    ? parsedCustom.coverImageUrl.trim()
    : "";

  const rawOneClick =
    o["oneClick"] && typeof o["oneClick"] === "object" && !Array.isArray(o["oneClick"])
      ? (o["oneClick"] as Record<string, unknown>)
      : {};
  const parsedOneClick = oneClickConfigSchema.parse(rawOneClick);
  const cleanVibes = [
    ...new Set(
      parsedOneClick.quickVibes
        .filter((v): v is string => typeof v === "string")
        .map((v) => v.trim().slice(0, 60))
        .filter(Boolean),
    ),
  ].slice(0, ONE_CLICK_PRESETS_MAX);

  const rawOrderReview =
    o["orderReview"] && typeof o["orderReview"] === "object" && !Array.isArray(o["orderReview"])
      ? (o["orderReview"] as Record<string, unknown>)
      : {};
  const parsedOrderReview = orderReviewConfigSchema.parse(rawOrderReview);
  const cleanOrderKeywords = [
    ...new Set(
      parsedOrderReview.additionalKeywords
        .filter((v): v is string => typeof v === "string")
        .map(cleanOrderKeyword)
        .filter(Boolean),
    ),
  ].slice(0, ORDER_REVIEW_KEYWORDS_MAX);

  return {
    style,
    locationOverrides: overrides,
    custom: {
      ...parsedCustom,
      primaryColor: parsedCustom.primaryColor.toLowerCase(),
      secondaryColor: parsedCustom.secondaryColor.toLowerCase(),
      fontFamily: safeFont,
      coverImageUrl: safeCover,
    },
    oneClick: {
      ...parsedOneClick,
      headline: parsedOneClick.headline.trim() || DEFAULT_ONE_CLICK_CONFIG.headline,
      subtitle: parsedOneClick.subtitle.trim(),
      buttonLabel: parsedOneClick.buttonLabel.trim() || DEFAULT_ONE_CLICK_CONFIG.buttonLabel,
      quickVibes: cleanVibes,
    },
    orderReview: {
      autoSelectOrderedItems: parsedOrderReview.autoSelectOrderedItems,
      behavior: parsedOrderReview.behavior,
      additionalKeywords: cleanOrderKeywords,
    },
  };
}

/** Resolves the active page style: location override if configured, otherwise the business's main style. */
export function resolveActiveStyle(
  design: ReviewPageDesignConfig | null | undefined,
  locationId?: string | null,
): ReviewPageStyleId {
  if (!design) return DEFAULT_REVIEW_PAGE_STYLE;
  if (locationId && isStyleId(design.locationOverrides[locationId])) {
    return design.locationOverrides[locationId]!;
  }
  return isStyleId(design.style) ? design.style : DEFAULT_REVIEW_PAGE_STYLE;
}

export function getStyleMeta(id: ReviewPageStyleId): ReviewPageStyleMeta {
  return REVIEW_PAGE_STYLES.find((s) => s.id === id) ?? REVIEW_PAGE_STYLES.find((s) => s.id === DEFAULT_REVIEW_PAGE_STYLE) ?? REVIEW_PAGE_STYLES[0]!;
}

/**
 * Automatically chooses the customer's review language strictly inside the owner's allowed list
 * so visitors are never asked manually unless the owner enables the picker.
 */
export function detectCustomerLanguage(
  settings: ReviewSettings,
  browserLocales: readonly string[] = [],
): string {
  const allowed = languagesFor(settings);
  if (!allowed.length) return settings.defaultLanguage || "English";
  if (allowed.length === 1) return allowed[0]!;

  // Honor an explicit non-English owner default first.
  const ownerDefault = settings.defaultLanguage;
  if (ownerDefault && ownerDefault !== "English" && allowed.includes(ownerDefault)) {
    return ownerDefault;
  }

  // Otherwise auto-detect from browser locales strictly within owner-permitted languages.
  for (const locale of browserLocales) {
    const candidate = detectBrowserReviewUiLanguage(locale);
    if (candidate && allowed.includes(candidate)) return candidate;
  }

  return allowed.includes(ownerDefault) ? ownerDefault : allowed[0]!;
}

/** Suggests a sensible default style for any business category (no single industry hardcoded as exclusive). */
export function categoryDefaultStyle(
  businessType?: string | null,
  industryCategory?: string | null,
): ReviewPageStyleId {
  const key = `${(businessType ?? "").trim().toLowerCase()} ${(industryCategory ?? "").trim().toLowerCase()}`;
  if (/\b(food_beverage|cafe|bakery|restaurant|quick_service|retail_ecommerce)\b/.test(key)) return "cards";
  if (/\b(healthcare_wellness|legal_notary|government_public|finance_banking)\b/.test(key)) return "classic";
  if (/\b(hospitality|travel_tourism|education_coaching|business_professional)\b/.test(key)) return "conversational";
  if (/\b(sports_fitness|events_entertainment)\b/.test(key)) return "emoji";
  if (/\b(home_services_repairs|automotive|rentals_leasing)\b/.test(key)) return "quick";
  return DEFAULT_REVIEW_PAGE_STYLE;
}

/** Builds scoped inline CSS variables for the review page wrapper using the single theme engine. */
export function reviewDesignCssVars(custom: ReviewPageCustomDesign): Record<string, string> {
  const vars: Record<string, string> = {};
  const colors: { primary?: string; secondary?: string } = {};
  if (HEX_RE.test(custom.primaryColor)) colors.primary = custom.primaryColor;
  if (HEX_RE.test(custom.secondaryColor)) colors.secondary = custom.secondaryColor;
  Object.assign(vars, customColorVars(colors));

  if (custom.primaryColor && custom.secondaryColor && HEX_RE.test(custom.primaryColor) && HEX_RE.test(custom.secondaryColor)) {
    const p = hexToOklch(custom.primaryColor);
    const s = hexToOklch(custom.secondaryColor);
    if (p && s) {
      vars["--gradient-brand"] = `linear-gradient(125deg, ${p}, ${s})`;
      vars["--primary-foreground"] = readableTextOn(custom.primaryColor);
    }
  }
  if (custom.fontFamily && (ALLOWED_REVIEW_FONTS as readonly string[]).includes(custom.fontFamily)) {
    vars["--rgp-review-font"] = `"${custom.fontFamily}", ui-sans-serif, system-ui, sans-serif`;
  }
  return vars;
}

export function cardSurfaceClass(style: CardStyle): string {
  switch (style) {
    case "solid":
      return "bg-card border border-border shadow-md";
    case "outlined":
      return "bg-background/95 border-2 border-border shadow-none";
    case "soft":
      return "bg-surface-alt border border-border/40 shadow-xs";
    case "glass":
    default:
      return "glass border border-primary/20 shadow-sm";
  }
}

export function buttonAppearanceClass(style: ButtonStyle): string {
  switch (style) {
    case "pill":
      return "rounded-full";
    case "sharp":
      return "rounded-md";
    case "gradient":
      return "rounded-2xl shadow-glow";
    case "rounded":
    default:
      return "rounded-2xl";
  }
}

/** Scoped DOM data attributes driving owner-customized review page animations & transitions. */
export function reviewMotionAttrs(custom: ReviewPageCustomDesign) {
  return {
    "data-rgp-motion": custom.animationPreset,
    "data-rgp-transition": custom.transitionStyle,
    "data-rgp-speed": custom.animationSpeed,
    "data-rgp-stars": custom.starAnimation ? "on" : "off",
    "data-rgp-stagger": custom.staggerItems ? "on" : "off",
    "data-rgp-shimmer": custom.buttonShimmer ? "on" : "off",
    "data-rgp-glow": custom.ambientGlow ? "on" : "off",
  } as const;
}

export type AdaptiveStageMode = "reaction" | "cards" | "voice" | "chat" | "quick";

export type AdaptiveFlowPlan = {
  leadMode: AdaptiveStageMode;
  reason: string;
  stages: AdaptiveStageMode[];
  includeTeamStep: boolean;
  includeHighlightsStep: boolean;
};

/**
 * Pure universal planner for Style #9 ("Adaptive AI Journey").
 * Picks the optimal interaction mix dynamically from business context and current customer input,
 * avoiding redundant or irrelevant questions.
 */
export function adaptiveFlowPlan(input: {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
  rating: number;
  serviceCount: number;
  staffCount: number;
  checklistCount: number;
  hasExperienceText: boolean;
  selectedServiceCount: number;
  voiceSupported?: boolean;
}): AdaptiveFlowPlan {
  const bt = (input.businessType ?? "").trim().toLowerCase();
  const cat = (input.industryCategory ?? "").trim().toLowerCase();
  const stages: AdaptiveStageMode[] = [];

  let leadMode: AdaptiveStageMode = "cards";
  let reason = "Balanced visual flow tailored to your visit";

  if (input.rating > 0 && input.rating <= 2) {
    leadMode = input.voiceSupported ? "voice" : "chat";
    reason = "Focused listening flow so you can explain what went wrong easily";
    stages.push(leadMode);
    if (input.serviceCount > 0) stages.push("cards");
  } else if (input.serviceCount === 0 && input.checklistCount === 0) {
    leadMode = input.voiceSupported ? "voice" : "chat";
    reason = "Short conversation flow since no catalog selection is needed";
    stages.push(leadMode);
  } else if (
    /\b(food_beverage|retail_ecommerce|jewelry_accessories|beauty_personal_care|events_entertainment)\b/.test(
      `${bt} ${cat}`,
    )
  ) {
    leadMode = input.serviceCount >= 2 ? "cards" : "reaction";
    reason = "Visual quick-tap experience matched to this business category";
    stages.push(leadMode);
    if (leadMode === "cards") stages.push("reaction");
  } else if (
    /\b(healthcare_wellness|education_coaching|travel_tourism|business_professional_services|legal_notary_compliance)\b/.test(
      `${bt} ${cat}`,
    )
  ) {
    leadMode = "chat";
    reason = "Guided Q&A flow that keeps detailed experiences effortless";
    stages.push("chat");
    if (input.serviceCount > 0) stages.push("cards");
  } else if (input.serviceCount <= 4) {
    leadMode = "quick";
    reason = "Fast-track flow because this business has a concise offering list";
    stages.push("quick");
  } else {
    leadMode = "cards";
    reason = "Interactive selection flow adapted for a full service catalog";
    stages.push("cards", "reaction");
  }

  // Always end with a concise express/voice step if the customer hasn't typed yet and lead isn't voice/chat/quick.
  if (!input.hasExperienceText && !stages.includes("voice") && !stages.includes("chat") && !stages.includes("quick")) {
    stages.push("voice");
  }

  return {
    leadMode,
    reason,
    stages,
    includeTeamStep: input.staffCount > 0 && input.rating >= 3,
    includeHighlightsStep: input.checklistCount > 0 || input.selectedServiceCount > 0,
  };
}
