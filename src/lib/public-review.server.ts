import { createPublicClient } from "./public-client.server";
import { assertPublicQrAvailable } from "./qr-lifecycle.server";
import { visitorHash } from "./visitor.server";
import { AiRequestRejected, generateText, type AiStreamHooks } from "./ai.server";
import { cleanSource } from "./growth-rules";
import { parseQrContext, qrPlace } from "./review-qr";
import { buildReviewPrompt, type PromptInput } from "./review-prompt";
import { assessReviewQuality, repairReviewText } from "./review-quality";
import { classificationLabel } from "./industry-directory";
import { loadReviewSettings } from "./review-settings.server";
import { loadReviewJourney } from "./review-journey.server";
import { canUseAiWriter, checkAnswers } from "./review-journey";
import { cleanStaffCode, teamQrStaff, verifyQrStaff, withQrStaff, type StaffLookup } from "./staff-review-link";
import { evaluateDraftUniqueness, extractClosingPhrases, extractOpeningPhrases, extractOverusedWords, extractRecurringPhrases, pickDiversity } from "./review-diversity";
import {
  aiGatePassed,
  buildStaffList,
  businessAvailability,
  confirmedStaff,
  confirmedStaffList,
  describeSelection,
  filterServicesForDepartment,
  filterServicesForGender,
  filterStaffForGender,
  formatStaffNames,
  hasEnoughToWrite,
  normalizeServiceCategory,
  normalizeServiceType,
  pickedChecklistLabels,
  resolveEffectiveServiceCategory,
  resolveEffectiveServiceType,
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
import {
  buildReviewPageConfig,
  mergeStaffServiceAttribution,
  resolveDynamicAspects,
  verifiedDynamicAspects,
} from "./review-page-config";
import { allowOneClickBypass, resolveActiveStyle, resolveReviewFor } from "./review-page-styles";
import { readPublicLocations } from "./review-locations.server";
import { NO_LOCATIONS, type ExperienceLocation } from "./review-locations";
import { savedReviewSchema } from "./review-job";
import type { ReviewGenerationInput } from "./review-generation-schema";
import { cleanOrderKeyword, normalizeOrderLabel, resolveOrderDiet, type PublicOrderReviewContext, type VerifiedOrderItem } from "./order-review";
import { revealsPrivateGuidance, UNSAFE_CONTENT_MESSAGE, unsafeContentReason } from "./review-safety";

const PUBLIC_BUSINESS_COLUMNS =
  "id, name, location, business_type, custom_business_type_name, industry_category, industry_subcategory, industry_item, custom_subcategory, google_place_id, owner_name, owner_gender, is_gender_specific, logo_url, phone, phone2, phone3, facebook, instagram, youtube, twitter, whatsapp, linkedin, maps_direction_link, manual_review_url, qr_message, setup_completed, subscription_status, demo_end_date, account_status, description, website, business_email, address, city, state, postal_code, suggest_edit_enabled";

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
  const locations = publicData.business
    ? await readPublicLocations(publicData.business.id).catch(() => NO_LOCATIONS)
    : NO_LOCATIONS;
  const settingsHash = JSON.stringify({
    s: publicData.settings,
    j: publicData.journey,
    l: {
      other: locations.allowOther,
      list: locations.locations.map((loc) => `${loc.id}:${loc.name}:${loc.type}`),
    },
  });
  const publicConfig = publicData.business
    ? buildReviewPageConfig({
        businessId: publicData.business.id,
        businessType: publicData.business.business_type,
        industryCategory: publicData.business.industry_category,
        industrySubcategory: publicData.business.industry_subcategory,
        isGenderSpecific: publicData.business.is_gender_specific,
        services: publicData.services,
        staff: publicData.team,
        checklist: publicData.checklist,
        settingsHash,
      })
    : null;
  return { ...publicData, publicConfig };
}

export type PublicCardOffer = {
  code: string;
  title: string;
  discountType: string;
  discountValue: number;
};

export type PublicCardLoyalty = {
  id: string;
  name: string;
  reward: string;
  stampsRequired: number;
};

export type PublicCardReview = {
  reviewerName: string;
  rating: number;
  text: string;
  date: string;
};

