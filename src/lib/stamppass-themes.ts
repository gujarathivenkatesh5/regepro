// Authentic StampPass 1.4.2 Card Themes, Patterns, Icon Catalog, & StampGridLayout math.
// Pure module (zero React/DB deps) mirroring CardDesign.php, StampArt.php, StampGridLayout.php, & StarterDesigns.php.
import type { BgPattern, StampStyle } from "./stamppass-rules";

export type StampPassIconId =
  | "coffee"
  | "star"
  | "heart"
  | "gift"
  | "scissors"
  | "pizza"
  | "sandwich"
  | "ice-cream-cone"
  | "cake-slice"
  | "beer"
  | "paw-print"
  | "dumbbell"
  | "flower-2"
  | "car"
  | "shopping-bag"
  | "check";

export type StampPassShape = "circle" | "square" | "none";
export type StampPassPattern = "plain" | "rings" | "grid" | "halftone" | "pinstripe" | "contours";
export type WalletPlatform = "apple" | "google";

export type CardPalette = {
  background_color: string;
  text_color: string;
  label_color: string;
  strip_color: string;
  stamp_color: string;
  empty_color: string;
};

export type StarterDesign = {
  id: string;
  name: string;
  category: string;
  type: "stamps" | "points" | "visit_pack" | "levels";
  stampsRequired: number;
  reward: string;
  icon: StampPassIconId;
  shape: StampPassShape;
  stampStyle: StampStyle;
  pattern: BgPattern;
  palette: CardPalette;
};

export const STAMPPASS_ICONS: { id: StampPassIconId; label: string }[] = [
  { id: "coffee", label: "Coffee" },
  { id: "star", label: "Star" },
  { id: "heart", label: "Heart" },
  { id: "gift", label: "Gift" },
  { id: "scissors", label: "Scissors" },
  { id: "pizza", label: "Pizza" },
  { id: "sandwich", label: "Sandwich" },
  { id: "ice-cream-cone", label: "Ice cream" },
  { id: "cake-slice", label: "Cake" },
  { id: "beer", label: "Drink" },
  { id: "paw-print", label: "Paw" },
  { id: "dumbbell", label: "Fitness" },
  { id: "flower-2", label: "Flower" },
  { id: "car", label: "Car" },
  { id: "shopping-bag", label: "Bag" },
  { id: "check", label: "Check" },
];

export const STAMPPASS_SHAPES: { id: StampPassShape; label: string }[] = [
  { id: "circle", label: "Circle" },
  { id: "square", label: "Square" },
  { id: "none", label: "Open" },
];

