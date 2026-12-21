// Universal Review & Reply Writing Skills registry — one compile-time-exhaustive skill profile
// per BusinessTypeId (all 28 types), declarative overrides for mismatched industry categories
// (all 50 categories), exhaustive operating-structure delivery rules (all 24 structures), and
// strictly separated customer vs business-reply direction rules.
// Pure functions, zero AI calls, zero hardcoded single-business or single-region locks.

import type { BusinessTypeId } from "./business-types";
import type { OPERATING_STRUCTURES } from "./industry-directory";
import type { ExperienceLocation } from "./review-locations";

export type DeliveryMode = "on_site" | "physical" | "remote" | "delivery" | "mixed";
export type OperatingStructure = (typeof OPERATING_STRUCTURES)[number];

export type BusinessReviewSkill = {
  /** Real-world delivery direction default when no explicit location/service/category cue overrides it. */
  delivery: DeliveryMode;
  /** Natural action verbs matching how real customers engage with this business. */
  verbs: string;
  /** Concrete aspects a genuine customer actually evaluates (concepts, not buzzword quotes). */
  qualityLens: string;
  /** Domain-specific logic/hallucination traps the writer must strictly avoid. */
  avoidMistakes: string;
  /** Who naturally benefits when recommending this business. */
  recommendStyle: string;
  /** Tailored guidance for how the business itself should reply to reviews. */
  replyLens: string;
};

/** Exhaustive delivery classification for all 24 OPERATING_STRUCTURES (compile-time checked). */
export const OPERATING_STRUCTURE_DELIVERY: Record<OperatingStructure, DeliveryMode | "neutral"> = {
  "Single-location business": "physical",
  "Multi-branch business": "physical",
  "Chain business": "physical",
  "Franchise business": "neutral",
  "Franchise owner": "neutral",
  "Franchise operator": "neutral",
  "Independent dealer": "physical",
  "Authorized dealer": "physical",
  "Exclusive distributor": "delivery",
  "Multi-brand dealer": "physical",
  "Online-only business": "remote",
  "Offline-only business": "physical",
  "Omnichannel business": "mixed",
  // Home-based businesses may ship goods, host home studios, or work remotely — never force on-site.
  "Home-based business": "neutral",
  "Mobile business": "on_site",
  "Service-area business": "on_site",
  "Appointment-based business": "neutral",
  "Field-service business": "on_site",
  "Manufacturing facility": "delivery",
  "Warehouse-based business": "delivery",
  "Export-oriented business": "delivery",
  "Import-oriented business": "delivery",
  "Enterprise group": "neutral",
  "Marketplace seller": "delivery",
};

