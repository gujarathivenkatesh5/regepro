// Automatic place & proper-name protection for every AI review, reply, polish and translation.
// Always on: names come from the business's saved profile (never the customer's location), are
// listed in the prompt as proper nouns, and a deterministic pass swaps an English place name left
// inside native-script output for its verified local spelling. Business/brand/branch names stay as written.

/** Every AI feature that writes or rewrites a review or reply gets this protection. */
export const PLACE_PROTECTED_FEATURES = ["review", "review_reply", "staff"] as const;
export const PLACE_PROTECTION_MARKER = "PLACE & PROPER-NAME PROTECTION";

export function needsPlaceProtection(feature: string): boolean {
  return (PLACE_PROTECTED_FEATURES as readonly string[]).includes(feature);
}

export type PlaceScript = "telugu" | "devanagari" | "tamil" | "kannada" | "malayalam" | "bengali" | "gujarati";

const SCRIPT_LABEL: Record<PlaceScript, string> = {
  telugu: "Telugu", devanagari: "Hindi/Devanagari", tamil: "Tamil", kannada: "Kannada",
  malayalam: "Malayalam", bengali: "Bengali", gujarati: "Gujarati",
};
const SCRIPT_START: Record<PlaceScript, number> = {
  devanagari: 0x900, bengali: 0x980, gujarati: 0xa80, tamil: 0xb80, telugu: 0xc00, kannada: 0xc80, malayalam: 0xd00,
};

type Spelling = { aliases?: string[] } & Partial<Record<PlaceScript, string>>;

/** Verified local spellings. A name not listed keeps its official name (spelled by sound, never by meaning). */
export const VERIFIED_PLACE_SPELLINGS: Record<string, Spelling> = {
  Kurnool: { telugu: "కర్నూలు", devanagari: "कुरनूल" },
  Kodumur: { aliases: ["Kodumuru"], telugu: "కోడుమూరు" },
  Nandyal: { telugu: "నంద్యాల", devanagari: "नंद्याल" },
  Hyderabad: { telugu: "హైదరాబాద్", devanagari: "हैदराबाद", tamil: "ஹைதராபாத்", kannada: "ಹೈದರಾಬಾದ್", malayalam: "ഹൈദരാബാദ്" },
  Secunderabad: { telugu: "సికింద్రాబాద్", devanagari: "सिकंदराबाद" },
  Vijayawada: { telugu: "విజయవాడ", devanagari: "विजयवाड़ा" },
  Visakhapatnam: { aliases: ["Vizag", "Vishakhapatnam"], telugu: "విశాఖపట్నం", devanagari: "विशाखापत्तनम" },
  Tirupati: { telugu: "తిరుపతి", devanagari: "तिरुपति", tamil: "திருப்பதி" },
  Guntur: { telugu: "గుంటూరు", devanagari: "गुंटूर" },
  Nellore: { telugu: "నెల్లూరు" },
  Anantapur: { aliases: ["Anantapuramu"], telugu: "అనంతపురం" },
  Kadapa: { aliases: ["Cuddapah"], telugu: "కడప" },
  Warangal: { telugu: "వరంగల్", devanagari: "वारंगल" },
  Karimnagar: { telugu: "కరీంనగర్" },
  Kakinada: { telugu: "కాకినాడ" },
  Ongole: { telugu: "ఒంగోలు" },
  "Andhra Pradesh": { telugu: "ఆంధ్రప్రదేశ్", devanagari: "आंध्र प्रदेश" },
  Telangana: { telugu: "తెలంగాణ", devanagari: "तेलंगाना" },
  Bengaluru: { aliases: ["Bangalore"], telugu: "బెంగళూరు", devanagari: "बेंगलुरु", tamil: "பெங்களூரு", kannada: "ಬೆಂಗಳೂರು", malayalam: "ബെംഗളൂരു" },
  Chennai: { aliases: ["Madras"], telugu: "చెన్నై", devanagari: "चेन्नई", tamil: "சென்னை", kannada: "ಚೆನ್ನೈ", malayalam: "ചെന്നൈ" },
  Mumbai: { aliases: ["Bombay"], telugu: "ముంబై", devanagari: "मुंबई", tamil: "மும்பை", kannada: "ಮುಂಬೈ", malayalam: "മുംബൈ", gujarati: "મુંબઈ" },
  "New Delhi": { telugu: "న్యూఢిల్లీ", devanagari: "नई दिल्ली" },
  Delhi: { telugu: "ఢిల్లీ", devanagari: "दिल्ली", tamil: "டெல்லி" },
  Kolkata: { aliases: ["Calcutta"], devanagari: "कोलकाता", bengali: "কলকাতা" },
  Pune: { devanagari: "पुणे" },
  Patna: { devanagari: "पटना" },
  Bihar: { devanagari: "बिहार" },
  Karnataka: { telugu: "కర్ణాటక", devanagari: "कर्नाटक", kannada: "ಕರ್ನಾಟಕ" },
  Mysuru: { aliases: ["Mysore"], kannada: "ಮೈಸೂರು" },
  "Tamil Nadu": { telugu: "తమిళనాడు", devanagari: "तमिलनाडु", tamil: "தமிழ்நாடு" },
  Kerala: { devanagari: "केरल", malayalam: "കേരളം" },
  Kochi: { aliases: ["Cochin"], malayalam: "കൊച്ചി" },
  Thiruvananthapuram: { aliases: ["Trivandrum"], malayalam: "തിരുവനന്തപുരം" },
  Maharashtra: { devanagari: "महाराष्ट्र" },
  Coimbatore: { tamil: "கோயம்புத்தூர்" },
  Madurai: { tamil: "மதுரை" },
  Ahmedabad: { devanagari: "अहमदाबाद", gujarati: "અમદાવાદ" },
  Gujarat: { devanagari: "गुजरात", gujarati: "ગુજરાત" },
};

