// Enterprise Global Theme Catalog (120 curated themes across 7 collections)
// Extends src/lib/theme.ts — single centralized design-token engine (zero duplicate systems).
import {
  contrastRatio,
  customColorVars,
  type CustomColors,
  type Radius,
  type SidebarStyle,
} from "./theme";

export type ThemeCategory =
  "business" | "saas" | "luxury" | "dark" | "light" | "colorful" | "industry";
export type VisualEffect = "flat" | "shadow" | "elevated" | "glass" | "gradient" | "minimal";

export type ThemeTokens = {
  colors: Required<CustomColors>;
  fontFamily: string;
  headingFont: string;
  radius: Radius;
  sidebar: SidebarStyle;
  effect: VisualEffect;
};

export type ThemeDefinition = {
  id: string;
  name: string;
  category: ThemeCategory;
  industry?: string;
  mode: "light" | "dark";
  tokens: ThemeTokens;
};

export const THEME_CATEGORIES: { id: ThemeCategory; label: string }[] = [
  { id: "business", label: "Business" },
  { id: "saas", label: "Modern SaaS" },
  { id: "luxury", label: "Luxury" },
  { id: "dark", label: "Dark" },
  { id: "light", label: "Light" },
  { id: "colorful", label: "Colorful" },
  { id: "industry", label: "Industry" },
];

export const SAFE_FONTS = [
  "Inter",
  "Plus Jakarta Sans",
  "DM Sans",
  "Poppins",
  "Playfair Display",
  "Space Grotesk",
  "Sora",
  "JetBrains Mono",
] as const;

type Seed = [
  string,
  string,
  "light" | "dark",
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  VisualEffect?,
  (string | undefined)?,
  (string | undefined)?,
];

function build(cat: ThemeCategory, seeds: Seed[]): ThemeDefinition[] {
  return seeds.map(
    ([
      id,
      name,
      mode,
      primary,
      secondary,
      accent,
      background,
      card,
      foreground,
      border,
      effect,
      industry,
      font,
    ]) => ({
      id,
      name,
      category: cat,
      ...(industry ? { industry } : {}),
      mode,
      tokens: {
        colors: { primary, secondary, accent, background, card, foreground, border },
        fontFamily: font ?? "Inter",
        headingFont: font ?? "Inter",
        radius: cat === "luxury" ? "standard" : "rounded",
        sidebar: mode === "dark" ? "tinted" : "plain",
        effect: effect ?? (mode === "dark" ? "glass" : "shadow"),
      },
    }),
  );
}

