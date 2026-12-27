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
  { id: "full_analysis", label: "Full attribute analysis", scope: "record", group: "insights" },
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

export type RecordAnalysisItem = { label: string; value: string };

export type RecipientAnalysis = {
  kind: "person" | "business" | "person_at_business";
  label: string;
  greetingHint: string;
};

export type RecordAnalysisPayload = {
  recipient: RecipientAnalysis;
  items: RecordAnalysisItem[];
};

const BUSINESS_NAME_RE =
  /\b(salon|saloon|spa|parlour|parlor|beauty|clinic|dental|hospital|diagnostic|diagnostics|lab|labs|pharmacy|pharma|medical|hotel|resort|lodge|inn|cafe|café|coffee|restaurant|bistro|bakery|kitchen|catering|foods|sweets|dhaba|studio|photo|photography|events|weddings|decor|mart|supermarket|store|stores|shop|boutique|garments|textiles|jewellers|jewellery|motors|auto|garage|service|services|enterprises|enterprise|traders|trading|industries|solutions|technologies|tech|digital|agency|media|consulting|consultancy|associates|builders|constructions|realty|properties|travels|tours|school|college|academy|institute|coaching|classes|tuition|gym|fitness|yoga|club|centre|center|hub|point|plaza|mall|emporium|pvt\.?|ltd\.?|llp|inc\.?|corp\.?|co\.?)\b/i;

/** Detects whether a CRM record name represents a person, a business name, or both (person + company). */
export function detectRecipientKind(name: string, company?: string | null): RecipientAnalysis {
  const cleanName = (name ?? "").trim();
  const cleanCompany = (company ?? "").trim();
  const hasDistinctCompany =
    Boolean(cleanCompany) && cleanCompany.toLowerCase() !== cleanName.toLowerCase();

  if (hasDistinctCompany) {
    return {
      kind: "person_at_business",
      label: `Person at business (${cleanCompany})`,
      greetingHint: cleanName
        ? `Greet "${cleanName}" warmly and naturally reference "${cleanCompany}".`
        : `Greet the "${cleanCompany}" team warmly.`,
    };
  }

  const labelSource = cleanName || cleanCompany;
  if (labelSource && BUSINESS_NAME_RE.test(labelSource)) {
    return {
      kind: "business",
      label: "Business name",
      greetingHint: `This looks like a business name ("${labelSource}"). Greet them as "Hi ${labelSource} team" — NEVER split it into a person's first name.`,
    };
  }

  return {
    kind: "person",
    label: "Customer / lead name",
    greetingHint: cleanName
      ? `Address "${cleanName}" politely and respectfully (never assume gender unless stated).`
      : "Use a polite, general greeting.",
  };
}

/** Safely extracts up to maxEntries non-empty key/value pairs from JSONB answers/custom attributes. */
export function flattenRecordJson(raw: unknown, maxEntries = 20): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= maxEntries) break;
    const key = k.trim().slice(0, 60);
    if (!key || v === null || v === undefined) continue;
    let val = "";
    if (typeof v === "string") val = v.trim();
    else if (typeof v === "number" || typeof v === "boolean") val = String(v);
    else if (Array.isArray(v)) {
      val = v
        .map((x) => (typeof x === "string" || typeof x === "number" || typeof x === "boolean" ? String(x).trim() : ""))
        .filter(Boolean)
        .join(", ");
    } else if (typeof v === "object") {
      try {
        val = JSON.stringify(v);
      } catch {
        continue;
      }
    }
    if (!val || val === "{}" || val === "[]") continue;
    out[key] = val.slice(0, 200);
    count += 1;
  }
  return out;
}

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
  actor?: {
    name: string;
    role: string;
    isOwner: boolean;
  };
  kind: "lead" | "customer";
  name: string;
  company?: string;
  customerCode?: string;
  category?: string;
  address?: string;
  tags?: string[];
  stage?: string;
  source?: string;
  campaign?: string;
  landingPageTitle?: string;
  branchName?: string;
  assignedStaff?: { name: string; title?: string };
  value?: number;
  currency: string;
  interest?: string;
  message?: string;
  notes?: string;
  lostReason?: string;
  status?: string;
  consent?: string;
  hasConsent?: boolean;
  preferredContact?: string;
  preferredTime?: string;
  contactChannels?: string[];
  expectedClose?: string | null;
  createdAt?: string | null;
  stageChangedAt?: string | null;
  wonAt?: string | null;
  leadScore?: number;
  scoreBand?: "hot" | "warm" | "cold";
  daysInStage?: number;
  ageDays?: number;
  overdueFollowUps?: number;
  openFollowUps?: number;
  lastActivityAt?: string | null;
  visitsSummary?: string;
  feedbackSummary?: string;
  formAnswers?: Record<string, string>;
  customAttributes?: Record<string, string>;
  linkedLeadsSummary?: string[];
  linkedCustomerSummary?: string;
  style?: CrmDraftStyle;
  focusNote?: string;
  activities: { when: string; kind: string; summary: string; outcome: string; due?: string | null; done?: boolean }[];
  quotations: { number: string; total: number; status: string; title: string }[];
};

