// Deterministic, zero-AI-cost review & reply repair and quality telemetry engine.
// Runs after generation to strip artifacts, normalize spacing/script/double honorifics,
// fix unambiguous common typos, and score quality without any extra model calls.

import { baseLanguage, enforceScript, languageMode } from "./language-script";
import { hasRepetitiveOpeningCliche, hasRepetitiveReplyOpeningCliche, OVERUSED_PHRASES } from "./review-diversity";
import { LENGTH_WORD_RANGE } from "./review-prompt";
import type { ReviewLength } from "./review-rules";

export type RepairTag =
  | "code_fence"
  | "preamble_or_markup"
  | "outer_quotes"
  | "spacing"
  | "merged_micro_paragraphs"
  | "double_honorific"
  | "duplicate_word"
  | "english_typo"
  | "roman_telugu_spelling"
  | "sms_shorthand"
  | "script_normalized";

export type RepairResult = {
  text: string;
  repairs: RepairTag[];
  scriptProblem: string | null;
};

export type QualityReport = {
  wordCount: number;
  paragraphCount: number;
  inLengthRange: boolean;
  missingItems: string[];
  warnings: string[];
  score: number;
  /** Heuristic human-likeness score (0–100) based on burstiness, starter variety, and absence of AI clichés. */
  humanScore: number;
  /** Standard deviation of sentence word lengths (higher = more natural human burstiness). */
  burstiness: number;
};

const ENGLISH_TYPOS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bmomments\b/gi, "moments"],
  [/\brecomend\b/gi, "recommend"],
  [/\brecommned\b/gi, "recommend"],
  [/\brecieve\b/gi, "receive"],
  [/\bseperate\b/gi, "separate"],
  [/\bdefinately\b/gi, "definitely"],
  [/\bdefinatly\b/gi, "definitely"],
  [/\baccomodate\b/gi, "accommodate"],
  [/\boccured\b/gi, "occurred"],
  [/\bexperiance\b/gi, "experience"],
  [/\bprofeshional\b/gi, "professional"],
  [/\bprofesional\b/gi, "professional"],
  [/\bbeautifull\b/gi, "beautiful"],
  [/\bwonderfull\b/gi, "wonderful"],
  [/\bhelfull\b/gi, "helpful"],
  [/\bfrendly\b/gi, "friendly"],
  [/\bservise\b/gi, "service"],
  [/\bqualitiy\b/gi, "quality"],
  [/\bphotograhy\b/gi, "photography"],
  [/\bdelcious\b/gi, "delicious"],
  [/\bhygenic\b/gi, "hygienic"],
  [/\bambiencee\b/gi, "ambience"],
];

// Unambiguous clipped / misspelled / textbook Roman Telugu words caught in live drafts.
const ROMAN_TELUGU_FIXES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bchesukunanu\b/gi, "chesukunnanu"],
  [/\bchusukunaru\b/gi, "chusukunnaru"],
  [/\bpanlu\b/gi, "panulu"],
  [/\bpetru\b/gi, "pettaru"],
  [/\bathana\b/gi, "ayana"],
  [/\bani\s+pinchindi\b/gi, "anipinchindi"],
  [/\bandarki\b/gi, "andariki"],
  [/\brenduti\b/gi, "rendintini"],
  [/\bunna\s+andi\b/gi, "undi andi"],
  [/\bochindi\b/gi, "vachindi"],
  [/\bochayi\b/gi, "vachayi"],
  [/\bocharu\b/gi, "vacharu"],
  [/\bprati\s+oka\b/gi, "prathi"],
  [/\bmariyu\b/gi, "and"],
  [/\bdhairyam\s+isthu\b/gi, "support isthu"],
  [/\bdhairyam\s+icharu\b/gi, "support chesaru"],
  [/\bexpect\s+chesinandhukante\b/gi, "expect chesinadanikante"],
  [/\btaggattu\s+varaku\b/gi, "taggattu ga"],
];

// Unambiguous SMS shorthand that looks unprofessional in Romanized/mixed Indic reviews.
const ROMAN_SMS_FIXES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bcrt\b/gi, "correct"],
  [/\bplz\b/gi, "please"],
  [/\bthx\b/gi, "thanks"],
  [/\bvry\b/gi, "very"],
  [/\bnyc\b/gi, "nice"],
  [/\bgr8\b/gi, "great"],
  [/\bbcoz\b/gi, "because"],
  [/\bawsm\b/gi, "awesome"],
];

