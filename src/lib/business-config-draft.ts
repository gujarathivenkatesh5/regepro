import { z } from "zod";
import { BUSINESS_TYPES } from "./business-types";
import { cleanServiceEmoji } from "./service-emoji";
import { normalizedAiText } from "./ai-output";

/**
 * Shape of the "AI Business Assistant" setup draft. Models often leave out optional
 * fields (customBusinessType, phone, team) or use near-miss values, so the draft is
 * normalised instead of rejected; only a missing service list makes it unusable.
 * The owner reviews and edits every field before saving.
 */
const GENDERS = ["Male", "Female", "Non-binary"] as const;
type Gender = (typeof GENDERS)[number];

const text = (max: number) =>
  z.unknown().transform((v) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "").slice(0, max));
const gender = z.unknown().transform((v): Gender => {
  const s = typeof v === "string" ? v.trim().toLowerCase() : "";
  return GENDERS.find((g) => g.toLowerCase() === s) ?? "Non-binary";
});
const list = <T extends z.ZodTypeAny>(item: T) =>
  z.unknown().transform((v) => (Array.isArray(v) ? v : [])).pipe(z.array(item));

const serviceSchema = z.object({
  emoji: z.unknown().transform(cleanServiceEmoji),
  name: text(120),
  description: text(2000),
  serviceType: z.unknown().transform((v) => (v === "one-time" ? "one-time" : "repeat") as "repeat" | "one-time"),
  serviceCategory: z.unknown().transform((v) => (v === "Veg" || v === "Non-Veg" ? v : "General") as "General" | "Veg" | "Non-Veg"),
  subServices: list(z.unknown()).transform((items) =>
    items.map((s) => (typeof s === "string" ? s.trim().slice(0, 200) : "")).filter(Boolean).slice(0, 100)),
});

export const businessConfigDraftSchema = z.object({
  businessName: text(120),
  location: text(120),
  businessType: z.unknown().transform((v) => (typeof v === "string" && BUSINESS_TYPES.some((t) => t.id === v.trim()) ? v.trim() : "custom")),
  customBusinessType: text(80),
  isGenderSpecificBusiness: z.unknown().transform((v) => v === true || v === "true"),
  owner: z.unknown().transform((v) => (v && typeof v === "object" ? v : {})).pipe(z.object({ name: text(100), gender })),
  team: list(z.object({ name: text(100), gender, role: text(100) })).transform((rows) => rows.filter((r) => r.name).slice(0, 200)),
  services: list(z.unknown().transform((v) => (v && typeof v === "object" ? v : {})).pipe(serviceSchema)).transform((rows) => {
    const seen = new Set<string>();
    return rows.filter((s) => {
      const key = normalizedAiText(s.name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 50);
  }).pipe(z.array(z.any()).min(1)),
  phone: text(30),
});

export type AiBusinessConfig = Omit<z.infer<typeof businessConfigDraftSchema>, "services"> & {
  services: z.infer<typeof serviceSchema>[];
};