export const THEME_CATALOG: ThemeDefinition[] = [
  // A. Professional Business Themes (10)
  ...build("business", [
    [
      "corp-blue",
      "Corporate Blue",
      "light",
      "#2563eb",
      "#1e3a8a",
      "#dbeafe",
      "#f8fafc",
      "#ffffff",
      "#0f172a",
      "#e2e8f0",
    ],
    [
      "exec-navy",
      "Executive Navy",
      "dark",
      "#3b82f6",
      "#1e293b",
      "#1e3a8a",
      "#0b1120",
      "#111827",
      "#f8fafc",
      "#243247",
    ],
    [
      "prof-slate",
      "Professional Slate",
      "light",
      "#334155",
      "#64748b",
      "#e2e8f0",
      "#f1f5f9",
      "#ffffff",
      "#0f172a",
      "#cbd5e1",
    ],
    [
      "biz-graphite",
      "Business Graphite",
      "dark",
      "#60a5fa",
      "#374151",
      "#1f2937",
      "#111318",
      "#1c2028",
      "#f3f4f6",
      "#2e3440",
    ],
    [
      "mod-indigo",
      "Modern Indigo",
      "light",
      "#4f46e5",
      "#312e81",
      "#e0e7ff",
      "#f8fafc",
      "#ffffff",
      "#111827",
      "#e2e8f0",
    ],
    [
      "ent-steel",
      "Enterprise Steel",
      "dark",
      "#38bdf8",
      "#334155",
      "#1e293b",
      "#0f172a",
      "#1e293b",
      "#f1f5f9",
      "#334155",
    ],
    [
      "trust-blue",
      "Trust Blue",
      "light",
      "#0277b3",
      "#0c4a6e",
      "#e0f2fe",
      "#f8fafc",
      "#ffffff",
      "#0f172a",
      "#cbd5e1",
    ],
    [
      "min-prof",
      "Minimal Professional",
      "light",
      "#18181b",
      "#52525b",
      "#f4f4f5",
      "#ffffff",
      "#fafafa",
      "#09090b",
      "#e4e4e7",
      "flat",
    ],
    [
      "exec-black",
      "Executive Black",
      "dark",
      "#f8fafc",
      "#3f3f46",
      "#27272a",
      "#09090b",
      "#141417",
      "#fafafa",
      "#27272a",
      "minimal",
    ],
    [
      "plat-biz",
      "Platinum Business",
      "light",
      "#475569",
      "#94a3b8",
      "#f1f5f9",
      "#f8fafc",
      "#ffffff",
      "#0f172a",
      "#cbd5e1",
    ],
  ]),
  // B. Modern SaaS Themes (10)
  ...build("saas", [
    [
      "saas-purple",
      "SaaS Purple",
      "dark",
      "#a855f7",
      "#3b0764",
      "#2e1065",
      "#0d0717",
      "#170e28",
      "#faf5ff",
      "#342054",
      "gradient",
    ],
    [
      "elec-indigo",
      "Electric Indigo",
      "dark",
      "#7375f2",
      "#1e1b4b",
      "#312e81",
      "#090a1a",
      "#131530",
      "#eef2ff",
      "#2d3262",
      "glass",
    ],
    [
      "ocean-grad",
      "Ocean Gradient",
      "dark",
      "#06b6d4",
      "#0e7490",
      "#164e63",
      "#041620",
      "#0a2534",
      "#ecfeff",
      "#1c4a61",
      "gradient",
    ],
    [
      "midnight-blue",
      "Midnight Blue",
      "dark",
      "#5182ef",
      "#1d4ed8",
      "#1e3a8a",
      "#060d1f",
      "#0f1b38",
      "#f8fafc",
      "#1e335c",
    ],
    [
      "aurora",
      "Aurora",
      "dark",
      "#2dd4bf",
      "#7c3aed",
      "#1e293b",
      "#07111a",
      "#101e2b",
      "#f0fdfa",
      "#1f3a4d",
      "gradient",
    ],
    [
      "mod-cyan",
      "Modern Cyan",
      "dark",
      "#26d9e8",
      "#5574ff",
      "#1e293b",
      "#0b1120",
      "#1e293b",
      "#f8fafc",
      "#334155",
      "glass",
    ],
    [
      "dig-violet",
      "Digital Violet",
      "dark",
      "#9164f6",
      "#4c1d95",
      "#2e1065",
      "#0c081a",
      "#191330",
      "#f5f3ff",
      "#33285e",
    ],
    [
      "neon-tech",
      "Neon Tech",
      "dark",
      "#22d3ee",
      "#a3e635",
      "#164e63",
      "#060b10",
      "#0e1720",
      "#ecfeff",
      "#1e3a4c",
      "elevated",
    ],
    [
      "future-glass",
      "Future Glass",
      "dark",
      "#60a5fa",
      "#818cf8",
      "#1e293b",
      "#0a0f1e",
      "#162038",
      "#f8fafc",
      "#2d3f64",
      "glass",
    ],
    [
      "grad-flow",
      "Gradient Flow",
      "light",
      "#7c3aed",
      "#ec4899",
      "#ede9fe",
      "#faf5ff",
      "#ffffff",
      "#1e1b4b",
      "#ddd6fe",
      "gradient",
    ],
  ]),
  // C. Premium Luxury Themes (10)
  ...build("luxury", [
    [
      "luxury-gold",
      "Luxury Gold",
      "dark",
      "#d4af37",
      "#78350f",
      "#2b2110",
      "#0c0a06",
      "#18140c",
      "#fef9e7",
      "#3f3218",
      "elevated",
      undefined,
      "Playfair Display",
    ],
    [
      "royal-black",
      "Royal Black",
      "dark",
      "#facc15",
      "#27272a",
      "#1f1c12",
      "#070707",
      "#121212",
      "#fafafa",
      "#2e2a1d",
      "minimal",
    ],
    [
      "champagne-gold",
      "Champagne Gold",
      "light",
      "#8c6b30",
      "#f3e8d2",
      "#faf4e6",
      "#fdfaf3",
      "#ffffff",
      "#271d0c",
      "#e5d5b5",
      "shadow",
      undefined,
      "Playfair Display",
    ],
    [
      "prem-emerald",
      "Premium Emerald",
      "dark",
      "#10b981",
      "#064e3b",
      "#065f46",
      "#051410",
      "#0b241d",
      "#ecfdf5",
      "#144537",
    ],
    [
      "royal-burgundy",
      "Royal Burgundy",
      "dark",
      "#e63f63",
      "#4c0519",
      "#881337",
      "#14050a",
      "#260b14",
      "#fff1f2",
      "#4f1829",
    ],
    [
      "plat-silver",
      "Platinum Silver",
      "light",
      "#64748b",
      "#e2e8f0",
      "#f1f5f9",
      "#f8fafc",
      "#ffffff",
      "#1e293b",
      "#cbd5e1",
    ],
    [
      "deep-bronze",
      "Deep Bronze",
      "dark",
      "#d97706",
      "#78350f",
      "#451a03",
      "#120a04",
      "#211308",
      "#fef3c7",
      "#4d2c12",
    ],
    [
      "midnight-gold",
      "Midnight Gold",
      "dark",
      "#fbbf24",
      "#1e293b",
      "#29200e",
      "#080c17",
      "#11192e",
      "#fffbeb",
      "#363120",
    ],
    [
      "luxury-ivory",
      "Luxury Ivory",
      "light",
      "#92400e",
      "#fef3c7",
      "#f5f0e6",
      "#faf8f3",
      "#ffffff",
      "#1c1917",
      "#e7e0d2",
    ],
    [
      "elegant-pearl",
      "Elegant Pearl",
      "light",
      "#6d28d9",
      "#ede9fe",
      "#f5f3ff",
      "#fcfbfe",
      "#ffffff",
      "#1e1b2e",
      "#e5dff5",
    ],
  ]),
  // D. Dark Themes (10)
  ...build("dark", [
    [
      "midnight",
      "Midnight",
      "dark",
      "#38bdf8",
      "#1e293b",
      "#0f172a",
      "#020617",
      "#0f172a",
      "#f8fafc",
      "#1e293b",
    ],
    [
      "deep-space",
      "Deep Space",
      "dark",
      "#818cf8",
      "#1e1b4b",
      "#171730",
      "#050510",
      "#0e0e22",
      "#e0e7ff",
      "#25254d",
    ],
    [
      "dark-graphite",
      "Dark Graphite",
      "dark",
      "#94a3b8",
      "#334155",
      "#1e293b",
      "#121214",
      "#1c1c20",
      "#f4f4f5",
      "#2d2d34",
    ],
    [
      "obsidian",
      "Obsidian",
      "dark",
      "#a78bfa",
      "#27272a",
      "#18181b",
      "#09090b",
      "#141418",
      "#fafafa",
      "#27272a",
    ],
    [
      "dark-ocean",
      "Dark Ocean",
      "dark",
      "#14b8a6",
      "#115e59",
      "#134e4a",
      "#041214",
      "#092124",
      "#f0fdfa",
      "#164044",
    ],
    [
      "dark-purple",
      "Dark Purple",
      "dark",
      "#c084fc",
      "#581c87",
      "#3b0764",
      "#0f0717",
      "#1c0e2b",
      "#faf5ff",
      "#3c1f5e",
    ],
    [
      "dark-emerald",
      "Dark Emerald",
      "dark",
      "#34d399",
      "#065f46",
      "#064e3b",
      "#06140f",
      "#0d261d",
      "#ecfdf5",
      "#164a37",
    ],
    [
      "carbon-black",
      "Carbon Black",
      "dark",
      "#22d3ee",
      "#262626",
      "#171717",
      "#0a0a0a",
      "#141414",
      "#f5f5f5",
      "#2a2a2a",
    ],
    [
      "dark-minimal",
      "Dark Minimal",
      "dark",
      "#e2e8f0",
      "#334155",
      "#1e293b",
      "#0f1115",
      "#161920",
      "#f8fafc",
      "#262b36",
      "flat",
    ],
    [
      "amoled-black",
      "AMOLED Black",
      "dark",
      "#26d9e8",
      "#171717",
      "#111111",
      "#000000",
      "#0a0a0a",
      "#ffffff",
      "#1f1f1f",
      "minimal",
    ],
  ]),
  // E. Light Themes (10)
  ...build("light", [
    [
      "pure-white",
      "Pure White",
      "light",
      "#2563eb",
      "#e2e8f0",
      "#f1f5f9",
      "#ffffff",
      "#ffffff",
      "#0f172a",
      "#e2e8f0",
      "flat",
    ],
    [
      "soft-ivory",
      "Soft Ivory",
      "light",
      "#b45309",
      "#fef3c7",
      "#fdf8ec",
      "#faf7f0",
      "#ffffff",
      "#292524",
      "#e7dfd0",
    ],
    [
      "cloud-white",
      "Cloud White",
      "light",
      "#0a78a9",
      "#e0f2fe",
      "#f0f9ff",
      "#f8fafc",
      "#ffffff",
      "#0f172a",
      "#e2e8f0",
    ],
    [
      "minimal-gray",
      "Minimal Gray",
      "light",
      "#3f3f46",
      "#e4e4e7",
      "#f4f4f5",
      "#f4f4f5",
      "#ffffff",
      "#18181b",
      "#d4d4d8",
      "flat",
    ],
    [
      "warm-sand",
      "Warm Sand",
      "light",
      "#9a3412",
      "#fed7aa",
      "#ffedd5",
      "#f7f3eb",
      "#ffffff",
      "#292524",
      "#e5dac9",
    ],
    [
      "soft-lavender",
      "Soft Lavender",
      "light",
      "#7c3aed",
      "#ede9fe",
      "#f5f3ff",
      "#f6f4fb",
      "#ffffff",
      "#1e1b4b",
      "#ddd6fe",
    ],
    [
      "arctic-blue",
      "Arctic Blue",
      "light",
      "#0274ae",
      "#bae6fd",
      "#e0f2fe",
      "#f0f7fc",
      "#ffffff",
      "#0c4a6e",
      "#cce3f2",
    ],
    [
      "mint-white",
      "Mint White",
      "light",
      "#048059",
      "#a7f3d0",
      "#d1fae5",
      "#f2faf6",
      "#ffffff",
      "#064e3b",
      "#cce9dc",
    ],
    [
      "clean-silver",
      "Clean Silver",
      "light",
      "#475569",
      "#cbd5e1",
      "#e2e8f0",
      "#f1f5f9",
      "#ffffff",
      "#0f172a",
      "#cbd5e1",
    ],
    [
      "modern-beige",
      "Modern Beige",
      "light",
      "#78350f",
      "#fde68a",
      "#f5ede0",
      "#f5f0e8",
      "#ffffff",
      "#292524",
      "#e0d5c3",
    ],
  ]),
  // F. Colorful Themes (10)
  ...build("colorful", [
    [
      "sunset",
      "Sunset",
      "light",
      "#c1490a",
      "#f43f5e",
      "#ffedd5",
      "#fff7ed",
      "#ffffff",
      "#431407",
      "#fed7aa",
      "gradient",
    ],
    [
      "coral",
      "Coral",
      "light",
      "#cf3650",
      "#fb7185",
      "#ffe4e6",
      "#fff5f6",
      "#ffffff",
      "#4c0519",
      "#fecdd3",
    ],
    [
      "tropical",
      "Tropical",
      "dark",
      "#14b8a6",
      "#f59e0b",
      "#134e4a",
      "#042022",
      "#083336",
      "#f0fdfa",
      "#135e63",
      "gradient",
    ],
    [
      "ocean-breeze",
      "Ocean Breeze",
      "light",
      "#077b97",
      "#06b6d4",
      "#cffafe",
      "#ecfeff",
      "#ffffff",
      "#164e63",
      "#a5f3fc",
    ],
    [
      "mint-fresh",
      "Mint Fresh",
      "light",
      "#0b825a",
      "#34d399",
      "#d1fae5",
      "#ecfdf5",
      "#ffffff",
      "#064e3b",
      "#a7f3d0",
    ],
    [
      "rose-pink",
      "Rose Pink",
      "light",
      "#d02571",
      "#f472b6",
      "#fce7f3",
      "#fdf2f8",
      "#ffffff",
      "#500724",
      "#fbcfe8",
    ],
    [
      "lavender-dream",
      "Lavender Dream",
      "light",
      "#9333ea",
      "#c084fc",
      "#f3e8ff",
      "#faf5ff",
      "#ffffff",
      "#3b0764",
      "#e9d5ff",
    ],
    [
      "peach",
      "Peach",
      "light",
      "#b55310",
      "#fdba74",
      "#ffedd5",
      "#fff7ed",
      "#ffffff",
      "#431407",
      "#fed7aa",
    ],
    [
      "forest-green",
      "Forest Green",
      "dark",
      "#22c55e",
      "#15803d",
      "#14532d",
      "#06160c",
      "#0c2817",
      "#f0fdf4",
      "#1b5330",
    ],
    [
      "vibrant-rainbow",
      "Vibrant Rainbow",
      "dark",
      "#ec4899",
      "#3b82f6",
      "#1e1b4b",
      "#0b0818",
      "#16112e",
      "#fdf4ff",
      "#382a6b",
      "gradient",
    ],
  ]),
  // G. Industry-Specific Themes (14)
  ...build("industry", [
    [
      "ind-restaurant",
      "Bistro & Restaurant",
      "dark",
      "#f59e0b",
      "#dc2626",
      "#2c1a12",
      "#120c08",
      "#1f150f",
      "#fef3c7",
      "#3d291c",
      "elevated",
      "Restaurant",
    ],
    [
      "ind-cafe",
      "Artisan Cafe",
      "light",
      "#92400e",
      "#d97706",
      "#fef3c7",
      "#faf6ef",
      "#ffffff",
      "#291807",
      "#e6d8c3",
      "shadow",
      "Cafe",
    ],
    [
      "ind-hotel",
      "Boutique Hotel",
      "dark",
      "#d4af37",
      "#1e293b",
      "#2a2315",
      "#0b0f19",
      "#141b2c",
      "#fef9e7",
      "#393322",
      "elevated",
      "Hotel",
      "Playfair Display",
    ],
    [
      "ind-salon",
      "Luxury Salon & Spa",
      "light",
      "#be185d",
      "#f9a8d4",
      "#fce7f3",
      "#fdf4f8",
      "#ffffff",
      "#3b0a22",
      "#f5d0e1",
      "shadow",
      "Salon",
    ],
    [
      "ind-clinic",
      "Clean Clinic",
      "light",
      "#0277b3",
      "#0d9488",
      "#e0f2fe",
      "#f4fafc",
      "#ffffff",
      "#0c3446",
      "#cce4ef",
      "flat",
      "Clinic",
    ],
    [
      "ind-hospital",
      "Care Hospital",
      "light",
      "#0369a1",
      "#16a34a",
      "#e0f2fe",
      "#f8fafc",
      "#ffffff",
      "#0f172a",
      "#cbd5e1",
      "flat",
      "Hospital",
    ],
    [
      "ind-jewellery",
      "Royal Jewellery",
      "dark",
      "#eab308",
      "#7c2d12",
      "#2b200a",
      "#0b0806",
      "#17110b",
      "#fefce8",
      "#423213",
      "elevated",
      "Jewellery",
      "Playfair Display",
    ],
    [
      "ind-supermarket",
      "Fresh Supermarket",
      "light",
      "#12823b",
      "#ea580c",
      "#dcfce7",
      "#f5fbf6",
      "#ffffff",
      "#052e16",
      "#bbf7d0",
      "shadow",
      "Supermarket",
    ],
    [
      "ind-retail",
      "Modern Retail",
      "light",
      "#4f46e5",
      "#ec4899",
      "#e0e7ff",
      "#f8fafc",
      "#ffffff",
      "#111827",
      "#e2e8f0",
      "shadow",
      "Retail",
    ],
    [
      "ind-gym",
      "Energy Gym & Fitness",
      "dark",
      "#84cc16",
      "#ef4444",
      "#1a2410",
      "#090d06",
      "#141d0d",
      "#f7fee7",
      "#2e421c",
      "elevated",
      "Gym",
    ],
    [
      "ind-education",
      "Academic Institute",
      "light",
      "#1d4ed8",
      "#f59e0b",
      "#dbeafe",
      "#f8fafc",
      "#ffffff",
      "#0f172a",
      "#cbd5e1",
      "shadow",
      "Education",
    ],
    [
      "ind-auto",
      "Auto Showroom",
      "dark",
      "#ef4444",
      "#64748b",
      "#2a1212",
      "#0a0c10",
      "#161a22",
      "#f8fafc",
      "#2d3544",
      "elevated",
      "Automotive",
    ],
    [
      "ind-realestate",
      "Prime Real Estate",
      "dark",
      "#0ea5e9",
      "#d4af37",
      "#142636",
      "#071019",
      "#102030",
      "#f0f9ff",
      "#223f59",
      "elevated",
      "Real Estate",
    ],
    [
      "ind-proservices",
      "Advisory & Legal",
      "light",
      "#1e3a8a",
      "#475569",
      "#dbeafe",
      "#f8fafc",
      "#ffffff",
      "#0f172a",
      "#cbd5e1",
      "flat",
      "Professional Services",
    ],
    // Extended Industry-Specific Themes (+10 -> 24)
    ["ind-royal-jewellery", "Royal Heirloom", "dark", "#d4af37", "#8a6d3b", "#2a2110", "#0c0a07", "#18130d", "#fbf5e6", "#3d301d", "elevated", "Fine Jewellery & Gems", "Playfair Display"],
    ["ind-bridal", "Bridal & Couture", "light", "#9d174d", "#b45309", "#fce7f3", "#fff7fa", "#ffffff", "#3b0a22", "#f5c2d7", "shadow", "Bridal & Fashion", "Playfair Display"],
    ["ind-dental", "Dental Studio", "light", "#0277b3", "#0d9488", "#e0f2fe", "#f4fbff", "#ffffff", "#082f49", "#bae6fd", "shadow", "Dental Clinic"],
    ["ind-vet", "Vet & Pet Care", "light", "#12823b", "#f97316", "#dcfce7", "#f6fcf7", "#ffffff", "#14331d", "#bbf7d0", "shadow", "Veterinary & Pets"],
    ["ind-pharmacy", "Modern Pharmacy", "light", "#0f766e", "#2563eb", "#ccfbf1", "#f3fdfa", "#ffffff", "#0d3b37", "#99f6e4", "flat", "Pharmacy & Wellness"],
    ["ind-coworking", "Coworking Loft", "light", "#a85c05", "#334155", "#fef3c7", "#faf8f5", "#ffffff", "#1c1917", "#e7e5e4", "shadow", "Coworking Space", "Plus Jakarta Sans"],
    ["ind-photo", "Photography Studio", "dark", "#e2e8f0", "#64748b", "#27272a", "#09090b", "#141417", "#fafafa", "#2e2e34", "minimal", "Photography & Video", "Space Grotesk"],
    ["ind-travel", "Travel & Holidays", "light", "#0369a1", "#ea580c", "#e0f2fe", "#f5fbff", "#ffffff", "#0c2d48", "#bae6fd", "gradient", "Travel & Tourism", "DM Sans"],
    ["ind-bakery", "Bakery & Patisserie", "light", "#b45309", "#be123c", "#ffedd5", "#fffaf5", "#ffffff", "#3b1d0a", "#fed7aa", "shadow", "Bakery & Cafe", "Playfair Display"],
    ["ind-ev-auto", "EV & Detailing", "dark", "#06b6d4", "#10b981", "#0f2a30", "#071014", "#0f1c22", "#ecfeff", "#1e3a46", "glass", "EV & Auto Detailing", "Sora"],
  ]),

  // Extended Business Themes (+6 -> 16)
  ...build("business", [
    ["biz-banking", "Private Banking", "light", "#1e40af", "#0f766e", "#dbeafe", "#f5f7fb", "#ffffff", "#0f172a", "#cbd5e1", "flat", undefined, "Plus Jakarta Sans"],
    ["biz-consulting", "Strategy Firm", "light", "#334155", "#0f766e", "#e2e8f0", "#f8fafc", "#ffffff", "#0f172a", "#cbd5e1", "minimal", undefined, "Inter"],
    ["biz-boardroom", "Executive Boardroom", "dark", "#60a5fa", "#475569", "#1e293b", "#0b1120", "#131c31", "#f1f5f9", "#24324f", "elevated", undefined, "Inter"],
    ["biz-civic", "Civic Sapphire", "light", "#1d4ed8", "#1e3a8a", "#e0e7ff", "#f6f8ff", "#ffffff", "#111827", "#c7d2fe", "shadow", undefined, "DM Sans"],
    ["biz-ledger", "Classic Ledger", "light", "#166534", "#374151", "#dcfce7", "#f7faf7", "#ffffff", "#142419", "#cbd5cb", "flat", undefined, "Inter"],
    ["biz-horizon", "Nordic Horizon", "light", "#0e7490", "#334155", "#cffafe", "#f4f9fb", "#ffffff", "#0f1e24", "#cbd5e1", "shadow", undefined, "Plus Jakarta Sans"],
  ]),

  // Extended Modern SaaS Themes (+6 -> 16)
  ...build("saas", [
    ["saas-linear", "Precision Slate", "dark", "#818cf8", "#5e61e5", "#1e1b4b", "#0b0d17", "#141728", "#eef2ff", "#282e4d", "glass", undefined, "Inter"],
    ["saas-vercel", "Monolith Crisp", "light", "#18181b", "#3f3f46", "#f4f4f5", "#fafafa", "#ffffff", "#09090b", "#e4e4e7", "minimal", undefined, "Inter"],
    ["saas-stripe", "Fintech Iris", "light", "#4f46e5", "#0ea5e9", "#e0e7ff", "#f7f8fc", "#ffffff", "#0a2540", "#dce3f2", "elevated", undefined, "Plus Jakarta Sans"],
    ["saas-copilot", "AI Spark", "dark", "#38bdf8", "#a855f7", "#172554", "#090e1c", "#111933", "#f0f9ff", "#22345e", "gradient", undefined, "Sora"],
    ["saas-notion", "Studio Paper", "light", "#2563eb", "#57534e", "#f5f5f4", "#fdfcfa", "#ffffff", "#1c1917", "#e7e5e4", "flat", undefined, "DM Sans"],
    ["saas-pulse", "Telemetry Teal", "dark", "#2dd4bf", "#38bdf8", "#134e4a", "#071316", "#0e2228", "#f0fdfa", "#1f424a", "glass", undefined, "Space Grotesk"],
  ]),

  // Extended Premium Luxury Themes (+6 -> 16)
  ...build("luxury", [
    ["lux-velvet-rose", "Velvet Rose", "dark", "#f472b6", "#d4af37", "#3b1729", "#12090e", "#20111a", "#fdf2f8", "#472539", "elevated", undefined, "Playfair Display"],
    ["lux-emerald-noir", "Emerald Noir", "dark", "#34d399", "#d4af37", "#102a22", "#07120e", "#10211a", "#ecfdf5", "#1f4234", "elevated", undefined, "Playfair Display"],
    ["lux-espresso", "Espresso Gold", "dark", "#eab308", "#a16207", "#2b2016", "#110c08", "#1d150f", "#fef9c3", "#3d2f22", "shadow", undefined, "Playfair Display"],
    ["lux-alabaster", "Alabaster Crest", "light", "#713f12", "#44403c", "#fef3c7", "#fbfaf7", "#ffffff", "#1c1917", "#e6dfd3", "minimal", undefined, "Playfair Display"],
    ["lux-sapphire-gold", "Sapphire Sovereign", "dark", "#fbbf24", "#3b82f6", "#172554", "#090f22", "#121b38", "#f8fafc", "#263663", "elevated", undefined, "Playfair Display"],
    ["lux-cashmere", "Warm Cashmere", "light", "#9a3412", "#78716c", "#ffedd5", "#fcf9f5", "#ffffff", "#292524", "#e7dfd5", "shadow", undefined, "DM Sans"],
  ]),

  // Extended Dark Themes (+6 -> 16)
  ...build("dark", [
    ["dark-oled", "True OLED", "dark", "#60a5fa", "#34d399", "#171717", "#000000", "#0e0e11", "#f8fafc", "#26262b", "minimal"],
    ["dark-tokyo", "Tokyo Night", "dark", "#7aa2f7", "#bb9af7", "#24283b", "#16161e", "#1f2335", "#c0caf5", "#3b4261", "glass", undefined, "JetBrains Mono"],
    ["dark-dracula", "Twilight Plum", "dark", "#bd93f9", "#ff79c6", "#342e4d", "#191a24", "#232533", "#f8f8f2", "#3e4157", "shadow"],
    ["dark-gruvbox", "Amber Terminal", "dark", "#fabd2f", "#83a598", "#3c3836", "#1d2021", "#282828", "#fbf1c7", "#504945", "flat", undefined, "JetBrains Mono"],
    ["dark-deep-forest", "Midnight Pine", "dark", "#4ade80", "#22d3ee", "#142e20", "#07110b", "#0e1e15", "#ecfdf5", "#1f3e2c", "glass"],
    ["dark-crimson-night", "Crimson Shadow", "dark", "#fb7185", "#f59e0b", "#38121b", "#11070a", "#1d0d12", "#fff1f2", "#451e28", "elevated"],
  ]),

  // Extended Light Themes (+6 -> 16)
  ...build("light", [
    ["light-linen", "Soft Linen", "light", "#4f46e5", "#64748b", "#eef2ff", "#faf8f4", "#ffffff", "#1e293b", "#e5e0d6", "flat"],
    ["light-arctic", "Arctic Frost", "light", "#0277b3", "#475569", "#e0f2fe", "#f4f9fc", "#ffffff", "#0f172a", "#d0e4f2", "shadow"],
    ["light-sage", "Botanical Sage", "light", "#2f6f4e", "#6b7280", "#e6f2ec", "#f5f9f6", "#ffffff", "#163022", "#cfe0d6", "shadow"],
    ["light-peach", "Warm Apricot", "light", "#c2410c", "#b45309", "#ffedd5", "#fff8f3", "#ffffff", "#3b1708", "#f6d5be", "shadow"],
    ["light-lavender", "Morning Lavender", "light", "#6d28d9", "#4f46e5", "#ede9fe", "#f8f5ff", "#ffffff", "#1f1235", "#ddd6fe", "shadow"],
    ["light-porcelain", "Crisp Porcelain", "light", "#0f766e", "#334155", "#f1f5f9", "#f9fbfc", "#ffffff", "#0f172a", "#dde5ec", "minimal"],
  ]),

  // Extended Colorful Themes (+6 -> 16)
  ...build("colorful", [
    ["col-mango", "Mango Fizz", "light", "#c74b0a", "#eab308", "#fef08a", "#fffbeb", "#ffffff", "#431407", "#fde68a", "gradient", undefined, "Poppins"],
    ["col-berry", "Berry Pop", "light", "#bb25ce", "#4f46e5", "#fae8ff", "#fdf4ff", "#ffffff", "#3b0764", "#f0abfc", "gradient", undefined, "Poppins"],
    ["col-lagoon", "Tropical Lagoon", "light", "#077b97", "#059669", "#cffafe", "#ecfeff", "#ffffff", "#083344", "#a5f3fc", "gradient", undefined, "DM Sans"],
    ["col-coral-reef", "Coral Reef", "light", "#d61c44", "#f97316", "#ffe4e6", "#fff1f2", "#ffffff", "#4c0519", "#fecdd3", "shadow", undefined, "Plus Jakarta Sans"],
    ["col-synthwave", "Synthwave Neon", "dark", "#f472b6", "#22d3ee", "#2e1065", "#14072b", "#200d42", "#fdf4ff", "#4c1d95", "glass", undefined, "Sora"],
    ["col-aurora-pop", "Aurora Vivid", "dark", "#34d399", "#a78bfa", "#132c3d", "#071421", "#0e2235", "#ecfeff", "#1e415e", "gradient", undefined, "Space Grotesk"],
  ]),
];

