// Universal Review Page Configuration, Selection Registry & Dynamic Aspect Engine.
// Single authoritative layer connecting:
//   Business Setup → Public Review Page → Customer Selections → AI Review Writer → Analytics
// Pure functions so both server (`public-review.server.ts`) and UI (`ReviewWriter.tsx`)
// compute the exact same allowed offerings, related add-ons, dynamic aspects, and config version.
// Zero hardcoded fake offerings: customers only ever see what the business actually configured.

import type { BusinessTypeId } from "./business-types";
import {
  getCategoryLibrary,
  UNIVERSAL_SERVICE_VARIANT_RULES,
  type HighlightGroup,
  type LibraryHighlight,
} from "./highlight-library";
import type { ChecklistItem, ServiceItem, StaffMember } from "./review-rules";

export type DynamicAspectOption = {
  /** Stable deterministic ID (`dyn:<slug>`). */
  id: string;
  label: string;
  section: string;
};

export type ReviewPageConfig = {
  /** Lightweight deterministic fingerprint of the live public review configuration. */
  configVersion: string;
  /** Number of configured customer-facing services. */
  serviceCount: number;
  /** Number of configured active staff members. */
  staffCount: number;
  /** Show a quick service search input when a business has many offerings. */
  showSearchServices: boolean;
  /** True when the owner has configured custom `checklist_items`. */
  hasCustomChecklist: boolean;
  /** Related cross-service add-on patterns this business actually offers. */
  relatedServiceIds: string[];
};

const ADDON_RULES: readonly {
  /** Categories/types this add-on rule applies to (empty = match by service text only). */
  matchSource: RegExp;
  /** Pattern identifying add-on/companion services actually configured by the business. */
  matchAddon: RegExp;
}[] = [
  // Photography / Videography / Creative Production — Album, Prints, Editing, Drone apply across ALL shoot types.
  {
    matchSource: /\b(photo|photography|shoot|wedding|birthday|event|portrait|maternity|baby|fashion|commercial|product|pre-wedding|post-wedding|video|videography|film|coverage|cinema|candid)\b/i,
    matchAddon: /\b(album|print|prints|frame|editing|post[\s-]?production|retouch|drone|aerial|teaser|trailer|reel|video|videography|candid|cinematic|highlight|photobook|coffee table)\b/i,
  },
  // Food & Beverage / Catering — Drinks, Desserts, Breads, Packaging, Delivery companion items.
  {
    matchSource: /\b(biryani|curry|meal|thali|dinner|lunch|breakfast|tiffin|pizza|burger|pasta|starter|main|dining|dine|food|dish|combo|catering|buffet)\b/i,
    matchAddon: /\b(beverage|drink|juice|shake|coffee|tea|mocktail|cocktail|dessert|sweet|ice cream|cake|bakery|starter|bread|naan|roti|delivery|takeaway|packaging|salad)\b/i,
  },
  // Healthcare & Wellness — Diagnostics, Lab, Pharmacy, Follow-up, Physiotherapy companions.
  {
    matchSource: /\b(consult|checkup|check-up|doctor|physician|dental|ortho|cardio|derma|skin|ent|eye|pediatr|gynec|surgery|treatment|therapy|clinic|hospital|care|scan)\b/i,
    matchAddon: /\b(lab|diagnostic|test|x-ray|scan|pharmacy|medicine|physio|rehab|follow[\s-]?up|counsel|billing|reception|ambulance|emergency|nursing)\b/i,
  },
  // Retail, Jewellery, Fashion & Electronics — Accessories, Alterations, Repair, Delivery, Warranty.
  {
    matchSource: /\b(gold|diamond|silver|jewel|ring|necklace|apparel|cloth|saree|suit|shirt|dress|shoe|mobile|laptop|phone|tv|appliance|furniture|product|purchase|sale|buy|store)\b/i,
    matchAddon: /\b(alter|tailor|repair|polish|clean|resize|custom|gift|wrap|install|setup|warranty|exchange|delivery|accessor|billing|appraisal|checkout)\b/i,
  },
  // Automotive — Detailing, Wash, Alignment, Spare Parts, Pickup/Drop companions.
  {
    matchSource: /\b(car|bike|vehicle|auto|service|repair|engine|brake|ac|battery|tyre|tire|sales|purchase|delivery|dent|paint|body)\b/i,
    matchAddon: /\b(wash|detail|polish|ceramic|align|balanc|spare|part|oil|inspect|pickup|drop|towing|insurance|warranty|accessor|valet|parking)\b/i,
  },
  // Education & Coaching — Materials, Tests, Mentoring, Placement, Counselling companions.
  {
    matchSource: /\b(course|class|batch|tuition|coaching|training|workshop|lecture|subject|program|degree|school|college|exam|jee|neet|upsc|ielts)\b/i,
    matchAddon: /\b(material|notes|book|test|mock|doubt|mentor|counsel|placement|career|library|lab|hostel|transport|online|recorded|certificate)\b/i,
  },
  // Hospitality / Travel / Events — Dining, Housekeeping, Transfer, Decor, Sound, Catering companions.
  {
    matchSource: /\b(room|stay|suite|villa|hotel|resort|tour|package|trip|flight|visa|venue|banquet|hall|event|wedding|party|function)\b/i,
    matchAddon: /\b(dining|breakfast|restaurant|room service|housekeep|spa|pool|airport|transfer|pickup|cab|concierge|decor|cater|dj|sound|light|photo|video|anchor|stage)\b/i,
  },
  // Beauty, Salon & Spa — Hair, Skin, Bridal, Nail, Spa companions.
  {
    matchSource: /\b(hair|cut|color|colour|spa|facial|skin|makeup|bridal|groom|wax|thread|manicure|pedicure|nail|massage|beard|styling|salon)\b/i,
    matchAddon: /\b(facial|spa|treatment|keratin|smoothen|nail|makeup|mehendi|head massage|hair wash|consult|product|skincare|bridal|package)\b/i,
  },
  // Repair & Field Services — Inspection, Parts, Cleaning, Warranty companions.
  {
    matchSource: /\b(plumb|electr|carpent|ac|fridge|wash|geyser|ro|purifier|pest|clean|paint|repair|install|mainten|service|job|appliance)\b/i,
    matchAddon: /\b(inspect|spare|part|clean|deep clean|sanitize|warranty|amc|follow[\s-]?up|emergency|maintenance|testing)\b/i,
  },
  // Legal, Finance, Tax & Professional Services — Filing, Audit, Documentation, Advisory.
  {
    matchSource: /\b(legal|law|advocate|notar\w*|tax|gst|audit\w*|account\w*|ca\b|loan\w*|insurance|consult\w*|advis\w*|registrat\w*|licens\w*|compliance|agreement)\b/i,
    matchAddon: /\b(document\w*|notar\w*|filing|return\w*|audit\w*|draft\w*|stamp|regist\w*|consult\w*|follow[\s-]?up|advis\w*|verif\w*|billing)\b/i,
  },
  // Manufacturing, Hardware, Building Materials, Wholesale & Pharma — Bulk, Supply, Transport, QC.
  {
    matchSource: /\b(cement|steel|tile\w*|paint\w*|hardware|material\w*|manufactur\w*|wholesale|bulk|chemical\w*|pharma\w*|medicine\w*|equipment|machin\w*|supply|distribut\w*)\b/i,
    matchAddon: /\b(deliver\w*|transport\w*|loading|unloading|install\w*|quality|test\w*|batch|invoice|gst|quote\w*|bulk|dispatch|pack\w*|support)\b/i,
  },
  // Pets, Veterinary, Farming & Agri-Tech — Grooming, Vaccination, Feed, Supplies, Advisory.
  {
    matchSource: /\b(pet\w*|dog\w*|cat\w*|vet\w*|groom\w*|board\w*|farm\w*|crop\w*|soil|agri\w*|seed\w*|fertiliz\w*|nursery|plant\w*|dairy)\b/i,
    matchAddon: /\b(groom\w*|vaccin\w*|check-?up|food|feed|board\w*|train\w*|soil|spray\w*|equipment|deliver\w*|consult\w*|advis\w*|accessor\w*)\b/i,
  },
  // Rentals, Leasing & Logistics — Pickup, Drop, Packing, Insurance, Driver.
  {
    matchSource: /\b(rent\w*|lease|leasing|charter|hire|moving|packer\w*|mover\w*|courier|freight|logistics|cargo|shipping)\b/i,
    matchAddon: /\b(pick-?up|drop|deliver\w*|driver\w*|pack\w*|unpack\w*|insurance|deposit|track\w*|warehouse|storage|support)\b/i,
  },
  // IT, Software, Digital Marketing, Media & Printing — Design, Binding, Hosting, Support.
  {
    matchSource: /\b(software|web\w*|app\w*|it\b|cloud|seo|marketing|social media|design\w*|brand\w*|print\w*|book\w*|brochure|banner|signage|stationery)\b/i,
    matchAddon: /\b(host\w*|domain|mainten\w*|support|train\w*|design\w*|layout|bind\w*|laminat\w*|deliver\w*|content|copy|edit\w*|proofread\w*|analytic\w*)\b/i,
  },
];

/**
 * Returns IDs of companion/add-on services the business ACTUALLY configured that pair naturally
 * with the customer's currently selected services (e.g. Album Design & Printing alongside Birthday,
 * Event, Portrait, or Wedding Photography). Never invents an offering not in `allServices`.
 */
export function findRelatedAddOnServices(
  allServices: readonly ServiceItem[],
  selectedServiceIds: readonly string[],
  limit = 6,
): ServiceItem[] {
  if (!selectedServiceIds.length || allServices.length <= 1) return [];
  const selectedSet = new Set(selectedServiceIds);
  const selectedText = allServices
    .filter((s) => selectedSet.has(s.id))
    .map((s) => `${s.name} ${s.description} ${s.sub_services.join(" ")}`)
    .join(" ");

  const activeRules = ADDON_RULES.filter((r) => r.matchSource.test(selectedText));
  if (!activeRules.length) return [];

  const matched: ServiceItem[] = [];
  for (const svc of allServices) {
    if (selectedSet.has(svc.id)) continue;
    const targetText = `${svc.name} ${svc.description} ${svc.sub_services.join(" ")}`;
    if (activeRules.some((r) => r.matchAddon.test(targetText))) {
      matched.push(svc);
      if (matched.length >= limit) break;
    }
  }
  return matched;
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);

const aspect = (section: string, label: string): DynamicAspectOption => ({
  id: `dyn:${slug(section)}_${slug(label)}`,
  section,
  label,
});