// Textbook/newsreader words (Indic Romanized + worldwide Latin) that sound robotic in everyday speech.
const unicodeWordRe = (body: string) => new RegExp(`(?<![\\p{L}\\p{M}])(?:${body})(?![\\p{L}\\p{M}])`, "iu");
const TEXTBOOK_INDIC_PATTERNS: Readonly<Record<string, RegExp>> = {
  Telugu: unicodeWordRe("vivaham|prarambham|pramukhamaina|sambandhinchina|mariyu"),
  Hindi: unicodeWordRe("evam|tatha|kintu|parantu|atyant|prasann"),
  Tamil: unicodeWordRe("matrum|enave|aagave|migavum"),
  Kannada: unicodeWordRe("mattu|aadagiyoo|athyanta"),
  Malayalam: unicodeWordRe("enniva|athaayathu"),
  Bengali: unicodeWordRe("ebong|atyanta"),
  Marathi: unicodeWordRe("parantu|tathapi|atyanta|tasech"),
  Gujarati: unicodeWordRe("tatha|evam|parantu|atyanta"),
  Punjabi: unicodeWordRe("parantu|kintu|atyant"),
  Odia: unicodeWordRe("ebam|tatha|parantu"),
  Assamese: unicodeWordRe("ebong|atyanta"),
  Nepali: unicodeWordRe("tatha|evam|parantu|atyanta"),
  Spanish: unicodeWordRe("sin\\s+embargo|por\\s+consiguiente|en\\s+conclusión"),
  French: unicodeWordRe("cependant|néanmoins|par\\s+ailleurs|en\\s+somme"),
  German: unicodeWordRe("darüber\\s+hinaus|nichtsdestotrotz|äußerst\\s+empfehlenswert"),
  Portuguese: unicodeWordRe("outrossim|contudo|além\\s+disso|em\\s+suma"),
  Italian: unicodeWordRe("tuttavia|pertanto|altamente\\s+consigliato"),
  Dutch: unicodeWordRe("bovendien|desondanks|zeer\\s+aan\\s+te\\s+bevelen"),
  Turkish: unicodeWordRe("bununla\\s+birlikte|netice\\s+itibarıyla"),
  Indonesian: unicodeWordRe("akan\\s+tetapi|oleh\\s+karena\\s+itu|sangat\\s+direkomendasikan"),
  Malay: unicodeWordRe("namun\\s+demikian|di\\s+samping\\s+itu"),
  Vietnamese: unicodeWordRe("tuy\\s+nhiên|hơn\\s+nữa|rất\\s+khuyến\\s+khích"),
  Filipino: unicodeWordRe("gayunpaman|bukod\\s+dito|lubos\\s+kong\\s+inirerekomenda"),
  Swahili: unicodeWordRe("hata\\s+hivyo|zaidi\\s+ya\\s+hayo"),
};

// Positive-draft contrastive "but" misuse patterns (flagged when no negative cue appears).
const CONTRAST_WORD_PATTERNS: Readonly<Record<string, RegExp>> = {
  Telugu: /\bkani\b/i,
  Hindi: /\b(?:lekin|parantu)\b/i,
  Tamil: /\b(?:aanaa|aanaal)\b/i,
  Kannada: /\baadare\b/i,
  Malayalam: /\bpakshe\b/i,
  Bengali: /\bkintu\b/i,
  Marathi: /\bparantu\b/i,
  Gujarati: /\bparantu\b/i,
  Punjabi: /\bparantu\b/i,
  Odia: /\bkintu\b/i,
  Assamese: /\bkintu\b/i,
  Urdu: /\b(?:lekin|magar)\b/i,
  Konkani: /\bpun\b/i,
  Nepali: /\btara\b/i,
  Spanish: /\b(?:pero|sin\s+embargo)\b/i,
  French: /\b(?:mais|cependant)\b/i,
  German: /\b(?:aber|jedoch)\b/i,
  Portuguese: /\b(?:mas|contudo)\b/i,
  Italian: /\b(?:ma|tuttavia)\b/i,
  Dutch: /\b(?:maar|echter)\b/i,
  Turkish: /\b(?:ama|fakat)\b/i,
  Indonesian: /\b(?:tetapi|namun)\b/i,
  Malay: /\b(?:tetapi|tapi)\b/i,
  Vietnamese: /\b(?:nhưng|tuy\s+nhiên)\b/i,
  Filipino: /\b(?:pero|gayunpaman)\b/i,
  Swahili: /\b(?:lakini|hata\s+hivyo)\b/i,
};
const GLOBAL_LATIN_NATIVE_SET = new Set([
  "Spanish", "French", "German", "Portuguese", "Italian", "Dutch",
  "Turkish", "Indonesian", "Malay", "Vietnamese", "Filipino", "Swahili",
]);
const NEGATIVE_CUE_RE = unicodeWordRe("late|delay|slow|wait|issue|problem|cold|dirty|rude|missing|broken|wrong|costly|expensive|crowd|noise|less|small|improve|better|however|though|not\\s+good|bad|average|disappoint|unhappy|takkuva|lekapoy|kashtam|kharab|kam|nahi|illai|illa|kharap|malo|lento|tarde|sucio|caro|mauvais|lent|retard|sale|cher|schlecht|langsam|verspätet|teuer|ruim|demorado|lambat|mahal|kotor|kurang|tidak|kötü|yavaş|geç|pahalı|chậm|đắt|mbaya|ghali|kulang|mabagal");

