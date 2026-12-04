// AI prompts for staff appreciation. Customer text is passed only as quoted data; nothing is invented.
import { PROFESSIONAL_CONTENT_RULES, REVIEW_CONDUCT_RULES } from "./review-safety";

const quote = (s: string) => s.replace(/"""/g, '"').slice(0, 4000);

export const POLISH_ACTIONS = [
  { id: "improve", label: "Improve wording" },
  { id: "grammar", label: "Fix grammar" },
  { id: "shorter", label: "Make shorter" },
] as const;
export type PolishAction = (typeof POLISH_ACTIONS)[number]["id"];

/** Customer-side: polish the customer's own appreciation words about one employee. */
export function buildAppreciationPolishPrompt(p: { businessName: string; staffName: string; designation: string; text: string; action: PolishAction }): string {
  const task: Record<PolishAction, string> = {
    improve: "Improve flow and clarity while keeping every fact and the customer's own voice.",
    grammar: "Only correct spelling, grammar and punctuation. Change as little as possible.",
    shorter: "Make it shorter, keeping the most important points.",
  };
  return `A customer of ${quote(p.businessName)} wrote this appreciation message about the team member ${quote(p.staffName)}${p.designation ? ` (${quote(p.designation)})` : ""}.

Customer's message:
"""${quote(p.text)}"""

Task: ${task[p.action]}
Rules:
- It stays the customer's own experience. Do NOT add any new facts, services, events, results, praise or claims that are not in the message.
- Keep the same feeling; never make it more positive or more negative.
- Keep the same language and script (mixed language stays mixed).
- No hashtags, no quotes around the answer.
- ${REVIEW_CONDUCT_RULES}
- ${PROFESSIONAL_CONTENT_RULES}
Return only the rewritten message.`;
}

export function buildAppreciationAnalysisPrompt(p: { businessName: string; scope: string; reviews: { rating: number; staff: string; designation: string; text: string }[] }): string {
  const lines = p.reviews
    .slice(0, 150)
    .map((r) => `- ${r.rating}★ [${quote(r.staff)}${r.designation ? `, ${quote(r.designation)}` : ""}]: ${quote(r.text).slice(0, 400)}`)
    .join("\n");
  return `Analyse these genuine customer appreciation messages about staff of ${quote(p.businessName)} (${quote(p.scope)}). Use only what is written.

${lines}

Return JSON only:
{"summary": string (2 sentences), "strengths": [string] (max 5), "themes": [string] (common appreciation themes, max 5), "improvements": [string] (areas to improve, max 4), "standouts": [{"name": string, "note": string}] (max 4, only names that appear above)}
Each item max 15 words. These are suggestions to help a manager, not verified facts and never grounds for discipline. If there is too little data, return fewer items.`;
}
