// Review & reply humanization and diversity engine: maximizes natural structural, lexical,
// rhythmic (burstiness), opening, transition, register, and closing variety across billions of
// unique combinations — while staying 100% grounded in facts and avoiding recently used openings,
// closings, and recurring phrases for the same business. Variation never invents facts.

export const OPENING_STYLES = [
  "Start with a plain-spoken statement of what you needed help with — do NOT list all selected items in sentence 1.",
  "Start with the overall feeling or result first, then tuck the chosen items naturally into the sentences that follow.",
  "Start with a crisp, honest first impression in your own words, saving item specifics for the body.",
  "Start with one ticked highlight or detail that mattered most to you, then cover the remaining chosen items.",
  "Start with the main practical priority (timing, clarity, comfort, quality, or ease), then describe how things went.",
  "Start directly with how well the team understood what you wanted — zero cliché lead-ins and no list dump.",
  "Start with a brief reflection on how things turned out compared to what you hoped for, grounded only in the selected facts.",
  "Start mid-thought like a real person jotting a quick note right after the experience.",
  "Start with a matter-of-fact remark about choosing them, letting the rest of the details flow naturally.",
  "Start with what stood out at the finish or delivery stage (only if supported by the selections), then step back into the details.",
  "Start with a short, grounded remark about the pace or organization before mentioning individual items.",
  "Start from the real-world need behind choosing this service (without inventing unstated events or people).",
  "Start with a direct, zero-fluff takeaway line (under 10 words), then unpack the chosen details naturally.",
  "Start by noting how easy it felt to get started and ask questions.",
  "Start with the one concrete thing you noticed right away about quality, care, or handling.",
  "Start as if answering a friend who asked 'how did it go?' — casual, plain, specific, zero marketing gloss.",
  "Start by describing how the overall plan or order came together as one piece, then name each item inside the body.",
  "Start with a grounded remark about consistency across what you picked, backed immediately by the chosen details.",
  "Start with how the booking, visit, or order kicked off (only facts supported by the selections).",
  "Start with a brief note on why keeping everything under one roof or team worked well for the chosen items.",
  "Start by pointing to the finished outcome or condition (only if supported) before filling in the context.",
  "Start with a quick remark on how attentive or well-prepared the team seemed right away.",
  "Start with the practical reason you wanted this done right the first time, then share what happened.",
  "Start with a simple everyday verdict in plain spoken words — like a neighbor sharing an honest tip.",
] as const;

export const REASON_FRAMES = [
  "Reason frame: you wanted consistent quality without confusion or last-minute surprises.",
  "Reason frame: you wanted clear communication and steady follow-through across every step.",
  "Reason frame: you wanted one well-coordinated team to handle everything together.",
  "Reason frame: timing and organized handling mattered a lot for this experience.",
  "Reason frame: you cared about genuine attention to detail rather than rushed work.",
  "Reason frame: you wanted an honest, easy-to-coordinate experience.",
  "Reason frame: you needed careful handling of every part of the order/booking/service.",
  "Reason frame: comfort, patience, and quick answers were your top priorities.",
  "Reason frame: you chose based on wanting even quality across every item selected.",
  "Reason frame: clarity and low fuss shaped why you went with them.",
  "Reason frame: you wanted practical results with no unnecessary back-and-forth.",
  "Reason frame: polite, respectful service mattered just as much as the final result.",
  "Reason frame: you valued predictable timing and clear expectations upfront.",
  "Reason frame: keeping the process unhurried and well-paced was important to you.",
  "Reason frame: you needed someone who actually listened to what you picked.",
  "Reason frame: neat execution and clean presentation were high on your list.",
  "Reason frame: you preferred honest guidance over flashy promises.",
  "Reason frame: getting the basics right at every point mattered most.",
  "Reason frame: you wanted to feel sure nothing important would be overlooked.",
  "Reason frame: you were looking for practical value and careful workmanship.",
] as const;

export const ASPECT_EMPHASIS = [
  "Spotlight clarity & communication alongside the selected items.",
  "Spotlight timing, pacing & sticking to commitments alongside the selected items.",
  "Spotlight care, patience & neat execution alongside the selected items.",
  "Spotlight finish, consistency & quality of the final result.",
  "Spotlight ease of coordination and how organized everything felt.",
  "Spotlight honesty, direct communication & respect throughout.",
  "Spotlight thoughtful attention to small details across the items.",
  "Spotlight overall comfort and practical usefulness of the outcome.",
  "Spotlight responsiveness when questions or small adjustments came up (only if supported).",
  "Spotlight how unhurried and well-managed the whole experience felt.",
  "Spotlight accuracy — getting exactly what was selected without mix-ups.",
  "Spotlight cleanliness, orderliness, or tidy presentation (where relevant to the category).",
  "Spotlight consistency across all selected items, not just one.",
  "Spotlight clear flow from initial choice through completion.",
  "Spotlight steady coordination and teamwork behind the scenes.",
  "Spotlight genuine professionalism — doing the work properly without hype.",
] as const;

