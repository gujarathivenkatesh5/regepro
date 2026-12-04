// Prompt builders for the growth suite. Every prompt is assembled on the server from database facts plus
// clearly quoted user text, and repeats the honesty rules: no invented facts, people, prices or events.
import { IDENTITY_GRAMMAR_RULES, PROFESSIONAL_CONTENT_RULES, REVIEW_CONDUCT_RULES } from "./review-safety";
import { languageInstruction, languageLabel } from "./language-script";
import { RESPONSE_LENGTHS, responseGuidance, sentimentFor, type ResponseAction, type ResponseLength, type ResponseTone, type StaffRef } from "./growth-rules";
import { parseAiJson } from "./ai-output";

const quote = (s: string) => s.replace(/"""/g, "'''").trim();

export type ResponsePromptInput = {
  businessName: string;
  businessCategory: string;
  location: string;
  services: string[];
  reviewerName: string;
  rating: number;
  reviewText: string;
  staff: StaffRef | null;
  tone: ResponseTone;
  length: ResponseLength;
  language: string; // "match" = same language as the review
  brandVoice: string;
  instructions: string;
  signature: string;
  examples: string[];
  action: ResponseAction;
  currentText: string;
  count: number;
};

const TONE_TEXT: Record<ResponseTone, string> = {
  professional: "professional and clear",
  friendly: "friendly and approachable",
  warm: "warm and personal",
  formal: "formal and polite",
  empathetic: "empathetic and understanding",
  luxury: "refined, premium and gracious",
  conversational: "natural and conversational",
  concise: "concise and to the point",
  brand: "in the business's own brand voice",
};

/** Gender wording for a staff member named in a reply: only when the business recorded it. */
export function staffGenderRule(s: StaffRef): string {
  const g = (s.gender ?? "").toLowerCase();
  if (g === "female") return `${s.name} is female: use she/her and feminine verb and adjective forms of the reply language for her.`;
  if (g === "male") return `${s.name} is male: use he/him and masculine verb and adjective forms of the reply language for him.`;
  return `${s.name}'s gender is not recorded: refer to them by name or as "our team" and use neutral/respectful plural forms, never he or she.`;
}

/** Reply to a customer review, written for the business owner to edit and approve. */
export function buildResponsePrompt(p: ResponsePromptInput): string {
  const len = RESPONSE_LENGTHS.find((l) => l.id === p.length)?.rule ?? "3-4 sentences.";
  const lang = p.language === "match" ? "the same language and script the review is written in (English if unclear)" : p.language;
  const staffRule = p.staff
    ? `The review mentions ${p.staff.name}${p.staff.role ? ` (${p.staff.role})` : ""}. You may thank or mention them once by first name. ${staffGenderRule(p.staff)}`
    : "Do NOT name any staff member or the owner.";
  const editing = p.action !== "generate" && p.action !== "alternatives" && p.currentText.trim();
  const task = editing
    ? {
        improve: "Improve the current reply: clearer, warmer, more specific to the review. Keep its meaning.",
        shorten: "Make the current reply noticeably shorter while keeping the key message.",
        expand: "Make the current reply a little fuller, still only using facts from the review.",
        translate: `Translate the current reply into ${lang}, naturally (not word-for-word).`,
        professional: "Make the current reply more professional and polished.",
        natural: "Make the current reply sound more natural and human, less template-like.",
        generate: "",
        alternatives: "",
      }[p.action]
    : p.count > 1
      ? `Write ${p.count} clearly different reply options (different openings and structure).`
      : "Write one reply.";

  return `You write public replies from a local business to its customer reviews. The owner will edit and approve your text before posting it themselves.

Business: ${p.businessName}${p.location ? `, ${p.location}` : ""} (${p.businessCategory})
Known services/products (mention only if the review mentions them): ${p.services.slice(0, 40).join(", ") || "not listed"}
Reviewer name: ${p.reviewerName || "not given"}
Star rating: ${p.rating}/5 (${sentimentFor(p.rating)})
Review text:
"""${quote(p.reviewText) || "(rating only, no text)"}"""

How to answer this rating:
${responseGuidance(p.rating).map((g) => `- ${g}`).join("\n")}

Rules:
- Use only facts from the review and the business details above. Never invent offers, prices, refunds, events, people or promises.
- Never claim the review is fake, never blame the customer, never argue, never reveal private details.
- ${staffRule}
- Do not repeat the business name more than once. Do not use the owner's name.
- If there is a complaint, acknowledge it specifically and invite the customer to contact the business privately (do not invent a phone number or email).
- Tone: ${TONE_TEXT[p.tone]}.${p.brandVoice ? ` Brand voice: ${quote(p.brandVoice)}.` : ""}
- Length: ${len}
- Language: ${p.language === "match" ? lang : languageInstruction(p.language)}
- ${PROFESSIONAL_CONTENT_RULES}
- ${IDENTITY_GRAMMAR_RULES} The reviewer's gender is not known: address them as "you" with the language's respectful form and never guess it.
- Answer what this customer actually said in connected, natural sentences with one consistent tense, tone, language and script. Do not repeat the review back, do not use a generic template reply and do not add unrelated promotion.
${p.instructions ? `- Owner's extra instructions (lower priority than the rules above): """${quote(p.instructions)}"""\n` : ""}${p.signature ? `- End with this sign-off: ${quote(p.signature)}\n` : ""}${p.examples.length ? `\nPreviously approved replies by this business (match the style, do not copy):\n${p.examples.slice(0, 3).map((e) => `"""${quote(e)}"""`).join("\n")}\n` : ""}${editing ? `\nCurrent reply:\n"""${quote(p.currentText)}"""\n` : ""}
Task: ${task}
Return ${!editing && p.count > 1 ? `JSON only: {"replies": [string, ...]} with exactly ${p.count} items` : "only the reply text, no quotes or labels"}.`;
}

export const REFINE_ACTIONS = [
  { id: "improve", label: "Improve my review" },
  { id: "grammar", label: "Correct grammar" },
  { id: "natural", label: "Make it natural" },
  { id: "professional", label: "Make it professional" },
  { id: "shorter", label: "Make it shorter" },
  { id: "detailed", label: "More detailed" },
  { id: "translate", label: "Translate" },
  { id: "alternative", label: "Other wording" },
] as const;
export type RefineAction = (typeof REFINE_ACTIONS)[number]["id"];

/** Customer-side: rewrite the customer's own review text. Adds nothing that isn't already there. */
export function buildRefinePrompt(p: { businessName: string; text: string; action: RefineAction; language: string; rating: number }): string {
  const task: Record<RefineAction, string> = {
    improve: "Improve the flow and clarity while keeping every fact and the customer's voice.",
    grammar: "Only correct spelling, grammar and punctuation. Change as little as possible.",
    natural: "Make it sound natural and human, like a real customer talking. Remove anything that sounds robotic or like marketing.",
    professional: "Make it sound polished and professional, still first person.",
    shorter: "Make it shorter (about half), keeping the most important points.",
    detailed: "Make it a little more descriptive using ONLY details already present. If there are no more details, keep the length.",
    translate: `Translate it into ${languageLabel(p.language)}, naturally, keeping the meaning (not word-for-word).`,
    alternative: "Rewrite it with different wording and sentence structure, same facts and same feeling.",
  };
  return `A customer of ${p.businessName} wrote this review draft (${p.rating}/5 stars). Rewrite it for them.

Customer's draft:
"""${quote(p.text)}"""

Task: ${task[p.action]}
Rules:
- Keep it the customer's own experience. Do NOT add any new facts, products, services, staff names, prices, events, family members or claims.
- Keep the same overall opinion and star-rating feeling; never make it more positive or negative.
- ${p.action === "translate" ? languageInstruction(p.language) : `Keep the same language and script as the draft (mixed language stays mixed). ${languageInstruction(p.language)}`}
- Keep sentences connected and coherent; never turn it into a list of fragments.
- No hashtags, emojis only if the draft had them, no quotes around the answer.
- ${REVIEW_CONDUCT_RULES}
- ${PROFESSIONAL_CONTENT_RULES}
Return only the rewritten review text.`;
}

export const CONTENT_TOOLS = [
  { id: "business_description", label: "Business description" },
  { id: "product_description", label: "Product description" },
  { id: "service_description", label: "Service description" },
  { id: "landing_copy", label: "Landing page copy" },
  { id: "social_caption", label: "Social media caption" },
  { id: "ad_text", label: "Advertisement text" },
  { id: "festival_wish", label: "Festival wishes" },
  { id: "whatsapp_message", label: "WhatsApp message" },
  { id: "email", label: "Email" },
  { id: "faq", label: "Business FAQs" },
  { id: "offer", label: "Promotional offer" },
  { id: "website_content", label: "Website content" },
  { id: "seo_title", label: "SEO title" },
  { id: "meta_description", label: "Meta description" },
  { id: "hashtags", label: "Hashtags" },
] as const;
export type ContentTool = (typeof CONTENT_TOOLS)[number]["id"];

const TOOL_RULES: Record<ContentTool, string> = {
  business_description: "A business description for a profile or website.",
  product_description: "A product description for a catalogue.",
  service_description: "A service description for a catalogue or website.",
  landing_copy: "Landing page copy: headline, subheadline, 3 benefits and a call-to-action line.",
  social_caption: "A social media caption (Instagram/Facebook).",
  ad_text: "Short advertisement text: headline (max 30 characters) and description (max 90 characters).",
  festival_wish: "A festival greeting from the business to its customers. No sales pressure unless an offer is given.",
  whatsapp_message: "A WhatsApp broadcast message for customers who opted in. Short, friendly, with one clear action.",
  email: "A short customer email with a subject line.",
  faq: "5 frequently asked questions with short answers. Answers must use only the facts given; otherwise say to contact the business.",
  offer: "Promotional offer text. Only use the offer details given; never invent discounts or dates.",
  website_content: "Website section content: About, Why choose us (3 points), and a closing line.",
  seo_title: "An SEO page title, max 60 characters, with the main service and location.",
  meta_description: "A meta description, max 155 characters, with the main service, location and a call to action.",
  hashtags: "10-15 relevant hashtags, local and category-specific, on one line.",
};

export type ContentPromptInput = {
  tool: ContentTool;
  businessName: string;
  category: string;
  location: string;
  description: string;
  services: string[];
  topic: string;
  audience: string;
  offer: string;
  language: string;
  tone: string;
  length: "short" | "medium" | "long";
  count: number;
};

export function buildContentPrompt(p: ContentPromptInput): string {
  return `You write marketing content for a small local business in India.

Business: ${p.businessName || "(not set)"}${p.location ? `, ${p.location}` : ""}
Category: ${p.category}
About: ${quote(p.description) || "(not given)"}
Services/products: ${p.services.slice(0, 40).join(", ") || "(not listed)"}
Focus product/service/topic: ${quote(p.topic) || "(general)"}
Target customer: ${quote(p.audience) || "(general)"}
Offer details: ${quote(p.offer) || "(none — do not invent any offer, discount or price)"}

Write: ${TOOL_RULES[p.tool]}
Language: ${languageInstruction(p.language)} Tone: ${p.tone}. Length: ${p.length}.
Rules: only use the facts above; no fake reviews, ratings, awards, years in business, prices or guarantees; no medical or financial promises.
Return JSON only: {"options": [string, ...]} with exactly ${p.count} clearly different options.`;
}

export type LandingPromptInput = {
  businessName: string;
  category: string;
  location: string;
  description: string;
  services: string[];
  product: string;
  audience: string;
  objective: string;
  offer: string;
  language: string;
  tone: string;
};

export function buildLandingPrompt(p: LandingPromptInput): string {
  return `Write landing page content for a small local business. The owner will edit and approve it before publishing.

Business: ${p.businessName}${p.location ? `, ${p.location}` : ""} (${p.category})
About: ${quote(p.description) || "(not given)"}
Services/products: ${p.services.slice(0, 40).join(", ") || "(not listed)"}
Page is about: ${quote(p.product) || "(the business in general)"}
Target customer: ${quote(p.audience) || "(general)"}
Campaign objective: ${quote(p.objective) || "get enquiries"}
Special offer: ${quote(p.offer) || "(none — do not invent one)"}
Language: ${languageInstruction(p.language)} Brand tone: ${p.tone}.

Rules: only facts given above; no invented prices, discounts, awards, ratings, years, guarantees or testimonials. FAQ answers must be safe and general, or say to contact the business.
Return JSON only:
{"headline": string (max 70 chars), "subheadline": string (max 140), "description": string (2-3 sentences), "benefits": [string x3-5], "services": [{"title": string, "text": string}] (only from the given services/products, max 8), "cta": string (max 25), "faqs": [{"q": string, "a": string}] (3-5), "seoTitle": string (max 60), "metaDescription": string (max 155)}`;
}

export function buildInsightsPrompt(p: { businessName: string; category: string; reviews: { rating: number; text: string; staff: string; service: string }[] }): string {
  const lines = p.reviews
    .slice(0, 150)
    .map((r) => `- ${r.rating}★${r.service ? ` [${r.service}]` : ""}${r.staff ? ` [staff: ${r.staff}]` : ""}: ${quote(r.text).slice(0, 400)}`)
    .join("\n");
  return `Analyse these customer reviews and feedback for ${p.businessName} (${p.category}). Use only what is written.

${lines}

Return JSON only:
{"summary": string (2 sentences), "positiveThemes": [string] (max 5), "negativeThemes": [string] (max 5), "frequentlyMentioned": [string] (services/products/staff, max 6), "opportunities": [string] (concrete improvement suggestions, max 5)}
Each item should be short (max 15 words) and grounded in the reviews. If there is too little data, return fewer items.`;
}

/** Pulls a JSON object out of a model answer (handles code fences). Throws a friendly error otherwise. */
export function parseJsonAnswer(raw: string): unknown {
  return parseAiJson(raw);
}