/** Exact port of StampPass 1.4.2 StarterDesigns.php (10 originals) + 5 curated bonus themes. */
export const STAMPPASS_STARTER_DESIGNS: StarterDesign[] = [
  {
    id: "coffee-club",
    name: "Coffee club",
    category: "Cafe",
    type: "stamps",
    stampsRequired: 10,
    reward: "Free coffee",
    icon: "coffee",
    shape: "circle",
    stampStyle: "ink_seal",
    pattern: "rings",
    palette: {
      background_color: "#23352d",
      text_color: "#ffffff",
      label_color: "#b9cdbf",
      strip_color: "#f3ead9",
      stamp_color: "#c8452f",
      empty_color: "#dccfb8",
    },
  },
  {
    id: "sweet-tooth",
    name: "Sweet tooth",
    category: "Bakery",
    type: "stamps",
    stampsRequired: 8,
    reward: "Free slice of cake",
    icon: "cake-slice",
    shape: "circle",
    stampStyle: "badge",
    pattern: "dots",
    palette: {
      background_color: "#6d1f3c",
      text_color: "#ffffff",
      label_color: "#f0bccd",
      strip_color: "#fbe6ec",
      stamp_color: "#a32a58",
      empty_color: "#eab9c9",
    },
  },
  {
    id: "sharp-cuts",
    name: "Sharp cuts",
    category: "Barber",
    type: "stamps",
    stampsRequired: 6,
    reward: "Free haircut",
    icon: "scissors",
    shape: "square",
    stampStyle: "postage",
    pattern: "stripes",
    palette: {
      background_color: "#141a2b",
      text_color: "#ffffff",
      label_color: "#9aa7c7",
      strip_color: "#1f2840",
      stamp_color: "#f2b84b",
      empty_color: "#46527a",
    },
  },
  {
    id: "glow-rewards",
    name: "Glow rewards",
    category: "Beauty salon",
    type: "points",
    stampsRequired: 8,
    reward: "Free manicure",
    icon: "heart",
    shape: "circle",
    stampStyle: "badge",
    pattern: "waves",
    palette: {
      background_color: "#f7e3e0",
      text_color: "#4a1f2b",
      label_color: "#8c4f5d",
      strip_color: "#fff7f5",
      stamp_color: "#c75b73",
      empty_color: "#ecc9cb",
    },
  },
  {
    id: "pizza-night",
    name: "Pizza night",
    category: "Restaurant",
    type: "stamps",
    stampsRequired: 9,
    reward: "Free pizza",
    icon: "pizza",
    shape: "circle",
    stampStyle: "ink_seal",
    pattern: "grid",
    palette: {
      background_color: "#7a1f16",
      text_color: "#ffffff",
      label_color: "#f2c1b3",
      strip_color: "#fff1da",
      stamp_color: "#d9431e",
      empty_color: "#efd2ac",
    },
  },
  {
    id: "class-pass",
    name: "Class pass",
    category: "Gym",
    type: "visit_pack",
    stampsRequired: 10,
    reward: "Free class",
    icon: "dumbbell",
    shape: "square",
    stampStyle: "badge",
    pattern: "grid",
    palette: {
      background_color: "#111111",
      text_color: "#ffffff",
      label_color: "#a3a3a3",
      strip_color: "#1f1f1f",
      stamp_color: "#a3e635",
      empty_color: "#4b4b4b",
    },
  },
  {
    id: "shine-club",
    name: "Shine club",
    category: "Car wash",
    type: "stamps",
    stampsRequired: 5,
    reward: "Free wash",
    icon: "car",
    shape: "circle",
    stampStyle: "badge",
    pattern: "rings",
    palette: {
      background_color: "#dcecf7",
      text_color: "#12344d",
      label_color: "#44708f",
      strip_color: "#ffffff",
      stamp_color: "#1b76b5",
      empty_color: "#c3dbeb",
    },
  },
  {
    id: "fresh-flowers",
    name: "Fresh flowers",
    category: "Florist",
    type: "stamps",
    stampsRequired: 7,
    reward: "Free bouquet",
    icon: "flower-2",
    shape: "circle",
    stampStyle: "postage",
    pattern: "waves",
    palette: {
      background_color: "#e7f0e4",
      text_color: "#1f3b24",
      label_color: "#4e6f54",
      strip_color: "#ffffff",
      stamp_color: "#c2417c",
      empty_color: "#d3e2cf",
    },
  },
  {
    id: "happy-paws",
    name: "Happy paws",
    category: "Pet shop",
    type: "stamps",
    stampsRequired: 8,
    reward: "Free grooming",
    icon: "paw-print",
    shape: "circle",
    stampStyle: "badge",
    pattern: "dots",
    palette: {
      background_color: "#ffd84d",
      text_color: "#2b2300",
      label_color: "#6b5800",
      strip_color: "#fff6d1",
      stamp_color: "#e2571e",
      empty_color: "#f1dc95",
    },
  },
  {
    id: "shopping-points",
    name: "Shopping points",
    category: "Shop",
    type: "levels",
    stampsRequired: 10,
    reward: "10% off next order",
    icon: "shopping-bag",
    shape: "square",
    stampStyle: "ink_seal",
    pattern: "stripes",
    palette: {
      background_color: "#ffffff",
      text_color: "#161616",
      label_color: "#6a6a6a",
      strip_color: "#f0f0f0",
      stamp_color: "#161616",
      empty_color: "#cfcfcf",
    },
  },
  {
    id: "royal-indigo",
    name: "Royal indigo",
    category: "Pro brand",
    type: "stamps",
    stampsRequired: 8,
    reward: "VIP bonus reward",
    icon: "star",
    shape: "circle",
    stampStyle: "ink_seal",
    pattern: "rings",
    palette: {
      background_color: "#1c2ac8",
      text_color: "#ffffff",
      label_color: "#bdc2ff",
      strip_color: "#f4f2ff",
      stamp_color: "#3b49df",
      empty_color: "#d2d4ff",
    },
  },
  {
    id: "chai-snacks",
    name: "Chai & snacks",
    category: "Tea shop",
    type: "stamps",
    stampsRequired: 6,
    reward: "Free masala chai",
    icon: "coffee",
    shape: "circle",
    stampStyle: "postage",
    pattern: "waves",
    palette: {
      background_color: "#7e2a00",
      text_color: "#ffffff",
      label_color: "#ffdbce",
      strip_color: "#fff5ef",
      stamp_color: "#ea580c",
      empty_color: "#f7d4be",
    },
  },
  {
    id: "emerald-spa",
    name: "Emerald spa",
    category: "Wellness",
    type: "stamps",
    stampsRequired: 6,
    reward: "Free express facial",
    icon: "flower-2",
    shape: "circle",
    stampStyle: "badge",
    pattern: "waves",
    palette: {
      background_color: "#064e3b",
      text_color: "#ffffff",
      label_color: "#a7f3d0",
      strip_color: "#ecfdf5",
      stamp_color: "#0d6e4e",
      empty_color: "#a7f3d0",
    },
  },
  {
    id: "obsidian-gold",
    name: "Obsidian gold",
    category: "Luxury",
    type: "levels",
    stampsRequired: 10,
    reward: "Gold member gift",
    icon: "gift",
    shape: "square",
    stampStyle: "postage",
    pattern: "stripes",
    palette: {
      background_color: "#0b1120",
      text_color: "#fef3c7",
      label_color: "#d4af37",
      strip_color: "#151d33",
      stamp_color: "#eab308",
      empty_color: "#3b4259",
    },
  },
  {
    id: "sunset-scoop",
    name: "Sunset scoop",
    category: "Dessert",
    type: "stamps",
    stampsRequired: 7,
    reward: "Free double scoop",
    icon: "ice-cream-cone",
    shape: "circle",
    stampStyle: "badge",
    pattern: "dots",
    palette: {
      background_color: "#9a3412",
      text_color: "#ffffff",
      label_color: "#fed7aa",
      strip_color: "#fff7ed",
      stamp_color: "#f97316",
      empty_color: "#fdba74",
    },
  },
];

