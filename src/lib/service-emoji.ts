// Service icons: one short emoji per service. Every save path cleans the icon with
// cleanServiceEmoji so an AI draft or pasted text can never block saving setup
// (tests: src/test/service-emoji.test.ts).

export const SERVICE_EMOJI_MAX = 8;
export const DEFAULT_SERVICE_EMOJI = "⭐";

const PICTO = /\p{Extended_Pictographic}/u;

function graphemes(v: string): string[] {
  if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
    return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(v)].map((x) => x.segment);
  }
  return Array.from(v);
}

/** Keeps short icons as they are; otherwise keeps the first emoji found, or falls back to ⭐. */
export function cleanServiceEmoji(value: unknown): string {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v) return DEFAULT_SERVICE_EMOJI;
  if (v.length <= SERVICE_EMOJI_MAX) return v;
  const first = graphemes(v).find((g) => PICTO.test(g));
  return first && first.length <= SERVICE_EMOJI_MAX ? first : DEFAULT_SERVICE_EMOJI;
}