export const REVIEW_SKILLS: Record<BusinessTypeId, BusinessReviewSkill> = {
  photography_videography: {
    delivery: "on_site",
    verbs: "booked / hired / worked with (use 'visited' only for an explicit in-studio shoot)",
    qualityLens: "timing, coordination, patience, framing, coverage of key moments, and final photo/video delivery",
    avoidMistakes: "Never say the customer 'went to their shop' for a booked event or outdoor shoot. Never invent album counts, cameras, drone shots, editing turnarounds, or extra unpaid hours.",
    recommendStyle: "people or families planning similar events or shoots",
    replyLens: "Thank them for trusting the team to capture their moments/event (never 'visiting our store' unless it was an in-studio shoot). Mention the specific deliverables they noted without inventing timelines.",
  },
  healthcare_wellness: {
    delivery: "physical",
    verbs: "consulted / visited / had an appointment with / received treatment from",
    qualityLens: "care, listening, clear explanation, hygiene, comfort, staff politeness, and wait time",
    avoidMistakes: "Never invent diagnoses, medicines, recovery claims, test results, or medical guarantees. Use 'teleconsult' / 'online' wording only if the customer chose remote care.",
    recommendStyle: "patients or families looking for dependable care",
    replyLens: "Respond warmly and respectfully with zero private medical details, diagnoses, or patient confirmation (protect confidentiality). For concerns, invite them to speak with the clinic desk privately.",
  },
  food_beverage: {
    delivery: "mixed",
    verbs: "ordered / tried / tasted (say 'dined in' or 'delivered' only when indicated by the selection or customer's words)",
    qualityLens: "freshness, taste, seasoning, temperature, portion balance, service speed, cleanliness, and comfort",
    avoidMistakes: "Never assume dine-in vs delivery. Never mix up meat/dietary types or pair sweet dessert toppings with savory dishes. Never invent dishes or ingredients not picked.",
    recommendStyle: "diners, friends, or families who enjoy this kind of food",
    replyLens: "Thank them for trying the specific dish(es) or order mentioned. Do not assume dine-in vs delivery unless they wrote it. For food quality complaints, acknowledge sincerely and invite private follow-up.",
  },
  retail_ecommerce: {
    delivery: "mixed",
    verbs: "bought / purchased / ordered (say 'visited the store' only for in-person shopping; 'delivered' only for online orders)",
    qualityLens: "product quality, selection, clarity of details, checkout or ordering ease, packaging, and support",
    avoidMistakes: "Never invent prices, discounts, warranty terms, shipping dates, or brand names not selected.",
    recommendStyle: "shoppers looking for these specific products",
    replyLens: "Thank them for choosing the specific product(s) or shopping with us. Never invent refunds, replacements, shipping promises, or promo codes.",
  },
  business_professional_services: {
    delivery: "mixed",
    verbs: "worked with / hired / consulted / engaged",
    qualityLens: "clarity of advice, responsiveness, accuracy, timeliness, documentation discipline, and professionalism",
    avoidMistakes: "Never assume a physical office visit unless stated. Never invent savings, tax results, approvals, contracts, or business metrics.",
    recommendStyle: "business owners or individuals needing reliable advisory support",
    replyLens: "Keep replies composed, respectful, and confidential — never disclose account, tax, client, or project specifics.",
  },
  education_coaching: {
    delivery: "mixed",
    verbs: "enrolled in / joined / learned from / attended (online or in-person as indicated)",
    qualityLens: "teaching clarity, structured content, mentor patience, doubt resolution, and practical learning",
    avoidMistakes: "Never invent exam scores, ranks, certificates, scholarships, or job placement promises.",
    recommendStyle: "students or learners interested in this subject or training",
    replyLens: "Encourage their learning journey and thank them for the feedback on the course/guidance. Never mention grades, personal records, or guaranteed results.",
  },
  automotive: {
    delivery: "physical",
    verbs: "took my vehicle to / booked service with / bought from / had repaired at",
    qualityLens: "diagnosis accuracy, repair reliability, turnaround time, workmanship, clarity of updates, and care",
    avoidMistakes: "Never invent part brands, odometer readings, prices, warranty periods, or mechanical faults not chosen.",
    recommendStyle: "vehicle owners needing dependable service or repairs",
    replyLens: "Thank them for trusting the team with their vehicle/service. Never invent warranties, repair costs, or unverified technical claims.",
  },
  jewelry_accessories: {
    delivery: "physical",
    verbs: "visited / bought from / worked with (if the service involves pledged gold or a loan release, match that exact transaction accurately)",
    qualityLens: "clarity of process, fair handling, craftsmanship, finish, patience, and trust",
    avoidMistakes: "If (and only if) the transaction involves pledged gold / loan release, never confuse loan release (got their own item back) with pledged-gold purchase (sold it for remaining cash). Never invent weights, purity, or rates.",
    recommendStyle: "customers looking for trustworthy handling or the specific piece/service chosen",
    replyLens: "Respond with calm, trustworthy professionalism. Keep transaction details strictly private and never state weights, purity, cash amounts, or rates.",
  },
  real_estate_construction: {
    delivery: "on_site",
    verbs: "worked with / hired / consulted / inspected a site with",
    qualityLens: "communication, planning clarity, build or site quality, timeline discipline, and documentation",
    avoidMistakes: "Never assume an office visit when work happened at the property/site. Never invent prices, square footage, approvals, or possession dates.",
    recommendStyle: "buyers, owners, or families planning a similar property or project",
    replyLens: "Thank them for trusting the team with their property or project. Never disclose pricing, plot numbers, approvals, or legal terms publicly.",
  },
  beauty_personal_care: {
    delivery: "physical",
    verbs: "visited / booked an appointment for / got (the specific treatment)",
    qualityLens: "hygiene, comfort, skill, attention to detail, gentleness, timing, and satisfaction with the result",
    avoidMistakes: "Never assume the customer's gender or compliment personal looks/body. Describe service skill and result only.",
    recommendStyle: "anyone looking for calm, careful grooming or care",
    replyLens: "Thank them for trusting the team for the mentioned service/treatment. Never comment on personal appearance or assume gender.",
  },
  events_entertainment: {
    delivery: "on_site",
    verbs: "booked / hired / worked with (for the event at the venue)",
    qualityLens: "coordination, timing, setup quality, atmosphere, energy, responsiveness, and guest comfort",
    avoidMistakes: "Never say the customer visited their shop for an event held at a venue. Never invent guest counts, themes, or performers.",
    recommendStyle: "hosts or organizers planning an event",
    replyLens: "Thank them for letting the team be part of their event (never 'visiting our shop'). Do not invent guest details or packages.",
  },
  manufacturing_industrial: {
    delivery: "delivery",
    verbs: "sourced from / worked with / ordered from / partnered with",
    qualityLens: "material or output consistency, specification accuracy, quality control, packaging, and on-time dispatch",
    avoidMistakes: "Never invent certifications, tolerances, order quantities, lead times, or contract values.",
    recommendStyle: "teams or buyers looking for a dependable supplier or partner",
    replyLens: "Reply professionally emphasizing reliability and quality control without exposing order volumes, specs, or pricing.",
  },
  travel_tourism: {
    delivery: "mixed",
    verbs: "booked through / traveled with / stayed at / arranged our trip with",
    qualityLens: "planning clarity, coordination, comfort, cleanliness (for stays), punctuality, and helpful guidance",
    avoidMistakes: "Never invent hotel star ratings, flight numbers, destinations, or ticket prices not picked.",
    recommendStyle: "travelers, families, or groups planning a similar trip or stay",
    replyLens: "Thank them for traveling or staying with us and reference only the trip/stay aspects they shared. Never reveal booking IDs or itineraries.",
  },
  finance_banking: {
    delivery: "mixed",
    verbs: "consulted / worked with / completed (the process) with",
    qualityLens: "clarity of explanation, documentation ease, responsiveness, accuracy, and respectful handling",
    avoidMistakes: "Never invent interest rates, returns, loan amounts, approvals, or financial guarantees.",
    recommendStyle: "individuals or businesses wanting clear, reliable guidance",
    replyLens: "Keep replies strictly confidential and compliant — never mention account details, loan amounts, rates, or approvals.",
  },
  technology_communication: {
    delivery: "remote",
    verbs: "used / worked with / hired / signed up for (never imply a physical store visit unless selected)",
    qualityLens: "ease of use, clarity, responsiveness, reliability, setup smoothness, and practical usefulness",
    avoidMistakes: "Never invent uptime percentages, security certifications, features, or pricing plans not chosen.",
    recommendStyle: "teams or users looking for practical tech or digital support",
    replyLens: "Thank them for using or working with the team (never 'visiting our store'). Address technical issues constructively and offer private support follow-up.",
  },
  media_printing_advertising: {
    delivery: "mixed",
    verbs: "worked with / hired / ordered (prints/designs/campaigns) from",
    qualityLens: "design clarity, print or output finish, creativity, communication, revision patience, and turnaround",
    avoidMistakes: "Never invent campaign ROI, view counts, follower growth, or ad spend results.",
    recommendStyle: "brands, businesses, or individuals needing creative or print work",
    replyLens: "Thank them for collaborating on the creative/print project mentioned, without disclosing client briefs, budgets, or unverified metrics.",
  },
  building_materials_hardware: {
    delivery: "physical",
    verbs: "bought from / sourced from / ordered from",
    qualityLens: "material quality, variety, product guidance, billing clarity, and stock or delivery dependability",
    avoidMistakes: "Never invent brand names, specs, grades, quantities, or site deliveries not mentioned.",
    recommendStyle: "builders, contractors, or homeowners picking up materials",
    replyLens: "Thank them for choosing our materials/supplies and for the specific feedback shared. Never invent delivery or replacement guarantees.",
  },
  publishing_stationery: {
    delivery: "mixed",
    verbs: "bought / ordered / worked with (for publishing or printing)",
    qualityLens: "content or paper quality, print clarity, binding/finish, organization, and timely handling",
    avoidMistakes: "Never invent print runs, editions, ISBNs, or delivery timelines not selected.",
    recommendStyle: "readers, students, offices, or authors needing these products or services",
    replyLens: "Thank them warmly for supporting or working with us on the mentioned items/project without inventing editions or timelines.",
  },
  fashion_lifestyle: {
    delivery: "mixed",
    verbs: "bought / shopped / ordered / got tailored",
    qualityLens: "fabric or material quality, fit, finishing, styling help, variety, and ordering or shopping ease",
    avoidMistakes: "Never invent fabric percentages, sizes, alteration timelines, or prices. Never compliment a staff member's personal appearance.",
    recommendStyle: "shoppers looking for this style, fit, or tailoring",
    replyLens: "Thank them for choosing the piece(s) or tailoring service mentioned. Keep compliments focused on craft/service, never personal looks.",
  },
  pets_agriculture_nature: {
    delivery: "mixed",
    verbs: "visited / booked / bought from / worked with",
    qualityLens: "gentle care, practical knowledge, cleanliness, safety, patience, and healthy outcomes",
    avoidMistakes: "Never invent medical treatments, diagnoses, breeds, or crop yield numbers not selected.",
    recommendStyle: "pet owners, growers, or customers looking for knowledgeable care",
    replyLens: "Respond warmly regarding care/service mentioned while avoiding private vet records or guaranteed health/yield claims.",
  },
  rentals_leasing: {
    delivery: "mixed",
    verbs: "rented / leased / booked (never say bought permanently)",
    qualityLens: "condition and cleanliness of items, booking clarity, pickup/return ease, and responsiveness",
    avoidMistakes: "Never write as if the customer bought or permanently kept the rented item. Never invent deposits or rental rates.",
    recommendStyle: "anyone needing short-term or leased equipment, vehicles, or space",
    replyLens: "Thank them for renting/leasing with us (never say 'purchased'). Never disclose deposits, agreements, or ID details.",
  },
  legal_notary_compliance: {
    delivery: "mixed",
    verbs: "consulted / hired / worked with",
    qualityLens: "clear explanation, careful documentation, confidentiality, responsiveness, and timely handling",
    avoidMistakes: "Never invent court rulings, legal guarantees, filing fees, or case details not provided.",
    recommendStyle: "clients needing clear, dependable legal or compliance assistance",
    replyLens: "Reply with formal discretion — NEVER confirm case details, documents, rulings, or confidential client relationships publicly.",
  },
  home_services_repairs: {
    delivery: "on_site",
    verbs: "called / booked / had them come over for (never say I visited their shop)",
    qualityLens: "punctuality, careful diagnosis, neat workmanship, cleanliness after work, and durability",
    avoidMistakes: "Never say the customer went to the technician's branch for a home repair. Never invent spare part prices or warranties.",
    recommendStyle: "homeowners or offices needing reliable on-site help",
    replyLens: "Thank them for calling/booking our team for the service mentioned (never 'visiting our shop'). Do not promise free re-visits or warranties.",
  },
  religious_astrological_spiritual: {
    delivery: "mixed",
    verbs: "consulted / attended / booked / arranged",
    qualityLens: "calm manner, clarity, patience, respectful guidance, and peaceful experience",
    avoidMistakes: "Never invent predictions, miracles, guaranteed outcomes, or donations/fees.",
    recommendStyle: "people seeking thoughtful guidance or traditional ceremonies",
    replyLens: "Respond with quiet respect and humility, keeping personal consultations private and avoiding outcome guarantees.",
  },
  government_public_services: {
    delivery: "mixed",
    verbs: "used / applied through / visited (only when physical office applies)",
    qualityLens: "clarity of instructions, polite help desk, accessibility, organization, and turnaround",
    avoidMistakes: "Never invent approval timelines, fees, document lists, or official outcomes.",
    recommendStyle: "citizens or applicants using the same service",
    replyLens: "Reply clearly, politely, and neutrally without confirming personal applications, IDs, or official outcomes.",
  },
  farming_rural_agritech: {
    delivery: "on_site",
    verbs: "worked with / consulted / sourced from / used",
    qualityLens: "practical field guidance, product/equipment dependability, clarity, and timely support",
    avoidMistakes: "Never invent yield increases, rainfall, subsidies, or soil test numbers.",
    recommendStyle: "farmers or agribusinesses looking for practical support",
    replyLens: "Thank them for working with us and offer direct follow-up for any field questions, without promising yield numbers.",
  },
  chemical_pharma_distribution: {
    delivery: "delivery",
    verbs: "sourced from / ordered from / partnered with",
    qualityLens: "batch consistency, safe packaging, documentation clarity, stock reliability, and on-time dispatch",
    avoidMistakes: "Never invent chemical grades, dosages, regulatory approvals, or lab test results.",
    recommendStyle: "buyers, clinics, or businesses needing dependable supply",
    replyLens: "Reply professionally emphasizing reliability and safety without disclosing batch numbers, formulas, dosages, or commercial terms.",
  },
  custom: {
    delivery: "mixed",
    verbs: "worked with / used / booked / ordered / bought (match the exact service name)",
    qualityLens: "clarity, care, quality of the service or product, timeliness, and helpfulness",
    avoidMistakes: "Never assume a physical shop visit or invent specifics not present in the selections or customer's words.",
    recommendStyle: "others looking for this exact service or product",
    replyLens: "Thank them genuinely for sharing their experience with the specific service/product mentioned, keeping privacy and honesty intact.",
  },
};

