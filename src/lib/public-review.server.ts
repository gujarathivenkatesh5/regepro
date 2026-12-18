import { createPublicClient } from "./public-client.server";
import { enforceScript } from "./language-script";
import { assertPublicQrAvailable } from "./qr-lifecycle.server";
import { visitorHash } from "./visitor.server";
import { AiRequestRejected, generateText, type AiStreamHooks } from "./ai.server";
import { cleanSource } from "./growth-rules";
import { parseQrContext, qrPlace } from "./review-qr";
import { buildReviewPrompt, cleanReviewText, type PromptInput } from "./review-prompt";
import { loadReviewSettings } from "./review-settings.server";
import { loadReviewJourney } from "./review-journey.server";
import { canSendPrivateFeedback, canUseAiWriter, checkAnswers, checkPrivateFeedback, stepFor } from "./review-journey";
import { cleanStaffCode, teamQrStaff, verifyQrStaff, type StaffLookup } from "./staff-review-link";
import { pickDiversity } from "./review-diversity";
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
  type AccountStatus,
  type ChecklistItem,
  type Gender,
  type ServiceItem,
  type StaffMember,
  type SubscriptionStatus,
} from "./review-rules";
import { claimReviewJob } from "./review-job.server";
import { readPublicLocations } from "./review-locations.server";
import { NO_LOCATIONS, type ExperienceLocation } from "./review-locations";
import { savedReviewSchema } from "./review-job";
import type { ReviewGenerationInput } from "./review-generation-schema";

const PUBLIC_BUSINESS_COLUMNS =
  "id, name, location, business_type, custom_business_type_name, industry_category, industry_subcategory, industry_item, custom_subcategory, google_place_id, owner_name, owner_gender, is_gender_specific, logo_url, phone, phone2, phone3, facebook, instagram, youtube, twitter, whatsapp, linkedin, default_social, maps_direction_link, manual_review_url, qr_message, setup_completed, subscription_status, demo_end_date, account_status, description, website, business_email, address, city, state, postal_code, suggest_edit_enabled";

async function loadReviewContext(id: string) {
  const sb = createPublicClient();
  const [businessResult, team, services, checklist, settings, journey] = await Promise.all([
    sb.from("businesses").select(PUBLIC_BUSINESS_COLUMNS).eq("id", id).maybeSingle(),
    sb.from("business_team").select("name, gender, role").eq("business_id", id).order("position"),
    sb.from("business_services").select("id, emoji, name, description, service_type, service_category, sub_services, department_id").eq("business_id", id).order("position"),
    sb.from("checklist_items").select("id, section, label, service_id, enabled").eq("business_id", id).eq("enabled", true).order("position"),
    loadReviewSettings(id),
    loadReviewJourney(id),
  ]);
  if (businessResult.error) {
    console.error("Public review profile read failed", businessResult.error.message);
    throw new Error("Couldn't load this business");
  }
  const { customInstructions, ...publicSettings } = settings;
  return {
    business: businessResult.data,
    team: (team.data ?? []) as StaffMember[],
    services: (services.data ?? []) as ServiceItem[],
    checklist: (checklist.data ?? []) as ChecklistItem[],
    settings: publicSettings,
    journey,
    customInstructions,
  };
}

export async function loadPublicBusiness(id: string) {
  const { customInstructions: _private, ...publicData } = await loadReviewContext(id);
  return publicData;
}

export async function loadPublicCardBusiness(id: string) {
  const sb = createPublicClient();
  const [business, services, customLinks, booking] = await Promise.all([
    sb.from("businesses").select(PUBLIC_BUSINESS_COLUMNS).eq("id", id).maybeSingle(),
    sb.from("business_services").select("id, emoji, name, description, service_type, service_category, sub_services, department_id").eq("business_id", id).order("position"),
    sb.from("business_custom_links").select("id, title, url, link_type, custom_type, icon, display_order, is_public, is_active, open_in_new_tab").eq("business_id", id).eq("is_public", true).eq("is_active", true).order("display_order").order("created_at"),
    sb.rpc("booking_page", { _business_id: id }),
  ]);
  if (business.error) {
    console.error("Public business card read failed", business.error.message);
    throw new Error("Couldn't load this business");
  }
  return {
    business: business.data,
    services: (services.data ?? []) as ServiceItem[],
    customLinks: customLinks.data ?? [],
    bookingEnabled: booking.data !== null,
  };
}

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

