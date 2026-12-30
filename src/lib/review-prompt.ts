// Unified AI review writer prompt engine.
// Built on src/lib/review-skills.ts (all 28 business types + 50-industry specialization),
// src/lib/language-script.ts (all scripts, pronunciations, exclusive first-person pronouns),
// src/lib/review-diversity.ts (natural variation), src/lib/review-locations.ts (location rules),
// and src/lib/review-safety.ts (conduct & privacy protections).
import { getBusinessType } from "./business-types";
import { clusivityPromptNote, honorificFor, indicNaturalnessBlock, isIndianLanguage, languageInstruction } from "./language-script";
import { DEFAULT_INDUSTRY_INSTRUCTION, INDUSTRY_INSTRUCTIONS } from "./industry-instructions";
import { classifyServiceGender, respectfulTitle, type Gender, type ReviewLength, type ReviewTone, type StaffMember } from "./review-rules";
import { OVERUSED_PHRASES, pickDiversity, pickDynamicAspects, shuffleItems, type DiversityPlan } from "./review-diversity";
import { LOCATION_PROMPT_RULE, geoContextPromptRule, locationPromptLines, type ExperienceLocation } from "./review-locations";
import { IDENTITY_GRAMMAR_RULES, PROFESSIONAL_CONTENT_RULES, REVIEW_CONDUCT_RULES } from "./review-safety";
import { resolveReviewSkill } from "./review-skills";

export type ReviewAngle = { id: string; title: string; instruction: string; needsStaff?: boolean; needs?: RegExp };

export const REVIEW_ANGLES: ReviewAngle[] = [
  { id: "problem_solved", title: "Need Met", instruction: "Focus on how clearly the customer's need was met (mention stress or a problem only if their own words describe one). Convey genuine relief without exaggeration." },
  { id: "hidden_gem", title: "Notable Find", instruction: "Write with genuine appreciation for what stood out compared to an ordinary experience, without hype or cliché labels." },
  { id: "quality", title: "Quality & Craft", instruction: "Focus on the quality, finish, taste, precision, or care reflected in the chosen services and customer's words." },
  { id: "above_beyond", title: "Attentive Care", needsStaff: true, instruction: "Highlight how attentive and helpful the staff was within their professional role, based ONLY on what the customer chose or wrote. Never invent specific unmentioned acts like staying extra time without being asked, working overtime, or giving free extras." },
  { id: "effortless", title: "Easy Process", instruction: "Focus on how clear, timely, and well-organized the experience felt, grounded only in what was selected or written." },
  { id: "professional", title: "Professional Execution", instruction: "Focus on clarity, competence, respect, and consistent follow-through using only what the customer chose or wrote." },
  { id: "value", title: "Fair Value", needs: /price|pricing|value|worth|afford|reasonable|fair|charge|cost|rate|money|deal|payment/i, instruction: "Focus on the fair value the customer felt they received, without quoting any price or amount the customer did not provide." },
  { id: "satisfaction", title: "Genuine Satisfaction", instruction: "Focus on how satisfied the customer felt with the outcome, in a grounded and believable voice." },
  { id: "personalized", title: "Tailored Experience", needs: /personal|custom|tailor|suggest|recommend|explain|listen|understood|attention|preference|design/i, instruction: "Focus on how well the experience matched the customer's needs, strictly within what their selections or words show." },
  { id: "convenient", title: "Easy & Convenient", needs: /near|parking|location|delivery|home|online|timing|time|open|quick|fast|convenient|booking|appointment|wait/i, instruction: "Focus on convenience (timing, ease, access) strictly within what the customer's selections or words show." },
];

/** Angles that fit what the customer actually gave us (and the owner's allowed list, if any). */
export function eligibleAngles(opts: { hasStaff: boolean; facts: string; allowed?: string[] }): ReviewAngle[] {
  const allowed = opts.allowed?.length ? REVIEW_ANGLES.filter((a) => opts.allowed!.includes(a.id)) : REVIEW_ANGLES;
  const fits = (a: ReviewAngle) => (!a.needsStaff || opts.hasStaff) && (!a.needs || a.needs.test(opts.facts));
  const list = allowed.filter(fits);
  if (list.length) return list;
  return REVIEW_ANGLES.filter((a) => !a.needsStaff && !a.needs);
}

/** Word ranges for each of the 5 customer-selectable review lengths. */
export const LENGTH_WORD_RANGE: Record<ReviewLength, readonly [number, number]> = {
  very_short: [12, 22],
  short: [25, 45],
  medium: [55, 85],
  long: [110, 160],
  very_long: [175, 240],
};

export const LENGTH_PARAGRAPH_HINT: Record<ReviewLength, string> = {
  very_short: "always random paragraph breaks — never locked",
  short: "always random paragraph breaks — never locked",
  medium: "always random paragraph breaks — never locked",
  long: "always random paragraph breaks — never locked",
  very_long: "always random paragraph breaks — never locked",
};