export const VOICE_PERSPECTIVES = [
  { id: "singular", instruction: "When you refer to yourself inside the review, use singular first-person ('I / my') consistently — do NOT automatically start sentence 1 with 'I' or 'My'." },
  { id: "plural", instruction: "When you refer to your group inside the review, use exclusive plural ('we / our' — meaning your group/family, NEVER inclusive 'we' for personal actions the reader did not join) consistently — do NOT automatically start sentence 1 with 'We' or 'Our'." },
  { id: "impersonal_direct", instruction: "Write primarily observation-first (focusing directly on the service, outcome, quality, and confirmed people) — avoid starting sentences with 'I', 'My', 'We', or 'Our', using first-person sparingly only if genuinely natural." },
] as const;
export type VoicePerspective = (typeof VOICE_PERSPECTIVES)[number];

export const STRUCTURES = [
  "Narrative flow: why you chose → cover all chosen items using the Item blending style below → confirmed staff note (if any) → short closing.",
  "Narrative flow: overall impression & reason → blend the chosen items naturally into the experience → practical takeaway → closing.",
  "Narrative flow: the practical need (ease, timing, clarity) → weave the selected items into one connected story → brief closing.",
  "Narrative flow: why you picked them → lead with the overall result, tucking the chosen items naturally inside → closing.",
  "Narrative flow: start with what mattered most → combine related items together in natural lines → wrap up clearly.",
  "Narrative flow: brief outcome first → show how the chosen combination worked as a whole → close with who it suits.",
  "Narrative flow: punchy one-line verdict → cover the selected items in shuffled order following the blending style → plain closing.",
  "Narrative flow: start with the quality that noticed first → tie the whole set of selected items back to it → end right after the last useful detail.",
  "Narrative flow: group related chosen items naturally across one or two thoughts → add confirmed staff note (if any) → honest wrap-up.",
  "Narrative flow: easy setup → chronological flow through the combined experience → brief grounded recommendation.",
  "Narrative flow: quick personal observation → describe the combined impression across all chosen items → sincere thank-you.",
  "Narrative flow: expectation vs reality (grounded in facts only) → weave the selected items together naturally → practical one-line finish.",
] as const;

export const ITEM_BLEND_STYLES = [
  "Merged combined experience: talk about all chosen items together as ONE unified experience in 1–2 smooth, connected sentences — do NOT give every sub-service/item its own separate sentence.",
  "Natural pairing: weave two chosen items together inside one shared thought, and fold any remaining item(s) organically into the neighboring sentence.",
  "Outcome-first weave: describe how the combined experience felt first, then tuck the chosen item names casually inside the sentence (never a dry comma-list at the start).",
  "Spotlight + merged rest: give ONE item a quick concrete mention, then merge all remaining chosen items smoothly into one combined sentence about the overall quality.",
  "Shared-quality thread: connect all chosen items through one common quality they shared (e.g. timing, freshness, finish, clarity, or care) inside one or two natural lines.",
  "Conversational blend: mention the items casually the way a real customer talks to a friend — some grouped together, never one rigid sentence per item.",
  "Brief individual beats: give each chosen item its own concise moment while keeping sentences connected and varied in length (zero repetitive 'X was good. Y was good.' pattern).",
  "Balanced mix: combine closely related items into one flowing line and mention one key detail in its own crisp short line for natural variety.",
] as const;

export const CLOSING_STYLES = [
  "Close by suggesting who would find this business useful, based on the services experienced.",
  "Close with a plain, sincere thank-you to the team (no names unless a staff member was confirmed).",
  "Close with a short, natural line about coming back (only for repeat services) or recommending it (for one-time services).",
  "Close with a practical takeaway grounded in what you experienced (timing, ease, clarity), without inventing facts.",
  "Close with a grounded one-line summary in your own voice, without exaggeration.",
  "Close by highlighting the single lasting impression left by the experience.",
  "Close with a simple vote of confidence suited to the chosen tone and language.",
  "Close naturally right after the final concrete detail — no tacked-on slogan or generic praise line.",
  "Close with a brief 5–9 word grounded verdict — crisp and human, not polished marketing copy.",
  "Close by naming the main type of customer who would appreciate the same care (in the exact chosen language).",
  "Close warmly with appreciation for how well everything wrapped up.",
  "Close by mentioning you'd gladly point friends or family looking for this exact service their way (never invent specific family members).",
  "Close with a matter-of-fact note that it matched what you needed.",
  "Close on the people/team aspect (general team unless a specific staff member was confirmed) in one direct sentence.",
  "Close by summarizing the balance of quality and ease without using cliché praise words.",
  "Close with a warm, unforced everyday remark in the exact chosen language — zero stock English closing tags.",
  "Close with a straightforward one-liner stating you're glad you went with them.",
  "Close by noting you wouldn't hesitate to share their name if someone asks for this service.",
  "Close by focusing on the practical result you walked away with — no extra adjectives.",
  "Close briefly with what made the experience easy to appreciate.",
] as const;

