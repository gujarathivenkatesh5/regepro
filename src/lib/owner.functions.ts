import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { generateText } from "./ai.server";
import { hasDuplicateAiText, parseStructuredAiOutput } from "./ai-output";
import { BUSINESS_TYPES } from "./business-types";
import { cleanServiceEmoji } from "./service-emoji";

const configSchema = z.object({
  businessName: z.string().trim().min(1).max(120),
  location: z.string().trim().max(120),
  businessType: z.string().trim().min(1).max(60).refine((value) => BUSINESS_TYPES.some((type) => type.id === value)),
  customBusinessType: z.string().trim().max(80),
  isGenderSpecificBusiness: z.boolean(),
  owner: z.object({ name: z.string().trim().max(100), gender: z.enum(["Male", "Female", "Non-binary"]) }).strict(),
  team: z.array(z.object({ name: z.string().trim().min(1).max(100), gender: z.enum(["Male", "Female", "Non-binary"]), role: z.string().trim().max(100) }).strict()).max(200),
  services: z.array(
      z.object({
        emoji: z.unknown().transform(cleanServiceEmoji),
        name: z.string().trim().min(1).max(120),
        description: z.string().max(2000),
        serviceType: z.enum(["repeat", "one-time"]),
        serviceCategory: z.enum(["General", "Veg", "Non-Veg"]),
        subServices: z.array(z.string().trim().min(1).max(200)).max(100),
      }).strict(),
    ).min(10).max(50).superRefine((services, ctx) => {
      if (hasDuplicateAiText(services.map((service) => service.name))) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Services must be distinct" });
    }),
  phone: z.string().trim().max(30),
}).strict();

export type AiBusinessConfig = z.infer<typeof configSchema>;

/** "AI Business Assistant": turns the owner's description into an editable setup draft. */
export const generateBusinessConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: z.string().regex(BUSINESS_ID_RE),
        description: z.string().trim().min(50, "Please describe your business in at least 50 characters").max(5000),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: allowed } = await context.supabase.rpc("can_manage_business", {
      _business_id: data.businessId,
    });
    if (!allowed) throw new Error("You can't edit this business");

    const types = BUSINESS_TYPES.map((t) => t.id).join(", ");
    const prompt = `You are setting up a customer review page for a small business in India. Read the owner's description and return JSON only (no markdown, no comments).

Owner's description:
"""${data.description}"""

Return exactly this shape:
{"businessName": string, "location": string, "businessType": one of [${types}], "customBusinessType": string (only if businessType is "custom"), "isGenderSpecificBusiness": boolean (true when services differ for men and women, e.g. salons), "owner": {"name": string, "gender": "Male"|"Female"|"Non-binary"}, "team": [{"name": string, "gender": "Male"|"Female"|"Non-binary", "role": string}], "services": [{"emoji": single common emoji, "name": string, "description": short string, "serviceType": "repeat"|"one-time", "serviceCategory": "General"|"Veg"|"Non-Veg", "subServices": [string]}], "phone": string}

Rules: write in English; list 10 to 50 services that fit the business (use the ones mentioned, then add typical ones); use "Veg"/"Non-Veg" only for food items; when gender is unclear use "Non-binary"; when repeat vs one-time is unclear use "repeat"; leave unknown text fields as "". Return JSON.`;

    const raw = await generateText(prompt, "medium", "default", { businessId: data.businessId, feature: "growth" });
    return parseStructuredAiOutput(raw, configSchema);
  });

const setupLink = z.string().trim().max(2000).refine((value) => !value || /^https?:\/\/\S+$/i.test(value), "Links must start with http:// or https://");
const setupHttpsLink = z.string().trim().max(500).refine((value) => !value || /^https:\/\/\S+$/i.test(value), "Google review link must start with https://");
const saveSetupSchema = z.object({
  businessId: z.string().regex(BUSINESS_ID_RE),
  business: z.object({
    name: z.string().trim().min(1).max(120), location: z.string().trim().min(1).max(120),
    business_type: z.string().trim().min(1).max(60), custom_business_type_name: z.string().trim().max(80),
    industry_category: z.string().trim().max(60).default(""), industry_subcategory: z.string().trim().max(60).default(""), industry_item: z.string().trim().max(120).default(""),
    custom_subcategory: z.string().trim().max(80).default(""), business_models: z.array(z.string().trim().max(60)).max(40).default([]), operating_structures: z.array(z.string().trim().max(60)).max(24).default([]),
    google_place_id: z.string().trim().max(200), manual_review_url: setupHttpsLink,
    owner_name: z.string().trim().min(1).max(100), owner_gender: z.string().trim().min(1).max(30), is_gender_specific: z.boolean(),
    logo_url: z.string().max(2_000_000), phone: z.string().trim().max(30), phone2: z.string().trim().max(30), phone3: z.string().trim().max(30),
    facebook: setupLink, instagram: setupLink, youtube: setupLink, twitter: setupLink, whatsapp: setupLink, linkedin: setupLink, maps_direction_link: setupLink,
  }),
  team: z.array(z.object({ name: z.string().trim().min(1).max(100), gender: z.string().max(30), role: z.string().max(100) })).max(500),
  services: z.array(z.object({
    emoji: z.unknown().transform(cleanServiceEmoji), name: z.string().trim().min(1).max(120), description: z.string().max(2000),
    service_type: z.enum(["repeat", "one-time"]), service_category: z.enum(["General", "Veg", "Non-Veg"]), sub_services: z.array(z.string().max(200)).max(100),
  })).max(500),
});

/** Saves business, team and services in one authenticated database transaction. */
export const saveBusinessSetup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => saveSetupSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.rpc("save_business_setup", {
      _business_id: data.businessId,
      _business: data.business,
      _team: data.team,
      _services: data.services,
    });
    if (error) throw new Error(error.message);
    return { ok: true };
  });