export const LENGTH_INSTRUCTIONS: Record<ReviewLength, string> = {
  very_short: `Very short: ${LENGTH_WORD_RANGE.very_short[0]}-${LENGTH_WORD_RANGE.very_short[1]} words total. One quick, natural verdict with the key detail — do not pad or repeat. Never lock paragraph count; keep it cohesive with zero chopped one-line fragments.`,
  short: `Short: ${LENGTH_WORD_RANGE.short[0]}-${LENGTH_WORD_RANGE.short[1]} words total. Stop once the main point is made — do not pad or repeat. Never lock paragraph count; keep it cohesive with zero chopped one-line fragments.`,
  medium: `Medium: ${LENGTH_WORD_RANGE.medium[0]}-${LENGTH_WORD_RANGE.medium[1]} words total (aiming near 65-75 words). Never lock paragraph count; keep prose cohesive and readable without splitting every sentence into tiny separate paragraphs.`,
  long: `Long: ${LENGTH_WORD_RANGE.long[0]}-${LENGTH_WORD_RANGE.long[1]} words total. Do NOT stop under 110 words. Never lock paragraph count; keep paragraphs full and connected rather than tiny one-sentence breaks.`,
  very_long: `Very long: ${LENGTH_WORD_RANGE.very_long[0]}-${LENGTH_WORD_RANGE.very_long[1]} words total. Develop opening, concrete details, and closing takeaway naturally — without inventing facts, and do NOT stop under 175 words. Never lock paragraph count; keep paragraphs full and connected rather than tiny one-sentence breaks.`,
};

export const TONE_INSTRUCTIONS: Record<ReviewTone, string> = {
  natural: "Everyday spoken voice — write like a real customer posting on Google Maps. Use plain contractions where natural ('I'm', 'it's', 'didn't'), direct observations, and zero stiff corporate phrasing.",
  friendly: "Warm, genuine, and upbeat — like telling a friend about an experience you liked. Relaxed and approachable, never loud or salesy.",
  professional: "Clear, composed, and matter-of-fact. Emphasize consistency, clarity, communication, and execution in crisp sentences with zero fluff or slang.",
  simple: "Very easy, plain everyday words and short sentences (8-14 words each). Effortless to read in seconds; avoid formal or complex vocabulary.",
  detailed: "Specific and thorough — walk clearly through what happened using ONLY the selected items, ticked points, and customer's words. Every sentence carries a concrete observation.",
  short_impactful: "Punchy, crisp, and memorable. Sharp sentences with strong verbs and zero filler words — while still obeying the requested length range.",
  emotional: "Heartfelt, sincere, and grounded — honest appreciation or feeling tied directly to the experience, never theatrical or exaggerated.",
  formal: "Courteous, polished, and respectful. Complete formal sentences without contractions or slang — suited for clinics, legal, finance, or corporate clients.",
};

const BANNED_FILLER = [
  "great transparency",
  "without any unnecessary delays",
  "remarkably smooth",
  "saved the day",
  "dependable",
  "reliable",
  "hassle-free",
  "stress-free",
  "peace of mind",
  "reliable option for anyone looking for",
  "seamless experience",
  "this special occasion",
  "five stars",
  "a++ service",
];

export type SelectedServiceGroup = {
  /** Parent service / menu section name (background context for grouping). */
  service: string;
  /** Specific sub-services / sub-menu items the customer selected under this service (empty if none picked). */
  items: string[];
  serviceType?: string;
  serviceCategory?: string;
};

export type PromptInput = {
  businessName: string;
  location: string;
  businessType: string;
  customBusinessType?: string;
  industryCategory?: string;
  industryLabel?: string;
  operatingStructures?: string[];
  isGenderSpecific: boolean;
  /** Only set when the customer chose it; never inferred. */
  reviewerGender: Gender;
  /** Only set when the owner enabled "Myself / Someone else" and the customer chose it. */
  reviewFor?: { mode: "self" | "someone"; relation?: string } | null;
  rating: number;
  serviceName: string;
  /** The specific item to name when a single item was picked. */
  mainItem?: string;
  combinedServices: string;
  /** Structured parent service → picked sub-services/items so the writer explains each experience separately. */
  selectedGroups?: SelectedServiceGroup[];
  serviceType: string;
  serviceCategory: string;
  /** Only the staff member the customer confirmed helped them (primary / legacy single-staff field). */
  staff: StaffMember | null;
  /** All confirmed staff members when the customer selects 1–6 people (e.g. Salesman + Valet Parking). */
  staffMembers?: StaffMember[];
  /** Optional customer-typed note per staff member (key = exact staff name). Quoted as facts only. */
  staffNotes?: Record<string, string>;
  experience: string;
  language: string;
  tone: ReviewTone;
  length: ReviewLength;
  /** Labels of experience checklist options the customer ticked. */
  checklist?: string[];
  /** Answers given to owner-configured Journey questions (context only, never dumped as Q&A). */
  journeyAnswers?: { question: string; answer: string }[];
  /** Owner's style notes; lower priority than every rule below. */
  customInstructions?: string;
  /** Angle ids the owner allows (empty = all). */
  allowedAngles?: string[];
  /** Where the customer says the experience happened, from the business's own locations; context only. */
  experienceLocation?: ExperienceLocation | null;
  diversity?: DiversityPlan;
  /** Short opening phrases (2–4 words) from recent drafts for this business to avoid repeating. */
  avoidOpenings?: string[];
  /** Short closing phrases (3–4 words) from recent drafts for this business to avoid repeating. */
  avoidClosings?: string[];
  /** Recurring 3-word phrases across recent drafts for this business to avoid repeating. */
  avoidPhrases?: string[];
  /** Repeated single descriptive words across recent drafts for this business to avoid echoing. */
  avoidWords?: string[];
  /** True when generated via One-Click Review without specific services/highlights/staff. */
  oneClick?: boolean;
  /** Customer-confirmed dishes/items from a post-order review link. */
  orderedItems?: string[];
  /** Verified order channel (dine_in / delivery / pickup / takeaway) for factual context. */
  orderMode?: string;
  /** Additional keywords confirmed by the customer (from owner design + custom tags). */
  orderKeywords?: string[];
  /** A previous draft for the same customer that the new one must not resemble. */
  avoidDraft?: string;
  random?: () => number;
};

