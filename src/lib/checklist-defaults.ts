// Starter experience checklists for ALL 28 business types. Owners and the admin can change
// everything; these are only offered when the owner presses "Add starter options".

const GENERIC = ["Professional service", "Friendly staff", "Clear explanation", "Quick service", "Value for money", "Clean place"];

export const DEFAULT_CHECKLISTS: Record<string, string[]> = {
  photography_videography: ["Great photos", "Creative ideas", "Natural candid moments", "Clean editing", "Comfortable shoot", "On-time delivery"],
  healthcare_wellness: ["Clear explanation", "Short waiting time", "Caring & polite staff", "Clean facility", "Easy appointment", "Smooth billing"],
  food_beverage: ["Fresh & tasty food", "Good portion size", "Quick & polite service", "Cleanliness", "Ambience", "Value for money", "Neat packaging / delivery"],
  retail_ecommerce: ["Good product quality", "Wide selection", "Helpful staff", "Easy billing / checkout", "Fair prices", "On-time delivery"],
  business_professional_services: ["Clear & practical advice", "Accurate documentation", "Transparent fees", "Responsive follow-up", "Completed on schedule", "Professional team"],
  education_coaching: ["Clear teaching", "Useful study material", "Helpful doubt clearing", "Personal attention", "Good facilities", "Visible progress"],
  automotive: ["Work done right", "Accurate fault diagnosis", "On-time delivery", "Fair pricing", "Clear explanation of repairs", "Friendly service advisor"],
  jewelry_accessories: ["Fine craftsmanship", "Wide design range", "Transparent valuation / purity", "Clear making charges", "Fair pricing", "Patient & helpful staff"],
  real_estate_construction: ["Clear documentation", "Honest walkthrough", "Good build / finish quality", "Responsive follow-up", "Timely milestones", "Transparent pricing"],
  beauty_personal_care: ["Loved the result", "Clean tools & hygiene", "Listened to my preference", "Staff professionalism", "Relaxing ambience", "On-time appointment"],
  events_entertainment: ["Well-planned event", "Creative setup & decor", "Smooth schedule & flow", "Responsive team", "Handled changes smoothly", "Guests enjoyed it"],
  manufacturing_industrial: ["Consistent quality", "Met exact specs", "Strong packaging", "On-time dispatch", "Clear quotes & GST billing", "Reliable bulk support"],
  travel_tourism: ["Clean & comfortable stay", "Smooth check-in / out", "Well-organized itinerary", "Warm & helpful staff", "Convenient location", "Punctual transport"],
  finance_banking: ["Clear terms explained", "Smooth documentation", "Transparent charges", "Quick & helpful advisor", "Fast updates", "Secure handling"],
  technology_communication: ["Reliable solution", "Clean build & ease of use", "Clear technical explanation", "Quick troubleshooting", "Delivered on time", "Transparent pricing"],
  media_printing_advertising: ["Sharp print / creative quality", "Accurate colours & finish", "On-brief creative ideas", "Quick turnaround", "Open to revisions", "Clear communication"],
  building_materials_hardware: ["Genuine materials", "Good stock & variety", "Helpful technical advice", "Fair pricing", "On-time site delivery", "Accurate billing"],
  publishing_stationery: ["Good print & paper quality", "Wide variety", "Helpful staff", "Reasonable pricing", "Quick order & billing", "Careful packing"],
  fashion_lifestyle: ["Great fabric & finish", "Accurate fit", "Good collection", "Helpful styling advice", "On-time alterations", "Good value"],
  pets_agriculture_nature: ["Gentle with pets", "Clean & safe environment", "Good quality supplies", "Clear care guidance", "Patient & friendly team", "Smooth visit"],
  rentals_leasing: ["Clean & well-maintained", "Clear rental terms", "Zero hidden charges", "Easy booking & pickup", "Smooth return / deposit", "Punctual staff"],
  legal_notary_compliance: ["Clear explanation of steps", "Accurate paperwork", "Transparent fees", "Completed on time", "Confidential handling", "Helpful updates"],
  home_services_repairs: ["Arrived on time", "Problem fixed properly", "Neat workmanship", "Left the area clean", "Fair charges", "Explained the issue"],
  religious_astrological_spiritual: ["Calm atmosphere", "Clear guidance", "Well-arranged rituals", "Welcoming staff", "Clean premises", "Smooth coordination"],
  government_public_services: ["Clear instructions", "Smooth verification", "Orderly queue & timing", "Polite help-desk staff", "Accurate information", "Clean facility"],
  farming_rural_agritech: ["Genuine seeds & supplies", "Practical field advice", "Fair pricing", "Timely delivery", "Easy to reach", "Clear usage instructions"],
  chemical_pharma_distribution: ["Authentic, well-packed stock", "Proper batch & expiry", "Safe storage & transport", "On-time dispatch", "Accurate GST billing", "Responsive order desk"],
  custom: GENERIC,
};

export function defaultChecklist(businessType: string): string[] {
  return DEFAULT_CHECKLISTS[businessType] ?? GENERIC;
}
