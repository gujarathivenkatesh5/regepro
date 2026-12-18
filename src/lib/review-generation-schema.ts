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