/** Backwards-compatible helper exposing the computed delivery direction rule. */
export function serviceDirectionRule(
  p: Pick<PromptInput, "businessType" | "serviceName" | "combinedServices" | "experienceLocation">,
): string {
  return resolveReviewSkill(p).directionRule;
}

function isIndianLanguageStyle(language: string): boolean {
  return isIndianLanguage(language, { includeIndianEnglish: false });
}

function buildPerspectiveRule(p: PromptInput): string {
  const svcTag = classifyServiceGender({ name: p.serviceName });
  const observational =
    p.isGenderSpecific &&
    ((p.reviewerGender === "Male" && svcTag === "female") ||
      (p.reviewerGender === "Female" && svcTag === "male"));

  const bookedForRule =
    " If the customer's words mention booking or getting the service for someone else (for example: my fiancée, my fiancé, my wife, my husband, my partner, my mother/mom, my father/dad, my sister, my brother, my daughter, my son, my friend, or my parents), keep ONE unified reviewer perspective talking about the exact service done for that person (e.g. 'my fiancée's bridal makeup turned out great'). Never split the reviewer and that person into separate disconnected viewpoints, never drop the service to talk only about the event (e.g. do NOT write 'my fiancée wedding turned good'), and never invent a relationship the customer did not mention.";

  if (observational && p.reviewerGender === "Male") {
    return "Write from a male's point of view observing a service typically for women (e.g. 'my wife' or 'my fiancée' only if supported by the customer's words). Do not use 'my husband'." + bookedForRule;
  }
  if (observational && p.reviewerGender === "Female") {
    return "Write from a female's point of view observing a service typically for men (e.g. 'my husband' or 'my fiancé' only if supported by the customer's words). Do not use 'my wife'." + bookedForRule;
  }
  if (p.reviewerGender === "Male") {
    return "Write from a male's point of view. Use 'my wife' or 'my fiancée' only if the customer mentioned them; do not invent family members or use 'my husband'." + bookedForRule;
  }
  if (p.reviewerGender === "Female") {
    return "Write from a female's point of view. Use 'my husband' or 'my fiancé' only if the customer mentioned them; do not invent family members or use 'my wife'." + bookedForRule;
  }
  return "Keep gender neutral. Do not assume or reveal the reviewer's gender and do not mention a spouse or family members unless the customer did. You do NOT need to open with 'I', 'My', 'We', or 'Our'." + bookedForRule;
}

