// Non-invasive public Review Page Configuration & Dynamic Aspect Loader.
// Uses only the publishable-key client (RLS-enforced public columns only) and wraps
// src/lib/review-page-config.ts without modifying the restored AI review/reply generators.
import { loadReviewJourney } from "./review-journey.server";
import { loadReviewSettings } from "./review-settings.server";
import { createPublicClient } from "./public-client.server";
import { NO_LOCATIONS } from "./review-locations";
import { readPublicLocations } from "./review-locations.server";
import {
  buildReviewPageConfig,
  resolveDynamicAspects,
  type DynamicAspectOption,
  type ReviewPageConfig,
} from "./review-page-config";
import type { ChecklistItem, ServiceItem, StaffMember } from "./review-rules";

export type PublicReviewConfigResponse = {
  config: ReviewPageConfig;
  dynamicAspects: DynamicAspectOption[];
};

/**
 * Loads the authoritative public review configuration fingerprint, related offering IDs,
 * and dynamic category/service experience highlights for an active public business.
 * Exposes zero private owner, billing, customer, or instruction fields.
 */
export async function loadPublicReviewConfig(id: string): Promise<PublicReviewConfigResponse | null> {
  const sb = createPublicClient();
  const [bizRes, teamRes, svcRes, checklistRes, locations, fullSettings, journey] = await Promise.all([
    sb
      .from("businesses")
      .select("id, business_type, industry_category, industry_subcategory, industry_item, custom_subcategory, is_gender_specific")
      .eq("id", id)
      .maybeSingle(),
    sb.from("business_team").select("name, gender, role").eq("business_id", id).order("position"),
    sb
      .from("business_services")
      .select("id, emoji, name, description, service_type, service_category, sub_services, department_id")
      .eq("business_id", id)
      .order("position"),
    sb
      .from("checklist_items")
      .select("id, section, label, service_id, enabled")
      .eq("business_id", id)
      .eq("enabled", true)
      .order("position"),
    readPublicLocations(id).catch(() => NO_LOCATIONS),
    loadReviewSettings(id),
    loadReviewJourney(id),
  ]);
  if (bizRes.error) {
    console.error("Public review config read failed", bizRes.error.message);
    throw new Error("Couldn't load review configuration");
  }
  const biz = bizRes.data;
  if (!biz) return null;

  const { customInstructions: _private, ...publicSettings } = fullSettings;
  const services = (svcRes.data ?? []) as ServiceItem[];
  const staff = (teamRes.data ?? []) as StaffMember[];
  const checklist = (checklistRes.data ?? []) as ChecklistItem[];
  const settingsHash = JSON.stringify({
    s: publicSettings,
    j: journey,
    l: {
      other: locations.allowOther,
      list: locations.locations.map((loc) => `${loc.id}:${loc.name}:${loc.type}`),
    },
  });

  const config = buildReviewPageConfig({
    businessId: biz.id,
    businessType: biz.business_type,
    industryCategory: biz.industry_category,
    industrySubcategory: biz.industry_subcategory,
    isGenderSpecific: biz.is_gender_specific,
    services,
    staff,
    checklist,
    settingsHash,
  });
  const dynamicAspects = resolveDynamicAspects({
    businessType: biz.business_type,
    industryCategory: biz.industry_category,
    industrySubcategory: biz.industry_subcategory,
    industryItem: biz.industry_item,
    customSubcategory: biz.custom_subcategory,
    selectedServices: services,
    ownerChecklist: checklist,
    maxItems: 24,
  });

  return { config, dynamicAspects };
}