/** Builds a deterministic, factual summary of all attributes analysed for display in the AI panel. */
export function buildRecordAnalysis(f: RecordFacts): RecordAnalysisPayload {
  const recipient = detectRecipientKind(f.name, f.company);
  const items: RecordAnalysisItem[] = [];

  items.push({
    label: "Recipient",
    value: [f.name || "Unnamed", f.company && f.company.toLowerCase() !== f.name.toLowerCase() ? f.company : "", recipient.label]
      .filter(Boolean)
      .join(" · "),
  });
  if (f.customerCode) items.push({ label: "Customer code", value: f.customerCode });
  if (f.actor?.name) {
    items.push({
      label: "Current CRM user",
      value: `${f.actor.name}${f.actor.role ? ` (${f.actor.role})` : ""}`,
    });
  }
  if (f.stage) {
    const scorePart =
      typeof f.leadScore === "number"
        ? ` · ${f.scoreBand ? f.scoreBand.toUpperCase() : "Score"} ${f.leadScore}/100`
        : "";
    const stayPart = typeof f.daysInStage === "number" ? ` · ${f.daysInStage}d in stage` : "";
    items.push({ label: "Pipeline stage", value: `${f.stage}${scorePart}${stayPart}` });
  }
  if (f.status) items.push({ label: "Customer status", value: f.status });
  if (f.category) items.push({ label: "Category", value: f.category });
  if (f.interest) items.push({ label: "Interest", value: f.interest });
  if (f.value && f.value > 0) {
    items.push({
      label: "Deal value",
      value: `${f.value} ${f.currency}${f.expectedClose ? ` · close ${f.expectedClose}` : ""}`,
    });
  }
  if (f.source || f.campaign || f.landingPageTitle) {
    items.push({
      label: "Acquisition",
      value: [
        f.source,
        f.campaign ? `campaign: ${f.campaign}` : "",
        f.landingPageTitle ? `page: ${f.landingPageTitle}` : "",
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  if (f.assignedStaff?.name || f.branchName) {
    items.push({
      label: "Owner / branch",
      value: [
        f.assignedStaff?.name
          ? `${f.assignedStaff.name}${f.assignedStaff.title ? ` (${f.assignedStaff.title})` : ""}`
          : "Unassigned",
        f.branchName ? f.branchName : "",
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  const channelPref = [
    f.consent || (f.hasConsent ? "Consent recorded" : "No consent recorded"),
    f.preferredContact ? `prefers ${f.preferredContact}` : "",
    f.preferredTime ? `time: ${f.preferredTime}` : "",
    f.contactChannels?.length ? `on file: ${f.contactChannels.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  items.push({ label: "Consent & contact", value: channelPref });

  if (f.address) items.push({ label: "Location / address", value: f.address });
  if (f.tags?.length) items.push({ label: "Tags", value: f.tags.join(", ") });
  if (f.lostReason) items.push({ label: "Lost reason", value: f.lostReason });
  if (f.linkedCustomerSummary) items.push({ label: "Linked customer", value: f.linkedCustomerSummary });
  if (f.linkedLeadsSummary?.length) items.push({ label: "Linked leads", value: `${f.linkedLeadsSummary.length} lead(s)` });
  if (f.visitsSummary) items.push({ label: "Visits", value: f.visitsSummary });
  if (f.feedbackSummary) items.push({ label: "Feedback", value: f.feedbackSummary });
  if (f.quotations.length) items.push({ label: "Quotations", value: `${f.quotations.length} quote(s)` });
  if (
    typeof f.ageDays === "number" ||
    typeof f.overdueFollowUps === "number" ||
    typeof f.openFollowUps === "number" ||
    f.lastActivityAt
  ) {
    const bits = [
      typeof f.ageDays === "number" ? `age ${f.ageDays}d` : "",
      f.activities.length ? `${f.activities.length} activities` : "0 activities",
      f.overdueFollowUps ? `${f.overdueFollowUps} overdue` : "",
      f.openFollowUps ? `${f.openFollowUps} open follow-up(s)` : "",
      f.lastActivityAt ? `last ${f.lastActivityAt.slice(0, 10)}` : "",
    ].filter(Boolean);
    items.push({ label: "History & timing", value: bits.join(" · ") });
  }
  const ansCount = f.formAnswers ? Object.keys(f.formAnswers).length : 0;
  const custCount = f.customAttributes ? Object.keys(f.customAttributes).length : 0;
  if (ansCount > 0 || custCount > 0) {
    const preview = [
      ...Object.entries(f.formAnswers ?? {}),
      ...Object.entries(f.customAttributes ?? {}),
    ]
      .slice(0, 4)
      .map(([k, v]) => `${k}: ${v}`)
      .join(" · ");
    items.push({ label: `Extra fields (${ansCount + custCount})`, value: preview });
  }

  return { recipient, items };
}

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
  const recipient = detectRecipientKind(f.name, f.company);

  const ansEntries = Object.entries(f.formAnswers ?? {});
  const customEntries = Object.entries(f.customAttributes ?? {});

  const facts = [
    // Current CRM user / sender
    f.actor?.name
      ? `Current CRM user preparing this (sender): """${quote(f.actor.name, 120)}""" (${f.actor.isOwner ? "Business owner" : f.actor.role || "Team member"})`
      : "",
    // Business offering
    `Our business: ${f.business.name} (${f.business.category}${f.business.location ? `, ${f.business.location}` : ""})`,
    f.business.description ? `About our business: """${quote(f.business.description, 1000)}"""` : "",
    f.business.services.length ? `Services / features offered: """${quote(f.business.services.slice(0, 40).join(", "))}"""` : "",
    f.business.phone ? `Our business phone: """${quote(f.business.phone, 40)}"""` : "",
    f.business.email ? `Our business email: """${quote(f.business.email, 120)}"""` : "",
    // Recipient identity (person vs business name + all attributes)
    `${f.kind === "lead" ? "Lead" : "Customer"} record name: """${quote(f.name)}"""`,
    `Recipient classification: ${recipient.label}. ${recipient.greetingHint}`,
    f.company ? `Company / business name: """${quote(f.company, 200)}"""` : "",
    f.customerCode ? `Customer code: """${quote(f.customerCode, 60)}"""` : "",
    f.category ? `Recipient industry / category: """${quote(f.category, 120)}"""` : "",
    f.address ? `Recipient location / address: """${quote(f.address, 300)}"""` : "",
    f.tags?.length ? `Tags: """${quote(f.tags.join(", "), 400)}"""` : "",
    // CRM pipeline state & timing
    f.stage ? `Current pipeline stage: ${f.stage}` : "",
    typeof f.leadScore === "number" ? `Computed lead score: ${f.leadScore}/100 (${f.scoreBand ?? "unknown"})` : "",
    typeof f.daysInStage === "number" ? `Days in current stage: ${f.daysInStage}` : "",
    typeof f.ageDays === "number" ? `Record age in CRM: ${f.ageDays} days` : "",
    f.createdAt ? `Added to CRM: ${f.createdAt.slice(0, 10)}` : "",
    f.stageChangedAt ? `Stage last changed: ${f.stageChangedAt.slice(0, 10)}` : "",
    f.wonAt ? `Marked won on: ${f.wonAt.slice(0, 10)}` : "",
    f.lostReason ? `Lost reason: """${quote(f.lostReason, 200)}"""` : "",
    f.status ? `Customer status: ${f.status}` : "",
    f.source ? `Source: ${f.source}` : "",
    f.campaign ? `Campaign: """${quote(f.campaign, 120)}"""` : "",
    f.landingPageTitle ? `Landing page: """${quote(f.landingPageTitle, 160)}"""` : "",
    f.branchName ? `Branch: """${quote(f.branchName, 120)}"""` : "",
    f.assignedStaff?.name
      ? `Assigned salesperson / owner: """${quote(f.assignedStaff.name, 120)}"""${f.assignedStaff.title ? ` (${quote(f.assignedStaff.title, 80)})` : ""}`
      : "Assigned salesperson: unassigned",
    f.value ? `Estimated value: ${f.value} ${f.currency}` : "",
    f.expectedClose ? `Expected close date: ${f.expectedClose}` : "",
    // Consent & communication preferences
    f.consent ? `Contact consent: ${f.consent}` : "",
    f.contactChannels?.length ? `Contact details on file: ${f.contactChannels.join(", ")}` : "",
    f.preferredContact ? `Preferred contact method: """${quote(f.preferredContact, 80)}"""` : "",
    f.preferredTime ? `Preferred contact time: """${quote(f.preferredTime, 80)}"""` : "",
    // Follow-up discipline & customer relationship
    typeof f.overdueFollowUps === "number" && f.overdueFollowUps > 0 ? `Overdue follow-ups: ${f.overdueFollowUps}` : "",
    typeof f.openFollowUps === "number" && f.openFollowUps > 0 ? `Open scheduled follow-ups: ${f.openFollowUps}` : "",
    f.lastActivityAt ? `Last recorded activity: ${f.lastActivityAt.slice(0, 10)}` : "",
    f.visitsSummary ? `Customer visits: ${f.visitsSummary}` : "",
    f.feedbackSummary ? `Customer feedback: ${f.feedbackSummary}` : "",
    f.linkedCustomerSummary ? `Linked customer record: """${quote(f.linkedCustomerSummary, 400)}"""` : "",
    f.linkedLeadsSummary?.length
      ? `Linked lead history:\n${f.linkedLeadsSummary.slice(0, 10).map((line) => `- """${quote(line, 300)}"""`).join("\n")}`
      : "",
    // Stated intent, notes & all custom fields
    f.interest ? `Interested in: """${quote(f.interest)}"""` : "",
    f.message ? `Their enquiry message: """${quote(f.message)}"""` : "",
    f.notes ? `Team notes: """${quote(f.notes)}"""` : "",
    ansEntries.length
      ? `Form answers:\n${ansEntries.map(([k, v]) => `- ${quote(k, 60)}: """${quote(v, 200)}"""`).join("\n")}`
      : "",
    customEntries.length
      ? `Custom attributes:\n${customEntries.map(([k, v]) => `- ${quote(k, 60)}: """${quote(v, 200)}"""`).join("\n")}`
      : "",
    f.focusNote?.trim() ? `Extra team instruction for this draft: """${quote(f.focusNote.trim(), 300)}"""` : "",
    f.quotations.length
      ? `Quotations: ${f.quotations.map((q) => `${q.number} ${q.title ? `"""${quote(q.title)}""" ` : ""}${q.total} ${f.currency} (${q.status})`).join("; ")}`
      : "",
    f.activities.length
      ? `Activity timeline (newest first):\n${f.activities.slice(0, 30).map((a) => `- ${a.when} ${a.kind}${a.due ? ` due ${a.due}${a.done ? " (done)" : ""}` : ""}: """${quote(a.summary)}"""${a.outcome ? ` → """${quote(a.outcome)}"""` : ""}`).join("\n")}`
      : "Activity timeline: none yet",
  ].filter(Boolean).join("\n");

  const analysisBeforeWrite =
    "MANDATORY PROCESS (apply before writing): Carefully analyse ALL attributes given above first — " +
    "(1) who the current CRM user/sender is and who is assigned, " +
    "(2) whether the record name is an individual person or a business/company name (and their category/location/tags), " +
    "(3) exact pipeline stage, lead score, age, days stuck in stage, overdue follow-ups, visits, feedback, and quotes, " +
    "(4) all stated interests, enquiry messages, form answers, custom attributes, and team notes, and " +
    "(5) consent status and preferred contact method/time. " +
    "Tailor the tone, greeting, services highlighted, and next step specifically to that analysis.";

  const consentGuidance = needsConsentNote
    ? "\nIMPORTANT (contact consent not yet recorded): Write this strictly as a polite, low-pressure first-touch introduction draft that the team will review manually before sending. Briefly explain who we are and how we can help, avoid pushy language, and ALWAYS end with a respectful permission/opt-out line (for example: \"Reply *YES* if you'd like to know more, or let us know if you'd prefer not to receive messages from us.\")."
    : "";

  const ask: Record<Exclude<CrmTask, "pipeline">, string> = {
    full_analysis:
      "Write a crisp, structured full analysis covering ALL attributes given above under these headings:\n1. *Recipient & Identity* (person vs business name, company, category, location, tags, custom fields/answers)\n2. *Pipeline & Timing* (stage, score/band, days in stage, age, source/campaign/page, overdue/open follow-ups, lost reason if any)\n3. *Sender & Ownership* (who is preparing this vs assigned rep/branch)\n4. *Needs, History & Relationship* (interest, message, form answers, quotes, visits, feedback, consent & preferred contact/time)\n5. *Best Action & Talking Points* (single best next step + 3 tailored talking points using only verified services above).",
    summary:
      "Write a short summary (max 6 bullet points) of who this is (person vs business name & company), what they want (including key custom fields/answers), their stage/score/timing, consent & preferred channel, what has happened so far, and what is still open.",
    next_step:
      "Recommend the single best next step and exact timing (honouring preferred contact method/time, stage age, overdue follow-ups, and consent status), with one sentence of reasoning, then up to two alternatives.",
    intent:
      "Classify intent as one of: ready to buy, comparing options, just enquiring, support/complaint, not interested — then give a 0–100 qualification estimate citing exact attributes from above (score signals, stage age, source/campaign, form answers, quotes, consent, activity), and list the specific questions still to ask.",
    objections:
      "List 3–4 likely questions or hesitations this specific lead/customer might have based on their industry/company, stage, lost reason (if any), and attributes above, paired with calm, respectful, fact-based reply ideas (never invent guarantees, prices, or discounts).",
    whatsapp_intro:
      "After analysing all attributes silently, output ONLY a warm, engaging WhatsApp-ready introduction message (around 90–160 words). Structure it cleanly with: (1) a greeting matching Recipient classification (e.g. business name team vs person name), (2) a crisp introduction to our business/sender using ONLY real facts listed above, (3) *How it helps your business* — 3 short value-focused bullets tailored to their specific category/company/interest/form answers (no fabricated metrics or guarantees), (4) *How it works* — 3 simple numbered steps (1️⃣ 2️⃣ 3️⃣), and (5) a friendly low-pressure call to action (respecting preferred contact/time if listed; add \"[add demo/link]\" if no link is given). Do NOT include your analysis scratchpad in the output.",
    whatsapp_how_it_works:
      "After analysing all attributes silently, output ONLY a WhatsApp-ready message (around 90–150 words) tailored to their business/interest/stage explaining *How it works* step by step (3–4 short numbered steps using 1️⃣ 2️⃣ 3️⃣ 4️⃣) using ONLY our real business description and services offered above. Finish with a warm question asking if they'd like a quick demo or walkthrough. Do NOT include your analysis scratchpad.",
    whatsapp_value:
      "After analysing all attributes silently, output ONLY a WhatsApp-ready message (around 90–150 words) focused on *How we help your business*. Connect our actual services to the recipient's specific category/company/interest/custom attributes (saving time, smoother customer experience, easier follow-ups, stronger online presence — only benefits genuinely supported by our real business description/services; NEVER invent percentages, ROI claims, or prices). End with a friendly next step. Do NOT include your analysis scratchpad.",
    whatsapp_consent:
      "After analysing all attributes silently, output ONLY a polite, concise first-touch WhatsApp introduction (60–100 words) asking permission before sharing more details. Greet them correctly (person vs business name), mention who we are and one relevant sentence referencing their category/interest, and politely ask if it's okay to share a quick overview or demo on WhatsApp — with an easy, no-pressure opt-out line. Do NOT include your analysis scratchpad.",
    whatsapp:
      "After analysing all attributes silently, output ONLY a warm, polished WhatsApp follow-up message (max 110 words) directly tailored to their exact stage, last activity, interest, company/business name, quotes, and preferred time (if listed). Do not mention prices unless given above. Do NOT include your analysis scratchpad.",
    whatsapp_reengage:
      "After analysing all attributes silently, output ONLY a gentle, zero-pressure WhatsApp check-in message (60–100 words) tailored to how long they have been inactive, their stage/visits/interest, and business name. Offer help or a quick walkthrough whenever timing suits them. Do NOT include your analysis scratchpad.",
    email:
      "After analysing all attributes silently, output ONLY a polished email with a clear Subject line, proper greeting (person vs business name), tailored value matching their interest/company/stage, brief 3-bullet 'How it works' section when helpful, and a friendly sign-off using the sender's name (when provided) and our business name (max 190 words).",
    proposal:
      "After analysing all attributes silently, draft a crisp, structured proposal outline tailored to this recipient's company/category/interest/custom fields/stage/quotes: Greeting, Understanding of their need, How we help their business (only from real services/description), How it works (3 steps), Suggested services list, Next steps, and clear \"[add price]\" placeholders wherever pricing is not provided.",
    call_script:
      "After analysing all attributes silently, write a concise 30-second friendly phone call script tailored to this sender, recipient (person vs business name), stage, preferred time, interest, and custom fields: Opening greeting + check if it's a good time, 1-sentence intro of our business and how it helps their specific need, 3 smart discovery questions filling missing attributes, and a polite wrap-up asking if they'd like details on WhatsApp or email.",
  };

  const extraStyle = isOutreach ? `\n${styleInstruction(style, isWhatsapp)}` : "";
  return `You are a careful, insightful sales & business assistant for a small business.\nLanguage: ${languageInstruction(language)}\n${RULES}\n${analysisBeforeWrite}${extraStyle}${consentGuidance}\n\nAll CRM Attributes & Context:\n${facts}\n\nTask: ${ask[task]}\nReturn ready-to-use text only (no preamble or meta commentary).`;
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
