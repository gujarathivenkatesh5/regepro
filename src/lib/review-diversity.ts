// Review diversity engine: picks a grounded writing plan (opening, structure, closing, rhythm) for each draft
// and measures how close a draft is to earlier ones. Variation never comes from inventing facts.

export const OPENING_STYLES = [
  "Open with the specific service or item the customer chose, described in plain words.",
  "Open with the outcome — how things turned out for the customer — based only on what they said or picked.",
  "Open with a short, direct verdict in your own words (not 'amazing experience' or 'excellent service').",
  "Open with why the customer came in, only if their words say it; otherwise open with what they had.",
  "Open with one detail from the experiences the customer ticked.",
  "Open with a simple, calm statement about the visit, then get specific.",
] as const;

export const STRUCTURES = [
  "Order: what they had → what stood out → short closing.",
  "Order: what stood out most → supporting details → closing.",
  "Order: overall feeling → one or two specifics → closing.",
  "Order: the practical side (time, ease, clarity) → the quality → closing.",
] as const;

export const CLOSING_STYLES = [
  "Close by suggesting who would find this place useful, based on the services chosen.",
  "Close with a plain thank-you to the team (no names unless a staff member was confirmed).",
  "Close with a short, natural line about coming back (only for repeat services) or recommending it (for one-time services).",
  "Close with a practical note grounded in what the customer said (e.g. timing, ease), without inventing facts.",
  "Close with a brief personal takeaway in the customer's voice, without exaggeration.",
] as const;

export const RHYTHMS = [
  "Mix one longer sentence with short ones.",
  "Keep sentences mostly short and direct.",
  "Use a relaxed, flowing rhythm with natural connectors.",
] as const;

/** Phrases that make reviews sound copy-pasted. They may appear rarely, never as a default. */
export const OVERUSED_PHRASES = [
  "I had an amazing experience",
  "Highly recommended",
  "Excellent service",
  "The staff were very friendly",
  "Overall, a great experience",
  "exceeded my expectations",
  "top-notch",
  "hidden gem",
  "look no further",
  "A++",
];

export type DiversityPlan = { opening: string; structure: string; closing: string; rhythm: string };

function pick<T>(list: readonly T[], random: () => number, avoid?: T): T {
  const pool = avoid !== undefined && list.length > 1 ? list.filter((x) => x !== avoid) : list;
  return pool[Math.floor(random() * pool.length) % pool.length]!;
}

/** A fresh plan; pass the previous plan to force every dimension to change (used when a draft was too similar). */
export function pickDiversity(random: () => number = Math.random, previous?: DiversityPlan): DiversityPlan {
  return {
    opening: pick(OPENING_STYLES, random, previous?.opening as (typeof OPENING_STYLES)[number] | undefined),
    structure: pick(STRUCTURES, random, previous?.structure as (typeof STRUCTURES)[number] | undefined),
    closing: pick(CLOSING_STYLES, random, previous?.closing as (typeof CLOSING_STYLES)[number] | undefined),
    rhythm: pick(RHYTHMS, random, previous?.rhythm as (typeof RHYTHMS)[number] | undefined),
  };
}

/** Similarity limits (trigram scores 0–1) above which a new draft is rewritten once. */
export const SIMILARITY_LIMITS = { text: 0.5, opening: 0.7 };

export function isTooSimilar(s: { textSim: number; openingSim: number }): boolean {
  return s.textSim >= SIMILARITY_LIMITS.text || s.openingSim >= SIMILARITY_LIMITS.opening;
}

/** Word 3-gram Jaccard similarity, used to compare two drafts from the same request. */
export function shingleSimilarity(a: string, b: string, n = 3): number {
  const sh = (t: string) => {
    const w = t.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
    const out = new Set<string>();
    for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(" "));
    if (!out.size && w.length) out.add(w.join(" "));
    return out;
  };
  const A = sh(a);
  const B = sh(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}
