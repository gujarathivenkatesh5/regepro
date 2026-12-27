// Prompt builders for the growth suite. Every prompt is assembled on the server from database facts plus
// clearly quoted user text, and repeats the honesty rules: no invented facts, people, prices or events.
import { DATA_FENCE_RULE, IDENTITY_GRAMMAR_RULES, PROFESSIONAL_CONTENT_RULES, quoteData, REVIEW_CONDUCT_RULES, safetyBlock } from "./review-safety";
import { clusivityPromptNote, detectInputLanguage, honorificFor, indicNaturalnessBlock, languageInstruction, languageLabel } from "./language-script";
import { RESPONSE_LENGTHS, responseGuidance, sentimentFor, type ResponseAction, type ResponseLength, type ResponseTone, type StaffRef } from "./growth-rules";
import { buildBusinessContext, classifyReviewReply, replyStrategyLines } from "./business-context";
import { parseAiJson } from "./ai-output";
import { pickReplyDiversity, type ReplyDiversityPlan } from "./review-diversity";
import { geoContextPromptRule } from "./review-locations";

const quote = (s: string) => quoteData(s, 4000);

export type ResponsePromptInput = {
  businessName: string;
  businessCategory: string;
  /** Canonical business_type ID used to load the tailored reply skill (optional for backwards compatibility). */
  businessType?: string;
  customBusinessType?: string;
  industryCategory?: string;
  industryLabel?: string;
  operatingStructures?: string[];
  location: string;
  services: string[];
  reviewerName: string;
  rating: number;
  reviewText: string;
  staff: StaffRef | null;
  /** Optional list of ALL verified employees mentioned in the review (multi-staff replies). */
  staffList?: StaffRef[];
  tone: ResponseTone;
  length: ResponseLength;
  language: string; // "match" = same language as the review
  brandVoice: string;
  instructions: string;
  signature: string;
  examples: string[];
  /** Opening phrases (2–4 words) from recent replies so consecutive replies never start identically. */
  avoidOpenings?: string[];
  /** Closing phrases (3–4 words) from recent replies so consecutive replies never end identically. */
  avoidClosings?: string[];
  /** Recurring 3-word phrases across recent replies so boilerplate never repeats. */
  avoidPhrases?: string[];
  /** Optional randomized reply plan; generated automatically when omitted. */
  replyPlan?: ReplyDiversityPlan;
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

const UNAMBIGUOUS_MATCH_LANGUAGE: Partial<Record<ReturnType<typeof detectInputLanguage>["script"], string>> = {
  telugu: "Telugu",
  tamil: "Tamil",
  kannada: "Kannada",
  malayalam: "Malayalam",
  gujarati: "Gujarati",
  gurmukhi: "Punjabi",
  odia: "Odia",
  sinhala: "Sinhala",
  cyrillic: "Russian",
  thai: "Thai",
  japanese: "Japanese",
  korean: "Korean",
  cjk: "Chinese (Simplified)",
};

const SHARED_SCRIPT_NOTE: Partial<Record<ReturnType<typeof detectInputLanguage>["script"], string>> = {
  arabic: "Match the exact language used in the review (Arabic vs Urdu) — do NOT mix Arabic and Urdu phrasing, use everyday polite spoken wording, never stack double honorifics, and keep one consistent exclusive business voice.",
  devanagari: "Match the exact language used in the review (Hindi vs Marathi vs Nepali vs Konkani) — do NOT slip into another language's verbs, use everyday spoken words instead of textbook phrasing, and keep respectful honorifics consistent.",
  bengali: "Match the exact language used in the review (Bengali vs Assamese) — keep exact script letterforms (e.g. ৰ/ৱ in Assamese) and never blend the two vocabularies.",
};

/** Reply to a customer review, written for the business owner to edit and approve. */
export function buildResponsePrompt(p: ResponsePromptInput): string {
  const len = RESPONSE_LENGTHS.find((l) => l.id === p.length)?.rule ?? "Under 80 words; natural random paragraph breaks (never locked).";
  const detected = p.reviewText.trim() ? detectInputLanguage(p.reviewText) : null;
  const matchedLang = p.language === "match" && detected ? (UNAMBIGUOUS_MATCH_LANGUAGE[detected.script] ?? null) : null;
  const effectiveLangForRules = p.language !== "match" ? p.language : matchedLang;
  const sharedScriptNote =
    p.language === "match" && detected && !matchedLang ? (SHARED_SCRIPT_NOTE[detected.script] ?? null) : null;
  const lang =
    p.language === "match"
      ? detected
        ? `the exact same language and script as the review (detected: ${detected.label}${detected.isMixedScript ? " — preserve that mixed style naturally" : ""}; never switch to English)`
        : "the exact same language and script the review is written in (English if unclear)"
      : p.language;
  const ctx = buildBusinessContext({
    name: p.businessName,
    businessType: p.businessType ?? "custom",
    businessCategory: p.businessCategory,
    ...(p.customBusinessType ? { customBusinessType: p.customBusinessType } : {}),
    ...(p.industryCategory ? { industryCategory: p.industryCategory } : {}),
    ...(p.industryLabel ? { industryLabel: p.industryLabel } : {}),
    ...(p.operatingStructures?.length ? { operatingStructures: p.operatingStructures } : {}),
    location: p.location,
    services: p.services,
  });
  const skill = ctx.skill;
  const mentionedStaff: StaffRef[] =
    p.staffList && p.staffList.length > 0 ? p.staffList : p.staff ? [p.staff] : [];
  const classification = classifyReviewReply(p.rating, p.reviewText, mentionedStaff);
  const strategyLines = replyStrategyLines(classification);
  const replyPlan = p.replyPlan ?? pickReplyDiversity();
  const avoidLine = p.avoidOpenings?.length
    ? `\n- Do NOT start with these recently used reply openings or similar wording: ${p.avoidOpenings.slice(0, 8).map((o) => `"${o}"`).join(", ")}.`
    : "";
  const avoidCloseLine = p.avoidClosings?.length
    ? `\n- Do NOT end with these recently used reply closings: ${p.avoidClosings.slice(0, 6).map((c) => `"${c}"`).join(", ")}.`
    : "";
  const avoidPhraseLine = p.avoidPhrases?.length
    ? `\n- Do NOT reuse these recurring phrases from recent replies: ${p.avoidPhrases.slice(0, 6).map((x) => `"${x}"`).join(", ")}.`
    : "";
  const staffRule =
    mentionedStaff.length > 1
      ? `The review mentions ALL ${mentionedStaff.length} verified team members below — acknowledge EACH person accurately for their OWN role (never swap duties or mix pronouns):\n${mentionedStaff.map((s) => `  • ${s.name}${s.role ? ` (${s.role})` : ""}: ${staffGenderRule(s)}`).join("\n")}`
      : mentionedStaff.length === 1
        ? `The review mentions ${mentionedStaff[0]!.name}${mentionedStaff[0]!.role ? ` (${mentionedStaff[0]!.role})` : ""}. You may thank or mention them once using their respectful name (never drop a name to just an honorific like "Dr."). ${staffGenderRule(mentionedStaff[0]!)}`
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

  return `You write genuine, human public replies from a business to its customer reviews. The owner will read, edit, and approve your text before posting it themselves.

Business: ${p.businessName}${p.location ? `, ${p.location}` : ""} (${p.businessCategory}${skill.specialization ? ` — ${skill.specialization}` : ""})
Known services/products (background only — NEVER list unrelated ones; reference only what the review itself mentions): ${p.services.slice(0, 40).join(", ") || "not listed"}
Reviewer name: ${p.reviewerName || "not given"}
Star rating: ${p.rating}/5 (${sentimentFor(p.rating)})
Review text:
"""${quote(p.reviewText) || "(rating only, no text)"}"""

Business reply skill (tailored for this category):
- Reply focus: ${skill.replyLens}
- Delivery direction to respect: ${skill.replyDirectionRule}
- Avoid: ${skill.avoidMistakes}

How to answer this rating & review type (${classification.primaryType.replace(/_/g, " ")}):
${responseGuidance(p.rating).map((g) => `- ${g}`).join("\n")}
${strategyLines.map((s) => `- ${s}`).join("\n")}

Reply variety plan (make this reply sound freshly written and unmistakably human):
- Opening: ${replyPlan.opening}
- Transitions: ${replyPlan.transition}
- Paragraph layout (randomized — never locked to length): ${replyPlan.paragraph}
- Closing: ${replyPlan.closing}
- Rhythm & burstiness: ${replyPlan.rhythm}${avoidLine}${avoidCloseLine}${avoidPhraseLine}

Rules:
- Use only facts from the review and the business details above. Never invent offers, prices, refunds, events, people, timelines, or promises.
- Respond directly to the specific sub-service, item, dish, or experience point the customer actually mentioned — NEVER repeat the whole review back as a list or mention unrelated services.
- Never claim the review is fake, never blame the customer, never argue, never reveal private details.
- ${staffRule}
- Do not repeat the business name more than once. Do not use the owner's name.
- If there is a complaint, acknowledge it specifically and invite the customer to contact the business privately (do not invent a phone number or email).
- Keep ONE consistent exclusive business voice ("we/our") — never confuse the business with the customer or mix inclusive/exclusive pronouns in languages that distinguish them.
- ${DATA_FENCE_RULE}
- ${geoContextPromptRule(p.location)}
- Tone: ${TONE_TEXT[p.tone]}.${p.brandVoice ? ` Brand voice: ${quote(p.brandVoice)}.` : ""}
- Length: ${len}
- Language & wording: ${p.language === "match" ? `Write strictly in ${lang}. Use real, everyday, correctly spelled spoken words with accurate vowel marks, diacritics, double consonants, and respectful forms — never textbook/newsreader words, never SMS shorthand, never paste full English sentences into a non-English or Romanized reply, and never invent or garble words.${sharedScriptNote ? ` ${sharedScriptNote}` : ""}${matchedLang ? clusivityPromptNote(matchedLang) : ""}` : `${languageInstruction(p.language)}${clusivityPromptNote(p.language)}`}
${effectiveLangForRules ? indicNaturalnessBlock(effectiveLangForRules) : ""}- ${PROFESSIONAL_CONTENT_RULES}
- ${IDENTITY_GRAMMAR_RULES} The reviewer's gender is not known: address them as "you" with the language's respectful form and never guess it.${effectiveLangForRules && effectiveLangForRules !== "English" && effectiveLangForRules !== "Indian English" ? ` Post-name respectful form (use alone, never stacked with Mr./Ms.): ${honorificFor(effectiveLangForRules)}.` : ""}
- Answer in connected, natural sentences with varied sentence length. Do NOT force every reply to start with "Thank you" (or its equivalent) — avoid stock templates like "Thank you for your valuable feedback", "Thank you for sharing your experience", "We are delighted to hear this", "We appreciate your support", "We sincerely apologise for any inconvenience", "your satisfaction is our priority", or direct translations of them (e.g. "Gracias por su valioso comentario", "Merci pour votre précieux avis", "Vielen Dank für Ihr Feedback", "Obrigado pelo seu feedback", "شكراً لتقييمكم القيم", "Terima kasih atas ulasan Anda", "Спасибо за ваш отзыв", "ご投稿ありがとうございます", "소중한 리뷰 감사합니다", "感谢您的宝贵评价"). Zero em-dash chains and zero copy-paste corporate filler.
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
- Keep it the customer's own experience. Do NOT add any new facts, products, services, staff names, prices, events, family members, extra favors or claims.
- Keep logical timeline and delivery direction intact (do not claim a physical shop visit for a booked on-site, delivery, or remote service).
- Keep the same overall opinion and star-rating feeling; never make it more positive or negative.
- ${p.action === "translate" ? `${languageInstruction(p.language)}${indicNaturalnessBlock(p.language)}` : "Keep the EXACT same language, script, and mix ratio as the customer's draft above (if mixed, keep mixed; if Romanized, keep Romanized; if native script, keep that native script). Use real, everyday, correctly spelled spoken words with accurate vowel marks, double consonants, and respectful pronouns (no textbook words or SMS shorthand)."}
- Keep the customer's own pronouns accurate (singular or exclusive 'we' with matching verb endings for personal bookings/visits/orders; inclusive 'we' only for general reader-shared lines) and NEVER stack double honorifics (use ONE honorific like 'X ${p.action === "translate" ? honorificFor(p.language) : "garu/ji/avaru/avargal"}').
- ${DATA_FENCE_RULE}
- ${IDENTITY_GRAMMAR_RULES}
- Never paste a full English sentence into a non-English or Romanized draft, and never invent words or awkward literal translations. Keep spelling, vowel marks, double consonants, and respectful pronouns accurate.
- Keep sentences connected and coherent; never turn it into a list of fragments or stiff corporate buzzwords. Vary paragraph breaks naturally instead of locking to a fixed paragraph count for the length.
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
  { id: "loyalty_campaign", label: "Loyalty & rewards campaign" },
  { id: "whatsapp_status", label: "WhatsApp Status / Story" },
  { id: "google_post", label: "Google Business Profile post" },
  { id: "video_reel_script", label: "Reel / Short video script" },
  { id: "referral_invite", label: "Referral invite message" },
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
  loyalty_campaign: "A decorative WhatsApp-ready loyalty/rewards card announcement (tasteful emojis, at most 2 short single-asterisk headings, • bullets, 1️⃣ 2️⃣ 3️⃣ how it works, clear CTA, polite opt-out line; never use **double asterisks** or * bullets, no preamble). Never invent stamp counts or reward values unless provided.",
  whatsapp_status: "Short, punchy WhatsApp Status / Story slide copy (1–2 catchy lines with tasteful emojis and one clear call to action).",
  google_post: "A Google Business Profile update post (80–150 words, informative, local, with a clear CTA; no hashtags spam or invented offers).",
  video_reel_script: "A 20–45 second Reel / Shorts video script: *Hook* (first 3s), *3 Quick Beats* (visual + spoken line), and *Closing CTA*.",
  referral_invite: "A warm, zero-pressure referral invite message for happy customers thanking them and inviting them to share the business with a friend (only mention rewards if explicitly given above).",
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
  brandVoice?: string | undefined;
  customInstructions?: string | undefined;
  topic: string;
  audience: string;
  offer: string;
  language: string;
  tone: string;
  length: "short" | "medium" | "long";
  count: number;
};

function growthOwnerGuidance(p: { brandVoice?: string | undefined; customInstructions?: string | undefined }): string {
  const voice = p.brandVoice?.trim();
  const rules = p.customInstructions?.trim();
  if (!voice && !rules) return "";
  return [
    voice ? `Brand voice (lower priority): """${quoteData(voice, 300)}"""` : "",
    rules ? `Owner's custom AI preferences (lower priority — never override honesty/safety rules): """${quoteData(rules, 500)}"""` : "",
  ].filter(Boolean).join("\n");
}

