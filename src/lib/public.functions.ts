import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { visitorHash } from "./visitor.server";
import { cleanSource } from "./growth-rules";
import { isValidBid, normaliseBid } from "./bid";
import { generateText } from "./ai.server";
import { buildReviewPrompt, cleanReviewText, type PromptInput } from "./review-prompt";
import { loadReviewSettings } from "./review-settings.server";
import { loadReviewJourney } from "./review-journey.server";
import { canSendPrivateFeedback, canUseAiWriter, checkAnswers, checkPrivateFeedback, stepFor } from "./review-journey";
import { cleanStaffCode, teamQrStaff, verifyQrStaff, type StaffLookup } from "./staff-review-link";
import { isTooSimilar, pickDiversity, shingleSimilarity } from "./review-diversity";
import {
  aiGatePassed,
  businessAvailability,
  confirmedStaff,
  describeSelection,
  filterServicesForDepartment,
  filterServicesForGender,
  hasEnoughToWrite,
  pickedChecklistLabels,
  resolveWriterChoice,
  reviewDraftTextFits,
  REVIEW_LANGUAGES,
  type AccountStatus,
  type ChecklistItem,
  REVIEW_LENGTHS_OPTIONS,
  REVIEW_TONES,
  type Gender,
  type ReviewLength,
  type ReviewTone,
  type ServiceItem,
  type StaffMember,
  type SubscriptionStatus,
} from "./review-rules";

const businessIdSchema = z.string().regex(BUSINESS_ID_RE, "Invalid business ID");

const PUBLIC_BUSINESS_COLUMNS =
  "id, name, location, business_type, custom_business_type_name, industry_category, industry_subcategory, industry_item, custom_subcategory, google_place_id, owner_name, owner_gender, is_gender_specific, logo_url, phone, phone2, phone3, facebook, instagram, youtube, twitter, whatsapp, linkedin, maps_direction_link, manual_review_url, qr_message, setup_completed, subscription_status, demo_end_date, account_status, description, website, business_email, address, city, state, postal_code";

async function loadBusiness(id: string) {
  const sb = createPublicClient();
  const [b, team, services, checklist, settings, journey, customLinksRes, bookingRes] = await Promise.all([
    sb.from("businesses").select(PUBLIC_BUSINESS_COLUMNS).eq("id", id).maybeSingle(),
    sb.from("business_team").select("name, gender, role").eq("business_id", id).order("position"),
    sb
      .from("business_services")
      .select("id, emoji, name, description, service_type, service_category, sub_services, department_id")
      .eq("business_id", id)
      .order("position"),
    sb.from("checklist_items").select("id, section, label, service_id, enabled").eq("business_id", id).eq("enabled", true).order("position"),
    loadReviewSettings(id),
    loadReviewJourney(id),
    sb
      .from("business_custom_links")
      .select("id, title, url, link_type, custom_type, icon, display_order, is_public, is_active, open_in_new_tab")
      .eq("business_id", id)
      .eq("is_public", true)
      .eq("is_active", true)
      .order("display_order")
      .order("created_at"),
    sb.from("booking_settings").select("enabled").eq("business_id", id).maybeSingle(),
  ]);
  if (b.error) throw new Error("Couldn't load this business");
  const { customInstructions, ...publicSettings } = settings;
  return {
    business: b.data,
    team: (team.data ?? []) as StaffMember[],
    services: (services.data ?? []) as ServiceItem[],
    checklist: (checklist.data ?? []) as ChecklistItem[],
    customLinks: customLinksRes.data ?? [],
    bookingEnabled: bookingRes.data?.enabled === true,
    // Customer-facing choices only; the owner's custom instructions stay on the server.
    settings: publicSettings,
    // The owner's customer journey (messages, questions, per-star screens). Holds nothing private.
    journey,
    customInstructions,
  };
}

async function loadPublicBusiness(id: string) {
  const { customInstructions: _private, ...rest } = await loadBusiness(id);
  return rest;
}

export type PublicBusiness = Awaited<ReturnType<typeof loadPublicBusiness>>;