export function buildReviewPrompt(p: PromptInput): string {
  const random = p.random ?? Math.random;
  const checklist = p.checklist ?? [];
  const skill = resolveReviewSkill({
    businessType: p.businessType,
    serviceName: p.serviceName,
    combinedServices: p.combinedServices,
    experience: p.experience,
    checklistCount: checklist.length,
    ...(p.customBusinessType ? { customBusinessType: p.customBusinessType } : {}),
    ...(p.industryCategory ? { industryCategory: p.industryCategory } : {}),
    ...(p.industryLabel ? { industryLabel: p.industryLabel } : {}),
    ...(p.operatingStructures?.length ? { operatingStructures: p.operatingStructures } : {}),
    ...(p.experienceLocation !== undefined ? { experienceLocation: p.experienceLocation } : {}),
  });
  const confirmedList: StaffMember[] =
    p.staffMembers && p.staffMembers.length > 0
      ? p.staffMembers
      : p.staff
        ? [p.staff]
        : [];
  const journeyAnswers = (p.journeyAnswers ?? []).filter((a) => a.question.trim() && a.answer.trim());
  const facts = [
    p.combinedServices,
    p.experience,
    ...checklist,
    ...Object.values(p.staffNotes ?? {}),
    ...journeyAnswers.map((a) => `${a.question} ${a.answer}`),
  ].join(" ");
  const angles = eligibleAngles({ hasStaff: confirmedList.length > 0, facts, allowed: p.allowedAngles ?? [] });
  const angle = angles[Math.floor(random() * angles.length) % angles.length]!;
  const isMultiService =
    (p.selectedGroups?.reduce((n, g) => n + (g.items.length || 1), 0) ?? 0) > 1 ||
    (/\band\b|,/i.test(p.combinedServices) &&
      p.combinedServices.trim() !== "" &&
      p.combinedServices.trim() !== p.serviceName.trim());
  const hasIssue =
    p.rating <= 3 ||
    /\b(late|delay|slow|wait|issue|problem|cold|dirty|rude|missing|broken|wrong|fix|resolved|concern|unhappy)\b/i.test(
      `${p.experience} ${checklist.join(" ")} ${Object.values(p.staffNotes ?? {}).join(" ")} ${journeyAnswers.map((a) => a.answer).join(" ")}`,
    );
  const plan =
    p.diversity ??
    pickDiversity(random, undefined, {
      hasStaff: confirmedList.length > 0,
      isMultiService,
      hasIssue,
    });
  const spotlightAspects = checklist.length > 1 ? pickDynamicAspects(checklist, random) : [];
  const length = LENGTH_INSTRUCTIONS[p.length];
  const isIndianStyle = isIndianLanguageStyle(p.language);
  const langHonorific = honorificFor(p.language);
  const clusiveExample = clusivityPromptNote(p.language);
  const indicBlock = indicNaturalnessBlock(p.language);

  const staffNoteFor = (name: string): string => {
    const target = name.trim().toLowerCase();
    for (const [k, v] of Object.entries(p.staffNotes ?? {})) {
      if (k.trim().toLowerCase() === target) return v.replace(/"""/g, "'''").trim();
    }
    return "";
  };

  let praise = "Do NOT mention any staff member by name. You may speak about the service or team in general.";
  let pronouns = "Do not name or describe any individual staff member.";
  let ownerNote = "";
  if (confirmedList.length === 1) {
    const m = confirmedList[0]!;
    const title = respectfulTitle(m);
    const display = `${title} ${m.name}`.trim();
    const note = staffNoteFor(m.name);
    const roleLabel = m.role.trim() ? ` (${m.role.trim()})` : "";
    praise = isIndianStyle
      ? `The customer confirmed '${m.name}'${roleLabel} served them. Praise ${m.name} naturally for their actual role using ONE honorific only — either "${display}" OR "${m.name} ${langHonorific}" (appropriate to the language), NEVER stack two honorifics together like "Mr. ${m.name} ${langHonorific}".${note ? ` Customer's note about ${m.name}: """${note}""".` : ""} Do not invent other names or actions.`
      : `The customer confirmed '${m.name}'${roleLabel} served them. Praise ${m.name} naturally as "${display}" or "${m.name}" for their actual role.${note ? ` Customer's note about ${m.name}: """${note}""".` : ""} Do not invent other names or actions.`;
    const g = m.gender.toLowerCase();
    const pr = g === "male" ? "he/him" : g === "female" ? "she/her" : "";
    pronouns = pr
      ? `The staff member '${m.name}' is ${m.gender}. MUST use correct pronouns (${pr}).`
      : `Use '${m.name}' or respectful neutral/plural forms without guessing gender.`;
    if (m.role.toLowerCase() === "owner") {
      ownerNote =
        p.reviewerGender === "Female" && g === "female"
          ? `Mention that the owner, ${m.name}, personally helped. Focus on her helpfulness without inventing extra gestures.`
          : `Mention that the owner, ${m.name}, personally helped, without inventing offers, advice, or extra gestures not stated by the customer.`;
    }
  } else if (confirmedList.length > 1) {
    const lines = confirmedList.map((m) => {
      const title = respectfulTitle(m);
      const display = `${title} ${m.name}`.trim();
      const g = m.gender.toLowerCase();
      const pr = g === "male" ? "he/him" : g === "female" ? "she/her" : "neutral/name only";
      const roleLabel = m.role.trim() || "Team member";
      const note = staffNoteFor(m.name);
      return `  • ${display} — Role: "${roleLabel}" — Pronouns: ${pr}${note ? ` — Customer's experience with ${m.name}: """${note}"""` : ""}`;
    });
    const sampleDisplay = `${respectfulTitle(confirmedList[0]!)} ${confirmedList[0]!.name}`.trim();
    praise = isIndianStyle
      ? `The customer confirmed ALL ${confirmedList.length} people below helped them. Mention EVERY person naturally in the context of their OWN real role (never swap or blend two people's duties — e.g. credit a salesperson for guidance/service and a valet attendant for parking/vehicle handover). For each name, use ONE honorific only (e.g. "${sampleDisplay}" OR "${confirmedList[0]!.name} ${langHonorific}" — NEVER double honorifics like "Mr. X ${langHonorific}"):\n${lines.join("\n")}\nDescribe each person's contribution naturally from the customer's notes and their real role only — zero invented gestures or extra names.`
      : `The customer confirmed ALL ${confirmedList.length} people below helped them. Mention EVERY person naturally in the context of their OWN real role (never swap or blend two people's duties — e.g. credit a salesperson for guidance/service and a valet attendant for parking/vehicle handover):\n${lines.join("\n")}\nDescribe each person's contribution naturally from the customer's notes and their real role only — zero invented gestures or extra names.`;
    pronouns = "Keep each person's name, role, and pronouns strictly separate (never assign one person's pronoun or action to another).";
    const ownerMember = confirmedList.find((m) => m.role.toLowerCase() === "owner");
    if (ownerMember) {
      ownerNote = `Mention that ${ownerMember.name} (Owner) personally helped, without inventing offers, advice, or extra gestures.`;
    }
  }

  const savedLocationLine =
    p.experienceLocation && "other" in p.experienceLocation
      ? `**Location:** not confirmed to be the business's saved location (do NOT mention it unless the customer explicitly typed it)`
      : `**Location:** ${p.location ? `"${p.location}" (the business's saved location; protected proper noun, mention only if natural)` : "not on record (do not invent one)"}`;

  const hasMultipleSelections =
    (p.selectedGroups?.reduce((n, g) => n + (g.items.length || 1), 0) ?? 0) > 1 ||
    (/\band\b|,/i.test(p.combinedServices) &&
      p.combinedServices.trim() !== "" &&
      p.combinedServices.trim() !== (p.mainItem || p.serviceName || "").trim());

  const shuffledGroups =
    p.selectedGroups && p.selectedGroups.length > 0
      ? shuffleItems(
          p.selectedGroups.map((g) => ({
            ...g,
            items: g.items.length > 1 ? shuffleItems(g.items, random) : g.items,
          })),
          random,
        )
      : [];

  const groupLines = shuffledGroups.map((g) => {
    const meta: string[] = [];
    if (g.serviceCategory === "Veg" || g.serviceCategory === "Non-Veg") meta.push(g.serviceCategory);
    if (p.serviceType === "mixed" && (g.serviceType === "one-time" || g.serviceType === "repeat")) meta.push(g.serviceType);
    const metaNote = meta.length ? ` [background: ${meta.join(", ")} — never print tags verbatim]` : "";
    return g.items.length
      ? `  • Context / Purpose / Occasion: "${g.service}"${metaNote} — sub-items/options to weave naturally into the experience: ${g.items.join(" · ")} (use "${g.service}" to understand *why* the customer chose them and name the occasion naturally — without putting a duplicate parent label directly beside a child item, and do NOT dump all sub-items in sentence 1)`
      : `  • ${g.service}${metaNote}`;
  });

  const serviceLines = groupLines.length
    ? [
        hasMultipleSelections
          ? `**Experiences to Cover Naturally (ONE combined order/booking — DO NOT list them all in the opening sentence; follow the randomized "Item blending style" below so some drafts merge them into one unified experience while others pair or highlight them):**\n${groupLines.join("\n")}`
          : `**Experience to Cover:**\n${groupLines.join("\n")}`,
      ]
    : hasMultipleSelections
      ? [
          `**Services / Items Selected (ONE combined order/booking — DO NOT dump them all in the opening sentence; follow the randomized "Item blending style" below to merge, pair, or weave them naturally):** "${p.combinedServices}"`,
        ]
      : [
          `**Main Service Received:** "${p.mainItem || p.serviceName || "not specified"}"`,
          `**Services Experienced (Combined):** "${p.combinedServices || "not specified"}"`,
        ];

  const context = [
    `**Business Name:** "${p.businessName || "Our Business"}"`,
    savedLocationLine,
    `**Star Rating:** ${p.rating} out of 5`,
    ...serviceLines,
    `**Service Type:** "${p.serviceType || "repeat"}"`,
    `**Who Went To Whom (STRICT):** ${skill.directionRule}`,
    `**Staff to Praise:** ${praise}`,
    `**Business Category (background only, never print this label):** "${getBusinessType(p.businessType).label}"${skill.specialization ? ` (${skill.specialization})` : ""}`,
    `**Service Category (background only, never print this label):** "${p.serviceCategory || "General"}"`,
    `**Review Angle:** "${angle.title}" — ${angle.instruction}`,
    `**Gender-Specific Business:** "${p.isGenderSpecific ? "Yes" : "No"}"`,
  ];
  context.push(...locationPromptLines(p.experienceLocation));
  context.push(`**${geoContextPromptRule(p.location, p.experienceLocation)}**`);
  if (p.reviewerGender) context.push(`**Reviewer Gender (chosen by customer):** "${p.reviewerGender}"`);
  if (p.reviewFor?.mode === "self") {
    context.push(`**Who Received the Service (chosen by customer):** The reviewer themselves — write in natural first-person ('I', 'my') as the person who visited or received the service.`);
  } else if (p.reviewFor?.mode === "someone") {
    const who = (p.reviewFor.relation ?? "").replace(/"/g, "'").trim();
    const whoLabel = who || "someone else";
    context.push(
      `**Who Received the Service (chosen by customer):** Someone else (${whoLabel}) — write ONE unified first-person reviewer perspective describing the service done for ${whoLabel} (e.g. 'I took ${who ? who.toLowerCase() : "them"} for…' or '${who ? `${who.toLowerCase()}'s` : "their"} visit…'). NEVER claim the reviewer personally received the service, keep pronouns and possessives strictly consistent, and never invent a relationship or detail not provided.`,
    );
  }
  if (checklist.length) context.push(`**Experiences the customer ticked:** "${checklist.join(", ")}"`);
  if (p.orderedItems && p.orderedItems.length > 0) {
    const cleanOrdered = p.orderedItems.map((x) => x.replace(/"/g, "'").trim()).filter(Boolean);
    if (cleanOrdered.length > 0) {
      context.push(
        `**Ordered Dishes / Items Confirmed by Customer (weave naturally using Item blending style; mention ONLY items listed here, never unmentioned dishes):** "${cleanOrdered.join(", ")}"`,
      );
    }
  }
  if (p.orderKeywords && p.orderKeywords.length > 0) {
    const cleanKws = p.orderKeywords.map((x) => x.replace(/"/g, "'").trim()).filter(Boolean);
    if (cleanKws.length > 0) {
      context.push(
        `**Additional Focus Keywords Chosen by Customer (express naturally as authentic observations without stiff keyword stuffing):** "${cleanKws.join(", ")}"`,
      );
    }
  }
  if (p.orderMode?.trim()) {
    const mode = p.orderMode.trim().toLowerCase();
    const isFood = p.businessType === "food_beverage";
    const modeNote =
      mode === "delivery"
        ? isFood
          ? "This was a delivery order (do NOT mention dining seating, tables, or restaurant ambience)."
          : "This was an online / delivery order (do NOT mention dining seating, tables, or in-person browsing)."
        : mode === "pickup" || mode === "takeaway"
          ? "This was a takeaway / pickup order (do NOT mention table seating)."
          : mode === "invoice"
            ? "This was a verified billed purchase / service invoice."
            : mode === "quotation"
              ? "This review covers services and deliverables from an agreed quotation."
              : mode === "multi_day_project"
                ? "This review covers a multi-day / multi-session project or event delivered by the team."
                : mode === "shoot"
                  ? "This review covers a scheduled event or shoot and its covered deliverables."
                  : mode === "dine_in"
                    ? isFood
                      ? "This was a dine-in order at the restaurant."
                      : "This was an in-store / counter order."
                    : "";
    if (modeNote) context.push(`**Order Channel (STRICT context):** ${modeNote}`);
  }
  if (journeyAnswers.length) {
    const qaLines = journeyAnswers
      .map((a) => `${a.question.replace(/"/g, "'")}: "${a.answer.replace(/"/g, "'")}"`)
      .join(" | ");
    context.push(`**Customer's Additional Answers (weave relevant details naturally, never write as Q&A):** ${qaLines}`);
  }
  const canonicalStaffName = new Map(
    confirmedList.map((m) => [m.name.trim().toLowerCase(), m.name.trim()]),
  );
  const staffNoteEntries = Object.entries(p.staffNotes ?? {})
    .map(([staffName, rawNote]) => {
      const trimmed = staffName.trim();
      const displayName = canonicalStaffName.get(trimmed.toLowerCase()) ?? trimmed;
      return [displayName, rawNote.replace(/"""/g, "'''").trim()] as const;
    })
    .filter(([staffName, cleanNote]) => Boolean(staffName && cleanNote));
  if (staffNoteEntries.length) {
    const noteLines = staffNoteEntries
      .map(([staffName, cleanNote]) => `  • About ${staffName}: "${cleanNote}"`)
      .join("\n");
    context.push(
      `**Specific Customer Notes About Staff (HIGHEST PRIORITY — MUST clearly reflect EVERY point below for that exact person in the chosen language; never skip or ignore what the customer wrote):**\n${noteLines}`,
    );
  }
  const experience = p.experience.trim();
  const isSparseOneClick =
    Boolean(p.oneClick) &&
    !p.serviceName.trim() &&
    !p.combinedServices.trim() &&
    checklist.length === 0 &&
    !(p.orderedItems && p.orderedItems.length > 0) &&
    !(p.orderKeywords && p.orderKeywords.length > 0) &&
    experience.length < 10 &&
    confirmedList.length === 0;
  if (isSparseOneClick) {
    context.push(
      "**ONE-CLICK GENERAL VISIT MODE (STRICT):** The customer chose a fast one-click review without picking specific services, highlights, or staff. Write a natural, honest overall-experience review matching ONLY the business name, optional location context, and star rating. Do NOT invent specific services, dishes, treatments, products, prices, dates, wait times, events, or staff names.",
    );
  }
  if (experience) context.push(`**Customer's Own Words (highest priority source):** "${experience.replace(/"/g, "'")}"`);

  let dietaryNote = "";
  if (p.serviceCategory === "Veg") {
    dietaryNote = "Dietary Accuracy (STRICT): Selected items are vegetarian (Veg). NEVER mention meat, chicken, mutton, fish, seafood, or egg, and never describe them as non-veg unless the customer's own words explicitly say so.";
  } else if (p.serviceCategory === "Non-Veg") {
    dietaryNote = "Dietary Accuracy (STRICT): Selected items are non-vegetarian (Non-Veg). NEVER call them vegetarian or pure-veg, and do NOT invent specific meats or dishes not chosen by the customer.";
  } else if (p.serviceCategory === "Veg & Non-Veg") {
    dietaryNote = "Dietary Accuracy (STRICT): Customer selected both Veg and Non-Veg items. Keep every item accurately aligned with its own category — never label a Veg item as Non-Veg or vice versa.";
  }
  if (dietaryNote) context.push(`**${dietaryNote}**`);

  let industry = INDUSTRY_INSTRUCTIONS[p.businessType] ?? DEFAULT_INDUSTRY_INSTRUCTION;
  if (p.isGenderSpecific) {
    if (p.reviewerGender === "Male" || p.reviewerGender === "Female") {
      industry += " Keep the focus on the exact service or option the customer chose (men's, women's, kids', or unisex as named — never mislabel a kids' or unisex service).";
    }
  }

  const voiceLine = isIndianStyle
    ? "Sound like a real local customer sharing an honest Google Maps review — natural conversational phrasing with zero forced slang or corporate buzzwords."
    : "Sound like a real customer sharing an honest Google Maps review — authentic everyday phrasing with zero forced slang or corporate buzzwords.";

  const sentimentLine =
    p.rating >= 4
      ? "Be genuinely positive without exaggeration."
      : "Be honest, polite, and constructive; mention what went well and what could improve based only on the customer's words, without exaggeration.";

  const banned = [...new Set([...OVERUSED_PHRASES, ...BANNED_FILLER])].map((x) => `"${x}"`).join(", ");

  return `You are a skilled customer review writer helping a real customer draft a ${p.rating}-star Google Maps review that they will read, edit, and post themselves. ${voiceLine} ${sentimentLine}

**Customer's choices (must all be followed exactly):** Language: ${p.language}. Tone: ${p.tone.replace(/_/g, " ")}. Length: ${length}

**Language, Script & Pronunciation (strict):** ${languageInstruction(p.language)}
**Tone & Voice:** ${TONE_INSTRUCTIONS[p.tone]}
${indicBlock}

**Business Writing Skill (tailored for this business):**
- Natural verbs for this business: ${skill.verbs}
- What real customers evaluate: ${skill.qualityLens}
- Mistakes to avoid: ${skill.avoidMistakes}
- Who to recommend to (for one-time closings, in the chosen language): ${skill.recommendStyle}
- Input depth strategy: ${skill.richnessHint}
- ${industry}
${ownerNote ? `- ${ownerNote}\n` : ""}
**Review Context:**
- ${context.join("\n- ")}

**UNIVERSAL NARRATIVE FLOW (strict — applies identically to English AND every other language):**
- **Beat 1 — Why they chose (Opening — follow the randomized Writing Plan, not a fixed formula):** Let the **Opening style** and **Sentence-1 shape** below dictate HOW sentence 1 begins (e.g. outcome-first, quality-first, timing/coordination-first, calm verdict, standout detail, conversational line, or mid-thought observation). Include the real **Context / Purpose / Occasion** naturally in sentence 1 OR sentence 2 — never force sentence 1 to repeat a canned "<Service> for/kosam/ke liye/ku... booked" pattern, never replace a known occasion with vague filler like "an important event" or "a special day", and do **NOT** dump or comma-list all selected sub-items in sentence 1.
- **Beat 2 — Weave the selected sub-services / sub-menu naturally (Body):** ${p.length === "very_short" ? "Because Very short is brief, blend the main experience tightly without creating a dry list." : "Cover EVERY chosen sub-service, item, dish, treatment, or package following the **Item blending style** in the Writing Plan below — sometimes merging multiple items into ONE unified combined experience sentence, sometimes pairing them, sometimes spotlighting one and merging the rest, and only sometimes giving each item its own short moment. NEVER chain 3 or more raw service names with commas in a single sentence (like 'A, B, C came out well, and D, E, F were also done well')."}
- **Beat 3 — People & takeaway (Closing):** Add confirmed staff appreciation naturally (if any) and MUST accurately reflect EVERY customer-written note about each selected person, then close according to repeat vs one-time in the exact chosen language.

**Writing Plan (randomized across 13 independent axes for unique, unmistakably human variety):**
- Writing approach: ${plan.approach.label} — ${plan.approach.instruction}
- Opening style: ${plan.opening}
- Sentence-1 shape: ${plan.starter}
- Why-they-chose frame: ${plan.reason}
- Aspect spotlight: ${plan.aspect}${spotlightAspects.length ? ` (prioritize these customer-ticked details in this draft: ${spotlightAspects.join(", ")})` : ""}
- Human register: ${plan.register}
- First-person voice: ${plan.voice.instruction}
- Structure: ${plan.structure}
- Item blending style: ${plan.blend}
- Paragraph layout: ${plan.paragraph}
- Transitions: ${plan.transition}
- Closing: ${plan.closing}
- Sentence rhythm & burstiness: ${plan.rhythm}

**CORE RULES (never break any):**
1. **Facts Only — Zero Invention:** Use ONLY facts from Review Context and the customer's own words. Never invent dishes, ingredients, products, prices, results, people, family members, referral stories (e.g. "a friend/relative told us"), emotional reassurance clichés (e.g. "giving courage / dhairyam isthu"), events, extra-time favors, or non-professional gestures (like carrying bags or offering rides). If facts are few, still hit the requested length using the quality lens and feeling — never shrink below the range or invent details.
2. **One Combined Experience — Never a Front-Loaded List or Rigid Formula:** Treat ALL selected services/items as ONE combined order, booking, purchase, or experience — NEVER say you chose them for just the first service and tack on the rest with "also" or "in addition", and NEVER dump every selected service into the first sentence. Follow the randomized **Item blending style** (merged combined sentences, natural pairs, spotlight+merged rest, outcome-first weave, or brief individual beats) so consecutive reviews NEVER follow the same item-by-item pattern. Only mention a specific occasion or person if the service name or customer's own words explicitly name it.
3. **Exact Timeline & Who Went To Whom:** Strictly obey "Who Went To Whom (STRICT)" and the Business Writing Skill verbs above. Never create a contradictory timeline (never say you "went here for a service you already booked").
4. **One-Time vs Repeat Closing:** For 'one-time' services, recommend the business to *other* people (${skill.recommendStyle}) in the **chosen language** (do not imply returning for the same one-time event, and avoid stiff filler like "this special occasion"). For 'repeat' services, a natural return line fits when appropriate. For 'mixed' selections (both one-time and repeat services together), recommend the business to others for the one-time service/event and only suggest returning for the repeat service(s) — never imply repeating a one-time event.
5. **Name Each Item Once, Specifically:** Use the parent service label to capture the real **purpose, occasion, or need** naturally (never vague filler when the occasion is clearly known from the service name). Never print a broad parent category label right beside a child item that already contains it. Afterwards refer to items naturally ("it", "they", "the items", "the services"). Never print background category labels.
6. **Perspective, Pronouns & No Repetitive Pronoun Openers:** ${buildPerspectiveRule(p)} Do **NOT** automatically begin sentence 1 with "I", "My", "We", "Our" (or their equivalents in the chosen language like "Nenu/Naa/Memu/Maa", "Main/Hum", "Naan/Naanga", "Naanu/Naavu", "Njaan/Njangal", "Ami/Amra", "Mi/Amhi", "Hu/Ame", "Assi", "Moi", "Mi experiencia/Yo", "Mon expérience/Je", "Meine Erfahrung/Ich", "Minha experiência/Eu", "La mia esperienza/Io", "Mijn ervaring/Ik", "Мой опыт/Я", "تجربتي/أنا", "Deneyimim/Ben", "Pengalaman saya/Saya", "Trải nghiệm của tôi/Tôi", "ประสบการณ์ของฉัน", "私は/私の", "저는/저희는", "我的/我", "Ang karanasan ko", "Uzoefu wangu") — prefer opening directly with the service, outcome, observation, or detail instead. Avoid tired default openers such as "My experience...", "My visit...", "My recent visit...", "My overall experience...", "Our experience...", "Our visit...", "Our recent visit...", "I had a great experience...", "I visited...", "I recently visited...", "I am very happy...", "I would like to...", and "I highly recommend...". When you *do* use first-person pronouns anywhere inside the draft, keep them consistent — either singular ("I/my") OR exclusive plural ("we/our", meaning your group without the stranger reading the review${clusiveExample}). ${pronouns} ${IDENTITY_GRAMMAR_RULES}
7. **Zero Clichés & Human Burstiness (No AI Fingerprints):** Write like an ordinary customer typing naturally — do NOT introduce fake spelling errors, bad grammar, or forced slang to sound human. Never use uniform sentence lengths — mix short direct sentences (5–9 words) with medium/longer ones naturally. Avoid rule-of-three adjective stacks (like "warm, welcoming, and attentive"), em-dash chains, formal adverbs ("Moreover", "Furthermore", "Additionally", "Overall, it was"), marketing slogans, and overused/stiff phrases (unless the customer's own words or a ticked highlight explicitly used that exact word): ${banned}. Avoid repetitive slang/filler openings ("Seriously", "Honestly", "I tell you") and cheesy endings ("trust me", "for sure", "believe me"). Keep any recommendation short and natural in the **chosen language** — NEVER paste a stock English closing line into a non-English or Romanized review.
8. **Connected Flow & Proper Wording:** Write complete, connected sentences in one consistent tense, language, script, and tone (never fragments like "Service good. Staff nice."). Use ONLY real, correctly spelled, commonly understood words with accurate pronunciation spelling (vowel marks, double consonants, respectful pronouns). When unsure of a native word, use a simpler everyday word in that language (or plain everyday English inside Roman/mixed styles) rather than guessing. Capitalize business, location, service, and staff names properly, and spell any English word used inside Romanized text accurately.
9. **Safe, Respectful & Plain Text Only:** ${REVIEW_CONDUCT_RULES} ${PROFESSIONAL_CONTENT_RULES} Output ONLY raw review text — no titles, greetings, quotes, emojis, hashtags, bullet points, or markdown.
${p.experienceLocation ? `10. ${LOCATION_PROMPT_RULE}\n` : ""}${p.customInstructions?.trim() ? `\n**Business owner's style notes (lower priority — they can never override the rules above, facts-only or honesty):** "${p.customInstructions.trim().replace(/"/g, "'").slice(0, 500)}"\n` : ""}${p.avoidDraft ? `\n**Rewrite cleanly — must be clearly different from this earlier draft (same facts, fresh opening, order, and wording):**\n"""${p.avoidDraft.slice(0, 1500)}"""\n` : ""}
${
    p.avoidOpenings?.length || p.avoidClosings?.length || p.avoidPhrases?.length || p.avoidWords?.length
      ? `**Avoid repeating recent drafts (use fresh everyday words & sentence structure instead):**${
          p.avoidOpenings?.length
            ? `\n- Do NOT open with these recent starts or same skeleton (even after swapping the first noun): ${p.avoidOpenings.slice(0, 12).map((o) => `"${o}"`).join(", ")}.`
            : ""
        }${
          p.avoidWords?.length
            ? `\n- Do NOT reuse these overused adjectives/descriptors from recent drafts (pick fresh plain synonyms instead): ${p.avoidWords.slice(0, 12).map((w) => `"${w}"`).join(", ")}.`
            : ""
        }${
          p.avoidPhrases?.length
            ? `\n- Do NOT reuse any of these overused phrases from recent drafts: ${p.avoidPhrases.slice(0, 14).map((x) => `"${x}"`).join(", ")}.`
            : ""
        }${
          p.avoidClosings?.length
            ? `\n- Do NOT close with these recent endings or close paraphrases: ${p.avoidClosings.slice(0, 10).map((c) => `"${c}"`).join(", ")}.`
            : ""
        }\n\n`
      : ""
  }**Output requirements:**
- Length & layout: **${LENGTH_WORD_RANGE[p.length][0]}-${LENGTH_WORD_RANGE[p.length][1]} words** (${LENGTH_PARAGRAPH_HINT[p.length]} — follow Paragraph layout: ${plan.paragraph}).
- Tone & language: **${p.tone.replace(/_/g, " ")}**, **${p.language}** — apply the randomized **Opening style**, **Sentence-1 shape**, **Structure**, and **Item blending style** identically in every language (never fall back to "<Service> kosam / ke liye / -ku / -ge ... book/order/buy" or "Service bahut achhi / chala bagundi" openers). Keep pronoun and verb endings 100% consistent whenever first-person pronouns are used, keep the opening distinct from recent drafts, zero full English sentences inside non-English/Romanized text, zero wrong-script letters.
- Accuracy & flow: logical timeline (who went to whom), no front-loaded list of all services, no 3+ comma-chained item dumps, cover every selected sub-service/item smoothly, zero invented facts, zero unknown/garbled/misspelled words.
- Return plain review prose ONLY — no headings, quotes, markdown, or introductory commentary. Begin your very first character with sentence 1 of the review.`;
}