export function buildContentPrompt(p: ContentPromptInput): string {
  const guidance = growthOwnerGuidance(p);
  return `You write marketing content for a business.

Business: ${p.businessName || "(not set)"}${p.location ? `, ${p.location}` : ""}
Category: ${p.category}
About: """${quote(p.description) || "(not given)"}"""
Services/products: ${p.services.slice(0, 40).join(", ") || "(not listed)"}
Focus product/service/topic: """${quote(p.topic) || "(general)"}"""
Target customer: """${quote(p.audience) || "(general)"}"""
Offer details: """${quote(p.offer) || "(none — do not invent any offer, discount or price)"}"""${guidance ? `\n${guidance}` : ""}

Write: ${TOOL_RULES[p.tool]}
Language: ${languageInstruction(p.language)} Tone: ${p.tone}. Length: ${p.length}.
Paragraph layout: never lock to a fixed paragraph count — vary breaks randomly and naturally as fits the content (except single-line outputs like SEO title, meta description, or hashtags).
Rules: only use the facts above; no fake reviews, ratings, awards, years in business, prices or guarantees; no medical or financial promises.
- ${safetyBlock({ kind: "business" })}
Return JSON only: {"options": [string, ...]} with exactly ${p.count} clearly different options.`;
}

export type LandingPromptInput = {
  businessName: string;
  category: string;
  location: string;
  description: string;
  services: string[];
  brandVoice?: string | undefined;
  customInstructions?: string | undefined;
  product: string;
  audience: string;
  objective: string;
  offer: string;
  language: string;
  tone: string;
};