export async function resolveScannedStaff(businessId: string, staffCode: unknown, src: unknown): Promise<StaffLookup> {
  await assertPublicQrAvailable(businessId, src);
  if (staffCode) return lookupQrStaff(businessId, staffCode);
  const source = typeof src === "string" ? src.trim().toLowerCase() : "";
  if (!/^[a-z0-9-]{2,40}$/.test(source)) return { state: "none" };
  const { data, error } = await createPublicClient().rpc("review_qr_team_staff", { _business_id: businessId, _src: source });
  if (error) {
    console.error("Staff review QR lookup failed", error.message);
    return { state: "error" };
  }
  return teamQrStaff(data) ?? { state: "none" };
}

export type ReviewGenerationStream = AiStreamHooks & { onReset?: () => void };

export async function generateReviewDraft(data: ReviewGenerationInput, stream?: ReviewGenerationStream) {
  const claim = await claimReviewJob(data);
  if (!claim.claimed) {
    if (claim.job.status === "succeeded") return savedReviewSchema.parse(claim.job.result);
    if (claim.job.status === "generated") {
      const saved = await claim.db.rpc("finish_review_generation", { _request_id: claim.requestId });
      if (saved.error) throw new Error("Your review was written but could not be saved. Check its status without generating again.");
      return savedReviewSchema.parse(saved.data);
    }
    throw new Error("This request is already running or needs recovery. Do not generate it again.");
  }
  let inferenceStarted = false;
  let provider = "";
  let model = "";
  const startedAt = Date.now();
  let firstTokenMs: number | null = null;
  let preparationMs = 0;
  let generationMs = 0;
  let similarityMs = 0;
  let persistenceMs = 0;
  let outcome: "ok" | "failed" | "unknown" = "failed";

  try {
    const preparationStarted = Date.now();
    if (!hasEnoughToWrite(data.serviceIds.length, data.experience, data.checklistIds.length)) {
      throw new Error("Pick a service or tell us a little about your visit first.");
    }
    const { business, team, services, checklist, settings, journey, customInstructions } = await loadReviewContext(data.businessId);
    if (!business) throw new Error("Business not found");
    if (!canUseAiWriter(journey, data.rating)) {
      throw new Error("The review writer isn't available for this rating. You can still post on Google.");
    }
    const checked = checkAnswers(journey, data.rating, data.answers);
    if (!checked.ok) throw new Error(checked.error);
    const availability = businessAvailability(
      business.subscription_status as SubscriptionStatus,
      business.demo_end_date,
      new Date(),
      business.account_status as AccountStatus,
    );
    if (!availability.available) throw new Error("This review page is not active right now.");

    const sb = createPublicClient();
    const visitor = await visitorHash(business.id);
    // The chosen location is re-read from the business's own visible list; a client-sent ID alone is never trusted.
    // A failed lookup only blocks a customer who actually chose a location; everyone else continues as before locations existed.
    const places = await readPublicLocations(business.id).catch((lookupError: unknown) => {
      if (data.locationId || data.locationOther) throw lookupError;
      return NO_LOCATIONS;
    });
    const [quotaResult, limitResult, qr] = await Promise.all([
      sb.rpc("ai_quota_ok", { _business_id: business.id }),
      sb.rpc("allow_ai_request", { _business_id: business.id, _visitor_hash: visitor }),
      resolveScannedStaff(business.id, data.staffCode, data.source),
    ]);
    // A QR tied to one location decides the location on the server too: whatever the browser sends, the review is
    // written for that QR's own location, and it is refused when that location can't be used.
    const qrSource = cleanSource(data.source);
    let lockedId: string | null = null;
    if (qrSource) {
      const { data: qrContext, error: qrContextError } = await sb.rpc("review_qr_context", { _business_id: business.id, _src: qrSource });
      if (qrContextError) throw new Error("We couldn't check this QR code. Please try again.");
      const lock = qrPlace(parseQrContext(qrContext), places);
      if (lock.blocked) throw new Error("The location this QR code belongs to isn't taking reviews right now.");
      lockedId = lock.locked?.kind === "location" ? lock.locked.id : null;
    }
    const wantedId = lockedId ?? data.locationId;
    const place = wantedId
      ? places.locations.find((l) => l.id === wantedId) ?? null
      : !data.locationOther && places.locations.length === 1 && !places.allowOther ? places.locations[0] ?? null : null;
    if (wantedId && !place) throw new Error("That location is no longer available. Please choose again and tap Write.");
    const otherPlace = !place && !lockedId && data.locationOther && places.allowOther;
    const experienceLocation: ExperienceLocation | null = place
      ? { name: place.name, area: place.area, type: place.type, typeLabel: place.typeLabel, coverage: place.coverage }
      : otherPlace ? { other: true } : null;
    const { data: quotaOk, error: quotaError } = quotaResult;
    if (!aiGatePassed(quotaOk, quotaError)) {
      if (quotaError) { console.error("AI quota check failed", quotaError.message); throw new Error("The review writer is temporarily unavailable. You can still write your review yourself on Google."); }
      throw new Error("The review writer has reached this month's limit for this business. You can still write your review yourself on Google.");
    }
    const { data: allowed, error: limitError } = limitResult;
    if (!aiGatePassed(allowed, limitError)) {
      if (limitError) { console.error("Rate limit check failed", limitError.message); throw new Error("The review writer is temporarily unavailable. Please try again later."); }
      throw new Error("You've written several drafts in a few minutes. Please wait a little and try again.");
    }

    const gender = data.gender as Gender;
    const staffDepartmentId = qr.state === "ok" && data.staffName === qr.staff.name ? qr.staff.departmentId : undefined;
    const eligibleServices = filterServicesForGender(
      filterServicesForDepartment(services, staffDepartmentId),
      gender,
      business.is_gender_specific,
    );
    const picked = eligibleServices.filter((service) => data.serviceIds.includes(service.id));
    const { combined, subServices, primary } = describeSelection(picked, data.subServices);
    const main = picked[0];
    const staffList: StaffMember[] = [
      ...(business.owner_name ? [{ name: business.owner_name, gender: business.owner_gender, role: "Owner" }] : []),
      ...team,
    ];
    const staff = qr.state === "ok" && data.staffName === qr.staff.name
      ? { name: qr.staff.name, gender: "", role: qr.staff.designation }
      : confirmedStaff(staffList, data.staffName);
    const ticked = pickedChecklistLabels(checklist, data.checklistIds, picked.map((service) => service.id));
    const choice = resolveWriterChoice(settings, data);
    const input: PromptInput = {
      businessName: business.name,
      location: business.location,
      businessType: business.business_type,
      isGenderSpecific: business.is_gender_specific,
      reviewerGender: gender,
      rating: data.rating,
      serviceName: main?.name ?? "",
      mainItem: primary,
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
      experienceLocation,
    };
    preparationMs = Date.now() - preparationStarted;

    // Owner guidance is private: when there is any, the text is checked before the visitor sees it, so it is not streamed.
    const hasPrivateGuidance = customInstructions.trim().length > 0;
    const onDelta = (text: string) => {
      if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt;
      if (!hasPrivateGuidance) stream?.onDelta(text);
    };
    const streamHooks: AiStreamHooks = {
      onDelta,
      ...(stream?.signal ? { signal: stream.signal } : {}),
      onRoute: (info) => { provider = info.provider; model = info.model; stream?.onRoute?.(info); },
    };
    const plan = pickDiversity();
    const prompt = buildReviewPrompt({ ...input, diversity: plan });
    const draftId = crypto.randomUUID();
    const token = crypto.randomUUID();
    const payload = {
      id: draftId, client_token: token, business_id: business.id, rating: data.rating,
      services: picked.map(service => service.name), sub_services: subServices,
      staff_name: staff?.name ?? "", language: choice.language, tone: choice.tone,
      length: choice.length, experience: data.experience, checklist: ticked,
      similarity: 0, draft: "", source: cleanSource(data.source), answers: checked.answers,
      // Snapshot kept with the draft so reports survive a renamed or removed location; the note is unverified customer text.
      location_id: place?.id ?? "", location_name: place?.name ?? "", location_type: place ? place.type : otherPlace ? "other" : "",
      location_note: otherPlace ? data.locationNote : "",
    };
    const prepared = await claim.db.from("review_generation_jobs").update({ draft_payload: payload }).eq("request_id", claim.requestId).eq("status", "running");
    if (prepared.error) throw new Error("Couldn't safely prepare this review. No AI request was started.");
    const generationStarted = Date.now();
    const written = cleanReviewText(await generateText(prompt, "low", "review", {
      businessId: business.id, feature: "review", requestKey: data.requestKey,
      onRequestClaim: async key => {
        const linked = await claim.db.from("review_generation_jobs").update({ ai_request_key: key }).eq("request_id", claim.requestId).eq("status", "running").select("request_id").maybeSingle();
        if (linked.error || !linked.data) throw new Error("Couldn't safely link this review for recovery. No AI request was started.");
      },
      singleAttempt: true, onProviderStart: () => { inferenceStarted = true; }, stream: streamHooks,
    }));
    generationMs = Date.now() - generationStarted;
    // Script check without another AI call: stray native letters in English-letter styles are
    // spelled out, letters from the wrong Indian script are moved into the right one.
    const scriptCheck = enforceScript(written, choice.language);
    const review = scriptCheck.text;
    if (scriptCheck.changed || scriptCheck.problem) {
      console.warn("review_script_check", JSON.stringify({ language: choice.language, changed: scriptCheck.changed, problem: scriptCheck.problem }));
    }
    if (!review || !reviewDraftTextFits(review)) throw new Error("The original review could not be saved. Check its status before trying again.");
    const { unsafeContentReason, UNSAFE_CONTENT_MESSAGE, revealsPrivateGuidance } = await import("./review-safety");
    const unsafe = unsafeContentReason(review) ?? (revealsPrivateGuidance(review, customInstructions) ? "private_guidance" : null);
    if (unsafe) {
      // Never show or save it; close the job so recovery cannot bring it back.
      console.warn("ai_output_blocked", JSON.stringify({ where: "review", reason: unsafe }));
      await claim.db.from("review_generation_jobs").update({ status: "failed", error: UNSAFE_CONTENT_MESSAGE, updated_at: new Date().toISOString() }).eq("request_id", claim.requestId).eq("status", "running");
      throw new Error(UNSAFE_CONTENT_MESSAGE);
    }
    const similarityStarted = Date.now();
    const similarity = await similarityOf(sb, business.id, review);
    similarityMs = Date.now() - similarityStarted;
    payload.draft = review;
    payload.similarity = Math.round(similarity.textSim * 1000) / 1000;
    const persistenceStarted = Date.now();
    const staged = await claim.db.from("review_generation_jobs").update({ status: "generated", provider, draft_payload: payload, updated_at: new Date().toISOString() }).eq("request_id", claim.requestId).eq("status", "running");
    if (staged.error) throw new Error("Your review was written but its recovery record could not be saved. Do not generate again.");
    const saved = await claim.db.rpc("finish_review_generation", { _request_id: claim.requestId });
    persistenceMs = Date.now() - persistenceStarted;
    if (saved.error) throw new Error("Your review was written but could not be saved. Check its status to save it without generating again.");
    outcome = "ok";
    return savedReviewSchema.parse(saved.data);
  } catch (error) {
    const uncertain = inferenceStarted && !(error instanceof AiRequestRejected);
    outcome = uncertain ? "unknown" : "failed";
    await claim.db.from("review_generation_jobs").update({ status: uncertain ? "unknown" : "failed", error: uncertain ? "The original request needs recovery. No new generation has been started." : (error instanceof Error ? error.message : "Could not start writing."), updated_at: new Date().toISOString() }).eq("request_id", claim.requestId).eq("status", "running");
    throw error;
  } finally {
    console.info("review_generation_performance", JSON.stringify({
      requestId: claim.requestId,
      businessId: data.businessId,
      provider, model,
      startedAt: new Date(startedAt).toISOString(),
      completedAt: new Date().toISOString(),
      outcome,
      totalMs: Date.now() - startedAt,
      preparationMs,
      firstTokenMs,
      generationMs,
      similarityMs,
      persistenceMs,
    }));
  }
}

