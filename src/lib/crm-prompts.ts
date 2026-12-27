// CRM assistant prompts. Built on the server from records the caller is allowed to read; customer text is
// passed only as quoted data, and every prompt repeats the honesty rules.

import { languageInstruction } from "./language-script";
import { quoteData, safetyBlock } from "./review-safety";

const quote = (s: string, max = 4000) => quoteData(s, max);

export const CRM_DRAFT_STYLES = [
  { id: "decorative", label: "Decorative (WhatsApp)", hint: "Rich emojis, *bold* headings & scannable bullets" },
  { id: "friendly", label: "Friendly", hint: "Warm conversational tone with 1–3 subtle emojis" },
  { id: "clean", label: "Professional", hint: "Formal plain text with no emojis" },
] as const;
export type CrmDraftStyle = (typeof CRM_DRAFT_STYLES)[number]["id"];

export const CRM_TASKS = [
  // Analysis & strategy
  { id: "summary", label: "Summarise", scope: "record", group: "insights" },
  { id: "next_step", label: "Suggest next step", scope: "record", group: "insights" },
  { id: "intent", label: "Qualify & intent", scope: "record", group: "insights" },
  { id: "objections", label: "Objections & replies", scope: "record", group: "insights" },
  // WhatsApp, introduction & outreach drafts (all work even when consent is not yet recorded — draft only)
  { id: "whatsapp_intro", label: "Introduction (WhatsApp)", scope: "record", group: "drafts" },
  { id: "whatsapp_how_it_works", label: "How it works", scope: "record", group: "drafts" },
  { id: "whatsapp_value", label: "How it helps their business", scope: "record", group: "drafts" },
  { id: "whatsapp_consent", label: "Ask permission (opt-in)", scope: "record", group: "drafts" },
  { id: "whatsapp", label: "WhatsApp follow-up", scope: "record", group: "drafts" },
  { id: "whatsapp_reengage", label: "Gentle check-in", scope: "record", group: "drafts" },
  { id: "email", label: "Write email", scope: "record", group: "drafts" },
  { id: "proposal", label: "Draft proposal", scope: "record", group: "drafts" },
  { id: "call_script", label: "Call opening script", scope: "record", group: "drafts" },
  // Business scope
  { id: "pipeline", label: "Pipeline insights", scope: "business", group: "insights" },
] as const;
export type CrmTask = (typeof CRM_TASKS)[number]["id"];

const OUTREACH_DRAFT_TASKS = new Set<CrmTask>([
  "whatsapp_intro",
  "whatsapp_how_it_works",
  "whatsapp_value",
  "whatsapp_consent",
  "whatsapp",
  "whatsapp_reengage",
  "email",
  "proposal",
  "call_script",
]);

const WHATSAPP_TASKS = new Set<CrmTask>([
  "whatsapp_intro",
  "whatsapp_how_it_works",
  "whatsapp_value",
  "whatsapp_consent",
  "whatsapp",
  "whatsapp_reengage",
]);

const RULES = `Rules you must follow:
- Use ONLY the facts given below. Never invent prices, discounts, percentages, dates, people, offers, results, customer counts or promises.
- If something needed is missing, write a clear placeholder like "[add price]" or "[add demo link]" instead of making it up.
- Never claim a message was sent; you only write drafts for a person to review and send manually.
- Be respectful; no pressure tactics, no fake urgency, no spammy phrasing.
- ${safetyBlock({ kind: "business" })}`;

export type RecordFacts = {
  business: {
    name: string;
    category: string;
    location: string;
    description?: string;
    phone?: string;
    email?: string;
    services: string[];
  };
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
  hasConsent?: boolean;
  expectedClose?: string | null;
  style?: CrmDraftStyle;
  focusNote?: string;
  activities: { when: string; kind: string; summary: string; outcome: string; due?: string | null; done?: boolean }[];
  quotations: { number: string; total: number; status: string; title: string }[];
};

function styleInstruction(style: CrmDraftStyle, isWhatsapp: boolean): string {
  if (style === "clean") {
    return "Style: Clean and professional. Do NOT use any emojis. Use clear spacing and plain short paragraphs.";
  }
  if (style === "friendly") {
    return "Style: Warm, friendly, and conversational. Use 1 to 3 subtle, natural emojis (never clutter) and keep lines short and easy to read.";
  }
  if (isWhatsapp) {
    return "Style: Decorative and WhatsApp-ready! Use tasteful, relevant emojis (e.g. 👋, ✨, 🚀, 💡, ✅, 📲, 💬, 1️⃣, 2️⃣, 3️⃣, 🤝), WhatsApp *bold* headings (single asterisks like *How it works*), short airy paragraphs, clean bullet points, and optional subtle dividers so it looks eye-catching and ready to paste straight into WhatsApp. Keep it polished and professional, never childish or cluttered.";
  }
  return "Style: Polished and engaging with tasteful, light emojis and crisp bullet formatting for easy scanning.";
}