const CATEGORY_ASPECTS: Record<BusinessTypeId, readonly DynamicAspectOption[]> = {
  photography_videography: [
    aspect("Quality & Output", "Sharp photo & video quality"),
    aspect("Quality & Output", "Natural candid moments"),
    aspect("Quality & Output", "Clean editing & colour grading"),
    aspect("Coverage & Delivery", "Well-coordinated team"),
    aspect("Coverage & Delivery", "Punctual & calm coverage"),
    aspect("Coverage & Delivery", "Delivered on time"),
  ],
  food_beverage: [
    aspect("Food & Taste", "Fresh & tasty food"),
    aspect("Food & Taste", "Good portion size"),
    aspect("Food & Taste", "Well-presented & hygienic"),
    aspect("Service & Ambience", "Quick & polite service"),
    aspect("Service & Ambience", "Comfortable atmosphere"),
    aspect("Service & Ambience", "Neat packaging / takeaway"),
  ],
  healthcare_wellness: [
    aspect("Care & Communication", "Clear explanation & listening"),
    aspect("Care & Communication", "Polite & supportive staff"),
    aspect("Visit Experience", "Smooth appointment coordination"),
    aspect("Visit Experience", "Reasonable wait time"),
    aspect("Visit Experience", "Clean & hygienic facility"),
    aspect("Visit Experience", "Easy billing & reception"),
  ],
  retail_ecommerce: [
    aspect("Products & Quality", "Good product quality"),
    aspect("Products & Quality", "Nice variety & availability"),
    aspect("Products & Quality", "Fair & transparent pricing"),
    aspect("Shopping Experience", "Helpful staff guidance"),
    aspect("Shopping Experience", "Smooth billing / checkout"),
    aspect("Shopping Experience", "On-time delivery / packing"),
  ],
  business_professional_services: [
    aspect("Guidance & Clarity", "Clear & practical advice"),
    aspect("Guidance & Clarity", "Accurate documentation"),
    aspect("Guidance & Clarity", "Transparent fees & scope"),
    aspect("Support & Timing", "Responsive follow-up"),
    aspect("Support & Timing", "Completed on schedule"),
    aspect("Support & Timing", "Respectful & professional team"),
  ],
  education_coaching: [
    aspect("Learning Experience", "Clear & easy-to-follow teaching"),
    aspect("Learning Experience", "Well-structured notes & content"),
    aspect("Learning Experience", "Helpful doubt clearing"),
    aspect("Support & Campus", "Regular communication & updates"),
    aspect("Support & Campus", "Supportive faculty & staff"),
    aspect("Support & Campus", "Clean & focused environment"),
  ],
  automotive: [
    aspect("Work & Assistance", "Clear explanation of work / options"),
    aspect("Work & Assistance", "Skilled technical work"),
    aspect("Work & Assistance", "Transparent estimate & billing"),
    aspect("Timeliness & Care", "Ready on promised time"),
    aspect("Timeliness & Care", "Clean vehicle handover"),
    aspect("Timeliness & Care", "Courteous & responsive staff"),
  ],
  jewelry_accessories: [
    aspect("Design & Quality", "Beautiful craftsmanship & finish"),
    aspect("Design & Quality", "Wide selection of designs"),
    aspect("Design & Quality", "Clear weight & billing details"),
    aspect("Service & Trust", "Patient & helpful staff"),
    aspect("Service & Trust", "Honest guidance"),
    aspect("Service & Trust", "Smooth showroom experience"),
  ],
  real_estate_construction: [
    aspect("Clarity & Quality", "Clear documentation & updates"),
    aspect("Clarity & Quality", "Good build / finish quality"),
    aspect("Clarity & Quality", "Honest project walkthrough"),
    aspect("Support", "Responsive team & follow-up"),
    aspect("Support", "Timely milestones / handover"),
    aspect("Support", "Transparent process"),
  ],
  beauty_personal_care: [
    aspect("Result & Hygiene", "Loved the final result"),
    aspect("Result & Hygiene", "Clean tools & hygienic space"),
    aspect("Result & Hygiene", "Gentle & skilled handling"),
    aspect("Appointment", "Listened to my preference"),
    aspect("Appointment", "Relaxing ambience"),
    aspect("Appointment", "On-time appointment"),
  ],
  events_entertainment: [
    aspect("Execution", "Well-planned & coordinated event"),
    aspect("Execution", "Creative setup & presentation"),
    aspect("Execution", "On-time schedule & flow"),
    aspect("Team", "Responsive & polite team"),
    aspect("Team", "Handled changes smoothly"),
    aspect("Team", "Great guest experience"),
  ],
  manufacturing_industrial: [
    aspect("Quality & Accuracy", "Consistent product quality"),
    aspect("Quality & Accuracy", "Met exact specifications"),
    aspect("Quality & Accuracy", "Strong packaging & finish"),
    aspect("Supply & Service", "On-time dispatch & delivery"),
    aspect("Supply & Service", "Clear quotes & GST billing"),
    aspect("Supply & Service", "Responsive coordination"),
  ],
  travel_tourism: [
    aspect("Stay & Comfort", "Clean & comfortable rooms"),
    aspect("Stay & Comfort", "Smooth check-in & check-out"),
    aspect("Stay & Comfort", "Good housekeeping & amenities"),
    aspect("Hospitality", "Warm & helpful staff"),
    aspect("Hospitality", "Well-organized itinerary / plan"),
    aspect("Hospitality", "Convenient location & access"),
  ],
  finance_banking: [
    aspect("Clarity & Trust", "Clear terms & process explained"),
    aspect("Clarity & Trust", "Smooth documentation & approval"),
    aspect("Clarity & Trust", "Transparent charges"),
    aspect("Service", "Quick & helpful staff"),
    aspect("Service", "Timely updates & follow-up"),
    aspect("Service", "Secure & respectful handling"),
  ],
  technology_communication: [
    aspect("Delivery & Quality", "Clean, lasting solution"),
    aspect("Delivery & Quality", "Clear technical explanation"),
    aspect("Delivery & Quality", "Fixed / delivered on time"),
    aspect("Support", "Quick troubleshooting & response"),
    aspect("Support", "Transparent pricing"),
    aspect("Support", "Easy handover & updates"),
  ],
  media_printing_advertising: [
    aspect("Output & Design", "Sharp print / creative quality"),
    aspect("Output & Design", "Accurate colors & finishing"),
    aspect("Output & Design", "Creative & on-brief ideas"),
    aspect("Service", "Quick turnaround & delivery"),
    aspect("Service", "Open to feedback & revisions"),
    aspect("Service", "Clear communication"),
  ],
  building_materials_hardware: [
    aspect("Products & Stock", "Genuine & good quality materials"),
    aspect("Products & Stock", "Good stock & variety"),
    aspect("Products & Stock", "Fair & clear pricing"),
    aspect("Dispatch & Advice", "Helpful technical guidance"),
    aspect("Dispatch & Advice", "On-time site / store delivery"),
    aspect("Dispatch & Advice", "Neat loading & billing"),
  ],
  publishing_stationery: [
    aspect("Quality & Selection", "Good print / paper quality"),
    aspect("Quality & Selection", "Wide variety & availability"),
    aspect("Quality & Selection", "Reasonable pricing"),
    aspect("Service", "Helpful staff assistance"),
    aspect("Service", "Quick order & billing"),
    aspect("Service", "Careful packing & delivery"),
  ],
  fashion_lifestyle: [
    aspect("Quality & Fit", "Great fabric & finishing"),
    aspect("Quality & Fit", "Accurate fitting & sizing"),
    aspect("Quality & Fit", "Good collection & styles"),
    aspect("Service", "Helpful styling assistance"),
    aspect("Service", "On-time alterations / delivery"),
    aspect("Service", "Fair value for money"),
  ],
  pets_agriculture_nature: [
    aspect("Care & Quality", "Gentle & caring handling"),
    aspect("Care & Quality", "Clean & safe environment"),
    aspect("Care & Quality", "Good quality supplies / feed"),
    aspect("Service", "Clear care guidance"),
    aspect("Service", "Patient & friendly team"),
    aspect("Service", "Smooth appointment / visit"),
  ],
  rentals_leasing: [
    aspect("Condition & Clarity", "Clean, well-maintained condition"),
    aspect("Condition & Clarity", "Clear rental terms & pricing"),
    aspect("Condition & Clarity", "Zero surprise charges"),
    aspect("Pickup & Return", "Easy booking & pickup"),
    aspect("Pickup & Return", "Smooth return / deposit process"),
    aspect("Pickup & Return", "Punctual & helpful staff"),
  ],
  legal_notary_compliance: [
    aspect("Accuracy & Clarity", "Clear legal / process explanation"),
    aspect("Accuracy & Clarity", "Accurate paperwork & drafting"),
    aspect("Accuracy & Clarity", "Transparent fee structure"),
    aspect("Process", "Timely filing / notarization"),
    aspect("Process", "Respectful & confidential handling"),
    aspect("Process", "Helpful follow-up updates"),
  ],
  home_services_repairs: [
    aspect("Work Quality", "Issue fixed properly"),
    aspect("Work Quality", "Neat & careful workmanship"),
    aspect("Work Quality", "Clear explanation before work"),
    aspect("Service", "Arrived on time"),
    aspect("Service", "Left the area clean"),
    aspect("Service", "Fair & clear pricing"),
  ],
  religious_astrological_spiritual: [
    aspect("Experience", "Calm & respectful atmosphere"),
    aspect("Experience", "Clear guidance & explanation"),
    aspect("Experience", "Well-arranged ceremonies / timing"),
    aspect("Support", "Helpful & welcoming staff"),
    aspect("Support", "Clean & peaceful premises"),
    aspect("Support", "Smooth coordination"),
  ],
  government_public_services: [
    aspect("Process & Clarity", "Clear instructions & checklist"),
    aspect("Process & Clarity", "Smooth document verification"),
    aspect("Process & Clarity", "Orderly queue & timing"),
    aspect("Staff", "Polite & helpful desk staff"),
    aspect("Staff", "Accurate information shared"),
    aspect("Staff", "Clean public facility"),
  ],
  farming_rural_agritech: [
    aspect("Quality & Guidance", "Genuine seeds / supplies / tools"),
    aspect("Quality & Guidance", "Practical field advice"),
    aspect("Quality & Guidance", "Fair & clear pricing"),
    aspect("Support", "Timely field / delivery support"),
    aspect("Support", "Easy to reach & helpful"),
    aspect("Support", "Clear usage instructions"),
  ],
  chemical_pharma_distribution: [
    aspect("Quality & Safety", "Authentic, well-packed stock"),
    aspect("Quality & Safety", "Proper batch & expiry handling"),
    aspect("Quality & Safety", "Safe storage & transport"),
    aspect("Supply & Billing", "On-time order dispatch"),
    aspect("Supply & Billing", "Accurate GST billing"),
    aspect("Supply & Billing", "Responsive order desk"),
  ],
  custom: [
    aspect("Quality & Experience", "Good quality of service"),
    aspect("Quality & Experience", "Clear communication"),
    aspect("Quality & Experience", "Polite & helpful team"),
    aspect("Process & Timing", "Smooth & easy process"),
    aspect("Process & Timing", "Timely completion"),
    aspect("Process & Timing", "Good value for money"),
  ],
};

/** Contextual aspects unlocked automatically when the customer picks a matching service/sub-service.
 * Kept strictly concise (4–5 focused words per rule, total capped at `maxItems`) so only relevant
 * chips for what the customer actually selected appear — never a bulk wall of options.
 */
type ServiceTriggeredAspectRule = {
  match: RegExp;
  /** Optional business-type scope to stop cross-industry word collisions (e.g. car denting vs dental). */
  allowTypes?: readonly BusinessTypeId[];
  options: readonly DynamicAspectOption[];
};

