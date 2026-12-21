// CRM assistant prompts. Built on the server from records the caller is allowed to read; customer text is
// passed only as quoted data, and every prompt repeats the honesty rules.

import { languageInstruction } from "./language-script";
import { quoteData, safetyBlock } from "./review-safety";

const quote = (s: string) => quoteData(s, 4000);

export const CRM_TASKS = [
  { id: "summary", label: "Summarise", scope: "record" },
  { id: "next_step", label: "Suggest next step", scope: "record" },
  { id: "intent", label: "Qualify & intent", scope: "record" },
  { id: "whatsapp", label: "Write WhatsApp message", scope: "record" },
  { id: "email", label: "Write email", scope: "record" },
  { id: "proposal", label: "Draft proposal", scope: "record" },
  { id: "pipeline", label: "Pipeline insights", scope: "business" },
] as const;
export type CrmTask = (typeof CRM_TASKS)[number]["id"];

const RULES = `Rules you must follow:
- Use ONLY the facts given below. Never invent prices, discounts, dates, people, offers, results or promises.
- If something needed is missing, say what is missing (e.g. "[add price]") instead of making it up.
- Never claim a message was sent; you only write drafts for a person to check.
- Be respectful; no pressure tactics, no fake urgency.
- ${safetyBlock({ kind: "business" })}`;

export type RecordFacts = {
  business: { name: string; category: string; location: string; services: string[] };
  kind: "lead" | "customer";
  name: string;
  stage?: string;
  source?: string;
  value?: number;
  currency: string;
  interest?: string;
  message?: string;
  notes?: string;
  status?: string;
  consent?: string;
  expectedClose?: string | null;
  activities: { when: string; kind: string; summary: string; outcome: string; due?: string | null; done?: boolean }[];
  quotations: { number: string; total: number; status: string; title: string }[];
};

export function buildRecordPrompt(task: Exclude<CrmTask, "pipeline">, f: RecordFacts, language: string): string {
  const facts = [
    `Business: ${f.business.name} (${f.business.category}${f.business.location ? `, ${f.business.location}` : ""})`,
    f.business.services.length ? `Services offered: """${quote(f.business.services.slice(0, 30).join(", "))}"""` : "",
    `${f.kind === "lead" ? "Lead" : "Customer"} name: """${quote(f.name)}"""`,
    f.stage ? `Pipeline stage: ${f.stage}` : "",
    f.status ? `Customer status: ${f.status}` : "",
    f.source ? `Source: ${f.source}` : "",
    f.value ? `Estimated value: ${f.value} ${f.currency}` : "",
    f.expectedClose ? `Expected close date: ${f.expectedClose}` : "",
    f.consent ? `Contact consent: ${f.consent}` : "",
    f.interest ? `Interested in: """${quote(f.interest)}"""` : "",
    f.message ? `Their message: """${quote(f.message)}"""` : "",
    f.notes ? `Team notes: """${quote(f.notes)}"""` : "",
    f.quotations.length ? `Quotations: ${f.quotations.map((q) => `${q.number} ${q.title ? `"""${quote(q.title)}""" ` : ""}${q.total} ${f.currency} (${q.status})`).join("; ")}` : "",
    f.activities.length
      ? `History (newest first):\n${f.activities.slice(0, 25).map((a) => `- ${a.when} ${a.kind}${a.due ? ` due ${a.due}${a.done ? " (done)" : ""}` : ""}: """${quote(a.summary)}"""${a.outcome ? ` → """${quote(a.outcome)}"""` : ""}`).join("\n")}`
      : "History: none yet",
  ].filter(Boolean).join("\n");

  const ask: Record<Exclude<CrmTask, "pipeline">, string> = {
    summary: "Write a short summary (max 5 bullet points) of who this is, what they want, what has happened so far and what is still open.",
    next_step: "Recommend the single best next step and when to do it, with one sentence of reasoning, then up to two alternatives. Base timing only on the history given.",
    intent: "Classify intent as one of: ready to buy, comparing options, just enquiring, support/complaint, not interested — then give a 0–100 qualification estimate with 2–3 reasons taken from the facts, and list the questions still to ask.",
    whatsapp: "Write one short, friendly WhatsApp follow-up message (max 70 words) the team can send. No emojis overload (max 1). Do not mention prices unless given above.",
    email: "Write a follow-up email with a subject line and a short body (max 150 words), signed with the business name.",
    proposal: "Draft a simple proposal outline: greeting, understanding of their need, suggested services (only from the services offered list), next steps. Use \"[add price]\" placeholders where prices are not given.",
  };
  return `You are a careful sales assistant for a small business.\nLanguage: ${languageInstruction(language)}\n${RULES}\n\nFacts:\n${facts}\n\nTask: ${ask[task]}\nReturn plain text only.`;
}

export type PipelineFacts = {
  business: { name: string; category: string };
  currency: string;
  stageCounts: Record<string, number>;
  openValue: number;
  weighted: number;
  conversion: number;
  bySource: { key: string; leads: number; won: number; conversion: number }[];
  lostReasons: Record<string, number>;
  stale: number;
  overdueFollowUps: number;
  inactiveCustomers: number;
};

export function buildPipelinePrompt(f: PipelineFacts, language: string): string {
  return `You are a careful sales analyst for a small business.\nLanguage: ${languageInstruction(language)}\n${RULES}\n\nFacts (counts calculated by the app):
Business: ${f.business.name} (${f.business.category})
Leads per stage: ${Object.entries(f.stageCounts).map(([k, v]) => `${k} ${v}`).join(", ")}
Open pipeline: ${f.openValue} ${f.currency}; weighted forecast: ${f.weighted} ${f.currency}
Conversion (won of closed): ${f.conversion}%
By source: ${f.bySource.slice(0, 10).map((s) => `${s.key}: ${s.leads} leads, ${s.won} won, ${s.conversion}%`).join("; ") || "none"}
Lost reasons: ${Object.entries(f.lostReasons).map(([k, v]) => `${k || "not given"} ${v}`).join(", ") || "none"}
Open leads with no change for 14+ days: ${f.stale}
Overdue follow-ups: ${f.overdueFollowUps}
Customers with no activity for 90+ days: ${f.inactiveCustomers}

Task: Give 4–6 short, practical observations and actions (lost-deal patterns, which sources to focus on, follow-up discipline, customers to re-engage). Label them clearly as suggestions. Do not invent numbers beyond those above.
Return plain text with bullet points.`;
}