export function buildRecordPrompt(task: Exclude<CrmTask, "pipeline">, f: RecordFacts, language: string): string {
  const style: CrmDraftStyle = f.style ?? "decorative";
  const isWhatsapp = WHATSAPP_TASKS.has(task);
  const isOutreach = OUTREACH_DRAFT_TASKS.has(task);
  const needsConsentNote = isOutreach && f.hasConsent === false;

  const facts = [
    `Business: ${f.business.name} (${f.business.category}${f.business.location ? `, ${f.business.location}` : ""})`,
    f.business.description ? `About the business: """${quote(f.business.description, 1000)}"""` : "",
    f.business.services.length ? `Services / features offered: """${quote(f.business.services.slice(0, 40).join(", "))}"""` : "",
    f.business.phone ? `Business phone: """${quote(f.business.phone, 40)}"""` : "",
    f.business.email ? `Business email: """${quote(f.business.email, 120)}"""` : "",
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
    f.focusNote?.trim() ? `Extra team instruction for this draft: """${quote(f.focusNote.trim(), 300)}"""` : "",
    f.quotations.length ? `Quotations: ${f.quotations.map((q) => `${q.number} ${q.title ? `"""${quote(q.title)}""" ` : ""}${q.total} ${f.currency} (${q.status})`).join("; ")}` : "",
    f.activities.length
      ? `History (newest first):\n${f.activities.slice(0, 25).map((a) => `- ${a.when} ${a.kind}${a.due ? ` due ${a.due}${a.done ? " (done)" : ""}` : ""}: """${quote(a.summary)}"""${a.outcome ? ` → """${quote(a.outcome)}"""` : ""}`).join("\n")}`
      : "History: none yet",
  ].filter(Boolean).join("\n");

  const consentGuidance = needsConsentNote
    ? "\nIMPORTANT (contact consent not yet recorded): Write this strictly as a polite, low-pressure first-touch introduction draft that the team will review manually before sending. Briefly explain who we are and how we can help, avoid pushy language, and ALWAYS end with a respectful permission/opt-out line (for example: \"Reply *YES* if you'd like to know more, or let us know if you'd prefer not to receive messages from us.\")."
    : "";

  const ask: Record<Exclude<CrmTask, "pipeline">, string> = {
    summary:
      "Write a short summary (max 6 bullet points) of who this is, what they want, contact/consent status, what has happened so far, and what is still open.",
    next_step:
      "Recommend the single best next step and when to do it, with one sentence of reasoning, then up to two alternatives. Base timing only on the history given.",
    intent:
      "Classify intent as one of: ready to buy, comparing options, just enquiring, support/complaint, not interested — then give a 0–100 qualification estimate with 2–3 reasons taken from the facts, and list the smart questions still to ask.",
    objections:
      "List 3–4 likely questions or hesitations this lead/customer might have based on the facts above, paired with calm, respectful, fact-based reply ideas the team can use (never invent guarantees, prices, or discounts).",
    whatsapp_intro:
      "Write a warm, engaging WhatsApp-ready introduction message (around 90–160 words) even if this is a first touch. Structure it clearly with: (1) a warm greeting addressing them by name, (2) a crisp introduction to the business (using ONLY the business name, category, location, description & services listed above), (3) *How it helps your business* — 3 short value-focused bullets tailored to their interest/industry (no fabricated metrics or guarantees), (4) *How it works* — 3 simple numbered steps (1️⃣ 2️⃣ 3️⃣) showing how easy it is to get started, and (5) a friendly low-pressure call to action (e.g. reply for a quick walkthrough or add \"[add demo/link]\").",
    whatsapp_how_it_works:
      "Write a WhatsApp-ready message (around 90–150 words) clearly explaining *How it works* step by step (3–4 short numbered steps using 1️⃣ 2️⃣ 3️⃣ 4️⃣) using ONLY the real business description and services offered above. Briefly explain what they get out of it, keep sentences crisp for mobile reading, and finish with a warm question asking if they'd like a quick demo or walkthrough.",
    whatsapp_value:
      "Write a WhatsApp-ready message (around 90–150 words) focused on *How we help your business*. Connect the actual services offered above to practical day-to-day benefits (saving time, smoother customer experience, easier follow-ups, stronger online presence — only benefits genuinely supported by the business description/services above; NEVER invent percentages, ROI claims, or prices). End with a friendly, low-pressure next step.",
    whatsapp_consent:
      "Write a polite, concise, respectful first-touch WhatsApp introduction (60–100 words) specifically designed to ask permission before sharing more details. State clearly who we are, mention one genuine sentence about how our services help, and politely ask if it's okay to share a quick overview or demo on WhatsApp — with an easy, no-pressure way to say no thanks.",
    whatsapp:
      "Write a warm, polished WhatsApp follow-up message (max 100 words) referencing their interest/history from the facts above. Keep it mobile-friendly and ready to send. Do not mention prices unless given above.",
    whatsapp_reengage:
      "Write a gentle, zero-pressure WhatsApp check-in message (60–100 words) to reconnect with a quiet lead or past customer. Briefly remind them of the business and offer help or a fresh quick walkthrough whenever the timing suits them.",
    email:
      "Write a polished follow-up/introduction email with a clear Subject line, greeting, how the business helps (using only the listed services/description), brief 3-bullet 'How it works' section when helpful, and a friendly sign-off with the business name (max 180 words).",
    proposal:
      "Draft a crisp, structured proposal outline: Greeting, Understanding of their need, How we help their business (only from real services/description), How it works (3 steps), Suggested services list, Next steps, and clear \"[add price]\" placeholders wherever pricing is not provided.",
    call_script:
      "Write a concise 30-second friendly phone call script: Opening greeting + polite check if it's a good time, 1-sentence intro of the business and how it helps, 3 smart discovery questions to ask, and a polite wrap-up asking if they'd like details on WhatsApp or email.",
  };

  const extraStyle = isOutreach ? `\n${styleInstruction(style, isWhatsapp)}` : "";
  return `You are a helpful, careful sales & business assistant for a small business.\nLanguage: ${languageInstruction(language)}\n${RULES}${extraStyle}${consentGuidance}\n\nFacts:\n${facts}\n\nTask: ${ask[task]}\nReturn ready-to-use text only (no preamble or meta commentary).`;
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