const SERVICE_TRIGGERED_ASPECTS: readonly ServiceTriggeredAspectRule[] = [
  // ── Dental & Oral Care ────────────────────────────────────────────────
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(rct|root\s*canal|endodont\w*|pulp\s*therapy|re-?rct)\b/i,
    options: [
      aspect("Root Canal", "Pain relief"),
      aspect("Root Canal", "Gentle treatment"),
      aspect("Root Canal", "Tooth restoration"),
      aspect("Root Canal", "Comfortable treatment"),
      aspect("Root Canal", "Kept my natural tooth"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(braces|aligner\w*|invisalign|orthodont\w*|ortho\b|retainer\w*|bite\s*correction|self-?ligating|ceramic\s*braces|metal\s*braces|dental\s*clips)\b/i,
    options: [
      aspect("Braces & Aligners", "Teeth alignment"),
      aspect("Braces & Aligners", "Bite correction"),
      aspect("Braces & Aligners", "Smile reshaping"),
      aspect("Braces & Aligners", "Improved smile appearance"),
      aspect("Braces & Aligners", "Gained smile confidence"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(implant\w*|crown\w*|bridge\w*|veneer\w*|denture\w*|prosthodont\w*|smile\s*design|zirconia|cap\s*fixing)\b/i,
    options: [
      aspect("Crowns & Implants", "Natural-looking finish"),
      aspect("Crowns & Implants", "Exact natural shade match"),
      aspect("Crowns & Implants", "Comfortable chewing & bite"),
      aspect("Crowns & Implants", "Feels like natural teeth"),
      aspect("Crowns & Implants", "Improved smile confidence"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(scaling|teeth\s*polish\w*|teeth\s*clean\w*|whitening|bleaching|prophylaxis|stain\s*removal)\b/i,
    options: [
      aspect("Cleaning & Whitening", "Brighter, cleaner smile"),
      aspect("Cleaning & Whitening", "Fresh & smooth teeth feel"),
      aspect("Cleaning & Whitening", "Noticeably healthier gums"),
      aspect("Cleaning & Whitening", "Quick, gentle session"),
      aspect("Cleaning & Whitening", "Minimal sensitivity afterward"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(extraction|wisdom\s*tooth|oral\s*surg\w*|maxillo\w*|tooth\s*removal|impaction)\b/i,
    options: [
      aspect("Extraction", "Gentle, comfortable handling"),
      aspect("Extraction", "Quick, smooth procedure"),
      aspect("Extraction", "Smooth recovery & relief"),
      aspect("Extraction", "Clear post-care guidance"),
      aspect("Extraction", "Minimal swelling & hassle"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(pediatric|paediatric|pedodont\w*|kids?\s*dent\w*|child\s*dent\w*|fluoride)\b/i,
    options: [
      aspect("Kids Dental", "Child stayed calm & smiling"),
      aspect("Kids Dental", "Kid-friendly comfort"),
      aspect("Kids Dental", "Gentle child-safe handling"),
      aspect("Kids Dental", "Zero fear of dental visits"),
      aspect("Kids Dental", "Clear parent care guidance"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(filling\w*|composite\s*fill\w*|cavity|tooth\s*decay|dental\s*restoration|tooth\s*bonding)\b/i,
    options: [
      aspect("Dental Fillings", "Neat tooth-coloured filling"),
      aspect("Dental Fillings", "Exact colour & bite match"),
      aspect("Dental Fillings", "Smooth, natural feel"),
      aspect("Dental Fillings", "Quick & gentle treatment"),
      aspect("Dental Fillings", "Comfortable chewing restored"),
    ],
  },
  // ── Healthcare & Diagnostics ──────────────────────────────────────────
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(diabet\w*|endocrin\w*|thyroid|hormon\w*|insulin|sugar|glucose|hba1c|pcod|pcos|metabolic|obesity|weight\s*manage)\b/i,
    options: [
      aspect("Endocrine Care", "Practical diet & routine plan"),
      aspect("Endocrine Care", "Clear numbers & progress check"),
      aspect("Endocrine Care", "Better energy & control"),
      aspect("Endocrine Care", "Unhurried, reassuring visit"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(eye\b|ophthalm\w*|vision|cataract|lasik|optometr\w*|spectacle\w*|glasses|contact\s*lens|retina|glaucoma)\b/i,
    options: [
      aspect("Eye Care", "Clearer, sharper vision"),
      aspect("Eye Care", "Thorough eye checkup"),
      aspect("Eye Care", "Comfortable lens / frame fit"),
      aspect("Eye Care", "Gentle, reassuring care"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(physio\w*|rehab\w*|back\s*pain|knee\s*pain|neck\s*pain|joint\s*pain|posture|sports\s*injury|electrotherapy)\b/i,
    options: [
      aspect("Physiotherapy", "Noticeable pain relief"),
      aspect("Physiotherapy", "Better mobility & flexibility"),
      aspect("Physiotherapy", "Gentle, well-paced therapy"),
      aspect("Physiotherapy", "Clear posture & movement tips"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "beauty_personal_care", "custom"],
    match: /\b(derma\w*|acne|pigment\w*|laser\s*skin|prp|chemical\s*peel|eczema|skin\s*care|hair\s*fall|dandruff|alopecia)\b/i,
    options: [
      aspect("Skin & Hair Care", "Visible skin / hair improvement"),
      aspect("Skin & Hair Care", "Tailored daily care routine"),
      aspect("Skin & Hair Care", "Gentle, comfortable sessions"),
      aspect("Skin & Hair Care", "Gained real confidence"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(cardiology|cardiolog\w*|heart\s*(?:check|care|clinic|specialist)|bp\b|hypertension|ecg|echo\b|tmt\b|lipid|cholesterol)\b/i,
    options: [
      aspect("Heart Care", "Thorough evaluation"),
      aspect("Heart Care", "Clear answers on concerns"),
      aspect("Heart Care", "Calm, unhurried checkup"),
      aspect("Heart Care", "Practical lifestyle advice"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(gyne\w*|gynae\w*|maternity|pregnancy|obstet\w*|antenatal|fertility|women'?s\s*health)\b/i,
    options: [
      aspect("Maternity Care", "Privacy & dignified care"),
      aspect("Maternity Care", "Warm, comforting environment"),
      aspect("Maternity Care", "Every doubt answered clearly"),
      aspect("Maternity Care", "Felt calm & well supported"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(ent\b|ear\b|nose|throat|sinus|tonsil|vertigo|hearing|allergy)\b/i,
    options: [
      aspect("ENT Care", "Quick comfort & relief"),
      aspect("ENT Care", "Better breathing / hearing"),
      aspect("ENT Care", "Gentle, reassuring handling"),
      aspect("ENT Care", "Clear care tips"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(orthoped\w*|orthopaed\w*|fracture|bone\b|spine|arthritis|ligament|knee\s*replace)\b/i,
    options: [
      aspect("Orthopedic Care", "Better movement & relief"),
      aspect("Orthopedic Care", "Clear recovery plan"),
      aspect("Orthopedic Care", "Accurate assessment"),
      aspect("Orthopedic Care", "Supportive, gentle guidance"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(lab\b|diagnostic\w*|scan\w*|x-?ray|mri|ct\b|ultrasound|pathology|health\s*check)\b/i,
    options: [
      aspect("Diagnostics", "Accurate, on-time reports"),
      aspect("Diagnostics", "Digital report sharing"),
      aspect("Diagnostics", "Gentle sample handling"),
      aspect("Diagnostics", "Quick & smooth testing"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "custom"],
    match: /\b(ayurved\w*|homeopath\w*|siddha|unani|panchakarma|naturopath\w*|holistic|wellness\s*therapy)\b/i,
    options: [
      aspect("Holistic Care", "Felt calmer & lighter"),
      aspect("Holistic Care", "Natural care & diet plan"),
      aspect("Holistic Care", "Peaceful, soothing setting"),
      aspect("Holistic Care", "Steady overall wellness"),
    ],
  },
  // ── Photography & Videography ─────────────────────────────────────────
  {
    allowTypes: ["photography_videography", "events_entertainment", "custom"],
    match: /\b(wedding|pre-?wedding|post-?wedding|bridal|engagement|reception|haldi|sangeet|mehendi|event\s*photo|birthday|naming|housewarming|cradle|candid|traditional\s*photo)\b/i,
    options: [
      aspect("Event Coverage", "Natural, emotional moments"),
      aspect("Event Coverage", "Zero missed key rituals"),
      aspect("Event Coverage", "Relaxed, natural posing"),
      aspect("Event Coverage", "Timeless family keepsake"),
      aspect("Event Coverage", "Fast preview highlights"),
    ],
  },
  {
    allowTypes: ["photography_videography", "events_entertainment", "media_printing_advertising", "custom"],
    match: /\b(video\w*|cinema\w*|film|teaser|trailer|reel\w*|highlight\s*film|livestream|live\s*stream|4k)\b/i,
    options: [
      aspect("Video & Cinema", "Crisp cinematic storytelling"),
      aspect("Video & Cinema", "Smooth transitions & audio"),
      aspect("Video & Cinema", "Captured the real emotion"),
      aspect("Video & Cinema", "Easy to share highlights"),
    ],
  },
  {
    allowTypes: ["photography_videography", "custom"],
    match: /\b(maternity|newborn|baby\s*shoot|kids?\s*shoot|toddler|family\s*portrait|cake\s*smash)\b/i,
    options: [
      aspect("Baby & Family", "Gentle & patient with kids"),
      aspect("Baby & Family", "Cozy, safe studio setup"),
      aspect("Baby & Family", "Warm, natural expressions"),
      aspect("Baby & Family", "Heartwarming family photos"),
    ],
  },
  {
    allowTypes: ["photography_videography", "media_printing_advertising", "custom"],
    match: /\b(portrait|headshot|fashion|product\s*shoot|commercial|studio\s*shoot|portfolio|corporate\s*shoot|ecommerce\s*shoot)\b/i,
    options: [
      aspect("Studio Shoot", "Clean lighting & framing"),
      aspect("Studio Shoot", "Confident, flattering shots"),
      aspect("Studio Shoot", "Sharp final retouching"),
      aspect("Studio Shoot", "Quick gallery turnaround"),
    ],
  },
  {
    allowTypes: ["photography_videography", "events_entertainment", "media_printing_advertising", "publishing_stationery", "custom"],
    match: /\b(album|photobook|coffee\s*table|photo\s*print\w*|print\b|prints|photo\s*frame\w*|canvas|binding|acrylic\s*print)\b/i,
    options: [
      aspect("Album & Prints", "Rich print clarity & colour"),
      aspect("Album & Prints", "Neat album layout & binding"),
      aspect("Album & Prints", "Durable, sharp finish"),
    ],
  },
  {
    allowTypes: ["photography_videography", "events_entertainment", "real_estate_construction", "custom"],
    match: /\b(drone|aerial|fpv|bird'?s\s*eye)\b/i,
    options: [
      aspect("Drone Coverage", "Smooth aerial shots"),
      aspect("Drone Coverage", "Clean, steady wide angles"),
    ],
  },
  // ── Food & Beverage ───────────────────────────────────────────────────
  {
    allowTypes: ["food_beverage", "travel_tourism", "events_entertainment", "custom"],
    match: /\b(biryani|curry|meal|meals|thali|north\s*indian|chinese|tandoor|kebab|starter|pizza|burger|pasta|dinner|lunch|non-?veg|veg\s*meal|dish|food)\b/i,
    options: [
      aspect("Food & Taste", "Fresh & tasty food"),
      aspect("Food & Taste", "Balanced spice & flavour"),
      aspect("Food & Taste", "Served hot & fresh"),
      aspect("Food & Taste", "Good portion size"),
    ],
  },
  {
    allowTypes: ["food_beverage", "travel_tourism", "custom"],
    match: /\b(tiffin|idli|dosa|vada|pongal|upma|sambar|chutney|breakfast|filter\s*coffee|poori|uttapam)\b/i,
    options: [
      aspect("Breakfast & Tiffin", "Fresh, crisp & tasty"),
      aspect("Breakfast & Tiffin", "Authentic sambar & chutneys"),
      aspect("Breakfast & Tiffin", "Quick morning service"),
      aspect("Breakfast & Tiffin", "Hot & filling breakfast"),
    ],
  },
  {
    allowTypes: ["food_beverage", "custom"],
    match: /\b(cake|bakery|pastry|dessert|sweet|mithai|ice\s*cream|cookie|brownie|cupcake|donut)\b/i,
    options: [
      aspect("Bakery & Desserts", "Soft, fresh & flavourful"),
      aspect("Bakery & Desserts", "Neat custom presentation"),
      aspect("Bakery & Desserts", "Just the right sweetness"),
      aspect("Bakery & Desserts", "Ready right on time"),
    ],
  },
  {
    allowTypes: ["food_beverage", "events_entertainment", "custom"],
    match: /\b(cater\w*|buffet|banquet\s*food|party\s*order|bulk\s*food|live\s*counter)\b/i,
    options: [
      aspect("Catering", "Complete spread delivered hot"),
      aspect("Catering", "Consistent taste across dishes"),
      aspect("Catering", "Guests loved every dish"),
      aspect("Catering", "Smooth setup & cleanup"),
    ],
  },
  {
    allowTypes: ["food_beverage", "travel_tourism", "custom"],
    match: /\b(coffee|tea|chai|cafe|shake|juice|mocktail|cocktail|latte|espresso|smoothie|boba)\b/i,
    options: [
      aspect("Cafe & Drinks", "Freshly brewed drinks"),
      aspect("Cafe & Drinks", "Balanced flavour & aroma"),
      aspect("Cafe & Drinks", "Cozy seating & calm vibe"),
      aspect("Cafe & Drinks", "Warm, friendly barista"),
    ],
  },
  // ── Beauty, Salon & Spa ───────────────────────────────────────────────
  {
    allowTypes: ["beauty_personal_care", "healthcare_wellness", "fashion_lifestyle", "custom"],
    match: /\b(hair\s*cut|haircut|styling|hair\s*colour|hair\s*color|keratin|smoothen\w*|hair\s*botox|balayage|highlights|beard|shave|hair\s*spa|layer\s*cut|fade)\b/i,
    options: [
      aspect("Hair Styling", "Exact look I wanted"),
      aspect("Hair Styling", "Soft, healthy finish"),
      aspect("Hair Styling", "Easy to manage & style"),
      aspect("Hair Styling", "Hygienic tools & station"),
    ],
  },
  {
    allowTypes: ["beauty_personal_care", "events_entertainment", "fashion_lifestyle", "custom"],
    match: /\b(bridal\s*makeup|party\s*makeup|makeup|saree\s*drap\w*|groom\s*makeup|hd\s*makeup|airbrush|mehendi|henna)\b/i,
    options: [
      aspect("Makeup", "Flawless, blended base"),
      aspect("Makeup", "Natural, long-lasting finish"),
      aspect("Makeup", "Stayed fresh for hours"),
      aspect("Makeup", "Zero heavy feel"),
    ],
  },
  {
    allowTypes: ["beauty_personal_care", "healthcare_wellness", "travel_tourism", "custom"],
    match: /\b(facial|cleanup|spa\b|massage|waxing|threading|detan|de-?tan|body\s*polish|aromatherapy)\b/i,
    options: [
      aspect("Spa & Facial", "Glowing & refreshed feel"),
      aspect("Spa & Facial", "Felt deeply relaxed"),
      aspect("Spa & Facial", "Gentle, quality products"),
      aspect("Spa & Facial", "Calm ambience & hygiene"),
    ],
  },
  {
    allowTypes: ["beauty_personal_care", "fashion_lifestyle", "custom"],
    match: /\b(nail\w*|manicure|pedicure|gel\s*polish|acrylic\s*nails?|nail\s*extensions)\b/i,
    options: [
      aspect("Nails", "Clean design & exact shade"),
      aspect("Nails", "Chip-free, glossy finish"),
      aspect("Nails", "Long-lasting wear"),
      aspect("Nails", "Hygienic tools & comfort"),
    ],
  },
  // ── Jewellery & Gold ──────────────────────────────────────────────────
  {
    allowTypes: ["jewelry_accessories", "finance_banking", "retail_ecommerce", "custom"],
    match: /\b(gold\s*buy\w*|sell\s*gold|old\s*gold|gold\s*exchange|pledged\s*gold|release\s*gold|appraisal|gold\s*valuation|purity\s*check|karat|22k|24k)\b/i,
    options: [
      aspect("Gold Valuation", "Accurate purity check"),
      aspect("Gold Valuation", "Fair live market rate"),
      aspect("Gold Valuation", "Instant payout & receipt"),
      aspect("Gold Valuation", "Zero hidden deductions"),
    ],
  },
  {
    allowTypes: ["jewelry_accessories", "fashion_lifestyle", "retail_ecommerce", "custom"],
    match: /\b(necklace|ring|bangle|chain|earring|diamond|silver|bridal\s*jewel|gold\s*jewel|custom\s*jewel|hallmark|choker|haram|mangalsutra)\b/i,
    options: [
      aspect("Jewellery", "Intricate design & finish"),
      aspect("Jewellery", "Exact weight & hallmark"),
      aspect("Jewellery", "Clear making-charge details"),
      aspect("Jewellery", "Unhurried, patient viewing"),
    ],
  },
  // ── Automotive ────────────────────────────────────────────────────────
  {
    allowTypes: ["automotive", "rentals_leasing", "custom"],
    match: /\b(car\s*service|bike\s*service|periodic|oil\s*change|engine|brake|clutch|battery|tyre|tire|alignment|suspension|gearbox|mechanic|workshop)\b/i,
    options: [
      aspect("Vehicle Service", "Runs smoother afterward"),
      aspect("Vehicle Service", "Fault diagnosed accurately"),
      aspect("Vehicle Service", "Genuine parts used"),
      aspect("Vehicle Service", "Ready on promised time"),
    ],
  },
  {
    allowTypes: ["automotive", "rentals_leasing", "custom"],
    match: /\b(dent(?:ing|ed|\s+repair|\s+removal)?|car\s*paint\w*|auto\s*paint\w*|ceramic\s*coat\w*|ppf|detailing|car\s*polish\w*|car\s*wash|interior\s*clean|rubbing|foam\s*wash)\b/i,
    options: [
      aspect("Detailing & Paint", "Showroom-like gloss & shine"),
      aspect("Detailing & Paint", "Spotless clean handover"),
      aspect("Detailing & Paint", "Smooth, even paint match"),
      aspect("Detailing & Paint", "Careful, thorough work"),
    ],
  },
  {
    allowTypes: ["automotive", "rentals_leasing", "custom"],
    match: /\b(test\s*drive|showroom|new\s*car|new\s*bike|vehicle\s*purchase|car\s*delivery|ex-?showroom)\b/i,
    options: [
      aspect("Vehicle Purchase", "Smooth test drive & guide"),
      aspect("Vehicle Purchase", "Clear on-road price breakup"),
      aspect("Vehicle Purchase", "Memorable, timely delivery"),
      aspect("Vehicle Purchase", "Fast paperwork handover"),
    ],
  },
  // ── Home Services, Interiors & Real Estate ────────────────────────────
  {
    allowTypes: ["home_services_repairs", "real_estate_construction", "custom"],
    match: /\b(plumb\w*|electr\w*|wiring|geyser|fridge|washing\s*machine|ro\b|purifier|inverter|switchboard|leak|pipe|tap)\b/i,
    options: [
      aspect("Repair Work", "Fixed right the first time"),
      aspect("Repair Work", "Tested properly after work"),
      aspect("Repair Work", "Safe, neat workmanship"),
      aspect("Repair Work", "Left the area clean"),
    ],
  },
  {
    allowTypes: ["home_services_repairs", "custom"],
    match: /\b(ac\s*service|ac\s*repair|air\s*condition\w*|gas\s*refill|hvac|cooling|split\s*ac)\b/i,
    options: [
      aspect("AC Service", "Noticeably faster cooling"),
      aspect("AC Service", "Clean coils & neat service"),
      aspect("AC Service", "Honest estimate before work"),
      aspect("AC Service", "Zero mess left behind"),
    ],
  },
  {
    allowTypes: ["home_services_repairs", "real_estate_construction", "travel_tourism", "custom"],
    match: /\b(deep\s*clean\w*|sofa\s*clean|home\s*clean|pest\s*control|termite|cockroach|house\s*painting|wall\s*painting|waterproof\w*|carpent\w*|renovat\w*)\b/i,
    options: [
      aspect("Home Care", "Visible spotless results"),
      aspect("Home Care", "Safe, neat materials used"),
      aspect("Home Care", "Even, clean finishing"),
      aspect("Home Care", "Punctual, careful crew"),
    ],
  },
  {
    allowTypes: ["real_estate_construction", "custom"],
    match: /\b(interior\w*|architect\w*|modular\s*kitchen|false\s*ceiling|wardrobe|flooring|tile\w*|civil\s*work|building|construction|villa|flat|plot|apartment)\b/i,
    options: [
      aspect("Interiors & Build", "Clean, sturdy finishing"),
      aspect("Interiors & Build", "Practical space planning"),
      aspect("Interiors & Build", "Matched the approved design"),
      aspect("Interiors & Build", "Timely milestone updates"),
    ],
  },
  // ── Education, Legal, Finance, IT & Print ─────────────────────────────
  {
    allowTypes: ["education_coaching", "technology_communication", "custom"],
    match: /\b(course|class|batch|tuition|coaching|exam|jee|neet|upsc|ielts|gre|gmat|coding|training|workshop|placement|mentoring|degree|school|college|academy)\b/i,
    options: [
      aspect("Learning & Coaching", "Concepts explained simply"),
      aspect("Learning & Coaching", "Real progress & confidence"),
      aspect("Learning & Coaching", "Helpful doubt clearing"),
      aspect("Learning & Coaching", "Well-structured practice"),
    ],
  },
  {
    allowTypes: ["business_professional_services", "legal_notary_compliance", "finance_banking", "custom"],
    match: /\b(gst|tax|itr|audit|accounting|ca\b|notar\w*|legal|advocate|lawyer|agreement|deed|registration|license|compliance|trademark)\b/i,
    options: [
      aspect("Tax & Legal", "Accurate paperwork & filing"),
      aspect("Tax & Legal", "Simple explanation of steps"),
      aspect("Tax & Legal", "Completed on time"),
      aspect("Tax & Legal", "Confidential & thorough"),
    ],
  },
  {
    allowTypes: ["finance_banking", "business_professional_services", "custom"],
    match: /\b(loan|mortgage|home\s*loan|gold\s*loan|insurance|claim|mutual\s*fund|investment|sip|banking|credit)\b/i,
    options: [
      aspect("Finance", "Smooth, easy approval"),
      aspect("Finance", "Clear terms & zero surprises"),
      aspect("Finance", "Fast updates & follow-up"),
      aspect("Finance", "Helpful guidance throughout"),
    ],
  },
  {
    allowTypes: ["technology_communication", "retail_ecommerce", "custom"],
    match: /\b(website|web\s*dev|app\s*dev|software|saas|cloud|server|laptop\s*repair|mobile\s*repair|it\s*support|network|erp|crm|ui\/ux)\b/i,
    options: [
      aspect("Tech & Repair", "Fast, lasting solution"),
      aspect("Tech & Repair", "Clean build & smooth use"),
      aspect("Tech & Repair", "Issue fixed cleanly"),
      aspect("Tech & Repair", "Clear handover & support"),
    ],
  },
  {
    allowTypes: ["media_printing_advertising", "publishing_stationery", "business_professional_services", "custom"],
    match: /\b(seo|marketing|social\s*media|ads\b|logo|branding|graphic|brochure|banner|flex|signage|visiting\s*card|sticker|offset|digital\s*print)\b/i,
    options: [
      aspect("Design & Print", "Sharp colours & crisp finish"),
      aspect("Design & Print", "Creative, on-brief output"),
      aspect("Design & Print", "Quick turnaround & edits"),
      aspect("Design & Print", "Good reach & response"),
    ],
  },
  // ── Travel, Fitness, Events, Pets, Retail & Spiritual ─────────────────
  {
    allowTypes: ["travel_tourism", "custom"],
    match: /\b(room\b|suite|villa|hotel|resort|homestay|lodge|check-?in|housekeep|staycation|guest\s*house)\b/i,
    options: [
      aspect("Stay & Comfort", "Spotless, comfortable rooms"),
      aspect("Stay & Comfort", "Smooth check-in & out"),
      aspect("Stay & Comfort", "Peaceful, restful stay"),
      aspect("Stay & Comfort", "Warm, attentive staff"),
    ],
  },
  {
    allowTypes: ["travel_tourism", "rentals_leasing", "custom"],
    match: /\b(tour|itinerary|travel\s*package|visa|flight|ticket|cab\b|airport\s*pickup|charter|trip)\b/i,
    options: [
      aspect("Travel & Tours", "Well-paced itinerary"),
      aspect("Travel & Tours", "Punctual pickups & rides"),
      aspect("Travel & Tours", "Smooth, well-planned trip"),
      aspect("Travel & Tours", "Helpful coordination"),
    ],
  },
  {
    allowTypes: ["healthcare_wellness", "education_coaching", "events_entertainment", "travel_tourism", "custom"],
    match: /\b(gym|fitness|workout|yoga|zumba|pilates|crossfit|personal\s*train|strength\s*train|cardio\s*training|weight\s*loss)\b/i,
    options: [
      aspect("Fitness", "Noticeable stamina & strength"),
      aspect("Fitness", "Attentive, motivating trainers"),
      aspect("Fitness", "Clean, well-kept equipment"),
      aspect("Fitness", "Safe, guided form coaching"),
    ],
  },
  {
    allowTypes: ["events_entertainment", "travel_tourism", "custom"],
    match: /\b(event\s*plan|wedding\s*plan|decor\w*|stage\b|flower|floral|dj\b|sound|lighting|anchor|emcee|banquet|mandap)\b/i,
    options: [
      aspect("Events & Decor", "Stunning decor & ambience"),
      aspect("Events & Decor", "Smooth schedule & flow"),
      aspect("Events & Decor", "Guests truly enjoyed it"),
      aspect("Events & Decor", "Calm, organized coordination"),
    ],
  },
  {
    allowTypes: ["pets_agriculture_nature", "healthcare_wellness", "custom"],
    match: /\b(pet\w*|dog\w*|cat\w*|vet\w*|veterinar\w*|pet\s*groom|vaccin\w*|boarding|puppy|kitten)\b/i,
    options: [
      aspect("Pet Care", "Gentle & calm with my pet"),
      aspect("Pet Care", "Clean, safe space"),
      aspect("Pet Care", "Happy, healthy pet afterward"),
      aspect("Pet Care", "Clear home care tips"),
    ],
  },
  {
    allowTypes: ["religious_astrological_spiritual", "custom"],
    match: /\b(astrolog\w*|horoscope|vastu|numerolog\w*|tarot|pooja|puja|havan|homam|priest|pandit|purohit|ritual|ceremony)\b/i,
    options: [
      aspect("Spiritual Guidance", "Calm, respectful session"),
      aspect("Spiritual Guidance", "Clear, practical guidance"),
      aspect("Spiritual Guidance", "Felt peaceful & reassured"),
      aspect("Spiritual Guidance", "Well-arranged rituals"),
    ],
  },
  {
    allowTypes: ["fashion_lifestyle", "retail_ecommerce", "custom"],
    match: /\b(saree|lehenga|blouse|kurti|suit|sherwani|dress|alter\w*|tailor\w*|boutique|stitch\w*|embroid\w*|custom\s*fit)\b/i,
    options: [
      aspect("Fashion & Fit", "Accurate, comfortable fit"),
      aspect("Fashion & Fit", "Rich fabric & neat stitching"),
      aspect("Fashion & Fit", "Flattering final look"),
      aspect("Fashion & Fit", "Ready on promised date"),
    ],
  },
  {
    allowTypes: ["retail_ecommerce", "technology_communication", "custom"],
    match: /\b(mobile|phone|smartphone|laptop|tv\b|television|camera|appliance|washing|refrigerator|tablet|gadget|computer|electronic)\b/i,
    options: [
      aspect("Electronics", "Genuine product & warranty"),
      aspect("Electronics", "Clear feature comparison"),
      aspect("Electronics", "Quick demo & setup check"),
      aspect("Electronics", "Smooth exchange / billing"),
    ],
  },
  {
    allowTypes: ["retail_ecommerce", "real_estate_construction", "manufacturing_industrial", "custom"],
    match: /\b(furniture|sofa|bed\b|mattress|dining\s*table|chair|curtain|lamp|wardrobe|recliner|woodwork)\b/i,
    options: [
      aspect("Furniture", "Sturdy build & clean finish"),
      aspect("Furniture", "Comfortable & practical size"),
      aspect("Furniture", "Safe delivery & assembly"),
      aspect("Furniture", "Exact shade as shown"),
    ],
  },
  // ── Universal Logistics / Checkout / Mode Triggers ────────────────────
  {
    match: /\b(delivery|shipping|courier|takeaway|pickup|dispatch|packing|moving|packers|cargo|freight)\b/i,
    options: [
      aspect("Delivery & Packing", "Delivered on time"),
      aspect("Delivery & Packing", "Safe & neat packaging"),
    ],
  },
  {
    match: /\b(valet|parking)\b/i,
    options: [aspect("Arrival & Parking", "Quick & careful valet / parking")],
  },
  {
    match: /\b(billing|checkout|invoice|payment|receipt)\b/i,
    options: [aspect("Billing & Paperwork", "Clear & smooth billing")],
  },
  {
    match: /\b(online|website|app|remote|video\s*call|teleconsult|virtual|zoom|whatsapp\s*order)\b/i,
    options: [aspect("Online Experience", "Easy online / remote process")],
  },
  {
    match: /\b(home\s*visit|doorstep|on-?site|onsite|site\s*visit)\b/i,
    options: [aspect("On-Site Visit", "Punctual doorstep / site visit")],
  },
];

function ruleMatchesBusinessType(rule: ServiceTriggeredAspectRule, businessType: string): boolean {
  if (!rule.allowTypes?.length || !businessType) return true;
  return rule.allowTypes.includes(businessType as BusinessTypeId);
}

/**
 * Resolves concise, zero-hallucination contextual experience aspects for the Review Page.
 * - Adapts to businessType + 50-category industry + actually selected services/sub-services.
 * - Skips any section where the owner already configured custom `checklist_items`.
 * - Strictly bounded so the customer is never overwhelmed (max 9 chips).
 */
export function resolveDynamicAspects(input: {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
  industrySubcategory?: string | null | undefined;
  industryItem?: string | null | undefined;
  customSubcategory?: string | null | undefined;
  selectedServices?: readonly ServiceItem[] | null | undefined;
  selectedSubServices?: readonly string[] | null | undefined;
  ownerChecklist?: readonly ChecklistItem[] | null | undefined;
  maxItems?: number;
}): DynamicAspectOption[] {
  const activeOwner = (input.ownerChecklist ?? []).filter((c) => c.enabled);
  const ownerSections = new Set(
    activeOwner.map((c) => c.section.trim().toLowerCase()),
  );
  const ownerLabels = new Set(
    activeOwner.map((c) => c.label.trim().toLowerCase()),
  );
  const activeOwnerCount = activeOwner.length;

  const bt = (input.businessType ?? "").trim().toLowerCase();
  const cat = (input.industryCategory ?? "").trim().toLowerCase();

  const chosenTokens = [
    ...(input.selectedServices ?? []).flatMap((s) => [s.name, s.description]),
    ...(input.selectedSubServices ?? []),
    input.industrySubcategory ?? "",
    input.industryItem ?? "",
    input.customSubcategory ?? "",
  ]
    .map((x) => x.replace(/_/g, " ").trim())
    .filter(Boolean);
  const chosenText = chosenTokens.join(" ");

  // Structured universal library across all 50 categories and 28 base business types,
  // stably sorted so highest-relevance attributes appear first.
  const base: readonly LibraryHighlight[] = [...getCategoryLibrary(cat, bt, chosenText)].sort(
    (a, b) => (b.priority ?? 1) - (a.priority ?? 1),
  );

  const max = input.maxItems ?? 9;
  const maxTriggered = activeOwnerCount >= 4 ? max : Math.max(0, max - Math.min(4, Math.floor(max / 3)));

  // Score and rank matched variant/service rules so:
  // - Exact clinical/service rules (SERVICE_TRIGGERED_ASPECTS) stay first for tight specificity.
  // - Shared highlights (e.g. Edited Photographs, Digital Photo Gallery, Premium Photo Album)
  //   appear once and get boosted when shared across multiple selected services/variants.
  const triggered: DynamicAspectOption[] = [];
  if (chosenText.trim()) {
    const legacyMatched = SERVICE_TRIGGERED_ASPECTS.filter(
      (rule) => ruleMatchesBusinessType(rule, bt) && rule.match.test(chosenText),
    );
    const variantMatched = UNIVERSAL_SERVICE_VARIANT_RULES.filter((rule) => {
      if (rule.allowTypes?.length && bt && !rule.allowTypes.includes(bt as BusinessTypeId)) return false;
      if (rule.excludeTypes?.length && bt && rule.excludeTypes.includes(bt as BusinessTypeId)) return false;
      return rule.match.test(chosenText);
    }).sort((a, b) => b.priority - a.priority);

    // 1. Round-robin exact SERVICE_TRIGGERED_ASPECTS first (preserves tight clinical/service order).
    const hitLimit = Math.min(maxTriggered, max <= 9 ? Math.min(6, maxTriggered) : maxTriggered);
    const pushedKeys = new Set<string>();
    const pushUnique = (opt: DynamicAspectOption) => {
      const k = opt.label.trim().toLowerCase();
      if (ownerLabels.has(k) || pushedKeys.has(k)) return false;
      pushedKeys.add(k);
      triggered.push({ id: opt.id, label: opt.label, section: opt.section });
      return true;
    };

    for (let idx = 0; triggered.length < hitLimit; idx++) {
      let added = false;
      for (const rule of legacyMatched) {
        const opt = rule.options[idx];
        if (!opt) continue;
        if (pushUnique(opt)) added = true;
        if (triggered.length >= hitLimit) break;
      }
      if (!added) break;
    }

    // 2. Merge UNIVERSAL_SERVICE_VARIANT_RULES ranked by rule priority + cross-variant sharing count.
    if (variantMatched.length > 0 && triggered.length < maxTriggered) {
      const scored = new Map<string, { opt: LibraryHighlight; score: number }>();
      for (const rule of variantMatched) {
        for (const opt of rule.options) {
          const k = opt.label.trim().toLowerCase();
          if (ownerLabels.has(k) || pushedKeys.has(k)) continue;
          const prev = scored.get(k);
          const pts = rule.priority * 2 + (opt.priority ?? 1);
          if (prev) {
            // Boost items shared across multiple matched services/variants (e.g. Photo Album / Edited Photos).
            prev.score += pts + 3;
          } else {
            scored.set(k, { opt, score: pts });
          }
        }
      }
      const rankedVariants = [...scored.values()].sort((a, b) => b.score - a.score);
      // When max <= 9 (compact mode), avoid letting variant rules push out base highlights or leak
      // unrelated dental words (only append variant highlights when legacy rules didn't already fill).
      const allowAppend = max > 9 || legacyMatched.length === 0;
      if (allowAppend) {
        for (const { opt } of rankedVariants) {
          if (triggered.length >= maxTriggered) break;
          pushUnique(opt);
        }
      }
    }
  }

  // When the owner already built a custom checklist (4+ items), defer to it if nothing service-specific
  // matched; otherwise add the unique service-triggered highlights for what the customer picked so
  // "What stood out?" adapts dynamically instead of showing the exact same static list every time.
  if (activeOwnerCount >= 4 && triggered.length === 0) return [];

  const seen = new Set<string>();
  const out: DynamicAspectOption[] = [];
  const cap = input.maxItems === undefined && triggered.length === 0 ? Math.min(6, max) : max;
  const source: readonly DynamicAspectOption[] = activeOwnerCount >= 4 ? triggered : [...triggered, ...base];
  for (const item of source) {
    if (activeOwnerCount < 4 && ownerSections.has(item.section.trim().toLowerCase())) continue;
    const key = item.label.trim().toLowerCase();
    if (ownerLabels.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push({ id: item.id, label: item.label, section: item.section as HighlightGroup });
    if (out.length >= cap) break;
  }
  return out;
}

/** Whitelists client-sent dynamic aspect labels strictly against server-computed allowed aspects. */
export function verifiedDynamicAspects(
  requestedLabels: readonly string[] | undefined,
  allowedOptions: readonly DynamicAspectOption[],
): string[] {
  if (!requestedLabels?.length || !allowedOptions.length) return [];
  const allowedByKey = new Map(allowedOptions.map((o) => [o.label.trim().toLowerCase(), o.label]));
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of requestedLabels) {
    const clean = raw.trim().toLowerCase();
    const match = allowedByKey.get(clean);
    if (!match || seen.has(clean)) continue;
    seen.add(clean);
    out.push(match);
  }
  return out;
}

/**
 * Formats optional per-staff service attribution (e.g. Ravi → Valet Parking, Suresh → Vehicle Purchase)
 * alongside any customer-typed note for that person. Always preserves the customer's note first
 * and matches staff names case-insensitively after trimming whitespace so nothing is silently dropped.
 */
export function mergeStaffServiceAttribution(input: {
  verifiedStaff: readonly StaffMember[];
  pickedServices: readonly ServiceItem[];
  staffServiceMap?: Record<string, string[]> | undefined;
  existingNotes?: Record<string, string> | undefined;
}): Record<string, string> {
  const out: Record<string, string> = {};
  const serviceNameById = new Map(input.pickedServices.map((s) => [s.id, s.name]));

  const notesByKey = new Map<string, string>();
  for (const [k, v] of Object.entries(input.existingNotes ?? {})) {
    const cleanKey = k.trim().toLowerCase();
    const cleanVal = (v ?? "").trim();
    if (cleanKey && cleanVal) notesByKey.set(cleanKey, cleanVal);
  }

  const mapByKey = new Map<string, string[]>();
  for (const [k, v] of Object.entries(input.staffServiceMap ?? {})) {
    const cleanKey = k.trim().toLowerCase();
    if (cleanKey && Array.isArray(v) && v.length > 0) mapByKey.set(cleanKey, v);
  }

  for (const member of input.verifiedStaff) {
    const name = member.name;
    const key = name.trim().toLowerCase();
    const parts: string[] = [];
    const note = notesByKey.get(key);
    if (note) parts.push(note);
    const mappedIds = mapByKey.get(key);
    if (mappedIds && mappedIds.length > 0) {
      const names = [
        ...new Set(mappedIds.map((id) => serviceNameById.get(id)).filter((x): x is string => Boolean(x))),
      ];
      if (names.length > 0) parts.push(`Helped specifically with: ${names.join(", ")}`);
    }
    if (parts.length > 0) {
      out[name] = parts.join(". ").slice(0, 420);
    }
  }
  return out;
}

/** Lightweight deterministic FNV-1a hex fingerprint for config-version tracking (no DB migration required). */
export function computeReviewConfigVersion(parts: {
  businessId: string;
  businessType?: string | null;
  industryCategory?: string | null;
  industrySubcategory?: string | null;
  isGenderSpecific?: boolean;
  services: readonly { id: string; name: string; sub_services: readonly string[]; department_id?: string | null }[];
  staff: readonly { name: string; role: string }[];
  checklistCount: number;
  settingsHash?: string;
}): string {
  const raw = JSON.stringify({
    b: parts.businessId,
    t: parts.businessType ?? "",
    c: parts.industryCategory ?? "",
    sc: parts.industrySubcategory ?? "",
    g: Boolean(parts.isGenderSpecific),
    sv: parts.services.map((s) => `${s.id}:${s.name}:${s.sub_services.join("|")}:${s.department_id ?? ""}`),
    st: parts.staff.map((m) => `${m.name}:${m.role}`),
    ck: parts.checklistCount,
    sh: parts.settingsHash ?? "",
  });
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `cfg_${(hash >>> 0).toString(36)}`;
}

/** Authoritative summary config returned with public review page data. */
export function buildReviewPageConfig(input: {
  businessId: string;
  businessType?: string | null;
  industryCategory?: string | null;
  industrySubcategory?: string | null;
  isGenderSpecific?: boolean;
  services: readonly ServiceItem[];
  staff: readonly StaffMember[];
  checklist: readonly ChecklistItem[];
  settingsHash?: string;
}): ReviewPageConfig {
  const activeChecklist = input.checklist.filter((c) => c.enabled);
  const relatedIds = new Set<string>();
  for (const s of input.services) {
    for (const r of findRelatedAddOnServices(input.services, [s.id], 4)) {
      relatedIds.add(r.id);
    }
  }
  return {
    configVersion: computeReviewConfigVersion({
      businessId: input.businessId,
      businessType: input.businessType ?? null,
      industryCategory: input.industryCategory ?? null,
      industrySubcategory: input.industrySubcategory ?? null,
      isGenderSpecific: Boolean(input.isGenderSpecific),
      services: input.services,
      staff: input.staff,
      checklistCount: activeChecklist.length,
      ...(input.settingsHash ? { settingsHash: input.settingsHash } : {}),
    }),
    serviceCount: input.services.length,
    staffCount: input.staff.length,
    showSearchServices: input.services.length >= 10,
    hasCustomChecklist: activeChecklist.length > 0,
    relatedServiceIds: [...relatedIds],
  };
}

export type ReviewPageUiCopy = {
  writerTitle: string;
  writerSubtitle: string;
  servicesPrompt: string;
  staffPrompt: string;
  skipStaff: string;
  experiencePrompt: string;
  aspectsPrompt: string;
  addonsPrompt: string;
  writeButton: string;
  notSureHint: string;
};

const DEFAULT_UI_COPY: ReviewPageUiCopy = {
  writerTitle: "Write your review with AI",
  writerSubtitle: "Pick what applies — we only use what you choose or type, and you can edit every word before sharing.",
  servicesPrompt: "What did you have or use? (pick any)",
  staffPrompt: "Who helped you? (pick 1 or more, optional)",
  skipStaff: "Don't mention anyone",
  experiencePrompt: "In your own words (optional)",
  aspectsPrompt: "Quick highlights — tap what's true for you (optional)",
  addonsPrompt: "Also offered — add if included in your experience (optional)",
  writeButton: "Write my review draft",
  notSureHint: "Pick at least one item or highlight, or write a few words about your experience.",
};

const LOCALIZED_UI_COPY: Partial<Record<string, Partial<ReviewPageUiCopy>>> = {
  Telugu: {
    writerTitle: "AI సహాయంతో మీ రివ్యూ రాయండి",
    writerSubtitle: "మీకు వర్తించేవి మాత్రమే ఎంచుకోండి — షేర్ చేసే ముందు ప్రతి పదాన్ని మార్చుకోవచ్చు.",
    servicesPrompt: "మీరు తీసుకున్న సేవలు / ఉత్పత్తులు ఎంచుకోండి",
    staffPrompt: "మీకు సహాయం చేసిన వారు (ఐచ్ఛికం)",
    skipStaff: "ఎవరి పేరు వద్దు",
    experiencePrompt: "మీ మాటలలో (ఐచ్ఛికం)",
    aspectsPrompt: "ముఖ్యమైన విషయాలు — మీ అనుభవానికి సరిపోయేవి ఎంచుకోండి (ఐచ్ఛికం)",
    addonsPrompt: "అదనంగా అందించే సేవలు — తీసుకుంటే ఎంచుకోండి (ఐచ్ఛికం)",
    writeButton: "రివ్యూ డ్రాఫ్ట్ రాయండి",
    notSureHint: "కనీసం ఒక సేవ ఎంచుకోండి లేదా మీ అనుభవం గురించి కొంచెం రాయండి.",
  },
  "Telugu (Roman script)": {
    writerTitle: "AI tho mee review rayandi",
    writerSubtitle: "Meeku match ayyevi matrame select cheyandi — share chese mundu prathi word edit chesukovachu.",
    servicesPrompt: "Meeru teesukunna services / items select cheyandi",
    staffPrompt: "Meeku help chesina varu (optional)",
    skipStaff: "Evari peru vaddu",
    experiencePrompt: "Mee matalalo (optional)",
    aspectsPrompt: "Mee experience lo bagunnavi select cheyandi (optional)",
    addonsPrompt: "Mee order lo ivi kuda unte add cheyandi (optional)",
    writeButton: "Review draft rayandi",
    notSureHint: "Oka service select cheyandi leda mee experience gurinchi konchem rayandi.",
  },
  "Telugu + English": {
    writerTitle: "AI tho mee review rayandi",
    writerSubtitle: "Meeku match ayyevi select cheyandi — post chese mundu edit chesukovachu.",
    servicesPrompt: "Meeru teesukunna services / items select cheyandi",
    staffPrompt: "Meeku help chesina varu (optional)",
    skipStaff: "Evari peru vaddu",
    experiencePrompt: "Mee matalalo (optional)",
    aspectsPrompt: "Quick highlights — mee experience ki match ayyevi (optional)",
    addonsPrompt: "Included unte add cheyandi (optional)",
    writeButton: "Review draft rayandi",
    notSureHint: "Oka service select cheyandi leda mee experience gurinchi konchem rayandi.",
  },
  Hindi: {
    writerTitle: "AI के साथ अपना रिव्यू लिखें",
    writerSubtitle: "जो सही लगे वही चुनें — शेयर करने से पहले आप हर शब्द बदल सकते हैं।",
    servicesPrompt: "आपने कौन सी सेवा या उत्पाद लिया? (चुनें)",
    staffPrompt: "आपकी मदद किसने की? (वैकल्पिक)",
    skipStaff: "किसी का नाम नहीं",
    experiencePrompt: "अपने शब्दों में (वैकल्पिक)",
    aspectsPrompt: "खास बातें — अपने अनुभव के अनुसार चुनें (वैकल्पिक)",
    addonsPrompt: "साथ में उपलब्ध — अगर लिया हो तो जोड़ें (वैकल्पिक)",
    writeButton: "रिव्यू ड्राफ्ट लिखें",
    notSureHint: "कम से कम एक सेवा चुनें या अपने अनुभव के बारे में कुछ शब्द लिखें।",
  },
  "Hindi (Roman script)": {
    writerTitle: "AI ke saath apna review likhein",
    writerSubtitle: "Jo sahi lage wahi chunein — share karne se pehle aap har word edit kar sakte hain.",
    servicesPrompt: "Aapne kaun si service ya product liya?",
    staffPrompt: "Aapki help kisne ki? (optional)",
    skipStaff: "Kisi ka naam nahi",
    experiencePrompt: "Apne shabdon mein (optional)",
    aspectsPrompt: "Apne experience ke hisaab se chunein (optional)",
    addonsPrompt: "Agar yeh bhi liya ho toh add karein (optional)",
    writeButton: "Review draft likhein",
    notSureHint: "Kam se kam ek service chunein ya apne experience ke baare mein thoda likhein.",
  },
  "Hinglish (Hindi + English)": {
    writerTitle: "AI ke saath apna review likhein",
    writerSubtitle: "Jo apply kare wahi select karein — post karne se pehle edit kar sakte hain.",
    servicesPrompt: "Aapne kaun si service ya product liya?",
    staffPrompt: "Aapki help kisne ki? (optional)",
    skipStaff: "Kisi ka naam nahi",
    experiencePrompt: "Apne shabdon mein (optional)",
    aspectsPrompt: "Quick highlights — jo sahi ho select karein (optional)",
    addonsPrompt: "Included tha toh add karein (optional)",
    writeButton: "Review draft likhein",
    notSureHint: "Kam se kam ek item select karein ya thoda apne experience ke baare mein likhein.",
  },
  Tamil: {
    writerTitle: "AI உதவியுடன் உங்கள் விமர்சனத்தை எழுதுங்கள்",
    writerSubtitle: "பொருந்தும் விருப்பங்களை மட்டும் தேர்வு செய்யவும் — பகிரும் முன் திருத்தலாம்.",
    servicesPrompt: "நீங்கள் பெற்ற சேவைகளைத் தேர்ந்தெடுக்கவும்",
    staffPrompt: "உங்களுக்கு உதவியவர்கள் (விருப்பம்)",
    skipStaff: "யார் பெயரும் வேண்டாம்",
    experiencePrompt: "உங்கள் வார்த்தைகளில் (விருப்பம்)",
    aspectsPrompt: "உங்கள் அனுபவத்திற்குப் பொருந்தியவை (விருப்பம்)",
    addonsPrompt: "இதையும் பெற்றிருந்தால் சேர்க்கவும் (விருப்பம்)",
    writeButton: "விமர்சனத்தை எழுது",
    notSureHint: "குறைந்தது ஒரு சேவையைத் தேர்வு செய்யவும் அல்லது சில வார்த்தைகள் எழுதவும்.",
  },
  "Tamil (Roman script)": {
    writerTitle: "AI udhaviyudan unga review ezhudhungal",
    writerSubtitle: "Ungalukku porundhum options mattum select pannunga — share pannum mun edit pannalaam.",
    servicesPrompt: "Neenga edutha services / items select pannunga",
    staffPrompt: "Ungalukku help pannavanga (optional)",
    skipStaff: "Yaar peyarum vendaam",
    experiencePrompt: "Unga vaarthaigalil (optional)",
    aspectsPrompt: "Unga experience-la nalla irundhadhu (optional)",
    addonsPrompt: "Idhaiyum eduthirundha add pannunga (optional)",
    writeButton: "Review draft ezhudhu",
    notSureHint: "Oru service select pannunga alladhu konjam ezhudhungal.",
  },
  "Tanglish (Tamil + English)": {
    writerTitle: "AI oda unga review ezhudhungal",
    writerSubtitle: "Porundhum options select pannunga — post pannum mun edit pannalaam.",
    servicesPrompt: "Neenga edutha services / items select pannunga",
    staffPrompt: "Ungalukku help pannavanga (optional)",
    skipStaff: "Yaar peyarum vendaam",
    experiencePrompt: "Unga words-la (optional)",
    aspectsPrompt: "Quick highlights select pannunga (optional)",
    addonsPrompt: "Included irundha add pannunga (optional)",
    writeButton: "Review draft ezhudhu",
    notSureHint: "Oru service select pannunga alladhu konjam ezhudhungal.",
  },
  Kannada: {
    writerTitle: "AI ಸಹಾಯದಿಂದ ನಿಮ್ಮ ವಿಮರ್ಶೆ ಬರೆಯಿರಿ",
    writerSubtitle: "ನಿಮ್ಮ ಅನುಭವಕ್ಕೆ ಹೊಂದಿಕೆಯಾಗುವುದನ್ನು ಮಾತ್ರ ಆರಿಸಿ — ಹಂಚಿಕೊಳ್ಳುವ ಮೊದಲು ತಿದ್ದುಪಡಿ ಮಾಡಬಹುದು.",
    servicesPrompt: "ನೀವು ಪಡೆದ ಸೇವೆಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿ",
    staffPrompt: "ನಿಮಗೆ ಸಹಾಯ ಮಾಡಿದವರು (ಐಚ್ಛಿಕ)",
    skipStaff: "ಯಾರ ಹೆಸರೂ ಬೇಡ",
    experiencePrompt: "ನಿಮ್ಮ ಮಾತುಗಳಲ್ಲಿ (ಐಚ್ಛಿಕ)",
    aspectsPrompt: "ನಿಮ್ಮ ಅನುಭವದ ಪ್ರಮುಖ ಅಂಶಗಳು (ಐಚ್ಛಿಕ)",
    addonsPrompt: "ಇದನ್ನು ಕೂಡ ಪಡೆದಿದ್ದರೆ ಸೇರಿಸಿ (ಐಚ್ಛಿಕ)",
    writeButton: "ವಿಮರ್ಶೆ ಬರೆಯಿರಿ",
    notSureHint: "ಕನಿಷ್ಠ ಒಂದು ಸೇವೆ ಆರಿಸಿ ಅಥವಾ ನಿಮ್ಮ ಅನುಭವದ ಬಗ್ಗೆ ಸ್ವಲ್ಪ ಬರೆಯಿರಿ.",
  },
  "Kannada (Roman script)": {
    writerTitle: "AI sahayadinda nimma review bareyiri",
    writerSubtitle: "Nimmage sari anisuvudanna maatra select maadi — share maaduva munche edit maadabahudu.",
    servicesPrompt: "Neevu thagonda services / items select maadi",
    staffPrompt: "Nimage help maadidavaru (optional)",
    skipStaff: "Yaara hesaru beda",
    experiencePrompt: "Nimma maatugalalli (optional)",
    aspectsPrompt: "Nimma experience highlights select maadi (optional)",
    addonsPrompt: "Idhannu kooda thagondidre add maadi (optional)",
    writeButton: "Review draft bareyiri",
    notSureHint: "Ondu service select maadi athava swalpa bareyiri.",
  },
  "Kannada + English": {
    writerTitle: "AI jothe nimma review bareyiri",
    writerSubtitle: "Apply aaguvudanna select maadi — post maaduva munche edit maadabahudu.",
    servicesPrompt: "Neevu thagonda services / items select maadi",
    staffPrompt: "Nimage help maadidavaru (optional)",
    skipStaff: "Yaara hesaru beda",
    experiencePrompt: "Nimma words alli (optional)",
    aspectsPrompt: "Quick highlights select maadi (optional)",
    addonsPrompt: "Included idre add maadi (optional)",
    writeButton: "Review draft bareyiri",
    notSureHint: "Ondu item select maadi athava swalpa bareyiri.",
  },
  Malayalam: {
    writerTitle: "AI ഉപയോഗിച്ച് നിങ്ങളുടെ റിവ്യൂ എഴുതുക",
    writerSubtitle: "നിങ്ങളുടെ അനുഭവത്തിന് ചേരുന്നവ മാത്രം തിരഞ്ഞെടുക്കുക — പങ്കിടും മുമ്പ് തിരുത്താം.",
    servicesPrompt: "നിങ്ങൾ ഉപയോഗിച്ച സേവനങ്ങൾ തിരഞ്ഞെടുക്കുക",
    staffPrompt: "നിങ്ങളെ സഹായിച്ചവർ (ഓപ്ഷണൽ)",
    skipStaff: "ആരുടെയും പേര് വേണ്ട",
    experiencePrompt: "നിങ്ങളുടെ വാക്കുകളിൽ (ഓപ്ഷണൽ)",
    aspectsPrompt: "നിങ്ങളുടെ അനുഭവത്തിൽ ഇഷ്ടപ്പെട്ടവ (ഓപ്ഷണൽ)",
    addonsPrompt: "ഇതും ഉൾപ്പെട്ടിരുന്നെങ്കിൽ ചേർക്കുക (ഓപ്ഷണൽ)",
    writeButton: "റിവ്യൂ തയ്യാറാക്കുക",
    notSureHint: "ഒരു സേവനം തിരഞ്ഞെടുക്കുക അല്ലെങ്കിൽ കുറച്ച് വാക്കുകൾ എഴുതുക.",
  },
  "Malayalam (Roman script)": {
    writerTitle: "AI upayogichu ningalude review ezhuthuka",
    writerSubtitle: "Chernnavamaathram select cheyyuka — share cheyyunnathinu munp edit cheyyaam.",
    servicesPrompt: "Ningal edutha services / items select cheyyuka",
    staffPrompt: "Ningale sahayichavar (optional)",
    skipStaff: "Aarudeyum peru venda",
    experiencePrompt: "Ningalude vaakkukalil (optional)",
    aspectsPrompt: "Ningalude experience-il ishtappettava (optional)",
    addonsPrompt: "Ithum ulppedunnundenkil add cheyyuka (optional)",
    writeButton: "Review draft ezhuthuka",
    notSureHint: "Oru service select cheyyuka allenkil kurachu ezhuthuka.",
  },
  "Malayalam + English": {
    writerTitle: "AI koode ningalude review ezhuthuka",
    writerSubtitle: "Apply cheyyunnava select cheyyuka — post cheyyum munp edit cheyyaam.",
    servicesPrompt: "Ningal edutha services / items select cheyyuka",
    staffPrompt: "Ningale sahayichavar (optional)",
    skipStaff: "Aarudeyum peru venda",
    experiencePrompt: "Ningalude words-il (optional)",
    aspectsPrompt: "Quick highlights select cheyyuka (optional)",
    addonsPrompt: "Included aayirunnenkil add cheyyuka (optional)",
    writeButton: "Review draft ezhuthuka",
    notSureHint: "Oru item select cheyyuka allenkil kurachu ezhuthuka.",
  },
  Bengali: {
    writerTitle: "AI দিয়ে আপনার রিভিউ লিখুন",
    writerSubtitle: "শুধু যেগুলো প্রযোজ্য সেগুলো বেছে নিন — শেয়ার করার আগে সব শব্দ বদলে নিতে পারবেন।",
    servicesPrompt: "কোন সেবা বা পণ্য নিয়েছেন বেছে নিন",
    staffPrompt: "আপনাকে কে সাহায্য করেছেন (ঐচ্ছিক)",
    skipStaff: "কারও নাম নয়",
    experiencePrompt: "নিজের কথায় লিখুন (ঐচ্ছিক)",
    aspectsPrompt: "আপনার অভিজ্ঞতার ভালো দিকগুলো বেছে নিন (ঐচ্ছিক)",
    addonsPrompt: "এটিও নিয়ে থাকলে যোগ করুন (ঐচ্ছিক)",
    writeButton: "রিভিউ ড্রাফট লিখুন",
    notSureHint: "অন্তত একটি সেবা বেছে নিন অথবা অভিজ্ঞতা সম্পর্কে কিছু লিখুন।",
  },
  Marathi: {
    writerTitle: "AI च्या मदतीने तुमचा रिव्ह्यू लिहा",
    writerSubtitle: "योग्य वाटणारेच निवडा — शेअर करण्यापूर्वी प्रत्येक शब्द बदलता येईल.",
    servicesPrompt: "तुम्ही कोणती सेवा किंवा उत्पादन घेतले?",
    staffPrompt: "तुम्हाला कोणी मदत केली? (ऐच्छिक)",
    skipStaff: "कोणाचेही नाव नको",
    experiencePrompt: "तुमच्या शब्दांत (ऐच्छिक)",
    aspectsPrompt: "तुमच्या अनुभवातील चांगल्या गोष्टी (ऐच्छिक)",
    addonsPrompt: "हे देखील घेतले असल्यास जोडा (ऐच्छिक)",
    writeButton: "रिव्ह्यू ड्राफ्ट लिहा",
    notSureHint: "किमान एक सेवा निवडा किंवा अनुभवाबद्दल थोडे लिहा.",
  },
  Gujarati: {
    writerTitle: "AI ની મદદથી તમારો રિવ્યૂ લખો",
    writerSubtitle: "તમને લાગુ પડે તે જ પસંદ કરો — શેર કરતાં પહેલાં દરેક શબ્દ બદલી શકાશે.",
    servicesPrompt: "તમે કઈ સેવા અથવા પ્રોડક્ટ લીધી?",
    staffPrompt: "તમને કોણે મદદ કરી? (વૈકલ્પિક)",
    skipStaff: "કોઈનું નામ નહીં",
    experiencePrompt: "તમારા શબ્દોમાં (વૈકલ્પિક)",
    aspectsPrompt: "તમારા અનુભવની સારી બાબતો પસંદ કરો (વૈકલ્પિક)",
    addonsPrompt: "આ પણ લીધું હોય તો ઉમેરો (વૈકલ્પિક)",
    writeButton: "રિવ્યૂ ડ્રાફ્ટ લખો",
    notSureHint: "ઓછામાં ઓછી એક સેવા પસંદ કરો અથવા અનુભવ વિશે થોડું લખો.",
  },
  Punjabi: {
    writerTitle: "AI ਨਾਲ ਆਪਣਾ ਰਿਵਿਊ ਲਿਖੋ",
    writerSubtitle: "ਸਿਰਫ਼ ਲਾਗੂ ਹੋਣ ਵਾਲੀਆਂ ਚੋਣਾਂ ਚੁਣੋ — ਸ਼ੇਅਰ ਕਰਨ ਤੋਂ ਪਹਿਲਾਂ ਹਰ ਸ਼ਬਦ ਬਦਲ ਸਕਦੇ ਹੋ।",
    servicesPrompt: "ਤੁਸੀਂ ਕਿਹੜੀ ਸੇਵਾ ਜਾਂ ਪ੍ਰੋਡਕਟ ਲਿਆ?",
    staffPrompt: "ਤੁਹਾਡੀ ਮਦਦ ਕਿਸਨੇ ਕੀਤੀ? (ਵਿਕਲਪਿਕ)",
    skipStaff: "ਕਿਸੇ ਦਾ ਨਾਮ ਨਹੀਂ",
    experiencePrompt: "ਆਪਣੇ ਸ਼ਬਦਾਂ ਵਿੱਚ (ਵਿਕਲਪਿਕ)",
    aspectsPrompt: "ਤੁਹਾਡੇ ਤਜਰਬੇ ਦੀਆਂ ਵਧੀਆ ਗੱਲਾਂ (ਵਿਕਲਪਿਕ)",
    addonsPrompt: "ਜੇ ਇਹ ਵੀ ਲਿਆ ਹੋਵੇ ਤਾਂ ਜੋੜੋ (ਵਿਕਲਪਿਕ)",
    writeButton: "ਰਿਵਿਊ ਡਰਾਫਟ ਲਿਖੋ",
    notSureHint: "ਘੱਟੋ-ਘੱਟ ਇੱਕ ਸੇਵਾ ਚੁਣੋ ਜਾਂ ਆਪਣੇ ਤਜਰਬੇ ਬਾਰੇ ਕੁਝ ਲਿਖੋ।",
  },
  Odia: {
    writerTitle: "AI ସାହାଯ୍ୟରେ ଆପଣଙ୍କ ରିଭ୍ୟୁ ଲେଖନ୍ତୁ",
    writerSubtitle: "ଆପଣଙ୍କୁ ଲାଗୁ ହେଉଥିବା ବିକଳ୍ପ ବାଛନ୍ତୁ — ସେୟାର କରିବା ପୂର୍ବରୁ ବଦଳାଇ ପାରିବେ।",
    servicesPrompt: "ଆପଣ କେଉଁ ସେବା ବା ପ୍ରଡକ୍ଟ ନେଇଛନ୍ତି?",
    staffPrompt: "ଆପଣଙ୍କୁ କିଏ ସାହାଯ୍ୟ କଲେ? (ଇଚ୍ଛାଧୀନ)",
    skipStaff: "କାହାର ନାମ ନୁହେଁ",
    experiencePrompt: "ଆପଣଙ୍କ ଭାଷାରେ (ଇଚ୍ଛାଧୀନ)",
    aspectsPrompt: "ଆପଣଙ୍କ ଅନୁଭବର ଭଲ ଦିଗ (ଇଚ୍ଛାଧୀନ)",
    addonsPrompt: "ଏହା ମଧ୍ୟ ନେଇଥିଲେ ଯୋଡ଼ନ୍ତୁ (ଇଚ୍ଛାଧୀନ)",
    writeButton: "ରିଭ୍ୟୁ ଡ୍ରାଫ୍ଟ ଲେଖନ୍ତୁ",
    notSureHint: "ଅତିକମରେ ଗୋଟିଏ ସେବା ବାଛନ୍ତୁ କିମ୍ବା ଅନୁଭବ ବିଷୟରେ କିଛି ଲେଖନ୍ତୁ।",
  },
  Assamese: {
    writerTitle: "AI ৰ সহায়ত আপোনাৰ ৰিভিউ লিখক",
    writerSubtitle: "আপোনাৰ অভিজ্ঞতাৰ লগত মিলা বোৰেই বাছনি কৰক — শ্বেয়াৰ কৰাৰ আগতে সলনি কৰিব পাৰিব।",
    servicesPrompt: "আপুনি কোনটো সেৱা বা সামগ্ৰী লৈছিল?",
    staffPrompt: "আপোনাক কোনে সহায় কৰিছিল? (ঐচ্ছিক)",
    skipStaff: "কাৰো নাম নালাগে",
    experiencePrompt: "আপোনাৰ ভাষাত (ঐচ্ছিক)",
    aspectsPrompt: "আপোনাৰ অভিজ্ঞতাৰ ভাল দিশবোৰ (ঐচ্ছিক)",
    addonsPrompt: "এইটোও লৈছিল যদি যোগ কৰক (ঐচ্ছিক)",
    writeButton: "ৰিভিউ ড্ৰাফ্ট লিখক",
    notSureHint: "অন্ততঃ এটা সেৱা বাছনি কৰক বা অভিজ্ঞতাৰ বিষয়ে অলপ লিখক।",
  },
  Urdu: {
    writerTitle: "AI کے ساتھ اپنا ریویو لکھیں",
    writerSubtitle: "صرف متعلقہ آپشن منتخب کریں — شیئر کرنے سے پہلے آپ ہر لفظ بدل سکتے ہیں۔",
    servicesPrompt: "آپ نے کون سی سروس یا پروڈکٹ لی؟",
    staffPrompt: "آپ کی مدد کس نے کی؟ (اختیاری)",
    skipStaff: "کسی کا نام نہیں",
    experiencePrompt: "اپنے الفاظ میں (اختیاری)",
    aspectsPrompt: "اپنے تجربے کے اچھے پہلو منتخب کریں (اختیاری)",
    addonsPrompt: "اگر یہ بھی شامل تھا تو منتخب کریں (اختیاری)",
    writeButton: "ریویو ڈرافٹ لکھیں",
    notSureHint: "کم از کم ایک سروس منتخب کریں یا اپنے تجربے کے بارے میں چند الفاظ لکھیں۔",
  },
  Konkani: {
    writerTitle: "AI च्या मजतीन तुमचो रिव्ह्यू बरयात",
    writerSubtitle: "योग्य दिसता तेंच वेंचात — शेअर करचे पयलीं प्रत्येक उतर बदलूंक येता.",
    servicesPrompt: "तुमी खंयची सेवा वा वस्त घेतली?",
    staffPrompt: "तुमकां कोणे मदत केली? (ऐच्छिक)",
    skipStaff: "कोणाचेंय नांव नाका",
    experiencePrompt: "तुमच्या उतरांनी (ऐच्छिक)",
    writeButton: "रिव्ह्यू ड्राफ्ट बरयात",
  },
  Sanskrit: {
    writerTitle: "AI साहाय्येन स्वकीयां समीक्षां लिखन्तु",
    writerSubtitle: "सम्बद्धान् विकल्पान् एव चिनुत — प्रकाशनात् पूर्वं सर्वं संशोधयितुं शक्यते।",
    servicesPrompt: "भवद्भिः का सेवा स्वीकृता?",
    staffPrompt: "केन सहायता कृता? (ऐच्छिकम्)",
    skipStaff: "कस्यापि नाम न",
    experiencePrompt: "स्वकीयैः शब्दैः (ऐच्छिकम्)",
    writeButton: "समीक्षालेखनम्",
  },
  Nepali: {
    writerTitle: "AI को मद्दतले आफ्नो रिभ्यु लेख्नुहोस्",
    writerSubtitle: "लागू हुने कुरा मात्र छान्नुहोस् — सेयर गर्नुअघि हरेक शब्द बदल्न सक्नुहुन्छ।",
    servicesPrompt: "तपाईंले कुन सेवा वा सामान लिनुभयो?",
    staffPrompt: "तपाईंलाई कसले मद्दत गर्नुभयो? (ऐच्छिक)",
    skipStaff: "कसैको नाम नराख्ने",
    experiencePrompt: "आफ्नो शब्दमा (ऐच्छिक)",
    aspectsPrompt: "तपाईंको अनुभवमा राम्रो लागेको कुरा (ऐच्छिक)",
    addonsPrompt: "यो पनि लिनुभएको भए थप्नुहोस् (ऐच्छिक)",
    writeButton: "रिभ्यु ड्राफ्ट लेख्नुहोस्",
    notSureHint: "कम्तीमा एउटा सेवा छान्नुहोस् वा अनुभवबारे केही शब्द लेख्नुहोस्।",
  },
  Spanish: {
    writerTitle: "Escribe tu reseña con AI",
    writerSubtitle: "Elige solo lo que aplique — puedes editar cada palabra antes de publicar.",
    servicesPrompt: "¿Qué servicio o producto usaste?",
    staffPrompt: "¿Alguien te ayudó? (opcional)",
    skipStaff: "No mencionar a nadie",
    experiencePrompt: "En tus propias palabras (opcional)",
    writeButton: "Redactar reseña",
  },
  French: {
    writerTitle: "Rédigez votre avis avec l'AI",
    writerSubtitle: "Sélectionnez ce qui s'applique — tout reste modifiable avant publication.",
    servicesPrompt: "Quel service ou produit avez-vous utilisé ?",
    staffPrompt: "Quelqu'un vous a-t-il aidé ? (facultatif)",
    skipStaff: "Ne mentionner personne",
    experiencePrompt: "Avec vos propres mots (facultatif)",
    writeButton: "Rédiger un brouillon",
  },
  German: {
    writerTitle: "Bewertung mit AI verfassen",
    writerSubtitle: "Wählen Sie nur Zutreffendes — vor dem Teilen frei bearbeitbar.",
    servicesPrompt: "Welchen Service oder welches Produkt haben Sie genutzt?",
    staffPrompt: "Hat Ihnen jemand geholfen? (optional)",
    skipStaff: "Niemanden nennen",
    experiencePrompt: "In eigenen Worten (optional)",
    writeButton: "Entwurf erstellen",
  },
  Portuguese: {
    writerTitle: "Escreva sua avaliação com AI",
    writerSubtitle: "Selecione apenas o que se aplica — edite tudo antes de publicar.",
    servicesPrompt: "Qual serviço ou produto você utilizou?",
    staffPrompt: "Alguém ajudou você? (opcional)",
    skipStaff: "Não mencionar ninguém",
    experiencePrompt: "Com suas palavras (opcional)",
    writeButton: "Gerar rascunho",
  },
  Italian: {
    writerTitle: "Scrivi la tua recensione con AI",
    writerSubtitle: "Seleziona solo ciò che si applica — puoi modificare tutto prima di condividere.",
    servicesPrompt: "Quale servizio o prodotto hai scelto?",
    staffPrompt: "Qualcuno ti ha aiutato? (facoltativo)",
    skipStaff: "Non menzionare nessuno",
    experiencePrompt: "Con parole tue (facoltativo)",
    writeButton: "Scrivi bozza",
  },
  Dutch: {
    writerTitle: "Schrijf je review met AI",
    writerSubtitle: "Kies alleen wat van toepassing is — alles is vrij aanpasbaar.",
    servicesPrompt: "Welke dienst of welk product heb je gebruikt?",
    staffPrompt: "Heeft iemand je geholpen? (optioneel)",
    skipStaff: "Niemand noemen",
    experiencePrompt: "In eigen woorden (optioneel)",
    writeButton: "Concept schrijven",
  },
  Russian: {
    writerTitle: "Напишите отзыв с AI",
    writerSubtitle: "Выберите только подходящее — текст можно отредактировать перед публикацией.",
    servicesPrompt: "Какую услугу или товар вы выбрали?",
    staffPrompt: "Кто вам помог? (необязательно)",
    skipStaff: "Никого не указывать",
    experiencePrompt: "Своими словами (необязательно)",
    writeButton: "Создать черновик",
  },
  Arabic: {
    writerTitle: "اكتب تقييمك بمساعدة AI",
    writerSubtitle: "اختر ما ينطبق فقط — يمكنك تعديل كل كلمة قبل النشر.",
    servicesPrompt: "ما الخدمة أو المنتج الذي حصلت عليه؟",
    staffPrompt: "هل ساعدك أحد الموظفين؟ (اختياري)",
    skipStaff: "عدم ذكر أي اسم",
    experiencePrompt: "بكلماتك الخاصة (اختياري)",
    writeButton: "إنشاء مسودة التقييم",
  },
  Turkish: {
    writerTitle: "AI ile yorumunuzu yazın",
    writerSubtitle: "Yalnızca geçerli olanları seçin — paylaşmadan önce düzenleyebilirsiniz.",
    servicesPrompt: "Hangi hizmet veya ürünü aldınız?",
    staffPrompt: "Size yardımcı olan biri var mıydı? (isteğe bağlı)",
    skipStaff: "Kimseyi belirtme",
    experiencePrompt: "Kendi sözlerinizle (isteğe bağlı)",
    writeButton: "Taslak oluştur",
  },
  Indonesian: {
    writerTitle: "Tulis ulasan Anda dengan AI",
    writerSubtitle: "Pilih yang sesuai saja — semua kata bisa diubah sebelum diposting.",
    servicesPrompt: "Layanan atau produk apa yang Anda gunakan?",
    staffPrompt: "Ada staf yang membantu Anda? (opsional)",
    skipStaff: "Tidak menyebut siapa pun",
    experiencePrompt: "Dengan kata-kata sendiri (opsional)",
    writeButton: "Buat draf ulasan",
  },
  Malay: {
    writerTitle: "Tulis ulasan anda dengan AI",
    writerSubtitle: "Pilih yang berkenaan sahaja — anda boleh ubah sebelum kongsi.",
    servicesPrompt: "Perkhidmatan atau produk apa yang anda guna?",
    staffPrompt: "Ada staf yang membantu? (pilihan)",
    skipStaff: "Jangan nyatakan sesiapa",
    experiencePrompt: "Dengan kata-kata sendiri (pilihan)",
    writeButton: "Tulis draf ulasan",
  },
  Vietnamese: {
    writerTitle: "Viết đánh giá với AI",
    writerSubtitle: "Chỉ chọn mục phù hợp — bạn có thể chỉnh sửa trước khi đăng.",
    servicesPrompt: "Bạn đã sử dụng dịch vụ hoặc sản phẩm nào?",
    staffPrompt: "Có nhân viên nào hỗ trợ bạn không? (tùy chọn)",
    skipStaff: "Không nêu tên",
    experiencePrompt: "Bằng lời của bạn (tùy chọn)",
    writeButton: "Tạo bản nháp",
  },
  Thai: {
    writerTitle: "เขียนรีวิวของคุณด้วย AI",
    writerSubtitle: "เลือกเฉพาะที่ตรงกับประสบการณ์ — แก้ไขได้ก่อนโพสต์",
    servicesPrompt: "คุณใช้บริการหรือสินค้าอะไร?",
    staffPrompt: "มีพนักงานที่ช่วยดูแลไหม? (ไม่บังคับ)",
    skipStaff: "ไม่ระบุชื่อ",
    experiencePrompt: "เล่าด้วยคำพูดของคุณ (ไม่บังคับ)",
    writeButton: "สร้างร่างรีวิว",
  },
  Japanese: {
    writerTitle: "AIでクチコミを作成",
    writerSubtitle: "該当する項目だけ選べます。投稿前に自由に編集できます。",
    servicesPrompt: "ご利用になったサービス・商品は？",
    staffPrompt: "担当したスタッフは？ (任意)",
    skipStaff: "名前を載せない",
    experiencePrompt: "ご自身の言葉で (任意)",
    writeButton: "下書きを作成",
  },
  Korean: {
    writerTitle: "AI로 리뷰 작성하기",
    writerSubtitle: "해당하는 항목만 선택하세요 — 올리기 전에 자유롭게 수정할 수 있어요.",
    servicesPrompt: "이용하신 서비스나 상품은 무엇인가요?",
    staffPrompt: "도움을 주신 직원이 있나요? (선택)",
    skipStaff: "이름 언급 안 함",
    experiencePrompt: "직접 느낀 점 (선택)",
    writeButton: "리뷰 초안 만들기",
  },
  "Chinese (Simplified)": {
    writerTitle: "用 AI 撰写您的评价",
    writerSubtitle: "只需勾选符合的内容，发布前可随时修改。",
    servicesPrompt: "您体验了哪项服务或产品？",
    staffPrompt: "有哪位工作人员帮到您？（选填）",
    skipStaff: "不提及姓名",
    experiencePrompt: "用自己的话简单说说（选填）",
    writeButton: "生成评价草稿",
  },
  Filipino: {
    writerTitle: "Isulat ang review mo gamit ang AI",
    writerSubtitle: "Piliin lang ang tugma — puwedeng i-edit bago i-post.",
    servicesPrompt: "Anong service o produkto ang nakuha mo?",
    staffPrompt: "May staff bang tumulong sa iyo? (opsyonal)",
    skipStaff: "Huwag magbanggit ng pangalan",
    experiencePrompt: "Sa sarili mong salita (opsyonal)",
    writeButton: "Gumawa ng draft",
  },
  Swahili: {
    writerTitle: "Andika maoni yako kwa msaada wa AI",
    writerSubtitle: "Chagua vinavyohusiana pekee — unaweza kuhariri kabla ya kuchapisha.",
    servicesPrompt: "Ulitumia huduma au bidhaa gani?",
    staffPrompt: "Kuna mfanyakazi aliyekusaidia? (si lazima)",
    skipStaff: "Usitaje mtu",
    experiencePrompt: "Kwa maneno yako mwenyewe (si lazima)",
    writeButton: "Andika rasimu ya maoni",
  },
};

/** Returns natural UI labels for the chosen review language, falling back cleanly to English. */
export function reviewPageUiCopy(language?: string | null): ReviewPageUiCopy {
  const override = language ? LOCALIZED_UI_COPY[language] : undefined;
  return override ? { ...DEFAULT_UI_COPY, ...override } : DEFAULT_UI_COPY;
}

const BCP47_TO_REVIEW_LANGUAGE: Readonly<Record<string, string>> = {
  te: "Telugu",
  hi: "Hindi",
  ta: "Tamil",
  kn: "Kannada",
  ml: "Malayalam",
  bn: "Bengali",
  mr: "Marathi",
  gu: "Gujarati",
  pa: "Punjabi",
  or: "Odia",
  as: "Assamese",
  ur: "Urdu",
  kok: "Konkani",
  sa: "Sanskrit",
  ne: "Nepali",
  es: "Spanish",
  fr: "French",
  de: "German",
  pt: "Portuguese",
  it: "Italian",
  nl: "Dutch",
  ru: "Russian",
  ar: "Arabic",
  tr: "Turkish",
  id: "Indonesian",
  ms: "Malay",
  vi: "Vietnamese",
  th: "Thai",
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese (Simplified)",
  tl: "Filipino",
  fil: "Filipino",
  sw: "Swahili",
  "en-in": "Indian English",
  en: "English",
};

/**
 * Maps a browser `navigator.language` or HTTP `Accept-Language` header to the closest
 * supported Review Page language ID, defaulting cleanly to `"English"`.
 */
export function detectBrowserReviewUiLanguage(headerOrLocale?: string | null): string {
  const raw = (headerOrLocale ?? "").trim();
  if (!raw) return "English";
  const candidates = raw
    .split(",")
    .map((part) => part.split(";")[0]?.trim().toLowerCase() ?? "")
    .filter(Boolean);
  for (const tag of candidates) {
    if (BCP47_TO_REVIEW_LANGUAGE[tag]) return BCP47_TO_REVIEW_LANGUAGE[tag]!;
    const base = tag.split("-")[0] ?? "";
    if (BCP47_TO_REVIEW_LANGUAGE[base]) return BCP47_TO_REVIEW_LANGUAGE[base]!;
  }
  return "English";
}
