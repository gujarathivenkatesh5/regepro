// Shared Universal Business Context Intelligence Engine.
// Produces structured, verified context and deterministic reply-type classification consumed by
// BOTH the AI Review Composer and the AI Review Reply Generator — zero duplicate AI engines,
// zero extra AI calls, zero invented business/staff facts.

import { sentimentFor, type Sentiment, type StaffRef } from "./growth-rules";
import { resolveReviewSkill, type ResolvedReviewSkill } from "./review-skills";
import type { ExperienceLocation } from "./review-locations";

export type ReplyType =
  | "positive"
  | "neutral"
  | "negative"
  | "mixed"
  | "employee_appreciation"
  | "service_complaint"
  | "product_complaint"
  | "delivery_complaint"
  | "pricing_complaint"
  | "suggestion"
  | "question"
  | "empty_rating_only"
  | "multi_service";

export type ReplyClassification = {
  sentiment: Sentiment;
  primaryType: ReplyType;
  types: ReplyType[];
  hasCriticism: boolean;
  hasCompliment: boolean;
  hasQuestion: boolean;
  hasSuggestion: boolean;
};

export type BusinessContext = {
  name: string;
  businessType: string;
  businessCategory: string;
  customBusinessType?: string;
  industryCategory?: string;
  industryLabel?: string;
  operatingStructures: string[];
  location: string;
  services: string[];
  skill: ResolvedReviewSkill;
};

export function buildBusinessContext(input: {
  name: string;
  businessType: string;
  businessCategory: string;
  customBusinessType?: string;
  industryCategory?: string;
  industryLabel?: string;
  operatingStructures?: string[];
  location: string;
  services: string[];
  experienceLocation?: ExperienceLocation | null;
  primaryServiceName?: string;
  experience?: string;
  checklistCount?: number;
}): BusinessContext {
  const ops = (input.operatingStructures ?? []).filter((x) => typeof x === "string" && x.trim().length > 0);
  const skill = resolveReviewSkill({
    businessType: input.businessType || "custom",
    serviceName: input.primaryServiceName ?? "",
    combinedServices: input.services.slice(0, 20).join(" "),
    ...(input.customBusinessType ? { customBusinessType: input.customBusinessType } : {}),
    ...(input.industryCategory ? { industryCategory: input.industryCategory } : {}),
    ...(input.industryLabel ? { industryLabel: input.industryLabel } : {}),
    ...(ops.length ? { operatingStructures: ops } : {}),
    ...(input.experienceLocation !== undefined ? { experienceLocation: input.experienceLocation } : {}),
    ...(input.experience ? { experience: input.experience } : {}),
    ...(input.checklistCount !== undefined ? { checklistCount: input.checklistCount } : {}),
  });
  return {
    name: input.name.trim() || "the business",
    businessType: input.businessType || "custom",
    businessCategory: input.businessCategory.trim() || "Business",
    ...(input.customBusinessType ? { customBusinessType: input.customBusinessType } : {}),
    ...(input.industryCategory ? { industryCategory: input.industryCategory } : {}),
    ...(input.industryLabel ? { industryLabel: input.industryLabel } : {}),
    operatingStructures: ops,
    location: input.location.trim(),
    services: input.services,
    skill,
  };
}

