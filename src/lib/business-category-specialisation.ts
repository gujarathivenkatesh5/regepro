// Single source of truth for per-business-category specialisation across
// Multi-Session Quotations, Universal Feature Customisation, Multi-Day Projects/Sessions,
// and Assigned Work panels. Covers all 28 BUSINESS_TYPE_IDS, all 50 INDUSTRY_CATEGORIES,
// keyword matching on freeform industry labels, and clean custom fallback.
import { BUSINESS_TYPE_IDS, getBusinessType, type BusinessTypeId } from "./business-types";
import { INDUSTRY_CATEGORIES } from "./industry-directory";
import {
  MULTI_SESSION_BLUEPRINTS,
  nextDraftUid,
  type MultiSessionDraftDay,
  type UniversalMultiSessionBlueprint,
} from "./multi-session-quote";

export type BusinessCategorySpecialisation = {
  businessType: BusinessTypeId;
  categoryId: string;
  label: string;
  icon: string;
  sectorBadge: string;
  summary: string;
  projectNoun: string;
  dayNoun: string;
  sessionNoun: string;
  teamRolePresets: readonly string[];
  multiDayBlueprintPresets: readonly UniversalMultiSessionBlueprint[];
  keyModules: readonly string[];
};

export const UNIVERSAL_MULTI_DAY_PRESETS: readonly UniversalMultiSessionBlueprint[] =
  MULTI_SESSION_BLUEPRINTS;

type BpServiceTuple = readonly [name: string, serviceRole: string, unit: string, qty: number];
type BpSessionTuple = readonly [
  sessionName: string,
  sessionType: string,
  startTime: string,
  endTime: string,
  services: readonly BpServiceTuple[],
];
type BpDayTuple = readonly [dayLabel: string, sessions: readonly BpSessionTuple[]];

function makeBlueprint(
  id: string,
  label: string,
  audience: string,
  defaultTitle: string,
  quickRoles: readonly string[],
  days: readonly BpDayTuple[],
): UniversalMultiSessionBlueprint {
  return {
    id,
    label,
    audience,
    defaultTitle,
    quickRoles,
    days: days.map(([dayLabel, sessions]) => ({
      dayLabel,
      sessions: sessions.map(([sessionName, sessionType, startTime, endTime, services]) => ({
        sessionName,
        sessionType,
        startTime,
        endTime,
        services: services.map(([name, serviceRole, unit, qty]) => ({
          name,
          serviceRole,
          unit,
          qty,
        })),
      })),
    })),
  };
}

const BUSINESS_TYPE_ID_SET = new Set<string>(BUSINESS_TYPE_IDS);

function isBusinessTypeId(val: string): val is BusinessTypeId {
  return BUSINESS_TYPE_ID_SET.has(val);
}