const HEX_RE = /^#[0-9a-f]{6}$/i;

export function themeById(id: string): ThemeDefinition | undefined {
  return THEME_CATALOG.find((t) => t.id === id);
}

/** WCAG 2.2 AA contrast ratio between foreground & background for a theme. */
export function themeContrastScore(t: ThemeTokens): number {
  return Math.round(contrastRatio(t.colors.foreground, t.colors.card) * 100) / 100;
}

/** Converts full ThemeTokens into inline CSS variables (reusing theme.ts OKLCH helper). */
export function themeToCssVars(tokens: ThemeTokens): Record<string, string> {
  const vars = customColorVars(tokens.colors, tokens.sidebar);
  const rad =
    tokens.radius === "square" ? "0.25rem" : tokens.radius === "standard" ? "0.5rem" : "0.875rem";
  vars["--radius"] = rad;
  if (tokens.fontFamily)
    vars["--font-sans"] = `"${tokens.fontFamily}", ui-sans-serif, system-ui, sans-serif`;
  if (tokens.headingFont)
    vars["--font-display"] = `"${tokens.headingFont}", ui-sans-serif, system-ui, sans-serif`;
  return vars;
}

/** Safe JSON export payload (no secrets or executable fields). */
export function exportThemeJson(input: {
  name: string;
  category: ThemeCategory;
  mode: "light" | "dark";
  tokens: ThemeTokens;
}): string {
  return JSON.stringify(
    {
      schema: "reviewgeniepro-theme-v1",
      name: input.name,
      category: input.category,
      mode: input.mode,
      tokens: input.tokens,
    },
    null,
    2,
  );
}