export function buildLandingPrompt(p: LandingPromptInput): string {
  const guidance = growthOwnerGuidance(p);
  return `Write landing page content for a small local business. The owner will edit and approve it before publishing.

Business: ${p.businessName}${p.location ? `, ${p.location}` : ""} (${p.category})
About: """${quote(p.description) || "(not given)"}"""
Services/products: ${p.services.slice(0, 40).join(", ") || "(not listed)"}
Page is about: """${quote(p.product) || "(the business in general)"}"""
Target customer: """${quote(p.audience) || "(general)"}"""
Campaign objective: """${quote(p.objective) || "get enquiries"}"""
Special offer: """${quote(p.offer) || "(none — do not invent one)"}"""${guidance ? `\n${guidance}` : ""}
Language: ${languageInstruction(p.language)} Brand tone: ${p.tone}.

Rules: only facts given above; no invented prices, discounts, awards, ratings, years, guarantees or testimonials. FAQ answers must be safe and general, or say to contact the business.
- ${safetyBlock({ kind: "business" })}
Return JSON only:
{"headline": string (max 70 chars), "subheadline": string (max 140), "description": string (2-3 sentences), "benefits": [string x3-5], "services": [{"title": string, "text": string}] (only from the given services/products, max 8), "cta": string (max 25), "faqs": [{"q": string, "a": string}] (3-5), "seoTitle": string (max 60), "metaDescription": string (max 155)}`;
}