// Common English function words where immediate repetition is always a stutter (never Indic reduplication like "chala chala").
const ENGLISH_STUTTER_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from", "had", "has", "have",
  "he", "her", "his", "i", "in", "is", "it", "its", "my", "of", "on", "or", "our", "she", "that",
  "the", "their", "them", "they", "this", "to", "very", "was", "we", "were", "with", "would", "you", "your",
]);

// Known English filler sentences that frequently leak into Roman/mixed Indic drafts.
const ENGLISH_LEAK_PATTERNS: ReadonlyArray<RegExp> = [
  /\bglad\s+i\s+(?:picked|chose|went\s+with)\s+them\b/i,
  /\bhighly\s+recommend\s+(?:them|this\s+place)\s+to\s+everyone\b/i,
  /\bwould\s+definitely\s+(?:recommend|come\s+back|visit\s+again)\b/i,
  /\boverall\s+it\s+was\s+a\s+(?:great|wonderful|amazing|fantastic)\s+experience\b/i,
  /\bthank\s+you\s+so\s+much\s+for\s+the\s+wonderful\s+service\b/i,
];

function matchCase(source: string, replacement: string): string {
  if (!source) return replacement;
  if (source === source.toUpperCase() && source.length > 1) return replacement.toUpperCase();
  if (source[0] === source[0]?.toUpperCase()) return (replacement[0] ?? "").toUpperCase() + replacement.slice(1);
  return replacement;
}

const NO_SPACE_SCRIPT_RE = /[\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF]/;
const THAI_RUN_RE = /[\u0E00-\u0E7F]+/g;
const CJK_RUN_RE = /[\u3040-\u30FF\u4E00-\u9FFF]+/g;
const KANA_RE = /[\u3040-\u30FF]/;

function segmentWordCount(run: string, locale: string, fallbackCharsPerWord: number): number {
  try {
    const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: string }) => { segment(s: string): Iterable<{ isWordLike?: boolean }> } }).Segmenter;
    if (Seg) {
      let n = 0;
      for (const seg of new Seg(locale, { granularity: "word" }).segment(run)) {
        if (seg.isWordLike) n++;
      }
      if (n > 0) return n;
    }
  } catch {
    // Fall back to character-ratio estimate if Intl.Segmenter is unavailable.
  }
  return Math.max(1, Math.round(run.length / fallbackCharsPerWord));
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  if (!NO_SPACE_SCRIPT_RE.test(trimmed)) {
    return trimmed.split(/\s+/).filter(Boolean).length;
  }
  let total = 0;
  const withoutNoSpace = trimmed
    .replace(THAI_RUN_RE, (run) => {
      total += segmentWordCount(run, "th", 4.5);
      return " ";
    })
    .replace(CJK_RUN_RE, (run) => {
      total += segmentWordCount(run, KANA_RE.test(run) ? "ja" : "zh", 2);
      return " ";
    });
  const rest = withoutNoSpace.trim();
  if (rest) total += rest.split(/\s+/).filter(Boolean).length;
  return total;
}

function countParagraphs(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\n{2,}/).filter((p) => p.trim().length > 0).length;
}