export const RHYTHMS = [
  "Mix one longer flowing sentence with shorter direct ones (high natural burstiness).",
  "Keep sentences crisp, clear, and naturally paced — vary length noticeably between consecutive sentences.",
  "Use a relaxed, conversational rhythm with natural everyday pauses instead of textbook symmetry.",
  "Alternate medium descriptive lines with brief 5–9 word observations.",
  "Use steady, natural spoken phrasing that reads aloud effortlessly — shorten clauses where a real person would breathe.",
  "Keep clauses simple and varied — never start consecutive sentences with the same word or grammatical pattern.",
  "Open with a tight short sentence, widen into two fuller detail sentences, then land on a brief grounded line.",
  "Use natural contractions in English (e.g., it's, didn't, they're, wasn't) where they sound authentic — never robotic stiff expansions.",
  "Avoid uniform 15-word AI sentence cadence; pair at least one short punchy line with one slightly longer reflective line.",
  "Write like real mobile-typed feedback: clear, natural, unforced word order, zero stiff essay structure.",
  "Let each sentence carry a single clear thought instead of cramming three adjectives and two clauses into every line.",
  "Favor concrete verbs and plain nouns over stacked adverbs and fluffy modifiers.",
] as const;

export const TRANSITION_STYLES = [
  "Link sentences directly by topic/meaning — avoid textbook transition words like 'Additionally', 'Moreover', 'Furthermore', or 'In addition'.",
  "Move between items with simple everyday connectors (like 'for', 'with', 'when it came to', 'and the' — or natural spoken equivalents in the chosen language).",
  "Jump cleanly to the next item with zero filler bridge words — real reviewers rarely use formal essay transitions.",
  "Use brief natural time or order cues ('first', 'next', 'after that', 'later' — or everyday equivalents) only where the sequence actually happened.",
  "Anchor each new sentence directly on the next item's name or its practical outcome instead of repeating generic bridges.",
  "Echo a natural detail word from the previous thought to glide into the next item smoothly.",
  "Pair short follow-on remarks naturally instead of repeating the same lead-in twice in one review.",
  "Avoid opening two sentences with 'Also', 'Another thing', 'Plus', 'Taruvatha', or 'Final ga' in the same draft.",
  "Keep transitions light and conversational — never sound like a structured report or bullet list in prose.",
  "Shift focus naturally from how things were handled to how each item turned out, letting context carry the connection.",
] as const;

export const REGISTER_FLAVORS = [
  "Plain-spoken everyday voice — simple words a neighbor would actually say aloud.",
  "Grounded and genuine — honest appreciation with zero hype or superlatives.",
  "Warm and neighborly — approachable without getting overly sweet or dramatic.",
  "Direct and practical — focused on what worked cleanly and usefully.",
  "Genuinely pleased — satisfied without sounding over-the-top or scripted.",
  "Conversational voice — steady, thoughtful, easy to read.",
  "Quick phone-note voice — genuine, economical, straight to the point.",
  "Observant and concrete — leans on real tangible impressions from the selected items.",
  "Casual everyday phrasing — relaxed grammar flow matching the chosen language and tone.",
  "Measured and polite — respectful, balanced, unmistakably human.",
  "Upbeat and crisp — positive everyday tone without advertising slogans.",
  "Candid and matter-of-fact — shares what went well in plain real-world words.",
] as const;

export const STARTER_PATTERNS = [
  "Start sentence 1 directly with the item, service, or outcome itself — no introductory pronoun.",
  "Start sentence 1 with the real need, event, or purpose behind choosing this business.",
  "Start sentence 1 with a short, plain quality observation tied to the chosen service.",
  "Start sentence 1 with the business's name or team action naturally (without marketing tone).",
  "Start sentence 1 with a time, pacing, or coordination detail grounded in the selection.",
  "Start sentence 1 with a factual conversational remark — zero 'My experience', 'My visit', 'Our visit', or 'I recently' opener.",
  "Start sentence 1 with a crisp 4–7 word honest verdict (no 'I' / 'We' lead-in).",
  "Start sentence 1 with what stood out most before naming the business or remaining items.",
  "Start sentence 1 with a concrete noun or phrase from the selected parent service.",
  "Start sentence 1 right in the middle of the experience — no introductory filler phrase at all.",
] as const;

export const PARAGRAPH_STYLES = [
  "Natural cohesive flow — keep related sentences grouped inside full, readable paragraphs (never chopped into tiny one-sentence lines), and never lock to a fixed paragraph count.",
  "Smooth connected prose — keep connected thoughts together instead of starting a new paragraph after every sentence; zero fixed count.",
  "Balanced reading flow — make every paragraph substantial and pleasant to read on a phone without scattering tiny fragments; never force a fixed paragraph count.",
  "Organic Google Maps style — write natural connected prose and only break a paragraph when a genuinely separate part of the story starts; never follow a preset paragraph count.",
  "Cohesive everyday pacing — group sentences naturally into readable blocks without creating 3-4 tiny paragraphs on short or medium reviews; never lock to a fixed paragraph count.",
] as const;

export const REPLY_PARAGRAPH_STYLES = [
  "Natural cohesive flow — keep related sentences together with zero tiny one-line scatter, and never lock to a fixed paragraph count.",
  "Free-flowing response layout — group thoughts cleanly into readable prose with zero fixed count tied to length.",
  "Balanced reply spacing — break paragraphs only where genuinely helpful instead of forcing a fixed paragraph count.",
] as const;