type PrivateFeedbackInput = {
  businessId: string;
  rating: number;
  gender: Gender;
  email: string;
  phone: string;
  consent: boolean;
  service: string;
  source?: string;
  comments: string;
  answers: Record<string, string>;
  staffCode?: string | null;
};

export async function submitPrivateFeedbackDraft(data: PrivateFeedbackInput) {
  const { business, journey } = await loadReviewContext(data.businessId);
  if (!business) throw new Error("Business not found");
  const availability = businessAvailability(
    business.subscription_status as SubscriptionStatus,
    business.demo_end_date,
    new Date(),
    business.account_status as AccountStatus,
  );
  if (!availability.available) throw new Error("This review page is not active right now.");
  const step = stepFor(journey, data.rating);
  if (!step || !canSendPrivateFeedback(journey, data.rating)) throw new Error("Private feedback isn't available for this rating.");
  const problem = checkPrivateFeedback(step, data);
  if (problem) throw new Error(problem);
  const checked = checkAnswers(journey, data.rating, data.answers);
  if (!checked.ok) throw new Error(checked.error);
  if (!data.comments && !checked.answers.length) throw new Error("Please write a few words or answer a question.");
  const hideContact = step.contact === "hidden";
  const qr = await resolveScannedStaff(data.businessId, data.staffCode, data.source);
  const { error } = await createPublicClient().from("feedback").insert({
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
}

async function similarityOf(sb: ReturnType<typeof createPublicClient>, businessId: string, text: string) {
  const { data, error } = await sb.rpc("draft_similarity", { _business_id: businessId, _text: text });
  if (error) console.error("Similarity check failed", error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return { textSim: Number(row?.text_sim ?? 0), openingSim: Number(row?.opening_sim ?? 0) };
}