const BASE_TYPE_SPECS: Record<BusinessTypeId, BusinessCategorySpecialisation> = {
  photography_videography: {
    businessType: "photography_videography",
    categoryId: "photography_videography",
    label: "Photography & Videography",
    icon: "📸",
    sectorBadge: "Photography & Studio Ops",
    summary:
      "Coordinate multi-day shoots, ceremony slots, category-wise camera/edit crew, gear kits, and delivery milestones.",
    projectNoun: "Event / Production",
    dayNoun: "Shoot / Event Day",
    sessionNoun: "Shoot / Ceremony Slot",
    teamRolePresets: [
      "Traditional Photo",
      "Traditional Video",
      "Candid Photo",
      "Cinematic Video",
      "Drone / Aerial",
      "Live Streaming",
      "Photo Editing",
      "Video Editing",
      "Album Design",
      "Lighting & Rig",
    ],
    multiDayBlueprintPresets: [
      MULTI_SESSION_BLUEPRINTS.find((b) => b.id === "wedding_photo_video") ?? MULTI_SESSION_BLUEPRINTS[0]!,
      makeBlueprint(
        "spec_prewedding_editorial",
        "2-Day Pre-Wedding & Editorial Shoot",
        "Couples, portrait & fashion studios",
        "2-Day Pre-Wedding & Outdoor Editorial Package",
        ["Candid Photo", "Cinematic Video", "Drone / Aerial", "Lighting & Rig", "Photo Editing"],
        [
          [
            "Day 1 — Sunrise Outdoor & Heritage Location",
            [
              [
                "Morning Heritage Shoot",
                "Outdoor Shoot",
                "06:00",
                "10:30",
                [
                  ["Candid Photo", "Candid Photo", "crew", 1],
                  ["Cinematic Video", "Cinematic Video", "crew", 1],
                  ["Drone / Aerial", "Drone / Aerial", "unit", 1],
                ],
              ],
              [
                "Sunset Golden-Hour Session",
                "Portrait Session",
                "16:30",
                "19:00",
                [
                  ["Candid Photo", "Candid Photo", "crew", 1],
                  ["Lighting & Rig", "Lighting & Rig", "unit", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Studio Looks & Post-Production",
            [
              [
                "Studio Backdrop Session",
                "Studio Shoot",
                "10:00",
                "14:00",
                [
                  ["Candid Photo", "Candid Photo", "crew", 1],
                  ["Photo Editing", "Photo Editing", "package", 1],
                  ["Video Editing", "Video Editing", "reel", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_commercial_campaign",
        "Corporate / Product Campaign Production",
        "Commercial studios & brand shoots",
        "Multi-Day Brand & Product Shoot Quotation",
        ["Candid Photo", "Cinematic Video", "Lighting & Rig", "Photo Editing", "Video Editing"],
        [
          [
            "Day 1 — Set Prep & Product Stills",
            [
              [
                "Studio Product & Lifestyle Shoot",
                "Commercial Shoot",
                "09:30",
                "18:00",
                [
                  ["Product Photography", "Candid Photo", "day", 1],
                  ["Lighting & Rig", "Lighting & Rig", "setup", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Brand Film & Color Grade",
            [
              [
                "Executive Interviews & B-Roll",
                "Video Production",
                "10:00",
                "17:00",
                [
                  ["Cinematic Video", "Cinematic Video", "crew", 1],
                  ["Video Editing", "Video Editing", "deliverable", 1],
                ],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Photo Shoots & Galleries",
      "Multi-Day Schedules",
      "Equipment & Kits",
      "Multi-Session Quotes",
      "Contracts & Call Sheets",
    ],
  },

  healthcare_wellness: {
    businessType: "healthcare_wellness",
    categoryId: "healthcare_wellness",
    label: "Healthcare & Wellness",
    icon: "🏥",
    sectorBadge: "Clinical & Healthcare Care",
    summary:
      "Manage multi-visit care episodes, diagnostic sittings, clinician rosters, therapy rooms, and follow-up schedules.",
    projectNoun: "Care Plan / Episode",
    dayNoun: "Visit / Care Day",
    sessionNoun: "Procedure / Consult",
    teamRolePresets: [
      "Lead Doctor",
      "Surgeon / Specialist",
      "Nursing Care",
      "Diagnostics / Lab",
      "Radiology / Scan",
      "Physiotherapy",
      "Pharmacy / Consumables",
      "Care Coordinator",
    ],
    multiDayBlueprintPresets: [
      MULTI_SESSION_BLUEPRINTS.find((b) => b.id === "clinic_treatment_plan") ??
        makeBlueprint(
          "spec_clinic_care",
          "Multi-Visit Treatment / Care Plan",
          "Clinics, dental & specialty centers",
          "Multi-Visit Clinical Treatment Estimate",
          ["Lead Doctor", "Diagnostics / Lab", "Nursing Care", "Pharmacy / Consumables"],
          [
            [
              "Phase 1 — Consultation & Diagnostics",
              [
                [
                  "Specialist Evaluation & Lab Panel",
                  "Diagnostics",
                  "09:30",
                  "11:00",
                  [
                    ["Lead Doctor Consultation", "Lead Doctor", "visit", 1],
                    ["Diagnostic Lab Workup", "Diagnostics / Lab", "panel", 1],
                  ],
                ],
              ],
            ],
            [
              "Phase 2 — Core Procedure & Recovery",
              [
                [
                  "Scheduled Procedure Sitting",
                  "Procedure",
                  "10:00",
                  "12:00",
                  [
                    ["Clinical Procedure", "Surgeon / Specialist", "sitting", 1],
                    ["Nursing & Sterile Kit", "Nursing Care", "kit", 1],
                  ],
                ],
              ],
            ],
          ],
        ),
      makeBlueprint(
        "spec_dental_smile_plan",
        "Dental / Aesthetic Multi-Sitting Plan",
        "Dental clinics & specialist practices",
        "Multi-Sitting Dental Care Estimate",
        ["Lead Doctor", "Surgeon / Specialist", "Radiology / Scan", "Pharmacy / Consumables"],
        [
          [
            "Visit 1 — 3D Scan & Treatment Planning",
            [
              [
                "OPG / Intraoral Scan & Consult",
                "Assessment",
                "10:00",
                "11:00",
                [
                  ["Dental Assessment", "Lead Doctor", "visit", 1],
                  ["Digital Scan / X-Ray", "Radiology / Scan", "scan", 1],
                ],
              ],
            ],
          ],
          [
            "Visit 2 — Restoration / Implant Sitting",
            [
              [
                "Primary Dental Procedure",
                "Clinical Sitting",
                "11:00",
                "13:00",
                [
                  ["Specialist Procedure", "Surgeon / Specialist", "sitting", 1],
                  ["Lab Crown / Prosthesis", "Diagnostics / Lab", "unit", 1],
                ],
              ],
            ],
          ],
          [
            "Visit 3 — Fitment & Follow-up Check",
            [
              [
                "Final Placement & Bite Review",
                "Follow-up",
                "16:00",
                "16:45",
                [["Follow-up Review", "Lead Doctor", "visit", 1]],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_physio_rehab",
        "Physiotherapy & Rehab Program",
        "Physio, ortho rehab & wellness clinics",
        "Structured Rehab & Physiotherapy Package",
        ["Physiotherapy", "Lead Doctor", "Care Coordinator"],
        [
          [
            "Week 1 — Functional Mobility Assessment",
            [
              [
                "Baseline Physio Evaluation",
                "Assessment",
                "09:00",
                "10:00",
                [["Mobility & Pain Assessment", "Physiotherapy", "session", 1]],
              ],
            ],
          ],
          [
            "Week 2 — Guided Therapy Sittings",
            [
              [
                "Rehab Therapy Sessions (5×)",
                "Therapy",
                "10:00",
                "11:00",
                [["Supervised Physiotherapy", "Physiotherapy", "session", 5]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Appointments",
      "Queue Tokens",
      "Care Schedules",
      "Treatment Estimates",
      "POS & Invoices",
    ],
  },

  food_beverage: {
    businessType: "food_beverage",
    categoryId: "food_beverage",
    label: "Food & Beverage",
    icon: "🍽️",
    sectorBadge: "Restaurant, Cafe & Catering",
    summary:
      "Organize kitchen stations, multi-day banquet & catering runs, live food counters, floor service, and bulk dispatch.",
    projectNoun: "Catering / Event Order",
    dayNoun: "Service / Event Day",
    sessionNoun: "Meal / Counter Slot",
    teamRolePresets: [
      "Hot Kitchen",
      "Tandoor / Grill",
      "Live Counters",
      "Beverages & Bar",
      "Bakery & Desserts",
      "Floor Service",
      "Captain / Steward",
      "Dispatch & Packing",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_wedding_catering",
        "Multi-Day Wedding & Banquet Catering",
        "Caterers, banquet kitchens & hospitality",
        "Multi-Day Event Catering Quotation",
        ["Hot Kitchen", "Live Counters", "Beverages & Bar", "Floor Service", "Captain / Steward"],
        [
          [
            "Day 1 — Mehendi High Tea & Sangeet Dinner",
            [
              [
                "Evening Chaat & Beverage Bar",
                "Live Counters",
                "17:00",
                "20:30",
                [
                  ["Live Chaat & Street Food Counters", "Live Counters", "counter", 3],
                  ["Mocktail & Chai Station", "Beverages & Bar", "station", 1],
                ],
              ],
              [
                "Sangeet Gala Buffet",
                "Dinner Service",
                "20:30",
                "23:30",
                [
                  ["Gala Multi-Cuisine Buffet", "Hot Kitchen", "plates", 250],
                  ["Captain & Service Stewards", "Captain / Steward", "staff", 10],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Main Ceremony Feast & Reception",
            [
              [
                "Traditional Morning Breakfast",
                "Breakfast",
                "07:30",
                "10:00",
                [["Ceremony Breakfast Spread", "Hot Kitchen", "plates", 200]],
              ],
              [
                "Main Wedding Lunch & Reception Dinner",
                "Banquet Meal",
                "12:30",
                "16:00",
                [
                  ["Grand Banquet Course", "Hot Kitchen", "plates", 400],
                  ["Dessert & Mithai Counter", "Bakery & Desserts", "counter", 2],
                  ["Dining Floor Service Crew", "Floor Service", "staff", 14],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_corporate_catering",
        "Corporate Offsite / Conference Meals",
        "Corporate caterers, cafes & cloud kitchens",
        "Multi-Day Corporate Meal Package",
        ["Hot Kitchen", "Beverages & Bar", "Dispatch & Packing", "Floor Service"],
        [
          [
            "Day 1 — Summit Meals & Coffee Breaks",
            [
              [
                "Morning Coffee & Bakery Bar",
                "Refreshments",
                "08:30",
                "10:30",
                [
                  ["Artisan Coffee & Tea Service", "Beverages & Bar", "pax", 120],
                  ["Pastries & Savory Bites", "Bakery & Desserts", "pax", 120],
                ],
              ],
              [
                "Executive Buffet Lunch",
                "Lunch",
                "13:00",
                "14:30",
                [
                  ["Executive Lunch Boxes / Buffet", "Hot Kitchen", "plates", 120],
                  ["Dispatch & Setup Crew", "Dispatch & Packing", "team", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Workshop Lunch & Evening Mixer",
            [
              [
                "Working Lunch & Tapas",
                "Catering",
                "12:30",
                "19:00",
                [
                  ["Day 2 Meal Package", "Hot Kitchen", "plates", 120],
                  ["Floor Service Staff", "Floor Service", "staff", 4],
                ],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Floor & Tables",
      "Kitchen Display (KOT)",
      "Bar Display (BOT)",
      "Recipes & Costing",
      "Catering Quotes",
    ],
  },

  retail_ecommerce: {
    businessType: "retail_ecommerce",
    categoryId: "retail_ecommerce",
    label: "Retail & E-Commerce",
    icon: "🛍️",
    sectorBadge: "Retail, Store & E-Commerce",
    summary:
      "Manage counter billing, bulk corporate orders, seasonal merchandising rollouts, packing batches, and dispatch schedules.",
    projectNoun: "Order / Merch Rollout",
    dayNoun: "Fulfillment Day",
    sessionNoun: "Dispatch / Store Batch",
    teamRolePresets: [
      "Counter / POS",
      "Order Packing",
      "Inventory & Stock",
      "Visual Merchandising",
      "Dispatch & Courier",
      "Customer Support",
      "Store Supervisor",
      "Procurement",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_retail_bulk_hamper",
        "Bulk Corporate / Festive Order Fulfillment",
        "Retail stores, gift shops & online sellers",
        "Bulk Corporate Order & Dispatch Schedule",
        ["Procurement", "Order Packing", "Inventory & Stock", "Dispatch & Courier"],
        [
          [
            "Day 1 — Stock Allocation & Custom Packing",
            [
              [
                "SKU Picking & Branding QC",
                "Fulfillment",
                "09:30",
                "17:30",
                [
                  ["Stock Allocation & Picking", "Inventory & Stock", "batch", 1],
                  ["Gift Box Packing & QC", "Order Packing", "boxes", 200],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Multi-Drop Dispatch & Handover",
            [
              [
                "Courier & Local Delivery Run",
                "Dispatch",
                "09:00",
                "16:00",
                [["Fleet & Courier Dispatch", "Dispatch & Courier", "drop", 5]],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_store_merch_rollout",
        "Seasonal Merchandising & Store Reset",
        "Multi-branch retail & showrooms",
        "Seasonal Display & Stock Rollout",
        ["Visual Merchandising", "Inventory & Stock", "Counter / POS", "Store Supervisor"],
        [
          [
            "Day 1 — Planogram & Display Setup",
            [
              [
                "Floor Display & Signage Update",
                "Merchandising",
                "08:00",
                "14:00",
                [
                  ["Visual Merchandising Setup", "Visual Merchandising", "store", 1],
                  ["POS SKU & Promo Sync", "Counter / POS", "register", 2],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Audit & Launch Readiness",
            [
              [
                "Stock Count & Opening Walk",
                "Audit",
                "09:00",
                "12:00",
                [["Supervisor Floor Sign-off", "Store Supervisor", "audit", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "POS Billing",
      "Products & Barcodes",
      "Stock & Warehouses",
      "Online Orders",
      "Bulk Quotations",
    ],
  },

  business_professional_services: {
    businessType: "business_professional_services",
    categoryId: "business_professional_services",
    label: "Business & Professional Services",
    icon: "🧾",
    sectorBadge: "Consulting & Advisory Ops",
    summary:
      "Structure client engagements, audit phases, CA/tax filings, advisory workshops, and milestone approvals.",
    projectNoun: "Client Engagement",
    dayNoun: "Engagement Phase",
    sessionNoun: "Advisory / Audit Session",
    teamRolePresets: [
      "Lead Consultant",
      "Chartered Accountant",
      "Tax & GST Advisory",
      "Audit & Assurance",
      "Company Secretary",
      "Business Analyst",
      "HR & Payroll Advisory",
      "Client Desk",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_audit_tax_advisory",
        "Multi-Phase Audit & Tax Advisory",
        "CA firms, tax consultants & business advisors",
        "Multi-Phase Statutory Audit & Tax Proposal",
        ["Chartered Accountant", "Audit & Assurance", "Tax & GST Advisory", "Company Secretary"],
        [
          [
            "Phase 1 — Discovery & Ledger Verification",
            [
              [
                "Books & GST Reconciliation",
                "Audit Kickoff",
                "10:00",
                "14:00",
                [
                  ["Financial Ledger Review", "Audit & Assurance", "engagement", 1],
                  ["GST & TDS Reconciliation", "Tax & GST Advisory", "quarter", 4],
                ],
              ],
            ],
          ],
          [
            "Phase 2 — Statutory Filings & Board Review",
            [
              [
                "ROC / Tax Return & Management Brief",
                "Compliance & Advisory",
                "11:00",
                "16:00",
                [
                  ["Annual ROC / Secretarial Filing", "Company Secretary", "filing", 1],
                  ["Partner Advisory Review", "Chartered Accountant", "session", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_strategy_workshop",
        "Client Strategy & Transformation Sprint",
        "Management & business consultants",
        "Multi-Day Advisory & Transformation Plan",
        ["Lead Consultant", "Business Analyst", "Client Desk"],
        [
          [
            "Day 1 — Stakeholder Discovery",
            [
              [
                "Leadership Interviews & Process Audit",
                "Discovery",
                "10:00",
                "17:00",
                [
                  ["Executive Discovery Session", "Lead Consultant", "day", 1],
                  ["Workflow Mapping", "Business Analyst", "day", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Roadmap Presentation",
            [
              [
                "KPI Deck & Implementation Handover",
                "Delivery",
                "10:00",
                "13:30",
                [["Board Strategy Readout", "Lead Consultant", "session", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Projects & Milestones",
      "Quotations & Retainers",
      "Contracts Vault",
      "Invoices",
      "Appointments",
    ],
  },

  education_coaching: {
    businessType: "education_coaching",
    categoryId: "education_coaching",
    label: "Education & Coaching",
    icon: "🧑‍🏫",
    sectorBadge: "Academy, Coaching & Cohorts",
    summary:
      "Schedule multi-day cohorts, lecture & lab batches, faculty assignments, mock exams, and admissions counseling.",
    projectNoun: "Cohort / Course Program",
    dayNoun: "Curriculum Day / Module",
    sessionNoun: "Class / Lab Session",
    teamRolePresets: [
      "Lead Faculty",
      "Lab / Practical",
      "Batch Mentor",
      "Assessment / Exam",
      "Counselor",
      "Curriculum Design",
      "Admissions Desk",
      "Training Coordinator",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_edu_bootcamp",
        "Multi-Day Bootcamp / Corporate Cohort",
        "Coaching institutes, skill labs & corporate trainers",
        "Multi-Day Intensive Training Cohort Proposal",
        ["Lead Faculty", "Lab / Practical", "Batch Mentor", "Assessment / Exam"],
        [
          [
            "Day 1 — Core Concepts & Guided Practice",
            [
              [
                "Morning Foundation Lecture",
                "Lecture",
                "09:30",
                "12:30",
                [["Concept Module Instruction", "Lead Faculty", "session", 1]],
              ],
              [
                "Afternoon Practical Lab",
                "Lab Session",
                "14:00",
                "17:00",
                [
                  ["Hands-on Lab Supervision", "Lab / Practical", "batch", 1],
                  ["1-on-1 Doubt Clearing", "Batch Mentor", "session", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Capstone, Mock Test & Certification",
            [
              [
                "Final Assessment & Feedback",
                "Evaluation",
                "10:00",
                "16:00",
                [
                  ["Practical Assessment & Grading", "Assessment / Exam", "batch", 1],
                  ["Certificate & Career Counseling", "Counselor", "session", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_edu_exam_prep",
        "Exam Prep & Test Series Schedule",
        "Competitive exam coaching & tuitions",
        "Structured Exam Prep & Test Schedule",
        ["Lead Faculty", "Batch Mentor", "Assessment / Exam"],
        [
          [
            "Phase 1 — Revision Marathon",
            [
              [
                "Full-Syllabus Rapid Review",
                "Revision Class",
                "09:00",
                "13:00",
                [["Faculty Revision Workshop", "Lead Faculty", "session", 1]],
              ],
            ],
          ],
          [
            "Phase 2 — Proctored Mock & Analysis",
            [
              [
                "Mock Exam & Paper Discussion",
                "Assessment",
                "09:00",
                "14:00",
                [
                  ["Proctored Test Session", "Assessment / Exam", "batch", 1],
                  ["Scorecard Mentoring", "Batch Mentor", "session", 1],
                ],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Cohorts & Schedules",
      "Appointments",
      "Feature Customisation",
      "Fee Quotations",
      "Staff Attendance",
    ],
  },

  automotive: {
    businessType: "automotive",
    categoryId: "automotive",
    label: "Automotive",
    icon: "🚗",
    sectorBadge: "Auto Workshop & Dealership",
    summary:
      "Track multi-stage vehicle job cards, service bays, mechanical & electrical fixes, dent/paint booths, detailing, and road QC.",
    projectNoun: "Vehicle Job / Build",
    dayNoun: "Workshop Stage Day",
    sessionNoun: "Service Bay Slot",
    teamRolePresets: [
      "Service Advisor",
      "Mechanical Service",
      "Diagnostics & Electrical",
      "Body & Paint",
      "Detailing & Ceramic",
      "Tyres & Alignment",
      "Spare Parts",
      "QC & Road Test",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_auto_dent_paint",
        "Multi-Day Denting, Paint & Mechanical Repair",
        "Multi-brand garages, body shops & dealerships",
        "Multi-Stage Body, Paint & Mechanical Job Estimate",
        ["Service Advisor", "Mechanical Service", "Body & Paint", "Detailing & Ceramic", "QC & Road Test"],
        [
          [
            "Day 1 — Inspection, Teardown & Mechanical",
            [
              [
                "Bay Intake & OBD Diagnostics",
                "Inspection",
                "09:00",
                "12:00",
                [
                  ["360° Vehicle Inspection", "Service Advisor", "job", 1],
                  ["OBD Scan & Mechanical Check", "Diagnostics & Electrical", "job", 1],
                ],
              ],
              [
                "Panel Denting & Priming",
                "Bodywork",
                "13:00",
                "18:00",
                [["Panel Repair & Primer Prep", "Body & Paint", "panel", 3]],
              ],
            ],
          ],
          [
            "Day 2 — Paint Booth, Cure & Detailing",
            [
              [
                "Oven Paint Booth & Clear Coat",
                "Paint Booth",
                "09:00",
                "15:00",
                [["2K Paint & Booth Curing", "Body & Paint", "panel", 3]],
              ],
              [
                "Rubbing, Polish & Road QC",
                "Quality Control",
                "15:30",
                "18:00",
                [
                  ["Exterior Polish & Interior Clean", "Detailing & Ceramic", "vehicle", 1],
                  ["Final Road Test & Sign-off", "QC & Road Test", "check", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_auto_ceramic_detail",
        "Periodic Service & 9H Ceramic Detailing",
        "Detailing studios & service centers",
        "2-Day Mechanical Service & Ceramic Coating Plan",
        ["Mechanical Service", "Detailing & Ceramic", "Tyres & Alignment", "QC & Road Test"],
        [
          [
            "Day 1 — Express Service & Decontamination",
            [
              [
                "Fluids, Filters & Wheel Alignment",
                "Service Bay",
                "09:30",
                "13:30",
                [
                  ["Periodic Maintenance Service", "Mechanical Service", "vehicle", 1],
                  ["3D Wheel Alignment & Balancing", "Tyres & Alignment", "vehicle", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Multi-Stage Correction & Ceramic",
            [
              [
                "Paint Correction & Ceramic Cure",
                "Detailing Bay",
                "10:00",
                "17:30",
                [
                  ["3-Step Paint Correction & Ceramic", "Detailing & Ceramic", "layers", 2],
                  ["UV Inspection & Handover", "QC & Road Test", "check", 1],
                ],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Service Jobs",
      "Multi-Stage Bay Schedule",
      "Spare Parts Inventory",
      "Estimates & Quotes",
      "POS Billing",
    ],
  },

  jewelry_accessories: {
    businessType: "jewelry_accessories",
    categoryId: "jewelry_accessories",
    label: "Jewelry & Accessories",
    icon: "💍",
    sectorBadge: "Jewellery, Gold & Custom Design",
    summary:
      "Manage bespoke bridal commissions, CAD & goldsmith stages, stone setting, polishing, hallmarking, and valuations.",
    projectNoun: "Custom Order / Commission",
    dayNoun: "Craft Stage",
    sessionNoun: "Workshop / Showroom Slot",
    teamRolePresets: [
      "Jewellery Designer",
      "Master Goldsmith",
      "Stone Setter",
      "Polishing & Finishing",
      "Appraiser / Testing",
      "Bridal Consultation",
      "Showroom Sales",
      "Security & Vault",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_bridal_jewellery",
        "Bespoke Bridal Jewellery Commission",
        "Gold, diamond & custom jewellery ateliers",
        "Custom Bridal Jewellery Making & Delivery Schedule",
        ["Jewellery Designer", "Master Goldsmith", "Stone Setter", "Polishing & Finishing", "Appraiser / Testing"],
        [
          [
            "Stage 1 — CAD Design & Alloy Casting",
            [
              [
                "Bridal Sketch Approval & Wax Mold",
                "Design",
                "11:00",
                "15:00",
                [
                  ["3D CAD & Wax Prototype", "Jewellery Designer", "design", 1],
                  ["Karat Gold Casting", "Master Goldsmith", "piece", 1],
                ],
              ],
            ],
          ],
          [
            "Stage 2 — Stone Setting, Polish & Hallmark",
            [
              [
                "Diamond / Gem Setting & BIS Hallmark",
                "Workshop",
                "10:30",
                "18:00",
                [
                  ["Precision Gem Setting", "Stone Setter", "piece", 1],
                  ["Rhodium Polish & Hallmark Assay", "Polishing & Finishing", "piece", 1],
                  ["Final Weight & Purity Certificate", "Appraiser / Testing", "cert", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_gold_exchange_remake",
        "Old Gold Testing, Exchange & Remake",
        "Showrooms & jewellery repair desks",
        "Gold Testing & Custom Remake Schedule",
        ["Appraiser / Testing", "Master Goldsmith", "Showroom Sales"],
        [
          [
            "Stage 1 — Karatometer Testing & Valuation",
            [
              [
                "Purity Assay & Melting Estimate",
                "Appraisal Desk",
                "11:00",
                "12:30",
                [["XRF Purity Testing", "Appraiser / Testing", "batch", 1]],
              ],
            ],
          ],
          [
            "Stage 2 — Custom Remake & Handover",
            [
              [
                "Artisan Crafting & Delivery",
                "Showroom",
                "16:00",
                "18:00",
                [["Custom Remake Craftsmanship", "Master Goldsmith", "piece", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Custom Commissions",
      "Product Catalog",
      "Quotations & Estimates",
      "POS Billing",
      "Contracts & Certificates",
    ],
  },

  real_estate_construction: {
    businessType: "real_estate_construction",
    categoryId: "real_estate_construction",
    label: "Real Estate & Construction",
    icon: "🏠",
    sectorBadge: "Construction & Site Execution",
    summary:
      "Execute phased civil, MEP, interior, finishing, and site inspection schedules with trade-wise crew and BOQ estimates.",
    projectNoun: "Site Phase Plan",
    dayNoun: "Execution Phase",
    sessionNoun: "Work Package / Inspection",
    teamRolePresets: [
      "Project Manager",
      "Civil / Structural",
      "MEP / HVAC",
      "Electrical Team",
      "Plumbing & Sanitary",
      "Carpentry & Joinery",
      "Interior Design",
      "Safety & Quality QC",
    ],
    multiDayBlueprintPresets: [
      MULTI_SESSION_BLUEPRINTS.find((b) => b.id === "construction_interior") ??
        makeBlueprint(
          "spec_turnkey_interior",
          "Phased Interior & Construction Estimate",
          "Contractors, builders & interior firms",
          "Multi-Phase Site Execution Quotation",
          ["Civil / Structural", "Electrical Team", "Plumbing & Sanitary", "Carpentry & Joinery"],
          [
            [
              "Phase 1 — Civil, Electrical & Plumbing",
              [
                [
                  "First-Fix Rough-In",
                  "Site Phase",
                  "09:00",
                  "18:00",
                  [
                    ["Civil & Masonry Package", "Civil / Structural", "phase", 1],
                    ["Electrical Conduiting", "Electrical Team", "phase", 1],
                  ],
                ],
              ],
            ],
            [
              "Phase 2 — Carpentry & Finishing",
              [
                [
                  "Modular Install & Final Handover",
                  "Finishing",
                  "09:00",
                  "18:00",
                  [["Modular Joinery & Woodwork", "Carpentry & Joinery", "phase", 1]],
                ],
              ],
            ],
          ],
        ),
      makeBlueprint(
        "spec_civil_structure_build",
        "Multi-Phase Building Construction Milestones",
        "Civil contractors & residential builders",
        "Turnkey Residential Construction Phase Plan",
        ["Project Manager", "Civil / Structural", "MEP / HVAC", "Safety & Quality QC"],
        [
          [
            "Phase 1 — Excavation, Plinth & RCC Structure",
            [
              [
                "Foundation & Column Casting",
                "Structural",
                "08:00",
                "18:00",
                [
                  ["Excavation & RCC Foundation", "Civil / Structural", "phase", 1],
                  ["Structural Safety Audit", "Safety & Quality QC", "inspection", 1],
                ],
              ],
            ],
          ],
          [
            "Phase 2 — Brickwork, Plaster & Waterproofing",
            [
              [
                "Masonry & MEP Concealed Lines",
                "Superstructure",
                "08:00",
                "18:00",
                [
                  ["Masonry & Plastering", "Civil / Structural", "phase", 1],
                  ["Plumbing & HVAC Ducting", "MEP / HVAC", "phase", 1],
                ],
              ],
            ],
          ],
          [
            "Phase 3 — Flooring, Paint & Handover Snag Check",
            [
              [
                "Final Finishes & Snag Clearance",
                "Handover",
                "09:00",
                "17:00",
                [["Final Quality Snag Inspection", "Safety & Quality QC", "inspection", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Projects & Site Phases",
      "BOQ Quotations",
      "Contracts & Drawings",
      "Inventory & Suppliers",
      "Assigned Work",
    ],
  },

  beauty_personal_care: {
    businessType: "beauty_personal_care",
    categoryId: "beauty_personal_care",
    label: "Beauty & Personal Care",
    icon: "💄",
    sectorBadge: "Salon, Bridal & Beauty",
    summary:
      "Coordinate multi-look bridal bookings, salon chairs, skin/spa rituals, mehendi & hair artists, and family makeovers.",
    projectNoun: "Bridal / Beauty Package",
    dayNoun: "Event / Salon Day",
    sessionNoun: "Makeover / Treatment Slot",
    teamRolePresets: [
      "Bridal Makeup",
      "Hair Styling",
      "Outfit Draping",
      "Mehendi Artist",
      "Skin & Facial Care",
      "Spa Therapist",
      "Nail Art",
      "Touch-up Assistant",
    ],
    multiDayBlueprintPresets: [
      MULTI_SESSION_BLUEPRINTS.find((b) => b.id === "beauty_bridal_course") ??
        makeBlueprint(
          "spec_bridal_makeover",
          "Multi-Session Bridal & Family Makeup Plan",
          "Salons & bridal makeup artists",
          "Custom Bridal & Family Makeup Plan",
          ["Bridal Makeup", "Hair Styling", "Outfit Draping", "Mehendi Artist"],
          [
            [
              "Day 1 — Trial & Pre-Bridal Skin Prep",
              [
                [
                  "Look Trial & Hydra Facial",
                  "Pre-Bridal",
                  "11:00",
                  "14:00",
                  [["Pre-Bridal Skin Ritual", "Skin & Facial Care", "session", 1]],
                ],
              ],
            ],
            [
              "Day 2 — Muhurtham & Reception Looks",
              [
                [
                  "Morning Muhurtham Bridal Ready",
                  "Bridal Service",
                  "05:30",
                  "08:30",
                  [
                    ["HD / Airbrush Bridal Makeup", "Bridal Makeup", "look", 1],
                    ["Floral Hair Styling", "Hair Styling", "session", 1],
                    ["Saree & Jewellery Draping", "Outfit Draping", "session", 1],
                  ],
                ],
              ],
            ],
          ],
        ),
      makeBlueprint(
        "spec_salon_prebridal_ritual",
        "Pre-Bridal Glow, Spa & Nail Ritual Course",
        "Salons, spas & skin clinics",
        "Multi-Day Pre-Bridal Spa & Nail Package",
        ["Skin & Facial Care", "Spa Therapist", "Nail Art", "Hair Styling"],
        [
          [
            "Day 1 — Skin Radiance & Body Spa",
            [
              [
                "Aroma Body Polish & Facial",
                "Spa Ritual",
                "11:00",
                "14:00",
                [
                  ["Signature Glow Facial", "Skin & Facial Care", "session", 1],
                  ["Full Body Relaxation Spa", "Spa Therapist", "session", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Gel Nails & Hair Spa Finish",
            [
              [
                "Bridal Nail Extensions & Hair Keratin",
                "Finishing",
                "12:00",
                "15:30",
                [
                  ["Bridal Nail Art Extensions", "Nail Art", "set", 1],
                  ["Nourishing Hair Spa", "Hair Styling", "session", 1],
                ],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Appointments",
      "Bridal Multi-Look Quotes",
      "Service Packages",
      "POS Billing",
      "Staff Commissions",
    ],
  },

  events_entertainment: {
    businessType: "events_entertainment",
    categoryId: "events_entertainment",
    label: "Events & Entertainment",
    icon: "🎉",
    sectorBadge: "Events, Decor & Production",
    summary:
      "Orchestrate multi-day event production across stage decor, sound & lights, live artists, hospitality, and catering.",
    projectNoun: "Event Production",
    dayNoun: "Event Day",
    sessionNoun: "Ceremony / Stage Slot",
    teamRolePresets: [
      "Event Director",
      "Decor & Stage",
      "Floral & Fabrication",
      "Sound & Acoustics",
      "Lighting & Rigging",
      "DJ / Anchor / Artist",
      "Hospitality & RSVP",
      "AV & Coverage",
    ],
    multiDayBlueprintPresets: [
      MULTI_SESSION_BLUEPRINTS.find((b) => b.id === "events_catering") ??
        makeBlueprint(
          "spec_events_prod",
          "Multi-Day Event, Decor & AV Production",
          "Event planners, venues & AV production",
          "Multi-Day Event Production Estimate",
          ["Event Director", "Decor & Stage", "Sound & Acoustics", "Lighting & Rigging"],
          [
            [
              "Day 1 — Rigging & Welcome Event",
              [
                [
                  "Stage Build & Welcome Evening",
                  "Production",
                  "14:00",
                  "22:00",
                  [
                    ["Custom Stage & Floral Decor", "Decor & Stage", "setup", 1],
                    ["Sound & Lighting Rig", "Sound & Acoustics", "rig", 1],
                  ],
                ],
              ],
            ],
            [
              "Day 2 — Main Ceremony & Gala",
              [
                [
                  "Main Show & Hospitality Ops",
                  "Main Event",
                  "10:00",
                  "23:00",
                  [
                    ["Event Floor Coordination", "Event Director", "coordinator", 2],
                    ["Guest Hospitality Desk", "Hospitality & RSVP", "staff", 6],
                  ],
                ],
              ],
            ],
          ],
        ),
      makeBlueprint(
        "spec_corporate_summit",
        "Corporate Conference & Exhibition Setup",
        "Corporate event agencies & convention halls",
        "2-Day Summit & Exhibition Production Plan",
        ["Event Director", "Decor & Stage", "Lighting & Rigging", "Sound & Acoustics", "Hospitality & RSVP"],
        [
          [
            "Day 1 — Booth Fabrication & AV Tech Run",
            [
              [
                "LED Wall, Truss & Mic Check",
                "Setup & Rehearsal",
                "09:00",
                "19:00",
                [
                  ["Exhibition Stalls & Branding", "Decor & Stage", "zone", 1],
                  ["Truss, LED & Line-Array Audio", "Lighting & Rigging", "rig", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Keynote Summit & Awards Night",
            [
              [
                "Full-Day Conference & Gala",
                "Live Show",
                "08:30",
                "22:30",
                [
                  ["Show Calling & Stage Direction", "Event Director", "day", 1],
                  ["Emcee & Live Entertainment", "DJ / Anchor / Artist", "slot", 1],
                ],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Multi-Day Planner",
      "Event Quotations",
      "Equipment & Rigging",
      "Staff & Crew Shifts",
      "Contracts Vault",
    ],
  },

  manufacturing_industrial: {
    businessType: "manufacturing_industrial",
    categoryId: "manufacturing_industrial",
    label: "Manufacturing & Industrial",
    icon: "🏭",
    sectorBadge: "Manufacturing & Plant Ops",
    summary:
      "Schedule production batches, OEM fabrication runs, QA lab inspections, machine overhauls, and plant dispatches.",
    projectNoun: "Production Order / Batch",
    dayNoun: "Production Stage",
    sessionNoun: "Shift / Line Run",
    teamRolePresets: [
      "Production Lead",
      "Machine Operator",
      "Tooling & Setup",
      "Quality Inspector",
      "Maintenance Engineer",
      "Safety Officer",
      "Warehouse & Stores",
      "Dispatch & Logistics",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_mfg_oem_batch",
        "Custom OEM Fabrication & QA Run",
        "Factories, workshops & contract manufacturers",
        "Multi-Stage Fabrication & QC Batch Estimate",
        ["Production Lead", "Machine Operator", "Quality Inspector", "Dispatch & Logistics"],
        [
          [
            "Stage 1 — Material Prep & Machining",
            [
              [
                "Raw Material Issue & CNC Run",
                "Production Run",
                "08:00",
                "18:00",
                [
                  ["Die Setup & CNC Machining", "Machine Operator", "batch", 1],
                  ["In-Process Tolerance Check", "Quality Inspector", "audit", 1],
                ],
              ],
            ],
          ],
          [
            "Stage 2 — Assembly, Final QC & Dispatch",
            [
              [
                "Sub-Assembly & Pallet Dispatch",
                "QA & Dispatch",
                "08:00",
                "17:00",
                [
                  ["Final Batch Quality Sign-off", "Quality Inspector", "lot", 1],
                  ["Industrial Crate & Dispatch", "Dispatch & Logistics", "shipment", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_mfg_plant_turnaround",
        "Scheduled Plant Maintenance Turnaround",
        "Industrial plants & engineering maintenance",
        "2-Day Machine Overhaul & Calibration Plan",
        ["Maintenance Engineer", "Safety Officer", "Tooling & Setup", "Quality Inspector"],
        [
          [
            "Day 1 — Lockout & Mechanical Overhaul",
            [
              [
                "Safety LOTO & Bearing Replacement",
                "Maintenance",
                "08:00",
                "17:00",
                [
                  ["LOTO Safety Clearance", "Safety Officer", "permit", 1],
                  ["Line Preventive Overhaul", "Maintenance Engineer", "line", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Calibration & Trial Run",
            [
              [
                "Sensor Calibration & Test Batch",
                "Restart",
                "09:00",
                "15:00",
                [["Test Run & Output Verification", "Production Lead", "shift", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Production Projects",
      "Inventory & Warehouses",
      "Purchase Orders",
      "B2B Quotations",
      "Equipment & Maintenance",
    ],
  },

  travel_tourism: {
    businessType: "travel_tourism",
    categoryId: "travel_tourism",
    label: "Travel & Tourism",
    icon: "🧳",
    sectorBadge: "Travel, Tours & Hospitality",
    summary:
      "Plan multi-day itineraries, room & fleet allocations, tour guides, airport transfers, and guest hospitality experiences.",
    projectNoun: "Itinerary / Group Tour",
    dayNoun: "Itinerary Day",
    sessionNoun: "Excursion / Transfer",
    teamRolePresets: [
      "Tour Manager",
      "Local Guide",
      "Fleet / Driver",
      "Front Office",
      "Housekeeping",
      "Ticketing & Visa",
      "Concierge",
      "Hospitality / F&B",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_travel_3day_tour",
        "3-Day Guided Destination Tour Package",
        "Tour operators, resorts & DMCs",
        "3-Day Guided Tour & Stay Itinerary",
        ["Tour Manager", "Local Guide", "Fleet / Driver", "Front Office", "Hospitality / F&B"],
        [
          [
            "Day 1 — Arrival, Check-in & Sunset Tour",
            [
              [
                "Airport Pickup & Hotel Check-in",
                "Transfer",
                "10:00",
                "13:00",
                [
                  ["Private AC Tempo / SUV Transfer", "Fleet / Driver", "vehicle", 1],
                  ["Welcome Check-in & Rooms", "Front Office", "rooms", 4],
                ],
              ],
              [
                "Heritage Walk & Welcome Dinner",
                "Excursion",
                "16:00",
                "21:00",
                [["Guided City Heritage Tour", "Local Guide", "group", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Full-Day Scenic Excursion",
            [
              [
                "Day Sightseeing & Cultural Evening",
                "Full-Day Tour",
                "08:30",
                "19:30",
                [
                  ["Full-Day Tour Escort", "Tour Manager", "day", 1],
                  ["Local Sightseeing Transport", "Fleet / Driver", "day", 1],
                ],
              ],
            ],
          ],
          [
            "Day 3 — Checkout & Departure Transfer",
            [
              [
                "Breakfast & Airport Drop",
                "Departure",
                "08:00",
                "12:00",
                [["Departure Transfer", "Fleet / Driver", "trip", 1]],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_resort_offsite",
        "Corporate Resort Offsite & Retreat",
        "Hotels, resorts & corporate travel desks",
        "2-Day Resort Offsite & Conference Estimate",
        ["Front Office", "Housekeeping", "Hospitality / F&B", "Tour Manager"],
        [
          [
            "Day 1 — Stay Check-in & Team Outing",
            [
              [
                "Resort Check-in & Team Activity",
                "Hospitality",
                "12:00",
                "20:00",
                [
                  ["Deluxe Room Block", "Front Office", "rooms", 15],
                  ["All-Meals & Gala Dinner", "Hospitality / F&B", "pax", 30],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Breakfast & Checkout",
            [
              [
                "Conference Hall & Checkout",
                "Conference",
                "09:00",
                "14:00",
                [["Room Turnover & Concierge", "Housekeeping", "rooms", 15]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Rooms & Stays",
      "Housekeeping",
      "Multi-Day Itineraries",
      "Tour Quotations",
      "Bookings",
    ],
  },

  finance_banking: {
    businessType: "finance_banking",
    categoryId: "finance_banking",
    label: "Finance & Banking",
    icon: "🏦",
    sectorBadge: "Finance, Loans & Wealth",
    summary:
      "Coordinate multi-stage loan underwriting, KYC/valuation checks, wealth portfolio reviews, tax advisory, and client servicing.",
    projectNoun: "Advisory / Loan File",
    dayNoun: "Processing Stage",
    sessionNoun: "Review / Filing Slot",
    teamRolePresets: [
      "Relationship Manager",
      "Financial Advisor",
      "Loan Officer",
      "CA / Tax Specialist",
      "Credit & Valuation",
      "Compliance & KYC",
      "Insurance Desk",
      "Field Verification",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_loan_underwriting",
        "Loan Appraisal, Valuation & Disbursement",
        "Loan DSAs, NBFCs & credit advisory",
        "Multi-Stage Loan Processing & Appraisal Plan",
        ["Loan Officer", "Compliance & KYC", "Credit & Valuation", "Field Verification"],
        [
          [
            "Stage 1 — KYC Intake & Field Check",
            [
              [
                "Document Collection & Credit Pull",
                "Intake",
                "10:00",
                "13:00",
                [
                  ["KYC & Income Verification", "Compliance & KYC", "file", 1],
                  ["Residence / Office Visit", "Field Verification", "visit", 1],
                ],
              ],
            ],
          ],
          [
            "Stage 2 — Valuation & Sanction",
            [
              [
                "Technical Appraisal & Disbursal",
                "Underwriting",
                "11:00",
                "16:00",
                [
                  ["Collateral Valuation Report", "Credit & Valuation", "report", 1],
                  ["Sanction Letter & Closing", "Loan Officer", "file", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_wealth_review",
        "Annual Wealth, Insurance & Tax Plan",
        "Wealth managers & financial planners",
        "Comprehensive Portfolio & Protection Review",
        ["Financial Advisor", "Insurance Desk", "CA / Tax Specialist"],
        [
          [
            "Session 1 — Portfolio & Risk Audit",
            [
              [
                "Asset Allocation & Cover Gap Check",
                "Audit",
                "11:00",
                "12:30",
                [["Portfolio & Goal Audit", "Financial Advisor", "session", 1]],
              ],
            ],
          ],
          [
            "Session 2 — Rebalancing & Tax Strategy",
            [
              [
                "SIP, Insurance & Tax Roadmap",
                "Advisory",
                "15:00",
                "16:30",
                [["Tax & Wealth Execution Plan", "CA / Tax Specialist", "plan", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Client Appointments",
      "Documents & KYC Vault",
      "Service Quotes",
      "CRM Pipeline",
      "Assigned Work",
    ],
  },

  technology_communication: {
    businessType: "technology_communication",
    categoryId: "technology_communication",
    label: "Technology & Communication",
    icon: "💻",
    sectorBadge: "IT, Software & Tech Delivery",
    summary:
      "Manage sprint phases, software builds, network rollouts, QA windows, UAT sign-offs, and client onboarding.",
    projectNoun: "Sprint / Tech Rollout",
    dayNoun: "Delivery Phase",
    sessionNoun: "Deployment / Review Slot",
    teamRolePresets: [
      "Solution Architect",
      "Frontend / Web Dev",
      "Backend / API Dev",
      "UI/UX Designer",
      "QA & Automation",
      "DevOps / Cloud",
      "Network / IT Support",
      "Project Manager",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_tech_software_build",
        "Software Build, QA & UAT Release Plan",
        "Software agencies, SaaS & product teams",
        "Phased Software Development & Go-Live Proposal",
        ["Solution Architect", "UI/UX Designer", "Frontend / Web Dev", "Backend / API Dev", "QA & Automation"],
        [
          [
            "Phase 1 — Architecture & UI/UX Blueprint",
            [
              [
                "Discovery, Schema & Wireframes",
                "Design Sprint",
                "10:00",
                "17:00",
                [
                  ["System Architecture & API Spec", "Solution Architect", "sprint", 1],
                  ["Interactive Figma Prototype", "UI/UX Designer", "sprint", 1],
                ],
              ],
            ],
          ],
          [
            "Phase 2 — Core Engineering & Automated QA",
            [
              [
                "Feature Build & Regression Suite",
                "Engineering",
                "09:30",
                "18:30",
                [
                  ["Web & API Implementation", "Backend / API Dev", "sprint", 2],
                  ["End-to-End QA Testing", "QA & Automation", "cycle", 1],
                ],
              ],
            ],
          ],
          [
            "Phase 3 — UAT Sign-off & Production Cutover",
            [
              [
                "Cloud Deployment & Handover",
                "Release",
                "10:00",
                "16:00",
                [["Production Cutover & Monitoring", "DevOps / Cloud", "release", 1]],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_tech_network_rollout",
        "Office IT, Network & Endpoint Rollout",
        "IT MSPs & infrastructure integrators",
        "Multi-Day Office IT & Network Deployment Plan",
        ["Network / IT Support", "DevOps / Cloud", "Project Manager"],
        [
          [
            "Day 1 — Site Survey, Cabling & Rack Setup",
            [
              [
                "Firewall, Switch & Wi-Fi AP Install",
                "Infrastructure",
                "09:00",
                "18:00",
                [["Structured Network & Rack Setup", "Network / IT Support", "site", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Workstation Provisioning & Sign-off",
            [
              [
                "Endpoint Security & Speed Validation",
                "Testing & Handover",
                "10:00",
                "16:00",
                [["Workstation Onboarding & SLA Handover", "Project Manager", "batch", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Projects & Sprints",
      "Tech Quotations",
      "Contracts & SLAs",
      "Service Jobs",
      "Team Assignments",
    ],
  },

  media_printing_advertising: {
    businessType: "media_printing_advertising",
    categoryId: "media_printing_advertising",
    label: "Media, Printing & Advertising",
    icon: "📡",
    sectorBadge: "Media, Print & Campaigns",
    summary:
      "Run multi-channel ad campaigns, creative production sprints, print proofing gates, and client approvals.",
    projectNoun: "Campaign / Print Run",
    dayNoun: "Campaign Phase",
    sessionNoun: "Production / Review Slot",
    teamRolePresets: [
      "Creative Director",
      "Graphic Designer",
      "Copywriter / Content",
      "Performance Ads",
      "SEO & Social Media",
      "Motion / Video Edit",
      "Print & Pre-Press",
      "Account Servicing",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_media_campaign_launch",
        "Brand Launch & Multi-Channel Ad Campaign",
        "Creative agencies & digital marketing teams",
        "Multi-Phase Brand & Performance Campaign Plan",
        ["Creative Director", "Graphic Designer", "Copywriter / Content", "Performance Ads", "SEO & Social Media"],
        [
          [
            "Phase 1 — Brand Messaging & Creative Kit",
            [
              [
                "Ad Creatives, Landing Copy & Reels",
                "Creative Sprint",
                "10:00",
                "17:30",
                [
                  ["Campaign Visuals & Ad Formats", "Graphic Designer", "pack", 1],
                  ["Ad Copy & Scriptwriting", "Copywriter / Content", "pack", 1],
                ],
              ],
            ],
          ],
          [
            "Phase 2 — Media Launch & Optimization",
            [
              [
                "Meta/Google Ads & Local SEO Rollout",
                "Go-Live",
                "10:00",
                "16:00",
                [
                  ["Paid Ad Setup & Pixel Tracking", "Performance Ads", "campaign", 1],
                  ["Social Calendar & SEO Sync", "SEO & Social Media", "month", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_print_signage_rollout",
        "Commercial Print & Signage Production",
        "Printing presses, signage & branding shops",
        "Print Proofing & Site Installation Schedule",
        ["Print & Pre-Press", "Graphic Designer", "Account Servicing"],
        [
          [
            "Day 1 — Pre-Press Proofing & Color Check",
            [
              [
                "Print Proof Sign-off",
                "Proofing",
                "10:00",
                "14:00",
                [["Pre-Press Proof & Bleed Check", "Print & Pre-Press", "job", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Bulk Print Run & Signage Install",
            [
              [
                "Offset / Flex Print & Mounting",
                "Production & Install",
                "09:00",
                "18:00",
                [["Bulk Print & On-Site Mounting", "Print & Pre-Press", "batch", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Campaign Projects",
      "Media Quotations",
      "Content Studio",
      "Landing Pages",
      "Client Approvals",
    ],
  },

  building_materials_hardware: {
    businessType: "building_materials_hardware",
    categoryId: "building_materials_hardware",
    label: "Building Materials & Hardware",
    icon: "🧱",
    sectorBadge: "Materials, Hardware & Supply",
    summary:
      "Coordinate phased bulk material dispatches, contractor BOQ estimates, yard loading, and site delivery slots.",
    projectNoun: "Supply Schedule / BOQ",
    dayNoun: "Dispatch Phase",
    sessionNoun: "Delivery / Unload Slot",
    teamRolePresets: [
      "Trade Sales Lead",
      "Technical Estimator",
      "Warehouse & Yard",
      "Loading & Forklift",
      "Fleet Delivery",
      "Quality & Batch Check",
      "Counter Billing",
      "Credit Desk",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_materials_phased_supply",
        "Phased Site Material Supply Schedule",
        "Cement, steel, tiles & hardware dealers",
        "Multi-Phase Site Material Supply Quotation",
        ["Trade Sales Lead", "Warehouse & Yard", "Loading & Forklift", "Fleet Delivery"],
        [
          [
            "Phase 1 — Foundation Cement, Steel & Aggregates",
            [
              [
                "Morning Heavy Fleet Dispatch",
                "Bulk Dispatch",
                "07:00",
                "12:00",
                [
                  ["TMT Steel & Cement Lot", "Warehouse & Yard", "lot", 1],
                  ["Tipper / Flatbed Site Delivery", "Fleet Delivery", "trips", 2],
                ],
              ],
            ],
          ],
          [
            "Phase 2 — Plumbing, Electrical & Finishing Lot",
            [
              [
                "Tiles, Pipes & Hardware Batch",
                "Site Supply",
                "09:00",
                "15:00",
                [
                  ["Tiles, Adhesives & Fittings", "Trade Sales Lead", "batch", 1],
                  ["Forklift Loading & Unload", "Loading & Forklift", "trip", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_hardware_boq",
        "Contractor Hardware & Fittings Order",
        "Hardware stores & sanitary showrooms",
        "Scheduled Hardware & Fixtures Delivery Plan",
        ["Technical Estimator", "Quality & Batch Check", "Fleet Delivery"],
        [
          [
            "Day 1 — BOQ Picking & Batch Match",
            [
              [
                "Shade & Batch Verification",
                "QC & Picking",
                "10:00",
                "15:00",
                [["Tile / Fixture Batch Check", "Quality & Batch Check", "order", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Site Handover & Challan",
            [
              [
                "On-Site Delivery Sign-off",
                "Delivery",
                "09:00",
                "13:00",
                [["Site Unload & Delivery Challan", "Fleet Delivery", "trip", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Stock & Warehouses",
      "Bulk BOQ Quotes",
      "Purchase Orders",
      "Suppliers",
      "POS & Invoices",
    ],
  },

  publishing_stationery: {
    businessType: "publishing_stationery",
    categoryId: "publishing_stationery",
    label: "Publishing & Stationery",
    icon: "📚",
    sectorBadge: "Publishing, Print & Stationery",
    summary:
      "Track editorial cycles, layout & typesetting, proofing gates, print binding runs, and institutional stationery supply.",
    projectNoun: "Publication / Supply Batch",
    dayNoun: "Editorial / Print Stage",
    sessionNoun: "Proofing / Run Slot",
    teamRolePresets: [
      "Managing Editor",
      "Proofreader",
      "Book Layout Designer",
      "Print Production",
      "Binding & Finishing",
      "Institutional Sales",
      "Store Counter",
      "Distribution",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_book_production",
        "Book Editorial, Layout & Print Run",
        "Publishers, print houses & authors",
        "End-to-End Book Publishing & Print Quotation",
        ["Managing Editor", "Proofreader", "Book Layout Designer", "Print Production", "Binding & Finishing"],
        [
          [
            "Stage 1 — Copyediting & Typesetting",
            [
              [
                "Manuscript Polish & Interior Layout",
                "Editorial",
                "10:00",
                "17:00",
                [
                  ["Line Editing & Proofread", "Proofreader", "manuscript", 1],
                  ["Cover & Page Typesetting", "Book Layout Designer", "book", 1],
                ],
              ],
            ],
          ],
          [
            "Stage 2 — Dummy Proof, Print & Binding",
            [
              [
                "Offset Print & Hardcover/Paperback Bind",
                "Print Run",
                "09:00",
                "18:00",
                [
                  ["Digital Dummy Approval", "Managing Editor", "proof", 1],
                  ["Print & Perfect Binding Run", "Binding & Finishing", "copies", 500],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_school_stationery_supply",
        "School / Office Stationery Term Supply",
        "Stationery wholesalers & bookstores",
        "Bulk Institutional Stationery Supply Schedule",
        ["Institutional Sales", "Store Counter", "Distribution"],
        [
          [
            "Phase 1 — Kit Assembly & Custom Branding",
            [
              [
                "Notebook & Kit Packing",
                "Packing",
                "09:30",
                "17:00",
                [["Student / Office Stationery Kits", "Store Counter", "kits", 250]],
              ],
            ],
          ],
          [
            "Phase 2 — Campus / Office Delivery",
            [
              [
                "Scheduled Drop & Inventory Sign-off",
                "Dispatch",
                "09:00",
                "13:00",
                [["Institutional Delivery Run", "Distribution", "batch", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Editorial Projects",
      "Print Quotations",
      "Inventory & Stock",
      "POS Billing",
      "Workflows",
    ],
  },

  fashion_lifestyle: {
    businessType: "fashion_lifestyle",
    categoryId: "fashion_lifestyle",
    label: "Fashion & Lifestyle",
    icon: "👗",
    sectorBadge: "Boutique, Tailoring & Fashion",
    summary:
      "Schedule custom bridal & couture tailoring stages, embroidery, client fittings, styling sessions, and final alterations.",
    projectNoun: "Custom Garment / Collection",
    dayNoun: "Fitting / Craft Stage",
    sessionNoun: "Fitting / Atelier Slot",
    teamRolePresets: [
      "Fashion Designer",
      "Cutting Master",
      "Master Tailor",
      "Embroidery Artist",
      "Personal Stylist",
      "Alteration Specialist",
      "Showroom Associate",
      "QC & Packaging",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_couture_bridal_order",
        "Custom Bridal Couture & Trousseau Order",
        "Boutiques, designers & bespoke tailors",
        "Multi-Fitting Bridal Couture Schedule",
        ["Fashion Designer", "Cutting Master", "Embroidery Artist", "Master Tailor", "Alteration Specialist"],
        [
          [
            "Stage 1 — Styling Consult & Measurements",
            [
              [
                "Fabric Selection & Sketch Sign-off",
                "Consultation",
                "11:00",
                "13:00",
                [
                  ["Bespoke Design & Swatches", "Fashion Designer", "outfit", 1],
                  ["Pattern & Master Cutting", "Cutting Master", "outfit", 1],
                ],
              ],
            ],
          ],
          [
            "Stage 2 — Hand Embroidery & First Muslin Trial",
            [
              [
                "Zardosi Work & Silhouette Trial",
                "Atelier Craft",
                "11:00",
                "17:00",
                [
                  ["Hand Embroidery & Embellishments", "Embroidery Artist", "outfit", 1],
                  ["Tailoring & First Fitting", "Master Tailor", "trial", 1],
                ],
              ],
            ],
          ],
          [
            "Stage 3 — Final Alteration & Steam Pack",
            [
              [
                "Final Fit Check & Garment Delivery",
                "Handover",
                "15:00",
                "17:00",
                [["Final Fit & Steam Finish", "Alteration Specialist", "outfit", 1]],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_uniform_apparel_batch",
        "Event / Corporate Apparel Sizing & Supply",
        "Tailoring houses & apparel boutiques",
        "Group Apparel Sizing & Delivery Plan",
        ["Cutting Master", "Master Tailor", "QC & Packaging"],
        [
          [
            "Day 1 — Group Measurement Camp",
            [
              [
                "On-Site Sizing Session",
                "Measurement",
                "10:00",
                "16:00",
                [["Staff / Group Measurement Camp", "Cutting Master", "batch", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Tailoring QC & Labelled Delivery",
            [
              [
                "Batch Inspection & Handover",
                "Delivery",
                "11:00",
                "16:00",
                [["Garment Stitching & QC Pack", "QC & Packaging", "sets", 50]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Custom Fittings",
      "Boutique Quotations",
      "Products & Inventory",
      "POS Billing",
      "Appointments",
    ],
  },

  pets_agriculture_nature: {
    businessType: "pets_agriculture_nature",
    categoryId: "pets_agriculture_nature",
    label: "Pets, Agriculture & Nature",
    icon: "🐾",
    sectorBadge: "Veterinary, Pet Care & Nursery",
    summary:
      "Manage multi-visit veterinary care, pet grooming & boarding stays, obedience programs, and landscaping installs.",
    projectNoun: "Care / Grooming Plan",
    dayNoun: "Care / Visit Day",
    sessionNoun: "Consult / Grooming Slot",
    teamRolePresets: [
      "Veterinarian",
      "Vet Technician",
      "Pet Groomer",
      "Pet Trainer",
      "Boarding Caretaker",
      "Nursery / Landscape",
      "Nutrition & Supplies",
      "Reception Desk",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_pet_boarding_groom",
        "Multi-Day Pet Boarding, Vet Check & Grooming",
        "Pet clinics, boarding kennels & groomers",
        "Multi-Day Pet Care & Grooming Stay Plan",
        ["Veterinarian", "Pet Groomer", "Boarding Caretaker", "Pet Trainer"],
        [
          [
            "Day 1 — Wellness Check-in & Boarding Setup",
            [
              [
                "Vet Triage & Diet Plan",
                "Intake",
                "09:30",
                "11:00",
                [
                  ["Health Check & Vaccination Verify", "Veterinarian", "visit", 1],
                  ["Suite Allocation & Meal Plan", "Boarding Caretaker", "day", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Full Spa Groom & Enrichment",
            [
              [
                "Bath, Coat Trim & Pickup Prep",
                "Grooming",
                "10:00",
                "13:00",
                [
                  ["Full Breed Grooming & Nail Trim", "Pet Groomer", "session", 1],
                  ["Socialization & Walk Session", "Pet Trainer", "session", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_nursery_landscaping",
        "Garden Landscaping & Plant Installation",
        "Plant nurseries & landscape contractors",
        "2-Day Garden Design & Planting Plan",
        ["Nursery / Landscape", "Nutrition & Supplies"],
        [
          [
            "Day 1 — Soil Prep & Drip Line Layout",
            [
              [
                "Site Clearing & Bed Preparation",
                "Site Prep",
                "08:00",
                "16:00",
                [["Soil Conditioning & Composting", "Nursery / Landscape", "day", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Ornamentals, Lawn & Care Guide",
            [
              [
                "Planting & Initial Fertilization",
                "Installation",
                "08:00",
                "15:00",
                [["Plants, Turf & Care Kit", "Nursery / Landscape", "project", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Appointments",
      "Care Schedules",
      "Products & Pet Store",
      "Service Estimates",
      "POS Billing",
    ],
  },

  rentals_leasing: {
    businessType: "rentals_leasing",
    categoryId: "rentals_leasing",
    label: "Rentals & Leasing",
    icon: "🧰",
    sectorBadge: "Rentals, Fleet & Leasing",
    summary:
      "Coordinate multi-day equipment or fleet bookings, conflict-free dispatch, operator crews, and return inspections.",
    projectNoun: "Rental Contract / Lease",
    dayNoun: "Rental Day",
    sessionNoun: "Dispatch / Return Slot",
    teamRolePresets: [
      "Rental Coordinator",
      "Equipment / Fleet Tech",
      "Pre-Dispatch QC",
      "Driver / Operator",
      "Delivery & Pickup",
      "Maintenance Crew",
      "Billing & Deposits",
      "Field Support",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_rental_multi_day",
        "Multi-Day Equipment / Fleet Rental & Crew",
        "Equipment, vehicle, AV & event rental firms",
        "Multi-Day Equipment Rental & Operator Estimate",
        ["Rental Coordinator", "Pre-Dispatch QC", "Driver / Operator", "Delivery & Pickup"],
        [
          [
            "Day 1 — Checkout QC & Site Delivery",
            [
              [
                "Serial Check & Dispatch",
                "Checkout",
                "07:30",
                "11:00",
                [
                  ["Pre-Dispatch Condition Check", "Pre-Dispatch QC", "kit", 1],
                  ["Delivery & On-Site Setup", "Delivery & Pickup", "trip", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Active Rental & Operator Support",
            [
              [
                "Full-Day Operator / Standby Tech",
                "Active Lease",
                "09:00",
                "18:00",
                [["Dedicated Operator Crew", "Driver / Operator", "day", 1]],
              ],
            ],
          ],
          [
            "Day 3 — Pickup & Return Inspection",
            [
              [
                "Return Check-in & Deposit Settle",
                "Return",
                "10:00",
                "14:00",
                [["Return Pickup & Condition Sign-off", "Delivery & Pickup", "trip", 1]],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_corporate_leasing",
        "Monthly Asset / Fleet Leasing Rollout",
        "Corporate equipment & vehicle leasing",
        "Asset Deployment & Maintenance Schedule",
        ["Rental Coordinator", "Maintenance Crew", "Billing & Deposits"],
        [
          [
            "Phase 1 — Handover & Lease Documentation",
            [
              [
                "Agreement Signing & Asset Handover",
                "Handover",
                "10:00",
                "13:00",
                [["Lease Agreement & Security Deposit", "Billing & Deposits", "contract", 1]],
              ],
            ],
          ],
          [
            "Phase 2 — Scheduled Preventive Check",
            [
              [
                "Periodic Field Maintenance",
                "Maintenance",
                "10:00",
                "15:00",
                [["On-Site Preventive Service", "Maintenance Crew", "visit", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Equipment & Assets",
      "Rental Schedules",
      "Rental Quotations",
      "Contracts Vault",
      "Invoices",
    ],
  },

  legal_notary_compliance: {
    businessType: "legal_notary_compliance",
    categoryId: "legal_notary_compliance",
    label: "Legal, Notary & Compliance",
    icon: "⚖️",
    sectorBadge: "Legal, Notary & Regulatory",
    summary:
      "Organize case milestones, contract drafting, notarization sittings, statutory filings, and registrar appearances.",
    projectNoun: "Matter / Compliance Case",
    dayNoun: "Case / Filing Stage",
    sessionNoun: "Hearing / Drafting Slot",
    teamRolePresets: [
      "Lead Advocate",
      "Associate Lawyer",
      "Notary Public",
      "Paralegal / Research",
      "Contract Drafting",
      "Compliance Officer",
      "Filing / Court Clerk",
      "Client Desk",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_legal_due_diligence",
        "Property / Corporate Due Diligence & Registration",
        "Law firms, advocates & notary desks",
        "Multi-Stage Legal Due Diligence & Registration Plan",
        ["Lead Advocate", "Paralegal / Research", "Notary Public", "Filing / Court Clerk"],
        [
          [
            "Stage 1 — Title Search & Document Audit",
            [
              [
                "30-Year Encumbrance & Legal Scrutiny",
                "Due Diligence",
                "10:00",
                "16:00",
                [
                  ["Title & Precedent Search", "Paralegal / Research", "dossier", 1],
                  ["Legal Opinion Report", "Lead Advocate", "opinion", 1],
                ],
              ],
            ],
          ],
          [
            "Stage 2 — Deed Drafting, Notary & Registration",
            [
              [
                "Deed Execution & Sub-Registrar Slot",
                "Execution",
                "10:30",
                "15:30",
                [
                  ["Agreement Drafting & Stamp Duty", "Contract Drafting", "deed", 1],
                  ["Notarization & Registrar Filing", "Notary Public", "sitting", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_regulatory_compliance",
        "Multi-Stage Licensing & Regulatory Filing",
        "Compliance consultants & legal advisors",
        "Regulatory Licensing & Filing Schedule",
        ["Compliance Officer", "Associate Lawyer", "Client Desk"],
        [
          [
            "Stage 1 — Gap Review & Application Prep",
            [
              [
                "Document Checklist & Affidavits",
                "Preparation",
                "11:00",
                "15:00",
                [["Statutory Compliance Audit", "Compliance Officer", "audit", 1]],
              ],
            ],
          ],
          [
            "Stage 2 — Portal Filing & Follow-up",
            [
              [
                "Authority Submission & Hearing",
                "Filing",
                "11:00",
                "14:00",
                [["Authority Representation", "Associate Lawyer", "filing", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Contracts & Legal Vault",
      "Matter Milestones",
      "Fee Quotations",
      "Appointments",
      "Workflows",
    ],
  },

  home_services_repairs: {
    businessType: "home_services_repairs",
    categoryId: "home_services_repairs",
    label: "Home Services & Repairs",
    icon: "🧹",
    sectorBadge: "Home Services, Trades & Repairs",
    summary:
      "Dispatch multi-trade home visits across plumbing, electrical, AC/appliances, carpentry, deep cleaning, and pest control.",
    projectNoun: "Service Job / Home Visit",
    dayNoun: "Visit / Work Day",
    sessionNoun: "Technician Slot",
    teamRolePresets: [
      "Plumbing Tech",
      "Electrical Tech",
      "AC & Appliance Tech",
      "Carpentry Crew",
      "Painting Crew",
      "Deep Cleaning",
      "Pest Control Tech",
      "Site Supervisor",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_home_movein_care",
        "Full-Home Move-In Tune-Up, Clean & Pest Care",
        "Home service providers & maintenance crews",
        "Multi-Trade Move-In Home Service Estimate",
        ["Electrical Tech", "Plumbing Tech", "AC & Appliance Tech", "Deep Cleaning", "Pest Control Tech"],
        [
          [
            "Day 1 — Electrical, Plumbing & AC Service",
            [
              [
                "Utility Inspection & Repairs",
                "Technical Visit",
                "09:30",
                "14:00",
                [
                  ["Electrical Points & MCB Check", "Electrical Tech", "visit", 1],
                  ["Leak Fix & Tap Fitting", "Plumbing Tech", "visit", 1],
                  ["Split AC Jet Service", "AC & Appliance Tech", "units", 2],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Deep Cleaning & Pest Treatment",
            [
              [
                "Mechanized Sanitization & Gel/Spray",
                "Cleaning & Pest",
                "09:00",
                "16:00",
                [
                  ["Full-Home Deep Cleaning", "Deep Cleaning", "home", 1],
                  ["Odourless Pest Control", "Pest Control Tech", "service", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_home_paint_carpentry",
        "Multi-Day Painting & Carpentry Refresh",
        "Home painters, carpenters & handymen",
        "2-Day Painting & Woodwork Refresh Plan",
        ["Carpentry Crew", "Painting Crew", "Site Supervisor"],
        [
          [
            "Day 1 — Hinge/Door Repairs & Putty Prep",
            [
              [
                "Carpentry Fixes & Wall Putty",
                "Prep",
                "09:00",
                "18:00",
                [
                  ["Cabinet & Door Alignment", "Carpentry Crew", "day", 1],
                  ["Wall Scraping & Primer Coat", "Painting Crew", "day", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Finish Coats & Handover",
            [
              [
                "Final Emulsion Coats & Cleanup",
                "Finishing",
                "09:00",
                "17:30",
                [["Final Coat & Site Cleanup", "Painting Crew", "day", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Service Jobs",
      "Dispatch Board",
      "Multi-Visit Quotes",
      "Staff Shifts",
      "Invoices",
    ],
  },

  religious_astrological_spiritual: {
    businessType: "religious_astrological_spiritual",
    categoryId: "religious_astrological_spiritual",
    label: "Religious, Astrological & Spiritual",
    icon: "⛪",
    sectorBadge: "Spiritual, Ritual & Astrology",
    summary:
      "Schedule multi-day poojas & ceremonies, priest assignments, muhurtham consultations, vastu visits, and samagri prep.",
    projectNoun: "Ceremony / Ritual Plan",
    dayNoun: "Ritual / Muhurtham Day",
    sessionNoun: "Pooja / Consult Slot",
    teamRolePresets: [
      "Head Priest / Purohit",
      "Vedic Astrologer",
      "Vastu Consultant",
      "Ritual Assistant",
      "Chanting / Music",
      "Samagri & Prasad",
      "Mandap / Floral Prep",
      "Temple Coordinator",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_grihapravesh_homam",
        "Multi-Day Griha Pravesh / Homam Ceremony",
        "Temples, purohits & ritual organizers",
        "Multi-Day Sacred Ritual & Homam Schedule",
        ["Head Priest / Purohit", "Vastu Consultant", "Ritual Assistant", "Samagri & Prasad"],
        [
          [
            "Day 1 — Vastu Shanti & Sankalpam Prep",
            [
              [
                "Vastu Inspection & Kalasha Sthapana",
                "Pre-Ritual",
                "16:00",
                "19:00",
                [
                  ["Vastu Puja & Space Alignment", "Vastu Consultant", "ceremony", 1],
                  ["Samagri & Kalasha Prep", "Samagri & Prasad", "kit", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Muhurtham Homam & Purnahuti",
            [
              [
                "Morning Ganapathi & Navagraha Homam",
                "Main Ritual",
                "06:00",
                "11:30",
                [
                  ["Vedic Homam & Mantras", "Head Priest / Purohit", "ceremony", 1],
                  ["Assistant Priests & Chanting", "Ritual Assistant", "priests", 2],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_astrology_vastu_series",
        "Astrology, Kundali & Vastu Consultation",
        "Astrologers, numerologists & spiritual centers",
        "Detailed Horoscope & Vastu Remedy Plan",
        ["Vedic Astrologer", "Vastu Consultant"],
        [
          [
            "Session 1 — Natal Chart & Muhurtham",
            [
              [
                "Kundali & Prashna Reading",
                "Consultation",
                "10:00",
                "11:30",
                [["Horoscope & Dasha Analysis", "Vedic Astrologer", "session", 1]],
              ],
            ],
          ],
          [
            "Session 2 — On-Site Vastu Assessment",
            [
              [
                "Floor-Plan & Direction Audit",
                "Site Visit",
                "15:00",
                "17:00",
                [["Vastu Audit & Remedy Guide", "Vastu Consultant", "visit", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Appointments",
      "Ceremony Schedules",
      "Offerings & Quotes",
      "Staff Calendar",
      "Donations & Receipts",
    ],
  },

  government_public_services: {
    businessType: "government_public_services",
    categoryId: "government_public_services",
    label: "Government & Public Services",
    icon: "🏛️",
    sectorBadge: "Public Services & Civic Ops",
    summary:
      "Manage citizen intake queues, multi-step permit inspections, verification camps, records, and community programs.",
    projectNoun: "Program / Application Case",
    dayNoun: "Camp / Processing Stage",
    sessionNoun: "Counter / Inspection Slot",
    teamRolePresets: [
      "Section Officer",
      "Verification Officer",
      "Help Desk / Intake",
      "Field Inspector",
      "Records & Archive",
      "Data Entry Operator",
      "Compliance Reviewer",
      "Program Coordinator",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_civic_permit_camp",
        "Multi-Day Citizen Verification & Permit Camp",
        "Civic desks, public offices & NGOs",
        "Citizen Application & Field Verification Plan",
        ["Help Desk / Intake", "Verification Officer", "Field Inspector", "Section Officer"],
        [
          [
            "Day 1 — Citizen Intake & Document Screening",
            [
              [
                "Token Counter & File Digitization",
                "Intake",
                "09:30",
                "16:30",
                [
                  ["Application Desk Screening", "Help Desk / Intake", "counter", 2],
                  ["Record Digitization", "Data Entry Operator", "staff", 2],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Field Inspection & Permit Issue",
            [
              [
                "On-Site Check & Final Sign-off",
                "Approval",
                "10:00",
                "17:00",
                [
                  ["Field Verification Visit", "Field Inspector", "batch", 1],
                  ["Certificate / Permit Approval", "Section Officer", "batch", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_public_outreach",
        "Community Outreach & Welfare Drive",
        "NGOs, trusts & community associations",
        "2-Day Public Awareness & Service Camp",
        ["Program Coordinator", "Help Desk / Intake", "Records & Archive"],
        [
          [
            "Day 1 — Registration & Enrollment",
            [
              [
                "Beneficiary Enrollment Counter",
                "Outreach",
                "09:00",
                "15:00",
                [["Enrollment & Counseling", "Program Coordinator", "camp", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Distribution & Impact Log",
            [
              [
                "Benefit Distribution & Audit",
                "Completion",
                "10:00",
                "16:00",
                [["Audit & Impact Reporting", "Records & Archive", "report", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Queue Tokens",
      "Appointments",
      "Documents Vault",
      "Program Schedules",
      "Workflows",
    ],
  },

  farming_rural_agritech: {
    businessType: "farming_rural_agritech",
    categoryId: "farming_rural_agritech",
    label: "Farming, Rural & Agri-Tech",
    icon: "🌾",
    sectorBadge: "Agri-Tech, Farm & Rural Ops",
    summary:
      "Coordinate soil & crop advisory visits, drone spraying, irrigation installs, tractor deployment, and harvest grading.",
    projectNoun: "Farm Cycle / Agri Project",
    dayNoun: "Field Stage",
    sessionNoun: "Field Visit / Operation",
    teamRolePresets: [
      "Agronomist",
      "Agri-Tech Engineer",
      "Drone Spray Pilot",
      "Tractor / Machinery Op",
      "Irrigation Tech",
      "Soil & Lab Testing",
      "Cold Storage / Grading",
      "Field Officer",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_agri_drip_install",
        "Drip Irrigation & Smart Farm Installation",
        "Agri-tech integrators & farm contractors",
        "Multi-Day Drip Irrigation & Sensor Setup Estimate",
        ["Agronomist", "Irrigation Tech", "Agri-Tech Engineer", "Soil & Lab Testing"],
        [
          [
            "Day 1 — Soil Survey & Mainline Trenching",
            [
              [
                "Plot Mapping & Soil Health Sample",
                "Survey",
                "07:00",
                "13:00",
                [
                  ["Soil pH & Moisture Lab Sample", "Soil & Lab Testing", "acre", 5],
                  ["Submain & Filter Station Setup", "Irrigation Tech", "system", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Lateral Lines, Sensors & Commissioning",
            [
              [
                "Pressure Test & Farmer Training",
                "Commissioning",
                "07:30",
                "15:00",
                [
                  ["IoT Soil Sensor Calibration", "Agri-Tech Engineer", "zone", 2],
                  ["Crop Fertigation Schedule", "Agronomist", "plan", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_agri_drone_spray",
        "Seasonal Crop Advisory & Drone Spray Plan",
        "Agri-service providers & FPOs",
        "Multi-Visit Crop Nutrition & Drone Spray Plan",
        ["Drone Spray Pilot", "Agronomist", "Field Officer"],
        [
          [
            "Visit 1 — Pre-Spray Pest Scouting",
            [
              [
                "Crop Health Audit",
                "Scouting",
                "07:00",
                "10:00",
                [["Agronomy Field Walk", "Agronomist", "visit", 1]],
              ],
            ],
          ],
          [
            "Visit 2 — Precision Drone Spraying",
            [
              [
                "Aerial Micronutrient / Bio-Spray",
                "Field Ops",
                "06:30",
                "11:00",
                [["Agri-Drone Spraying", "Drone Spray Pilot", "acres", 10]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Field Projects",
      "Equipment & Fleet",
      "Agri Estimates",
      "Inventory & Supplies",
      "Assigned Work",
    ],
  },

  chemical_pharma_distribution: {
    businessType: "chemical_pharma_distribution",
    categoryId: "chemical_pharma_distribution",
    label: "Chemical & Pharma Distribution",
    icon: "🧴",
    sectorBadge: "Pharma, Chemical & Cold-Chain",
    summary:
      "Track batch-controlled supply schedules, COA/MSDS inspections, cold-chain dispatch, MR visits, and stock compliance.",
    projectNoun: "Supply Contract / Audit",
    dayNoun: "Dispatch / QA Stage",
    sessionNoun: "Batch / Audit Slot",
    teamRolePresets: [
      "Quality Control Officer",
      "Lead Pharmacist",
      "Warehouse & Cold-Chain",
      "Safety & MSDS",
      "Medical Rep",
      "Bulk Dispatch",
      "Order Billing",
      "Fleet Delivery",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_pharma_coldchain",
        "Institutional Pharma / Chemical Bulk Supply",
        "Pharma stockists & industrial chemical suppliers",
        "Batch-Verified Cold-Chain Supply Estimate",
        ["Quality Control Officer", "Warehouse & Cold-Chain", "Safety & MSDS", "Fleet Delivery"],
        [
          [
            "Stage 1 — Batch COA & Cold-Chain Packing",
            [
              [
                "Expiry, COA & MSDS Compliance Check",
                "QA Clearance",
                "08:30",
                "13:00",
                [
                  ["Batch COA & Expiry Audit", "Quality Control Officer", "lot", 1],
                  ["Insulated Cold-Chain Packing", "Warehouse & Cold-Chain", "crates", 10],
                ],
              ],
            ],
          ],
          [
            "Stage 2 — Reefer Dispatch & Hospital/Plant Drop",
            [
              [
                "Temperature-Logged Delivery",
                "Dispatch",
                "09:00",
                "16:00",
                [["Cold-Chain Delivery & POD", "Fleet Delivery", "drop", 3]],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_pharma_audit_restock",
        "Quarterly Stock, Expiry & Safety Audit",
        "Pharmacies, chemical depots & C&F agents",
        "Scheduled Batch Audit & Replenishment Plan",
        ["Lead Pharmacist", "Safety & MSDS", "Order Billing"],
        [
          [
            "Day 1 — Near-Expiry & Hazmat Inspection",
            [
              [
                "Rack Audit & MSDS Verification",
                "Audit",
                "10:00",
                "15:00",
                [["Pharmacist Batch Reconciliation", "Lead Pharmacist", "audit", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Reorder & Credit Note Settlement",
            [
              [
                "PO Issue & Return Processing",
                "Replenishment",
                "10:00",
                "14:00",
                [["Stock Replenishment Billing", "Order Billing", "batch", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Stock & Batches",
      "Warehouses",
      "Purchase Orders",
      "B2B Quotations",
      "Documents & COA Vault",
    ],
  },

  custom: {
    businessType: "custom",
    categoryId: "custom",
    label: "Custom Business",
    icon: "🏪",
    sectorBadge: "Custom Multi-Service Ops",
    summary:
      "Flexible multi-day workspace adaptable to any unique workflow, custom team categories, deliverables, and approval gates.",
    projectNoun: "Custom Project",
    dayNoun: "Work Day / Phase",
    sessionNoun: "Session / Work Slot",
    teamRolePresets: [
      "Project Lead",
      "Operations Crew",
      "Specialist / Tech",
      "Quality Check",
      "Client Coordinator",
      "Logistics / Support",
      "Admin & Billing",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_custom_twostage",
        "2-Stage Service & Delivery Plan",
        "Any custom service or multi-step business",
        "Custom Multi-Day Service Quotation",
        ["Project Lead", "Operations Crew", "Specialist / Tech", "Quality Check"],
        [
          [
            "Day 1 — Kickoff & Primary Execution",
            [
              [
                "Initial Setup & Core Delivery",
                "Execution",
                "09:30",
                "16:30",
                [
                  ["Lead Planning & Scoping", "Project Lead", "session", 1],
                  ["Core Service Execution", "Operations Crew", "unit", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Quality Review & Final Handover",
            [
              [
                "Inspection & Client Sign-off",
                "Handover",
                "10:00",
                "14:00",
                [["Final Quality Inspection", "Quality Check", "check", 1]],
              ],
            ],
          ],
        ],
      ),
      MULTI_SESSION_BLUEPRINTS.find((b) => b.id === "custom_schedule") ??
        makeBlueprint(
          "custom_schedule",
          "Blank Custom Multi-Day Schedule",
          "Any business — start clean and customize freely",
          "Custom Multi-Day / Multi-Session Quotation",
          [],
          [["Day 1", [["Session 1", "Custom Session", "09:00", "12:00", [["", "", "service", 1]]]]]],
        ),
    ],
    keyModules: [
      "Feature Customisation",
      "Multi-Day Planner",
      "Quotations",
      "Workflows",
      "Assigned Work",
    ],
  },
};

/**
 * Targeted refinements for the 50 `INDUSTRY_CATEGORIES` whose coarse `baseType`
 * benefits from dedicated sector terminology, roles, and multi-day templates.
 */
const INDUSTRY_CATEGORY_REFINEMENTS: Readonly<Record<string, BusinessCategorySpecialisation>> = {
  electronics_technology_retail: {
    businessType: "technology_communication",
    categoryId: "electronics_technology_retail",
    label: "Electronics & Technology Retail",
    icon: "📱",
    sectorBadge: "Electronics Retail & Repair",
    summary:
      "Run device counter sales, multi-device office installations, warranty/repair job cards, and setup handovers.",
    projectNoun: "Device Rollout / Repair Job",
    dayNoun: "Service / Setup Day",
    sessionNoun: "Counter / Tech Slot",
    teamRolePresets: [
      "Showroom Advisor",
      "Hardware Repair Tech",
      "Mobile / Laptop Tech",
      "Appliance Installer",
      "Data & Software Setup",
      "Warranty & QC",
      "POS & Billing",
      "Delivery & Demo",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_elec_office_install",
        "Office Hardware & Appliance Installation",
        "Electronics dealers & IT hardware shops",
        "Bulk Hardware Supply & Installation Estimate",
        ["Showroom Advisor", "Appliance Installer", "Data & Software Setup", "Warranty & QC"],
        [
          [
            "Day 1 — Delivery & Physical Mounting",
            [
              [
                "Device Unbox, Mount & Power Check",
                "Installation",
                "10:00",
                "17:00",
                [["Hardware Delivery & Setup", "Appliance Installer", "units", 5]],
              ],
            ],
          ],
          [
            "Day 2 — Configuration, Warranty & Handover",
            [
              [
                "Software Sync & Demo Sign-off",
                "Handover",
                "10:00",
                "14:00",
                [["Device Configuration & Warranty Reg", "Data & Software Setup", "units", 5]],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_elec_repair_bench",
        "Multi-Stage Device Diagnostic & Repair",
        "Mobile, laptop & appliance repair desks",
        "Hardware Diagnostic & Repair Estimate",
        ["Hardware Repair Tech", "Mobile / Laptop Tech", "Warranty & QC"],
        [
          [
            "Stage 1 — Diagnostics & Part Replacement",
            [
              [
                "Board / Screen Diagnostic & Fix",
                "Repair Bench",
                "10:30",
                "16:00",
                [["Hardware Diagnostics & Repair", "Hardware Repair Tech", "device", 1]],
              ],
            ],
          ],
          [
            "Stage 2 — Burn-In Test & Pickup",
            [
              [
                "Stress Check & Customer Demo",
                "QC",
                "11:00",
                "13:00",
                [["QC Check & Warranty Seal", "Warranty & QC", "device", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "POS Billing",
      "Products & Serials",
      "Stock & Warehouses",
      "Service Jobs",
      "Quotations",
    ],
  },

  real_estate_property: {
    ...BASE_TYPE_SPECS.real_estate_construction,
    categoryId: "real_estate_property",
    label: "Real Estate & Property",
    icon: "🏠",
    sectorBadge: "Real Estate & Property Ops",
    summary:
      "Manage property tours, multi-unit site visits, brokerage closings, handover snag walks, and facility onboarding.",
    projectNoun: "Property Deal / Mandate",
    dayNoun: "Viewing / Closing Stage",
    sessionNoun: "Site Visit / Signing",
    teamRolePresets: [
      "Property Advisor",
      "Site Visit Lead",
      "Property Manager",
      "Valuation / Survey",
      "Legal & Registration",
      "Interior / Staging",
      "Tenant Onboarding",
      "CRM Coordinator",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_re_tour_closing",
        "Multi-Property Tour & Deal Closing Plan",
        "Brokers, developers & property consultants",
        "Shortlisted Property Tour & Closing Schedule",
        ["Property Advisor", "Site Visit Lead", "Legal & Registration", "Valuation / Survey"],
        [
          [
            "Day 1 — Shortlisted Property Walkthroughs",
            [
              [
                "Morning & Afternoon Site Visits",
                "Site Tours",
                "10:00",
                "17:00",
                [["Guided Site Visits (3 Properties)", "Site Visit Lead", "tour", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Valuation, Agreement & Handover",
            [
              [
                "Title Verification & Booking",
                "Closing",
                "11:00",
                "16:00",
                [
                  ["Property Valuation & Terms", "Valuation / Survey", "report", 1],
                  ["Sale / Lease Documentation", "Legal & Registration", "deed", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.real_estate_construction.multiDayBlueprintPresets[0]!,
    ],
    keyModules: [
      "CRM Pipeline",
      "Site Appointments",
      "Deal Quotations",
      "Contracts Vault",
      "Projects",
    ],
  },

  construction_building_infrastructure: {
    ...BASE_TYPE_SPECS.real_estate_construction,
    businessType: "building_materials_hardware",
    categoryId: "construction_building_infrastructure",
    label: "Construction, Building & Infrastructure",
    icon: "🏗️",
    sectorBadge: "Construction & Infrastructure",
    summary:
      "Execute civil, road, structural, MEP, and turnkey building phases with trade-wise crew, BOQs, and safety sign-offs.",
  },

  transport_logistics_delivery: {
    businessType: "rentals_leasing",
    categoryId: "transport_logistics_delivery",
    label: "Transport, Logistics & Delivery",
    icon: "🚚",
    sectorBadge: "Transport, Logistics & Courier",
    summary:
      "Plan multi-stop freight runs, packers & movers shifts, cold-chain transit, warehouse loading, and last-mile POD.",
    projectNoun: "Shipment / Move Plan",
    dayNoun: "Transit / Dispatch Day",
    sessionNoun: "Route / Loading Slot",
    teamRolePresets: [
      "Dispatch Controller",
      "Fleet Driver",
      "Packing & Crating Crew",
      "Warehouse Loader",
      "Route Coordinator",
      "Customs / Waybill",
      "Last-Mile Delivery",
      "Damage & POD QC",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_packers_movers",
        "Home / Office Relocation & Transit Plan",
        "Packers & movers, logistics & freight carriers",
        "End-to-End Packing, Transit & Unpack Estimate",
        ["Packing & Crating Crew", "Fleet Driver", "Warehouse Loader", "Damage & POD QC"],
        [
          [
            "Day 1 — Inventory Tagging, Packing & Loading",
            [
              [
                "Fragile Crating & Container Load",
                "Origin Ops",
                "08:00",
                "16:00",
                [
                  ["Multi-Layer Packing & Crating", "Packing & Crating Crew", "crew", 4],
                  ["Vehicle Loading & Inventory Seal", "Warehouse Loader", "truck", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Transit, Unload & Placement",
            [
              [
                "Destination Unload & POD Sign-off",
                "Destination Ops",
                "09:00",
                "17:00",
                [
                  ["Dedicated Line-Haul Transport", "Fleet Driver", "trip", 1],
                  ["Unpack & Condition Sign-off", "Damage & POD QC", "job", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_freight_contract",
        "Scheduled B2B Freight & Last-Mile Run",
        "Courier networks & cargo operators",
        "Multi-Drop Fleet & Dispatch Retainer",
        ["Dispatch Controller", "Fleet Driver", "Last-Mile Delivery"],
        [
          [
            "Day 1 — Hub Manifest & Line-Haul",
            [
              [
                "Dock Load & Inter-City Transit",
                "Line-Haul",
                "06:00",
                "18:00",
                [["Route Dispatch & Manifest", "Dispatch Controller", "run", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Last-Mile Drops & e-POD",
            [
              [
                "City Hub Distribution",
                "Last-Mile",
                "08:00",
                "17:00",
                [["Last-Mile Delivery Van", "Last-Mile Delivery", "van", 2]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Dispatch Board",
      "Service Jobs",
      "Fleet & Assets",
      "Freight Quotations",
      "Invoices",
    ],
  },

  sports_fitness_wellness: {
    businessType: "healthcare_wellness",
    categoryId: "sports_fitness_wellness",
    label: "Sports, Fitness & Wellness",
    icon: "🏋️",
    sectorBadge: "Fitness, Gym & Sports Academy",
    summary:
      "Schedule personal training blocks, yoga/pilates cohorts, sports academy camps, body assessments, and nutrition plans.",
    projectNoun: "Training Program / Camp",
    dayNoun: "Training Day / Week",
    sessionNoun: "Workout / Coaching Slot",
    teamRolePresets: [
      "Head Coach",
      "Personal Trainer",
      "Yoga / Pilates Lead",
      "Sports Physio",
      "Nutrition Coach",
      "Strength & Conditioning",
      "Court / Turf Ops",
      "Membership Advisor",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_fitness_transform",
        "12-Week / Multi-Session PT & Nutrition Plan",
        "Gyms, personal trainers & fitness studios",
        "Personal Training & Nutrition Coaching Package",
        ["Personal Trainer", "Nutrition Coach", "Sports Physio"],
        [
          [
            "Phase 1 — InBody Scan & Baseline Assessment",
            [
              [
                "Fitness Assessment & Goal Setting",
                "Assessment",
                "07:00",
                "08:30",
                [
                  ["Mobility & Strength Test", "Personal Trainer", "session", 1],
                  ["Custom Meal Macro Plan", "Nutrition Coach", "plan", 1],
                ],
              ],
            ],
          ],
          [
            "Phase 2 — Guided Personal Training Block",
            [
              [
                "Coached Training Sessions (12×)",
                "Training",
                "07:00",
                "08:00",
                [["1-on-1 Personal Training", "Personal Trainer", "session", 12]],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_sports_camp",
        "Multi-Day Sports Academy / Yoga Retreat",
        "Sports academies, martial arts & yoga centers",
        "Multi-Day Coaching Camp Schedule",
        ["Head Coach", "Strength & Conditioning", "Yoga / Pilates Lead"],
        [
          [
            "Day 1 — Drills, Footwork & Conditioning",
            [
              [
                "Morning Skill Clinic",
                "Coaching",
                "06:30",
                "09:30",
                [["Head Coach Skill Drills", "Head Coach", "session", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Match Play & Recovery Flow",
            [
              [
                "Scrimmage & Mobility Stretch",
                "Match & Recovery",
                "07:00",
                "10:30",
                [
                  ["Competitive Practice Match", "Head Coach", "session", 1],
                  ["Guided Recovery Yoga", "Yoga / Pilates Lead", "session", 1],
                ],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Appointments",
      "Loyalty & Memberships",
      "Attendance",
      "Training Schedules",
      "POS Billing",
    ],
  },

  personal_local_services: {
    businessType: "custom",
    categoryId: "personal_local_services",
    label: "Personal & Local Services",
    icon: "🧺",
    sectorBadge: "Personal & Local Services",
    summary:
      "Organize laundry & dry-clean batches, home care shifts, custom alterations, errand runs, and pickup/drop slots.",
    projectNoun: "Service Order / Care Plan",
    dayNoun: "Service Day",
    sessionNoun: "Pickup / Service Slot",
    teamRolePresets: [
      "Service Lead",
      "Laundry / Dry-Clean Tech",
      "Pressing & Finishing",
      "Home Care Helper",
      "Alteration / Repair Tech",
      "Pickup & Drop Runner",
      "Quality Check",
      "Customer Desk",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_laundry_bulk",
        "Event / Hotel Bulk Laundry & Dry-Clean",
        "Laundromats, dry cleaners & local care",
        "Multi-Day Dry-Cleaning & Pressing Batch Plan",
        ["Pickup & Drop Runner", "Laundry / Dry-Clean Tech", "Pressing & Finishing", "Quality Check"],
        [
          [
            "Day 1 — Pickup, Tagging & Stain Treatment",
            [
              [
                "Doorstep Pickup & Garment Sort",
                "Intake",
                "09:00",
                "13:00",
                [
                  ["Doorstep Pickup Run", "Pickup & Drop Runner", "trip", 1],
                  ["Spot Stain & Delicate Wash", "Laundry / Dry-Clean Tech", "batch", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Steam Press, QC & Delivery",
            [
              [
                "Steam Iron & Folded Drop-off",
                "Delivery",
                "11:00",
                "17:00",
                [["Steam Press & Return Drop", "Pressing & Finishing", "batch", 1]],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.custom.multiDayBlueprintPresets[0]!,
    ],
    keyModules: [
      "Service Jobs",
      "Appointments",
      "Dispatch Board",
      "POS Billing",
      "Assigned Work",
    ],
  },

  wholesale_distribution_supply: {
    businessType: "retail_ecommerce",
    categoryId: "wholesale_distribution_supply",
    label: "Wholesale, Distribution & Supply",
    icon: "📦",
    sectorBadge: "Wholesale & B2B Distribution",
    summary:
      "Manage B2B bulk quotations, warehouse picking & palleting, dealer route dispatches, C&F stockists, and credit billing.",
    projectNoun: "Distribution Order / Contract",
    dayNoun: "Dispatch Wave",
    sessionNoun: "Loading / Route Slot",
    teamRolePresets: [
      "Key Account Sales",
      "Warehouse & Stock",
      "Order Picking & Pallet",
      "C&F / Dispatch",
      "Fleet Driver",
      "Quality Check",
      "Credit & Collections",
      "Purchasing",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_wholesale_wave",
        "Multi-Wave Dealer Stock Dispatch",
        "Wholesale distributors, FMCG & stockists",
        "Phased B2B Dealer Supply Schedule",
        ["Key Account Sales", "Order Picking & Pallet", "C&F / Dispatch", "Fleet Driver"],
        [
          [
            "Wave 1 — Warehouse Pick & Pallet QC",
            [
              [
                "Bulk Carton Picking & Invoice",
                "Fulfillment",
                "08:00",
                "14:00",
                [
                  ["Pallet Picking & Barcode Scan", "Order Picking & Pallet", "pallets", 4],
                  ["Batch QC & E-Way Bill", "C&F / Dispatch", "manifest", 1],
                ],
              ],
            ],
          ],
          [
            "Wave 2 — Multi-Dealer Route Drop",
            [
              [
                "Regional Dealer Delivery Run",
                "Transit",
                "07:00",
                "18:00",
                [["Commercial Route Delivery", "Fleet Driver", "drops", 6]],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.retail_ecommerce.multiDayBlueprintPresets[0]!,
    ],
    keyModules: [
      "CRM & B2B Quotes",
      "Stock & Warehouses",
      "Purchase Orders",
      "Suppliers",
      "Sales Reports",
    ],
  },

  e_commerce_online_businesses: {
    ...BASE_TYPE_SPECS.retail_ecommerce,
    categoryId: "e_commerce_online_businesses",
    label: "E-Commerce & Online Businesses",
    icon: "🛒",
    sectorBadge: "E-Commerce & D2C Fulfillment",
    summary:
      "Coordinate online store drops, D2C bulk fulfillment, marketplace packing batches, courier handoffs, and returns QC.",
    keyModules: [
      "Online Shop",
      "Table & Online Orders",
      "Stock & Ledger",
      "Suppliers",
      "Dispatch Board",
    ],
  },

  telecommunications_connectivity: {
    ...BASE_TYPE_SPECS.technology_communication,
    categoryId: "telecommunications_connectivity",
    label: "Telecommunications & Connectivity",
    icon: "📡",
    sectorBadge: "Telecom, ISP & Network Ops",
    summary:
      "Schedule fiber splicing, broadband tower/building rollouts, leased-line activations, and NOC maintenance windows.",
    teamRolePresets: [
      "Network Engineer",
      "Fiber Splicing Tech",
      "Field Installer",
      "RF / Tower Tech",
      "NOC Support",
      "Site Survey Lead",
      "Enterprise Sales",
      "SLA Coordinator",
    ],
  },

  energy_power_renewables: {
    businessType: "manufacturing_industrial",
    categoryId: "energy_power_renewables",
    label: "Energy, Power & Renewables",
    icon: "⚡",
    sectorBadge: "Solar, Power & Renewables",
    summary:
      "Execute solar rooftop/plant installations, inverter & battery commissioning, earthing safety audits, and net-metering.",
    projectNoun: "Solar / Power Project",
    dayNoun: "Installation Phase",
    sessionNoun: "Site Crew Slot",
    teamRolePresets: [
      "Solar Site Engineer",
      "Mounting & Structure",
      "DC / AC Electrical",
      "Inverter & Battery Tech",
      "Safety & Earthing QC",
      "Net-Metering Liaison",
      "Energy Auditor",
      "O&M Maintenance",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_solar_epc",
        "Rooftop Solar EPC Installation & Net-Metering",
        "Solar EPC firms, UPS & power integrators",
        "Turnkey Solar PV Installation & Commissioning Estimate",
        ["Solar Site Engineer", "Mounting & Structure", "DC / AC Electrical", "Inverter & Battery Tech", "Net-Metering Liaison"],
        [
          [
            "Day 1 — Shadow Survey & Structure Mounting",
            [
              [
                "Roof Marking & Rail Anchoring",
                "Mechanical",
                "08:30",
                "17:30",
                [
                  ["Site Engineering & Shadow Study", "Solar Site Engineer", "site", 1],
                  ["Hot-Dip Structure & Panel Mount", "Mounting & Structure", "kw", 10],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Cabling, Inverter & Earthing QC",
            [
              [
                "DC String, ACDB & Lightning Arrestor",
                "Electrical",
                "09:00",
                "17:00",
                [
                  ["Inverter & AC/DC Box Wiring", "Inverter & Battery Tech", "system", 1],
                  ["Earthing & Insulation Megger Test", "Safety & Earthing QC", "test", 1],
                ],
              ],
            ],
          ],
          [
            "Day 3 — Discom Net-Metering & Handover",
            [
              [
                "Bidirectional Meter Sync & App Setup",
                "Commissioning",
                "10:00",
                "14:00",
                [["Discom Net-Meter Commissioning", "Net-Metering Liaison", "approval", 1]],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_power_backup_amc",
        "Industrial DG / UPS Preventive Overhaul",
        "Power backup & energy service teams",
        "Scheduled Power Backup Service & Load Audit",
        ["Energy Auditor", "DC / AC Electrical", "O&M Maintenance"],
        [
          [
            "Day 1 — Load Audit & Battery Bank Check",
            [
              [
                "Thermography & Cell Voltage Test",
                "Audit",
                "09:30",
                "15:00",
                [["Power Quality & Load Audit", "Energy Auditor", "site", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Preventive Servicing & Load Trial",
            [
              [
                "Synchronization & Failover Test",
                "Commissioning",
                "10:00",
                "15:00",
                [["UPS / DG Preventive Service", "O&M Maintenance", "unit", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Solar Projects",
      "BOQ Quotations",
      "Service Jobs",
      "Inventory & Panels",
      "Contracts & Warranties",
    ],
  },

  environment_waste_recycling: {
    businessType: "manufacturing_industrial",
    categoryId: "environment_waste_recycling",
    label: "Environment, Waste & Recycling",
    icon: "♻️",
    sectorBadge: "Environment, Waste & Recycling",
    summary:
      "Coordinate industrial waste pickups, sorting & recovery batches, ETP/water plant maintenance, and compliance audits.",
    projectNoun: "Collection / Plant Contract",
    dayNoun: "Operation Stage",
    sessionNoun: "Pickup / Plant Slot",
    teamRolePresets: [
      "Operations Lead",
      "Collection Fleet",
      "Sorting & Recovery",
      "ETP / Water Tech",
      "Environmental Auditor",
      "Lab Testing",
      "Safety & Compliance",
      "Dispatch & Weighbridge",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_waste_ewaste_drive",
        "Corporate E-Waste / Scrap Pickup & Certification",
        "Recyclers, waste handlers & scrap aggregators",
        "Multi-Day Waste Collection & Recycling Audit",
        ["Collection Fleet", "Sorting & Recovery", "Safety & Compliance", "Environmental Auditor"],
        [
          [
            "Day 1 — Manifest Pickup & Weighment",
            [
              [
                "On-Site Asset Weighment & Seal",
                "Collection",
                "09:00",
                "16:00",
                [["Authorized Fleet Pickup", "Collection Fleet", "trip", 1]],
              ],
            ],
          ],
          [
            "Day 2 — Dismantling, Recovery & Certificate",
            [
              [
                "Material Segregation & Green Cert",
                "Recovery",
                "10:00",
                "17:00",
                [
                  ["Material Sorting & Processing", "Sorting & Recovery", "batch", 1],
                  ["Recycling Compliance Certificate", "Environmental Auditor", "cert", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.manufacturing_industrial.multiDayBlueprintPresets[1]!,
    ],
    keyModules: [
      "Operations Projects",
      "Fleet & Dispatch",
      "Compliance Vault",
      "B2B Quotations",
      "Invoices",
    ],
  },

  security_safety_services: {
    businessType: "custom",
    categoryId: "security_safety_services",
    label: "Security & Safety Services",
    icon: "🛡️",
    sectorBadge: "Security, CCTV & Fire Safety",
    summary:
      "Manage guard shift deployments, CCTV & access control installations, fire safety audits, and emergency response.",
    projectNoun: "Site Security / Safety Plan",
    dayNoun: "Deployment / Audit Day",
    sessionNoun: "Shift / Install Slot",
    teamRolePresets: [
      "Site Security Lead",
      "Guard Roster Supervisor",
      "CCTV & Access Tech",
      "Fire Safety Auditor",
      "Alarm & Surveillance",
      "Safety Training",
      "Emergency Response",
      "Compliance Desk",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_cctv_fire_install",
        "Site CCTV, Access Control & Fire Audit",
        "Security integrators & fire safety agencies",
        "Multi-Day Surveillance & Fire Safety Setup Plan",
        ["CCTV & Access Tech", "Fire Safety Auditor", "Alarm & Surveillance", "Compliance Desk"],
        [
          [
            "Day 1 — Camera Cabling, NVR & Biometrics",
            [
              [
                "Surveillance & Access Mounting",
                "Installation",
                "09:00",
                "18:00",
                [
                  ["IP Camera & NVR Deployment", "CCTV & Access Tech", "zones", 4],
                  ["Biometric Door Access Setup", "Alarm & Surveillance", "doors", 2],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Fire Extinguishers, Drill & NOC Audit",
            [
              [
                "Fire Safety Check & Evacuation Drill",
                "Safety Audit",
                "10:00",
                "16:00",
                [
                  ["Fire Audit & Hydrant Check", "Fire Safety Auditor", "audit", 1],
                  ["Compliance Sign-off Report", "Compliance Desk", "report", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      makeBlueprint(
        "spec_event_guard_roster",
        "Multi-Day Event / Site Guard Deployment",
        "Security guard agencies & bouncer teams",
        "Multi-Shift Guard & Supervisor Roster",
        ["Site Security Lead", "Guard Roster Supervisor", "Emergency Response"],
        [
          [
            "Day 1 — Perimeter Check & Shift Handover",
            [
              [
                "Day & Night Security Shifts",
                "Guard Ops",
                "08:00",
                "20:00",
                [["Licensed Guard Deployment", "Guard Roster Supervisor", "guards", 6]],
              ],
            ],
          ],
          [
            "Day 2 — Crowd Control & Site Clearance",
            [
              [
                "Gate Control & Incident Log",
                "Security Ops",
                "08:00",
                "20:00",
                [["Perimeter & VIP Escort Lead", "Site Security Lead", "shift", 1]],
              ],
            ],
          ],
        ],
      ),
    ],
    keyModules: [
      "Workforce Shifts",
      "Service Jobs",
      "Equipment & Kits",
      "Contracts Vault",
      "Assigned Work",
    ],
  },

  human_resources_employment: {
    businessType: "business_professional_services",
    categoryId: "human_resources_employment",
    label: "Human Resources & Employment",
    icon: "🧑‍💼",
    sectorBadge: "HR, Staffing & Recruitment",
    summary:
      "Run multi-round hiring drives, background verifications, payroll onboarding, and corporate training workshops.",
    projectNoun: "Hiring Drive / HR Mandate",
    dayNoun: "Drive / Onboarding Stage",
    sessionNoun: "Interview / Audit Slot",
    teamRolePresets: [
      "Talent Lead",
      "Technical Recruiter",
      "Background Verification",
      "Payroll & Compliance",
      "Onboarding Coordinator",
      "Training Facilitator",
      "Client Account Lead",
      "Ops Support",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_hr_hiring_drive",
        "Multi-Round Campus / Corporate Hiring Drive",
        "Recruitment agencies & staffing firms",
        "2-Day Assessment & Hiring Drive Schedule",
        ["Talent Lead", "Technical Recruiter", "Background Verification", "Onboarding Coordinator"],
        [
          [
            "Day 1 — Screening & Technical Panels",
            [
              [
                "Candidate Shortlist & Panel Rounds",
                "Interviews",
                "09:30",
                "18:00",
                [
                  ["Technical Interview Coordination", "Technical Recruiter", "drive", 1],
                  ["Offer Assessment & Grading", "Talent Lead", "day", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Offer Rollout & BGV Initiation",
            [
              [
                "Document Check & Onboarding Kit",
                "Onboarding",
                "10:00",
                "16:00",
                [["BGV & Employment Verification", "Background Verification", "candidates", 10]],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.business_professional_services.multiDayBlueprintPresets[0]!,
    ],
    keyModules: [
      "Projects & Drives",
      "Staff & Payroll",
      "HR Documents",
      "Client Quotations",
      "CRM Pipeline",
    ],
  },

  science_engineering_technical_services: {
    businessType: "manufacturing_industrial",
    categoryId: "science_engineering_technical_services",
    label: "Science, Engineering & Technical Services",
    icon: "🔬",
    sectorBadge: "Engineering, Labs & Testing",
    summary:
      "Coordinate lab testing campaigns, instrument calibration visits, geotechnical surveys, and QA certification.",
    projectNoun: "Testing / Engineering Study",
    dayNoun: "Testing / Survey Stage",
    sessionNoun: "Lab / Calibration Slot",
    teamRolePresets: [
      "Principal Engineer",
      "Lab Testing Tech",
      "Calibration Specialist",
      "Field Surveyor",
      "CAD & Design",
      "QA Inspector",
      "Safety Compliance",
      "Report Desk",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_lab_calibration",
        "Multi-Day Site Calibration & Testing Campaign",
        "NABL labs, surveying & engineering consultants",
        "On-Site Testing & Instrument Calibration Plan",
        ["Principal Engineer", "Calibration Specialist", "Lab Testing Tech", "Report Desk"],
        [
          [
            "Day 1 — Sample Collection & Field Survey",
            [
              [
                "On-Site Gauge Calibration & Sampling",
                "Field Work",
                "09:00",
                "17:00",
                [
                  ["Instrument Calibration Batch", "Calibration Specialist", "instruments", 10],
                  ["Material Sample Collection", "Field Surveyor", "samples", 8],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Lab Analysis & Certified Report",
            [
              [
                "Bench Testing & Sign-off",
                "Lab Reporting",
                "10:00",
                "16:00",
                [["Certified Lab Test Report", "Lab Testing Tech", "report", 1]],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.manufacturing_industrial.multiDayBlueprintPresets[0]!,
    ],
    keyModules: [
      "Engineering Projects",
      "Equipment & Calibration",
      "Test Quotations",
      "Documents & Certs",
      "CRM Pipeline",
    ],
  },

  mining_minerals_natural_resources: {
    ...BASE_TYPE_SPECS.manufacturing_industrial,
    categoryId: "mining_minerals_natural_resources",
    label: "Mining, Minerals & Natural Resources",
    icon: "⛏️",
    sectorBadge: "Mining, Stone & Minerals",
    summary:
      "Coordinate quarry shifts, geological surveys, stone processing batches, weighbridge dispatches, and safety audits.",
    teamRolePresets: [
      "Quarry / Site Lead",
      "Geological Surveyor",
      "Heavy Machinery Op",
      "Crushing & Processing",
      "Weighbridge & Dispatch",
      "Safety & Blasting QC",
      "Quality Grading",
      "Logistics Fleet",
    ],
  },

  marine_shipping_aviation: {
    businessType: "travel_tourism",
    categoryId: "marine_shipping_aviation",
    label: "Marine, Shipping & Aviation",
    icon: "⚓",
    sectorBadge: "Marine, Cargo & Aviation",
    summary:
      "Manage port calls, vessel/aircraft maintenance checks, cargo handling, charter legs, customs clearance, and crew shifts.",
    projectNoun: "Charter / Vessel Call",
    dayNoun: "Transit / Port Stage",
    sessionNoun: "Berth / Flight Slot",
    teamRolePresets: [
      "Operations Controller",
      "Marine / Flight Engineer",
      "Cargo & Customs",
      "Vessel / Charter Crew",
      "Safety & Inspection",
      "Port / Ground Handling",
      "Logistics Liaison",
      "Client Desk",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_marine_charter_turn",
        "Port Call / Aircraft Maintenance & Charter Turn",
        "Marine operators, cargo handlers & aviation services",
        "Multi-Stage Port / Charter Operations Plan",
        ["Operations Controller", "Marine / Flight Engineer", "Cargo & Customs", "Safety & Inspection"],
        [
          [
            "Stage 1 — Arrival, Customs & Technical Check",
            [
              [
                "Port / Ramp Handling & Inspection",
                "Technical Turn",
                "07:00",
                "15:00",
                [
                  ["Customs & Port Clearance", "Cargo & Customs", "clearance", 1],
                  ["Pre-Departure Engineering Check", "Marine / Flight Engineer", "check", 1],
                ],
              ],
            ],
          ],
          [
            "Stage 2 — Loading, Crew Shift & Departure",
            [
              [
                "Cargo Manifest & Dispatch",
                "Departure",
                "08:00",
                "16:00",
                [["Charter Crew & Ground Ops", "Operations Controller", "leg", 1]],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.rentals_leasing.multiDayBlueprintPresets[0]!,
    ],
    keyModules: [
      "Operations Projects",
      "Fleet & Vessels",
      "B2B Quotations",
      "Contracts & Clearances",
      "Assigned Work",
    ],
  },

  furniture_home_decor_lifestyle: {
    businessType: "retail_ecommerce",
    categoryId: "furniture_home_decor_lifestyle",
    label: "Furniture, Home Decor & Lifestyle",
    icon: "🛋️",
    sectorBadge: "Furniture, Decor & Modular",
    summary:
      "Track custom furniture builds, site measurements, upholstery & polish stages, home delivery, and room assembly.",
    projectNoun: "Custom Order / Room Set",
    dayNoun: "Build / Install Stage",
    sessionNoun: "Workshop / Assembly Slot",
    teamRolePresets: [
      "Interior Stylist",
      "Modular Carpenter",
      "Site Measurement",
      "Upholstery & Polish",
      "Delivery & Assembly",
      "Showroom Advisor",
      "Hardware & Fittings",
      "Handover QC",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_furniture_modular",
        "Custom Furniture & Modular Room Installation",
        "Furniture studios, modular kitchens & decor stores",
        "Custom Furniture Fabrication & Assembly Estimate",
        ["Site Measurement", "Modular Carpenter", "Upholstery & Polish", "Delivery & Assembly"],
        [
          [
            "Stage 1 — Laser Site Survey & Factory Build",
            [
              [
                "Dimensions Sign-off & Joinery",
                "Fabrication",
                "10:00",
                "18:00",
                [
                  ["Laser Site Measurement", "Site Measurement", "room", 2],
                  ["Custom Woodwork & Upholstery", "Upholstery & Polish", "units", 4],
                ],
              ],
            ],
          ],
          [
            "Stage 2 — Delivery, Assembly & Alignment",
            [
              [
                "On-Site Fitment & Soft-Close Check",
                "Installation",
                "09:30",
                "17:30",
                [
                  ["Delivery & Room Assembly", "Delivery & Assembly", "team", 1],
                  ["Final Alignment & Polish QC", "Handover QC", "check", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.retail_ecommerce.multiDayBlueprintPresets[0]!,
    ],
    keyModules: [
      "Custom Projects",
      "BOQ Quotations",
      "Products & Catalog",
      "Stock & Warehouses",
      "POS Billing",
    ],
  },

  children_baby_family_services: {
    businessType: "education_coaching",
    categoryId: "children_baby_family_services",
    label: "Children, Baby & Family Services",
    icon: "🧸",
    sectorBadge: "Childcare, Preschool & Family",
    summary:
      "Organize preschool activity camps, childcare schedules, kids birthday events, safety ratios, and parent sessions.",
    projectNoun: "Camp / Term Program",
    dayNoun: "Camp / Activity Day",
    sessionNoun: "Class / Care Slot",
    teamRolePresets: [
      "Center Lead",
      "Early Years Educator",
      "Childcare Caregiver",
      "Activity Coordinator",
      "Pediatric / Safety Nurse",
      "Parent Counselor",
      "Kids Event Host",
      "Admin Desk",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_kids_camp",
        "Multi-Day Kids Camp / Activity Workshop",
        "Preschools, daycare & kids activity centers",
        "Kids Summer / Holiday Camp Schedule",
        ["Center Lead", "Early Years Educator", "Activity Coordinator", "Pediatric / Safety Nurse"],
        [
          [
            "Day 1 — Storytelling, Art & Sensory Play",
            [
              [
                "Morning Creative Circle",
                "Activity Session",
                "09:30",
                "13:00",
                [
                  ["Guided Montessori & Art Lab", "Early Years Educator", "batch", 1],
                  ["Child Safety & Snack Care", "Childcare Caregiver", "staff", 2],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Music, Games & Parent Showcase",
            [
              [
                "Mini Showcase & Certificates",
                "Showcase",
                "10:00",
                "13:30",
                [["Parent Showcase & Progress Note", "Activity Coordinator", "event", 1]],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.education_coaching.multiDayBlueprintPresets[0]!,
    ],
    keyModules: [
      "Activity Schedules",
      "Appointments",
      "Fee Quotations",
      "Attendance",
      "Parent Updates",
    ],
  },

  senior_care_accessibility: {
    businessType: "healthcare_wellness",
    categoryId: "senior_care_accessibility",
    label: "Senior Care & Accessibility",
    icon: "🧓",
    sectorBadge: "Senior Care & Home Nursing",
    summary:
      "Coordinate elder care shifts, home nursing rotations, physio visits, mobility equipment setup, and family check-ins.",
    projectNoun: "Resident / Home Care Plan",
    dayNoun: "Care Day",
    sessionNoun: "Shift / Nursing Visit",
    teamRolePresets: [
      "Care Manager",
      "Geriatric Nurse",
      "Home Caregiver",
      "Physiotherapist",
      "Nutrition & Meals",
      "Mobility / Rehab Tech",
      "Emergency Escort",
      "Family Coordinator",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_senior_home_care",
        "Multi-Day Home Nursing & Mobility Care Plan",
        "Elder care agencies & assisted living centers",
        "Weekly Senior Home Nursing & Physio Estimate",
        ["Care Manager", "Geriatric Nurse", "Home Caregiver", "Physiotherapist"],
        [
          [
            "Day 1 — Geriatric Intake & Bedside Setup",
            [
              [
                "Vitals Baseline & Safety Check",
                "Care Intake",
                "09:00",
                "12:00",
                [
                  ["Nurse Vitals & Med Chart", "Geriatric Nurse", "visit", 1],
                  ["12-Hour Caregiver Shift", "Home Caregiver", "shift", 1],
                ],
              ],
            ],
          ],
          [
            "Day 2 — Mobility Physio & Family Update",
            [
              [
                "Guided Mobility & Care Review",
                "Therapy & Shift",
                "10:00",
                "18:00",
                [
                  ["Gentle Mobility Physio", "Physiotherapist", "session", 1],
                  ["Weekly Family Care Update", "Family Coordinator", "report", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.healthcare_wellness.multiDayBlueprintPresets[2]!,
    ],
    keyModules: [
      "Care Schedules",
      "Workforce Shifts",
      "Appointments",
      "Care Estimates",
      "Documents Vault",
    ],
  },

  wedding_special_occasion_businesses: {
    ...BASE_TYPE_SPECS.events_entertainment,
    categoryId: "wedding_special_occasion_businesses",
    label: "Wedding & Special Occasion Businesses",
    icon: "💒",
    sectorBadge: "Weddings & Special Occasions",
    summary:
      "Coordinate multi-day Haldi, Sangeet, Muhurtham, and Reception ops across venues, decor, hospitality, AV, and crew.",
  },

  import_export_international_trade: {
    ...BASE_TYPE_SPECS.business_professional_services,
    categoryId: "import_export_international_trade",
    label: "Import, Export & International Trade",
    icon: "🌐",
    sectorBadge: "Import, Export & Global Trade",
    summary:
      "Track export shipments, pre-shipment quality inspections, customs CHA filings, LC documentation, and freight schedules.",
    teamRolePresets: [
      "Trade Director",
      "Customs & CHA",
      "Export Documentation",
      "Sourcing & QC",
      "Container & Freight",
      "Trade Finance / LC",
      "Port Clearance",
      "Buyer Relations",
    ],
  },

  startups_innovation_emerging_businesses: {
    ...BASE_TYPE_SPECS.technology_communication,
    categoryId: "startups_innovation_emerging_businesses",
    label: "Startups, Innovation & Emerging Businesses",
    icon: "🚀",
    sectorBadge: "Startups, SaaS & Innovation",
    summary:
      "Run rapid MVP sprints, pilot deployments, onboarding workshops, product QA cycles, and enterprise customer rollouts.",
  },

  online_professionals_creator_economy: {
    ...BASE_TYPE_SPECS.media_printing_advertising,
    categoryId: "online_professionals_creator_economy",
    label: "Online Professionals & Creator Economy",
    icon: "🎙️",
    sectorBadge: "Creators, Coaches & Freelancers",
    summary:
      "Deliver sponsored content campaigns, podcast & video series, cohort workshops, brand retainers, and digital assets.",
    teamRolePresets: [
      "Creator / Host",
      "Video & Reel Editor",
      "Script & Copywriter",
      "Podcast Audio Tech",
      "Brand Partnerships",
      "Thumbnail & Design",
      "Community Manager",
      "Client Operations",
    ],
  },

  art_crafts_handmade_businesses: {
    businessType: "fashion_lifestyle",
    categoryId: "art_crafts_handmade_businesses",
    label: "Art, Crafts & Handmade Businesses",
    icon: "🎨",
    sectorBadge: "Art, Crafts & Bespoke Studio",
    summary:
      "Manage custom art commissions, pottery/craft workshops, glazing & curing stages, framing, and gift hamper batches.",
    projectNoun: "Commission / Workshop",
    dayNoun: "Craft / Firing Stage",
    sessionNoun: "Studio / Workshop Slot",
    teamRolePresets: [
      "Lead Artist / Maker",
      "Workshop Instructor",
      "Finishing & Glazing",
      "Custom Framing",
      "Gift Packing & Care",
      "Gallery & Pop-up",
      "Material Prep",
      "Order Fulfillment",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_art_commission",
        "Bespoke Art / Craft Commission & Framing",
        "Art studios, potters & handmade gift brands",
        "Custom Commission & Exhibition Prep Estimate",
        ["Lead Artist / Maker", "Finishing & Glazing", "Custom Framing", "Gift Packing & Care"],
        [
          [
            "Stage 1 — Concept Draft & Base Creation",
            [
              [
                "Artwork / Craft Fabrication",
                "Studio Work",
                "10:00",
                "17:00",
                [["Custom Handcrafted Piece", "Lead Artist / Maker", "piece", 1]],
              ],
            ],
          ],
          [
            "Stage 2 — Curing, Framing & Safe Pack",
            [
              [
                "Varnish, Frame & Crate Dispatch",
                "Finishing",
                "11:00",
                "16:00",
                [
                  ["Protective Glaze & Archival Frame", "Custom Framing", "piece", 1],
                  ["Foam-Lined Gift Crating", "Gift Packing & Care", "box", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.fashion_lifestyle.multiDayBlueprintPresets[0]!,
    ],
    keyModules: [
      "Custom Commissions",
      "Online Shop",
      "Multi-Stage Quotes",
      "Products & Stock",
      "Appointments",
    ],
  },

  industrial_commercial_specialized_services: {
    businessType: "manufacturing_industrial",
    categoryId: "industrial_commercial_specialized_services",
    label: "Industrial, Commercial & Specialized Services",
    icon: "🔧",
    sectorBadge: "Facility & Commercial Services",
    summary:
      "Manage multi-site commercial cleaning, HVAC/MEP preventive maintenance, kitchen equipment servicing, and facility audits.",
    projectNoun: "Facility Contract / Job",
    dayNoun: "Maintenance Window",
    sessionNoun: "Site Crew Slot",
    teamRolePresets: [
      "Facility Manager",
      "Commercial Cleaning",
      "HVAC & MEP Tech",
      "Commercial Kitchen Tech",
      "Pest & Hygiene",
      "Safety Audit",
      "Shift Supervisor",
      "Consumables Supply",
    ],
    multiDayBlueprintPresets: [
      makeBlueprint(
        "spec_facility_amc",
        "Commercial Facility Deep Clean & MEP Audit",
        "Facility management & commercial maintenance teams",
        "Multi-Day Commercial Site Maintenance Plan",
        ["Facility Manager", "Commercial Cleaning", "HVAC & MEP Tech", "Safety Audit"],
        [
          [
            "Day 1 — HVAC, Chiller & Electrical Check",
            [
              [
                "Preventive MEP Servicing",
                "Technical Maintenance",
                "08:00",
                "17:00",
                [["HVAC & Chiller Servicing", "HVAC & MEP Tech", "zones", 4]],
              ],
            ],
          ],
          [
            "Day 2 — Industrial Deep Clean & Hygiene Sign-off",
            [
              [
                "Floor Scrub, Duct Clean & Audit",
                "Hygiene Ops",
                "08:00",
                "16:00",
                [
                  ["Commercial Floor & Glass Clean", "Commercial Cleaning", "shift", 1],
                  ["Safety & Hygiene Compliance Sign-off", "Safety Audit", "report", 1],
                ],
              ],
            ],
          ],
        ],
      ),
      BASE_TYPE_SPECS.manufacturing_industrial.multiDayBlueprintPresets[1]!,
    ],
    keyModules: [
      "Service Jobs",
      "Facility Projects",
      "Workforce Shifts",
      "AMC Quotations",
      "Contracts Vault",
    ],
  },
};

type KeywordMatcher = {
  pattern: RegExp;
  target: string;
};

const KEYWORD_MATCHERS: readonly KeywordMatcher[] = [
  // Multi-word compound phrases checked first so they never misroute to single-word tokens
  { pattern: /\b(real\s+estate\s+photo|food\s+photo|product\s+photo|pet\s+photo|event\s+photo|wedding\s+photo|wedding\s+video|pre-?wedding)/i, target: "photography_videography" },
  { pattern: /\b(car\s+rent|bike\s+rent|vehicle\s+rent|camera\s+rent|equipment\s+rent|tool\s+rent|furniture\s+rent|party\s+supply\s+rent)/i, target: "rentals_leasing" },
  { pattern: /\b(wedding\s+cater|event\s+cater|corporate\s+cater|food\s+deliver|meal\s+subscription)/i, target: "food_beverage" },
  { pattern: /\b(pharma(?:ceutical)?\s+(?:distribut|suppl|wholesal)|chemical\s+(?:distribut|suppl)|cold[\s-]+chain)/i, target: "chemical_pharma_distribution" },
  { pattern: /\b(bridal\s+jewel|wedding\s+jewel)/i, target: "jewelry_accessories" },
  { pattern: /\b(bridal\s+wear|wedding\s+cloth|ethnic\s+wear|saree\s+store)/i, target: "fashion_lifestyle" },
  { pattern: /\b(bridal\s+makeup|makeup\s+artist|beauty\s+academy)/i, target: "beauty_personal_care" },

  // Refined 50-category keywords (checked before coarse baseTypes)
  { pattern: /\b(gym|fitness|yoga|pilates|crossfit|martial|karate|boxing|sports?\s+academ|personal\s+train)/i, target: "sports_fitness_wellness" },
  { pattern: /\b(senior\s*care|elder\s*care|assisted\s+living|home\s+nursing|geriatric)/i, target: "senior_care_accessibility" },
  { pattern: /\b(preschool|daycare|childcare|play\s*school|baby\s+product|kids?\s+activit)/i, target: "children_baby_family_services" },
  { pattern: /\b(solar|wind\s+energy|hydropower|renewable|ev\s+charg|battery\s+storage|inverter|ups\s+system)/i, target: "energy_power_renewables" },
  { pattern: /\b(waste|recycl|e-?waste|water\s+treatment|sewage|environment)/i, target: "environment_waste_recycling" },
  { pattern: /\b(security|cctv|surveillance|fire\s+safety|fire\s+protect|alarm\s+system|guard\s+service)/i, target: "security_safety_services" },
  { pattern: /\b(logistics|courier|packers\s+and\s+movers|movers|freight|cargo|trucking|last-?mile|fleet\s+manage)/i, target: "transport_logistics_delivery" },
  { pattern: /\b(marine|shipping\s+compan|ship\s+manage|aviation|aircraft|vessel|port\s+service)/i, target: "marine_shipping_aviation" },
  { pattern: /\b(electronics?\s+retail|mobile\s+phone|smartphone|laptop\s+repair|computer\s+store|home\s+appliance)/i, target: "electronics_technology_retail" },
  { pattern: /\b(wholesale|distribut|stockist|c&f\s+agent)/i, target: "wholesale_distribution_supply" },
  { pattern: /\b(e-?commerce|d2c|dropship|online\s+store|marketplace\s+seller)/i, target: "e_commerce_online_businesses" },
  { pattern: /\b(furniture|mattress|curtain|modular\s+kitchen|home\s+decor|upholstery)/i, target: "furniture_home_decor_lifestyle" },
  { pattern: /\b(recruitment|staffing|hr\s+consult|payroll\s+manage|manpower)/i, target: "human_resources_employment" },
  { pattern: /\b(import|export|customs\s+consult|international\s+trad)/i, target: "import_export_international_trade" },
  { pattern: /\b(telecom|isp|broadband|fiber\s+internet|cable\s+tv|dth)/i, target: "telecommunications_connectivity" },
  { pattern: /\b(startup|saas\s+compan|ai\s+compan|venture|incubator)/i, target: "startups_innovation_emerging_businesses" },
  { pattern: /\b(creator|youtuber|podcaster|influencer|freelancer|streamer|blogger)/i, target: "online_professionals_creator_economy" },
  { pattern: /\b(handicraft|handmade|pottery|ceramic|sculptor|art\s+workshop|art\s+galler)/i, target: "art_crafts_handmade_businesses" },
  { pattern: /\b(facility\s+manage|commercial\s+clean|industrial\s+clean|industrial\s+repair)/i, target: "industrial_commercial_specialized_services" },
  { pattern: /\b(calibration|testing\s+and\s+inspect|geotechnical|surveying|laboratory\s+service)/i, target: "science_engineering_technical_services" },
  { pattern: /\b(mining|quarry|granite\s+min|marble\s+min|mineral)/i, target: "mining_minerals_natural_resources" },
  { pattern: /\b(laundry|dry\s+clean|ironing|babysitting|errand)/i, target: "personal_local_services" },
  { pattern: /\b(real\s+estate\s+broker|property\s+manage|property\s+consult|apartment\s+sale|villa\s+sale|co-?working)/i, target: "real_estate_property" },
  { pattern: /\b(civil\s+contract|building\s+contract|road\s+construct|bridge\s+construct|infrastructure)/i, target: "construction_building_infrastructure" },
  { pattern: /\b(wedding\s+planner|marriage\s+hall|convention\s+hall|wedding\s+venue|destination\s+wedding)/i, target: "wedding_special_occasion_businesses" },

  // Core 28 business types keywords
  { pattern: /\b(photo|video|cinemat|candid|album|drone\s+photo|wedding\s+film|editing\s+studio)/i, target: "photography_videography" },
  { pattern: /\b(salon|beauty\s+parl|spa|mehendi|hair\s+styl|nail\s+studio|tattoo|skin\s+care)/i, target: "beauty_personal_care" },
  { pattern: /\b(dental|dentist|clinic|hospital|doctor|physician|surgeon|physio|ayurved|homeopathy|pathology|radiology|diagnostic|medical|health)/i, target: "healthcare_wellness" },
  { pattern: /\b(cater|restaurant|cafe|coffee\s+shop|bakery|sweet\s+shop|cloud\s+kitchen|tiffin|food|bistro|dining|beverage)/i, target: "food_beverage" },
  { pattern: /\b(event|banquet|decor|stage|dj\s+service|sound\s+system|lighting\s+service|anchor|concert|exhibition)/i, target: "events_entertainment" },
  { pattern: /\b(auto|garage|car\s+service|bike\s+service|mechanic|denting|detailing|tyre|showroom|vehicle)/i, target: "automotive" },
  { pattern: /\b(jewel|goldsmith|diamond|platinum|gold\s+buyer|bullion|gemstone)/i, target: "jewelry_accessories" },
  { pattern: /\b(construct|builder|architect|interior\s+design|renovation|real\s+estate|property)/i, target: "real_estate_construction" },
  { pattern: /\b(school|college|university|coaching|tuition|tutor|academy|training|edtech|institute)/i, target: "education_coaching" },
  { pattern: /\b(law\s+firm|legal|advocate|lawyer|notary|paralegal|compliance|trademark|patent)/i, target: "legal_notary_compliance" },
  { pattern: /\b(chartered\s+accountant|\bca\b|tax\s+consult|gst\s+consult|audit|accounting|consulting|advisory)/i, target: "business_professional_services" },
  { pattern: /\b(bank|loan|insurance|wealth|fintech|nbfc|mutual\s+fund|stockbrok|forex)/i, target: "finance_banking" },
  { pattern: /\b(software|web\s+dev|app\s+dev|it\s+consult|managed\s+it|cloud|cybersecurity|networking)/i, target: "technology_communication" },
  { pattern: /\b(digital\s+market|seo|advertising|branding|graphic\s+design|printing|signage|media\s+buy|pr\s+agenc)/i, target: "media_printing_advertising" },
  { pattern: /\b(hardware\s+store|cement|steel\s+dealer|tiles|granite|bricks|building\s+material)/i, target: "building_materials_hardware" },
  { pattern: /\b(publish|book\s*store|stationery|office\s+suppl)/i, target: "publishing_stationery" },
  { pattern: /\b(boutique|tailor|fashion|apparel|clothing|saree|garment|footwear)/i, target: "fashion_lifestyle" },
  { pattern: /\b(veterinar|pet\s+groom|pet\s+shop|pet\s+board|pet\s+train|aquarium|nursery|landscap)/i, target: "pets_agriculture_nature" },
  { pattern: /\b(rental|leasing)/i, target: "rentals_leasing" },
  { pattern: /\b(plumb|electri|carpenter|painter|ac\s+repair|appliance\s+repair|pest\s+control|deep\s+clean|handyman|home\s+repair)/i, target: "home_services_repairs" },
  { pattern: /\b(temple|priest|purohit|pandit|pooja|puja|astrolog|vastu|numerolog|spiritual|meditation)/i, target: "religious_astrological_spiritual" },
  { pattern: /\b(government|municipal|public\s+sector|ngo|charitable\s+trust|non-?profit|civic|permit)/i, target: "government_public_services" },
  { pattern: /\b(farm|agri|crop|dairy|poultry|aquaculture|irrigation|tractor|horticulture|seed\s+dealer)/i, target: "farming_rural_agritech" },
  { pattern: /\b(pharma|chemist|chemical|msds|cold\s+chain|medical\s+store)/i, target: "chemical_pharma_distribution" },
  { pattern: /\b(factory|manufactur|plant|oem|fabrication|machinery|industrial)/i, target: "manufacturing_industrial" },
  { pattern: /\b(travel|tour|hotel|resort|homestay|guest\s+house|visa|ticketing|hospitality)/i, target: "travel_tourism" },
  { pattern: /\b(retail|supermarket|hypermarket|grocery|kirana|department\s+store|general\s+store)/i, target: "retail_ecommerce" },
];

function resolveSpecByKey(key: string): BusinessCategorySpecialisation | null {
  const clean = key.trim().toLowerCase();
  if (!clean) return null;

  const refined = INDUSTRY_CATEGORY_REFINEMENTS[clean];
  if (refined) return refined;

  if (isBusinessTypeId(clean)) {
    return BASE_TYPE_SPECS[clean];
  }

  const dirCat = INDUSTRY_CATEGORIES.find(
    (c) => c.id === clean || c.label.toLowerCase() === clean,
  );
  if (dirCat) {
    const dirRefined = INDUSTRY_CATEGORY_REFINEMENTS[dirCat.id];
    if (dirRefined) return dirRefined;
    const base = isBusinessTypeId(dirCat.baseType) ? dirCat.baseType : "custom";
    const baseSpec = BASE_TYPE_SPECS[base];
    return {
      ...baseSpec,
      categoryId: dirCat.id,
      label: dirCat.label,
      icon: dirCat.icon,
    };
  }

  return null;
}

function matchKeywordTarget(text: string): BusinessCategorySpecialisation | null {
  const clean = text.trim();
  if (!clean) return null;

  const direct = resolveSpecByKey(clean);
  if (direct) return direct;

  for (const matcher of KEYWORD_MATCHERS) {
    if (matcher.pattern.test(clean)) {
      const hit = resolveSpecByKey(matcher.target);
      if (hit) return hit;
    }
  }

  // Fallback check against 50-directory subcategory labels/items
  const lower = clean.toLowerCase();
  for (const cat of INDUSTRY_CATEGORIES) {
    for (const sub of cat.subcategories) {
      if (
        sub.label.toLowerCase() === lower ||
        sub.id === lower ||
        (sub.items ?? []).some((it) => it.toLowerCase() === lower)
      ) {
        return resolveSpecByKey(cat.id);
      }
    }
  }

  return null;
}

/**
 * Resolves the specialised workspace config for any combination of `businessType`
 * (one of the 28 BUSINESS_TYPE_IDS) and `industryCategory` (one of the 50 INDUSTRY_CATEGORIES
 * or freeform industry keywords). Always safely falls back to `custom`.
 */
export function getCategorySpecialisation(
  businessType?: string | null,
  industryCategory?: string | null,
): BusinessCategorySpecialisation {
  const rawType = (businessType ?? "").trim().toLowerCase();
  const rawCat = (industryCategory ?? "").trim();

  // 1. Check industryCategory first (50-category ID, label, or keyword) so coarse baseTypes
  // like `healthcare_wellness` -> `sports_fitness_wellness` or `custom` -> "Dental Clinic" refine accurately.
  if (rawCat) {
    const catHit = matchKeywordTarget(rawCat);
    if (catHit && catHit.categoryId !== "other_custom_business_types") {
      // Preserve explicit non-custom businessType when industryCategory is a refinement of it or unknown
      const isGenericCustomHit =
        catHit.businessType === "custom" &&
        catHit.categoryId === "custom" &&
        rawType &&
        rawType !== "custom";
      if (!isGenericCustomHit) {
        return catHit;
      }
    }
  }

  // 2. Match explicit businessType (exact ID or keyword fallback)
  if (rawType) {
    const typeHit = isBusinessTypeId(rawType) ? BASE_TYPE_SPECS[rawType] : matchKeywordTarget(rawType);
    if (typeHit) return typeHit;
  }

  // 3. Safe custom fallback using business-types metadata consistency
  const fallback = getBusinessType("custom");
  return {
    ...BASE_TYPE_SPECS.custom,
    icon: fallback.icon,
    label: fallback.label,
  };
}

/** Finds a blueprint across the category's specialised presets and universal blueprints. */
export function findBlueprintForCategory(
  blueprintId: string,
  spec: BusinessCategorySpecialisation,
): UniversalMultiSessionBlueprint {
  return (
    spec.multiDayBlueprintPresets.find((b) => b.id === blueprintId) ??
    UNIVERSAL_MULTI_DAY_PRESETS.find((b) => b.id === blueprintId) ??
    spec.multiDayBlueprintPresets[0] ??
    UNIVERSAL_MULTI_DAY_PRESETS[UNIVERSAL_MULTI_DAY_PRESETS.length - 1]!
  );
}

/**
 * Converts any `UniversalMultiSessionBlueprint` (specialised category preset or universal template)
 * into editable `MultiSessionDraftDay[]` compatible with `MultiSessionQuoteBuilder`.
 */
export function createDraftDaysFromSpecBlueprint(
  blueprint: UniversalMultiSessionBlueprint,
  startDate?: string,
): MultiSessionDraftDay[] {
  const startMs =
    startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? Date.parse(`${startDate}T00:00:00Z`) : NaN;
  return blueprint.days.map((d, dIdx) => {
    const dayDate = Number.isFinite(startMs)
      ? new Date(startMs + dIdx * 86_400_000).toISOString().slice(0, 10)
      : "";
    return {
      id: nextDraftUid("day"),
      dayNumber: dIdx + 1,
      dayLabel: d.dayLabel,
      dayDate,
      location: "",
      sessions: d.sessions.map((s) => ({
        id: nextDraftUid("ses"),
        sessionName: s.sessionName,
        sessionType: s.sessionType,
        startTime: s.startTime,
        endTime: s.endTime,
        location: "",
        notes: "",
        lines: s.services.map((svc) => ({
          id: nextDraftUid("ln"),
          name: svc.name,
          serviceRole: svc.serviceRole,
          description: "",
          qty: String(svc.qty),
          unit: svc.unit,
          price: "",
          estimatedCost: "",
          tax: "18",
          productId: null,
          assignedStaffIds: [],
          assignedStaffNames: [],
          resources: [],
        })),
      })),
    };
  });
}