const COMPLAINT_RE = /\b(late|delay(?:ed)?|slow|rude|bad|poor|worst|terrible|horrible|cold|stale|broken|damaged|missing|wrong|overcharg\w*|expensive|dirty|unclean|wait(?:ed|ing)?\s+too\s+long|disappoint\w*|unhappy|issue|problem|not\s+good|never\s+again|cancelled|refund|scam|malo|pésimo|lento|tarde|sucio|caro|mauvais|lent|retard|sale|cher|schlecht|langsam|verspätet|unfreundlich|teuer|ruim|demorado|lambat|terlambat|kotor|mahal|kurang|kötü|yavaş|geç|pahalı)\b|(?:плохо|медленно|ужасно|грубо|سيئ|متأخر|بطيء|غالي|悪い|遅い|不満|별로|늦|불친절|差|慢|失望|糟糕|ช้า|แย่)/i;
const COMPLIMENT_RE = /\b(great|good|excellent|helpful|polite|friendly|kind|clean|fresh|tasty|delicious|fast|quick|smooth|patient|professional|happy|satisfied|wonderful|nice|love[ds]?|recommend|best|super|bagundi|chala\s+bagundi|achh[ai]|nalla|excelente|genial|bueno|amable|rápido|limpio|superb|parfait|rapide|aimable|propre|ausgezeichnet|freundlich|schnell|sauber|ótimo|bom|bagus|ramah|cepat|enak|berkualitas|harika|güzel|temiz|hızlı|tuyệt|nhiệt\s+tình|maganda|maayos|nzuri|safi)\b|(?:отлично|хорошо|спасибо|внимательн|ممتاز|رائع|نظيف|سريع|丁寧|良い|安心|満足|친절|좋았|만족|满意|贴心|周到|不错|好|ดีมาก|สุภาพ|ประทับใจ)/i;
const DELIVERY_RE = /\b(deliver\w*|courier|shipping|shipped|late\s+arrival|parcel|package|packaging|arrived\s+late|delayed\s+delivery|missing\s+item|entrega|envío|livraison|lieferung|pengiriman|teslimat|giao\s+hàng)\b|(?:доставка|توصيل|配送|配達|배송|快递|配送|จัดส่ง)/i;
const PRICING_RE = /\b(price|pricing|costly|expensive|overcharg\w*|bill|billing|charge[ds]?|fee[s]?|money|worth|value|precio|caro|prix|cher|preis|teuer|preço|harga|mahal|fiyat|pahalı|giá)\b|(?:цена|дорого|سعر|غالي|料金|高い|가격|비싸|价格|贵|ราคา|แพง)/i;
const PRODUCT_RE = /\b(product|item|quality|broken|damaged|defective|expired|stale|cold\s+food|spoiled|size|fit|faulty)\b/i;
const SERVICE_RE = /\b(service|staff|wait|waiting|rude|behavior|behaviour|response|appointment|support|communication|ignored|unhelpful)\b/i;
const SUGGESTION_RE = /\b(suggest\w*|could\s+be\s+better|should\s+(?:add|improve|keep|reduce|offer)|hope\s+you|please\s+(?:improve|add|fix|reduce)|would\s+be\s+nice|needs?\s+improvement|sugiero|sería\s+mejor|devrait|verbessern|saran|sebaiknya|öneri)\b|(?:совет|предлаг|أقترح|改善|おすすめ|제안|建议|แนะนำ)/i;
const QUESTION_RE = /\?|(?:\b(?:do\s+you|can\s+you|are\s+you|is\s+it|what\s+(?:time|are)|when\s+(?:do|are)|how\s+(?:much|do|can)|available\??)\b)/i;

/**
 * Deterministically classifies any incoming review across all 13 universal reply types
 * (zero AI calls, catches mixed criticism even inside 4–5 star reviews).
 */