export const STRIP_ASPECT = 375 / 144;
export const HERO_ASPECT = 1032 / 336;
const HEX_RE = /^#[0-9a-f]{6}$/i;

/** Exact port of StampPass CardDesign::inkOn() — returns readable dark or white ink. */
export function inkOn(hex: string): "#171717" | "#ffffff" {
  const clean = HEX_RE.test(hex) ? hex.slice(1) : "1c2ac8";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return r * 0.299 + g * 0.587 + b * 0.114 > 140 ? "#171717" : "#ffffff";
}

function hexToRgb(hex: string): [number, number, number] {
  const c = HEX_RE.test(hex) ? hex.slice(1) : "1c2ac8";
  return [
    parseInt(c.slice(0, 2), 16),
    parseInt(c.slice(2, 4), 16),
    parseInt(c.slice(4, 6), 16),
  ];
}

function mixHex(a: string, b: string, ratio: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const k = Math.max(0, Math.min(1, ratio));
  const to = (x: number, y: number) =>
    Math.round(x + (y - x) * k)
      .toString(16)
      .padStart(2, "0");
  return `#${to(ar, br)}${to(ag, bg)}${to(ab, bb)}`;
}

/**
 * Exact port of StampPass StampGridLayout::for().
 * Returns optimal centered slot positions (0..1 fractions) and circle diameter for 1–20 stamps.
 */
export function stampGridSlots(
  totalInput: number,
  aspect: number = STRIP_ASPECT,
): { diameterPct: number; slots: { x: number; y: number }[] } {
  const total = Math.max(1, Math.min(20, Math.floor(totalInput || 1)));
  const padding = 0.06;
  const width = aspect - 2 * padding;
  const height = 1 - 2 * padding;

  let rows = 1;
  let cell = 0;
  const maxRows = Math.min(4, total);
  for (let cand = 1; cand <= maxRows; cand++) {
    const size = Math.min(width / Math.ceil(total / cand), height / cand);
    if (size > cell + 1e-9) {
      rows = cand;
      cell = size;
    }
  }

  const columns = Math.ceil(total / rows);
  const stepX = Math.min(width / columns, cell * 1.25);
  const stepY = Math.min(height / rows, cell * 1.25);

  const slots: { x: number; y: number }[] = [];
  for (let i = 0; i < total; i++) {
    const row = Math.floor(i / columns);
    const inRow = Math.min(columns, total - row * columns);
    slots.push({
      x: Number(((0.5 + ((i % columns) - (inRow - 1) / 2) * stepX / aspect) * 100).toFixed(3)),
      y: Number(((0.5 + (row - (rows - 1) / 2) * stepY) * 100).toFixed(3)),
    });
  }

  return {
    diameterPct: Number((((cell * 0.84) / aspect) * 100).toFixed(3)),
    slots,
  };
}

/**
 * Maps a program's saved color to a full StampPass 6-token wallet palette.
 * Exact starter designs keep their crafted palette; custom hexes synthesize harmonious high-contrast passes.
 */
