// Pre-built, non-destructive Vertical Starter Packs for 1-click Business Setup onboarding.
// Merging a starter pack never deletes or overwrites an owner's existing services or sub-items.

export type StarterServiceDef = {
  name: string;
  service_type: "repeat" | "one-time";
  service_category: "General" | "Veg" | "Non-Veg";
  sub_services: string[];
};

export type VerticalStarterPack = {
  id: string;
  label: string;
  businessTypes: readonly string[];
  description: string;
  services: readonly StarterServiceDef[];
};

export const VERTICAL_STARTER_PACKS: readonly VerticalStarterPack[] = [
  {
    id: "restaurant",
    label: "Restaurant / Cafe",
    businessTypes: ["food_beverage"],
    description: "Dine-in, takeaway, delivery, beverages & desserts",
    services: [
      { name: "Dine-In Experience", service_type: "repeat", service_category: "General", sub_services: ["Starters", "Main Course", "Table Service", "Ambience"] },
      { name: "Takeaway & Parcel", service_type: "repeat", service_category: "General", sub_services: ["Quick Pickup", "Packaging Quality", "Order Accuracy"] },
      { name: "Online Delivery", service_type: "repeat", service_category: "General", sub_services: ["Hot Delivery", "Timely Arrival", "Spill-Free Packing"] },
      { name: "Beverages & Desserts", service_type: "repeat", service_category: "Veg", sub_services: ["Coffee & Tea", "Mocktails / Juices", "Desserts"] },
    ],
  },
  {
    id: "healthcare",
    label: "Clinic / Dental",
    businessTypes: ["healthcare_wellness"],
    description: "Consultation, dental care, diagnostics & follow-ups",
    services: [
      { name: "Consultation", service_type: "repeat", service_category: "General", sub_services: ["Appointment Scheduling", "Doctor Explanation", "Waiting Experience"] },
      { name: "Orthodontics", service_type: "repeat", service_category: "General", sub_services: ["Braces Consultation", "Aligners", "Periodic Adjustment"] },
      { name: "Diagnostics & Lab", service_type: "repeat", service_category: "General", sub_services: ["Sample Collection", "Report Timeliness", "Cleanliness"] },
      { name: "Follow-Up Care", service_type: "repeat", service_category: "General", sub_services: ["Support Desk", "Clear Instructions", "Billing Transparency"] },
    ],
  },
  {
    id: "photography",
    label: "Photography & Studio",
    businessTypes: ["photography_videography"],
    description: "Weddings, events, portraits, albums & editing",
    services: [
      { name: "Wedding Photography", service_type: "one-time", service_category: "General", sub_services: ["Traditional Photography", "Candid Photography", "Pre-Wedding Shoot"] },
      { name: "Videography & Films", service_type: "one-time", service_category: "General", sub_services: ["Cinematic Wedding Film", "Event Highlights", "Drone Coverage"] },
      { name: "Birthday & Event Coverage", service_type: "one-time", service_category: "General", sub_services: ["Full Event Shoot", "Family Portraits", "Stage Coverage"] },
      { name: "Album Design & Printing", service_type: "one-time", service_category: "General", sub_services: ["Photo Selection", "Album Layout & Print", "Color Grading & Retouching"] },
    ],
  },
  {
    id: "salon",
    label: "Salon & Spa",
    businessTypes: ["beauty_personal_care"],
    description: "Hair, skincare, bridal & grooming services",
    services: [
      { name: "Hair Services", service_type: "repeat", service_category: "General", sub_services: ["Haircut & Styling", "Hair Color", "Hair Spa"] },
      { name: "Skin & Facial Care", service_type: "repeat", service_category: "General", sub_services: ["Facial Treatment", "Clean-Up", "Consultation"] },
      { name: "Bridal & Occasion Makeup", service_type: "one-time", service_category: "General", sub_services: ["Trial Session", "Bridal Makeup", "Draping & Styling"] },
      { name: "Grooming & Hygiene", service_type: "repeat", service_category: "General", sub_services: ["Clean Tools", "Friendly Staff", "On-Time Slots"] },
    ],
  },
  {
    id: "retail",
    label: "Retail & Jewellery",
    businessTypes: ["retail_ecommerce", "jewelry_accessories", "fashion_lifestyle"],
    description: "In-store shopping, selection, billing & delivery",
    services: [
      { name: "Product Selection", service_type: "repeat", service_category: "General", sub_services: ["Variety & Stock", "Quality Check", "Staff Guidance"] },
      { name: "Billing & Exchange", service_type: "repeat", service_category: "General", sub_services: ["Quick Checkout", "Transparent Pricing", "Easy Exchange"] },
      { name: "Custom Orders", service_type: "one-time", service_category: "General", sub_services: ["Design Assistance", "Delivery Timeline", "Finishing Quality"] },
      { name: "After-Sales Support", service_type: "repeat", service_category: "General", sub_services: ["Warranty Support", "Follow-Up Help", "Care Guidance"] },
    ],
  },
  {
    id: "automotive",
    label: "Auto Sales & Service",
    businessTypes: ["automotive"],
    description: "Vehicle purchase, test drive, servicing & valet",
    services: [
      { name: "Vehicle Purchase", service_type: "one-time", service_category: "General", sub_services: ["Variant Explanation", "Test Drive", "Delivery Handover"] },
      { name: "Service & Repairs", service_type: "repeat", service_category: "General", sub_services: ["Inspection & Estimate", "Repair Quality", "On-Time Delivery"] },
      { name: "Valet & Reception", service_type: "repeat", service_category: "General", sub_services: ["Valet Parking", "Waiting Lounge", "Clear Updates"] },
      { name: "Spares & Accessories", service_type: "repeat", service_category: "General", sub_services: ["Genuine Parts", "Fitment Quality", "Transparent Billing"] },
    ],
  },
  {
    id: "education",
    label: "School & Coaching",
    businessTypes: ["education_training"],
    description: "Courses, teaching quality, doubt support & admin",
    services: [
      { name: "Courses & Batches", service_type: "repeat", service_category: "General", sub_services: ["Teaching Clarity", "Study Material", "Batch Schedule"] },
      { name: "Student Support", service_type: "repeat", service_category: "General", sub_services: ["Doubt Clearing", "Progress Updates", "Parent Communication"] },
      { name: "Facilities & Safety", service_type: "repeat", service_category: "General", sub_services: ["Classrooms", "Clean Campus", "Reception & Admin"] },
    ],
  },
  {
    id: "hospitality",
    label: "Hotel & Stay",
    businessTypes: ["travel_tourism"],
    description: "Rooms, check-in, housekeeping & dining",
    services: [
      { name: "Room & Comfort", service_type: "repeat", service_category: "General", sub_services: ["Room Cleanliness", "Bedding & AC", "Quiet Atmosphere"] },
      { name: "Check-In & Front Desk", service_type: "repeat", service_category: "General", sub_services: ["Smooth Check-In", "Helpful Concierge", "Easy Check-Out"] },
      { name: "Housekeeping & Dining", service_type: "repeat", service_category: "General", sub_services: ["Breakfast Quality", "Room Service", "Maintenance"] },
    ],
  },
  {
    id: "professional",
    label: "Professional Services",
    businessTypes: ["professional_services", "finance_banking", "legal_notary_compliance"],
    description: "Advisory, documentation, compliance & timelines",
    services: [
      { name: "Advisory & Consultation", service_type: "repeat", service_category: "General", sub_services: ["Clear Guidance", "Response Speed", "Transparent Fees"] },
      { name: "Documentation & Filing", service_type: "one-time", service_category: "General", sub_services: ["Accuracy", "On-Time Completion", "Status Updates"] },
      { name: "Client Support", service_type: "repeat", service_category: "General", sub_services: ["Polite Team", "Easy Coordination", "Follow-Through"] },
    ],
  },
  {
    id: "home_services",
    label: "Home Services & Repairs",
    businessTypes: ["home_services_repairs", "construction_real_estate"],
    description: "On-site visits, repairs, cleanliness & pricing",
    services: [
      { name: "On-Site Inspection", service_type: "one-time", service_category: "General", sub_services: ["Punctual Arrival", "Clear Diagnosis", "Upfront Quote"] },
      { name: "Repair & Installation", service_type: "one-time", service_category: "General", sub_services: ["Workmanship", "Clean Work Area", "Post-Service Check"] },
      { name: "Maintenance Plans", service_type: "repeat", service_category: "General", sub_services: ["Reminder Calls", "Fair Pricing", "Reliable Support"] },
    ],
  },
];

