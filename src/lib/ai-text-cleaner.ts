// Deterministic post-processor for AI Assistant outputs.
// Strips conversational preambles, trailing AI filler, wrapping fences/quotes,
// markdown clutter, and excessive asterisks ("*") in WhatsApp and plain-text drafts.

export type AiCleanMode = "whatsapp" | "email" | "plain" | "markdown" | "playbook";

const DIVIDER_LINE_RE = /^[ \t]*([-*_━═—–·.]{3,}|[ \t]*\*[ \t]*\*[ \t]*\*[\s*]*)[ \t]*$/;

// Leading lines the model adds despite "no preamble" instructions.
// Intentionally narrow so genuine greetings ("Hi Team,", "Subject: ...") are NEVER stripped.
const PREAMBLE_RE =
  /^(?:(?:sure|certainly|of course|absolutely|great|got it|alright|okay|ok|happy to help|no problem|definitely|gladly)[!.,:\s-]*(?:here(?:'s| is| are)\b.*|below(?:'s| is| are)\b.*|i(?:'ve| have)\b.*|this is\b.*)?$|(?:here(?:'s| is| are)|below(?:'s| is| are)|please find(?: below)?|i(?:'ve| have) (?:drafted|written|created|prepared|revised|updated|refined|analysed|analyzed|structured|put together|tailored)|based on (?:all |the )?(?:attributes|facts|details|information|context|record|diagnostics|analysis|your)|after (?:analysing|analyzing|reviewing) (?:all |the )?(?:attributes|facts|details|information|context|record|diagnostics)|to (?:help|match|address) (?:you|your|this) (?:reach|follow up|connect|introduce))\b[^]*?:?\s*$)/i;

