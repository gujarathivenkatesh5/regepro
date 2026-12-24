// Universal Industry-Specific Intelligent Highlight Selection Library.
// Single structured source of truth for "What stood out?" across ALL 50 industry categories,
// ALL 28 business types, specialized sectors, services, and service variants.
// Strict compliance: never promises medical cures/recovery, zero cross-industry leaks,
// zero fabricated claims — customers only confirm what truly happened.
import type { BusinessTypeId } from "./business-types";

export const HIGHLIGHT_GROUPS = [
  "Deliverables & Products",
  "Service Quality",
  "Styles & Designs",
  "Techniques & Methods",
  "Professionalism & Expertise",
  "Customer Experience",
  "Speed & Convenience",
  "Communication & Support",
  "Results & Outcomes",
  "Customer Benefits",
  "Value for Money",
  "Overall Satisfaction",
] as const;

export type HighlightGroup = (typeof HIGHLIGHT_GROUPS)[number];

export type LibraryHighlight = {
  /** Stable deterministic ID (`dyn:<slug>`). */
  id: string;
  label: string;
  section: HighlightGroup;
  /** Optional relevance weight (higher = ranked earlier when combining groups). */
  priority?: number;
};

export type HighlightRule = {
  id: string;
  match: RegExp;
  /** Restrict rule to compatible business types so e.g. car denting never matches dental care. */
  allowTypes?: readonly BusinessTypeId[];
  /** Optional explicit exclusions for extra collision safety. */
  excludeTypes?: readonly BusinessTypeId[];
  /** Matching priority (higher = service/variant-specific, ranked before broad rules). */
  priority: number;
  options: readonly LibraryHighlight[];
};

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);

const h = (section: HighlightGroup, label: string, priority = 1): LibraryHighlight => ({
  id: `dyn:${slug(section)}_${slug(label)}`,
  label,
  section,
  priority,
});

// ── Shared Industry Reusable Packs (deduplicated automatically on merge) ──
const PHOTO_SHARED = [
  h("Deliverables & Products", "Edited Photographs", 3),
  h("Deliverables & Products", "Premium Photo Album", 3),
  h("Deliverables & Products", "Digital Photo Gallery", 3),
  h("Deliverables & Products", "High-Resolution Photos", 2),
  h("Service Quality", "Sharp Photo & Video Quality", 2),
  h("Service Quality", "Beautiful Colour Grading", 2),
  h("Service Quality", "Professional Editing", 2),
  h("Service Quality", "Perfect Lighting", 2),
  h("Service Quality", "Excellent Composition", 2),
  h("Service Quality", "Attention to Detail", 2),
  h("Customer Experience", "Friendly Photography Team", 1),
  h("Customer Experience", "Relaxed, Natural Posing", 1),
  h("Speed & Convenience", "Fast Preview Highlights", 1),
  h("Results & Outcomes", "Timeless Family Keepsake", 1),
] as const;

const MEDICAL_COMPLIANT_BASE = [
  h("Communication & Support", "Clear Explanation", 4),
  h("Customer Experience", "Clean Facilities", 4),
  h("Speed & Convenience", "Smooth Appointment Process", 4),
  h("Service Quality", "Professional Doctors", 3),
  h("Service Quality", "Accurate Assessment", 3),
  h("Service Quality", "Clear Medical Guidance", 3),
  h("Customer Experience", "Friendly Medical Staff", 3),
  h("Service Quality", "Thorough Consultation", 2),
  h("Service Quality", "Personalized Care", 2),
  h("Service Quality", "Proper Follow-Up", 2),
  h("Speed & Convenience", "Convenient Scheduling", 2),
  h("Communication & Support", "Clear Communication", 2),
  h("Customer Experience", "Comfortable Consultation", 2),
  h("Deliverables & Products", "Medical Reports", 2),
  h("Deliverables & Products", "Diagnostic Reports", 1),
  h("Deliverables & Products", "Treatment Plan", 2),
  h("Deliverables & Products", "Written Care Notes", 1),
  h("Deliverables & Products", "Consultation Summary", 1),
  h("Results & Outcomes", "Better Understanding of Health", 2),
  h("Results & Outcomes", "Improved Symptom Management", 1),
  h("Results & Outcomes", "Clear Treatment Guidance", 2),
  h("Communication & Support", "Continued Care Support", 1),
] as const;

const DENTAL_BASE = [
  h("Service Quality", "Gentle Treatment", 3),
  h("Service Quality", "Professional Dental Care", 3),
  h("Communication & Support", "Clear Explanation", 3),
  h("Techniques & Methods", "Modern Equipment", 2),
  h("Service Quality", "Hygienic Environment", 3),
  h("Service Quality", "Attention to Detail", 2),
  h("Customer Experience", "Comfortable Treatment", 3),
  h("Customer Experience", "Friendly Dental Staff", 2),
  h("Speed & Convenience", "Minimal Waiting Time", 2),
  h("Speed & Convenience", "Smooth Appointment", 2),
  h("Customer Experience", "Patient-Friendly Approach", 2),
  h("Deliverables & Products", "Treatment Plan", 1),
] as const;

const FOOD_BASE = [
  h("Deliverables & Products", "Delicious Food", 3),
  h("Deliverables & Products", "Fresh Ingredients", 3),
  h("Deliverables & Products", "Tasty Beverages", 2),
  h("Deliverables & Products", "Attractive Food Presentation", 2),
  h("Deliverables & Products", "Generous Portions", 2),
  h("Deliverables & Products", "Menu Variety", 2),
  h("Service Quality", "Excellent Taste", 3),
  h("Service Quality", "Food Freshness", 3),
  h("Service Quality", "Hygienic Preparation", 3),
  h("Service Quality", "Consistent Quality", 2),
  h("Service Quality", "Proper Packaging", 2),
  h("Customer Experience", "Friendly Staff", 2),
  h("Speed & Convenience", "Quick Service", 2),
  h("Customer Experience", "Comfortable Ambience", 2),
  h("Customer Experience", "Clean Dining Area", 2),
  h("Speed & Convenience", "Smooth Ordering", 1),
  h("Overall Satisfaction", "Enjoyable Dining Experience", 2),
  h("Results & Outcomes", "Satisfying Meals", 1),
  h("Value for Money", "Great Value for Money", 2),
] as const;

const SALON_BASE = [
  h("Service Quality", "Hygiene Standards", 4),
  h("Service Quality", "Professional Finishing", 4),
  h("Professionalism & Expertise", "Skilled Beauticians", 4),
  h("Service Quality", "Quality Products", 3),
  h("Customer Experience", "Relaxing Experience", 3),
  h("Customer Experience", "Friendly Staff", 3),
  h("Customer Experience", "Personalized Styling", 2),
  h("Service Quality", "Attention to Detail", 2),
  h("Customer Experience", "Comfortable Environment", 2),
  h("Deliverables & Products", "Haircut", 2),
  h("Deliverables & Products", "Hair Styling", 2),
  h("Styles & Designs", "Modern Styling", 2),
  h("Styles & Designs", "Traditional Styling", 1),
  h("Styles & Designs", "Natural Makeup", 1),
  h("Styles & Designs", "Glamorous Makeup", 1),
  h("Styles & Designs", "Customized Looks", 2),
] as const;

const HOTEL_BASE = [
  h("Deliverables & Products", "Clean Rooms", 3),
  h("Deliverables & Products", "Comfortable Beds", 3),
  h("Deliverables & Products", "Modern Amenities", 2),
  h("Deliverables & Products", "Room Service", 2),
  h("Deliverables & Products", "Dining Facilities", 2),
  h("Deliverables & Products", "Swimming Pool", 1),
  h("Deliverables & Products", "Parking Facilities", 1),
  h("Service Quality", "Excellent Housekeeping", 3),
  h("Service Quality", "Clean Facilities", 2),
  h("Service Quality", "Quality Food", 2),
  h("Service Quality", "Well-Maintained Rooms", 2),
  h("Speed & Convenience", "Smooth Check-In", 3),
  h("Customer Experience", "Friendly Reception", 2),
  h("Customer Experience", "Helpful Staff", 2),
  h("Speed & Convenience", "Quick Assistance", 2),
  h("Overall Satisfaction", "Comfortable Stay", 3),
] as const;

export const TRAVEL_TOURISM_BASE = [
  h("Deliverables & Products", "Travel Itinerary", 3),
  h("Deliverables & Products", "Tour Packages", 3),
  h("Deliverables & Products", "Transportation", 3),
  h("Communication & Support", "Booking Assistance", 3),
  h("Service Quality", "Well-Planned Tours", 3),
  h("Customer Experience", "Comfortable Travel", 3),
  h("Service Quality", "Reliable Arrangements", 3),
  h("Professionalism & Expertise", "Knowledgeable Guides", 2),
  h("Speed & Convenience", "Smooth Booking", 3),
  h("Communication & Support", "Helpful Support", 2),
  h("Speed & Convenience", "Convenient Scheduling", 2),
  h("Overall Satisfaction", "Memorable Experiences", 2),
  h("Deliverables & Products", "Accommodation", 1),
] as const;