/** Declarative category-level overrides for the 50 industry categories where baseType alone is misleading. */
export const CATEGORY_SKILL_OVERRIDES: Record<string, Partial<BusinessReviewSkill>> = {
  electronics_technology_retail: {
    delivery: "mixed",
    verbs: "bought / ordered / got repaired (say 'visited the store' only for in-person shopping)",
    qualityLens: "product authenticity, clear feature guidance, billing/setup ease, repair reliability, and support",
    recommendStyle: "shoppers or device owners looking for electronics or repair help",
    replyLens: "Thank them for choosing the device/service mentioned. Never promise unstated warranties, free repairs, or replacements.",
  },
  construction_building_infrastructure: {
    delivery: "on_site",
    verbs: "hired / worked with / engaged (use 'bought from' only for supply/materials)",
    qualityLens: "planning clarity, workmanship, structural quality, safety, site cleanliness, and timeline discipline",
    recommendStyle: "property owners or businesses planning a build, renovation, or infrastructure project",
    replyLens: "Thank them for trusting the team with their project. Never disclose contract amounts, specs, or schedules publicly.",
  },
  transport_logistics_delivery: {
    delivery: "delivery",
    verbs: "shipped with / booked / used (never describe as a rental unless a vehicle/equipment was rented)",
    qualityLens: "pickup/delivery punctuality, careful handling, tracking clarity, safe arrival, and communication",
    recommendStyle: "people or businesses needing reliable shipping, moving, or delivery",
    replyLens: "Thank them for trusting us with their shipment/move. Never expose tracking numbers, addresses, or cargo details.",
  },
  personal_local_services: {
    delivery: "mixed",
    verbs: "booked / used / hired (match whether the service was at home, drop-off, or in-person)",
    qualityLens: "reliability, care, cleanliness, punctuality, politeness, and ease of coordination",
    recommendStyle: "neighbors, families, or individuals needing dependable day-to-day help",
  },
  wholesale_distribution_supply: {
    delivery: "delivery",
    verbs: "ordered from / sourced from / partnered with",
    qualityLens: "stock availability, batch consistency, packing care, billing accuracy, and on-time dispatch",
    recommendStyle: "retailers, teams, or buyers needing a steady supplier",
    replyLens: "Thank them for partnering with us on supply/orders. Never disclose wholesale rates, volumes, or trade terms.",
  },
  e_commerce_online_businesses: {
    delivery: "delivery",
    verbs: "ordered online / purchased / received (never imply a physical store visit)",
    qualityLens: "listing accuracy, checkout ease, packaging quality, delivery timeliness, and responsive support",
    recommendStyle: "online shoppers looking for these products",
    replyLens: "Thank them for ordering with us online (never 'visiting our store'). Never reveal order numbers or addresses.",
  },
  energy_power_renewables: {
    delivery: "on_site",
    verbs: "hired / installed through / consulted / sourced from",
    qualityLens: "technical clarity, neat installation, safety, dependability, and after-sales guidance",
    recommendStyle: "homeowners or businesses exploring power or renewable solutions",
    replyLens: "Thank them for choosing our energy team. Never invent savings figures, subsidies, or generation guarantees.",
  },
  environment_waste_recycling: {
    delivery: "on_site",
    verbs: "used / coordinated with / hired / worked with",
    qualityLens: "punctuality, responsible handling, cleanliness, clarity of process, and responsiveness",
    recommendStyle: "households or businesses seeking responsible disposal or recycling support",
  },
  security_safety_services: {
    delivery: "on_site",
    verbs: "hired / worked with / installed through / consulted",
    qualityLens: "reliability, vigilance, neat setup, clear instructions, response readiness, and professionalism",
    recommendStyle: "homes or organizations needing dependable safety or security support",
    replyLens: "Thank them for trusting our team while NEVER disclosing site layouts, camera placements, alarm codes, or security details.",
  },
  science_engineering_technical_services: {
    delivery: "mixed",
    verbs: "consulted / worked with / engaged / tested with",
    qualityLens: "technical accuracy, clear reporting, turnaround time, methodology discipline, and responsiveness",
    recommendStyle: "teams or organizations needing precise engineering or technical support",
    replyLens: "Respond professionally without exposing proprietary test data, specs, or client reports.",
  },
  marine_shipping_aviation: {
    delivery: "delivery",
    verbs: "shipped with / booked through / partnered with / worked with",
    qualityLens: "scheduling reliability, cargo/vessel safety, documentation accuracy, coordination, and clear updates",
    recommendStyle: "businesses or operators needing dependable marine, cargo, or aviation support",
  },
  children_baby_family_services: {
    delivery: "mixed",
    verbs: "bought / booked / enrolled / used (match store, event, or service accurately)",
    qualityLens: "safety, gentleness, cleanliness, patience, age-appropriateness, and clear communication",
    recommendStyle: "parents or families looking for safe, thoughtful options for kids",
    replyLens: "Thank the family warmly while NEVER sharing children's names, photos, ages, or private details.",
  },
  senior_care_accessibility: {
    delivery: "mixed",
    verbs: "arranged / booked / consulted / used (never assume a clinic visit for home care or equipment)",
    qualityLens: "compassion, patience, safety, respect, clarity for families, and reliability",
    recommendStyle: "families looking for respectful, dependable senior or accessibility support",
    replyLens: "Reply with warmth and strict privacy — never disclose health, mobility, or care plan details.",
  },
  online_professionals_creator_economy: {
    delivery: "remote",
    verbs: "hired / worked with / subscribed to / bought from (never imply a physical office visit)",
    qualityLens: "communication clarity, originality, consistency, practical value, and timely delivery",
    recommendStyle: "clients, creators, or learners looking for this expertise",
    replyLens: "Thank them for collaborating or supporting our work online (never 'visiting our office').",
  },
  sports_fitness_wellness: {
    delivery: "physical",
    verbs: "joined / trained at / booked / attended (use 'online' only if virtual coaching was selected)",
    qualityLens: "coaching clarity, cleanliness, equipment condition, safety, energy, and supportive environment",
    recommendStyle: "people looking to train or stay active in a supportive setting",
    replyLens: "Encourage their fitness journey without commenting on body/weight or revealing membership records.",
  },
};