/** Short BID links (/review/BIZ-…, /b/BIZ-…) resolve to the business's internal ID. */
export const resolveBid = createServerFn({ method: "GET" })
  .inputValidator((d: { bid: string }) => {
    const bid = normaliseBid(d.bid);
    if (!isValidBid(bid)) throw new Error("Invalid business link");
    return { bid };
  })
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: row, error } = await sb.from("businesses").select("id").eq("bid", data.bid).maybeSingle();
    if (error) {
      console.error("BID lookup failed", error.message);
      throw new Error("Couldn't open this link. Please try again.");
    }
    return { id: row?.id ?? null };
  });

export const getPublicBusiness = createServerFn({ method: "GET" })
  .inputValidator((d: { id: string }) => ({ id: businessIdSchema.parse(d.id) }))
  .handler(async ({ data }) => loadPublicBusiness(data.id));

/** Look up a scanned staff QR code for this business; never returns a different staff member. */
async function lookupQrStaff(businessId: string, rawCode: unknown): Promise<StaffLookup> {
  if (rawCode === undefined || rawCode === null || rawCode === "") return { state: "none" };
  const code = cleanStaffCode(rawCode);
  if (!code) return { state: "invalid" };
  const { data: page, error } = await createPublicClient().rpc("appreciation_page", { _code: code });
  if (error) {
    console.error("Staff QR lookup failed", error.message);
    return { state: "error" };
  }
  return verifyQrStaff(page as Parameters<typeof verifyQrStaff>[0], businessId, code);
}

/**
 * Who a scanned QR points to: an employee QR (`?staff=<code>`) first, otherwise a staff review QR from
 * "Staff QR & invitations" (`?src=<code>`), resolved by the database for this business only.
 */
async function resolveScannedStaff(businessId: string, staffCode: unknown, src: unknown): Promise<StaffLookup> {
  const { assertPublicQrAvailable } = await import("./qr-lifecycle.server");
  await assertPublicQrAvailable(businessId, src);
  if (staffCode) return lookupQrStaff(businessId, staffCode);
  const s = typeof src === "string" ? src.trim().toLowerCase() : "";
  if (!/^[a-z0-9-]{2,40}$/.test(s)) return { state: "none" };
  const { data, error } = await createPublicClient().rpc("review_qr_team_staff", { _business_id: businessId, _src: s });
  if (error) {
    console.error("Staff review QR lookup failed", error.message);
    return { state: "error" };
  }
  return teamQrStaff(data) ?? { state: "none" };
}

export const getReviewStaff = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema, code: z.string().max(40).optional(), src: z.string().max(60).optional() }).parse(d))
  .handler(async ({ data }) => resolveScannedStaff(data.businessId, data.code, data.src));

export const getPublicReviewDestinations = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema, destinationId: z.string().uuid().optional() }).parse(d))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: destinations, error } = await sb.rpc("public_review_destinations", {
      _business_id: data.businessId,
      ...(data.destinationId ? { _destination_id: data.destinationId } : {}),
    });
    if (error) {
      console.error("Public review destination lookup failed", error.message);
      throw new Error("Couldn't load this business's review links.");
    }
    return destinations ?? [];
  });

export const getPublicReviewQrDestination = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema, code: z.string().regex(/^[a-z0-9-]{2,40}$/) }).parse(d))
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: rows, error } = await sb.rpc("public_review_qr_destination", { _business_id: data.businessId, _code: data.code });
    if (error) {
      console.error("Review QR lookup failed", error.message);
      return null;
    }
    const row = rows?.[0];
    return row ? { valid: true, destinationId: row.destination_id } : { valid: false, destinationId: null };
  });

const answersSchema = z.record(z.string().max(40), z.string().max(500)).default({});

const toneIds = REVIEW_TONES.map((t) => t.id) as [ReviewTone, ...ReviewTone[]];
const lengthIds = REVIEW_LENGTHS_OPTIONS.map((l) => l.id) as [ReviewLength, ...ReviewLength[]];