export const REPLY_OPENINGS = [
  "Open directly on the specific point, dish, service, or detail the customer mentioned — skip 'Thank you for your valuable feedback' or 'Thank you for sharing'.",
  "Open by acknowledging the exact outcome or experience they highlighted, without a generic thank-you lead-in.",
  "Open with a concise, genuine reaction to the main takeaway in their review.",
  "Open by mirroring the calm, human tone of the review directly — no canned greeting.",
  "Open directly on what the customer noticed most (e.g. timing, care, finish, or a concern) in a plain, grounded sentence.",
  "Open with a respectful, understated remark tied to their exact rating and situation (skip 'We are delighted to hear this').",
  "Open by addressing the reviewer respectfully (name only if given) and moving straight to their specific comment.",
  "Open directly on the verified staff member's contribution or the specific service mentioned — zero boilerplate intro.",
  "Open calmly by confirming the team noted their specific feedback (positive, neutral, or negative).",
  "Open plainly in under 10 words addressing the heart of their comment before expanding naturally.",
  "Open by acknowledging the occasion/purpose they shared (without inventing extra details).",
  "Open with a direct, empathetic acknowledgment (for concerns) or quiet recognition (for praise) — never start every reply with 'Thank you'.",
] as const;

/** Matches tired default reply opening clichés across English & worldwide languages. */
export const REPETITIVE_REPLY_OPENING_CLICHE_RE =
  /^\s*(?:thank\s+you\s+(?:so\s+much\s+)?for\s+(?:your\s+(?:valuable|kind|wonderful|honest)\s+feedback|sharing\s+your\s+(?:experience|feedback|review)|taking\s+the\s+time)|we\s+are\s+(?:so\s+)?delighted\s+to\s+hear|we\s+(?:truly\s+|greatly\s+)?appreciate\s+your\s+(?:support|kind\s+words|feedback)|we\s+sincerely\s+apologi[sz]e\s+for\s+any\s+inconvenience|gracias\s+por\s+(?:su|tu)\s+(?:valioso\s+)?comentario|merci\s+pour\s+votre\s+(?:précieux\s+)?avis|vielen\s+dank\s+für\s+ihr\s+(?:wertvolles\s+)?feedback|obrigad[oa]\s+pelo\s+seu\s+(?:feedback|comentário)|terima\s+kasih\s+atas\s+(?:ulasan|masukan)\s+anda|спасибо\s+за\s+ваш\s+(?:ценный\s+)?отзыв|شكراً\s+(?:لك|لكم)?\s*(?:على|ل)(?:تقييمك|تقييمكم|مشاركتك)|ご投稿ありがとう|소중한\s*리뷰\s*감사|感谢您的(?:宝贵)?评价)/i;

export function hasRepetitiveReplyOpeningCliche(text: string): boolean {
  return REPETITIVE_REPLY_OPENING_CLICHE_RE.test(text);
}

export const REPLY_CLOSINGS = [
  "Close warmly looking forward to serving them again (or wishing them well for a one-time event).",
  "Close with a brief, sincere sign-off inviting private follow-up if they ever need help.",
  "Close simply and naturally right after addressing their comment — no robotic template line.",
  "Close with calm appreciation on behalf of the team.",
  "Close with a crisp one-line wish suited to their experience — no forced slogan.",
  "Close by letting them know the team is always glad to help whenever they need us again.",
  "Close quietly and respectfully with zero corporate filler.",
  "Close by thanking them once more for trusting the team (skip if you already thanked them in sentence 1).",
  "Close with a warm, grounded remark matching the review's exact language and register.",
  "Close naturally right on the human takeaway — skip generic lines like 'your satisfaction is our priority'.",
] as const;

/** Classic LLM giveaway words and copy-pasted review clichés to avoid by default. */
export const OVERUSED_PHRASES = [
  "I had an amazing experience",
  "I had a great experience",
  "My overall experience",
  "My recent visit",
  "My experience",
  "My visit",
  "Our recent visit",
  "Our experience",
  "Our visit",
  "I recently visited",
  "I visited",
  "I am very happy",
  "I would like to",
  "I highly recommend",
  "Highly recommended",
  "Excellent service",
  "The staff were very friendly",
  "Overall, a great experience",
  "exceeded my expectations",
  "top-notch",
  "hidden gem",
  "look no further",
  "A++",
  "delve",
  "dependable",
  "dependability",
  "dependably",
  "reliable",
  "reliability",
  "hassle-free",
  "stress-free",
  "peace of mind",
  "smooth sailing",
  "went smoothly",
  "straightforward",
  "standout",
  "a breeze",
  "rest assured",
  "go-to place",
  "go-to spot",
  "can't go wrong",
  "every single time",
  "nothing short of",
  "worth the visit",
  "definitely recommend",
  "would definitely",
  "above par",
  "seamless",
  "seamlessly",
  "tapestry",
  "testament",
  "elevate",
  "elevated",
  "game-changer",
  "truly remarkable",
  "unforgettable experience",
  "went above and beyond",
  "above and beyond",
  "from start to finish",
  "cannot recommend enough",
  "can't recommend enough",
  "second to none",
  "impeccable",
  "every single detail",
  "a cut above",
  "hands down",
  "worth every penny",
  "made all the difference",
  "couldn't be happier",
  "left a lasting impression",
  "refreshing change",
  "in conclusion",
  "furthermore",
  "moreover",
  "additionally",
  "at the end of the day",
  "it is worth noting",
  "needless to say",
  "your satisfaction is our priority",
  "thank you so much for your kind words",
  "chala natural ga",
  "chala baga cover chesaru",
  "tappakunda recommend chestanu",
  "tappakunda suggest chestamu",
  "similar events plan chese",
  "chala manchi decision",
  "bahut achhi service thi",
  "zaroor recommend karenge",
  "kandippa recommend pannuven",
  "khandita recommend maadtini",
  "theerchayayum recommend cheyyum",
  "nischoy recommend korbo",
  "nakki recommend karel",
  "jarur recommend karish",
];

