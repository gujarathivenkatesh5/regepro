// Language display names and script rules for AI writing (reviews, replies, polish).
// Stored language IDs never change; only the labels shown to people do.

export type Script = "latin" | "devanagari" | "bengali" | "gurmukhi" | "gujarati" | "odia" | "tamil" | "telugu" | "kannada" | "malayalam" | "arabic";

/** Start of each Indic Unicode block; every block shares Devanagari's layout. */
const BLOCK: Record<Exclude<Script, "latin" | "arabic">, number> = {
  devanagari: 0x900, bengali: 0x980, gurmukhi: 0xa00, gujarati: 0xa80, odia: 0xb00,
  tamil: 0xb80, telugu: 0xc00, kannada: 0xc80, malayalam: 0xd00,
};

const SCRIPT_NAME: Record<Script, string> = {
  latin: "English (Latin)", devanagari: "Devanagari", bengali: "Bengali", gurmukhi: "Gurmukhi",
  gujarati: "Gujarati", odia: "Odia", tamil: "Tamil", telugu: "Telugu", kannada: "Kannada",
  malayalam: "Malayalam", arabic: "Urdu (Nastaliq/Arabic)",
};

const NATIVE: Record<string, Script> = {
  Telugu: "telugu", Hindi: "devanagari", Marathi: "devanagari", Sanskrit: "devanagari", Konkani: "devanagari",
  Nepali: "devanagari", Tamil: "tamil", Kannada: "kannada", Malayalam: "malayalam", Bengali: "bengali",
  Assamese: "bengali", Gujarati: "gujarati", Punjabi: "gurmukhi", Odia: "odia", Urdu: "arabic",
};

const LABELS: Record<string, string> = {
  "Telugu (Roman script)": "Tenglish (Telugu in English Letters)",
  "Hindi (Roman script)": "Hinglish (Hindi in English Letters)",
  "Tamil (Roman script)": "Tanglish (Tamil in English Letters)",
  "Kannada (Roman script)": "Kanglish (Kannada in English Letters)",
  "Malayalam (Roman script)": "Manglish (Malayalam in English Letters)",
  "Hinglish (Hindi + English)": "Hindi + English mix (English Letters)",
  "Telugu + English": "Telugu + English mix (English Letters)",
  "Tanglish (Tamil + English)": "Tamil + English mix (English Letters)",
  "Kannada + English": "Kannada + English mix (English Letters)",
  "Malayalam + English": "Malayalam + English mix (English Letters)",
};

/** The name people see for a stored language ID — always in English letters. */
export function languageLabel(id: string): string {
  return LABELS[id] ?? id;
}

/** The base language behind an ID ("Telugu (Roman script)" → "Telugu"). */
export function baseLanguage(id: string): string {
  if (id.startsWith("Hinglish")) return "Hindi";
  if (id.startsWith("Tanglish")) return "Tamil";
  return id.replace(/\s*\(.*\)\s*$/, "").replace(/\s*\+\s*English$/, "").trim();
}

export type LanguageMode = "english" | "native" | "roman" | "mixed";

export function languageMode(id: string): LanguageMode {
  if (id === "English" || id === "Indian English") return "english";
  if (id.includes("Roman")) return "roman";
  if (id.includes("+")) return "mixed";
  return NATIVE[id] ? "native" : "english";
}

/** The only script a draft in this language may use (besides digits and punctuation). */
export function targetScript(id: string): Script {
  return languageMode(id) === "native" ? (NATIVE[id] ?? "latin") : "latin";
}

const ROMAN_EXAMPLES: Record<string, string> = {
  Telugu: "Chala manchi service andi. Staff chala friendly ga matladaru. Overall experience excellent ga undi. Definitely recommend chestanu.",
  Hindi: "Service bahut achhi thi aur staff kaafi friendly tha. Overall experience badhiya raha. Definitely recommend karenge.",
  Tamil: "Service romba nalla irundhuchu. Staff ellarum friendly-a pesinanga. Overall experience super-a irundhuchu. Kandippa recommend pannuven.",
  Kannada: "Service tumba chennagittu. Staff ellaru friendly agi maatadidru. Overall experience chennagittu. Khandita recommend maadtini.",
  Malayalam: "Service valare nannayirunnu. Staff ellarum friendly aayi samsarichu. Overall experience nannayirunnu. Theerchayayum recommend cheyyum.",
};

