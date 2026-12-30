/**
 * Centralized Universal SVG Icon Registry, lookup engine, and strict SVG sanitizer.
 * Pure TypeScript module (tests: src/test/icon-registry.test.ts).
 */

export const ICON_SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64] as const;
export type IconSize = (typeof ICON_SIZES)[number];

export const ICON_CATEGORIES = [
  "industry", "business", "food", "menu", "service", "product", "platform",
  "navigation", "action", "communication", "location", "commerce",
] as const;
export type IconCategory = (typeof ICON_CATEGORIES)[number];

export type IconStyle = "outline" | "filled" | "duotone" | "monochrome" | "brand";

export type IconEntry = {
  id: string;
  label: string;
  category: IconCategory;
  lucide: string;
  keywords: string[];
  targets?: string[];
};

/** Built-in universal registry covering industries, food/cuisines/menus, services, platforms, and app actions. */
export const UNIVERSAL_ICONS: IconEntry[] = [
  // Industries & business categories
  { id: "ind.food", label: "Food & Beverages", category: "industry", lucide: "UtensilsCrossed", keywords: ["restaurant", "cafe", "bakery", "dining", "catering", "food_beverage"], targets: ["food_beverage"] },
  { id: "ind.hospitality", label: "Hotels, Resorts & Stays", category: "industry", lucide: "Hotel", keywords: ["hotel", "resort", "lodge", "homestay", "hospitality_tourism", "rooms"], targets: ["hospitality_tourism"] },
  { id: "ind.healthcare", label: "Healthcare & Clinics", category: "industry", lucide: "HeartPulse", keywords: ["hospital", "clinic", "dental", "medical", "lab", "healthcare_wellness"], targets: ["healthcare_wellness"] },
  { id: "ind.retail", label: "Retail & E-Commerce", category: "industry", lucide: "ShoppingBag", keywords: ["supermarket", "grocery", "store", "mall", "ecommerce", "retail_ecommerce"], targets: ["retail_ecommerce"] },
  { id: "ind.education", label: "Education & Coaching", category: "industry", lucide: "GraduationCap", keywords: ["school", "college", "university", "training", "coaching", "education_coaching"], targets: ["education_coaching"] },
  { id: "ind.automotive", label: "Automotive & Garages", category: "industry", lucide: "Car", keywords: ["car", "bike", "garage", "repair", "tyre", "ev", "automotive"], targets: ["automotive"] },
  { id: "ind.beauty", label: "Beauty, Salon & Spa", category: "industry", lucide: "Scissors", keywords: ["salon", "spa", "makeup", "hair", "barber", "beauty_personal_care"], targets: ["beauty_personal_care"] },
  { id: "ind.fitness", label: "Fitness, Gym & Wellness", category: "industry", lucide: "Dumbbell", keywords: ["gym", "fitness", "yoga", "pilates", "sports_fitness_wellness"], targets: ["sports_fitness_wellness"] },
  { id: "ind.realestate", label: "Real Estate & Property", category: "industry", lucide: "Home", keywords: ["property", "realtor", "broker", "builder", "apartment", "real_estate_construction"], targets: ["real_estate_construction"] },
  { id: "ind.construction", label: "Construction & Contracting", category: "industry", lucide: "HardHat", keywords: ["construction", "contractor", "civil", "interior", "construction_building_infrastructure"], targets: ["construction_building_infrastructure"] },
  { id: "ind.finance", label: "Finance & Banking", category: "industry", lucide: "Banknote", keywords: ["bank", "insurance", "loan", "accounting", "tax", "fintech", "finance_banking"], targets: ["finance_banking"] },
  { id: "ind.consulting", label: "Business & Professional Services", category: "industry", lucide: "Briefcase", keywords: ["consulting", "ca", "audit", "agency", "office", "business_professional_services"], targets: ["business_professional_services"] },
  { id: "ind.tech", label: "Technology & IT", category: "industry", lucide: "Laptop", keywords: ["software", "it", "cloud", "ai", "cybersecurity", "telecom", "technology_communication"], targets: ["technology_communication"] },
  { id: "ind.photo", label: "Photography & Video Studios", category: "industry", lucide: "Camera", keywords: ["studio", "photography", "videography", "wedding", "photography_videography"], targets: ["photography_videography"] },
  { id: "ind.media", label: "Media, Printing & Advertising", category: "industry", lucide: "Megaphone", keywords: ["advertising", "media", "printing", "branding", "media_printing_advertising"], targets: ["media_printing_advertising"] },
  { id: "ind.jewelry", label: "Jewelry & Accessories", category: "industry", lucide: "Gem", keywords: ["gold", "diamond", "jewellery", "jewelry_accessories"], targets: ["jewelry_accessories"] },
  { id: "ind.fashion", label: "Fashion & Apparel", category: "industry", lucide: "Shirt", keywords: ["fashion", "clothing", "boutique", "tailor", "apparel", "fashion_lifestyle"], targets: ["fashion_lifestyle"] },
  { id: "ind.legal", label: "Legal & Compliance", category: "industry", lucide: "Scale", keywords: ["lawyer", "advocate", "notary", "legal_notary_compliance"], targets: ["legal_notary_compliance"] },
  { id: "ind.agri", label: "Agriculture & Farming", category: "industry", lucide: "Tractor", keywords: ["farm", "dairy", "poultry", "seeds", "farming_rural_agritech"], targets: ["farming_rural_agritech"] },
  { id: "ind.pets", label: "Pets, Veterinary & Nature", category: "industry", lucide: "PawPrint", keywords: ["pet", "veterinary", "grooming", "nursery", "pets_agriculture_nature"], targets: ["pets_agriculture_nature"] },
  { id: "ind.manufacturing", label: "Manufacturing & Industrial", category: "industry", lucide: "Factory", keywords: ["factory", "warehouse", "industrial", "manufacturing_industrial"], targets: ["manufacturing_industrial"] },
  { id: "ind.hardware", label: "Building Materials & Hardware", category: "industry", lucide: "BrickWall", keywords: ["hardware", "tiles", "cement", "timber", "paints", "building_materials_hardware"], targets: ["building_materials_hardware"] },
  { id: "ind.publishing", label: "Publishing & Stationery", category: "industry", lucide: "BookOpen", keywords: ["books", "stationery", "publishing", "library", "publishing_stationery"], targets: ["publishing_stationery"] },
  { id: "ind.travel", label: "Travel & Tourism", category: "industry", lucide: "Plane", keywords: ["travel", "tour", "flight", "holiday", "travel_tourism"], targets: ["travel_tourism"] },
  { id: "ind.events", label: "Events & Entertainment", category: "industry", lucide: "PartyPopper", keywords: ["event", "wedding", "party", "events_entertainment"], targets: ["events_entertainment"] },
  { id: "ind.rentals", label: "Rentals & Leasing", category: "industry", lucide: "KeyRound", keywords: ["rental", "leasing", "hire", "equipment hire", "rentals_leasing"], targets: ["rentals_leasing"] },
  { id: "ind.homeservices", label: "Home Services & Repairs", category: "industry", lucide: "Hammer", keywords: ["plumber", "electrician", "carpenter", "ac repair", "cleaning", "home_services_repairs"], targets: ["home_services_repairs"] },
  { id: "ind.spiritual", label: "Religious, Astrological & Spiritual", category: "industry", lucide: "Church", keywords: ["temple", "spiritual", "astrology", "vastu", "religious_astrological_spiritual"], targets: ["religious_astrological_spiritual"] },
  { id: "ind.government", label: "Government & Public Services", category: "industry", lucide: "Landmark", keywords: ["government", "civic", "municipal", "public", "government_public_services"], targets: ["government_public_services"] },
  { id: "ind.pharma", label: "Chemical & Pharma Distribution", category: "industry", lucide: "FlaskConical", keywords: ["pharma", "pharmacy", "chemical", "medicine", "chemical_pharma_distribution"], targets: ["chemical_pharma_distribution"] },
  { id: "ind.custom", label: "Custom & Multi-Industry", category: "industry", lucide: "Store", keywords: ["custom", "general", "multi-industry"], targets: ["custom"] },

  // Food, cuisines, dishes & restaurant menu sections
  { id: "food.biryani", label: "Biryani & Rice", category: "food", lucide: "Flame", keywords: ["biryani", "hyderabadi", "pulao", "rice", "dum", "haleem", "fried rice", "khichdi"] },
  { id: "food.south_indian", label: "South Indian & Tiffin", category: "food", lucide: "Utensils", keywords: ["idli", "dosa", "masala dosa", "vada", "sambar", "uttapam", "pongal", "upma", "south indian", "andhra", "telangana", "kerala"] },
  { id: "food.north_indian", label: "North Indian & Curries", category: "food", lucide: "Soup", keywords: ["paneer", "naan", "roti", "paratha", "dal", "curry", "curries", "thali", "mughlai", "punjabi", "tandoori", "kebab"] },
  { id: "food.street", label: "Chaat & Street Food", category: "food", lucide: "Sparkles", keywords: ["samosa", "chaat", "pani puri", "pav bhaji", "vada pav", "momos", "pakora", "snacks", "starters", "appetizers"] },
  { id: "food.pizza", label: "Pizza & Italian", category: "food", lucide: "Pizza", keywords: ["pizza", "pasta", "lasagna", "italian", "bruschetta"] },
  { id: "food.burger", label: "Burgers & Sandwiches", category: "food", lucide: "Sandwich", keywords: ["burger", "sandwich", "wrap", "taco", "fries", "fast food", "hot dog"] },
  { id: "food.seafood", label: "Seafood & Fish", category: "food", lucide: "Fish", keywords: ["fish", "prawns", "crab", "lobster", "seafood", "sushi"] },
  { id: "food.veg", label: "Vegetarian & Vegan", category: "food", lucide: "Leaf", keywords: ["veg", "vegetarian", "vegan", "jain", "salad", "salads", "healthy"] },
  { id: "food.bakery", label: "Bakery, Cakes & Sweets", category: "food", lucide: "CakeSlice", keywords: ["cake", "pastry", "bakery", "sweet", "dessert", "gulab jamun", "laddu", "jalebi", "cookie", "croissant", "ice cream", "kulfi"] },
  { id: "food.beverage", label: "Beverages, Tea & Coffee", category: "food", lucide: "Coffee", keywords: ["tea", "chai", "coffee", "juice", "lassi", "milkshake", "mocktail", "smoothie", "beverage", "hot drinks", "cold drinks"] },
  { id: "menu.breakfast", label: "Breakfast & Brunch", category: "menu", lucide: "Sun", keywords: ["breakfast", "brunch", "morning"] },
  { id: "menu.lunch_dinner", label: "Lunch, Dinner & Combos", category: "menu", lucide: "UtensilsCrossed", keywords: ["lunch", "dinner", "main course", "combos", "platter", "family meals", "party packs", "chef specials", "today's specials"] },

  // Services
  { id: "svc.salon_hair", label: "Salon Haircut & Styling", category: "service", lucide: "Scissors", keywords: ["haircut", "styling", "blow dry", "barber", "keratin", "trim"] },
  { id: "svc.spa_beauty", label: "Spa, Facials & Bridal", category: "service", lucide: "Brush", keywords: ["facial", "bridal", "makeup", "manicure", "pedicure", "massage"] },
  { id: "svc.fitness", label: "Gym & Personal Training", category: "service", lucide: "Dumbbell", keywords: ["gym", "workout", "pt session", "yoga", "crossfit", "membership"] },
  { id: "svc.medical", label: "Medical Consultation", category: "service", lucide: "Stethoscope", keywords: ["doctor", "opd", "consultation", "dental", "physio", "diagnostics"] },
  { id: "svc.printing", label: "Printing & Custom Signage", category: "service", lucide: "Printer", keywords: ["printing", "flex", "offset", "signage", "banner", "packaging print"] },
  { id: "svc.marketing", label: "Digital Marketing & SEO", category: "service", lucide: "Megaphone", keywords: ["marketing", "seo", "advertising", "lead", "campaign", "reputation"] },
  { id: "svc.repair", label: "Repair & Maintenance", category: "service", lucide: "Wrench", keywords: ["repair", "plumbing", "electrical", "appliance", "servicing", "maintenance"] },
  { id: "svc.booking", label: "Booking & Reservations", category: "service", lucide: "CalendarCheck", keywords: ["booking", "reservation", "appointment", "table", "schedule"] },
  { id: "svc.delivery", label: "Delivery & Logistics", category: "service", lucide: "Truck", keywords: ["delivery", "shipping", "logistics", "transport", "warehouse"] },
  { id: "svc.consulting", label: "Consulting & Advisory", category: "service", lucide: "Briefcase", keywords: ["consultation", "advisory", "registration", "audit", "planning"] },

  // Platforms & integrations
  { id: "plat.google", label: "Google & GBP", category: "platform", lucide: "Globe", keywords: ["google", "gbp", "google business profile", "google maps", "google ads", "analytics"] },
  { id: "plat.social", label: "Social Media", category: "platform", lucide: "Share2", keywords: ["facebook", "instagram", "linkedin", "youtube", "twitter", "x", "threads", "tiktok", "pinterest"] },
  { id: "plat.messaging", label: "Messaging & Chat", category: "platform", lucide: "MessageSquare", keywords: ["whatsapp", "messenger", "telegram", "sms", "chat", "inbox"] },
  { id: "plat.commerce", label: "Web & Commerce", category: "platform", lucide: "Store", keywords: ["shopify", "woocommerce", "wordpress", "wix", "squarespace", "razorpay", "stripe"] },

  // Navigation, Actions, Communication, Location, Commerce
  { id: "nav.dashboard", label: "Dashboard & Overview", category: "navigation", lucide: "LayoutDashboard", keywords: ["dashboard", "overview", "home"] },
  { id: "nav.orgs", label: "Organizations & Agencies", category: "navigation", lucide: "Building2", keywords: ["agency", "enterprise", "organization", "branch", "team"] },
  { id: "nav.recovery", label: "Recovery Center", category: "navigation", lucide: "RotateCcw", keywords: ["recovery", "restore", "deleted", "archive"] },
  { id: "act.delete", label: "Delete / Force Delete", category: "action", lucide: "Trash2", keywords: ["delete", "force delete", "purge", "remove"] },
  { id: "act.archive", label: "Archive", category: "action", lucide: "Archive", keywords: ["archive", "pause"] },
  { id: "act.shield", label: "Security & Permissions", category: "action", lucide: "ShieldCheck", keywords: ["security", "permission", "role", "access", "verify", "approve"] },
  { id: "comm.email", label: "Email & Notifications", category: "communication", lucide: "Mail", keywords: ["email", "mail", "newsletter", "notification"] },
  { id: "comm.phone", label: "Phone & Support", category: "communication", lucide: "Phone", keywords: ["phone", "call", "support", "contact"] },
  { id: "loc.pin", label: "Location & Map Pin", category: "location", lucide: "MapPin", keywords: ["location", "address", "map", "city", "branch", "gps"] },
  { id: "com.qr", label: "QR Code & Smart Connect", category: "commerce", lucide: "QrCode", keywords: ["qr", "barcode", "nfc", "coupon", "offer"] },
];