export type WritingApproach = {
  id: string;
  label: string;
  instruction: string;
  needsStaff?: boolean;
  needsMulti?: boolean;
  needsIssue?: boolean;
};

/** 15 distinct, natural writing approaches — dynamically filtered to fit the customer's actual facts. */
export const WRITING_APPROACHES: readonly WritingApproach[] = [
  { id: "conversational", label: "Natural conversational", instruction: "Write like a relaxed everyday person chatting naturally — warm, plain, unscripted." },
  { id: "detailed_personal", label: "Detailed observation", instruction: "Share a grounded walkthrough touching the concrete details the customer selected, without forcing a pronoun opener or fluff." },
  { id: "short_direct", label: "Short & direct", instruction: "Keep every sentence crisp, clear, and straight to the point — zero filler intros or extra buildup." },
  { id: "service_focused", label: "Service-focused", instruction: "Center the review on how smoothly and attentively the service itself was handled." },
  { id: "outcome_focused", label: "Outcome-focused", instruction: "Lead with how the final result turned out, then briefly tie back to what was chosen." },
  { id: "product_quality", label: "Product-quality", instruction: "Keep the lens tight on the quality, finish, freshness, or durability of what was received." },
  { id: "staff_interaction", label: "Staff-interaction", needsStaff: true, instruction: "Anchor the review on how clearly and respectfully the confirmed team member(s) helped in their real role." },
  { id: "storytelling", label: "Storytelling", instruction: "Tell the experience as a brief, natural mini-story from initial need to final takeaway (zero invented events)." },
  { id: "professional_balanced", label: "Professional & balanced", instruction: "Use calm, composed, objective phrasing — credible and measured rather than overly enthusiastic." },
  { id: "casual_everyday", label: "Casual everyday", instruction: "Use simple spoken words and relaxed sentence rhythm, like typing a quick honest note on a phone." },
  { id: "observation_based", label: "Observation-based", instruction: "Focus on specific factual observations from the selected items and ticked attributes rather than general adjectives." },
  { id: "problem_resolution", label: "Problem & resolution", needsIssue: true, instruction: "State the customer's actual concern plainly and describe how the team handled it (only facts provided — never invent resolutions)." },
  { id: "multi_service", label: "Multi-service", needsMulti: true, instruction: "Highlight how the combination of chosen services/items worked together smoothly as one cohesive experience." },
  { id: "comparison_free_rec", label: "Comparison-free recommendation", instruction: "Offer a calm, genuine recommendation grounded purely in this experience — never compare against unnamed competitors." },
  { id: "spontaneous", label: "Spontaneous expression", instruction: "Sound completely off-the-cuff and genuine — short natural flow, zero rehearsed brochure phrasing." },
] as const;

export type ApproachEligibility = {
  hasStaff?: boolean;
  isMultiService?: boolean;
  hasIssue?: boolean;
};

export function eligibleWritingApproaches(ctx: ApproachEligibility): WritingApproach[] {
  return WRITING_APPROACHES.filter(
    (a) =>
      (!a.needsStaff || ctx.hasStaff) &&
      (!a.needsMulti || ctx.isMultiService) &&
      (!a.needsIssue || ctx.hasIssue),
  );
}

/**
 * Dynamically selects a fresh spotlight subset/order of the customer's actual ticked aspects
 * (never inventing details) so repeated generations emphasize different true observations.
 */
export function pickDynamicAspects(
  available: readonly string[],
  random: () => number = Math.random,
  previous?: readonly string[],
  maxSpotlight = 3,
): string[] {
  const clean = [...new Set(available.map((x) => x.trim()).filter(Boolean))];
  if (clean.length <= 1) return clean;
  const prevSet = new Set((previous ?? []).map((x) => x.toLowerCase()));
  const fresh = clean.filter((x) => !prevSet.has(x.toLowerCase()));
  const rest = clean.filter((x) => prevSet.has(x.toLowerCase()));
  // Prioritize previously unhighlighted aspects first, then shuffle cleanly within each group.
  const ordered = [...shuffleItems(fresh, random), ...shuffleItems(rest, random)];
  const count = Math.min(ordered.length, Math.max(2, Math.min(maxSpotlight, Math.ceil(clean.length * 0.75))));
  return ordered.slice(0, count);
}

export type DiversityPlan = {
  approach: WritingApproach;
  opening: string;
  reason: string;
  aspect: string;
  voice: VoicePerspective;
  structure: string;
  blend: string;
  paragraph: string;
  closing: string;
  rhythm: string;
  transition: string;
  register: string;
  starter: string;
};

export type ReplyDiversityPlan = {
  opening: string;
  closing: string;
  rhythm: string;
  transition: string;
  paragraph: string;
};

function pick<T>(list: readonly T[], random: () => number, avoid?: T): T {
  const pool = avoid !== undefined && list.length > 1 ? list.filter((x) => x !== avoid) : list;
  return pool[Math.floor(random() * pool.length) % pool.length]!;
}

