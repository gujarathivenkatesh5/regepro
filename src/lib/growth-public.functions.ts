import { BUSINESS_ID_RE } from "@/lib/business-id";
// Customer/visitor functions for the growth suite: review rewrite help, landing pages, enquiries and
// anonymous visit/click counts. All use the publishable-key client; private tables are reached only
// through narrow security-definer functions (track_event, submit_lead, allow_ai_request).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { visitorHash } from "./visitor.server";
import { generateText } from "./ai.server";
import { buildRefinePrompt, REFINE_ACTIONS, type RefineAction } from "./growth-prompts";
import { aiGatePassed, businessAvailability, EMAIL_RE, PHONE_RE, REVIEW_LANGUAGES, reviewDraftTextFits, type AccountStatus, type SubscriptionStatus } from "./review-rules";
import { cleanSource, LEAD_CONTACT_METHODS, SLUG_RE } from "./growth-rules";
import { parseCta, parseSections } from "./landing";

const businessId = z.string().regex(BUSINESS_ID_RE, "Invalid business ID");

export const refineReviewDraft = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId,
        text: z.string().trim().min(10, "Write a little more first").max(4000),
        action: z.enum(REFINE_ACTIONS.map((a) => a.id) as [RefineAction, ...RefineAction[]]),
        language: z.enum(REVIEW_LANGUAGES),
        rating: z.number().int().min(1).max(5),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: b, error: bizErr } = await sb
      .from("businesses")
      .select("id, name, subscription_status, demo_end_date, account_status")
      .eq("id", data.businessId)
      .maybeSingle();
    if (bizErr) { console.error("refineReviewDraft business lookup failed", bizErr.message); throw new Error("AI is temporarily unavailable. Please try again later."); }
    if (!b) throw new Error("Business not found");
    const avail = businessAvailability(b.subscription_status as SubscriptionStatus, b.demo_end_date, new Date(), b.account_status as AccountStatus);
    if (!avail.available) throw new Error("This review page is not active right now.");
    const open = await sb.rpc("business_service_open", { _business_id: b.id });
    if (open.error || open.data !== true) throw new Error("This review page is not active right now.");
    const { data: allowed, error } = await sb.rpc("allow_ai_request", { _business_id: b.id, _visitor_hash: await visitorHash(b.id) });
    if (!aiGatePassed(allowed, error)) {
      if (error) { console.error("Rate limit check failed", error.message); throw new Error("AI is temporarily unavailable. Please try again later."); }
      throw new Error("You've used the AI several times in a few minutes. Please wait a little and try again.");
    }
    const { data: quotaOk, error: quotaErr } = await sb.rpc("ai_quota_ok", { _business_id: b.id });
    if (quotaErr) { console.error("AI quota check failed", quotaErr.message); throw new Error("AI is temporarily unavailable. Please try again later."); }
    if (quotaOk !== true) throw new Error("This business has reached its AI usage limit right now. Please try again later.");
    const prompt = buildRefinePrompt({ businessName: b.name, text: data.text, action: data.action, language: data.language, rating: data.rating });
    const { repairReviewText } = await import("./review-quality");
    const { resolveEffectiveReplyLanguage } = await import("./reply-integration");
    const { sanitizePublicAiError } = await import("./ai-features");
    let raw: string;
    try {
      raw = await generateText(prompt, "low", "review", { businessId: b.id, feature: "review" });
    } catch (e) {
      throw new Error(sanitizePublicAiError(e, "AI review helper is temporarily unavailable. Please try again shortly."));
    }
    const targetLanguage = data.action === "translate" ? data.language : resolveEffectiveReplyLanguage("match", data.text);
    const out = repairReviewText(raw, targetLanguage).text;
    if (!out || !reviewDraftTextFits(out)) throw new Error("The revised review must be between 1 and 4,000 characters. Please try again.");
    const { assertSafeContent } = await import("./review-safety");
    assertSafeContent(out, "review_refine");
    return { text: out };
  });

const EVENTS = [
  "review_page_view", "qr_scan", "google_open", "card_view", "landing_view",
  "whatsapp_click", "phone_click", "directions_click", "cta_click", "catalogue_view", "review_destination_click",
] as const;

export const trackEvent = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({ businessId, event: z.enum(EVENTS), source: z.string().max(60).default(""), pageId: z.string().uuid().nullable().default(null) })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const visitor = await visitorHash(`track:${data.businessId}`);
    const gate = await supabaseAdmin.rpc("bulk_qr_allow", { _visitor: visitor, _action: "track_event", _limit: 120, _minutes: 10 });
    if (gate.error || gate.data !== true) return { ok: false };
    const sb = createPublicClient();
    const { error } = await sb.rpc("track_event", {
      _business_id: data.businessId,
      _event: data.event,
      _source: cleanSource(data.source),
      ...(data.pageId ? { _page_id: data.pageId } : {}),
    });
    if (error) console.error("Tracking failed", error.message);
    return { ok: !error };
  });