const EDUCATION_BASE = [
  h("Deliverables & Products", "Study Materials", 3),
  h("Deliverables & Products", "Course Content", 3),
  h("Deliverables & Products", "Practical Resources", 2),
  h("Deliverables & Products", "Certificates", 1),
  h("Deliverables & Products", "Learning Materials", 2),
  h("Service Quality", "Clear Explanations", 3),
  h("Professionalism & Expertise", "Experienced Trainers", 3),
  h("Techniques & Methods", "Practical Teaching", 2),
  h("Techniques & Methods", "Interactive Classes", 2),
  h("Service Quality", "Structured Curriculum", 2),
  h("Customer Experience", "Personal Attention", 2),
  h("Customer Experience", "Helpful Faculty", 2),
  h("Customer Experience", "Supportive Environment", 2),
  h("Communication & Support", "Doubt Clarification", 3),
  h("Speed & Convenience", "Convenient Scheduling", 1),
  h("Results & Outcomes", "Better Understanding", 2),
  h("Results & Outcomes", "Knowledge Development", 2),
  h("Results & Outcomes", "Skill Improvement", 2),
  h("Results & Outcomes", "Learning Progress", 2),
] as const;

const REAL_ESTATE_BASE = [
  h("Deliverables & Products", "Property Documents", 3),
  h("Deliverables & Products", "Floor Plans", 2),
  h("Deliverables & Products", "Site Information", 2),
  h("Deliverables & Products", "Property Details", 2),
  h("Deliverables & Products", "Handover Documents", 2),
  h("Service Quality", "Construction Quality", 3),
  h("Service Quality", "Property Finishing", 2),
  h("Communication & Support", "Transparent Information", 3),
  h("Professionalism & Expertise", "Professional Guidance", 2),
  h("Communication & Support", "Documentation Support", 2),
  h("Customer Experience", "Smooth Site Visits", 3),
  h("Professionalism & Expertise", "Helpful Property Consultants", 2),
  h("Communication & Support", "Clear Communication", 2),
  h("Communication & Support", "Responsive Support", 2),
  h("Results & Outcomes", "Suitable Property Selection", 2),
  h("Results & Outcomes", "Smooth Property Handover", 2),
  h("Overall Satisfaction", "Satisfactory Buying Experience", 2),
] as const;

const AUTO_BASE = [
  h("Deliverables & Products", "Genuine Spare Parts", 3),
  h("Service Quality", "Accurate Fault Check", 3),
  h("Service Quality", "Quality Repairs", 3),
  h("Professionalism & Expertise", "Skilled Technicians", 3),
  h("Service Quality", "Professional Workmanship", 2),
  h("Speed & Convenience", "Timely Service", 3),
  h("Value for Money", "Transparent Pricing", 3),
  h("Communication & Support", "Clear Explanation", 2),
  h("Deliverables & Products", "Clean Vehicle Delivery", 2),
  h("Communication & Support", "Helpful Recommendations", 2),
  h("Results & Outcomes", "Satisfactory Vehicle Maintenance", 2),
  h("Results & Outcomes", "Improved Vehicle Appearance", 1),
  h("Overall Satisfaction", "Convenient Service Experience", 2),
] as const;

const RETAIL_BASE = [
  h("Deliverables & Products", "Product Quality", 3),
  h("Deliverables & Products", "Product Variety", 3),
  h("Deliverables & Products", "Latest Collections", 2),
  h("Deliverables & Products", "Genuine Products", 3),
  h("Styles & Designs", "Customization", 1),
  h("Deliverables & Products", "Attractive Packaging", 2),
  h("Professionalism & Expertise", "Product Knowledge", 2),
  h("Service Quality", "Quality Assurance", 2),
  h("Value for Money", "Transparent Pricing", 3),
  h("Service Quality", "Proper Billing", 2),
  h("Customer Experience", "Friendly Staff", 2),
  h("Customer Experience", "Helpful Assistance", 2),
  h("Speed & Convenience", "Easy Shopping", 2),
  h("Speed & Convenience", "Smooth Billing", 2),
  h("Speed & Convenience", "Convenient Returns", 1),
] as const;

const JEWELLERY_BASE = [
  h("Deliverables & Products", "Gold Jewellery", 3),
  h("Deliverables & Products", "Diamond Jewellery", 2),
  h("Styles & Designs", "Bridal Collections", 2),
  h("Styles & Designs", "Custom Designs", 2),
  h("Styles & Designs", "Traditional Designs", 2),
  h("Styles & Designs", "Modern Designs", 2),
  h("Service Quality", "Design Quality", 3),
  h("Service Quality", "Finishing", 3),
  h("Service Quality", "Product Authenticity", 3),
  h("Value for Money", "Transparent Pricing", 3),
  h("Deliverables & Products", "Certification Support", 2),
  h("Customer Experience", "Helpful Staff", 2),
  h("Customer Experience", "Design Assistance", 2),
  h("Communication & Support", "Customization Support", 2),
  h("Overall Satisfaction", "Smooth Purchase Experience", 2),
] as const;

const CONSTRUCTION_INTERIORS_BASE = [
  h("Deliverables & Products", "3D Designs", 3),
  h("Deliverables & Products", "Floor Plans", 2),
  h("Deliverables & Products", "Interior Designs", 3),
  h("Deliverables & Products", "Completed Interiors", 2),
  h("Deliverables & Products", "Project Documentation", 2),
  h("Deliverables & Products", "Final Handover", 2),
  h("Styles & Designs", "Modern Interiors", 2),
  h("Styles & Designs", "Contemporary Design", 1),
  h("Styles & Designs", "Minimalist Design", 1),
  h("Styles & Designs", "Luxury Interiors", 1),
  h("Styles & Designs", "Traditional Interiors", 1),
  h("Service Quality", "Material Quality", 3),
  h("Service Quality", "Finishing Quality", 3),
  h("Service Quality", "Workmanship", 2),
  h("Techniques & Methods", "Space Utilization", 2),
  h("Service Quality", "Attention to Detail", 2),
  h("Communication & Support", "Project Coordination", 2),
  h("Communication & Support", "Timely Updates", 2),
  h("Communication & Support", "Clear Communication", 2),
  h("Professionalism & Expertise", "Professional Execution", 2),
] as const;

const IT_MARKETING_BASE = [
  h("Deliverables & Products", "Business Website", 2),
  h("Deliverables & Products", "Mobile Application", 2),
  h("Deliverables & Products", "SEO Reports", 2),
  h("Deliverables & Products", "Marketing Creatives", 2),
  h("Deliverables & Products", "Advertising Campaigns", 2),
  h("Deliverables & Products", "Analytics Reports", 2),
  h("Deliverables & Products", "Automation Solutions", 2),
  h("Professionalism & Expertise", "Technical Expertise", 3),
  h("Service Quality", "Creative Quality", 2),
  h("Professionalism & Expertise", "Professional Execution", 2),
  h("Service Quality", "Performance Monitoring", 2),
  h("Communication & Support", "Responsive Support", 3),
  h("Communication & Support", "Clear Communication", 3),
  h("Speed & Convenience", "Timely Delivery", 3),
  h("Communication & Support", "Helpful Guidance", 2),
  h("Results & Outcomes", "Smooth Implementation", 2),
] as const;

const TRAVEL_BASE = [
  h("Deliverables & Products", "Travel Itinerary", 3),
  h("Deliverables & Products", "Tour Packages", 3),
  h("Deliverables & Products", "Accommodation", 2),
  h("Deliverables & Products", "Transportation", 2),
  h("Deliverables & Products", "Booking Assistance", 2),
  h("Service Quality", "Well-Planned Tours", 3),
  h("Customer Experience", "Comfortable Travel", 3),
  h("Service Quality", "Well-Managed Arrangements", 2),
  h("Professionalism & Expertise", "Knowledgeable Guides", 2),
  h("Speed & Convenience", "Smooth Booking", 2),
  h("Communication & Support", "Helpful Support", 2),
  h("Speed & Convenience", "Convenient Scheduling", 1),
  h("Overall Satisfaction", "Memorable Experiences", 2),
] as const;

const FITNESS_BASE = [
  h("Deliverables & Products", "Personal Training", 3),
  h("Deliverables & Products", "Workout Plans", 3),
  h("Deliverables & Products", "Fitness Assessments", 2),
  h("Deliverables & Products", "Group Classes", 2),
  h("Deliverables & Products", "Nutrition Guidance", 2),
  h("Professionalism & Expertise", "Experienced Trainers", 3),
  h("Service Quality", "Personalized Training", 3),
  h("Service Quality", "Clean Equipment", 3),
  h("Techniques & Methods", "Structured Programs", 2),
  h("Customer Experience", "Motivating Environment", 2),
  h("Customer Experience", "Personal Attention", 2),
  h("Customer Experience", "Supportive Trainers", 2),
  h("Speed & Convenience", "Flexible Scheduling", 2),
] as const;