/** Returns starter packs ordered with best-matching industry types first. */
export function starterPacksForBusinessType(businessType?: string | null): VerticalStarterPack[] {
  const t = (businessType ?? "").trim().toLowerCase();
  const matched = VERTICAL_STARTER_PACKS.filter((p) => p.businessTypes.includes(t));
  const rest = VERTICAL_STARTER_PACKS.filter((p) => !p.businessTypes.includes(t));
  return [...matched, ...rest];
}

/**
 * Non-destructively merges a starter pack into existing services:
 * keeps every existing service untouched, adds missing services, and appends missing sub-items.
 */
export function mergeStarterPack<
  T extends { name: string; service_type: string; service_category: string; sub_services: string[] },
>(
  existing: readonly T[],
  pack: VerticalStarterPack,
  createRow: (def: StarterServiceDef) => T,
): { next: T[]; addedServices: number; addedSubs: number } {
  const next = existing.map((s) => ({ ...s, sub_services: [...s.sub_services] }));
  let addedServices = 0;
  let addedSubs = 0;
  for (const def of pack.services) {
    const key = def.name.trim().toLowerCase();
    const hit = next.find((s) => s.name.trim().toLowerCase() === key);
    if (!hit) {
      next.push(createRow(def));
      addedServices += 1;
      addedSubs += def.sub_services.length;
    } else {
      const seen = new Set(hit.sub_services.map((x) => x.trim().toLowerCase()));
      for (const sub of def.sub_services) {
        if (!seen.has(sub.trim().toLowerCase())) {
          hit.sub_services.push(sub);
          seen.add(sub.trim().toLowerCase());
          addedSubs += 1;
        }
      }
    }
  }
  return { next, addedServices, addedSubs };
}