function stripPreambleAndMarkup(input: string): { text: string; changed: boolean } {
  let text = input;
  let changed = false;
  const META_LINE_RE =
    /^(?:final\s+(?:outputs?|check)\b.*|self[\s-]?check\b.*|all\s+checks?\s+passed\.?|checks?\s+passed\.?|here(?:'s|\s+is)\b.*:\s*|sure[!.,].*:\s*|(?:updated\s+|final\s+)?review(?:\s+text)?\s*:\s*|draft(?:\s+text)?\s*:\s*|reply(?:\s+text)?\s*:\s*|output\s*:\s*)$/i;
  const lines = text.split("\n");
  while (lines.length > 1) {
    const first = lines[0]?.trim() ?? "";
    if (!first || META_LINE_RE.test(first)) {
      lines.shift();
      changed = true;
      continue;
    }
    break;
  }
  if (changed) text = lines.join("\n").trimStart();

  // Also strip inline meta-check prefixes glued onto the start of paragraph 1.
  const strippedInline = text
    .replace(/^(?:final\s+(?:outputs?|check)[^.\n:]*[.:]\s*)+/i, "")
    .replace(/^(?:all\s+checks?\s+passed[.:]\s*)/i, "")
    .replace(/^(?:(?:updated\s+|final\s+)?review(?:\s+text)?\s*:\s*|(?:draft|reply)(?:\s+text)?\s*:\s*|output\s*:\s*)/i, "");
  if (strippedInline !== text) {
    text = strippedInline.trimStart();
    changed = true;
  }

  const withoutMd = text
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/^#{1,6}\s+/gm, "");
  if (withoutMd !== text) {
    text = withoutMd;
    changed = true;
  }
  return { text, changed };
}

function collapseMicroParagraphs(text: string): { text: string; changed: boolean } {
  const splitRaw = text.split(/\n{2,}/).filter((p) => p.trim().length > 0);
  const paras = splitRaw
    .map((p) => p.replace(/\n+/g, " ").replace(/[ \t]{2,}/g, " ").trim())
    .filter(Boolean);
  if (paras.length <= 1) {
    const joined = paras[0] ?? text.trim();
    return { text: joined, changed: joined !== text.trim() };
  }
  const totalWords = countWords(paras.join(" "));
  // Keep paragraph count flexible (never locked), while preventing choppy 3-4 tiny paragraphs
  // on short/medium reviews or runaway 1-sentence scatter on long reviews.
  const maxParas = totalWords <= 95 ? 2 : Math.max(2, Math.floor(totalWords / 45));
  let changed = paras.some((p, i) => p !== splitRaw[i]?.trim());

  while (paras.length >= 3) {
    const tinyIdx = paras.findIndex((p) => countWords(p) < 10);
    if (tinyIdx === -1) break;
    const mergeLeft =
      tinyIdx > 0 &&
      (tinyIdx === paras.length - 1 || countWords(paras[tinyIdx - 1]!) <= countWords(paras[tinyIdx + 1]!));
    if (mergeLeft) {
      paras[tinyIdx - 1] = `${paras[tinyIdx - 1]} ${paras[tinyIdx]}`;
      paras.splice(tinyIdx, 1);
    } else {
      paras[tinyIdx] = `${paras[tinyIdx]} ${paras[tinyIdx + 1]}`;
      paras.splice(tinyIdx + 1, 1);
    }
    changed = true;
  }

  while (paras.length > maxParas) {
    let bestIdx = 0;
    let bestSum = Infinity;
    for (let i = 0; i < paras.length - 1; i++) {
      const sum = countWords(paras[i]!) + countWords(paras[i + 1]!);
      if (sum < bestSum) {
        bestSum = sum;
        bestIdx = i;
      }
    }
    paras[bestIdx] = `${paras[bestIdx]} ${paras[bestIdx + 1]}`;
    paras.splice(bestIdx + 1, 1);
    changed = true;
  }

  return { text: paras.join("\n\n"), changed };
}

export function repairReviewText(raw: string, language: string): RepairResult {
  const repairs: RepairTag[] = [];
  const pushRepair = (tag: RepairTag) => {
    if (!repairs.includes(tag)) repairs.push(tag);
  };

  let text = (raw ?? "").replace(/\r\n?/g, "\n").trim();

  // 1. Strip surrounding markdown code fences.
  const fenceMatch = /^```[a-zA-Z0-9_-]*\s*\n([\s\S]*?)\n?```$/.exec(text);
  if (fenceMatch && fenceMatch[1] !== undefined) {
    text = fenceMatch[1].trim();
    pushRepair("code_fence");
  }

  // 2. Strip preambles ("Here is your 5-star review:") and bold/header markdown.
  const preamble = stripPreambleAndMarkup(text);
  if (preamble.changed) {
    text = preamble.text.trim();
    pushRepair("preamble_or_markup");
  }

  // 3. Strip balanced outer quotation marks wrapping the whole draft.
  if (text.length >= 2 && ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("“") && text.endsWith("”")))) {
    text = text.slice(1, -1).trim();
    pushRepair("outer_quotes");
  }

  // 4. Normalize paragraph breaks (max 1 blank line) and glued punctuation/spacing.
  const spaced = text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/([,;:])([^\s\d,;:'")\]}])/g, "$1 $2")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
  if (spaced !== text) {
    text = spaced;
    pushRepair("spacing");
  }

  // 4b. Collapse choppy single-newline breaks and excessive micro-paragraphs (e.g. 3-4 tiny paragraphs on medium reviews).
  const merged = collapseMicroParagraphs(text);
  if (merged.changed) {
    text = merged.text;
    pushRepair("merged_micro_paragraphs");
  }

  // 5. Collapse stacked double honorifics ("Mr. Venkatesh garu" → "Venkatesh garu", "Mr. Ali Bey" → "Ali Bey", "Mr. Tanakaさん" → "Tanakaさん").
  const noDoubleHonorific = text
    .replace(
      /\b(?:Mr|Mrs|Ms|Miss|Shri|Smt|Sri)\.?\s+([A-Z][a-zA-Z.'-]*(?:\s+[A-Z][a-zA-Z.'-]*)?)\s+(garu|ji|avaru|avargal|sir|madam|ma'am|anna|akka|bhai|didi|bey|hanım|hanim|pak|bu|encik|puan)\b/gi,
      "$1 $2",
    )
    .replace(
      /\b(?:Mr|Mrs|Ms|Miss)\.?\s+([^\s,.;:!?]+)\s*(さん|님)/gi,
      "$1$2",
    );
  if (noDoubleHonorific !== text) {
    text = noDoubleHonorific;
    pushRepair("double_honorific");
  }

  // 6. Collapse exact adjacent English function-word stutters ("the the" → "the").
  const deduped = text.replace(/\b([A-Za-z]+)\s+\1\b/gi, (match, word: string) => {
    if (ENGLISH_STUTTER_WORDS.has(word.toLowerCase())) {
      pushRepair("duplicate_word");
      return word;
    }
    return match;
  });
  text = deduped;

  // 7. Fix common unambiguous English typos.
  let typoFixed = text;
  for (const [pattern, replacement] of ENGLISH_TYPOS) {
    typoFixed = typoFixed.replace(pattern, (m) => matchCase(m, replacement));
  }
  if (typoFixed !== text) {
    text = typoFixed;
    pushRepair("english_typo");
  }

  // 8. Fix unambiguous clipped/textbook Roman Telugu spellings & SMS shorthand in Roman/mixed Indic modes.
  const base = baseLanguage(language);
  const mode = languageMode(language);
  if (mode === "roman" || mode === "mixed") {
    let smsFixed = text;
    for (const [pattern, replacement] of ROMAN_SMS_FIXES) {
      smsFixed = smsFixed.replace(pattern, (m) => matchCase(m, replacement));
    }
    if (smsFixed !== text) {
      text = smsFixed;
      pushRepair("sms_shorthand");
    }
  }
  if (base === "Telugu" && (mode === "roman" || mode === "mixed")) {
    let teFixed = text;
    for (const [pattern, replacement] of ROMAN_TELUGU_FIXES) {
      teFixed = teFixed.replace(pattern, (m) => matchCase(m, replacement));
    }
    if (teFixed !== text) {
      text = teFixed;
      pushRepair("roman_telugu_spelling");
    }
    // Align closing recommend verb with unambiguous exclusive-plural vs singular voice.
    const hasPluralPronoun = /\b(?:memu|maa|maaku|chesukunnamu|chesamu|vellamu|konnamu|chusamu|ayyamu)\b/i.test(text);
    const hasSingularPronoun = /\b(?:nenu|naa|naaku)\b/i.test(text);
    let aligned = text;
    if (hasPluralPronoun && !hasSingularPronoun) {
      aligned = aligned.replace(/\brecommend\s+chestanu\b/gi, (m) => matchCase(m, "recommend chestamu"));
    } else if (hasSingularPronoun && !hasPluralPronoun) {
      aligned = aligned.replace(/\brecommend\s+chestamu\b/gi, (m) => matchCase(m, "recommend chestanu"));
    }
    if (aligned !== text) {
      text = aligned;
      pushRepair("roman_telugu_spelling");
    }
  }

  // 9. Enforce target script (skip when "match" keeps the customer's own review language).
  let scriptProblem: string | null = null;
  if (language && language !== "match") {
    const scriptCheck = enforceScript(text, language);
    if (scriptCheck.changed) {
      text = scriptCheck.text;
      pushRepair("script_normalized");
    }
    scriptProblem = scriptCheck.problem;
  }

  return { text, repairs, scriptProblem };
}

function detectClusiveClash(text: string, base: string, mode: string): string | null {
  const checkLatinNativeClusivity =
    mode === "native" && (base === "Indonesian" || base === "Malay" || base === "Filipino");
  if (mode !== "roman" && mode !== "mixed" && !checkLatinNativeClusivity) return null;
  // Inclusive "we" is allowed for general reader-shared advice (e.g. "memu book chesam ... manam
  // nammakanga select chesukovachu"), but flagged whenever used for personal actions (booking,
  // visiting, ordering, eating, paying, or feeling) where the reader was not present.
  if (base === "Telugu") {
    const personalInclusive = /\bmanam\s+(?:book|order|hire|vell|chusam|konn|tinn|pettam|kattam|matlad|feel\s+ayy|ayyamu)/i.test(text);
    const hasInclusive = /\bmanam\b/i.test(text);
    const hasGeneralAdvice = /\bmanam\s+(?:nammakanga|edaina|ilanti|elanti|easy\s+ga|select\s+chesukovachu|choose\s+chesukovachu|nammoch|nammu|trust\s+chey|plan\s+chesuk)/i.test(text);
    const hasExclusive = /\b(?:memu|maa|maaku)\b/i.test(text);
    if (personalInclusive || (hasInclusive && hasExclusive && !hasGeneralAdvice)) return "mixed_telugu_inclusive_exclusive";
    const hasSingular = /\b(?:nenu|naa|naaku)\b/i.test(text);
    const hasPluralVerb = /\b(?:chesamu|chesukonnamu|chesukunnamu|vellamu|konnamu|chusamu|ayyamu|chestamu)\b/i.test(text);
    const hasSingularVerb = /\b(?:chesanu|chesukunnanu|vellanu|konnanu|chusanu|chestanu)\b/i.test(text);
    if (hasSingular && /\b(?:memu|maa|maaku)\b/i.test(text)) return "mixed_telugu_singular_plural";
    if (hasExclusive && hasSingularVerb && !hasSingular) return "mixed_telugu_singular_plural";
    if (hasSingular && hasPluralVerb && !hasExclusive) return "mixed_telugu_singular_plural";
  } else if (base === "Tamil") {
    const personalInclusive = /\bnaama\s+(?:book|order|hire|ponom|vaang|saap|paathom)/i.test(text);
    const hasInclusive = /\bnaama\b/i.test(text);
    const hasGeneralAdvice = /\bnaama\s+(?:namb|yendha|indha|easy-a|select\s+pannalaam|choose\s+pannalaam|trust\s+pannalaam)/i.test(text);
    const hasExclusive = /\b(?:naanga|enga)\b/i.test(text);
    if (personalInclusive || (hasInclusive && hasExclusive && !hasGeneralAdvice)) return "mixed_tamil_inclusive_exclusive";
  } else if (base === "Malayalam") {
    const personalInclusive = /\bnammal\s+(?:book|order|hire|poyi|vaangi|kazhich|kandu)/i.test(text);
    const hasInclusive = /\bnammal\b/i.test(text);
    const hasGeneralAdvice = /\bnammal\s+(?:vishwas|ethu|easy\s+aayi|select\s+cheyyaam|choose\s+cheyyaam|trust\s+cheyyaam)/i.test(text);
    const hasExclusive = /\b(?:njangal|njangalude)\b/i.test(text);
    if (personalInclusive || (hasInclusive && hasExclusive && !hasGeneralAdvice)) return "mixed_malayalam_inclusive_exclusive";
  } else if (base === "Marathi") {
    const personalInclusive = /\baapan\s+(?:book|order|hire|gelo|ghetl|khall|baghitl)/i.test(text);
    const hasInclusive = /\baapan\b/i.test(text);
    const hasGeneralAdvice = /\baapan\s+(?:vishwas|konth|nischit|select\s+karu|choose\s+karu|trust\s+karu)/i.test(text);
    const hasExclusive = /\b(?:amhi|amche)\b/i.test(text);
    if (personalInclusive || (hasInclusive && hasExclusive && !hasGeneralAdvice)) return "mixed_marathi_inclusive_exclusive";
  } else if (base === "Gujarati") {
    const personalInclusive = /\baapne\s+(?:book|order|hire|gaya|lidhu|khadhu|joyu)/i.test(text);
    const hasInclusive = /\baapne\b/i.test(text);
    const hasGeneralAdvice = /\baapne\s+(?:vishwas|koi|easy|select\s+kari|choose\s+kari|trust\s+kari)/i.test(text);
    const hasExclusive = /\b(?:ame|amaru)\b/i.test(text);
    if (personalInclusive || (hasInclusive && hasExclusive && !hasGeneralAdvice)) return "mixed_gujarati_inclusive_exclusive";
  } else if (base === "Indonesian" || base === "Malay") {
    const personalInclusive = /\bkita\s+(?:pesan|booking|order|tempah|beli|datang|sewa|pilih|makan)\b/i.test(text);
    const hasInclusive = /\bkita\b/i.test(text);
    const hasGeneralAdvice = /\bkita\s+(?:bisa|boleh|dapat|perlu|percaya|rekomendasi|cadang)/i.test(text);
    const hasExclusive = /\bkami\b/i.test(text);
    if (personalInclusive || (hasInclusive && hasExclusive && !hasGeneralAdvice)) {
      return `mixed_${base.toLowerCase()}_inclusive_exclusive`;
    }
  } else if (base === "Filipino") {
    const personalInclusive = /\btayo\s+(?:nagpa-?book|umorder|bumili|pumunta|nag-?avail|kumuha|kumain)\b/i.test(text);
    const hasInclusive = /\btayo\b/i.test(text);
    const hasGeneralAdvice = /\btayo\s+(?:makaka|pwede|puwede|dapat|magtiwala)/i.test(text);
    const hasExclusive = /\bkami\b/i.test(text);
    if (personalInclusive || (hasInclusive && hasExclusive && !hasGeneralAdvice)) return "mixed_filipino_inclusive_exclusive";
  }
  return null;
}

const AI_FINGERPRINT_PATTERNS: ReadonlyArray<RegExp> = OVERUSED_PHRASES.filter((p) => p.length >= 3).map((p) => {
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = /^\w/.test(p) ? "\\b" : "(?:^|\\s)";
  const end = /\w$/.test(p) ? "\\b" : "(?=$|[\\s.,!?;:])";
  return new RegExp(`${start}${escaped}${end}`, "i");
});

function analyzeHumanNaturalness(text: string): { humanScore: number; burstiness: number; warnings: string[] } {
  const warnings: string[] = [];
  let humanScore = 100;

  const sentences = text
    .split(/(?:(?<=[.!?।])\s+|(?<=[。！？])\s*)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  const lengths = sentences.map((s) => countWords(s)).filter((n) => n > 0);

  let burstiness = 0;
  if (lengths.length >= 2) {
    const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const variance = lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / lengths.length;
    burstiness = Math.round(Math.sqrt(variance) * 100) / 100;
    // Four or more sentences all nearly the same length is a strong robotic cadence signal.
    if (lengths.length >= 4 && burstiness < 1.5) {
      warnings.push("low_sentence_variety");
      humanScore -= 15;
    }
  }

  // Flag when 3+ sentences open with the exact same word ("I ... I ... I ...").
  const starters = new Map<string, number>();
  for (const s of sentences) {
    const first = s.split(/\s+/)[0]?.toLowerCase().replace(/^["“'([]+|[,.;:!?]+$/g, "") ?? "";
    if (!first) continue;
    starters.set(first, (starters.get(first) ?? 0) + 1);
  }
  if (sentences.length >= 3 && [...starters.values()].some((count) => count >= 3)) {
    warnings.push("repetitive_sentence_starter");
    humanScore -= 15;
  }

  // Flag classic LLM giveaway words & stock clichés.
  const clicheHits = AI_FINGERPRINT_PATTERNS.filter((re) => re.test(text)).length;
  if (clicheHits > 0) {
    warnings.push("ai_cliche_phrase");
    humanScore -= Math.min(35, clicheHits * 15);
  }

  // Flag tired default first-person opening clichés ("My recent visit...", "Our experience...", "I had a great experience...").
  if (hasRepetitiveOpeningCliche(text)) {
    warnings.push("pronoun_opening_cliche");
    humanScore -= 15;
  }

  // Flag excessive em-dashes (classic LLM stylistic tic).
  const emDashes = (text.match(/—/g) ?? []).length;
  if (emDashes >= 3) {
    warnings.push("em_dash_overuse");
    humanScore -= 10;
  }

  // Flag choppy 3+ micro-paragraphs on short/medium-length prose.
  const paraCount = countParagraphs(text);
  if (paraCount >= 3 && countWords(text) <= 95) {
    warnings.push("micro_paragraphs");
    humanScore -= 10;
  }

  return { humanScore: Math.max(0, humanScore), burstiness, warnings };
}

export function assessReviewQuality(input: {
  text: string;
  language: string;
  length: ReviewLength;
  expectedItems?: string[];
  expectedStaff?: string[];
  staffNotes?: Record<string, string>;
  scriptProblem?: string | null;
}): QualityReport {
  const { text, language, length, expectedItems = [], expectedStaff = [], staffNotes = {}, scriptProblem = null } = input;
  const wordCount = countWords(text);
  const paragraphCount = countParagraphs(text);
  const [minWords, maxWords] = LENGTH_WORD_RANGE[length];
  const warnings: string[] = [];
  let score = 100;

  const inLengthRange = wordCount >= minWords && wordCount <= maxWords;
  if (wordCount < minWords) {
    warnings.push("below_word_target");
    score -= 20;
  } else if (wordCount > maxWords) {
    warnings.push("above_word_target");
    score -= 10;
  }

  if (scriptProblem) {
    warnings.push("script_mismatch");
    score -= 20;
  }

  const base = baseLanguage(language);
  const mode = languageMode(language);
  const clusive = detectClusiveClash(text, base, mode);
  if (clusive) {
    warnings.push(clusive);
    score -= 15;
  }

  if (mode === "roman" && ENGLISH_LEAK_PATTERNS.some((p) => p.test(text))) {
    warnings.push("english_sentence_leak");
    score -= 15;
  }

  if (mode === "roman" || mode === "mixed" || GLOBAL_LATIN_NATIVE_SET.has(base)) {
    const textbookRe = TEXTBOOK_INDIC_PATTERNS[base];
    if (textbookRe?.test(text)) {
      warnings.push(GLOBAL_LATIN_NATIVE_SET.has(base) ? "textbook_word" : "textbook_indic_word");
      score -= 10;
    }
    const contrastRe = CONTRAST_WORD_PATTERNS[base];
    if (contrastRe?.test(text) && !NEGATIVE_CUE_RE.test(text)) {
      warnings.push("positive_contrast_misuse");
      score -= 10;
    }
  }

  const lowerText = text.toLowerCase();
  // Native-script drafts cannot be matched literally against Latin service names without false positives.
  const missingItems =
    mode === "native"
      ? []
      : expectedItems
          .map((item) => item.trim())
          .filter((item) => item.length > 0 && !lowerText.includes(item.toLowerCase()));
  if (missingItems.length > 0) {
    warnings.push("missing_selected_item");
    score -= Math.min(25, missingItems.length * 10);
  }

  if (mode !== "native") {
    const HONORIFICS = new Set(["dr", "mr", "ms", "mrs", "sr", "jr", "prof", "shri", "smt", "km"]);
    const missingStaff = expectedStaff
      .map((n) => n.trim())
      .filter((name) => {
        if (!name) return false;
        const lowerName = name.toLowerCase();
        if (lowerText.includes(lowerName)) return false;
        const tokens = lowerName
          .replace(/[^a-z0-9\s]+/g, " ")
          .split(/\s+/)
          .filter((t) => t.length >= 3 && !HONORIFICS.has(t));
        const keyToken = tokens[0];
        return Boolean(keyToken && !lowerText.includes(keyToken));
      });
    if (missingStaff.length > 0) {
      warnings.push("missing_selected_staff");
      score -= Math.min(20, missingStaff.length * 10);
    }

    const STOP = new Set(["with", "that", "this", "from", "were", "have", "been", "very", "good", "nice", "they", "them", "their", "helped", "about", "when", "also", "made", "gave", "really", "well"]);
    for (const rawNote of Object.values(staffNotes)) {
      const keywords = (rawNote ?? "")
        .toLowerCase()
        .replace(/[^a-z0-9\s]+/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !STOP.has(w));
      if (keywords.length > 0 && !keywords.some((w) => lowerText.includes(w.slice(0, 4)))) {
        warnings.push("missing_staff_note");
        score -= 10;
        break;
      }
    }
  }

  const natural = analyzeHumanNaturalness(text);
  warnings.push(...natural.warnings);

  return {
    wordCount,
    paragraphCount,
    inLengthRange,
    missingItems,
    warnings,
    score: Math.max(0, score),
    humanScore: natural.humanScore,
    burstiness: natural.burstiness,
  };
}

export type ReplyQualityReport = {
  score: number;
  warnings: string[];
  missingStaff: string[];
};

const DEFENSIVE_BLAME_RE = /\b(fake\s+review|lying|liar|not\s+true|never\s+happened|your\s+fault|you\s+are\s+wrong|blame|false\s+accusation)\b/i;
const UNAUTHORIZED_PROMISE_RE = /\b(full\s+refund|100%\s+refund|guaranteed?\s+refund|free\s+replacement|free\s+visit|free\s+service|50%\s+off|money\s+back\s+guarantee)\b/i;
const EMPATHY_ACK_RE = /\b(sorry|apolog\w*|regret|understand|concern|unfortunate|disappoint\w*|feedback|reach\s+out|contact\s+us|private\w*|look\s+into|improve|address|hear\s+this|experience\s+wasn't|fell\s+short)\b/i;

/**
 * Deterministic, zero-AI-cost quality validator for public business replies.
 * Flags defensive/blaming phrasing, unauthorized promises, ignored complaints, missing verified
 * staff mentions, double honorifics, and script problems — without modifying meaning.
 */
export function assessReplyQuality(input: {
  reply: string;
  rating: number;
  hasCriticism: boolean;
  mentionedStaff?: ReadonlyArray<{ name: string }>;
  scriptProblem?: string | null;
  language?: string;
}): ReplyQualityReport {
  const { reply, rating, hasCriticism, mentionedStaff = [], scriptProblem = null, language = "English" } = input;
  const warnings: string[] = [];
  let score = 100;
  const mode = languageMode(language);
  const base = baseLanguage(language);
  const isNonLatinNative = mode === "native" && !GLOBAL_LATIN_NATIVE_SET.has(base) && base !== "English" && base !== "Indian English";

  if (!isNonLatinNative && DEFENSIVE_BLAME_RE.test(reply)) {
    warnings.push("defensive_or_blaming_language");
    score -= 35;
  }
  if (!isNonLatinNative && UNAUTHORIZED_PROMISE_RE.test(reply)) {
    warnings.push("unauthorized_promise");
    score -= 25;
  }
  if (!isNonLatinNative && (rating <= 2 || hasCriticism) && !EMPATHY_ACK_RE.test(reply)) {
    warnings.push("missing_complaint_acknowledgment");
    score -= 25;
  }
  if (scriptProblem) {
    warnings.push("script_mismatch");
    score -= 20;
  }
  if (hasRepetitiveReplyOpeningCliche(reply)) {
    warnings.push("reply_opening_cliche");
    score -= 10;
  }
  if (/\b(?:Mr|Mrs|Ms|Shri|Smt)\.?\s+\S+\s+(garu|ji|avaru|avargal|sir|madam)\b/i.test(reply)) {
    warnings.push("double_honorific");
    score -= 10;
  }

  let missingStaff: string[] = [];
  if (!isNonLatinNative) {
    const HONORIFICS = new Set(["dr", "mr", "ms", "mrs", "sr", "jr", "prof", "shri", "smt", "km"]);
    const lower = reply.toLowerCase();
    missingStaff = mentionedStaff
      .map((m) => m.name.trim())
      .filter((name) => {
        if (!name) return false;
        if (lower.includes(name.toLowerCase())) return false;
        const tokens = name
          .toLowerCase()
          .replace(/[^a-z0-9\s]+/g, " ")
          .split(/\s+/)
          .filter((t) => t.length >= 3 && !HONORIFICS.has(t));
        const keyToken = tokens[0];
        return Boolean(keyToken && !lower.includes(keyToken));
      });
    if (missingStaff.length > 0) {
      warnings.push("missing_mentioned_staff");
      score -= Math.min(20, missingStaff.length * 10);
    }
  }

  return { score: Math.max(0, score), warnings, missingStaff };
}
