// Starter experience checklists per business category. Owners and the admin can change everything;
// these are only offered when the owner presses "Add starter options".

const GENERIC = ["Professional service", "Friendly staff", "Clear explanation", "Quick service", "Value for money", "Clean place"];

export const DEFAULT_CHECKLISTS: Record<string, string[]> = {
  food_beverage: ["Taste", "Food quality", "Service", "Cleanliness", "Ambience", "Value for money", "Delivery experience"],
  beauty_personal_care: ["Haircut", "Styling", "Staff professionalism", "Cleanliness", "Appointment experience", "Result I was happy with"],
  jewelry_accessories: ["Transparent gold valuation", "Accurate purity testing", "Fair pricing", "Quick payment", "Professional service", "Clear explanation", "Smooth transaction"],
  healthcare_wellness: ["Clear diagnosis explanation", "Short waiting time", "Caring staff", "Clean facility", "Easy appointment"],
  automotive: ["Work done right", "On-time delivery", "Fair pricing", "Clear explanation of repairs", "Friendly service advisor"],
  education_coaching: ["Clear teaching", "Useful study material", "Personal attention", "Good facilities", "Visible progress"],
  photography_videography: ["Great photos", "Creative ideas", "On-time delivery", "Comfortable shoot", "Good editing"],
  retail_ecommerce: ["Good product quality", "Wide selection", "Helpful staff", "Easy billing", "Fair prices"],
  home_services_repairs: ["Arrived on time", "Problem fixed", "Clean work", "Fair charges", "Explained the issue"],
};

export function defaultChecklist(businessType: string): string[] {
  return DEFAULT_CHECKLISTS[businessType] ?? GENERIC;
}