/** Strict script instruction for the AI prompt. */
export function languageInstruction(id: string): string {
  const base = baseLanguage(id);
  const mode = languageMode(id);
  if (mode === "english") return `Write in clear, natural ${id === "Indian English" ? "Indian English" : "English"}, using English letters only.`;
  if (mode === "native") {
    const script = SCRIPT_NAME[targetScript(id)];
    return `Write the whole text in ${base} using ${script} script only. Do not write ${base} words in English letters, do not add words in any other Indian script, and never switch scripts partway through. Only a brand or business name may stay as it is written.`;
  }
  const native = NATIVE[base] ? SCRIPT_NAME[NATIVE[base]] : "native";
  const example = ROMAN_EXAMPLES[base];
  const core = mode === "roman"
    ? `Write ${base} phonetically in English (Latin) letters — this is transliteration, not translation: the sentences are ${base}, spelled with a–z. Common English words (service, staff, friendly, experience) may appear naturally.`
    : `Mix ${base} and English naturally, the way people type on their phones, written entirely in English (Latin) letters.`;
  return `${core} Every word must use only the letters a–z/A–Z, digits and punctuation — never a single ${native} script character. Keep spelling consistent and conversational, not formal or machine-like.${example ? ` Example of the right style: "${example}"` : ""}`;
}

// ---------- Script repair (deterministic, no extra AI call) ----------

const CONS: Record<number, string> = {
  0x15: "k", 0x16: "kh", 0x17: "g", 0x18: "gh", 0x19: "ng",
  0x1a: "ch", 0x1b: "chh", 0x1c: "j", 0x1d: "jh", 0x1e: "ny",
  0x1f: "t", 0x20: "th", 0x21: "d", 0x22: "dh", 0x23: "n",
  0x24: "t", 0x25: "th", 0x26: "d", 0x27: "dh", 0x28: "n", 0x29: "n",
  0x2a: "p", 0x2b: "ph", 0x2c: "b", 0x2d: "bh", 0x2e: "m",
  0x2f: "y", 0x30: "r", 0x31: "r", 0x32: "l", 0x33: "l", 0x34: "zh", 0x35: "v",
  0x36: "sh", 0x37: "sh", 0x38: "s", 0x39: "h",
  0x58: "q", 0x59: "kh", 0x5a: "gh", 0x5b: "z", 0x5c: "r", 0x5d: "rh", 0x5e: "f", 0x5f: "y",
};
const VOWEL: Record<number, string> = {
  0x05: "a", 0x06: "aa", 0x07: "i", 0x08: "ee", 0x09: "u", 0x0a: "oo", 0x0b: "ru", 0x0c: "lu",
  0x0d: "e", 0x0e: "e", 0x0f: "e", 0x10: "ai", 0x11: "o", 0x12: "o", 0x13: "o", 0x14: "au",
  0x60: "ru", 0x61: "lu", 0x72: "", 0x73: "",
};
const MATRA: Record<number, string> = {
  0x3e: "a", 0x3f: "i", 0x40: "ee", 0x41: "u", 0x42: "oo", 0x43: "ru", 0x44: "ru",
  0x45: "e", 0x46: "e", 0x47: "e", 0x48: "ai", 0x49: "o", 0x4a: "o", 0x4b: "o", 0x4c: "au",
};
const CHILLU: Record<number, string> = { 0xd7a: "n", 0xd7b: "n", 0xd7c: "r", 0xd7d: "l", 0xd7e: "l", 0xd7f: "k", 0xd54: "m", 0xd55: "y", 0xd56: "zh" };
const NORTH = new Set<Script>(["devanagari", "bengali", "gurmukhi", "gujarati", "odia"]);

function scriptOf(cp: number): Exclude<Script, "latin" | "arabic"> | null {
  if (cp < 0x900 || cp > 0xd7f) return null;
  for (const [name, start] of Object.entries(BLOCK) as [Exclude<Script, "latin" | "arabic">, number][]) {
    if (cp >= start && cp < start + 0x80) return name;
  }
  return null;
}

