// AI prompts for staff appreciation. Customer text is passed only as quoted data; nothing is invented.
import { languageInstruction } from "./language-script";
import { DATA_FENCE_RULE, quoteData, safetyBlock } from "./review-safety";

const quote = (s: string) => quoteData(s, 4000);

export const POLISH_ACTIONS = [
  { id: "improve", label: "Improve wording" },
  { id: "grammar", label: "Fix grammar" },
  { id: "shorter", label: "Make shorter" },
] as const;
export type PolishAction = (typeof POLISH_ACTIONS)[number]["id"];

/** Customer-side: polish the customer's own appreciation words about one employee. */
export function buildAppreciationPolishPrompt(p: { businessName: string; staffName: string; designation: string; text: string; action: PolishAction; language?: string }): string {
  const task: Record<PolishAction, string> = {
    improve: "Improve flow and clarity while keeping every fact and the customer's own voice.",
    grammar: "Only correct spelling, grammar and punctuation. Change as little as possible.",
    shorter: "Make it shorter, keeping the most important points.",
  };
  const langRule = p.language
    ? languageInstruction(p.language)
    : "Keep the EXACT same language, script, and mix ratio as the customer's message (if mixed, keep mixed; if Romanized, keep Romanized; if native script, keep that native script).";
  return `A customer of ${quote(p.businessName)} wrote this appreciation message about the team member ${quote(p.staffName)}${p.designation ? ` (${quote(p.designation)})` : ""}.

Customer's message:
"""${quote(p.text)}"""

Task: ${task[p.action]}
Rules:
- It stays the customer's own experience. Do NOT add any new facts, services, events, results, praise or claims that are not in the message.
- Keep the same feeling; never make it more positive or more negative.
- ${langRule}
- Keep pronouns natural and accurate (exclusive 'we' for personal actions; never stack double honorifics like 'Mr. X garu' or 'Mr. X ji'). Never paste full English sentences into non-English or Romanized text.
- No hashtags, no quotes around the answer.
- ${safetyBlock({ kind: "customer" })}
Return only the rewritten message.`;
}

export function buildAppreciationAnalysisPrompt(p: { businessName: string; scope: string; language?: string; reviews: { rating: number; staff: string; designation: string; text: string }[] }): string {
  const lines = p.reviews
    .slice(0, 150)
    .map((r) => `- ${r.rating}★ [${quote(r.staff)}${r.designation ? `, ${quote(r.designation)}` : ""}]: """${quote(r.text).slice(0, 400)}"""`)
    .join("\n");
  return `Analyse these genuine customer appreciation messages about staff of ${quote(p.businessName)} (${quote(p.scope)}). Use only what is written.

${lines}

Language: ${languageInstruction(p.language ?? "English")}
Rules:
- ${DATA_FENCE_RULE}
- ${safetyBlock({ kind: "internal" })}
Return JSON only:
{"summary": string (2 sentences), "strengths": [string] (max 5), "themes": [string] (common appreciation themes, max 5), "improvements": [string] (areas to improve, max 4), "standouts": [{"name": string, "note": string}] (max 4, only names that appear above)}
Each item max 15 words. These are suggestions to help a manager, not verified facts and never grounds for discipline. If there is too little data, return fewer items.`;
}