const HOME_SERVICES_BASE = [
  h("Service Quality", "Skilled Technicians", 3),
  h("Service Quality", "Quality Workmanship", 3),
  h("Techniques & Methods", "Proper Tools", 2),
  h("Service Quality", "Attention to Detail", 2),
  h("Speed & Convenience", "Quick Response", 3),
  h("Speed & Convenience", "Timely Completion", 3),
  h("Value for Money", "Transparent Pricing", 3),
  h("Service Quality", "Clean Work Area", 3),
  h("Professionalism & Expertise", "Professional Behaviour", 2),
  h("Results & Outcomes", "Problem Fixed Properly", 2),
] as const;

const CONSULTING_BASE = [
  h("Deliverables & Products", "Consultation Reports", 3),
  h("Deliverables & Products", "Business Plans", 2),
  h("Deliverables & Products", "Documentation", 3),
  h("Deliverables & Products", "Financial Reports", 2),
  h("Deliverables & Products", "Research Reports", 1),
  h("Deliverables & Products", "Professional Recommendations", 3),
  h("Professionalism & Expertise", "Professional Expertise", 3),
  h("Service Quality", "Accurate Information", 3),
  h("Service Quality", "Detailed Analysis", 2),
  h("Service Quality", "Practical Guidance", 3),
  h("Communication & Support", "Clear Communication", 3),
  h("Customer Experience", "Personalized Attention", 2),
  h("Speed & Convenience", "Timely Support", 2),
  h("Professionalism & Expertise", "Professional Approach", 2),
] as const;

/**
 * Dedicated, sector-specific highlight library for ALL 50 categories in INDUSTRY_CATEGORIES.
 * Every category receives tailored, professionally grouped attributes with zero unrelated leakage.
 */