const SERVICE_DELIVERY_RULES: ReadonlyArray<{ mode: DeliveryMode; pattern: RegExp; customer: string; reply: string }> = [
  {
    mode: "delivery",
    pattern: /\b(home delivery|online order|online shopping|online purchase|delivery|courier|shipping|shipped|doorstep|dispatch|parcel)\b/,
    customer: "This order/item was delivered to the customer — NEVER say they walked into a shop/branch to pick it up unless they explicitly said so.",
    reply: "This order was delivered — thank them for ordering with us (do NOT say 'visiting our store' unless they wrote it).",
  },
  {
    mode: "remote",
    pattern: /\b(online|remote|virtual|zoom|video call|teleconsult|saas|software app|digital download|webinar|e-learning)\b/,
    customer: "This was delivered online/remotely — do NOT say the customer physically visited a shop or office.",
    reply: "This was an online/remote interaction — do NOT thank the customer for 'visiting our store/office'.",
  },
  {
    mode: "on_site",
    pattern: /\b(at home|home visit|home service|on-site|onsite|catering|wedding|reception|engagement|sangeet|haldi|birthday party|corporate event|outdoor shoot|event coverage|installation|moving|packers|field visit|site visit)\b/,
    customer: "The business comes to the customer's venue/home/site — NEVER say the customer went to the business's shop/studio to receive a service they already booked.",
    reply: "Our team delivered this at the customer's venue/home/site — thank them for trusting/booking us (never 'visiting our store').",
  },
  {
    mode: "physical",
    pattern: /\b(in-studio|studio shoot|studio portrait|passport photo|photo studio|dine-in|walk-in|branch visit|in-store|showroom visit|in-clinic)\b/,
    customer: "The customer went to the business's physical location for this service.",
    reply: "The customer visited our physical location — welcoming them back naturally fits when appropriate.",
  },
];