export const generateReview = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: businessIdSchema,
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
        answers: answersSchema,
        requestKey: z.string().max(80).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    if (!hasEnoughToWrite(data.serviceIds.length, data.experience, data.checklistIds.length)) {
      throw new Error("Pick a service or tell us a little about your visit first.");
    }
    const { business, team, services, checklist, settings, journey, customInstructions } = await loadBusiness(data.businessId);
    if (!business) throw new Error("Business not found");
    if (!canUseAiWriter(journey, data.rating)) {
      throw new Error("The review writer isn't available for this rating. You can still post on Google.");
    }
    const checked = checkAnswers(journey, data.rating, data.answers);
    if (!checked.ok) throw new Error(checked.error);
    const avail = businessAvailability(
      business.subscription_status as SubscriptionStatus,
      business.demo_end_date,
      new Date(),
      business.account_status as AccountStatus,
    );
    if (!avail.available) throw new Error("This review page is not active right now.");

    const sb = createPublicClient();
    const vHash = await visitorHash(business.id);
    const [quotaRes, limitRes, qr] = await Promise.all([
      sb.rpc("ai_quota_ok", { _business_id: business.id }),
      sb.rpc("allow_ai_request", { _business_id: business.id, _visitor_hash: vHash }),
      resolveScannedStaff(business.id, data.staffCode, data.source),
    ]);
    const { data: quotaOk, error: quotaErr } = quotaRes;
    if (!aiGatePassed(quotaOk, quotaErr)) {
      if (quotaErr) { console.error("AI quota check failed", quotaErr.message); throw new Error("The review writer is temporarily unavailable. You can still write your review yourself on Google."); }
      throw new Error("The review writer has reached this month's limit for this business. You can still write your review yourself on Google.");
    }
    const { data: allowed, error: limitErr } = limitRes;
    if (!aiGatePassed(allowed, limitErr)) {
      if (limitErr) { console.error("Rate limit check failed", limitErr.message); throw new Error("The review writer is temporarily unavailable. Please try again later."); }
      throw new Error("You've written several drafts in a few minutes. Please wait a little and try again.");
    }

    const gender = data.gender as Gender;
    const staffDeptId = qr.state === "ok" && data.staffName === qr.staff.name ? qr.staff.departmentId : undefined;
    // Only services that belong to this business, fit the scanned staff's department, and fit the chosen gender.
    const eligible = filterServicesForGender(
      filterServicesForDepartment(services, staffDeptId),
      gender,
      business.is_gender_specific,
    );
    const picked = eligible.filter((s) => data.serviceIds.includes(s.id));
    const { combined, subServices } = describeSelection(picked, data.subServices);
    const main = picked[0];

    const staffList: StaffMember[] = [
      ...(business.owner_name ? [{ name: business.owner_name, gender: business.owner_gender, role: "Owner" }] : []),
      ...team,
    ];
    const staff =
      qr.state === "ok" && data.staffName === qr.staff.name
        ? { name: qr.staff.name, gender: "", role: qr.staff.designation }
        : confirmedStaff(staffList, data.staffName);
    // Only checklist options that belong to this business and fit the chosen services.
    const ticked = pickedChecklistLabels(checklist, data.checklistIds, picked.map((s) => s.id));
    // The owner decides which languages/styles customers may pick; anything else falls back to their defaults.
    const choice = resolveWriterChoice(settings, data);

    const input: PromptInput = {
      businessName: business.name,
      location: business.location,
      businessType: business.business_type,
      isGenderSpecific: business.is_gender_specific,
      reviewerGender: gender,
      rating: data.rating,
      serviceName: main?.name ?? "",
      combinedServices: combined,
      serviceType: main?.service_type ?? "",
      serviceCategory: main?.service_category ?? "",
      staff,
      experience: data.experience,
      language: choice.language,
      tone: choice.tone,
      length: choice.length,
      checklist: ticked,
      customInstructions,
      allowedAngles: settings.angles,
    };

    // Diversity engine: each draft gets its own opening/structure/closing plan; if it still comes out too
    // close to this business's recent drafts, rewrite once with every dimension changed and keep the more distinct one.
    const plan = pickDiversity();
    let review = cleanReviewText(
      await generateText(buildReviewPrompt({ ...input, diversity: plan }), "low", "review", {
        businessId: business.id,
        feature: "review",
        ...(data.requestKey ? { requestKey: data.requestKey } : {}),
      }),
    );
    let sim = await similarityOf(sb, business.id, review);
    if (isTooSimilar(sim)) {
      const retry = cleanReviewText(
        await generateText(buildReviewPrompt({ ...input, diversity: pickDiversity(Math.random, plan), avoidDraft: review }), "low", "review", { businessId: business.id, feature: "review" }),
      );
      const retrySim = await similarityOf(sb, business.id, retry);
      if (retrySim.textSim + retrySim.openingSim < sim.textSim + sim.openingSim && shingleSimilarity(retry, review) < 0.8) {
        review = retry;
        sim = retrySim;
      }
    }
    if (!review || !reviewDraftTextFits(review)) throw new Error("The review draft is too long to save. Try a shorter review.");

    // Saved as a draft (not as feedback, and not as a published review).
    const draftId = crypto.randomUUID();
    const token = crypto.randomUUID();
    const { error } = await sb.from("review_drafts").insert({
      id: draftId,
      client_token: token,
      business_id: business.id,
      rating: data.rating,
      services: picked.map((s) => s.name.slice(0, 200)),
      sub_services: subServices,
      staff_name: staff?.name ?? "",
      language: choice.language,
      tone: choice.tone,
      length: choice.length,
      experience: data.experience,
      checklist: ticked,
      similarity: Math.round(sim.textSim * 1000) / 1000,
      draft: review,
      source: cleanSource(data.source),
      answers: checked.answers,
    });
    if (error) console.error("Saving review draft failed", error.message);

    return { review, draftId: error ? null : draftId, token: error ? null : token };
  });