export const UNIVERSAL_CATEGORY_LIBRARIES: Readonly<Record<string, readonly LibraryHighlight[]>> = {
  // 01–06
  automotive_vehicles: AUTO_BASE,
  electronics_technology_retail: [
    h("Deliverables & Products", "Genuine Products", 3),
    h("Deliverables & Products", "Latest Collections", 2),
    h("Deliverables & Products", "Warranty Support", 3),
    h("Professionalism & Expertise", "Product Knowledge", 3),
    h("Communication & Support", "Clear Feature Comparison", 2),
    h("Service Quality", "Live Demo & Setup Check", 2),
    h("Value for Money", "Transparent Pricing", 3),
    h("Speed & Convenience", "Smooth Billing", 2),
    h("Speed & Convenience", "Convenient Exchange / Returns", 2),
    h("Communication & Support", "Helpful Post-Sale Support", 2),
    h("Overall Satisfaction", "Smooth Purchase Experience", 2),
  ],
  retail_general_stores: RETAIL_BASE,
  fashion_clothing_apparel: [
    h("Deliverables & Products", "Latest Collections", 3),
    h("Deliverables & Products", "Fabric Quality", 3),
    h("Styles & Designs", "Accurate Fitting & Sizing", 3),
    h("Styles & Designs", "Trendy & Classic Styles", 2),
    h("Styles & Designs", "Custom Designs", 2),
    h("Service Quality", "Clean Finishing & Stitching", 2),
    h("Customer Experience", "Helpful Styling Assistance", 2),
    h("Speed & Convenience", "On-Time Alterations", 2),
    h("Value for Money", "Transparent Pricing", 2),
    h("Speed & Convenience", "Easy Exchange & Billing", 2),
    h("Overall Satisfaction", "Enjoyable Shopping Experience", 2),
  ],
  jewellery_gold_precious_metals: JEWELLERY_BASE,
  food_restaurants_beverages: FOOD_BASE,
  // 07–12
  agriculture_farming_agribusiness: [
    h("Deliverables & Products", "Genuine Seeds & Farm Inputs", 3),
    h("Deliverables & Products", "Quality Fertilizers & Supplies", 2),
    h("Deliverables & Products", "Fresh Farm Produce", 2),
    h("Professionalism & Expertise", "Practical Farming Advice", 3),
    h("Communication & Support", "Clear Usage Instructions", 2),
    h("Value for Money", "Fair & Transparent Rates", 3),
    h("Speed & Convenience", "On-Time Supply & Delivery", 2),
    h("Service Quality", "Consistent Batch Quality", 2),
    h("Customer Experience", "Helpful Field Support", 2),
    h("Overall Satisfaction", "Trusted Agri Partner", 2),
  ],
  healthcare_medical: MEDICAL_COMPLIANT_BASE,
  beauty_salon_personal_care: SALON_BASE,
  real_estate_property: REAL_ESTATE_BASE,
  construction_building_infrastructure: CONSTRUCTION_INTERIORS_BASE,
  education_training: EDUCATION_BASE,
  // 13–18
  travel_tourism_hospitality: HOTEL_BASE,
  transport_logistics_delivery: [
    h("Service Quality", "Safe Handling of Goods", 3),
    h("Speed & Convenience", "On-Time Pickup & Delivery", 3),
    h("Deliverables & Products", "Intact, Proper Packaging", 3),
    h("Communication & Support", "Real-Time Tracking Updates", 3),
    h("Value for Money", "Transparent Freight Pricing", 2),
    h("Customer Experience", "Polite & Helpful Crew", 2),
    h("Deliverables & Products", "Delivery Confirmation Docs", 2),
    h("Service Quality", "Smart Route Planning", 2),
    h("Overall Satisfaction", "Smooth Transit", 2),
  ],
  finance_banking_insurance: [
    h("Deliverables & Products", "Clear Policy / Loan Documents", 3),
    h("Service Quality", "Accurate Financial Guidance", 3),
    h("Communication & Support", "Transparent Terms & Charges", 3),
    h("Speed & Convenience", "Smooth Documentation Process", 3),
    h("Professionalism & Expertise", "Knowledgeable Advisors", 2),
    h("Communication & Support", "Timely Status Updates", 2),
    h("Service Quality", "Confidential & Secure Handling", 2),
    h("Customer Experience", "Helpful Claim / Account Support", 2),
    h("Overall Satisfaction", "Transparency & Trust", 2),
  ],
  professional_business_services: CONSULTING_BASE,
  it_software_digital_technology: IT_MARKETING_BASE,
  digital_marketing_media_advertising: [
    h("Deliverables & Products", "Marketing Creatives", 3),
    h("Deliverables & Products", "Advertising Campaigns", 3),
    h("Deliverables & Products", "SEO Reports", 2),
    h("Deliverables & Products", "Analytics Reports", 2),
    h("Service Quality", "Creative Quality", 3),
    h("Styles & Designs", "On-Brand Visuals & Copy", 2),
    h("Service Quality", "Performance Monitoring", 2),
    h("Communication & Support", "Clear Communication", 3),
    h("Speed & Convenience", "Timely Delivery", 3),
    h("Communication & Support", "Responsive Revisions", 2),
    h("Results & Outcomes", "Measurable Reach & Insights", 2),
  ],
  // 19–24
  photography_videography_creative_production: [
    ...PHOTO_SHARED,
    h("Deliverables & Products", "Cinematic Video", 2),
    h("Deliverables & Products", "Full Event Video", 2),
    h("Deliverables & Products", "Instagram Reels", 1),
    h("Deliverables & Products", "Photo Frames", 1),
    h("Deliverables & Products", "Drone Photos & Videos", 1),
    h("Styles & Designs", "Traditional Photography", 2),
    h("Styles & Designs", "Candid Photography", 2),
    h("Styles & Designs", "Cinematic Photography", 2),
    h("Styles & Designs", "Documentary Style", 1),
    h("Styles & Designs", "Fine Art Photography", 1),
    h("Styles & Designs", "Editorial Style", 1),
    h("Styles & Designs", "Creative Portraits", 2),
    h("Styles & Designs", "Natural Photography", 2),
    h("Customer Experience", "Natural, Emotional Moments", 2),
    h("Customer Experience", "Smooth Event Coverage", 2),
    h("Results & Outcomes", "Lifelong Memories", 1),
  ],
  entertainment_events_recreation: [
    h("Deliverables & Products", "Stage & Event Setup", 3),
    h("Styles & Designs", "Creative Theme & Decor", 3),
    h("Service Quality", "Smooth Schedule & Flow", 3),
    h("Service Quality", "Sound & Lighting Quality", 2),
    h("Customer Experience", "Well-Managed Venue", 2),
    h("Customer Experience", "Engaging Guest Experience", 3),
    h("Professionalism & Expertise", "Responsive Event Team", 2),
    h("Speed & Convenience", "Handled Changes Smoothly", 2),
    h("Value for Money", "Transparent Event Package", 2),
    h("Overall Satisfaction", "Memorable Celebration", 2),
  ],
  sports_fitness_wellness: FITNESS_BASE,
  home_services_repair: HOME_SERVICES_BASE,
  personal_local_services: [
    h("Service Quality", "Neat, Careful Workmanship", 3),
    h("Speed & Convenience", "Quick Turnaround Time", 3),
    h("Value for Money", "Fair Local Pricing", 3),
    h("Customer Experience", "Polite & Trustworthy Staff", 2),
    h("Service Quality", "Careful Handling of Items", 2),
    h("Speed & Convenience", "Easy Local Access", 2),
    h("Communication & Support", "Clear Cost Estimate", 2),
    h("Overall Satisfaction", "Consistent Everyday Service", 2),
  ],
  manufacturing_industrial_businesses: [
    h("Deliverables & Products", "Consistent Product Quality", 3),
    h("Deliverables & Products", "Exact Spec Compliance", 3),
    h("Deliverables & Products", "Durable Packaging & Finish", 2),
    h("Techniques & Methods", "Strict Quality Control", 3),
    h("Speed & Convenience", "On-Time Bulk Dispatch", 3),
    h("Deliverables & Products", "Clear Quotes & GST Invoices", 2),
    h("Communication & Support", "Responsive Order Coordination", 2),
    h("Value for Money", "Competitive Factory Pricing", 2),
    h("Overall Satisfaction", "Trusted Manufacturing Partner", 2),
  ],
  // 25–30
  wholesale_distribution_supply: [
    h("Deliverables & Products", "Consistent Bulk Stock", 3),
    h("Deliverables & Products", "Genuine, Fresh Inventory", 3),
    h("Value for Money", "Competitive Wholesale Rates", 3),
    h("Speed & Convenience", "Timely Order Dispatch", 3),
    h("Deliverables & Products", "Accurate GST Billing", 2),
    h("Communication & Support", "Responsive Order Desk", 2),
    h("Service Quality", "Proper Packing & Counts", 2),
    h("Customer Experience", "Easy Reordering Process", 2),
  ],
  e_commerce_online_businesses: [
    h("Deliverables & Products", "Matched Photos & Description", 3),
    h("Deliverables & Products", "Secure, Neat Packaging", 3),
    h("Speed & Convenience", "Fast, On-Time Delivery", 3),
    h("Speed & Convenience", "Easy Online Checkout", 2),
    h("Communication & Support", "Clear Order Tracking", 2),
    h("Speed & Convenience", "Easy Returns", 2),
    h("Value for Money", "Fair Pricing & Offers", 2),
    h("Customer Experience", "Helpful Customer Support", 2),
  ],
  telecommunications_connectivity: [
    h("Service Quality", "Stable, Fast Connectivity", 3),
    h("Service Quality", "Neat Installation & Cabling", 3),
    h("Value for Money", "Clear Plan & Billing Details", 2),
    h("Communication & Support", "Quick Issue Resolution", 3),
    h("Professionalism & Expertise", "Helpful Technician Visit", 2),
    h("Results & Outcomes", "Minimal Downtime", 2),
    h("Speed & Convenience", "Fast Plan Activation", 2),
  ],
  energy_power_renewables: [
    h("Deliverables & Products", "Quality Panels & Hardware", 3),
    h("Service Quality", "Neat, Safe Installation", 3),
    h("Results & Outcomes", "Steady Power Output / Backup", 3),
    h("Communication & Support", "Clear Savings & Warranty Info", 2),
    h("Deliverables & Products", "Net-Metering & Subsidy Docs", 2),
    h("Communication & Support", "Timely After-Sales Support", 2),
    h("Speed & Convenience", "On-Schedule Commissioning", 2),
  ],
  environment_waste_recycling: [
    h("Speed & Convenience", "Punctual, Clean Collection", 3),
    h("Service Quality", "Responsible Disposal Process", 3),
    h("Deliverables & Products", "Compliance Docs & Receipts", 3),
    h("Value for Money", "Fair Weighing & Pricing", 2),
    h("Professionalism & Expertise", "Safe, Trained Crew", 2),
    h("Speed & Convenience", "Punctual Recurring Pickups", 2),
    h("Overall Satisfaction", "Clean & Compliant Handling", 2),
  ],
  pets_animal_services: [
    h("Customer Experience", "Gentle & Calm with My Pet", 3),
    h("Service Quality", "Clean, Safe Environment", 3),
    h("Deliverables & Products", "Quality Pet Food & Supplies", 2),
    h("Communication & Support", "Clear Home Care Guidance", 3),
    h("Professionalism & Expertise", "Patient, Caring Team", 2),
    h("Speed & Convenience", "Smooth Appointment Timing", 2),
    h("Results & Outcomes", "Comfortable, Happy Pet", 2),
  ],
  // 31–36
  religious_spiritual_cultural_services: [
    h("Customer Experience", "Calm & Respectful Atmosphere", 3),
    h("Communication & Support", "Clear Guidance & Explanation", 3),
    h("Service Quality", "Well-Arranged Ceremonies", 3),
    h("Customer Experience", "Warm, Welcoming Staff", 2),
    h("Service Quality", "Clean & Peaceful Premises", 2),
    h("Speed & Convenience", "Smooth Timing & Coordination", 2),
    h("Overall Satisfaction", "Peaceful Experience", 2),
  ],
  government_public_non_profit_organizations: [
    h("Communication & Support", "Clear Instructions & Checklist", 3),
    h("Service Quality", "Smooth Document Verification", 3),
    h("Speed & Convenience", "Orderly Queue & Timing", 3),
    h("Customer Experience", "Polite & Helpful Staff", 2),
    h("Service Quality", "Transparent, Fair Process", 2),
    h("Customer Experience", "Clean, Accessible Premises", 2),
  ],
  security_safety_services: [
    h("Deliverables & Products", "Clear Coverage & Equipment", 3),
    h("Service Quality", "Neat Cabling & Clean Install", 3),
    h("Communication & Support", "Clear App & System Demo", 2),
    h("Professionalism & Expertise", "Alert, Disciplined Staff", 3),
    h("Communication & Support", "Fast Response & Support", 2),
    h("Customer Benefits", "Strong Sense of Security", 2),
  ],
  legal_government_documentation_services: [
    h("Deliverables & Products", "Accurate Drafting & Documents", 3),
    h("Communication & Support", "Clear Step-by-Step Guidance", 3),
    h("Value for Money", "Transparent Fee Structure", 3),
    h("Speed & Convenience", "Completed on Promised Date", 2),
    h("Professionalism & Expertise", "Confidential Handling", 3),
    h("Communication & Support", "Regular Status Updates", 2),
  ],
  human_resources_employment: [
    h("Deliverables & Products", "Well-Screened Candidates", 3),
    h("Communication & Support", "Clear Role & Interview Briefs", 2),
    h("Speed & Convenience", "Fast Scheduling & Turnaround", 3),
    h("Communication & Support", "Honest, Timely Updates", 2),
    h("Service Quality", "Accurate Payroll & Compliance", 3),
    h("Customer Experience", "Supportive Onboarding Help", 2),
  ],
  science_engineering_technical_services: [
    h("Deliverables & Products", "Accurate, Certified Reports", 3),
    h("Service Quality", "Thorough Technical Analysis", 3),
    h("Communication & Support", "Clear Findings Explanation", 3),
    h("Service Quality", "Met Exact Project Specs", 2),
    h("Speed & Convenience", "Delivered on Schedule", 2),
    h("Professionalism & Expertise", "Responsive Engineering Team", 2),
  ],
  // 37–43
  mining_minerals_natural_resources: [
    h("Deliverables & Products", "Consistent Material Grade", 3),
    h("Service Quality", "Accurate Weighing & Count", 3),
    h("Value for Money", "Transparent Pricing & Permits", 2),
    h("Speed & Convenience", "Timely Bulk Loading & Dispatch", 3),
    h("Service Quality", "Safe Handling Practices", 2),
    h("Deliverables & Products", "Clear Invoices & Royalty Docs", 2),
  ],
  marine_shipping_aviation: [
    h("Service Quality", "Strong Safety & Compliance", 3),
    h("Communication & Support", "Smooth Cargo / Trip Planning", 3),
    h("Speed & Convenience", "On-Time Departure & Arrival", 3),
    h("Deliverables & Products", "Clear Shipping Documentation", 2),
    h("Service Quality", "Careful Handling in Transit", 2),
    h("Professionalism & Expertise", "Helpful, Responsive Crew", 2),
  ],
  furniture_home_decor_lifestyle: [
    h("Deliverables & Products", "Sturdy Build & Finish", 3),
    h("Styles & Designs", "Exact Shade & Style as Shown", 3),
    h("Deliverables & Products", "Comfortable, Practical Design", 2),
    h("Speed & Convenience", "Safe Delivery & Neat Assembly", 3),
    h("Customer Experience", "Helpful Design Guidance", 2),
    h("Value for Money", "Fair Pricing & Value", 2),
    h("Styles & Designs", "Customization Support", 2),
  ],
  books_stationery_office_supplies: [
    h("Deliverables & Products", "Good Paper & Print Quality", 3),
    h("Deliverables & Products", "Wide Selection of Items", 3),
    h("Value for Money", "Fair & Reasonable Pricing", 2),
    h("Customer Experience", "Easy to Find What I Needed", 2),
    h("Speed & Convenience", "Fast Checkout & Packing", 2),
    h("Deliverables & Products", "Steady Bulk Order Supply", 2),
  ],
  children_baby_family_services: [
    h("Service Quality", "Safe, Child-Friendly Space", 3),
    h("Customer Experience", "Warm, Patient Staff", 3),
    h("Service Quality", "Clean & Hygienic Premises", 3),
    h("Deliverables & Products", "Engaging Learning Activities", 2),
    h("Communication & Support", "Clear Updates to Parents", 2),
    h("Results & Outcomes", "Child Felt Happy & Settled", 2),
  ],
  senior_care_accessibility: [
    h("Service Quality", "Gentle, Respectful Care", 3),
    h("Professionalism & Expertise", "Patient, Attentive Caregivers", 3),
    h("Service Quality", "Clean & Safe Environment", 3),
    h("Communication & Support", "Clear Updates to Family", 3),
    h("Service Quality", "Steady Routine Support", 2),
    h("Customer Benefits", "Comfortable, Accessible Setup", 2),
  ],
  wedding_special_occasion_businesses: [
    h("Deliverables & Products", "Well-Planned Event Setup", 3),
    h("Styles & Designs", "Matched Our Theme & Vision", 3),
    h("Speed & Convenience", "Smooth Timeline & Zero Stress", 3),
    h("Customer Experience", "Warm, Attentive Coordination", 2),
    h("Speed & Convenience", "Handled Changes Smoothly", 2),
    h("Overall Satisfaction", "Guests Praised Every Detail", 2),
  ],
  // 44–50
  rental_leasing_sharing_economy: [
    h("Deliverables & Products", "Clean, Well-Maintained Items", 3),
    h("Value for Money", "Clear Terms & Zero Hidden Fees", 3),
    h("Value for Money", "Fair Rates & Deposit Return", 2),
    h("Speed & Convenience", "Easy Booking & Quick Pickup", 3),
    h("Speed & Convenience", "Smooth Return Inspection", 2),
    h("Customer Experience", "Punctual, Helpful Team", 2),
  ],
  import_export_international_trade: [
    h("Service Quality", "Smooth Customs Clearance", 3),
    h("Deliverables & Products", "Accurate Export / Import Docs", 3),
    h("Value for Money", "Transparent Duties & Quotes", 2),
    h("Service Quality", "Careful Container Packing", 2),
    h("Communication & Support", "On-Time Shipment Tracking", 3),
    h("Communication & Support", "Responsive Trade Coordination", 2),
  ],
  startups_innovation_emerging_businesses: [
    h("Deliverables & Products", "Practical, Innovative Solution", 3),
    h("Speed & Convenience", "Smooth Onboarding & Ease", 3),
    h("Service Quality", "Fast Iteration on Feedback", 2),
    h("Communication & Support", "Responsive Support Team", 3),
    h("Value for Money", "Clear Plans & Good Value", 2),
    h("Results & Outcomes", "Consistent Performance", 2),
  ],
  online_professionals_creator_economy: [
    h("Deliverables & Products", "Sharp, Engaging Output", 3),
    h("Styles & Designs", "Matched Brief & Brand Style", 3),
    h("Service Quality", "Consistent Quality & Polish", 2),
    h("Speed & Convenience", "Quick Turnaround & Revisions", 3),
    h("Communication & Support", "Easy Online Communication", 2),
    h("Speed & Convenience", "Delivered Right on Deadline", 2),
  ],
  art_crafts_handmade_businesses: [
    h("Deliverables & Products", "Intricate Handmade Craft", 3),
    h("Styles & Designs", "Unique, Thoughtful Design", 3),
    h("Service Quality", "Quality Materials & Finish", 3),
    h("Communication & Support", "Matched Custom Request", 2),
    h("Deliverables & Products", "Safe, Gift-Ready Packaging", 2),
    h("Speed & Convenience", "Delivered on Promised Date", 2),
  ],
  industrial_commercial_specialized_services: [
    h("Service Quality", "Safe, Compliant Execution", 3),
    h("Service Quality", "Thorough Commercial Work", 3),
    h("Customer Benefits", "Minimal Operational Downtime", 2),
    h("Professionalism & Expertise", "Punctual, Trained Crew", 2),
    h("Deliverables & Products", "Clear Scope & GST Billing", 2),
    h("Communication & Support", "Timely Follow-Up Support", 2),
  ],
  other_custom_business_types: [
    h("Service Quality", "Consistent Service Quality", 3),
    h("Communication & Support", "Clear Communication", 3),
    h("Customer Experience", "Polite & Helpful Team", 3),
    h("Speed & Convenience", "Smooth & Easy Process", 2),
    h("Speed & Convenience", "Timely Completion", 2),
    h("Value for Money", "Good Value for Money", 2),
    h("Overall Satisfaction", "Overall Great Experience", 1),
  ],
};