function directionPair(mode: DeliveryMode, reason: "default" | "op_remote" | "op_on_site" | "op_delivery" | "loc_online" | "loc_on_site" | "loc_area" | "loc_event" | "loc_physical" | "loc_physical_booked"): { customer: string; reply: string } {
  switch (reason) {
    case "loc_online":
      return {
        customer: "This was an online/remote service — nobody physically visited a shop, office, or home. Describe working together online/remotely.",
        reply: "This was an online/remote service — thank them for connecting/working with us online (never 'visiting our shop').",
      };
    case "loc_on_site":
      return {
        customer: "The business team came to the customer's home or site to deliver the service — NEVER say the customer visited their shop, studio, or branch.",
        reply: "Our team visited the customer's home or site — thank them for inviting/booking our team (never 'visiting our shop').",
      };
    case "loc_area":
      return {
        customer: "The business serves customers across this area (often on-site or by delivery) — do NOT say the customer walked into a shop or branch.",
        reply: "We serve customers across this area — thank them for choosing/booking our team (do not assume a shop walk-in).",
      };
    case "loc_event":
      return {
        customer: "This service took place at an event/venue — the team delivered it there. Do NOT say the customer went to a permanent shop or branch.",
        reply: "Our team served at their event/venue — thank them for letting us be part of their event (never 'visiting our shop').",
      };
    case "loc_physical_booked":
      return {
        customer: "Only mention visiting the office/branch/studio if the customer's words mention it — for booked, field, or event work, the team delivers at the customer's location or venue.",
        reply: "Do not assume whether the customer walked in or our team delivered on-site — thank them for choosing our team.",
      };
    case "loc_physical":
      return {
        customer: "The customer visited this physical location (or received service there).",
        reply: "The customer visited our physical location — thanking them for visiting is natural.",
      };
    case "op_remote":
      return {
        customer: "This business operates online/remotely — use verbs like 'used', 'ordered', 'worked with', or 'hired' and do NOT assume a physical office/store visit.",
        reply: "We operate online/remotely — thank them for choosing/working with us online (never 'visiting our store').",
      };
    case "op_delivery":
      return {
        customer: "This business ships/delivers orders or supplies — use verbs like 'ordered', 'sourced', or 'received' and do NOT assume a walk-in store visit.",
        reply: "Thank them for ordering/partnering with us (do not assume a walk-in store visit).",
      };
    case "op_on_site":
      return {
        customer: "This business delivers work at the customer's home, venue, or service area — say 'we booked/hired them', 'they came to our place/site', or 'they handled our service'. NEVER say the customer went to their shop unless explicitly stated.",
        reply: "We deliver on-site at customer locations — thank them for booking/trusting our team (never 'visiting our store').",
      };
    default:
      if (mode === "on_site") {
        return {
          customer: "This type of business normally delivers work at the customer's home, venue, or project site — say 'we booked/hired them', 'they came to our venue/place', or 'they handled our project/event'. NEVER say the customer went to their shop for a booked service unless explicitly stated.",
          reply: "Our team typically delivers on-site — thank them for booking/trusting us (never 'visiting our store' unless they mentioned visiting).",
        };
      }
      if (mode === "remote") {
        return {
          customer: "This is typically an online/remote service — use verbs like 'used', 'worked with', or 'hired' and do NOT assume a physical office/store visit.",
          reply: "Thank them for working with or using our team online (never 'visiting our store').",
        };
      }
      if (mode === "delivery") {
        return {
          customer: "This is typically a shipped/delivered order or supply — use verbs like 'ordered', 'sourced', or 'received' without assuming a walk-in visit.",
          reply: "Thank them for ordering or partnering with us (never assume a walk-in store visit).",
        };
      }
      if (mode === "mixed") {
        return {
          customer: "Do NOT assume whether the customer went to a shop/office, ordered delivery, or worked remotely/on-site — use neutral action verbs matching the selected services unless the customer's words or chosen location say so.",
          reply: "Do NOT assume whether the customer visited in person, ordered delivery, or worked with us on-site/remotely — match only what their review actually states.",
        };
      }
      return {
        customer: "Only describe visiting a physical shop/branch if the customer actually visited one; for online orders, bookings, or home visits, describe what they ordered, booked, or received without forcing a shop visit.",
        reply: "Thank them warmly for choosing our business; mention a physical visit only if their review refers to one.",
      };
  }
}