export function resolveCardTheme(color?: string | null, override?: Partial<CardPalette>): CardPalette {
  const base = HEX_RE.test(color ?? "") ? (color as string).toLowerCase() : "#23352d";
  const matched = STAMPPASS_STARTER_DESIGNS.find(
    (d) =>
      d.palette.background_color.toLowerCase() === base ||
      d.palette.stamp_color.toLowerCase() === base,
  );
  const derived: CardPalette = matched
    ? matched.palette
    : (() => {
        const ink = inkOn(base);
        const darkBg = ink === "#ffffff";
        return {
          background_color: base,
          text_color: ink,
          label_color: darkBg ? mixHex(base, "#ffffff", 0.65) : mixHex(base, "#171717", 0.52),
          strip_color: darkBg ? mixHex(base, "#f8fafc", 0.9) : mixHex(base, "#ffffff", 0.72),
          stamp_color: darkBg ? base : mixHex(base, "#171717", 0.45),
          empty_color: darkBg ? mixHex(base, "#e2e8f0", 0.72) : mixHex(base, "#171717", 0.16),
        };
      })();
  return {
    background_color: override?.background_color && HEX_RE.test(override.background_color) ? override.background_color : derived.background_color,
    text_color: override?.text_color && HEX_RE.test(override.text_color) ? override.text_color : derived.text_color,
    label_color: override?.label_color && HEX_RE.test(override.label_color) ? override.label_color : derived.label_color,
    strip_color: override?.strip_color && HEX_RE.test(override.strip_color) ? override.strip_color : derived.strip_color,
    stamp_color: override?.stamp_color && HEX_RE.test(override.stamp_color) ? override.stamp_color : derived.stamp_color,
    empty_color: override?.empty_color && HEX_RE.test(override.empty_color) ? override.empty_color : derived.empty_color,
  };
}

/** Finds matching Starter Design metadata (icon/shape/style/pattern) by saved program hex color. */
export function starterDesignByColor(color?: string | null): StarterDesign | undefined {
  const base = HEX_RE.test(color ?? "") ? (color as string).toLowerCase() : "";
  if (!base) return undefined;
  return STAMPPASS_STARTER_DESIGNS.find(
    (d) =>
      d.palette.background_color.toLowerCase() === base ||
      d.palette.stamp_color.toLowerCase() === base,
  );
}

/** Maps ReviewGeniePro BgPattern enum to authentic StampPass StampArt.php pattern visuals. */
export function normalizePattern(pattern: BgPattern | StampPassPattern | undefined): StampPassPattern {
  switch (pattern) {
    case "rings":
      return "rings";
    case "grid":
      return "grid";
    case "dots":
    case "halftone":
      return "halftone";
    case "stripes":
    case "pinstripe":
      return "pinstripe";
    case "waves":
    case "contours":
      return "contours";
    default:
      return "plain";
  }
}

/** Returns authentic SVG/CSS background layers mimicking StampArt.php patterns on the strip ink. */
export function patternBackgroundCss(
  pattern: BgPattern | StampPassPattern | undefined,
  stripColor: string,
): { backgroundImage?: string; backgroundSize?: string } {
  const p = normalizePattern(pattern);
  const ink = inkOn(stripColor) === "#ffffff" ? "rgba(255,255,255,0.14)" : "rgba(23,23,23,0.10)";
  switch (p) {
    case "rings":
      return {
        backgroundImage: `repeating-radial-gradient(circle at 92% 105%, ${ink} 0 1px, transparent 1px 18px)`,
      };
    case "grid":
      return {
        backgroundImage: `linear-gradient(to right, ${ink} 1px, transparent 1px), linear-gradient(to bottom, ${ink} 1px, transparent 1px)`,
        backgroundSize: "20px 20px",
      };
    case "halftone":
      return {
        backgroundImage: `radial-gradient(${ink} 1.4px, transparent 1.6px)`,
        backgroundSize: "14px 14px",
      };
    case "pinstripe":
      return {
        backgroundImage: `repeating-linear-gradient(-45deg, ${ink} 0 1px, transparent 1px 14px)`,
      };
    case "contours": {
      const stroke = encodeURIComponent(ink);
      return {
        backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='90' viewBox='0 0 220 90'%3E%3Cpath d='M0 15 Q55 0 110 15 T220 15 M0 35 Q55 20 110 35 T220 35 M0 55 Q55 40 110 55 T220 55 M0 75 Q55 60 110 75 T220 75' fill='none' stroke='${stroke}' stroke-width='1.1'/%3E%3C/svg%3E")`,
        backgroundSize: "220px 90px",
      };
    }
    default:
      return {};
  }
}