export const FALLBACK_ICON_ID = "nav.dashboard";

/** Strict SVG sanitizer: accepts only clean <svg>...</svg> markup with no scripts, handlers, or external refs. */
export function sanitizeSvg(raw: string): { ok: true; svg: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "SVG markup is required." };
  if (trimmed.length > 32_000) return { ok: false, error: "SVG exceeds the 32 KB safety limit." };
  if (!/^<svg[\s>]/i.test(trimmed) || !/<\/svg>\s*$/i.test(trimmed)) {
    return { ok: false, error: "Input must be a single <svg>…</svg> element." };
  }
  const forbidden: [RegExp, string][] = [
    [/<script[\s>]/i, "Scripts are not allowed in SVG."],
    [/<foreignObject[\s>]/i, "foreignObject elements are not allowed."],
    [/<(iframe|object|embed|link|style)[\s>]/i, "Embedded active/external elements are not allowed."],
    [/&#|&(?:colon|tab|newline);/i, "Encoded characters are not allowed in SVG."],
    [/[\s/"']on[a-z]+\s*=/i, "Inline event handlers (onclick, onload, etc.) are not allowed."],
    [/javascript:/i, "javascript: URLs are not allowed."],
    [/data\s*:\s*text\/html/i, "HTML data URLs are not allowed."],
    [/(?:xlink:)?href\s*=\s*["']\s*(?:https?:|\/\/)/i, "External href resources are not allowed."],
  ];
  for (const [re, error] of forbidden) {
    if (re.test(trimmed)) return { ok: false, error };
  }
  return { ok: true, svg: trimmed };
}

/** Hierarchical icon lookup: exact ID -> mapped target -> keyword match -> fallback. */
export function resolveIcon(query: string | null | undefined, category?: IconCategory): IconEntry {
  const q = (query ?? "").trim().toLowerCase();
  if (q) {
    const byId = UNIVERSAL_ICONS.find((i) => i.id.toLowerCase() === q);
    if (byId) return byId;
    const byTarget = UNIVERSAL_ICONS.find((i) => i.targets?.some((t) => t.toLowerCase() === q));
    if (byTarget) return byTarget;
    const pool = category ? UNIVERSAL_ICONS.filter((i) => i.category === category) : UNIVERSAL_ICONS;
    const byKw = pool.find((i) => i.keywords.some((k) => q.includes(k) || k.includes(q)));
    if (byKw) return byKw;
  }
  return UNIVERSAL_ICONS.find((i) => i.id === FALLBACK_ICON_ID) ?? UNIVERSAL_ICONS[0]!;
}

/** Returns targets from the input list that do not have an explicit target or keyword mapping. */
export function detectMissingMappings(targets: string[]): string[] {
  return targets.filter((raw) => {
    const q = raw.trim().toLowerCase();
    if (!q) return false;
    return !UNIVERSAL_ICONS.some((i) => i.id === q || i.targets?.includes(q) || i.keywords.some((k) => q.includes(k)));
  });
}

/** Returns any duplicate icon IDs in a list of icon entries. */
export function detectDuplicateKeys(keys: string[]): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const k of keys) {
    const norm = k.trim().toLowerCase();
    if (seen.has(norm)) dupes.add(norm);
    seen.add(norm);
  }
  return [...dupes];
}