/** A fresh randomized plan across 13 independent axes; pass previous to force every axis to change. */
export function pickDiversity(
  random: () => number = Math.random,
  previous?: DiversityPlan,
  ctx?: ApproachEligibility,
): DiversityPlan {
  const approaches = eligibleWritingApproaches(ctx ?? {});
  const approachPool =
    previous?.approach && approaches.length > 1
      ? approaches.filter((a) => a.id !== previous.approach.id)
      : approaches;
  return {
    approach: pick(approachPool, random),
    opening: pick(OPENING_STYLES, random, previous?.opening as (typeof OPENING_STYLES)[number] | undefined),
    reason: pick(REASON_FRAMES, random, previous?.reason as (typeof REASON_FRAMES)[number] | undefined),
    aspect: pick(ASPECT_EMPHASIS, random, previous?.aspect as (typeof ASPECT_EMPHASIS)[number] | undefined),
    voice: pick(VOICE_PERSPECTIVES, random, previous?.voice),
    structure: pick(STRUCTURES, random, previous?.structure as (typeof STRUCTURES)[number] | undefined),
    blend: pick(ITEM_BLEND_STYLES, random, previous?.blend as (typeof ITEM_BLEND_STYLES)[number] | undefined),
    paragraph: pick(PARAGRAPH_STYLES, random, previous?.paragraph as (typeof PARAGRAPH_STYLES)[number] | undefined),
    closing: pick(CLOSING_STYLES, random, previous?.closing as (typeof CLOSING_STYLES)[number] | undefined),
    rhythm: pick(RHYTHMS, random, previous?.rhythm as (typeof RHYTHMS)[number] | undefined),
    transition: pick(TRANSITION_STYLES, random, previous?.transition as (typeof TRANSITION_STYLES)[number] | undefined),
    register: pick(REGISTER_FLAVORS, random, previous?.register as (typeof REGISTER_FLAVORS)[number] | undefined),
    starter: pick(STARTER_PATTERNS, random, previous?.starter as (typeof STARTER_PATTERNS)[number] | undefined),
  };
}

/** Randomized opening/closing/rhythm/transition/paragraph plan for business replies so replies never sound copy-pasted. */
export function pickReplyDiversity(
  random: () => number = Math.random,
  previous?: ReplyDiversityPlan,
): ReplyDiversityPlan {
  return {
    opening: pick(REPLY_OPENINGS, random, previous?.opening as (typeof REPLY_OPENINGS)[number] | undefined),
    closing: pick(REPLY_CLOSINGS, random, previous?.closing as (typeof REPLY_CLOSINGS)[number] | undefined),
    rhythm: pick(RHYTHMS, random, previous?.rhythm as (typeof RHYTHMS)[number] | undefined),
    transition: pick(TRANSITION_STYLES, random, previous?.transition as (typeof TRANSITION_STYLES)[number] | undefined),
    paragraph: pick(REPLY_PARAGRAPH_STYLES, random, previous?.paragraph as (typeof REPLY_PARAGRAPH_STYLES)[number] | undefined),
  };
}

/** Pure Fisher-Yates shuffle so multiple sub-services/items are introduced in fresh natural orders. */
export function shuffleItems<T>(items: readonly T[], random: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1)) % (i + 1);
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * Extracts unique, sanitized 2–4 word openings from recent drafts/replies (server-side only,
 * zero PII) so the prompt explicitly forbids repeating the same starting words or sounds.
 */