const norm = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim();
const keyOf = (s: string) => norm(s).toLowerCase();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole-word match for a Latin name ("Kurnool" but not "Kurnoolu"). */
const wordRe = (name: string, flags = "i") => new RegExp(`(?<![A-Za-z])${escapeRe(name).replace(/ /g, "\\s+")}(?![A-Za-z])`, flags);

/** Canonical dictionary entry for a name or alias. */
export function verifiedPlace(name: string): { canonical: string; spelling: Spelling } | null {
  const k = keyOf(name);
  for (const [canonical, spelling] of Object.entries(VERIFIED_PLACE_SPELLINGS)) {
    if (keyOf(canonical) === k || (spelling.aliases ?? []).some((a) => keyOf(a) === k)) return { canonical, spelling };
  }
  return null;
}

/** Every Latin form (name + aliases) of a dictionary place. */
function latinForms(canonical: string): string[] {
  return [canonical, ...(VERIFIED_PLACE_SPELLINGS[canonical]?.aliases ?? [])];
}

/** Address/location text → clean place parts: no door numbers, PIN codes or empty pieces. */
export function splitPlaceParts(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .split(/[,;\n|/]+|\s+-\s+/)
    .map((p) => norm(p
      .replace(/^(d\.?\s?no\.?|door\s*no\.?|h\.?\s?no\.?|plot\s*no\.?|plot|flat\s*no\.?|shop\s*no\.?|#)\s*[\w-]*\s*/i, "")
      .replace(/^\d[\d/-]*[a-z]?\b\s*/i, "")
      .replace(/\b\d{6}\b/g, "")
      .replace(/\bpin(code)?\s*:?\s*$/i, "")))
    .filter((p) => /\p{L}{2,}/u.test(p) && p.length <= 60);
}

export type PlaceSource = {
  name?: string | null;
  location?: string | null;
  address?: string | null;
  city?: string | null;
  district?: string | null;
  state?: string | null;
  country?: string | null;
  branches?: { name?: string | null; city?: string | null; address?: string | null }[];
};

export type ProtectedPlaces = {
  /** Business, brand and branch names: never translated or respelled. */
  names: string[];
  /** Geographical names from the saved profile. */
  places: string[];
  /** One-line summary of the business's saved location ("" when none). */
  summary: string;
};

const MAX_PLACES = 20;

/** Pulls every protected name out of the business's own saved profile. */
export function protectedPlaces(src: PlaceSource): ProtectedPlaces {
  const names: string[] = [];
  const places: string[] = [];
  const seen = new Set<string>();
  const add = (list: string[], v: string | null | undefined) => {
    const n = norm(v ?? "");
    if (!n || seen.has(keyOf(n))) return;
    seen.add(keyOf(n));
    list.push(n);
  };
  add(names, src.name);
  for (const b of src.branches ?? []) add(names, b.name);

  const texts = [src.location, src.city, src.district, src.state, src.address, src.country,
    ...(src.branches ?? []).flatMap((b) => [b.city, b.address])];
  for (const t of texts) for (const part of splitPlaceParts(t)) if (places.length < MAX_PLACES) add(places, part);
  // Known places hidden inside a longer part ("Gandhinagar Kurnool", "Kodumur Mandal").
  const all = texts.filter(Boolean).join(" , ");
  for (const canonical of Object.keys(VERIFIED_PLACE_SPELLINGS)) {
    if (places.length >= MAX_PLACES) break;
    if (latinForms(canonical).some((f) => wordRe(f).test(all))) add(places, canonical);
  }

  const summary = [src.location, src.address, src.city, src.district, src.state]
    .map((v) => norm(v ?? "")).filter(Boolean)
    .filter((v, i, arr) => arr.findIndex((x) => keyOf(x) === keyOf(v)) === i)
    .join(", ").slice(0, 300);
  return { names, places, summary };
}

function spellingNote(place: string): string {
  const hit = verifiedPlace(place);
  if (!hit) return "";
  const parts = (Object.keys(SCRIPT_LABEL) as PlaceScript[])
    .map((s) => (hit.spelling[s] ? `${SCRIPT_LABEL[s]} "${hit.spelling[s]}"` : ""))
    .filter(Boolean);
  return parts.length ? ` — verified spelling: ${parts.join(", ")}` : "";
}

/** The always-on prompt block. Never asks the model to add the location; only protects it. */
export function placeProtectionBlock(p: ProtectedPlaces): string {
  const q = (s: string) => `"${s.replace(/"/g, "'")}"`;
  const lines = [
    `**${PLACE_PROTECTION_MARKER} (always applies, highest priority after safety):**`,
    p.summary
      ? `- Business location on record (the business's saved address, not the customer's location): ${q(p.summary)}.`
      : "- No business location is on record. Do not invent or guess one, and never use the customer's own location.",
  ];
  if (p.places.length) {
    lines.push("- Protected place names (states, districts, mandals, cities, towns, villages, localities, areas, landmarks):");
    for (const place of p.places) lines.push(`  • ${q(place)}${spellingNote(place)}`);
  }
  if (p.names.length) lines.push(`- Protected business, brand and branch names (keep exactly as written, in every language): ${p.names.map(q).join(", ")}.`);
  lines.push(
    "- Place names and business names are proper nouns. NEVER translate them by their ordinary dictionary meaning (for example never turn \"Gandhinagar\", \"Kotha Peta\", \"Old Town\" or \"Hill Colony\" into words for \"new\", \"street\", \"town\" or \"hill\").",
    "- In a native Indian script, use the verified spelling shown above when there is one; otherwise keep the official name, written sound-for-sound in that script or left as written. In English or English-letter styles (Hinglish, Tenglish, mixed), keep the official English spelling.",
    "- This also applies to any other place, area, landmark or brand name that appears in the customer's words or in a review being answered, translated or rewritten.",
    "- Do NOT add the location just because it is listed here. Mention it at most once, only when it fits naturally (or when the text being rewritten already mentions it).",
    "- Never invent visits, trips, branch visits, distances, directions, landmarks or location-based claims.",
  );
  return lines.join("\n");
}

/** Puts the protection block before the task prompt (idempotent). */
export function withPlaceProtection(prompt: string, p: ProtectedPlaces): string {
  if (prompt.includes(PLACE_PROTECTION_MARKER)) return prompt;
  return `${placeProtectionBlock(p)}\n\n${prompt}`;
}

/** The Indian script most of the text is written in, or null for Latin/mixed text. */
export function dominantPlaceScript(text: string): PlaceScript | null {
  const counts = new Map<PlaceScript, number>();
  let latin = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (/[A-Za-z]/.test(ch)) { latin++; continue; }
    for (const [s, start] of Object.entries(SCRIPT_START) as [PlaceScript, number][]) {
      if (cp >= start && cp < start + 0x80) { counts.set(s, (counts.get(s) ?? 0) + 1); break; }
    }
  }
  let best: PlaceScript | null = null;
  let max = 0;
  for (const [s, n] of counts) if (n > max) { best = s; max = n; }
  return best && max > latin ? best : null;
}

/**
 * Native-script output that still has an English place name ("Kurnool" inside Telugu) gets the verified
 * local spelling. Business, brand and branch names are left exactly as written. English text is unchanged.
 */
export function repairPlaceSpellings(text: string, p: ProtectedPlaces): string {
  // Mask protected business names so a place inside them ("Kurnool Dental Care") is not touched.
  const masks: string[] = [];
  let out = text;
  for (const name of [...p.names].sort((a, b) => b.length - a.length)) {
    if (!/[A-Za-z]/.test(name)) continue;
    out = out.replace(wordRe(name, "gi"), (m) => { masks.push(m); return `\uE000${masks.length - 1}\uE000`; });
  }
  // Judge the language without the (usually English) business names.
  const script = dominantPlaceScript(out.replace(/\uE000\d+\uE000/g, ""));
  if (!script) return text;
  const canonicals = new Set<string>();
  for (const place of p.places) { const hit = verifiedPlace(place); if (hit) canonicals.add(hit.canonical); }
  for (const canonical of [...canonicals].sort((a, b) => b.length - a.length)) {
    const local = VERIFIED_PLACE_SPELLINGS[canonical]?.[script];
    if (!local) continue;
    for (const form of latinForms(canonical)) out = out.replace(wordRe(form, "gi"), local);
  }
  return out.replace(/\uE000(\d+)\uE000/g, (_, i: string) => masks[Number(i)] ?? "");
}