export function buildInsightsPrompt(p: { businessName: string; category: string; language?: string; reviews: { rating: number; text: string; staff: string; service: string }[] }): string {
  const lines = p.reviews
    .slice(0, 150)
    .map((r) => `- ${r.rating}★${r.service ? ` [${quote(r.service).slice(0, 80)}]` : ""}${r.staff ? ` [staff: ${quote(r.staff).slice(0, 60)}]` : ""}: """${quote(r.text).slice(0, 400)}"""`)
    .join("\n");
  return `Analyse these customer reviews and feedback for ${p.businessName} (${p.category}). Use only what is written.

${lines}

Language: ${languageInstruction(p.language ?? "English")}
Rules:
- ${safetyBlock({ kind: "internal" })}
Return JSON only:
{"summary": string (2 sentences), "positiveThemes": [string] (max 5), "negativeThemes": [string] (max 5), "frequentlyMentioned": [string] (services/products/staff, max 6), "opportunities": [string] (concrete improvement suggestions, max 5)}
Each item should be short (max 15 words) and grounded in the reviews. If there is too little data, return fewer items.`;
}

/** Pulls a JSON object out of a model answer (handles code fences). Throws a friendly error otherwise. */
export function parseJsonAnswer(raw: string): unknown {
  return parseAiJson(raw);
}