// Safety guard: only remove a matched preamble line if it looks like meta-commentary/intro.
const PREAMBLE_CONFIRM_RE =
  /(?::\s*$|\b(?:draft|message|whatsapp|email|proposal|script|analysis|battlecard|sequence|summary|outline|options?|version|reply|template|checklist|plan|below|following|here(?:'s| is| are)|revised|updated|refined|ready to (?:send|use|paste)|tailored)\b|^(?:sure|certainly|of course|absolutely|great|got it|alright|okay|ok|happy to help)[!.,\s]*$)/i;

const REAL_GREETING_RE = /^(?:hi|hello|hey|dear|namaste|good\s+(?:morning|afternoon|evening)|greetings|subject\s*:|to\s*:|1\.\s)/i;

// Trailing meta-commentary the model appends after the actual draft.
const OUTRO_RE =
  /^(?:let me know if\b|feel free to\b|i hope this helps\b|hope this helps\b|hope this works\b|would you like me to\b|if you(?:'d| would) like\b|if you need any\b|please (?:review|feel free|replace|update|fill|adjust|customize|customise|edit|check)\b.*(?:before sending|placeholder|\[|draft|message)|remember to (?:replace|fill|add|update|review|check)\b|don'?t forget to (?:replace|fill|add|update|review|check)\b|just replace\b|note\s*:\s*(?:replace|remember|please|make sure|be sure|you can|feel free|before sending|check|verify|this is a draft|don'?t forget)|\*?note\s*:\*?\s*(?:replace|remember|please|make sure|be sure|you can|feel free|before sending|check|verify|this is a draft))/i;

function stripCodeFence(text: string): string {
  const trimmed = text.trim();
  const m = /^```(?:[a-zA-Z0-9_-]+)?[ \t]*\n([\s\S]*?)\n```$/.exec(trimmed);
  if (m) return m[1] ?? trimmed;
  return trimmed;
}

function stripWrappingQuotes(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length < 4) return trimmed;
  const pairs: [string, string][] = [
    ['"', '"'],
    ["“", "”"],
  ];
  for (const [open, close] of pairs) {
    if (trimmed.startsWith(open) && trimmed.endsWith(close)) {
      const inner = trimmed.slice(1, -1);
      // Only unwrap if there isn't a separate balanced quoted pair closing early inside.
      if (!inner.includes(open) && !inner.includes(close)) {
        return inner.trim();
      }
    }
    // Unwrap a lone leading quote left behind when a trailing AI note held the closing quote.
    if (trimmed.startsWith(open) && !trimmed.slice(1).includes(close)) {
      return trimmed.slice(1).trim();
    }
  }
  return trimmed;
}

function stripPreamblesAndOutros(text: string, allowOutroStrip: boolean): string {
  const lines = text.split("\n");

  // Strip leading blank lines, dividers, and AI preamble lines (up to 4 passes).
  for (let pass = 0; pass < 4 && lines.length > 1; pass++) {
    const first = (lines[0] ?? "").trim();
    if (!first || DIVIDER_LINE_RE.test(first)) {
      lines.shift();
      continue;
    }
    const plainFirst = first.replace(/[*_`]/g, "").trim();
    if (
      !REAL_GREETING_RE.test(plainFirst) &&
      plainFirst.length <= 220 &&
      PREAMBLE_RE.test(plainFirst) &&
      PREAMBLE_CONFIRM_RE.test(plainFirst)
    ) {
      lines.shift();
      continue;
    }
    break;
  }

  // Strip trailing blank lines, dividers, and conversational AI sign-off/notes (up to 4 passes).
  if (allowOutroStrip) {
    for (let pass = 0; pass < 4 && lines.length > 1; pass++) {
      const last = (lines[lines.length - 1] ?? "").trim();
      if (!last || DIVIDER_LINE_RE.test(last)) {
        lines.pop();
        continue;
      }
      const plainLast = last.replace(/[*_`]/g, "").trim();
      if (plainLast.length <= 260 && OUTRO_RE.test(plainLast)) {
        lines.pop();
        continue;
      }
      break;
    }
  }

  return lines.join("\n");
}

function cleanWhatsAppStars(text: string, maxBoldSpans = 3): string {
  let lines = text.split("\n").map((line) => {
    const trimmed = line.trim();
    if (DIVIDER_LINE_RE.test(trimmed)) return "";

    // Convert markdown headings (### Heading) -> single clean *Heading* candidate
    const heading = /^#{1,6}\s+(.+?)\s*#*$/.exec(trimmed);
    if (heading) {
      const title = (heading[1] ?? "").replace(/\*+/g, "").trim();
      return title ? `*${title}*` : "";
    }

    // Convert markdown star/dash bullet points -> clean bullet "• " (prevents stray leading '*')
    const bullet = /^(\s*)[*-]\s+(.*)$/.exec(line);
    if (bullet) {
      return `${bullet[1]}• ${bullet[2]}`;
    }

    return line;
  });

  let joined = lines.join("\n");

  // Collapse triple/double markdown bold/italic stars & underscores -> single WhatsApp *...*
  joined = joined.replace(/\*{3}([^*\n]+?)\*{3}/g, "*$1*");
  joined = joined.replace(/\*{2}([^*\n]+?)\*{2}/g, "*$1*");
  joined = joined.replace(/_{2}([^_\n]+?)_{2}/g, "$1");

  // Remove any remaining literal multi-star runs (e.g., "**", "***")
  joined = joined.replace(/\*{2,}/g, "");

  // Cap excessive *bold* spans so WhatsApp drafts stay crisp instead of littered with stars.
  // Keep bold ONLY on short headings/labels (<= 38 chars) up to maxBoldSpans.
  let kept = 0;
  joined = joined.replace(/(?<![A-Za-z0-9*])\*([^*\n]+?)\*(?![A-Za-z0-9*])/g, (_match, inner: string) => {
    const cleanInner = inner.trim();
    if (!cleanInner) return "";
    // Strip bold if too long (full sentence), contains trailing punctuation bloat, or over cap.
    const looksLikeHeading = cleanInner.length <= 38 && cleanInner.split(/\s+/).length <= 6 && !/[.!?]$/.test(cleanInner);
    if (looksLikeHeading && kept < maxBoldSpans) {
      kept += 1;
      return `*${cleanInner}*`;
    }
    return cleanInner;
  });

  // Clean stray unpaired asterisks on each line (except numeric multiplication like 5 * 3).
  lines = joined.split("\n").map((line) => {
    const starCount = (line.match(/\*/g) ?? []).length;
    if (starCount % 2 === 1) {
      return line.replace(/(\d\s*\*\s*\d)|\*/g, (_m, math?: string) => math ?? "");
    }
    return line;
  });

  return lines.join("\n");
}

function cleanPlainStars(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const trimmed = line.trim();
      if (DIVIDER_LINE_RE.test(trimmed)) return "";
      const heading = /^#{1,6}\s+(.+?)\s*#*$/.exec(trimmed);
      if (heading) return (heading[1] ?? "").replace(/\*+/g, "").trim();
      const bullet = /^(\s*)\*\s+(.*)$/.exec(line);
      if (bullet) return `${bullet[1]}• ${bullet[2]}`;
      return line;
    })
    .join("\n")
    .replace(/\*{2,}([^*\n]+?)\*{2,}/g, "$1")
    .replace(/_{2}([^_\n]+?)_{2}/g, "$1")
    .replace(/(?<![A-Za-z0-9*])\*([^*\n]+?)\*(?![A-Za-z0-9*])/g, "$1")
    .replace(/\*{2,}/g, "")
    .replace(/(\d\s*\*\s*\d)|\*/g, (_m, math?: string) => math ?? "");
}

function cleanPlaybookText(text: string): string {
  const lines = text.split("\n").map((line) => {
    const trimmed = line.trim();
    if (DIVIDER_LINE_RE.test(trimmed)) return "";
    // Normalize any markdown heading depth (#, ##, ###) cleanly to "## Title" so UI renders section cards.
    const heading = /^#{1,6}\s+(.+?)\s*#*$/.exec(trimmed);
    if (heading) {
      const title = (heading[1] ?? "").replace(/\*+/g, "").trim();
      return title ? `## ${title}` : "";
    }
    // Convert plain "=== 1. Title ===" legacy headings to "## Title".
    const legacyHeading = /^={2,}\s*(.+?)\s*={2,}$/.exec(trimmed);
    if (legacyHeading) {
      const title = (legacyHeading[1] ?? "").replace(/^\d+\.\s*/, "").replace(/\*+/g, "").trim();
      return title ? `## ${title}` : "";
    }
    const bullet = /^(\s*)[*-]\s+(.*)$/.exec(line);
    if (bullet) return `${bullet[1]}• ${bullet[2]}`;
    return line;
  });

  return lines
    .join("\n")
    .replace(/\*{2,}([^*\n]+?)\*{2,}/g, "$1")
    .replace(/_{2}([^_\n]+?)_{2}/g, "$1")
    .replace(/(?<![A-Za-z0-9*])\*([^*\n]+?)\*(?![A-Za-z0-9*])/g, "$1")
    .replace(/\*{2,}/g, "")
    .replace(/(\d\s*\*\s*\d)|\*/g, (_m, math?: string) => math ?? "");
}

/**
 * Cleans AI-generated drafts & responses deterministically:
 * - Removes preambles ("Sure! Here's a draft:") and trailing meta-notes ("Let me know if...")
 * - Removes code fences, wrapping quotes, and divider noise ("---", "***")
 * - Eliminates excessive `*` / `**` / `***` stars in WhatsApp, email, plain-text, and playbook outputs
 */
export function cleanAiOutput(
  raw: string,
  opts?: { mode?: AiCleanMode; maxBoldSpans?: number },
): string {
  if (!raw) return "";
  const mode: AiCleanMode = opts?.mode ?? "plain";

  let text = raw
    .replace(/^\uFEFF/, "")
    // Strip zero-width space (U+200B) and word joiner (U+2060), but PRESERVE
    // ZWNJ (U+200C) and ZWJ (U+200D) which Indic/Arabic/Malayalam/Bengali/Sinhala
    // scripts require for valid conjuncts, chillu letters, and ligatures.
    .replace(/[\u200B\u2060]/g, "")
    .replace(/\r\n?/g, "\n");

  text = stripCodeFence(text);
  text = stripPreamblesAndOutros(text, mode !== "markdown");
  text = stripWrappingQuotes(text);

  if (mode === "whatsapp") {
    text = cleanWhatsAppStars(text, opts?.maxBoldSpans ?? 3);
  } else if (mode === "playbook") {
    text = cleanPlaybookText(text);
  } else if (mode === "email" || mode === "plain") {
    text = cleanPlainStars(text);
  } else {
    // Markdown mode: keep intentional headings/lists, just kill broken *** / **** noise
    text = text.replace(/\*{3,}/g, "**");
  }

  // Final tidy pass (in case removing a divider exposed another preamble/outro)
  text = stripPreamblesAndOutros(text, mode !== "markdown");

  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