export const getLandingPage = createServerFn({ method: "GET" })
  .inputValidator((d: { businessId: string; slug: string }) => ({
    businessId: businessId.parse(d.businessId),
    slug: z.string().regex(SLUG_RE).max(60).parse(d.slug),
  }))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const [page, business, customLinksRes] = await Promise.all([
      sb
        .from("landing_pages")
        .select("id, slug, title, template, language, sections, primary_cta, secondary_cta, seo_title, seo_description, og_image, noindex, updated_at")
        .eq("business_id", data.businessId)
        .eq("slug", data.slug)
        .eq("status", "published")
        .is("deleted_at", null)
        .is("archived_at", null)
        .maybeSingle(),
      // Narrow definer function: published pages open even before Business Setup is finished.
      sb.rpc("landing_page_business", { _business_id: data.businessId, _slug: data.slug }).maybeSingle(),
      sb
        .from("business_custom_links")
        .select("id, title, url, link_type, custom_type, icon, display_order, is_public, is_active, open_in_new_tab")
        .eq("business_id", data.businessId)
        .eq("is_public", true)
        .eq("is_active", true)
        .order("display_order")
        .order("created_at"),
    ]);
    if (page.error || business.error) {
      console.error("Landing page load failed", page.error?.message ?? business.error?.message);
      throw new Error("Couldn't load this page right now. Please try again.");
    }
    if (!page.data || !business.data || ["suspended", "archived", "inactive"].includes(business.data.account_status)) return null;
    // Pages close when the business's plan or demo has ended.
    const open = await sb.rpc("business_service_open", { _business_id: data.businessId });
    if (open.error || open.data !== true) return null;
    return {
      business: business.data,
      customLinks: customLinksRes.data ?? [],
      page: {
        ...page.data,
        sections: parseSections(page.data.sections),
        primary_cta: parseCta(page.data.primary_cta),
        secondary_cta: parseCta(page.data.secondary_cta),
      },
    };
  });

export type PublicLanding = NonNullable<Awaited<ReturnType<typeof getLandingPage>>>;

export const getBusinessEnquiryForm = createServerFn({ method: "GET" })
  .inputValidator((d: { businessId: string }) => ({ businessId: businessId.parse(d.businessId) }))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: pages, error } = await sb
      .from("landing_pages")
      .select("id, sections")
      .eq("business_id", data.businessId)
      .eq("status", "published")
      .is("deleted_at", null)
      .is("archived_at", null)
      .order("updated_at", { ascending: false })
      .limit(10);
    if (error) {
      console.error("getBusinessEnquiryForm failed", error.message);
      throw new Error("Couldn't load the enquiry form right now. Please try again.");
    }
    if (!pages?.length) return null;
    for (const p of pages) {
      const formSection = parseSections(p.sections).find(
        (s) => s.type === "lead_form" && s.visible && s.items.length > 0,
      );
      if (formSection) return { pageId: p.id, section: formSection };
    }
    return null;
  });

export const submitLead = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId,
        pageId: z.string().uuid().nullable(),
        source: z.string().max(60).default("landing_page"),
        campaign: z.string().max(60).default(""),
        name: z.string().trim().min(1, "Please enter your name").max(120),
        phone: z.string().trim().max(30).default(""),
        email: z.string().trim().max(255).default(""),
        interest: z.string().trim().max(200).default(""),
        message: z.string().trim().max(2000).default(""),
        preferredContact: z.enum(LEAD_CONTACT_METHODS).default(""),
        preferredTime: z.string().trim().max(80).default(""),
        answer: z.string().trim().max(500).default(""),
        question: z.string().trim().max(200).default(""),
        answers: z.record(z.string().max(200), z.string().trim().max(500)).optional(),
        consent: z.literal(true, { errorMap: () => ({ message: "Please agree to be contacted about your enquiry." }) }),
      })
      .refine((v) => (v.phone && PHONE_RE.test(v.phone)) || (v.email && EMAIL_RE.test(v.email)), {
        message: "Please enter a valid phone number or email.",
      })
      .refine((v) => !v.phone || PHONE_RE.test(v.phone), { message: "Please check the phone number." })
      .refine((v) => !v.email || EMAIL_RE.test(v.email), { message: "Please check the email address." })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const mergedAnswers: Record<string, string> = {};
    if (data.question && data.answer) {
      mergedAnswers[data.question.slice(0, 200)] = data.answer;
    }
    if (data.answers) {
      for (const [k, v] of Object.entries(data.answers).slice(0, 40)) {
        const key = k.trim().slice(0, 200);
        if (!key || key === "__proto__" || key === "constructor" || key === "prototype") continue;
        if (v) mergedAnswers[key] = v.slice(0, 500);
      }
    }
    const { data: result, error } = await sb.rpc("submit_lead", {
      _business_id: data.businessId,
      // null = enquiry not tied to a landing page (allowed by the database function)
      _page_id: data.pageId as string,
      _source: cleanSource(data.source) || "landing_page",
      _campaign: cleanSource(data.campaign),
      _name: data.name,
      _phone: data.phone,
      _email: data.email,
      _interest: data.interest,
      _message: data.message,
      _preferred_contact: data.preferredContact,
      _preferred_time: data.preferredTime,
      _answers: mergedAnswers,
      _consent: true,
      _visitor_hash: await visitorHash(data.businessId),
    });
    if (error) {
      console.error("Lead submit failed", error.message);
      throw new Error("Couldn't send your enquiry. Please try again.");
    }
    if (result === "limited") throw new Error("You've sent several enquiries in a few minutes. Please wait a little.");
    if (result === "invalid") throw new Error("Please fill in your name and a phone number or email.");
    if (result === "unavailable") throw new Error("This page isn't accepting enquiries right now.");
    return { ok: true };
  });