export type SkillInput = {
  businessType: string;
  customBusinessType?: string;
  industryCategory?: string;
  industryLabel?: string;
  /** Business operating structures (e.g. "Online-only business", "Service-area business"). */
  operatingStructures?: string[];
  serviceName: string;
  combinedServices: string;
  experienceLocation?: ExperienceLocation | null;
  experience?: string;
  checklistCount?: number;
};

export type ResolvedReviewSkill = BusinessReviewSkill & {
  effectiveDelivery: DeliveryMode;
  /** Customer-perspective delivery rule (used when writing customer reviews). */
  directionRule: string;
  /** Business-perspective delivery rule (used when writing public owner replies). */
  replyDirectionRule: string;
  specialization: string;
  richnessHint: string;
};

/**
 * Computes the complete writing & reply skill for one specific business interaction:
 * 1) Base business type (28 types) merged with declarative industry category override (50 categories).
 * 2) Explicit customer location type wins for delivery direction.
 * 3) Service-level keywords refine delivery direction cleanly (separating physical, remote, delivery, on-site).
 * 4) Exhaustive operating-structure map refines remaining defaults (never misclassifying Home-based businesses).
 */
export function resolveReviewSkill(p: SkillInput): ResolvedReviewSkill {
  const typeSkill = REVIEW_SKILLS[p.businessType as BusinessTypeId] ?? REVIEW_SKILLS.custom;
  const catOverride = p.industryCategory ? CATEGORY_SKILL_OVERRIDES[p.industryCategory] : undefined;
  const base: BusinessReviewSkill = catOverride ? { ...typeSkill, ...catOverride } : typeSkill;

  const svcText = `${p.serviceName} ${p.combinedServices}`.toLowerCase();
  const loc = p.experienceLocation && !("other" in p.experienceLocation) ? p.experienceLocation : null;
  const locType = loc?.type ?? "";

  const ops = (p.operatingStructures ?? []) as string[];
  const mappedOps = ops.map((s) => OPERATING_STRUCTURE_DELIVERY[s as OperatingStructure]).filter((v): v is DeliveryMode | "neutral" => Boolean(v));
  const opRemote = mappedOps.includes("remote");
  const opOnSite = mappedOps.includes("on_site");
  const opDelivery = mappedOps.includes("delivery");
  const opPhysical = mappedOps.includes("physical");

  let effectiveDelivery: DeliveryMode = base.delivery;
  let pair: { customer: string; reply: string };

  const matchedServiceRule = SERVICE_DELIVERY_RULES.find((r) => r.pattern.test(svcText));

  if (locType === "online") {
    effectiveDelivery = "remote";
    pair = directionPair(effectiveDelivery, "loc_online");
  } else if (locType === "home_service" || locType === "customer_visit") {
    effectiveDelivery = "on_site";
    pair = directionPair(effectiveDelivery, "loc_on_site");
  } else if (locType === "service_area") {
    effectiveDelivery = "on_site";
    pair = directionPair(effectiveDelivery, "loc_area");
  } else if (locType === "event") {
    effectiveDelivery = "on_site";
    pair = directionPair(effectiveDelivery, "loc_event");
  } else if (matchedServiceRule) {
    effectiveDelivery = matchedServiceRule.mode;
    pair = { customer: matchedServiceRule.customer, reply: matchedServiceRule.reply };
  } else if (locType === "branch" || locType === "store" || locType === "office" || locType === "customer_service") {
    if ((base.delivery === "on_site" || opOnSite) && !opPhysical) {
      effectiveDelivery = "on_site";
      pair = directionPair(effectiveDelivery, "loc_physical_booked");
    } else {
      effectiveDelivery = "physical";
      pair = directionPair(effectiveDelivery, "loc_physical");
    }
  } else if (opRemote && !opPhysical) {
    effectiveDelivery = "remote";
    pair = directionPair(effectiveDelivery, "op_remote");
  } else if (opDelivery && !opPhysical && !opOnSite) {
    effectiveDelivery = "delivery";
    pair = directionPair(effectiveDelivery, "op_delivery");
  } else if (opOnSite && !opPhysical) {
    effectiveDelivery = "on_site";
    pair = directionPair(effectiveDelivery, "op_on_site");
  } else {
    pair = directionPair(effectiveDelivery, "default");
  }

  const specialization = [p.customBusinessType?.trim(), p.industryLabel?.trim()].filter(Boolean).join(" — ");

  const noteWords = (p.experience ?? "").trim() ? (p.experience ?? "").trim().split(/\s+/).length : 0;
  const ticks = p.checklistCount ?? 0;
  const richnessHint =
    noteWords >= 12 || (noteWords >= 4 && ticks >= 2)
      ? "Rich customer input: lead with the customer's reason/words, then follow the randomized item blending style (merged, paired, spotlight+merged, or brief individual beats)."
      : noteWords > 0 || ticks >= 2
        ? "Moderate input: start with why they chose this business, then cover the selected items naturally using the randomized item blending style and quality lens (do NOT always give each item its own separate sentence)."
        : "Minimal input: stay 100% factual — start with the need/reason grounded in the selected service category (never invent unmentioned events), then blend or cover the chosen items per the randomized item blending style using the quality lens to hit the exact word range.";

  return {
    ...base,
    effectiveDelivery,
    directionRule: pair.customer,
    replyDirectionRule: pair.reply,
    specialization,
    richnessHint,
  };
}