/** Fallback libraries for all 28 base business types when `industry_category` is unset. */
export const UNIVERSAL_TYPE_FALLBACK_MAP: Readonly<Record<BusinessTypeId, string>> = {
  photography_videography: "photography_videography_creative_production",
  healthcare_wellness: "healthcare_medical",
  food_beverage: "food_restaurants_beverages",
  retail_ecommerce: "retail_general_stores",
  business_professional_services: "professional_business_services",
  education_coaching: "education_training",
  automotive: "automotive_vehicles",
  jewelry_accessories: "jewellery_gold_precious_metals",
  real_estate_construction: "real_estate_property",
  beauty_personal_care: "beauty_salon_personal_care",
  events_entertainment: "entertainment_events_recreation",
  manufacturing_industrial: "manufacturing_industrial_businesses",
  travel_tourism: "travel_tourism_hospitality",
  finance_banking: "finance_banking_insurance",
  technology_communication: "it_software_digital_technology",
  media_printing_advertising: "digital_marketing_media_advertising",
  building_materials_hardware: "construction_building_infrastructure",
  publishing_stationery: "books_stationery_office_supplies",
  fashion_lifestyle: "fashion_clothing_apparel",
  pets_agriculture_nature: "pets_animal_services",
  rentals_leasing: "rental_leasing_sharing_economy",
  legal_notary_compliance: "legal_government_documentation_services",
  home_services_repairs: "home_services_repair",
  religious_astrological_spiritual: "religious_spiritual_cultural_services",
  government_public_services: "government_public_non_profit_organizations",
  farming_rural_agritech: "agriculture_farming_agribusiness",
  chemical_pharma_distribution: "wholesale_distribution_supply",
  custom: "other_custom_business_types",
};

/**
 * Service & variant-level rules (higher priority than broad category libraries).
 * Powers distinct highlights when the same business offers multiple services — e.g.
 * Photography (Wedding vs Birthday vs Maternity), Healthcare (Hospital vs Pharmacy vs Optical),
 * Dental (RCT vs Braces vs Cleaning vs Implants), Food (Restaurant vs Bakery vs Catering), etc.
 */
