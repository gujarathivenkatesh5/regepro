import { z } from "zod";
import { BUSINESS_ID_RE } from "./business-id";
import { REVIEW_LANGUAGES, REVIEW_LENGTHS_OPTIONS, REVIEW_TONES, type ReviewLength, type ReviewTone } from "./review-rules";

const toneIds = REVIEW_TONES.map((tone) => tone.id) as [ReviewTone, ...ReviewTone[]];
const lengthIds = REVIEW_LENGTHS_OPTIONS.map((length) => length.id) as [ReviewLength, ...ReviewLength[]];

export const reviewGenerationInputSchema = z.object({
  businessId: z.string().regex(BUSINESS_ID_RE, "Invalid business ID"),
  rating: z.number().int().min(1).max(5),
  gender: z.enum(["Male", "Female", ""]),
  serviceIds: z.array(z.string().uuid()).max(10),
  subServices: z.array(z.string().trim().max(100)).max(30),
  checklistIds: z.array(z.string().uuid()).max(30).default([]),
  staffName: z.string().trim().max(100).nullable(),
  /** Optional multi-staff selection (e.g. Salesman + Valet Parking). Backwards compatible with staffName. */
  staffNames: z.array(z.string().trim().max(100)).max(6).optional(),
  /** Optional per-staff customer note (key = exact staff name) describing what each person helped with. */
  staffNotes: z.record(z.string().max(100), z.string().trim().max(240)).optional(),
  /** Optional per-staff service attribution (key = exact staff name, value = selected service UUIDs). */
  staffServiceMap: z.record(z.string().max(100), z.array(z.string().uuid()).max(10)).optional(),
  /** Optional dynamic experience aspect labels (whitelisted server-side against category + selected services). */
  experienceAspects: z.array(z.string().trim().min(1).max(80)).max(24).optional(),
  /** Optional "Who is this review for?" context — accepted only when the owner enables `askReviewFor`. */
  reviewForMode: z.enum(["", "self", "someone"]).optional(),
  reviewForRelation: z.string().trim().max(60).optional(),
  reviewForNote: z.string().trim().max(80).optional(),
  /** Optional customer override to include staff outside the selected gender filter. */
  includeOtherGenderStaff: z.boolean().optional(),
  /** True when initiated from the owner-enabled One-Click Review page style. Verified server-side. */
  oneClick: z.boolean().optional(),
  /** Optional verified post-order review context (?order=...&t=...). Customer selections below remain optional and editable. */
  orderId: z.string().uuid().optional(),
  orderToken: z.string().regex(/^[a-f0-9]{32}$/).optional(),
  orderedItems: z.array(z.string().trim().min(1).max(100)).max(25).optional(),
  orderKeywords: z.array(z.string().trim().min(1).max(48)).max(16).optional(),
  staffCode: z.string().max(40).nullable().optional(),
  experience: z.string().trim().max(1000),
  language: z.enum(REVIEW_LANGUAGES),
  tone: z.enum(toneIds),
  length: z.enum(lengthIds),
  source: z.string().max(60).optional(),
  answers: z.record(z.string().max(40), z.string().max(500)).default({}),
  /** The location the customer chose from the business's own list; checked again on the server. */
  locationId: z.string().uuid().nullable().default(null),
  locationOther: z.boolean().default(false),
  locationNote: z.string().trim().max(120).default(""),
  requestKey: z.string().uuid(),
});

export type ReviewGenerationInput = z.infer<typeof reviewGenerationInputSchema>;