export type LocalCardDesignPrefs = {
  icon: StampPassIconId;
  shape: StampPassShape;
  watermark: boolean;
  palette: Partial<CardPalette>;
};

const PREFS_KEY = "rgp-stamppass-design-prefs";

export function loadLocalCardDesign(programId: string): Partial<LocalCardDesignPrefs> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(`${PREFS_KEY}:${programId}`);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<LocalCardDesignPrefs>;
  } catch {
    return {};
  }
}

export function saveLocalCardDesign(programId: string, prefs: LocalCardDesignPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(`${PREFS_KEY}:${programId}`, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

export type LoyaltyBusinessDefaults = {
  cardNamePlaceholder: string;
  rewardPlaceholder: string;
  exampleHint: string;
  clubHeadlinePlaceholder: string;
  defaultIcon: StampPassIconId;
};

/** Industry-aware defaults and placeholders for stamp cards instead of hardcoded coffee examples. */
export function loyaltyDefaultsForBusiness(ctx?: {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
}): LoyaltyBusinessDefaults {
  const bt = ctx?.businessType ?? "";
  const cat = ctx?.industryCategory ?? "";
  if (bt === "food_beverage" || cat === "food_restaurants_beverages") {
    return {
      cardNamePlaceholder: "Coffee card",
      rewardPlaceholder: "1 free coffee",
      exampleHint: 'No stamp cards yet. Example: "Buy 8 coffees, get 1 free".',
      clubHeadlinePlaceholder: "e.g. Join our VIP Coffee Club",
      defaultIcon: "coffee",
    };
  }
  if (cat === "sports_fitness_wellness") {
    return {
      cardNamePlaceholder: "Fitness pass",
      rewardPlaceholder: "1 free PT or group session",
      exampleHint: 'No stamp cards yet. Example: "Complete 10 workouts, get 1 free session".',
      clubHeadlinePlaceholder: "e.g. Join our VIP Fitness Club",
      defaultIcon: "dumbbell",
    };
  }
  if (bt === "beauty_personal_care") {
    return {
      cardNamePlaceholder: "Style & glow card",
      rewardPlaceholder: "1 free haircut or express facial",
      exampleHint: 'No stamp cards yet. Example: "Visit 6 times, get 1 free styling service".',
      clubHeadlinePlaceholder: "e.g. Join our VIP Beauty Club",
      defaultIcon: "scissors",
    };
  }
  if (bt === "healthcare_wellness") {
    return {
      cardNamePlaceholder: "Wellness visit card",
      rewardPlaceholder: "1 complimentary check-up",
      exampleHint: 'No stamp cards yet. Example: "6 care visits, get 1 complimentary review".',
      clubHeadlinePlaceholder: "e.g. Join our Wellness Care Club",
      defaultIcon: "heart",
    };
  }
  if (bt === "automotive") {
    return {
      cardNamePlaceholder: "Auto care card",
      rewardPlaceholder: "1 free wash & polish",
      exampleHint: 'No stamp cards yet. Example: "5 services, get 1 free wash".',
      clubHeadlinePlaceholder: "e.g. Join our Auto Care Rewards",
      defaultIcon: "car",
    };
  }
  if (bt === "pets_agriculture_nature") {
    return {
      cardNamePlaceholder: "Pet care card",
      rewardPlaceholder: "1 free grooming session",
      exampleHint: 'No stamp cards yet. Example: "6 grooming visits, 7th free".',
      clubHeadlinePlaceholder: "e.g. Join our Pet Rewards Club",
      defaultIcon: "paw-print",
    };
  }
  if (bt === "retail_ecommerce" || bt === "fashion_lifestyle" || bt === "jewelry_accessories") {
    return {
      cardNamePlaceholder: "VIP shopper card",
      rewardPlaceholder: "Special reward voucher",
      exampleHint: 'No stamp cards yet. Example: "Shop 6 times, unlock a reward voucher".',
      clubHeadlinePlaceholder: "e.g. Join our VIP Shopper Club",
      defaultIcon: "shopping-bag",
    };
  }
  return {
    cardNamePlaceholder: "VIP rewards card",
    rewardPlaceholder: "1 free reward visit",
    exampleHint: 'No stamp cards yet. Example: "Collect 8 stamps & get 1 free reward".',
    clubHeadlinePlaceholder: "e.g. Join our VIP Rewards Club",
    defaultIcon: "star",
  };
}