export const UNIVERSAL_SERVICE_VARIANT_RULES: readonly HighlightRule[] = [
  // ── Photography Variants (exact Wedding / Birthday / Maternity separation!) ──
  {
    id: "photo_wedding",
    allowTypes: ["photography_videography", "events_entertainment", "custom"],
    priority: 10,
    match: /\b(wedding|pre-?wedding|post-?wedding|bridal|engagement|reception|haldi|sangeet|mehendi|muhurtham)\b/i,
    options: [
      h("Deliverables & Products", "Premium Photo Album", 5),
      h("Styles & Designs", "Candid Photography", 5),
      h("Deliverables & Products", "Cinematic Video", 5),
      h("Customer Experience", "Zero Missed Key Rituals", 5),
      h("Deliverables & Products", "Wedding Teaser", 4),
      h("Deliverables & Products", "Edited Photographs", 4),
      h("Deliverables & Products", "Digital Photo Gallery", 4),
      h("Results & Outcomes", "Beautiful Wedding Memories", 4),
    ],
  },
  {
    id: "photo_birthday",
    allowTypes: ["photography_videography", "events_entertainment", "custom"],
    priority: 10,
    match: /\b(birthday|b'?day|cake\s*smash|naming\s*ceremony|cradle\s*ceremony|first\s*birthday)\b/i,
    options: [
      h("Deliverables & Products", "Birthday Album", 5),
      h("Deliverables & Products", "Cake Smash Photos", 5),
      h("Deliverables & Products", "Party Highlights", 5),
      h("Styles & Designs", "Family Portraits", 5),
      h("Deliverables & Products", "Edited Photographs", 4),
      h("Deliverables & Products", "Digital Photo Gallery", 4),
      h("Customer Experience", "Natural, Emotional Moments", 4),
    ],
  },
  {
    id: "photo_maternity",
    allowTypes: ["photography_videography", "custom"],
    priority: 10,
    match: /\b(maternity|baby\s*bump|pregnancy\s*shoot|newborn|baby\s*shoot|toddler)\b/i,
    options: [
      h("Deliverables & Products", "Maternity Portraits", 5),
      h("Customer Experience", "Couple Moments", 5),
      h("Styles & Designs", "Creative Poses", 5),
      h("Deliverables & Products", "Edited Gallery", 5),
      h("Deliverables & Products", "Digital Photo Gallery", 4),
      h("Deliverables & Products", "Premium Photo Album", 4),
      h("Customer Experience", "Relaxed, Natural Posing", 4),
    ],
  },
  {
    id: "photo_reels_video",
    allowTypes: ["photography_videography", "events_entertainment", "media_printing_advertising", "custom"],
    priority: 9,
    match: /\b(reel\w*|teaser|trailer|cinematic\s*video|full\s*event\s*video|videograph\w*|highlight\s*film)\b/i,
    options: [
      h("Deliverables & Products", "Cinematic Video", 5),
      h("Deliverables & Products", "Full Event Video", 4),
      h("Deliverables & Products", "Instagram Reels", 4),
      h("Service Quality", "Beautiful Colour Grading", 4),
      h("Service Quality", "Sharp Photo & Video Quality", 4),
    ],
  },
  {
    id: "photo_drone",
    allowTypes: ["photography_videography", "events_entertainment", "real_estate_construction", "custom"],
    priority: 9,
    match: /\b(drone|aerial|fpv)\b/i,
    options: [
      h("Deliverables & Products", "Drone Photos & Videos", 5),
      h("Service Quality", "Sharp Photo & Video Quality", 4),
      h("Service Quality", "Excellent Composition", 4),
    ],
  },
  {
    id: "photo_album_print",
    allowTypes: ["photography_videography", "events_entertainment", "media_printing_advertising", "publishing_stationery", "custom"],
    priority: 9,
    match: /\b(album|photobook|photo\s*frame\w*|photo\s*print\w*|canvas\s*print|acrylic)\b/i,
    options: [
      h("Deliverables & Products", "Premium Photo Album", 5),
      h("Deliverables & Products", "Photo Frames", 4),
      h("Deliverables & Products", "High-Resolution Photos", 4),
      h("Service Quality", "Attention to Detail", 3),
    ],
  },
  // ── Dental Clinic Treatments (strictly medical-safe) ──
  {
    id: "dental_general",
    allowTypes: ["healthcare_wellness", "custom"],
    priority: 9,
    match: /\b(dentist|dental|tooth|teeth|orthodont|cavity|gum\b|oral\s*care|smile\s*design|scaling|rct|root\s*canal|braces|aligner|implant|crown|whitening)\b/i,
    options: [
      h("Service Quality", "Gentle Treatment", 4),
      h("Service Quality", "Professional Dental Care", 4),
      h("Communication & Support", "Clear Explanation", 4),
      h("Techniques & Methods", "Modern Equipment", 3),
      h("Service Quality", "Hygienic Environment", 4),
      h("Customer Experience", "Comfortable Treatment", 4),
      h("Customer Experience", "Friendly Dental Staff", 3),
      h("Speed & Convenience", "Minimal Waiting Time", 3),
    ],
  },
  // ── Pharmacy & Optical (dedicated, distinct from Hospitals) ──
  {
    id: "pharmacy_store",
    allowTypes: ["healthcare_wellness", "chemical_pharma_distribution", "retail_ecommerce", "custom"],
    priority: 10,
    match: /\b(pharmacy|medical\s*store|chemist|medicine\w*|drug\s*store|tablet\w*|prescription\s*refill|pharma)\b/i,
    options: [
      h("Deliverables & Products", "Genuine Medicines Available", 5),
      h("Service Quality", "Proper Batch & Expiry Check", 5),
      h("Communication & Support", "Clear Dosage Guidance", 4),
      h("Speed & Convenience", "Quick Billing & Counter Service", 4),
      h("Value for Money", "Fair MRP / Discount Billing", 3),
      h("Deliverables & Products", "Proper Bill & Receipt", 3),
    ],
  },
  {
    id: "optical_store",
    allowTypes: ["healthcare_wellness", "retail_ecommerce", "fashion_lifestyle", "custom"],
    priority: 10,
    match: /\b(optical\w*|eyewear|spectacle\w*|eyeglasses|frames?\b|sunglass\w*|contact\s*lens|optometr\w*|eye\s*test)\b/i,
    options: [
      h("Service Quality", "Thorough Eye Testing", 5),
      h("Deliverables & Products", "Lens & Frame Variety", 5),
      h("Styles & Designs", "Comfortable Frame Fit", 4),
      h("Professionalism & Expertise", "Helpful Lens Guidance", 4),
      h("Speed & Convenience", "On-Time Glasses Delivery", 4),
      h("Value for Money", "Transparent Frame & Lens Pricing", 3),
    ],
  },
  // ── Bakery & Catering & Cafe (distinct from full-service Restaurant) ──
  {
    id: "bakery_cakes",
    allowTypes: ["food_beverage", "events_entertainment", "custom"],
    priority: 10,
    match: /\b(bakery|cake\w*|pastry|pastries|cupcake|brownie|cookie\w*|dessert\w*|mithai|sweets?\b|bread\b|croissant)\b/i,
    options: [
      h("Deliverables & Products", "Freshly Baked Goods", 5),
      h("Styles & Designs", "Custom Cake Design", 5),
      h("Service Quality", "Delicious Taste & Soft Texture", 5),
      h("Service Quality", "Proper Packaging", 4),
      h("Speed & Convenience", "Ready Right on Time", 4),
      h("Value for Money", "Great Value for Money", 3),
    ],
  },
  {
    id: "catering_service",
    allowTypes: ["food_beverage", "events_entertainment", "custom"],
    priority: 10,
    match: /\b(cater\w*|buffet|live\s*counter|banquet\s*food|party\s*order|event\s*food)\b/i,
    options: [
      h("Deliverables & Products", "Wide Menu Spread", 5),
      h("Service Quality", "Consistent Taste Across Dishes", 5),
      h("Service Quality", "Hygienic Preparation", 4),
      h("Speed & Convenience", "On-Time Setup & Hot Serving", 5),
      h("Customer Experience", "Polite Serving Staff", 4),
      h("Overall Satisfaction", "Guests Loved the Food", 4),
    ],
  },
  // ── Beauty Products Retail (distinct from Salon services) ──
  {
    id: "beauty_products",
    allowTypes: ["beauty_personal_care", "retail_ecommerce", "fashion_lifestyle", "custom"],
    priority: 10,
    match: /\b(cosmetic\w*|beauty\s*product\w*|skincare\s*store|makeup\s*store|perfume\w*|fragrance\w*|serum\w*|lipstick)\b/i,
    options: [
      h("Deliverables & Products", "Genuine Beauty Products", 5),
      h("Deliverables & Products", "Wide Shade & Brand Variety", 5),
      h("Professionalism & Expertise", "Helpful Skin & Shade Advice", 4),
      h("Service Quality", "Sealed Fresh Packaging", 4),
      h("Value for Money", "Transparent Pricing", 3),
    ],
  },
  // ── Cleaning & Laundry (distinct from general Repairs) ──
  {
    id: "cleaning_service",
    allowTypes: ["home_services_repairs", "travel_tourism", "manufacturing_industrial", "custom"],
    priority: 10,
    match: /\b(deep\s*clean\w*|home\s*clean|office\s*clean|sofa\s*clean|carpet\s*clean|bathroom\s*clean|kitchen\s*clean|sanitiz\w*|pest\s*control|termite)\b/i,
    options: [
      h("Service Quality", "Thorough Spotless Cleaning", 5),
      h("Techniques & Methods", "Proper Cleaning Tools & Safe Products", 5),
      h("Speed & Convenience", "Arrived Right on Time", 4),
      h("Customer Experience", "Polite & Careful Crew", 4),
      h("Service Quality", "Clean Work Area", 4),
      h("Value for Money", "Transparent Pricing", 3),
    ],
  },
  {
    id: "laundry_dry_clean",
    allowTypes: ["home_services_repairs", "fashion_lifestyle", "custom"],
    priority: 10,
    match: /\b(laundry|dry\s*clean\w*|ironing|steam\s*press|wash\s*&\s*fold|stain\s*removal)\b/i,
    options: [
      h("Service Quality", "Fresh, Spotless Garments", 5),
      h("Service Quality", "Careful with Delicate Fabrics", 5),
      h("Deliverables & Products", "Crisp Pressing & Folding", 4),
      h("Speed & Convenience", "On-Time Pickup & Delivery", 4),
      h("Value for Money", "Fair Per-Item Pricing", 3),
    ],
  },
  // ── Veterinary vs Pet Grooming ──
  {
    id: "veterinary_care",
    allowTypes: ["pets_agriculture_nature", "healthcare_wellness", "custom"],
    priority: 10,
    match: /\b(vet\b|veterinar\w*|animal\s*clinic|pet\s*clinic|pet\s*hospital|pet\s*vaccin\w*|deworm\w*)\b/i,
    options: [
      h("Professionalism & Expertise", "Caring Veterinarians", 5),
      h("Service Quality", "Gentle Handling of My Pet", 5),
      h("Communication & Support", "Clear Care & Diet Guidance", 4),
      h("Service Quality", "Clean & Hygienic Clinic", 4),
      h("Speed & Convenience", "Smooth Appointment Timing", 3),
    ],
  },
  // ── Courier & Express Parcel ──
  {
    id: "courier_service",
    allowTypes: ["rentals_leasing", "retail_ecommerce", "custom"],
    priority: 10,
    match: /\b(courier|parcel|express\s*delivery|speed\s*post|document\s*delivery|same[\s-]*day\s*delivery)\b/i,
    options: [
      h("Speed & Convenience", "Fast On-Time Delivery", 5),
      h("Deliverables & Products", "Intact, Undamaged Parcel", 5),
      h("Communication & Support", "Accurate Tracking Updates", 4),
      h("Service Quality", "Easy Pickup & Drop", 4),
      h("Value for Money", "Transparent Shipping Rates", 3),
    ],
  },
  // ── Insurance & Banking (distinct from general Consulting) ──
  {
    id: "insurance_service",
    allowTypes: ["finance_banking", "business_professional_services", "custom"],
    priority: 10,
    match: /\b(insurance|policy|claim\w*|health\s*plan|term\s*plan|motor\s*insurance|life\s*cover|premium\b)\b/i,
    options: [
      h("Communication & Support", "Clear Policy Terms Explained", 5),
      h("Speed & Convenience", "Smooth Claim Assistance", 5),
      h("Value for Money", "Honest Coverage Options", 4),
      h("Communication & Support", "Quick Follow-Up Updates", 4),
      h("Deliverables & Products", "Complete Policy Documents", 3),
    ],
  },
  {
    id: "banking_branch",
    allowTypes: ["finance_banking", "custom"],
    priority: 10,
    match: /\b(bank\b|banking|account\s*open|kyc|fd\b|fixed\s*deposit|remittance|locker|branch\s*service)\b/i,
    options: [
      h("Speed & Convenience", "Minimal Queue & Quick Service", 5),
      h("Customer Experience", "Polite & Helpful Bank Staff", 5),
      h("Communication & Support", "Clear Procedure Guidance", 4),
      h("Service Quality", "Secure, Confidential Handling", 4),
      h("Deliverables & Products", "Prompt Account Documentation", 3),
    ],
  },
  // ── Accounting & Tax ──
  {
    id: "accounting_tax",
    allowTypes: ["business_professional_services", "finance_banking", "legal_notary_compliance", "custom"],
    priority: 10,
    match: /\b(gst|income\s*tax|itr|chartered\s*account|ca\b|bookkeep\w*|tally|tds|audit\w*|tax\s*filing|balance\s*sheet)\b/i,
    options: [
      h("Service Quality", "Accurate Filing & Reconciliation", 5),
      h("Speed & Convenience", "Completed Before Deadlines", 5),
      h("Deliverables & Products", "Clear Financial Reports", 4),
      h("Communication & Support", "Simple Tax Guidance", 4),
      h("Value for Money", "Transparent Professional Fees", 3),
    ],
  },
  // ── Coaching Centres vs Schools ──
  {
    id: "coaching_center",
    allowTypes: ["education_coaching", "custom"],
    priority: 10,
    match: /\b(coaching|tuition|neet|jee|upsc|ielts|gre|gmat|cat\b|mock\s*test|exam\s*prep|spoken\s*english|foundation\s*batch)\b/i,
    options: [
      h("Deliverables & Products", "Exam-Focused Study Material", 5),
      h("Techniques & Methods", "Regular Mock Tests & Review", 5),
      h("Communication & Support", "Dedicated Doubt Clarification", 4),
      h("Professionalism & Expertise", "Experienced Subject Faculty", 4),
      h("Results & Outcomes", "Improved Confidence & Progress", 4),
    ],
  },
  // ── Energy, Security, Telecom, Waste, HR, Testing, Agriculture, Materials, Local, Trade, Kids, Senior, Art, Creator, Docs, Rentals, Minerals, Industrial, Wholesale, NGO, Books ──
  {
    id: "energy_solar",
    priority: 9,
    match: /\b(solar|inverter|battery|ups|generator|ev\s*charg\w*|power\s*backup|panel\s*install)\b/i,
    options: [
      h("Results & Outcomes", "Steady Backup & Output", 5),
      h("Service Quality", "Neat, Safe Wiring & Install", 4),
      h("Communication & Support", "Clear Savings & Warranty Info", 4),
      h("Deliverables & Products", "Net-Metering & Setup Support", 3),
    ],
  },
  {
    id: "security_cctv",
    priority: 9,
    match: /\b(cctv|camera\s*install|access\s*control|biometric|fire\s*safety|alarm|security\s*guard|surveillance|intercom)\b/i,
    options: [
      h("Deliverables & Products", "Clear Camera Coverage", 5),
      h("Service Quality", "Neat Cabling & Clean Install", 4),
      h("Communication & Support", "Easy Mobile App Demo", 4),
      h("Professionalism & Expertise", "Alert, Disciplined Staff", 4),
    ],
  },
  {
    id: "telecom_fiber",
    priority: 9,
    match: /\b(broadband|fiber|fibre|wi-?fi|internet|sim\b|dth|telecom|mobile\s*plan|router)\b/i,
    options: [
      h("Service Quality", "Fast, Stable Speed", 5),
      h("Service Quality", "Clean Cable Installation", 4),
      h("Communication & Support", "Quick Issue Resolution", 4),
      h("Value for Money", "Clear Plan & Billing", 3),
    ],
  },
  {
    id: "waste_recycling",
    priority: 9,
    match: /\b(recycl\w*|waste|scrap|e-?waste|stp|etp|water\s*treat|compost|garbage|sanitation)\b/i,
    options: [
      h("Speed & Convenience", "Punctual, Clean Pickup", 5),
      h("Value for Money", "Accurate Weighing & Payout", 4),
      h("Deliverables & Products", "Compliance Disposal Docs", 4),
      h("Service Quality", "Safe, Tidy Handling", 3),
    ],
  },
  {
    id: "hr_staffing",
    priority: 9,
    match: /\b(recruit\w*|staffing|hiring|placement|payroll|manpower|background\s*verif|hr\s*consult|talent)\b/i,
    options: [
      h("Deliverables & Products", "Well-Screened Candidates", 5),
      h("Speed & Convenience", "Fast Interview Scheduling", 4),
      h("Service Quality", "Accurate Payroll & Compliance", 4),
      h("Communication & Support", "Honest, Timely Updates", 4),
    ],
  },
  {
    id: "testing_engineering",
    priority: 9,
    match: /\b(calibrat\w*|soil\s*test|water\s*test|material\s*test|ndt|survey\w*|geotech|engineering\s*design|cad\b|testing\s*lab)\b/i,
    options: [
      h("Deliverables & Products", "Accurate, Certified Reports", 5),
      h("Service Quality", "Thorough Technical Checking", 4),
      h("Speed & Convenience", "Delivered on Schedule", 4),
      h("Communication & Support", "Clear Explanation of Findings", 4),
    ],
  },
  {
    id: "agri_farm",
    priority: 9,
    match: /\b(seed\w*|fertiliz\w*|pesticid\w*|tractor|irrigation|drip\b|sprinkler|dairy|poultry|nursery|sapling|crop\b|fodder)\b/i,
    options: [
      h("Deliverables & Products", "Genuine Quality Farm Inputs", 5),
      h("Communication & Support", "Practical Crop Advice", 4),
      h("Deliverables & Products", "Healthy Plants / Fresh Supply", 4),
      h("Value for Money", "Fair Rate & Timely Delivery", 3),
    ],
  },
  {
    id: "building_materials",
    priority: 9,
    match: /\b(cement|steel|tmt|sand|aggregate|granite|marble|brick|plywood|laminate|sanitary|hardware|paint\s*shop|roofing|glass\s*work)\b/i,
    options: [
      h("Deliverables & Products", "Genuine Branded Stock", 5),
      h("Service Quality", "Accurate Count & Weighing", 4),
      h("Speed & Convenience", "Timely Site Delivery", 4),
      h("Deliverables & Products", "Clear GST Quote & Billing", 3),
    ],
  },
  {
    id: "trade_cargo",
    priority: 9,
    match: /\b(customs|import|export|freight\s*forward|air\s*cargo|sea\s*cargo|shipping\s*line|container|port|marine|boat|charter|aviation)\b/i,
    options: [
      h("Deliverables & Products", "Smooth Customs Documents", 5),
      h("Service Quality", "Safe Transit & Tracking", 4),
      h("Value for Money", "Clear Duties & Freight Quote", 4),
      h("Speed & Convenience", "On-Time Cargo Handover", 4),
    ],
  },
  {
    id: "kids_preschool",
    priority: 9,
    match: /\b(daycare|preschool|playschool|kindergarten|crèche|creche|baby\s*care|toy\b|kids?\s*play|soft\s*play|activity\s*class)\b/i,
    options: [
      h("Service Quality", "Safe, Clean Play Area", 5),
      h("Customer Experience", "Warm, Caring Teachers", 4),
      h("Results & Outcomes", "Child Felt Happy & Settled", 4),
      h("Communication & Support", "Clear Parent Updates", 4),
    ],
  },
  {
    id: "senior_care",
    priority: 9,
    match: /\b(senior|elder|old\s*age|assisted\s*living|home\s*nurse|caregiver|wheelchair|mobility\s*aid|hearing\s*aid)\b/i,
    options: [
      h("Service Quality", "Gentle, Dignified Care", 5),
      h("Professionalism & Expertise", "Attentive, Patient Caregivers", 4),
      h("Service Quality", "Clean & Accessible Space", 4),
      h("Communication & Support", "Reassuring Family Updates", 4),
    ],
  },
  {
    id: "art_handmade",
    priority: 9,
    match: /\b(handmade|handcraft|pottery|ceramic\s*art|resin|candle|macrame|painting|canvas\s*art|portrait\s*art|custom\s*gift|hamper)\b/i,
    options: [
      h("Deliverables & Products", "Beautiful Handmade Finish", 5),
      h("Styles & Designs", "Matched Custom Request", 4),
      h("Deliverables & Products", "Safe, Gift-Ready Packing", 4),
      h("Styles & Designs", "Unique, Thoughtful Details", 3),
    ],
  },
  {
    id: "creator_media",
    priority: 9,
    match: /\b(podcast|youtube|thumbnail|voice\s*over|script\s*writ|ugc|creator|influencer|video\s*edit|motion\s*graphic|animation)\b/i,
    options: [
      h("Service Quality", "Clean Pacing & Crisp Edit", 5),
      h("Styles & Designs", "Captured Our Exact Style", 4),
      h("Speed & Convenience", "Fast Revisions & Delivery", 4),
      h("Results & Outcomes", "Strong Audience Response", 3),
    ],
  },
  {
    id: "docs_civic",
    priority: 9,
    match: /\b(affidavit|stamp\s*paper|marriage\s*regist|property\s*deed|encumbrance|passport|aadhaar|aadhar|pan\s*card|apostille|attestation)\b/i,
    options: [
      h("Deliverables & Products", "Accurate, Error-Free Papers", 5),
      h("Communication & Support", "Clear Checklist Upfront", 4),
      h("Speed & Convenience", "Smooth Queue & Fast Filing", 4),
      h("Value for Money", "Transparent Fee Breakup", 3),
    ],
  },
  {
    id: "rentals_space",
    priority: 9,
    match: /\b(car\s*rental|bike\s*rental|self\s*drive|camera\s*rental|equipment\s*rental|generator\s*rental|cowork|co-?working|office\s*space|lease)\b/i,
    options: [
      h("Deliverables & Products", "Clean, Ready-to-Use Condition", 5),
      h("Value for Money", "Clear Deposit & Return Rules", 4),
      h("Value for Money", "Zero Hidden Charges", 4),
      h("Speed & Convenience", "Smooth Pickup & Handover", 4),
    ],
  },
  {
    id: "travel_tours_transport",
    allowTypes: ["travel_tourism", "rentals_leasing", "events_entertainment", "custom"],
    priority: 10,
    match: /\b(travel|tour|trip|taxi|cab|chauffeur|outstation|airport\s*transfer|airport\s*pickup|tempo\s*traveller|itinerary|holiday\s*package|flight\s*booking|visa\s*consult|bus\s*ticket|train\s*ticket)\b/i,
    options: [
      h("Service Quality", "Well-Planned Tours", 5),
      h("Customer Experience", "Comfortable Travel", 5),
      h("Speed & Convenience", "Smooth Booking", 4),
      h("Communication & Support", "Booking Assistance", 4),
      h("Deliverables & Products", "Travel Itinerary", 4),
      h("Service Quality", "Reliable Arrangements", 4),
    ],
  },
  {
    id: "minerals_bulk",
    priority: 9,
    match: /\b(quarry|mineral|ore\b|coal|silica|bauxite|limestone|stone\s*crush|aggregate|boulder)\b/i,
    options: [
      h("Deliverables & Products", "Consistent Material Grade", 5),
      h("Service Quality", "Accurate Weighbridge Measure", 4),
      h("Speed & Convenience", "Timely Bulk Dispatch", 4),
      h("Deliverables & Products", "Clear Invoice & Permits", 3),
    ],
  },
  {
    id: "industrial_facility",
    priority: 9,
    match: /\b(cold\s*storage|warehouse|facility\s*manage|housekeep\w*\s*contract|industrial\s*clean|manpower\s*supply|fabrication|cnc|machin\w*|packaging\s*material|corrugated)\b/i,
    options: [
      h("Service Quality", "Consistent Specs & Quality", 5),
      h("Service Quality", "Safe, Compliant Execution", 4),
      h("Customer Benefits", "Minimal Downtime", 4),
      h("Speed & Convenience", "On-Time Bulk Dispatch", 3),
    ],
  },
  {
    id: "wholesale_fmcg",
    priority: 9,
    match: /\b(wholesale|distributor|stockist|bulk\s*order|fmcg|dealer|resell|supply\s*chain)\b/i,
    options: [
      h("Deliverables & Products", "Fresh, Genuine Bulk Stock", 5),
      h("Value for Money", "Fair Wholesale Pricing", 4),
      h("Speed & Convenience", "Fast, Accurate Dispatch", 4),
      h("Deliverables & Products", "Clean GST Billing", 3),
    ],
  },
  {
    id: "ngo_community",
    priority: 9,
    match: /\b(ngo|charity|donation|non-?profit|foundation|charitable\s*trust|shelter|volunteer|community\s*service)\b/i,
    options: [
      h("Communication & Support", "Transparent Use of Support", 5),
      h("Customer Experience", "Warm, Caring Volunteers", 4),
      h("Results & Outcomes", "Meaningful Community Impact", 4),
      h("Speed & Convenience", "Easy to Participate", 3),
    ],
  },
  {
    id: "books_stationery",
    priority: 9,
    match: /\b(book\s*store|bookshop|stationery|notebook|textbook|office\s*suppl|art\s*suppl|printer\s*paper)\b/i,
    options: [
      h("Deliverables & Products", "Good Stock & Edition Range", 5),
      h("Deliverables & Products", "Quality Paper & Products", 4),
      h("Value for Money", "Fair Prices & Fast Billing", 4),
      h("Customer Experience", "Helpful Staff Finding Items", 3),
    ],
  },
];

/**
 * Returns the deduplicated base library highlights for a given `(industryCategory, businessType)`.
 * Used by both the public highlight engine and the Master Admin library browser.
 */
export function getCategoryLibrary(
  industryCategory?: string | null,
  businessType?: string | null,
  contextText?: string | null,
): readonly LibraryHighlight[] {
  const cat = (industryCategory ?? "").trim().toLowerCase();
  const bt = (businessType ?? "").trim().toLowerCase() as BusinessTypeId;
  const ctx = (contextText ?? "").replace(/_/g, " ").trim();
  const effectiveKey =
    cat && UNIVERSAL_CATEGORY_LIBRARIES[cat]
      ? cat
      : (UNIVERSAL_TYPE_FALLBACK_MAP[bt] ?? "other_custom_business_types");

  if (effectiveKey === "travel_tourism_hospitality" && ctx) {
    const isTravel = /\b(travel|tour|trip|taxi|cab|chauffeur|airport|outstation|flight|visa|holiday|itinerary|car\s*rental|bike\s*rental|self[\s-]*drive|tempo|bus|train|cruise|agency|operator|passport|transfer|transport)\b/i.test(ctx);
    const isHotel = /\b(hotel|resort|room|stay|lodge|villa|homestay|hostel|guest\s*house|service\s*apartment|accommodation|camp)\b/i.test(ctx);
    if (isTravel && !isHotel) return TRAVEL_TOURISM_BASE;
  }

  if (effectiveKey === "healthcare_medical" && ctx) {
    const isDental = /\b(dentist|dental|tooth|teeth|orthodont|cavity|gum\b|oral\s*care|smile\s*design|scaling|rct|root\s*canal|braces|aligner|implant|crown|whitening)\b/i.test(ctx);
    if (isDental) return DENTAL_BASE;
  }

  return UNIVERSAL_CATEGORY_LIBRARIES[effectiveKey] ?? UNIVERSAL_CATEGORY_LIBRARIES["other_custom_business_types"]!;
}

/**
 * Finds duplicate labels across a highlight list (case-insensitive) for Master Admin library audits.
 */
export function findDuplicateHighlightLabels(options: readonly LibraryHighlight[]): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  for (const opt of options) {
    const k = opt.label.trim().toLowerCase();
    if (seen.has(k)) dupes.add(opt.label.trim());
    else seen.add(k);
  }
  return [...dupes];
}