export function classifyReviewReply(
  rating: number,
  reviewText: string,
  mentionedStaff: ReadonlyArray<Pick<StaffRef, "name">> = [],
): ReplyClassification {
  const clean = (reviewText ?? "").trim();
  const sentiment = sentimentFor(rating);
  const types: ReplyType[] = [];

  if (!clean) {
    return {
      sentiment,
      primaryType: "empty_rating_only",
      types: ["empty_rating_only", sentiment],
      hasCriticism: false,
      hasCompliment: rating >= 4,
      hasQuestion: false,
      hasSuggestion: false,
    };
  }

  const hasCriticism = sentiment === "negative" || COMPLAINT_RE.test(clean);
  const hasCompliment = sentiment === "positive" || COMPLIMENT_RE.test(clean);
  const hasQuestion = QUESTION_RE.test(clean);
  const hasSuggestion = SUGGESTION_RE.test(clean);

  // Detect mixed sentiment (e.g., 4★ "Great food, but delivery was very late" or 2★ "Good staff, high price").
  const isMixed = hasCriticism && hasCompliment;
  if (isMixed) types.push("mixed");
  else types.push(sentiment);

  if (mentionedStaff.length > 0 && sentiment !== "negative") types.push("employee_appreciation");
  if (hasCriticism && DELIVERY_RE.test(clean)) types.push("delivery_complaint");
  if (hasCriticism && PRICING_RE.test(clean)) types.push("pricing_complaint");
  if (hasCriticism && PRODUCT_RE.test(clean)) types.push("product_complaint");
  if (hasCriticism && SERVICE_RE.test(clean)) types.push("service_complaint");
  if (hasSuggestion) types.push("suggestion");
  if (hasQuestion) types.push("question");

  // Detect multi-service reviews heuristically when multiple list/connector markers appear.
  const connectorHits = (clean.match(/\b(and|also|along\s+with|as\s+well\s+as|plus)\b|,/gi) ?? []).length;
  if (connectorHits >= 2 && clean.split(/\s+/).length >= 15) {
    types.push("multi_service");
  }

  const primaryType: ReplyType = isMixed
    ? "mixed"
    : types.includes("delivery_complaint")
      ? "delivery_complaint"
      : types.includes("pricing_complaint")
        ? "pricing_complaint"
        : types.includes("product_complaint")
          ? "product_complaint"
          : types.includes("service_complaint")
            ? "service_complaint"
            : hasQuestion
              ? "question"
              : hasSuggestion && sentiment === "neutral"
                ? "suggestion"
                : types.includes("employee_appreciation")
                  ? "employee_appreciation"
                  : sentiment;

  return {
    sentiment,
    primaryType,
    types: [...new Set(types)],
    hasCriticism,
    hasCompliment,
    hasQuestion,
    hasSuggestion,
  };
}

const REPLY_TYPE_RULES: Record<ReplyType, string> = {
  positive: "Thank the customer genuinely and reference the specific positive point they mentioned.",
  neutral: "Appreciate their balanced feedback, recognize what worked and what fell short, and avoid pretending they were fully satisfied.",
  negative: "Acknowledge the concern calmly with empathy, never argue or blame staff, avoid unverified admissions, and invite private follow-up.",
  mixed: "Address BOTH the positive point(s) AND the criticism separately — NEVER ignore criticism just because part of the review or star rating is positive.",
  employee_appreciation: "Recognize each named verified team member accurately for their real role without inventing extra actions or exposing private staff details.",
  service_complaint: "Acknowledge the specific service/wait/communication concern sincerely and offer a private way to look into it without blaming individuals.",
  product_complaint: "Acknowledge the specific product/item/quality concern clearly and invite private follow-up without inventing refunds or replacements.",
  delivery_complaint: "Acknowledge the delivery/packaging/timing concern directly without inventing delivery dates, tracking IDs, or refund promises.",
  pricing_complaint: "Respond calmly and transparently to the pricing/billing concern without quoting unverified rates, discounts, or fee promises.",
  suggestion: "Thank them specifically for the constructive suggestion without falsely promising changes unless stated by the business.",
  question: "Answer the customer's question ONLY if the verified business facts above contain the answer; otherwise politely invite them to contact the business directly.",
  empty_rating_only: "This review has a star rating with no written text — write a brief, gracious reply matching the star rating without inventing any service, item, or event.",
  multi_service: "Acknowledge the multiple services/experiences naturally without pasting them back as a robotic checklist.",
};

export function replyStrategyLines(classification: ReplyClassification): string[] {
  return classification.types.map((t) => `[${t.replace(/_/g, " ")}] ${REPLY_TYPE_RULES[t]}`);
}
