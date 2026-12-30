// Visitor functions for staff appreciation pages (/appreciate/<code>). Publishable-key client only;
// private tables are reached through security-definer functions (appreciation_page, submit_staff_appreciation).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { visitorHash } from "./visitor.server";
import { generateText } from "./ai.server";
import { loadSharePlatforms } from "./review-default-platform.server";
import { businessAvailability, EMAIL_RE, PHONE_RE, type AccountStatus, type SubscriptionStatus } from "./review-rules";
import { CODE_RE, MAX_STAFF_PER_EXPERIENCE, MIN_MESSAGE_LENGTH } from "./appreciation-rules";
import { buildAppreciationPolishPrompt, POLISH_ACTIONS, type PolishAction } from "./appreciation-prompts";

const code = z.string().regex(CODE_RE, "Invalid link");

export type AppreciationStaff = { code: string; name: string; designation: string; job_title?: string; department?: string; photo?: string };
export type AppreciationPage = {
  business_id: string;
  business_name: string;
  logo_url: string;
  branch_name: string;
  intro_text: string;
  allow_multiple: boolean;
  staff: AppreciationStaff;
  others: AppreciationStaff[];
  reviewUrl: string;
  reviewPlatform: string;
  reviewDestinationId: string;
};

export const getAppreciationPage = createServerFn({ method: "GET" })
  .inputValidator((d: { code: string }) => ({ code: code.parse(d.code) }))
  .handler(async ({ data }): Promise<AppreciationPage | null> => {
    const sb = createPublicClient();
    const { data: page, error } = await sb.rpc("appreciation_page", { _code: data.code });
    if (error) console.error("Appreciation page failed", error.message);
    if (!page) return null;
    const p = page as unknown as Omit<AppreciationPage, "reviewUrl" | "reviewPlatform" | "reviewDestinationId">;
    const { data: b } = await sb
      .from("businesses")
      .select("id, name, location, google_place_id, manual_review_url, subscription_status, demo_end_date, account_status")
      .eq("id", p.business_id)
      .maybeSingle();
    if (!b) return null;
    const avail = businessAvailability(b.subscription_status as SubscriptionStatus, b.demo_end_date, new Date(), b.account_status as AccountStatus);
    if (!avail.available) return null;
    // Same destinations as the review page: the owner's own links, else the platform default, else none.
    const first = (await loadSharePlatforms(b))[0];
    return { ...p, reviewUrl: first?.url ?? "", reviewPlatform: first?.name ?? "", reviewDestinationId: first?.id ?? "" };
  });

export const recordAppreciationScan = createServerFn({ method: "POST" })
  .inputValidator((d: { code: string }) => ({ code: code.parse(d.code) }))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", {
      _visitor: await visitorHash(`apprec-scan:${data.code}`),
      _action: "apprec_scan",
      _limit: 30,
      _minutes: 10,
    });
    if (gate.error || gate.data !== true) return { ok: false };
    const { error } = await createPublicClient().rpc("record_appreciation_scan", { _code: data.code });
    if (error) console.error("Scan count failed", error.message);
    return { ok: !error };
  });

const score = z.number().int().min(1).max(5).nullable().default(null);
const entry = z.object({
  code,
  rating: z.number().int().min(1).max(5),
  helpfulness: score,
  service_quality: score,
  staff_behavior: score,
  professionalism: score,
  communication: score,
  satisfaction: score,
  message: z.string().trim().max(2000).default(""),
  service_comment: z.string().trim().max(1000).default(""),
});