/** Spell Indian-script words in casual English letters (e.g. "చాలా మంచి" → "chala manchi"). */
export function transliterateToLatin(text: string): string {
  const cps = Array.from(text, (c) => c.codePointAt(0) ?? 0);
  let out = "";
  for (let i = 0; i < cps.length; i++) {
    const cp = cps[i] ?? 0;
    const chillu = CHILLU[cp];
    if (chillu !== undefined) { out += chillu; continue; }
    const script = scriptOf(cp);
    if (!script) { out += String.fromCodePoint(cp); continue; }
    const off = cp - BLOCK[script];
    if (off === 0x64 || off === 0x65) { out += "."; continue; }
    if (off >= 0x66 && off <= 0x6f) { out += String(off - 0x66); continue; }
    if (off === 0x01 || off === 0x02 || (script === "gurmukhi" && off === 0x70)) {
      const next = cps[i + 1] ?? 0;
      const nScript = scriptOf(next);
      const nOff = nScript ? next - BLOCK[nScript] : -1;
      out += nOff >= 0x2a && nOff <= 0x2e ? "m" : "n";
      continue;
    }
    if (off === 0x03) { out += "h"; continue; }
    if (script === "bengali" && off === 0x4e) { out += "t"; continue; }
    const vowel = VOWEL[off];
    if (vowel !== undefined) { out += vowel; continue; }
    const cons = CONS[off];
    if (cons !== undefined) {
      let j = i + 1;
      while (j < cps.length && (cps[j] ?? 0) === BLOCK[script] + 0x3c) j++; // nukta
      const next = cps[j] ?? 0;
      const nOff = scriptOf(next) === script ? next - BLOCK[script] : -1;
      const matra = MATRA[nOff];
      if (nOff === 0x4d) { out += cons; i = j; continue; }
      if (matra !== undefined) { out += cons + matra; i = j; continue; }
      // Inherent vowel; north Indian scripts drop it at the end of a word.
      const wordEnds = nOff < 0 || !(CONS[nOff] !== undefined || VOWEL[nOff] !== undefined || nOff === 0x01 || nOff === 0x02 || nOff === 0x03);
      const nextIsMark = nOff === 0x01 || nOff === 0x02;
      out += cons + (NORTH.has(script) && wordEnds && !nextIsMark ? "" : "a");
      i = j - 1;
      continue;
    }
    // Other marks (length marks, addak, nukta alone) carry no sound of their own.
  }
  return out;
}

/** Move letters typed in another Indian script into the target script where the same letter exists. */
function convertIndic(text: string, target: Exclude<Script, "latin" | "arabic">): string {
  return Array.from(text, (ch) => {
    const cp = ch.codePointAt(0) ?? 0;
    const script = scriptOf(cp);
    if (!script || script === target) return ch;
    const mapped = String.fromCodePoint(BLOCK[target] + (cp - BLOCK[script]));
    return /\p{Assigned}/u.test(mapped) ? mapped : ch;
  }).join("");
}

function counts(text: string) {
  let latin = 0; let indic = 0; let arabic = 0;
  const byScript: Partial<Record<Script, number>> = {};
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (/[A-Za-z]/.test(ch)) latin++;
    else if (cp >= 0x600 && cp <= 0x6ff) arabic++;
    else {
      const s = scriptOf(cp);
      if (s && /\p{L}/u.test(ch)) { indic++; byScript[s] = (byScript[s] ?? 0) + 1; }
    }
  }
  return { latin, indic, arabic, byScript };
}

export type ScriptCheck = { text: string; changed: boolean; problem: string | null };

/**
 * Make a finished draft follow its language's script without another AI call:
 * English/Roman/mixed modes get any stray Indian-script words spelled in English letters,
 * native modes get letters from other Indian scripts moved into the right script.
 * A native draft written mostly in English letters cannot be fixed here and is reported.
 */
export function enforceScript(text: string, language: string): ScriptCheck {
  const target = targetScript(language);
  if (target === "latin") {
    const before = counts(text);
    if (!before.indic) return { text, changed: false, problem: before.arabic ? "contains Urdu script in an English-letters language" : null };
    const fixed = transliterateToLatin(text);
    return { text: fixed, changed: fixed !== text, problem: null };
  }
  if (target === "arabic") {
    const c = counts(text);
    return { text, changed: false, problem: c.arabic < c.latin + c.indic ? "not written in Urdu script" : null };
  }
  const fixed = convertIndic(text, target);
  const c = counts(fixed);
  const own = c.byScript[target] ?? 0;
  const problem = own === 0 || c.latin > own ? `written mostly in English letters instead of ${SCRIPT_NAME[target]} script` : null;
  return { text: fixed, changed: fixed !== text, problem };
}

/** Apply the script rule when a specific language was asked for ("match" keeps the review's own language). */
export function applyScript(text: string, language: string | null | undefined): string {
  if (!language || language === "match") return text;
  return enforceScript(text, language).text;
}