/** Strip quotes, markdown, stray intros, and accidental spacing slips the model sometimes adds. */
export function cleanReviewText(text: string): string {
  let t = text.trim();
  t = t.replace(/^(?:final\s+(?:outputs?|check)[^:\n]*:?\s*)+/i, "");
  t = t.replace(/^(?:all\s+checks?\s+passed\.?\s*)/i, "");
  t = t.replace(/^(?:here('| i)s (a|the|your) (?:updated |final |5-star )?review:?|(?:updated |final )?review(?:\s+text)?:|draft(?:\s+text)?:|output:)\s*/i, "");
  t = t.replace(/\*+/g, "");
  t = t.replace(/^["“'”]+|["“'”]+$/g, "");
  // Add a space after a comma glued between letters (e.g. "chesanu,asalu" -> "chesanu, asalu").
  t = t.replace(/([\p{L}\p{M}]),([\p{L}\p{M}])/gu, "$1, $2");
  // Drop redundant English title stacked before an Indian honorific (e.g. "Mr. <Name> garu" -> "<Name> garu").
  t = t.replace(/\b(?:Mr|Mrs|Ms|Shri|Smt)\.?\s+([^\s,.;:!?]+)\s+(garu|ji|sir|madam|mam)\b/gi, "$1 $2");
  return t.trim();
}