export const submitAppreciation = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        code,
        entries: z.array(entry).min(1).max(MAX_STAFF_PER_EXPERIENCE),
        customerName: z.string().trim().max(120).default(""),
        phone: z.string().trim().max(30).default(""),
        email: z.string().trim().max(255).default(""),
        contactConsent: z.boolean().default(false),
        shareConsent: z.boolean().default(false),
        reference: z.string().trim().max(80).default(""),
        aiPolished: z.boolean().default(false),
        // Hidden bot trap: people never see or fill this field.
        website: z.string().max(200).default(""),
      })
      .refine((v) => v.entries[0]!.message.length >= MIN_MESSAGE_LENGTH, { message: "Please write a few words about your experience." })
      .refine((v) => !v.phone || PHONE_RE.test(v.phone), { message: "Please check the phone number." })
      .refine((v) => !v.email || EMAIL_RE.test(v.email), { message: "Please check the email address." })
      .refine((v) => (!v.phone && !v.email) || v.contactConsent, { message: "Tick the box to let the business contact you, or remove your contact details." })
      .parse(d),
  )
  .handler(async ({ data }) => {
    // Bots that fill the hidden field get a normal-looking reply, but nothing is saved.
    if (data.website.trim()) return { ok: true, duplicate: false };
    const sb = createPublicClient();
    const { data: page, error: pageErr } = await sb.rpc("appreciation_page", { _code: data.code });
    if (pageErr) {
      console.error("appreciation_page lookup failed", pageErr.message);
      throw new Error("Couldn't load this appreciation page right now. Please try again.");
    }
    if (!page) throw new Error("This appreciation page isn't active right now.");
    const businessId = (page as { business_id: string }).business_id;
    const { data: result, error } = await sb.rpc("submit_staff_appreciation", {
      _code: data.code,
      _entries: data.entries,
      _customer_name: data.customerName,
      _customer_phone: data.phone,
      _customer_email: data.email,
      _contact_consent: data.contactConsent,
      _share_consent: data.shareConsent,
      _reference: data.reference,
      _ai_polished: data.aiPolished,
      _visitor_hash: await visitorHash(businessId),
    });
    if (error) {
      console.error("Appreciation submit failed", error.message);
      throw new Error("Couldn't send your appreciation. Please try again.");
    }
    if (result === "limited") throw new Error("You've sent several messages in a few minutes. Please wait a little.");
    if (result === "invalid") throw new Error("Please check your ratings and message, then try again.");
    if (result === "unavailable") throw new Error("This appreciation page isn't active right now.");
    return { ok: true, duplicate: result === "duplicate" };
  });

export const polishAppreciation = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        code,
        text: z.string().trim().min(10, "Write a little more first").max(2000),
        action: z.enum(POLISH_ACTIONS.map((a) => a.id) as [PolishAction, ...PolishAction[]]),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: raw, error: pageErr } = await sb.rpc("appreciation_page", { _code: data.code });
    if (pageErr) {
      console.error("polishAppreciation page lookup failed", pageErr.message);
      throw new Error("AI is temporarily unavailable. Please try again later.");
    }
    if (!raw) throw new Error("This appreciation page isn't active right now.");
    const page = raw as unknown as Omit<AppreciationPage, "reviewUrl" | "reviewPlatform" | "reviewDestinationId">;
    const open = await sb.rpc("business_service_open", { _business_id: page.business_id });
    if (open.error || open.data !== true) throw new Error("This appreciation page isn't active right now.");
    const { data: b, error: bErr } = await sb
      .from("businesses")
      .select("subscription_status, demo_end_date, account_status")
      .eq("id", page.business_id)
      .maybeSingle();
    if (bErr) { console.error("polishAppreciation business lookup failed", bErr.message); throw new Error("AI is temporarily unavailable. Please try again later."); }
    if (!b) throw new Error("This appreciation page isn't active right now.");
    const avail = businessAvailability(b.subscription_status as SubscriptionStatus, b.demo_end_date, new Date(), b.account_status as AccountStatus);
    if (!avail.available) throw new Error("This appreciation page isn't active right now.");
    const { data: allowed, error } = await sb.rpc("allow_ai_request", { _business_id: page.business_id, _visitor_hash: await visitorHash(page.business_id) });
    if (error) { console.error("Rate limit check failed", error.message); throw new Error("AI is temporarily unavailable. Please try again later."); }
    if (allowed !== true) throw new Error("You've used the AI several times in a few minutes. Please wait a little and try again.");
    const { data: quotaOk, error: quotaErr } = await sb.rpc("ai_quota_ok", { _business_id: page.business_id });
    if (quotaErr) { console.error("AI quota check failed", quotaErr.message); throw new Error("AI is temporarily unavailable. Please try again later."); }
    if (quotaOk !== true) throw new Error("This business has reached its AI usage limit right now. Please try again later.");
    const prompt = buildAppreciationPolishPrompt({
      businessName: page.business_name,
      staffName: page.staff.name,
      designation: page.staff.designation || page.staff.job_title || "",
      text: data.text,
      action: data.action,
    });
    const tidy = (t: string) => t.replace(/^["“]|["”]$/g, "").trim();
    const { sanitizePublicAiError } = await import("./ai-features");
    let generated: string;
    try {
      generated = await generateText(prompt, "low", "default", { businessId: page.business_id, feature: "staff" });
    } catch (e) {
      throw new Error(sanitizePublicAiError(e, "AI message helper is temporarily unavailable. Please try again shortly."));
    }
    const out = tidy(generated);
    if (!out || Array.from(out).length > 2000) throw new Error("The revised message must be between 1 and 2,000 characters. Please try again.");
    const { assertSafeContent } = await import("./review-safety");
    assertSafeContent(out, "appreciation_polish");
    return { text: out };
  });