export function extractOpeningPhrases(texts: readonly string[], max = 10): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of texts) {
    const clean = raw
      .replace(/[\r\n\t]+/g, " ")
      .replace(/["“”'`]+/g, "")
      .trim();
    if (!clean) continue;
    const words = clean.split(/\s+/).filter(Boolean).slice(0, 4);
    if (!words.length) continue;
    const phrase = words.join(" ").replace(/[,.;:!?]+$/g, "").slice(0, 60).trim();
    const key = words.slice(0, 3).join(" ").replace(/[,.;:!?]+$/g, "").toLowerCase();
    if (!phrase || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(phrase);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Extracts unique, sanitized final 3–5 word closing phrases from recent drafts/replies so
 * consecutive outputs never end with the same repetitive stock line.
 */
export function extractClosingPhrases(texts: readonly string[], max = 8): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of texts) {
    const clean = raw
      .replace(/[\r\n\t]+/g, " ")
      .replace(/["“”'`]+/g, "")
      .replace(/[.!?]+$/g, "")
      .trim();
    if (!clean) continue;
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length < 4) continue;
    const tail = words.slice(-4);
    const phrase = tail.join(" ").replace(/^[,.;:!?]+/g, "").slice(0, 60).trim();
    const key = tail.slice(-3).join(" ").toLowerCase();
    if (!phrase || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(phrase);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Finds 3–4 word phrases that appeared in 2+ recent drafts for the same business (zero PII)
 * so recurring AI tics get explicitly banned before the next draft is even generated.
 */
export function extractRecurringPhrases(texts: readonly string[], max = 14): string[] {
  const counts = new Map<string, number>();
  const display = new Map<string, string>();
  const STOP = new Set([
    "the", "and", "for", "with", "that", "this", "from", "was", "were", "have", "had", "they", "their",
    "kuda", "kooda", "ga", "ni", "lo", "tho", "ki", "ke", "ka", "ko", "hai", "tha", "thi", "aur",
    "oda", "alli", "il", "aayi", "er", "cha", "nu", "da", "di", "te", "aru", "ee", "aa", "yeh",
  ]);
  for (const raw of texts) {
    const clean = raw.normalize("NFC").replace(/[\r\n\t]+/g, " ").replace(/["“”'`.,;:!?()[\]{}]+/g, " ").trim();
    const words = clean.split(/\s+/).filter(Boolean);
    const seenInDoc = new Set<string>();
    for (let i = 0; i + 3 <= words.length; i++) {
      const slice = words.slice(i, i + 3);
      if (slice.every((w) => STOP.has(w.toLowerCase()) || w.length < 3)) continue;
      const key = slice.join(" ").toLowerCase();
      if (seenInDoc.has(key)) continue;
      seenInDoc.add(key);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (!display.has(key)) display.set(key, slice.join(" "));
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, max)
    .map(([key]) => display.get(key) ?? key);
}

/**
 * Finds repeated descriptive words (length >= 5) appearing across 2+ recent drafts for the
 * same business (zero PII), excluding stop words and business/service/staff fact tokens,
 * so single-word AI tics like "Dependable", "Reliable", or "Smoothly" get banned automatically.
 */
export function extractOverusedWords(
  texts: readonly string[],
  max = 12,
  ignoreWords: readonly string[] = [],
): string[] {
  const STOP_WORDS = new Set([
    "about", "after", "again", "along", "always", "among", "another", "around", "because", "before",
    "being", "better", "between", "could", "every", "everything", "first", "found", "great", "happy",
    "having", "liked", "loved", "might", "never", "other", "people", "place", "pretty", "quite",
    "really", "right", "service", "services", "should", "since", "small", "someone", "something",
    "staff", "still", "thank", "thanks", "their", "there", "these", "thing", "things", "think",
    "those", "though", "three", "through", "today", "totally", "truly", "under", "until", "using",
    "visit", "visited", "wanted", "where", "which", "while", "whole", "without", "worked", "would",
    "chala", "bagundi", "chesaru", "kooda", "kosam", "chesamu", "bahut", "achha", "achhi", "romba",
    "nalla", "tumba", "valare", "khub", "good", "team", "time", "very", "well", "made", "gave",
  ]);
  const ignore = new Set<string>(STOP_WORDS);
  for (const raw of ignoreWords) {
    const clean = raw.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ");
    for (const token of clean.split(/\s+/)) {
      if (token.length >= 3) ignore.add(token);
    }
  }
  const counts = new Map<string, number>();
  const display = new Map<string, string>();
  for (const raw of texts) {
    const clean = raw.normalize("NFC").replace(/[^\p{L}\p{M}\s]/gu, " ");
    const seen = new Set<string>();
    for (const word of clean.split(/\s+/)) {
      const lower = word.toLowerCase();
      if (lower.length < 5 || ignore.has(lower) || seen.has(lower)) continue;
      seen.add(lower);
      counts.set(lower, (counts.get(lower) ?? 0) + 1);
      if (!display.has(lower)) display.set(lower, lower);
    }
  }
  return [...counts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, max)
    .map(([key]) => display.get(key) ?? key);
}

/** Similarity limits (trigram scores 0–1) above which a new draft is rewritten once. */
export const SIMILARITY_LIMITS = { text: 0.5, opening: 0.7 };

export function isTooSimilar(s: { textSim: number; openingSim: number }): boolean {
  return s.textSim >= SIMILARITY_LIMITS.text || s.openingSim >= SIMILARITY_LIMITS.opening;
}

export type UniquenessReport = {
  /** True when the candidate draft is sufficiently distinct across all checked signals. */
  unique: boolean;
  /** 0–100 composite uniqueness score (100 = completely fresh). */
  uniquenessScore: number;
  textSim: number;
  openingSim: number;
  closingSim: number;
  structureSim: number;
  reasons: string[];
};

function sentenceSignature(text: string): number[] {
  return text
    .split(/(?<=[.!?।])\s+/)
    .map((s) => s.trim().split(/\s+/).filter(Boolean).length)
    .filter((n) => n > 0);
}

function compareStructure(a: string, b: string): number {
  const sa = sentenceSignature(a);
  const sb = sentenceSignature(b);
  if (!sa.length || !sb.length) return 0;
  if (sa.length !== sb.length) return Math.max(0, 1 - Math.abs(sa.length - sb.length) / Math.max(sa.length, sb.length)) * 0.5;
  const maxLen = Math.max(sa.length, sb.length);
  let close = 0;
  for (let i = 0; i < maxLen; i++) {
    const diff = Math.abs((sa[i] ?? 0) - (sb[i] ?? 0));
    if (diff <= 3) close++;
  }
  return close / maxLen;
}

/**
 * Deterministic multi-signal uniqueness check comparing a candidate draft against recent drafts
 * for the same business and language: lexical/trigram overlap, opening, closing, and sentence
 * cadence/structure. Zero AI calls.
 */
/** Matches tired default first-person opening clichés across English, Indic & worldwide starts. */
export const REPETITIVE_OPENING_CLICHE_RE =
  /^\s*(?:(?:my\s+(?:recent\s+|overall\s+)?(?:visit|experience)|our\s+(?:recent\s+|overall\s+)?(?:visit|experience)|i\s+(?:had\s+a\s+(?:great|good|wonderful|amazing|nice)\s+experience|(?:recently\s+)?visited|am\s+very\s+happy|would\s+like\s+to|highly\s+recommend)|we\s+(?:recently\s+)?visited|overall\s*,?\s+(?:it\s+was\s+|a\s+)?(?:great|good|nice|wonderful))\b|(?:mi\s+experiencia|mon\s+expérience|meine\s+erfahrung|minha\s+experiência|la\s+mia\s+esperienza|mijn\s+ervaring|мой\s+опыт|تجربتي|deneyimim|pengalaman\s+saya|trải\s+nghiệm\s+của\s+tôi|ang\s+karanasan\s+ko|uzoefu\s+wangu)\b|ประสบการณ์ของฉัน|私の体験|私の経験|제\s*경험|我的体验|我的经验)/iu;

const BARE_PRONOUN_START_RE =
  /^\s*(?:(?:i|my|we|our|nenu|naa|memu|maa|main|hum|naan|naanga|njaan|njangal|yo|je|ich|eu|io|ik|ben|saya|kami|tôi|mimi|sisi)\b|(?:я|мы|أنا|نحن|저는|저희는|私は|私たちは|我的|我))/iu;

const INDIC_OPENING_CLICHE_RE =
  /^\s*(?:(?:service|food|staff|product|treatment|room|stay|class|repair|experience)\s+(?:chala\s+bagundi|bahut\s+(?:achhi|achha|bhal|vadiya|bhala)|romba\s+nalla|tumba\s+chennagittu|valare\s+nannayirunnu|khub\s+(?:bhalo|chhaan|saras)|khup\s+chhaan)|(?:[a-z]+\s+){1,3}(?:kosam|ke\s+liye|kaga|sathi|mate|jonno)\s+(?:ee\s+team|humne|maine|memu|naanga|naavu|amhi|ame|amra)\b)/i;

export function hasRepetitiveOpeningCliche(text: string): boolean {
  return REPETITIVE_OPENING_CLICHE_RE.test(text) || INDIC_OPENING_CLICHE_RE.test(text);
}

export function startsWithPronoun(text: string): boolean {
  return BARE_PRONOUN_START_RE.test(text);
}

export function evaluateDraftUniqueness(candidate: string, recentDrafts: readonly string[]): UniquenessReport {
  const cleanCandidate = candidate.trim();
  if (!cleanCandidate || !recentDrafts.length) {
    const reasons = hasRepetitiveOpeningCliche(cleanCandidate) ? ["pronoun_opening_cliche"] : [];
    return {
      unique: reasons.length === 0,
      uniquenessScore: reasons.length ? 85 : 100,
      textSim: 0,
      openingSim: 0,
      closingSim: 0,
      structureSim: 0,
      reasons,
    };
  }

  const candWords = cleanCandidate.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
  const candOpen = candWords.slice(0, 4).join(" ");
  const candClose = candWords.slice(-4).join(" ");

  let textSim = 0;
  let openingSim = 0;
  let closingSim = 0;
  let structureSim = 0;
  let recentPronounOpenings = 0;

  for (const prev of recentDrafts) {
    const p = prev.trim();
    if (!p) continue;
    const prevWords = p.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean);
    const prevOpen = prevWords.slice(0, 4).join(" ");
    const prevClose = prevWords.slice(-4).join(" ");

    if (startsWithPronoun(p)) recentPronounOpenings++;
    textSim = Math.max(textSim, shingleSimilarity(cleanCandidate, p, 3));
    openingSim = Math.max(openingSim, candOpen && prevOpen ? shingleSimilarity(candOpen, prevOpen, 1) : 0);
    closingSim = Math.max(closingSim, candClose && prevClose ? shingleSimilarity(candClose, prevClose, 1) : 0);
    structureSim = Math.max(structureSim, compareStructure(cleanCandidate, p));
  }

  const reasons: string[] = [];
  if (hasRepetitiveOpeningCliche(cleanCandidate)) reasons.push("pronoun_opening_cliche");
  if (startsWithPronoun(cleanCandidate) && recentPronounOpenings >= 2) reasons.push("repeated_pronoun_opening");
  if (textSim >= SIMILARITY_LIMITS.text) reasons.push("high_text_similarity");
  if (openingSim >= SIMILARITY_LIMITS.opening) reasons.push("similar_opening");
  if (closingSim >= 0.75) reasons.push("similar_closing");
  if (structureSim >= 0.85 && textSim >= 0.25) reasons.push("similar_structure");

  const weightedSim = textSim * 0.45 + openingSim * 0.2 + closingSim * 0.15 + structureSim * 0.2;
  const penalty = reasons.includes("pronoun_opening_cliche") ? 15 : 0;
  const uniquenessScore = Math.max(0, Math.min(100, Math.round((1 - weightedSim) * 100) - penalty));

  return {
    unique: reasons.length === 0,
    uniquenessScore,
    textSim: Math.round(textSim * 1000) / 1000,
    openingSim: Math.round(openingSim * 1000) / 1000,
    closingSim: Math.round(closingSim * 1000) / 1000,
    structureSim: Math.round(structureSim * 1000) / 1000,
    reasons,
  };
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