async function similarityOf(sb: ReturnType<typeof createPublicClient>, businessId: string, text: string) {
  const { data, error } = await sb.rpc("draft_similarity", { _business_id: businessId, _text: text });
  if (error) console.error("Similarity check failed", error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return { textSim: Number(row?.text_sim ?? 0), openingSim: Number(row?.opening_sim ?? 0) };
}

export const approveReviewDraft = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        draftId: z.string().uuid(),
        token: z.string().uuid(),
        finalText: z.string().trim().min(1).refine(reviewDraftTextFits, "Review text must not exceed 4,000 characters"),
        googleOpened: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const sb = createPublicClient();
    const { data: ok, error } = await sb.rpc("mark_review_draft", {
      _id: data.draftId,
      _token: data.token,
      _final_text: data.finalText,
      _google_opened: data.googleOpened,
    });
    if (error) console.error("Marking review draft failed", error.message);
    return { ok: ok === true };
  });

export const submitPrivateFeedback = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z
      .object({
        businessId: businessIdSchema,
        rating: z.number().int().min(1).max(5),
        gender: z.enum(["Male", "Female", ""]),
        email: z.string().trim().max(255),
        phone: z.string().trim().max(30),
        consent: z.boolean(),
        service: z.string().trim().max(200),
        source: z.string().max(60).optional(),
        comments: z.string().trim().max(3000),
        answers: answersSchema,
        staffCode: z.string().max(40).nullable().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { business, journey } = await loadBusiness(data.businessId);
    if (!business) throw new Error("Business not found");
    const avail = businessAvailability(
      business.subscription_status as SubscriptionStatus,
      business.demo_end_date,
      new Date(),
      business.account_status as AccountStatus,
    );
    if (!avail.available) throw new Error("This review page is not active right now.");
    const step = stepFor(journey, data.rating);
    if (!step || !canSendPrivateFeedback(journey, data.rating)) {
      throw new Error("Private feedback isn't available for this rating.");
    }
    // The owner's rules for this rating: minimum length, contact details, required questions.
    const problem = checkPrivateFeedback(step, data);
    if (problem) throw new Error(problem);
    const checked = checkAnswers(journey, data.rating, data.answers);
    if (!checked.ok) throw new Error(checked.error);
    if (!data.comments && !checked.answers.length) throw new Error("Please write a few words or answer a question.");
    const hideContact = step.contact === "hidden";

    // Feedback from a staff QR is saved under that staff member only after the code is re-verified for this business.
    const qr = await resolveScannedStaff(data.businessId, data.staffCode, data.source);
    const sb = createPublicClient();
    const { error } = await sb.from("feedback").insert({
      business_id: data.businessId,
      kind: "private",
      ...(qr.state === "ok" ? { staff_name: qr.staff.name } : {}),
      rating: data.rating,
      email: hideContact ? "" : data.email,
      phone: hideContact ? "" : data.phone,
      consent_contact: hideContact ? false : data.consent || step.contact === "required",
      comments: data.comments,
      gender: data.gender,
      service: data.service || "General",
      source: cleanSource(data.source),
      answers: checked.answers,
    });
    if (error) throw new Error("Couldn't send your feedback. Please try again.");
    return { ok: true, submittedAt: new Date().toISOString() };
  });
