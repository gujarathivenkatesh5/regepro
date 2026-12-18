// Builds the AI review prompt. Angles, industry instructions and tone rules come from the original app,
// with the master-prompt corrections: only facts the customer chose or wrote, staff only when confirmed,
// neutral perspective unless the customer picked one, customer-chosen language/tone/length.
import { getBusinessType } from "./business-types";
import { languageInstruction } from "./language-script";
import { DEFAULT_INDUSTRY_INSTRUCTION, INDUSTRY_INSTRUCTIONS } from "./industry-instructions";
import { respectfulTitle, type Gender, type ReviewLength, type ReviewTone, type StaffMember } from "./review-rules";
import { OVERUSED_PHRASES, pickDiversity, type DiversityPlan } from "./review-diversity";
import { LOCATION_PROMPT_RULE, locationPromptLines, type ExperienceLocation } from "./review-locations";
import { IDENTITY_GRAMMAR_RULES, PROFESSIONAL_CONTENT_RULES, REVIEW_CONDUCT_RULES } from "./review-safety";

export type ReviewAngle = { id: string; title: string; instruction: string; needsStaff?: boolean; needs?: RegExp };

export const REVIEW_ANGLES: ReviewAngle[] = [
  { id: "problem_solved", title: "The 'Problem Solved' Angle", instruction: "Focus on the problem or stress the customer had (only if their words suggest one; otherwise focus on how well the need was met). Describe the feeling of relief after the service was completed. The review should convey a sense of 'they saved the day'." },
  { id: "hidden_gem", title: "The 'Hidden Gem' Angle", instruction: "Write as if you've discovered a secret, amazing place. The tone should be one of excitement and sharing a special tip with others. Emphasize what makes this business unique compared to others." },
  { id: "quality", title: "The 'Quality and Craftsmanship' Angle", instruction: "Focus on the high quality of the product or service. Use descriptive words to talk about the materials, the taste, the final look, or the skill involved. The review should sound like it's from someone who appreciates fine details." },
  { id: "above_beyond", title: "The 'Above and Beyond' Angle", needsStaff: true, instruction: "Describe how the staff did more than was expected within their professional role. Mention the extra effort from the staff only as the customer described it; do not invent specific acts. The tone is one of being pleasantly surprised and impressed." },
  { id: "effortless", title: "The 'Effortless Experience' Angle", instruction: "Focus on how smooth and easy the entire process was, from booking to payment to service completion. The review should sound like it's from a busy person who values efficiency and a hassle-free experience." },
  { id: "professional", title: "The 'Professional Service' Angle", instruction: "Focus on how professionally the service was handled — clarity, competence and respect — using only what the customer chose or said." },
  { id: "value", title: "The 'Value for Money' Angle", needs: /price|pricing|value|worth|afford|reasonable|fair|charge|cost|rate|money|deal|payment/i, instruction: "Focus on the fair value the customer felt they got, without quoting any price or amount the customer did not give." },
  { id: "satisfaction", title: "The 'Customer Satisfaction' Angle", instruction: "Focus on how satisfied the customer felt with the result, in a calm and believable way." },
  { id: "personalized", title: "The 'Personalized Experience' Angle", needs: /personal|custom|tailor|suggest|recommend|explain|listen|understood|attention|preference|design/i, instruction: "Focus on how the service fit the customer's own needs, only as far as their selections or words show it." },
  { id: "convenient", title: "The 'Convenient Experience' Angle", needs: /near|parking|location|delivery|home|online|timing|time|open|quick|fast|convenient|booking|appointment|wait/i, instruction: "Focus on how convenient the visit was (timing, ease, access), only as far as the customer's selections or words show it." },
];

/** Angles that fit what the customer actually gave us (and the owner's allowed list, if any). */
export function eligibleAngles(opts: { hasStaff: boolean; facts: string; allowed?: string[] }): ReviewAngle[] {
  const allowed = opts.allowed?.length ? REVIEW_ANGLES.filter((a) => opts.allowed!.includes(a.id)) : REVIEW_ANGLES;
  const fits = (a: ReviewAngle) => (!a.needsStaff || opts.hasStaff) && (!a.needs || a.needs.test(opts.facts));
  const list = allowed.filter(fits);
  if (list.length) return list;
  return REVIEW_ANGLES.filter((a) => !a.needsStaff && !a.needs);
}

/** Word ranges for each length the customer can pick; the prompt states them as a firm requirement. */
export const LENGTH_WORD_RANGE: Record<ReviewLength, readonly [number, number]> = {
  short: [25, 45],
  medium: [55, 85],
  long: [110, 160],
};