/**
 * Strict theme JSON importer.
 * Rejects unsafe CSS, <script>, javascript:, url(, unknown keys, and non-hex colors.
 */
export function validateThemeImport(rawText: string):
  | {
      ok: true;
      theme: { name: string; category: ThemeCategory; mode: "light" | "dark"; tokens: ThemeTokens };
    }
  | { ok: false; error: string } {
  if (/<\s*script|javascript:|expression\s*\(|url\s*\(|@import/i.test(rawText)) {
    return { ok: false, error: "Rejected: unsafe CSS or executable content detected." };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: "Invalid JSON syntax." };
  }
  if (!parsed || typeof parsed !== "object")
    return { ok: false, error: "Theme file must be a JSON object." };
  const o = parsed as Record<string, unknown>;
  const name = typeof o["name"] === "string" ? o["name"].trim().slice(0, 80) : "";
  if (!name) return { ok: false, error: "Theme name is required." };
  const mode = o["mode"] === "light" || o["mode"] === "dark" ? o["mode"] : "dark";
  const category = (
    THEME_CATEGORIES.some((c) => c.id === o["category"]) ? o["category"] : "business"
  ) as ThemeCategory;
  const tok =
    o["tokens"] && typeof o["tokens"] === "object"
      ? (o["tokens"] as Record<string, unknown>)
      : null;
  const cols =
    tok?.["colors"] && typeof tok["colors"] === "object"
      ? (tok["colors"] as Record<string, unknown>)
      : null;
  if (!cols) return { ok: false, error: "Missing tokens.colors object." };
  const requiredKeys = [
    "primary",
    "secondary",
    "accent",
    "background",
    "card",
    "foreground",
    "border",
  ] as const;
  const cleanColors: Record<string, string> = {};
  for (const k of requiredKeys) {
    const v = cols[k];
    if (typeof v !== "string" || !HEX_RE.test(v)) {
      return { ok: false, error: `Invalid hex color for tokens.colors.${k} (expected #rrggbb).` };
    }
    cleanColors[k] = v.toLowerCase();
  }
  const font =
    typeof tok?.["fontFamily"] === "string" &&
    (SAFE_FONTS as readonly string[]).includes(tok["fontFamily"])
      ? tok["fontFamily"]
      : "Inter";
  const hfont =
    typeof tok?.["headingFont"] === "string" &&
    (SAFE_FONTS as readonly string[]).includes(tok["headingFont"])
      ? tok["headingFont"]
      : font;
  const radius =
    tok?.["radius"] === "square" || tok?.["radius"] === "standard" || tok?.["radius"] === "rounded"
      ? tok["radius"]
      : "rounded";
  const sidebar =
    tok?.["sidebar"] === "plain" || tok?.["sidebar"] === "brand" || tok?.["sidebar"] === "tinted"
      ? tok["sidebar"]
      : "tinted";
  const effect: VisualEffect = (
    ["flat", "shadow", "elevated", "glass", "gradient", "minimal"] as const
  ).includes(tok?.["effect"] as VisualEffect)
    ? (tok?.["effect"] as VisualEffect)
    : "shadow";

  return {
    ok: true,
    theme: {
      name,
      category,
      mode,
      tokens: {
        colors: cleanColors as Required<CustomColors>,
        fontFamily: font,
        headingFont: hfont,
        radius,
        sidebar,
        effect,
      },
    },
  };
}

import {
  DEFAULT_APPEARANCE,
  PALETTES,
  type Appearance,
  type BusinessThemeChoice,
  type PaletteId,
} from "./theme";

const CLASSIC_PALETTE_IDS = new Set<string>(PALETTES.map((p) => p.id));

/** Converts an Enterprise Theme Studio preset into a full Appearance object (preserving caller density/motion if supplied). */
export function appearanceFromCatalogTheme(
  t: ThemeDefinition,
  base?: Partial<Pick<Appearance, "density" | "motion">> & { modeOverride?: "light" | "dark" },
): Appearance {
  return {
    mode: base?.modeOverride ?? t.mode,
    palette: "default",
    custom: { ...t.tokens.colors },
    density: base?.density ?? DEFAULT_APPEARANCE.density,
    radius: t.tokens.radius,
    sidebar: t.tokens.sidebar,
    motion: base?.motion ?? DEFAULT_APPEARANCE.motion,
  };
}

/** Finds the built-in Enterprise Theme Studio ID matching a set of custom colors (if any). */
export function matchingCatalogThemeId(custom: CustomColors): string | null {
  if (!custom.primary || !custom.background || !custom.card || !custom.foreground) return null;
  const norm = (s: string | undefined) => (s ?? "").trim().toLowerCase();
  const hit = THEME_CATALOG.find(
    (t) =>
      norm(t.tokens.colors.primary) === norm(custom.primary) &&
      norm(t.tokens.colors.background) === norm(custom.background) &&
      norm(t.tokens.colors.card) === norm(custom.card) &&
      norm(t.tokens.colors.foreground) === norm(custom.foreground),
  );
  return hit?.id ?? null;
}

/** Expands a saved palette ID (either one of 17 classic PALETTES or any Enterprise Theme Studio ID) into full tokens. */
export function expandBusinessThemeChoice(
  paletteId: string | null | undefined,
  mode: "light" | "dark",
): BusinessThemeChoice {
  const cleanId = typeof paletteId === "string" ? paletteId.trim() : "";
  if (CLASSIC_PALETTE_IDS.has(cleanId)) {
    return { palette: cleanId as PaletteId, mode };
  }
  const studio = cleanId ? themeById(cleanId) : undefined;
  if (studio) {
    return {
      palette: studio.id,
      mode,
      custom: { ...studio.tokens.colors },
      radius: studio.tokens.radius,
      sidebar: studio.tokens.sidebar,
      fontFamily: studio.tokens.fontFamily,
      headingFont: studio.tokens.headingFont,
      effect: studio.tokens.effect,
    };
  }
  return { palette: DEFAULT_APPEARANCE.palette, mode };
}

export type CustomThemeInput = {
  surface_target?: string | null;
  status?: string | null;
  is_active?: boolean | null;
  mode?: string | null;
  tokens?: Partial<ThemeTokens> | null;
};

const VALID_HEX = /^#[0-9a-f]{6}$/i;

function customThemeToChoice(row: CustomThemeInput | null | undefined): BusinessThemeChoice | null {
  if (!row || row.is_active !== true || row.status !== "published") return null;
  if (row.surface_target === "dashboard") return null;
  const tok = row.tokens;
  const cols = tok?.colors;
  if (!cols || typeof cols !== "object") return null;
  const cleanColors: CustomColors = {};
  for (const k of ["primary", "secondary", "accent", "background", "card", "foreground", "border"] as const) {
    const v = cols[k];
    if (typeof v === "string" && VALID_HEX.test(v)) cleanColors[k] = v.toLowerCase();
  }
  if (!Object.keys(cleanColors).length) return null;
  const mode: "light" | "dark" =
    row.mode === "light" ? "light" : row.mode === "dark" ? "dark" : "dark";
  const matchedId = matchingCatalogThemeId(cleanColors) ?? "default";
  return {
    palette: matchedId,
    mode,
    custom: cleanColors,
    ...(tok?.radius ? { radius: tok.radius } : {}),
    ...(tok?.sidebar ? { sidebar: tok.sidebar } : {}),
    ...(tok?.fontFamily ? { fontFamily: tok.fontFamily } : {}),
    ...(tok?.headingFont ? { headingFont: tok.headingFont } : {}),
    ...(tok?.effect ? { effect: tok.effect } : {}),
  };
}

/**
 * Unified Enterprise Theme resolver for all customer-facing pages.
 * Precedence: Master Admin enforce > active published business_custom_themes (all/customer_portal)
 * > business_themes (classic or catalog ID) > platform_theme_policy default > app default.
 */
export function resolveEnterpriseBusinessTheme(opts: {
  policy?: { palette?: string | null; mode?: string | null; enforce?: boolean | null } | null;
  businessTheme?: { palette?: string | null; mode?: string | null } | null;
  customTheme?: CustomThemeInput | null;
}): BusinessThemeChoice {
  const policyMode: "light" | "dark" =
    opts.policy?.mode === "light" || opts.policy?.mode === "dark" ? opts.policy.mode : "dark";
  const policyChoice = opts.policy
    ? expandBusinessThemeChoice(opts.policy.palette ?? null, policyMode)
    : null;
  if (policyChoice && opts.policy?.enforce === true) return policyChoice;

  const customChoice = customThemeToChoice(opts.customTheme);
  if (customChoice) return customChoice;

  if (opts.businessTheme) {
    const bizMode: "light" | "dark" =
      opts.businessTheme.mode === "light" || opts.businessTheme.mode === "dark"
        ? opts.businessTheme.mode
        : "dark";
    return expandBusinessThemeChoice(opts.businessTheme.palette ?? null, bizMode);
  }
  return policyChoice ?? { palette: DEFAULT_APPEARANCE.palette, mode: "dark" };
}

/**
 * Resolves a business's public theme supporting BOTH the 17 classic palettes AND all curated Enterprise Theme Studio themes.
 * Master Admin enforce wins; otherwise the business's own saved theme; otherwise platform default.
 */
export function resolveBusinessThemeWithCatalog(raw: unknown): BusinessThemeChoice {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const clean = (v: unknown): BusinessThemeChoice | null => {
    if (!v || typeof v !== "object") return null;
    const r = v as Record<string, unknown>;
    const mode: "light" | "dark" =
      r["mode"] === "light" || r["mode"] === "dark" ? r["mode"] : "dark";
    return expandBusinessThemeChoice(
      typeof r["palette"] === "string" ? r["palette"] : null,
      mode,
    );
  };
  const policy = clean(o["policy"]);
  const enforce = !!(
    o["policy"] &&
    typeof o["policy"] === "object" &&
    (o["policy"] as Record<string, unknown>)["enforce"] === true
  );
  if (policy && enforce) return policy;
  return clean(o["business"]) ?? policy ?? { palette: DEFAULT_APPEARANCE.palette, mode: "dark" };
}

/** Converts a saved PaletteId or Studio Theme ID into an Appearance suitable for saving to the user's own Admin/Business portal. */
export function appearanceFromThemeChoice(
  choice: { palette: string; mode: "light" | "dark" },
  base?: Partial<Pick<Appearance, "density" | "motion">>,
): Appearance {
  const studio = themeById(choice.palette);
  if (studio) {
    return appearanceFromCatalogTheme(studio, { ...base, modeOverride: choice.mode });
  }
  const classic = CLASSIC_PALETTE_IDS.has(choice.palette)
    ? (choice.palette as PaletteId)
    : DEFAULT_APPEARANCE.palette;
  return {
    mode: choice.mode,
    palette: classic,
    custom: {},
    density: base?.density ?? DEFAULT_APPEARANCE.density,
    radius: DEFAULT_APPEARANCE.radius,
    sidebar: DEFAULT_APPEARANCE.sidebar,
    motion: base?.motion ?? DEFAULT_APPEARANCE.motion,
  };
}
