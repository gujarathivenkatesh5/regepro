import { reviewGenerationInputSchema } from "./review-generation-schema";
import { BUSINESS_ID_RE } from "@/lib/business-id";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createPublicClient } from "./public-client.server";
import { readDefaultReviewPlatform } from "./review-default-platform.server";
import { visitorHash } from "./visitor.server";
import { cleanSource } from "./growth-rules";
import { cleanQrPublicId, parseQrContext, parseQrResolved, type QrResolved } from "./review-qr";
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
  "id, name, location, business_type, custom_business_type_name, industry_category, industry_subcategory, industry_item, custom_subcategory, google_place_id, owner_name, owner_gender, is_gender_specific, logo_url, phone, phone2, phone3, facebook, instagram, youtube, twitter, whatsapp, linkedin, default_social, maps_direction_link, manual_review_url, qr_message, setup_completed, subscription_status, demo_end_date, account_status, description, website, business_email, address, city, state, postal_code";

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

/** Active, customer-visible locations only (name, area, type); throws on a failed read and the page treats that as "no locations". */
export const getPublicReviewLocations = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema }).parse(d))
  .handler(async ({ data }) => {
    const { readPublicLocations } = await import("./review-locations.server");
    return readPublicLocations(data.businessId);
  });

/** Which location the QR behind a review link belongs to (active QR codes only). A failed read is "no QR context". */
export const getReviewQrContext = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ businessId: businessIdSchema, src: z.string().regex(/^[a-z0-9-]{2,40}$/) }).parse(d))
  .handler(async ({ data }) => {
    const { data: ctx, error } = await createPublicClient().rpc("review_qr_context", { _business_id: data.businessId, _src: data.src });
    if (error) {
      console.error("Review QR context lookup failed", error.message);
      throw new Error("Couldn't check this QR code. Please try again.");
    }
    return parseQrContext(ctx);
  });

/** Permanent QR link (/qr/<code>): records the request and says which page to open. Returns no private business data. */
export const resolveReviewQr = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ code: z.string().max(40) }).parse(d))
  .handler(async ({ data }): Promise<QrResolved> => {
    const code = cleanQrPublicId(data.code);
    if (!code) return { state: "not_found" };
    const { data: res, error } = await createPublicClient().rpc("resolve_review_qr", { _public_id: code });
    if (error) {
      console.error("Review QR resolve failed", error.message);
      return { state: "error" };
    }
    return parseQrResolved(res);
  });

export const getDefaultReviewPlatform = createServerFn({ method: "GET" }).handler(async () => readDefaultReviewPlatform());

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
  .inputValidator((input: unknown) => reviewGenerationInputSchema.parse(input))
  .handler(async ({ data }) => {
    const { generateReviewDraft } = await import("./public-review.server");
    return generateReviewDraft(data);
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
        locationLabel: z.string().trim().max(160).optional(),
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
    // Also closes once a paid period has ended.
    const open = await createPublicClient().rpc("business_service_open", { _business_id: data.businessId });
    if (open.error || open.data !== true) throw new Error("This review page is not active right now.");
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
    const locNote = data.locationLabel ? `\n\nLocation: ${data.locationLabel}` : "";
    const finalComments = (data.comments + locNote).slice(0, 3000);
    const { error } = await sb.from("feedback").insert({
      business_id: data.businessId,
      kind: "private",
      ...(qr.state === "ok" ? { staff_name: qr.staff.name } : {}),
      rating: data.rating,
      email: hideContact ? "" : data.email,
      phone: hideContact ? "" : data.phone,
      consent_contact: hideContact ? false : data.consent || step.contact === "required",
      comments: finalComments,
      gender: data.gender,
      service: data.service || "General",
      source: cleanSource(data.source),
      answers: checked.answers,
    });
    if (error) throw new Error("Couldn't send your feedback. Please try again.");
    return { ok: true, submittedAt: new Date().toISOString() };
  });