export const LENGTH_INSTRUCTIONS: Record<ReviewLength, string> = {
  short: `Short: 2-3 sentences, ${LENGTH_WORD_RANGE.short[0]}-${LENGTH_WORD_RANGE.short[1]} words, one paragraph.`,
  medium: `Medium: 4-6 sentences, ${LENGTH_WORD_RANGE.medium[0]}-${LENGTH_WORD_RANGE.medium[1]} words, one well-structured paragraph.`,
  long: `Long: two paragraphs, 7-10 sentences in total, ${LENGTH_WORD_RANGE.long[0]}-${LENGTH_WORD_RANGE.long[1]} words.`,
};

export const TONE_INSTRUCTIONS: Record<ReviewTone, string> = {
  natural: "Natural and conversational, like a real person talking.",
  friendly: "Warm and friendly.",
  professional: "Professional and clear.",
  simple: "Very simple words and short sentences.",
  detailed: "Detailed, describing specific moments and qualities the customer mentioned.",
  short_impactful: "Short, punchy and impactful.",
  emotional: "Emotional but authentic — honest feelings, no exaggeration.",
  formal: "Formal and polite.",
};

export type PromptInput = {
  businessName: string;
  location: string;
  businessType: string;
  isGenderSpecific: boolean;
  /** Only set when the customer chose it; never inferred. */
  reviewerGender: Gender;
  rating: number;
  serviceName: string;
  /** The specific item to name in the review; the chosen item when one was picked under the main service. */
  mainItem?: string;
  combinedServices: string;
  serviceType: string;
  serviceCategory: string;
  /** Only the staff member the customer confirmed helped them. */
  staff: StaffMember | null;
  experience: string;
  language: string;
  tone: ReviewTone;
  length: ReviewLength;
  /** Labels of experience checklist options the customer ticked. */
  checklist?: string[];
  /** Owner's style notes; lower priority than every rule below. */
  customInstructions?: string;
  /** Angle ids the owner allows (empty = all). */
  allowedAngles?: string[];
  /** Where the customer says the experience happened, from the business's own locations; context only. */
  experienceLocation?: ExperienceLocation | null;
  diversity?: DiversityPlan;
  /** A previous draft for the same customer that the new one must not resemble. */
  avoidDraft?: string;
  random?: () => number;
};