function safeReviewerDisplay(raw: string | null | undefined): string {
  const cleaned = (raw ?? "")
    .replace(/\S+@\S+\.\S+/g, "")
    .replace(/\+?\d[\d\s\-()]{6,}\d/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "Customer";
  const parts = cleaned.split(" ");
  if (parts.length === 1) return parts[0]!.slice(0, 24);
  return `${parts[0]!.slice(0, 20)} ${parts[1]!.charAt(0).toUpperCase()}.`;
}

export async function loadPublicCardBusiness(id: string) {
  const sb = createPublicClient();
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const dayAfter = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  const [business, services, customLinks, booking, shop, catalog, queue, stay] = await Promise.all([
    sb.from("businesses").select(PUBLIC_BUSINESS_COLUMNS).eq("id", id).maybeSingle(),
    sb.from("business_services").select("id, emoji, name, description, service_type, service_category, sub_services, department_id").eq("business_id", id).order("position"),
    sb.from("business_custom_links").select("id, title, url, link_type, custom_type, icon, display_order, is_public, is_active, open_in_new_tab").eq("business_id", id).eq("is_public", true).eq("is_active", true).order("display_order").order("created_at"),
    sb.rpc("booking_page", { _business_id: id }),
    sb.rpc("shop_page", { _business_id: id }),
    sb.rpc("public_catalog", { _business_id: id }),
    sb.rpc("queue_board", { _business_id: id }),
    sb.rpc("public_room_availability", { _business_id: id, _from: tomorrow, _to: dayAfter }),
  ]);
  if (business.error) {
    console.error("Public business card read failed", business.error.message);
    throw new Error("Couldn't load this business");
  }

  let activeOffer: PublicCardOffer | null = null;
  let activeLoyalty: PublicCardLoyalty | null = null;
  let publicReviews: PublicCardReview[] = [];

  if (business.data) {
    const nowMs = Date.now();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [offersRes, loyaltyRes, reviewsRes] = await Promise.all([
      supabaseAdmin
        .from("promotion_offers")
        .select("code, title, discount_type, discount_value, expires_at, max_uses, used_count")
        .eq("business_id", business.data.id)
        .eq("status", "active")
        .eq("visibility", "public")
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(10),
      supabaseAdmin
        .from("loyalty_programs")
        .select("id, name, reward, stamps_required")
        .eq("business_id", business.data.id)
        .eq("active", true)
        .eq("card_type", "stamp")
        .is("archived_at", null)
        .order("created_at", { ascending: false })
        .limit(1),
      supabaseAdmin
        .from("review_inbox")
        .select("reviewer_name, rating, review_text, review_date")
        .eq("business_id", business.data.id)
        .eq("source", "google")
        .gte("rating", 4)
        .order("review_date", { ascending: false })
        .limit(8),
    ]);

    const firstOffer = (offersRes.data ?? []).find((o) => {
      if (o.expires_at && Date.parse(o.expires_at) <= nowMs) return false;
      if (o.max_uses != null && (o.used_count ?? 0) >= o.max_uses) return false;
      return Boolean(o.code);
    });
    if (firstOffer) {
      activeOffer = {
        code: firstOffer.code,
        title: firstOffer.title,
        discountType: firstOffer.discount_type,
        discountValue: Number(firstOffer.discount_value ?? 0),
      };
    }

    const firstProgram = (loyaltyRes.data ?? [])[0];
    if (firstProgram) {
      activeLoyalty = {
        id: firstProgram.id,
        name: firstProgram.name,
        reward: firstProgram.reward,
        stampsRequired: Number(firstProgram.stamps_required ?? 0),
      };
    }

    publicReviews = (reviewsRes.data ?? [])
      .map((r) => ({
        reviewerName: safeReviewerDisplay(r.reviewer_name),
        rating: Math.min(5, Math.max(1, Number(r.rating ?? 5))),
        text: (r.review_text ?? "").replace(/\s+/g, " ").trim().slice(0, 220),
        date: r.review_date ? String(r.review_date).slice(0, 10) : "",
      }))
      .filter((r) => r.text.length >= 12)
      .slice(0, 5);
  }

  return {
    business: business.data,
    services: (services.data ?? []) as ServiceItem[],
    customLinks: customLinks.data ?? [],
    bookingEnabled: !booking.error && booking.data !== null,
    shopEnabled: !shop.error && shop.data !== null,
    orderEnabled: !catalog.error && Array.isArray(catalog.data) && catalog.data.length > 0,
    queueEnabled:
      !queue.error &&
      Array.isArray(queue.data) &&
      queue.data.some((c: unknown) => Boolean((c as { id?: string } | null)?.id)),
    stayEnabled: !stay.error && Array.isArray(stay.data) && stay.data.length > 0,
    activeOffer,
    activeLoyalty,
    publicReviews,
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
  const preVisitor = await visitorHash(data.businessId);
  const { supabaseAdmin: adminDb } = await import("@/integrations/supabase/client.server");
  const existingJob = await adminDb
    .from("review_generation_jobs")
    .select("request_id")
    .eq("request_id", data.requestKey)
    .eq("business_id", data.businessId)
    .eq("visitor_hash", preVisitor)
    .maybeSingle();
  if (existingJob.error) {
    console.error("Review job lookup failed", existingJob.error.message);
    throw new Error("Could not safely start this review request.");
  }
  let rateLimitChecked = false;
  if (!existingJob.data) {
    const preLimit = await createPublicClient().rpc("allow_ai_request", {
      _business_id: data.businessId,
      _visitor_hash: preVisitor,
    });
    if (!aiGatePassed(preLimit.data, preLimit.error)) {
      if (preLimit.error) {
        console.error("Rate limit check failed", preLimit.error.message);
        throw new Error("The review writer is temporarily unavailable. Please try again later.");
      }
      throw new Error("You've written several drafts in a few minutes. Please wait a little and try again.");
    }
    rateLimitChecked = true;
  }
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
  let configVersion = "";
  let qualityTelemetry: { score: number; humanScore: number; uniquenessScore: number; burstiness: number; wordCount: number; paragraphCount: number; warnings: string[]; repairs: string[] } | null = null;

  try {
    const preparationStarted = Date.now();
    const rawStaffNotesText = Object.values(data.staffNotes ?? {}).join(" ").trim();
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
    const visitor = preVisitor;
    const qrSource = cleanSource(data.source);
    const earlyChoiceLang = resolveWriterChoice(settings, data).language;
    // Run every independent preflight/context read concurrently so review writing starts without serial DB round-trips.
    const [open, places, quotaResult, limitResult, qr, bizMeta, qrContextRes, recentTexts, verifiedOrderBundle] = await Promise.all([
      sb.rpc("business_service_open", { _business_id: business.id }),
      readPublicLocations(business.id).catch((lookupError: unknown) => {
        if (data.locationId || data.locationOther) throw lookupError;
        return NO_LOCATIONS;
      }),
      sb.rpc("ai_quota_ok", { _business_id: business.id }),
      rateLimitChecked
        ? Promise.resolve({ data: true, error: null })
        : sb.rpc("allow_ai_request", { _business_id: business.id, _visitor_hash: visitor }),
      resolveScannedStaff(business.id, data.staffCode, data.source),
      loadBusinessSkillMeta(business.id),
      qrSource ? sb.rpc("review_qr_context", { _business_id: business.id, _src: qrSource }) : Promise.resolve({ data: null, error: null }),
      fetchRecentDraftTexts(business.id, earlyChoiceLang),
      data.orderId && data.orderToken
        ? loadVerifiedOrderWithCatalog(business.id, data.orderId, data.orderToken).catch(() => null)
        : Promise.resolve(null),
    ]);
    if (open.error || open.data !== true) throw new Error("This review page is not active right now.");
    // A QR tied to one location decides the location on the server too: whatever the browser sends, the review is
    // written for that QR's own location, and it is refused when that location can't be used.
    let lockedId: string | null = null;
    if (qrSource) {
      const { data: qrContext, error: qrContextError } = qrContextRes;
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
    const activeStyle = resolveActiveStyle(journey.pageDesign, lockedId ?? place?.id ?? null);
    const isOneClickAllowed = allowOneClickBypass(activeStyle, data.oneClick);
    if (
      !isOneClickAllowed &&
      !hasEnoughToWrite(
        data.serviceIds.length,
        data.experience,
        data.checklistIds.length + (data.experienceAspects?.length ?? 0),
        rawStaffNotesText,
      )
    ) {
      throw new Error("Pick a service or tell us a little about your visit first.");
    }
    const otherPlace = !place && !lockedId && data.locationOther && places.allowOther;
    const experienceLocation: ExperienceLocation | null = place
      ? { name: place.name, area: place.area, type: place.type, typeLabel: place.typeLabel, coverage: place.coverage }
      : otherPlace
        ? { other: true, ...(data.locationNote.trim() ? { note: data.locationNote.trim() } : {}) }
        : null;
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
    const scannedNameKey = qr.state === "ok" ? qr.staff.name.trim().toLowerCase() : "";
    const staffDepartmentId =
      qr.state === "ok" && (data.staffName ?? "").trim().toLowerCase() === scannedNameKey
        ? qr.staff.departmentId
        : undefined;
    const eligibleServices = filterServicesForGender(
      filterServicesForDepartment(services, staffDepartmentId),
      gender,
      business.is_gender_specific,
    );
    const picked = eligibleServices.filter((service) => data.serviceIds.includes(service.id));
    const { combined, subServices, primary } = describeSelection(picked, data.subServices);
    const subSet = new Set(subServices);
    const selectedGroups = picked.map((service) => ({
      service: service.name,
      items: service.sub_services.filter((item) => subSet.has(item)),
      serviceType: normalizeServiceType(service.service_type),
      serviceCategory: normalizeServiceCategory(service.service_category),
    }));
    const main = picked[0];
    const effectiveServiceType = resolveEffectiveServiceType(picked);
    const effectiveServiceCategory = resolveEffectiveServiceCategory(picked);
    const staffList = buildStaffList(business.owner_name, business.owner_gender, team);
    const mergedStaffList = qr.state === "ok" ? withQrStaff(staffList, qr.staff) : staffList;
    const effectiveStaffList = data.includeOtherGenderStaff
      ? mergedStaffList
      : filterStaffForGender(mergedStaffList, gender, business.is_gender_specific);
    const requestedStaffNames =
      data.staffNames && data.staffNames.length > 0
        ? data.staffNames
        : data.staffName
          ? [data.staffName]
          : [];
    const verifiedStaffMembers = confirmedStaffList(effectiveStaffList, requestedStaffNames);
    const staff = verifiedStaffMembers[0] ?? confirmedStaff(effectiveStaffList, data.staffName);
    const verifiedStaffNotes = mergeStaffServiceAttribution({
      verifiedStaff: verifiedStaffMembers,
      pickedServices: picked,
      staffServiceMap: data.staffServiceMap,
      existingNotes: data.staffNotes,
    });
    const verifiedRawStaffNotes: Record<string, string> = {};
    for (const m of verifiedStaffMembers) {
      const clean = Object.entries(data.staffNotes ?? {}).find(
        ([k]) => k.trim().toLowerCase() === m.name.trim().toLowerCase(),
      )?.[1]?.trim();
      if (clean) verifiedRawStaffNotes[m.name] = clean;
    }
    const dbTicked = pickedChecklistLabels(checklist, data.checklistIds, picked.map((service) => service.id));
    const allowedDynamic = resolveDynamicAspects({
      businessType: business.business_type,
      industryCategory: bizMeta.industryCategory || business.industry_category,
      industrySubcategory: business.industry_subcategory,
      industryItem: business.industry_item,
      customSubcategory: business.custom_subcategory,
      selectedServices: picked,
      selectedSubServices: subServices,
      ownerChecklist: checklist.filter(
        (c) => !c.service_id || picked.some((s) => s.id === c.service_id),
      ),
      maxItems: 24,
    });
    const dynamicTicked = verifiedDynamicAspects(data.experienceAspects, allowedDynamic);
    const ticked = [...new Set([...dbTicked, ...dynamicTicked])];
    const verifiedOrderedItems: string[] = [];
    const verifiedOrderedMeta: VerifiedOrderItem[] = [];
    if (verifiedOrderBundle && Array.isArray(data.orderedItems)) {
      const seenOrd = new Set<string>();
      for (const rawItem of data.orderedItems) {
        const cleanItem = rawItem.trim().slice(0, 100);
        const norm = normalizeOrderLabel(cleanItem);
        if (!norm || seenOrd.has(norm)) continue;
        const allowed = verifiedOrderBundle.allowedItems.get(norm);
        if (!allowed) continue;
        seenOrd.add(norm);
        verifiedOrderedItems.push(allowed.name);
        verifiedOrderedMeta.push(allowed);
      }
    }
    const verifiedOrderKeywords: string[] = [];
    if (Array.isArray(data.orderKeywords)) {
      const tickedNorm = new Set(ticked.map((t) => normalizeOrderLabel(t)));
      const seenKw = new Set<string>();
      for (const rawKw of data.orderKeywords) {
        const kw = cleanOrderKeyword(rawKw);
        if (!kw || unsafeContentReason(kw)) continue;
        const norm = normalizeOrderLabel(kw);
        if (!norm || seenKw.has(norm) || tickedNorm.has(norm)) continue;
        seenKw.add(norm);
        verifiedOrderKeywords.push(kw);
        if (verifiedOrderKeywords.length >= 12) break;
      }
    }
    const pickedAndSubNorms = new Set([
      ...picked.map((s) => normalizeOrderLabel(s.name)),
      ...subServices.map((s) => normalizeOrderLabel(s)),
    ]);
    const extraOrderedForPrompt = verifiedOrderedItems.filter((item) => !pickedAndSubNorms.has(normalizeOrderLabel(item)));
    const orderedDiet = resolveOrderDiet(verifiedOrderedMeta);
    const combinedServiceCategory =
      !orderedDiet
        ? effectiveServiceCategory
        : !effectiveServiceCategory || effectiveServiceCategory === "General" || effectiveServiceCategory === orderedDiet
          ? orderedDiet
          : "Veg & Non-Veg";
    const verifiedStaffNotesText = Object.values(verifiedRawStaffNotes).join(" ").trim();
    if (
      !isOneClickAllowed &&
      !hasEnoughToWrite(
        picked.length + verifiedOrderedItems.length,
        data.experience,
        ticked.length + verifiedOrderKeywords.length,
        verifiedStaffNotesText,
      )
    ) {
      throw new Error("Pick a service or tell us a little about your visit first.");
    }
    const reviewFor = journey.pageDesign?.custom.askReviewFor
      ? resolveReviewFor({
          mode: data.reviewForMode,
          relation: data.reviewForRelation,
          note: data.reviewForNote,
        })
      : null;
    const oneClickCfg = journey.pageDesign?.oneClick;
    const effectiveRequested = isOneClickAllowed && oneClickCfg
      ? {
          language: data.language,
          tone: oneClickCfg.defaultTone || data.tone,
          length: oneClickCfg.defaultLength || data.length,
        }
      : data;
    const choice = resolveWriterChoice(settings, effectiveRequested);
    const input: PromptInput = {
      businessName: business.name,
      location: business.location,
      businessType: business.business_type,
      customBusinessType: business.custom_business_type_name,
      industryLabel: classificationLabel(business),
      isGenderSpecific: business.is_gender_specific,
      reviewerGender: gender,
      ...(reviewFor ? { reviewFor } : {}),
      rating: data.rating,
      serviceName: main?.name ?? (picked.length === 0 ? (verifiedOrderedItems[0] ?? "") : ""),
      mainItem: primary || (picked.length === 0 ? (verifiedOrderedItems[0] ?? "") : ""),
      combinedServices: combined || (picked.length === 0 ? verifiedOrderedItems.join(", ") : ""),
      selectedGroups,
      serviceType: effectiveServiceType,
      serviceCategory: combinedServiceCategory,
      staff,
      ...(verifiedStaffMembers.length > 0 ? { staffMembers: verifiedStaffMembers } : {}),
      ...(Object.keys(verifiedStaffNotes).length > 0 ? { staffNotes: verifiedStaffNotes } : {}),
      experience: data.experience,
      language: choice.language,
      tone: choice.tone,
      length: choice.length,
      checklist: ticked,
      ...(extraOrderedForPrompt.length > 0 ? { orderedItems: extraOrderedForPrompt } : {}),
      ...(verifiedOrderBundle?.order.mode ? { orderMode: verifiedOrderBundle.order.mode } : {}),
      ...(verifiedOrderKeywords.length > 0 ? { orderKeywords: verifiedOrderKeywords } : {}),
      ...(checked.answers.length > 0 ? { journeyAnswers: checked.answers } : {}),
      customInstructions,
      allowedAngles: settings.angles,
      experienceLocation,
      ...(isOneClickAllowed ? { oneClick: true } : {}),
    };
    preparationMs = Date.now() - preparationStarted;

    // Owner guidance is private: when there is any, the text is checked before the visitor sees it, so it is not streamed.
    const hasPrivateGuidance = customInstructions.trim().length > 0;
    const onDelta = (text: string): boolean => {
      if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt;
      if (hasPrivateGuidance || !stream) return false;
      stream.onDelta(text);
      return true;
    };
    const streamHooks: AiStreamHooks = {
      onDelta,
      ...(stream?.signal ? { signal: stream.signal } : {}),
      onRoute: (info) => { provider = info.provider; model = info.model; stream?.onRoute?.(info); },
    };
    const ignoreFactWords = [
      business.name,
      business.location,
      ...picked.map((s) => s.name),
      ...subServices,
      ...verifiedOrderedItems,
      ...ticked,
      ...verifiedOrderKeywords,
      ...verifiedStaffMembers.map((m) => m.name),
    ];
    const recentDiversity = summarizeRecentDrafts(recentTexts, ignoreFactWords);
    configVersion = buildReviewPageConfig({
      businessId: business.id,
      businessType: business.business_type,
      industryCategory: bizMeta.industryCategory || business.industry_category,
      industrySubcategory: business.industry_subcategory,
      isGenderSpecific: business.is_gender_specific,
      services,
      staff: staffList,
      checklist,
    }).configVersion;
    const isMultiService = selectedGroups.reduce((n, g) => n + (g.items.length || 1), 0) > 1;
    const issueSourceText = [
      data.experience,
      ticked.join(" "),
      verifiedStaffNotesText,
      checked.answers.map((a) => a.answer).join(" "),
    ].join(" ");
    const hasIssue =
      data.rating <= 3 ||
      /\b(late|delay|slow|wait|issue|problem|cold|dirty|rude|missing|broken|wrong|fix|resolved|concern|unhappy)\b/i.test(issueSourceText);
    const plan = pickDiversity(Math.random, undefined, {
      hasStaff: verifiedStaffMembers.length > 0 || Boolean(staff),
      isMultiService,
      hasIssue,
    });
    const prompt = buildReviewPrompt({
      ...input,
      ...(bizMeta.industryCategory ? { industryCategory: bizMeta.industryCategory } : {}),
      ...(bizMeta.operatingStructures.length ? { operatingStructures: bizMeta.operatingStructures } : {}),
      diversity: plan,
      avoidOpenings: recentDiversity.openings,
      avoidClosings: recentDiversity.closings,
      avoidPhrases: recentDiversity.phrases,
      avoidWords: recentDiversity.words,
    });
    const draftId = crypto.randomUUID();
    const token = crypto.randomUUID();
    const staffNoteSummary = verifiedStaffMembers
      .map((m) => {
        const clean = verifiedRawStaffNotes[m.name];
        return clean && !data.experience.toLowerCase().includes(clean.toLowerCase())
          ? `About ${m.name}: ${clean}`
          : "";
      })
      .filter(Boolean)
      .join(" | ");
    const savedExperience = [data.experience.trim(), staffNoteSummary].filter(Boolean).join(" — ").slice(0, 1000);
    const payload = {
      id: draftId, client_token: token, business_id: business.id, rating: data.rating,
      services: picked.map(service => service.name),
      sub_services: [...new Set([...subServices, ...verifiedOrderedItems])],
      staff_name: formatStaffNames(verifiedStaffMembers.length > 0 ? verifiedStaffMembers : staff ? [staff] : []), language: choice.language, tone: choice.tone,
      length: choice.length, experience: savedExperience,
      checklist: [...new Set([...ticked, ...verifiedOrderKeywords])],
      similarity: 0, draft: "", source: cleanSource(data.source), answers: checked.answers,
      // Snapshot kept with the draft so reports survive a renamed or removed location; the note is unverified customer text.
      location_id: place?.id ?? "", location_name: place?.name ?? "", location_type: place ? place.type : otherPlace ? "other" : "",
      location_note: otherPlace ? data.locationNote : "",
    };
    const prepared = await claim.db.from("review_generation_jobs").update({ draft_payload: payload }).eq("request_id", claim.requestId).eq("status", "running");
    if (prepared.error) throw new Error("Couldn't safely prepare this review. No AI request was started.");
    const generationStarted = Date.now();
    const rawWritten = await generateText(prompt, "low", "review", {
      businessId: business.id, feature: "review", requestKey: data.requestKey,
      onRequestClaim: async key => {
        const linked = await claim.db.from("review_generation_jobs").update({ ai_request_key: key }).eq("request_id", claim.requestId).eq("status", "running").select("request_id").maybeSingle();
        if (linked.error || !linked.data) throw new Error("Couldn't safely link this review for recovery. No AI request was started.");
      },
      singleAttempt: true, onProviderStart: () => { inferenceStarted = true; }, stream: streamHooks,
    });
    generationMs = Date.now() - generationStarted;
    // Deterministic repair + script enforcement + quality telemetry (zero extra AI calls).
    const repaired = repairReviewText(rawWritten, choice.language);
    const review = repaired.text;
    const expectedItems = subServices.length > 0 ? subServices : picked.map((s) => s.name);
    const expectedStaff = verifiedStaffMembers.map((m) => m.name);
    const report = assessReviewQuality({
      text: review,
      language: choice.language,
      length: choice.length,
      expectedItems,
      expectedStaff,
      staffNotes: verifiedRawStaffNotes,
      scriptProblem: repaired.scriptProblem,
    });
    const uniqueness = evaluateDraftUniqueness(review, recentDiversity.recentTexts);
    qualityTelemetry = {
      score: report.score,
      humanScore: report.humanScore,
      uniquenessScore: uniqueness.uniquenessScore,
      burstiness: report.burstiness,
      wordCount: report.wordCount,
      paragraphCount: report.paragraphCount,
      warnings: [...report.warnings, ...uniqueness.reasons],
      repairs: repaired.repairs,
    };
    if (repaired.repairs.length || repaired.scriptProblem || report.warnings.length) {
      console.warn("review_quality_check", JSON.stringify({ language: choice.language, length: choice.length, ...qualityTelemetry }));
    }
    if (!review || !reviewDraftTextFits(review)) throw new Error("The original review could not be saved. Check its status before trying again.");
    const unsafe = unsafeContentReason(review) ?? (revealsPrivateGuidance(review, customInstructions) ? "private_guidance" : null);
    if (unsafe) {
      // Never show or save it; close the job so recovery cannot bring it back.
      console.warn("ai_output_blocked", JSON.stringify({ where: "review", reason: unsafe }));
      const { error: failErr } = await claim.db.from("review_generation_jobs").update({ status: "failed", error: UNSAFE_CONTENT_MESSAGE, updated_at: new Date().toISOString() }).eq("request_id", claim.requestId).eq("status", "running");
      if (failErr) console.error("Failed to mark unsafe review job failed", failErr.message);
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
    try {
      const { error: updateErr } = await claim.db.from("review_generation_jobs").update({ status: uncertain ? "unknown" : "failed", error: uncertain ? "The original request needs recovery. No new generation has been started." : (error instanceof Error ? error.message : "Could not start writing."), updated_at: new Date().toISOString() }).eq("request_id", claim.requestId).eq("status", "running");
      if (updateErr) console.error("Failed to update review job status", updateErr.message);
    } catch (updateErr) {
      console.error("Failed to update review job status", updateErr instanceof Error ? updateErr.message : updateErr);
    }
    throw error;
  } finally {
    console.info("review_generation_performance", JSON.stringify({
      requestId: claim.requestId,
      businessId: data.businessId,
      ...(configVersion ? { configVersion } : {}),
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
      ...(qualityTelemetry ? { quality: qualityTelemetry } : {}),
    }));
  }
}

async function loadBusinessSkillMeta(businessId: string): Promise<{ operatingStructures: string[]; industryCategory: string }> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("businesses")
      .select("operating_structures, industry_category")
      .eq("id", businessId)
      .maybeSingle();
    if (error || !data) return { operatingStructures: [], industryCategory: "" };
    const operatingStructures = Array.isArray(data.operating_structures)
      ? data.operating_structures.filter((x): x is string => typeof x === "string" && x.trim().length > 0)
      : [];
    const industryCategory = typeof data.industry_category === "string" ? data.industry_category.trim() : "";
    return { operatingStructures, industryCategory };
  } catch {
    return { operatingStructures: [], industryCategory: "" };
  }
}

async function fetchRecentDraftTexts(businessId: string, language: string): Promise<string[]> {
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("review_drafts")
      .select("draft")
      .eq("business_id", businessId)
      .eq("language", language)
      .neq("draft", "")
      .gte("created_at", new Date(Date.now() - 90 * 86_400_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(30);
    if (error) {
      console.warn("Recent draft diversity read failed", error.message);
      return [];
    }
    return (data ?? []).map((r) => r.draft ?? "");
  } catch (err) {
    console.warn("Recent draft diversity load error", err instanceof Error ? err.message : err);
    return [];
  }
}

function summarizeRecentDrafts(
  texts: string[],
  ignoreWords: readonly string[] = [],
): { openings: string[]; closings: string[]; phrases: string[]; words: string[]; recentTexts: string[] } {
  if (!texts.length) return { openings: [], closings: [], phrases: [], words: [], recentTexts: [] };
  return {
    openings: extractOpeningPhrases(texts, 15),
    closings: extractClosingPhrases(texts, 10),
    phrases: extractRecurringPhrases(texts, 14),
    words: extractOverusedWords(texts, 12, ignoreWords),
    recentTexts: texts,
  };
}

async function similarityOf(sb: ReturnType<typeof createPublicClient>, businessId: string, text: string) {
  const { data, error } = await sb.rpc("draft_similarity", { _business_id: businessId, _text: text });
  if (error) console.error("Similarity check failed", error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return { textSim: Number(row?.text_sim ?? 0), openingSim: Number(row?.opening_sim ?? 0) };
}

/** Server-side lookup of a business's public theme (including active published Enterprise Theme Studio tokens) so SSR and client navigation match on frame 0. */
export async function loadPublicBusinessTheme(key: string) {
  const cleanKey = key.trim();
  if (!cleanKey) return null;
  const { resolveBusinessThemeWithCatalog, resolveEnterpriseBusinessTheme } = await import("./theme-catalog");
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { asUntypedDb } = await import("./untyped-db");
    const db = asUntypedDb(supabaseAdmin);

    const [policyRes, bizByIdRes] = await Promise.all([
      db
        .from<{ palette: string; mode: string; enforce: boolean }>("platform_theme_policy")
        .select("palette, mode, enforce")
        .maybeSingle(),
      db
        .from<{ id: string }>("businesses")
        .select("id")
        .eq("id", cleanKey)
        .is("deleted_at", null)
        .maybeSingle(),
    ]);

    let resolvedBizId = bizByIdRes.data?.id ?? null;
    if (!resolvedBizId) {
      const bizByBidRes = await db
        .from<{ id: string }>("businesses")
        .select("id")
        .eq("bid", cleanKey)
        .is("deleted_at", null)
        .maybeSingle();
      resolvedBizId = bizByBidRes.data?.id ?? null;
    }

    if (policyRes.data?.enforce === true) {
      return resolveEnterpriseBusinessTheme({ policy: policyRes.data });
    }

    if (!resolvedBizId) {
      return resolveEnterpriseBusinessTheme({ policy: policyRes.data ?? null });
    }

    const [btRes, customRes] = await Promise.all([
      db
        .from<{ palette: string; mode: string }>("business_themes")
        .select("palette, mode")
        .eq("business_id", resolvedBizId)
        .maybeSingle(),
      db
        .from<{
          surface_target: string;
          status: string;
          is_active: boolean;
          mode: string;
          tokens: Record<string, unknown>;
        }>("business_custom_themes")
        .select("surface_target, status, is_active, mode, tokens")
        .eq("business_id", resolvedBizId)
        .eq("status", "published")
        .eq("is_active", true)
        .in("surface_target", ["all", "customer_portal"])
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    return resolveEnterpriseBusinessTheme({
      policy: policyRes.data ?? null,
      businessTheme: btRes.data ?? null,
      customTheme: customRes.data ?? null,
    });
  } catch (err) {
    console.warn("Enterprise theme read failed, falling back to RPC", err instanceof Error ? err.message : err);
    const sb = createPublicClient();
    const { data, error } = await sb.rpc("public_business_theme", { _key: cleanKey });
    if (error) {
      console.error("Public business theme read failed", error.message);
      return null;
    }
    return resolveBusinessThemeWithCatalog(data);
  }
}

async function loadVerifiedOrderWithCatalog(
  businessId: string,
  orderId: string,
  token: string,
): Promise<{ order: PublicOrderReviewContext; allowedItems: Map<string, VerifiedOrderItem> } | null> {
  const { orderTokenMatches } = await import("./order-token.server");
  if (!(await orderTokenMatches(orderId, token))) return null;
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { asUntypedDb } = await import("./untyped-db");
  const db = asUntypedDb(supabaseAdmin);

  const [ordRes, shopOrdRes, invRes, quoteRes, projRes, projSessRes, shootRes, catRes, prodRes] =
    await Promise.all([
      db
        .from<{
          id: string;
          business_id: string;
          order_no?: number | string | null;
          mode?: string | null;
          order_type?: string | null;
          table_label?: string | null;
          items?: unknown;
          created_at?: string | null;
        }>("customer_orders")
        .select("id, business_id, order_no, mode, order_type, table_label, items, created_at")
        .eq("id", orderId)
        .eq("business_id", businessId)
        .maybeSingle(),
      db
        .from<{
          id: string;
          business_id: string;
          number?: string | null;
          fulfilment?: string | null;
          items?: unknown;
          created_at?: string | null;
        }>("shop_orders")
        .select("id, business_id, number, fulfilment, items, created_at")
        .eq("id", orderId)
        .eq("business_id", businessId)
        .maybeSingle(),
      db
        .from<{
          id: string;
          business_id: string;
          number?: string | null;
          kind?: string | null;
          status?: string | null;
          items?: unknown;
          created_at?: string | null;
        }>("invoices")
        .select("id, business_id, number, kind, status, items, created_at")
        .eq("id", orderId)
        .eq("business_id", businessId)
        .maybeSingle(),
      db
        .from<{
          id: string;
          business_id: string;
          number?: string | null;
          title?: string | null;
          status?: string | null;
          items?: unknown;
          created_at?: string | null;
        }>("quotations")
        .select("id, business_id, number, title, status, items, created_at")
        .eq("id", orderId)
        .eq("business_id", businessId)
        .maybeSingle(),
      db
        .from<{
          id: string;
          business_id: string;
          number?: string | null;
          name?: string | null;
          status?: string | null;
          created_at?: string | null;
        }>("projects")
        .select("id, business_id, number, name, status, created_at")
        .eq("id", orderId)
        .eq("business_id", businessId)
        .maybeSingle(),
      db
        .from<{
          session_name?: string | null;
          session_type?: string | null;
          categories?: string[] | null;
          deliverables?: string[] | null;
        }>("universal_project_sessions")
        .select("session_name, session_type, categories, deliverables")
        .eq("business_id", businessId)
        .eq("project_id", orderId),
      db
        .from<{
          id: string;
          business_id: string;
          title?: string | null;
          package_id?: string | null;
          status?: string | null;
          created_at?: string | null;
        }>("studio_shoots")
        .select("id, business_id, title, package_id, status, created_at")
        .eq("id", orderId)
        .eq("business_id", businessId)
        .maybeSingle(),
      db
        .from<{
          name?: string | null;
          category?: string | null;
          diet?: string | null;
          spice_level?: string | null;
          menu_window?: string | null;
        }>("catalog_items")
        .select("name, category, diet, spice_level, menu_window")
        .eq("business_id", businessId),
      db
        .from<{
          id: string;
          name?: string | null;
          category?: string | null;
        }>("products")
        .select("id, name, category")
        .eq("business_id", businessId),
    ]);

  const custOrd = ordRes.error ? null : ordRes.data;
  const shopOrd = !custOrd && !shopOrdRes.error ? shopOrdRes.data : null;
  const invOrd =
    !custOrd &&
    !shopOrd &&
    !invRes.error &&
    invRes.data &&
    invRes.data.kind !== "credit_note" &&
    invRes.data.status !== "draft" &&
    invRes.data.status !== "voided"
      ? invRes.data
      : null;
  const quoteOrd =
    !custOrd &&
    !shopOrd &&
    !invOrd &&
    !quoteRes.error &&
    quoteRes.data &&
    !["rejected", "expired"].includes(String(quoteRes.data.status ?? ""))
      ? quoteRes.data
      : null;
  const projOrd =
    !custOrd &&
    !shopOrd &&
    !invOrd &&
    !quoteOrd &&
    !projRes.error &&
    projRes.data &&
    projRes.data.status !== "cancelled"
      ? projRes.data
      : null;
  const shootOrd =
    !custOrd &&
    !shopOrd &&
    !invOrd &&
    !quoteOrd &&
    !projOrd &&
    !shootRes.error &&
    shootRes.data &&
    shootRes.data.status !== "cancelled"
      ? shootRes.data
      : null;

  if (!custOrd && !shopOrd && !invOrd && !quoteOrd && !projOrd && !shootOrd) return null;

  const catalogByNorm = new Map<string, VerifiedOrderItem>();
  for (const c of catRes.data ?? []) {
    const clean = String(c.name ?? "").trim();
    const norm = normalizeOrderLabel(clean);
    if (!norm) continue;
    catalogByNorm.set(norm, {
      name: clean,
      qty: 1,
      ...(c.diet ? { diet: String(c.diet) } : {}),
      ...(c.category ? { category: String(c.category) } : {}),
      ...(c.spice_level ? { spiceLevel: String(c.spice_level) } : {}),
      ...(c.menu_window ? { menuWindow: String(c.menu_window) } : {}),
    });
  }
  const productById = new Map<string, VerifiedOrderItem>();
  for (const p of prodRes.data ?? []) {
    const clean = String(p.name ?? "").trim();
    const norm = normalizeOrderLabel(clean);
    if (!norm) continue;
    const itemMeta: VerifiedOrderItem = {
      name: clean,
      qty: 1,
      ...(p.category ? { category: String(p.category) } : {}),
    };
    productById.set(p.id, itemMeta);
    if (!catalogByNorm.has(norm)) catalogByNorm.set(norm, itemMeta);
  }

  const allowedItems = new Map<string, VerifiedOrderItem>(catalogByNorm);
  const items: VerifiedOrderItem[] = [];

  if (custOrd || shopOrd || invOrd) {
    const rawItems = custOrd
      ? Array.isArray(custOrd.items)
        ? custOrd.items
        : []
      : shopOrd
        ? Array.isArray(shopOrd.items)
          ? shopOrd.items
          : []
        : Array.isArray(invOrd?.items)
          ? invOrd.items
          : [];
    for (const it of rawItems) {
      if (!it || typeof it !== "object") continue;
      const rec = it as Record<string, unknown>;
      const productId = String(rec["product_id"] ?? rec["id"] ?? "").trim();
      const prod = productId ? productById.get(productId) : undefined;
      const rawName = String(rec["name"] ?? rec["title"] ?? rec["description"] ?? prod?.name ?? "").trim();
      const cleanName = rawName.slice(0, 100);
      const norm = normalizeOrderLabel(cleanName);
      if (!norm) continue;
      const cat = catalogByNorm.get(norm) ?? prod;
      const entry: VerifiedOrderItem = {
        name: cleanName,
        qty: Math.max(1, Number(rec["qty"] ?? 1) || 1),
        ...(typeof rec["diet"] === "string" && rec["diet"] ? { diet: rec["diet"] } : cat?.diet ? { diet: cat.diet } : {}),
        ...(cat?.category ? { category: cat.category } : {}),
        ...(cat?.spiceLevel ? { spiceLevel: cat.spiceLevel } : {}),
        ...(cat?.menuWindow ? { menuWindow: cat.menuWindow } : {}),
      };
      items.push(entry);
      allowedItems.set(norm, entry);
    }
  } else {
    const { extractSessionReviewItems } = await import("./multi-session-quote");
    let extracted: { name: string; qty: number; category?: string }[] = [];
    if (quoteOrd) {
      extracted = extractSessionReviewItems({ quoteItems: quoteOrd.items });
    } else if (projOrd) {
      const projSessions = projSessRes.error ? [] : (projSessRes.data ?? []);
      extracted = extractSessionReviewItems({ projectSessions: projSessions });
      if (extracted.length === 0 && projOrd.name?.trim()) {
        extracted = [{ name: projOrd.name.trim(), qty: 1 }];
      }
    } else if (shootOrd) {
      const [pkgRes, crewRes] = await Promise.all([
        shootOrd.package_id
          ? db
              .from<{ name?: string | null; deliverables?: string | null }>("studio_packages")
              .select("name, deliverables")
              .eq("business_id", businessId)
              .eq("id", shootOrd.package_id)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        db
          .from<{ meta?: Record<string, unknown> | null }>("industry_module_records")
          .select("meta")
          .eq("business_id", businessId)
          .eq("record_type", "shoot_crew")
          .eq("meta->>shoot_id", shootOrd.id),
      ]);
      const crewRoles: string[] = [];
      let shootCategory = "";
      for (const row of crewRes.error ? [] : (crewRes.data ?? [])) {
        const meta = row.meta ?? {};
        if (!shootCategory && typeof meta["shoot_category"] === "string") {
          shootCategory = meta["shoot_category"];
        }
        if (typeof meta["role_category"] === "string") {
          crewRoles.push(meta["role_category"]);
        }
      }
      extracted = extractSessionReviewItems({
        shootTitle: pkgRes.data?.name || shootOrd.title || "",
        shootCategory,
        shootDeliverables: pkgRes.data?.deliverables ?? "",
        crewRoles,
      });
    }
    for (const ex of extracted) {
      const norm = normalizeOrderLabel(ex.name);
      if (!norm) continue;
      const cat = catalogByNorm.get(norm);
      const entry: VerifiedOrderItem = {
        name: ex.name,
        qty: ex.qty,
        ...(cat?.diet ? { diet: cat.diet } : {}),
        ...(ex.category ? { category: ex.category } : cat?.category ? { category: cat.category } : {}),
      };
      items.push(entry);
      allowedItems.set(norm, entry);
    }
  }

  if (custOrd) {
    return {
      order: {
        orderId: custOrd.id,
        orderNo: Number(custOrd.order_no ?? 0),
        mode: String(custOrd.mode || custOrd.order_type || "dine_in"),
        tableLabel: String(custOrd.table_label ?? ""),
        createdAt: String(custOrd.created_at ?? ""),
        items,
      },
      allowedItems,
    };
  }

  if (shopOrd) {
    const parsedShopNo = Number(String(shopOrd.number ?? "").replace(/\D+/g, "")) || 0;
    return {
      order: {
        orderId: shopOrd.id,
        orderNo: parsedShopNo,
        mode: String(shopOrd.fulfilment || "delivery"),
        tableLabel: "",
        createdAt: String(shopOrd.created_at ?? ""),
        items,
      },
      allowedItems,
    };
  }

  if (invOrd) {
    const parsedInvNo = Number(String(invOrd.number ?? "").replace(/\D+/g, "")) || 0;
    return {
      order: {
        orderId: invOrd.id,
        orderNo: parsedInvNo,
        mode: "invoice",
        tableLabel: "",
        createdAt: String(invOrd.created_at ?? ""),
        items,
      },
      allowedItems,
    };
  }

  if (quoteOrd) {
    const parsedQuoteNo = Number(String(quoteOrd.number ?? "").replace(/\D+/g, "")) || 0;
    return {
      order: {
        orderId: quoteOrd.id,
        orderNo: parsedQuoteNo,
        mode: "quotation",
        tableLabel: "",
        createdAt: String(quoteOrd.created_at ?? ""),
        items,
      },
      allowedItems,
    };
  }

  if (projOrd) {
    const parsedProjNo = Number(String(projOrd.number ?? "").replace(/\D+/g, "")) || 0;
    return {
      order: {
        orderId: projOrd.id,
        orderNo: parsedProjNo,
        mode: "multi_day_project",
        tableLabel: "",
        createdAt: String(projOrd.created_at ?? ""),
        items,
      },
      allowedItems,
    };
  }

  return {
    order: {
      orderId: shootOrd!.id,
      orderNo: 0,
      mode: "shoot",
      tableLabel: "",
      createdAt: String(shootOrd!.created_at ?? ""),
      items,
    },
    allowedItems,
  };
}

export async function loadPublicOrderReviewContext(
  businessId: string,
  orderId: string,
  token: string,
): Promise<PublicOrderReviewContext | null> {
  const bundle = await loadVerifiedOrderWithCatalog(businessId, orderId, token).catch(() => null);
  return bundle ? bundle.order : null;
}