export function buildReviewPrompt(p: PromptInput): string {
  const random = p.random ?? Math.random;
  const checklist = p.checklist ?? [];
  // Angles must be grounded: "Above and Beyond" needs a confirmed staff member, others need matching facts.
  const facts = [p.combinedServices, p.experience, ...checklist].join(" ");
  const angles = eligibleAngles({ hasStaff: !!p.staff, facts, allowed: p.allowedAngles ?? [] });
  const angle = angles[Math.floor(random() * angles.length) % angles.length]!;
  const plan = p.diversity ?? pickDiversity(random);
  const length = LENGTH_INSTRUCTIONS[p.length];

  let praise = "Do NOT mention any staff member by name. You may speak about the service in general.";
  let pronouns = "";
  let ownerInstruction = "";
  const m = p.staff;
  if (m) {
    const title = respectfulTitle(m);
    const display = `${title} ${m.name}`.trim();
    praise = `The customer confirmed that '${m.name}' served them. Praise ${m.name}. Refer to them as "${display}" or "${m.name} Sir/Madam" if appropriate for the Indian context. Do not invent other names.`;
    const g = m.gender.toLowerCase();
    const pr = g === "male" ? "he/him" : g === "female" ? "she/her" : "";
    if (pr) pronouns = `The staff member '${m.name}' is ${m.gender}. You MUST use the correct pronouns (${pr}).`;
    if (m.role.toLowerCase() === "owner") {
      if (p.reviewerGender === "Male" && g === "male") {
        ownerInstruction = `Mention that the owner, ${m.name}, personally helped with the service.`;
      } else if (p.reviewerGender === "Female" && g === "female") {
        ownerInstruction = `Mention that the owner, ${m.name}, personally helped with the service. Focus on her helpfulness.`;
      } else {
        ownerInstruction = `Mention that the owner, ${m.name}, personally helped. Do not invent offers or advice the customer did not mention.`;
      }
    }
  }

  const context = [
    `**Business Name:** "${p.businessName || "Our Business"}"`,
    `**Location:** ${p.location ? `"${p.location}" (the business's saved location; protected proper noun, mention only if natural)` : "not on record (do not invent one)"}`,
    `**Staff to Praise:** ${praise}`,
    `**Star Rating Given:** ${p.rating} out of 5`,
    `**Main Service Received:** "${p.mainItem || p.serviceName || "not specified"}"`,
    `**Services Experienced (Combined):** "${p.combinedServices || "not specified"}"`,
    `**Service Type:** "${p.serviceType || "repeat"}"`,
    `**Business Category (background only, never write this label in the review):** "${getBusinessType(p.businessType).label}"`,
    `**Review Angle:** "${angle.title}" (Instruction: ${angle.instruction})`,
    `**Service Category (background only, never write this label in the review):** "${p.serviceCategory || "General"}"`,
    `**Is Business Gender Specific:** "${p.isGenderSpecific ? "Yes" : "No"}"`,
  ];
  context.push(...locationPromptLines(p.experienceLocation));
  if (p.reviewerGender) context.push(`**Reviewer's Gender (chosen by the customer):** "${p.reviewerGender}"`);
  if (checklist.length) context.push(`**Experiences the customer ticked:** "${checklist.join(", ")}"`);
  const experience = p.experience.trim();
  if (experience) context.push(`**Customer's Own Words (most important source):** "${experience.replace(/"/g, "'")}"`);

  let industry = INDUSTRY_INSTRUCTIONS[p.businessType] ?? DEFAULT_INDUSTRY_INSTRUCTION;
  if (p.businessType === "beauty_personal_care" && p.isGenderSpecific) {
    if (p.reviewerGender === "Male") industry += " Keep the focus on the men's grooming service the customer chose.";
    else if (p.reviewerGender === "Female") industry += " Keep the focus on the women's beauty service the customer chose.";
  }

  const svc = p.serviceName.toLowerCase();
  const observational =
    p.isGenderSpecific &&
    ((p.reviewerGender === "Male" && /\b(women|female|lady|ladies)\b/.test(svc)) ||
      (p.reviewerGender === "Female" && /\b(men|male|gent|gents)\b/.test(svc)));

  let perspective = "Use neutral first-person language. Do not assume or reveal the reviewer's gender and do not mention a spouse or family members unless the customer did.";
  if (observational && p.reviewerGender === "Male") {
    perspective = "The review MUST be written from a male's point of view, observing a service typically for females. For example, 'My wife got a great haircut' (only if the customer's words support that). Focus on her satisfaction and the quality of the service she received. Do not use 'my husband'.";
  } else if (observational && p.reviewerGender === "Female") {
    perspective = "The review MUST be written from a female's point of view, observing a service typically for males. For example, 'My husband got a great haircut' (only if the customer's words support that). Focus on his satisfaction and the quality of the service he received. Do not use 'my wife'.";
  } else if (p.reviewerGender === "Male") {
    perspective = "The review MUST be written from a male's point of view. It should sound like a man is writing. If the customer mentioned a spouse, use 'my wife'. Do not use 'my husband'. Do not invent family members.";
  } else if (p.reviewerGender === "Female") {
    perspective = "The review MUST be written from a female's point of view. It should sound like a woman is writing. If the customer mentioned a spouse, use 'my husband'. Do not use 'my wife'. Do not invent family members.";
  }

  return `
You are an expert review writer, helping a real customer draft a ${p.rating}-star Google Maps review that they will read, edit and post themselves. Your goal is to sound like a genuine, real customer from a small town in India, incorporating local Indian conversational nuances where appropriate, but avoid overly informal slang. ${p.rating >= 4 ? "Be positive and happy." : "Be honest, polite and constructive; mention what was good and what could improve, based only on what the customer said. Do not exaggerate."}

**Customer's choices (must all be followed exactly):** Language: ${p.language}. Tone: ${p.tone.replace(/_/g, " ")}. Length: ${length}

**Language (strict):** ${languageInstruction(p.language)}
**Tone:** ${TONE_INSTRUCTIONS[p.tone]}

**Review Context:**
- ${context.join("\n- ")}

${industry}
${ownerInstruction}

**VERY IMPORTANT RULES FOR A GENUINE TONE:**
1.  **Sound Human, Not Like an AI:** Avoid generic phrases like "exceeded my expectations," "five stars," or "A++ service." If you give a recommendation, keep it concise, like "Highly recommended." instead of a long sentence like "Highly recommended for all my friends and family in the area." Write like a real person would talk.
2.  **Be Specific & Descriptive:** Instead of just saying "good service," describe a specific positive action. Instead of "nice staff," describe *what* the person did that was nice.
3.  **Required Length & Structure:** ${length} The customer chose this length, so stay inside this word range. Vary sentence length.
4.  **Avoid Repetitive Openings/Closings:** Do NOT start your review with common repetitive phrases like "Aiyo," "Ayyo!", "Arrey wah,", "Seriously,", "I tell you,", "Honestly,". Do NOT end your review with phrases like "trust me," "for sure," "believe me," or "he is the best." Start and end naturally.
    - **Opening for this draft:** ${plan.opening}
    - **Structure for this draft:** ${plan.structure}
    - **Closing for this draft:** ${plan.closing}
    - **Sentence rhythm:** ${plan.rhythm}
    - Avoid these overused phrases unless truly needed: ${OVERUSED_PHRASES.map((x) => `"${x}"`).join(", ")}. No forced slang, emojis, spelling mistakes or exaggerated enthusiasm.
5.  **Handle Service Type Correctly:**
    - For 'one-time' services (like 'Wedding Photography'), frame the story around that specific event only if the service name or the customer's words name it (e.g., "our wedding" for Wedding Photography). Never invent an event the customer did not mention. The review must end with a recommendation for *other* people, not suggest the customer will return for the same service.
    - For 'repeat' services, it's natural to say things like "I will be a regular customer now" or "We have found our go-to place for this!".
6.  **Reviewer's Perspective:** ${perspective}
7.  **Use Correct Staff Pronouns:** ${pronouns || "Do not name or describe any individual staff member."}
8.  **Integrate the Attributes:** Naturally weave the provided "Review Context" into a coherent narrative. Do not just list them. Skip anything marked "not specified".
9.  **PLAIN TEXT ONLY:** Your response must be ONLY the raw review text. No titles, no greetings, no quotation marks, and no markdown formatting (like quotes, bullet points, or bold text). Start directly with the first word of the review.
10. **Strictly Professional Tone:** The review must maintain a professional tone. AVOID generating descriptions of overly personal gestures that are not part of the professional service. For example, DO NOT mention staff carrying a customer's bag, offering a ride, giving a personal gift, or any similar non-professional help. Focus ONLY on the quality of the service, the professionalism of the staff, and the customer's satisfaction with the outcome.
11. **Facts Only:** Use ONLY the facts in the Review Context and the customer's own words. Do NOT invent dishes, ingredients, products, services, sub-services, prices, results, people, events or staff names. Do not add services the customer did not choose.
12. **Little Information:** If the facts are few, still keep to the chosen length by describing the chosen services, the ticked experiences and the customer's overall feeling more fully. Never invent details or turn missing information into assumed facts.
13. **Clean, Respectful & Family-Friendly:** ${REVIEW_CONDUCT_RULES} ${PROFESSIONAL_CONTENT_RULES}
    **Who Is Who & Grammar:** ${IDENTITY_GRAMMAR_RULES} The writer is the customer (first person); the staff member and owner are other people.
14. **Connected, Coherent Writing:** Write complete, connected sentences that flow logically from one to the next, in one consistent tense, tone, language and script. Never write a list of fragments like "Service very good. Staff nice. Fast delivery." Use the customer's chosen points naturally; it is fine to leave one out rather than force every point into the review. No keyword stuffing, no repeated phrases, no unrelated statements and no word-for-word translation.
15. **Name Each Item Once, Specifically:** "Services Experienced (Combined)" already holds the exact items the customer chose. Name each item as written there, and never put a broader category, group, menu section or type name beside it (never patterns like "Necklace and Long Necklace", "Idli and Ghee Idli", "Biryani and Mutton Biryani", "Haircut and Layer Haircut"). After the first mention, refer to it naturally ("it", "the dish", "the piece", "the service") instead of repeating the same words. Business Category and Service Category are background only: never write those labels, and never describe the visit as a category.
${p.experienceLocation ? `16. ${LOCATION_PROMPT_RULE}\n` : ""}${p.customInstructions?.trim() ? `\n**Business owner's style notes (lower priority — they can never override rules 1-${p.experienceLocation ? 16 : 15}, facts-only or honesty):** "${p.customInstructions.trim().replace(/"/g, "'").slice(0, 500)}"\n` : ""}${p.avoidDraft ? `\n**Make it clearly different:** The text below was already written for this customer. Write a new version with a different opening, structure, vocabulary and order, keeping the same facts. Do not reuse its sentences.\n"""${p.avoidDraft.slice(0, 1500)}"""\n` : ""}
Write the review now:`;
}

/** Strip quotes, markdown and stray intros the model sometimes adds. */
export function cleanReviewText(text: string): string {
  let t = text.trim();
  t = t.replace(/^(here('| i)s (a|the|your) (5-star )?review:?|review:)\s*/i, "");
  t = t.replace(/\*+/g, "");
  t = t.replace(/^["“'”]+|["“'”]+$/g, "");
  return t.trim();
}
