// Pure universal business operations rules:
// - Asset & kit time-overlap conflict detection (prevents double-booking equipment!)
// - Document/contract expiry status alerts
// - All 24 multi-industry operational workspace blueprints & multi-category merger

export interface TimeWindow {
  startAt: string;
  endAt: string;
}

export interface AllocationRecord extends TimeWindow {
  id: string;
  assetId: string;
  status: string;
}

const ACTIVE_ALLOC_STATUSES = new Set(["reserved", "checked_out"]);

/** Strict half-open interval overlap check: [aStart, aEnd) overlaps [bStart, bEnd). */
export function hasTimeOverlap(a: TimeWindow, b: TimeWindow): boolean {
  const aS = new Date(a.startAt).getTime();
  const aE = new Date(a.endAt).getTime();
  const bS = new Date(b.startAt).getTime();
  const bE = new Date(b.endAt).getTime();
  if (![aS, aE, bS, bE].every(Number.isFinite) || aE <= aS || bE <= bS) return false;
  return aS < bE && bS < aE;
}

/** Returns conflicting active allocations for a single individually-tracked asset. */
export function findAssetConflicts(
  assetId: string,
  window: TimeWindow,
  existing: AllocationRecord[],
  ignoreAllocationId?: string,
): AllocationRecord[] {
  return existing.filter(
    (rec) =>
      rec.assetId === assetId &&
      rec.id !== ignoreAllocationId &&
      ACTIVE_ALLOC_STATUSES.has(rec.status) &&
      hasTimeOverlap(window, rec),
  );
}

/** Checks EVERY component asset in an equipment kit for overlap conflicts. */
export function findKitConflicts(
  assetIds: string[],
  window: TimeWindow,
  existing: AllocationRecord[],
): { ok: boolean; conflictingAssetIds: string[] } {
  const conflicting: string[] = [];
  for (const id of assetIds) {
    if (findAssetConflicts(id, window, existing).length > 0) {
      conflicting.push(id);
    }
  }
  return { ok: conflicting.length === 0, conflictingAssetIds: conflicting };
}

export type ExpiryState = "none" | "valid" | "expiring_soon" | "expired";

export function getDocumentExpiryState(
  expiresOn: string | null | undefined,
  warningDays = 30,
  todayIso = new Date().toISOString().slice(0, 10),
): ExpiryState {
  if (!expiresOn) return "none";
  const exp = new Date(`${expiresOn}T00:00:00Z`).getTime();
  const today = new Date(`${todayIso}T00:00:00Z`).getTime();
  if (!Number.isFinite(exp) || !Number.isFinite(today)) return "none";
  if (exp < today) return "expired";
  const diffDays = (exp - today) / 86_400_000;
  return diffDays <= warningDays ? "expiring_soon" : "valid";
}

export interface IndustryBlueprint {
  key: string;
  label: string;
  group: string;
  icon: string;
  modules: string[];
  workflowStages: string[];
  dashboardCards: string[];
  assetCategories: string[];
  privacyNote?: string;
}

/** Complete 24-industry operational blueprint directory (A through X). */
export const INDUSTRY_BLUEPRINTS: IndustryBlueprint[] = [
  {
    key: "photography",
    label: "Photography & Videography",
    group: "Creative",
    icon: "Camera",
    modules: ["shoots", "projects", "universal_workspace", "quotes", "invoices", "landing"],
    workflowStages: ["Enquiry", "Booked", "Shoot", "Editing", "Approval", "Delivered"],
    dashboardCards: ["Enquiries", "Shoots", "Projects", "Team", "Equipment", "Editing", "Delivery"],
    assetCategories: ["Camera", "Lens", "Drone", "Lighting", "Audio", "Gimbal"],
  },
  {
    key: "restaurant",
    label: "Restaurants, Cafes & Food",
    group: "Hospitality",
    icon: "UtensilsCrossed",
    modules: [
      "pos_floor",
      "pos_billing",
      "kds_kot",
      "kds_bot",
      "reservations",
      "recipes_reports",
      "loyalty",
    ],
    workflowStages: ["Seated", "Ordered", "Preparing", "Ready", "Served", "Paid"],
    dashboardCards: ["Tables", "Orders", "KOT", "Kitchen", "Menu", "Inventory"],
    assetCategories: ["Kitchen Equipment", "Oven", "Freezer", "Espresso Machine"],
  },
  {
    key: "retail",
    label: "Retail, Supermarkets & Wholesale",
    group: "Commerce",
    icon: "ShoppingCart",
    modules: [
      "pos_billing",
      "products",
      "stock",
      "suppliers",
      "purchase_orders",
      "invoices",
      "loyalty",
    ],
    workflowStages: ["Stock In", "Shelved", "Sold", "Returned", "Audited"],
    dashboardCards: ["POS", "Products", "Stock", "Purchases", "Suppliers", "Sales"],
    assetCategories: ["Barcode Scanner", "POS Terminal", "Weighing Scale"],
  },
  {
    key: "salon",
    label: "Salons, Spas & Beauty",
    group: "Wellness",
    icon: "Scissors",
    modules: ["appointments", "calendars", "queue", "loyalty", "pos_billing", "invoices"],
    workflowStages: ["Booked", "Checked In", "In Service", "Paid", "Rebooking"],
    dashboardCards: ["Appointments", "Services", "Customers", "Staff", "Chairs", "Commissions"],
    assetCategories: ["Salon Chair", "Therapy Bed", "Steamer", "Laser Unit"],
  },
  {
    key: "clinic",
    label: "Clinics, Hospitals & Healthcare",
    group: "Healthcare",
    icon: "Stethoscope",
    modules: ["appointments", "calendars", "queue", "invoices", "universal_workspace"],
    workflowStages: ["Registered", "Waiting", "Consultation", "Billed", "Follow-up"],
    dashboardCards: ["Appointments", "Doctors", "Patients", "Queue", "Rooms", "Billing"],
    assetCategories: ["Diagnostic Device", "Consultation Room", "Monitor"],
    privacyNote: "Clinical records must stay strictly restricted outside ordinary marketing CRM.",
  },
  {
    key: "education",
    label: "Schools, Colleges & Coaching",
    group: "Education",
    icon: "GraduationCap",
    modules: ["customers", "attendance", "invoices", "universal_workspace", "campaigns"],
    workflowStages: ["Enquiry", "Admission", "Enrolled", "Exam", "Certified"],
    dashboardCards: ["Admissions", "Students", "Batches", "Teachers", "Attendance", "Fees"],
    assetCategories: ["Classroom", "Projector", "Lab Computer"],
  },
  {
    key: "gym",
    label: "Gyms, Fitness & Sports",
    group: "Fitness",
    icon: "Dumbbell",
    modules: ["attendance", "loyalty", "appointments", "invoices", "universal_workspace"],
    workflowStages: ["Trial", "Active Member", "Renewing", "Expired"],
    dashboardCards: ["Members", "Plans", "Trainers", "Classes", "Attendance", "Equipment"],
    assetCategories: ["Treadmill", "Squat Rack", "Rowing Machine", "Studio Room"],
  },
  {
    key: "hotel",
    label: "Hotels, Resorts & Lodges",
    group: "Hospitality",
    icon: "Hotel",
    modules: ["rooms", "pos_billing", "invoices", "universal_workspace", "campaigns"],
    workflowStages: ["Reserved", "Checked In", "Housekeeping", "Checked Out", "Settled"],
    dashboardCards: ["Reservations", "Rooms", "Guests", "Housekeeping", "Room Service", "Revenue"],
    assetCategories: ["Room Asset", "AC Unit", "TV", "Linen Cart"],
  },
  {
    key: "automobile",
    label: "Automobile Dealerships & Service",
    group: "Automotive",
    icon: "Car",
    modules: ["appointments", "stock", "invoices", "universal_workspace", "quotes"],
    workflowStages: ["Booked", "Job Card", "Estimate Approved", "Repairing", "QC", "Delivered"],
    dashboardCards: ["Bookings", "Job Cards", "Technicians", "Bays", "Parts", "Invoices"],
    assetCategories: ["Service Bay", "Diagnostic Tool", "Lift", "Compressor"],
  },
  {
    key: "events",
    label: "Event Management & Weddings",
    group: "Events",
    icon: "PartyPopper",
    modules: ["projects", "quotes", "invoices", "universal_workspace", "landing"],
    workflowStages: ["Enquiry", "Proposal", "Booked", "Planning", "Execution", "Closed"],
    dashboardCards: ["Enquiries", "Venues", "Vendors", "Team", "Equipment", "Budget"],
    assetCategories: ["Stage", "Sound System", "Lighting Rig", "Generator"],
  },
  {
    key: "real_estate",
    label: "Real Estate & Property",
    group: "Property",
    icon: "Building2",
    modules: ["crm", "appointments", "quotes", "invoices", "universal_workspace"],
    workflowStages: ["Lead", "Site Visit", "Negotiation", "Booked", "Agreement", "Closed"],
    dashboardCards: ["Listings", "Leads", "Site Visits", "Deals", "Agreements", "Commissions"],
    assetCategories: ["Property Unit", "Model Flat", "Keys"],
  },
  {
    key: "travel",
    label: "Travel & Tourism",
    group: "Travel",
    icon: "Plane",
    modules: ["crm", "quotes", "invoices", "universal_workspace", "landing"],
    workflowStages: ["Enquiry", "Itinerary", "Confirmed", "Executing", "Completed"],
    dashboardCards: ["Enquiries", "Packages", "Itineraries", "Guides", "Transport", "Bookings"],
    assetCategories: ["Tour Bus", "SUV", "Luggage Kit"],
  },
  {
    key: "professional",
    label: "Professional Services & Consultants",
    group: "Services",
    icon: "Briefcase",
    modules: ["crm", "appointments", "projects", "quotes", "invoices", "universal_workspace"],
    workflowStages: ["Enquiry", "Proposal", "Contract", "Delivery", "Invoiced"],
    dashboardCards: ["Clients", "Engagements", "Tasks", "Documents", "Timesheets", "Invoices"],
    assetCategories: ["Laptop", "Meeting Room", "Token Key"],
  },
  {
    key: "agency",
    label: "Digital Marketing & IT Agencies",
    group: "Services",
    icon: "Megaphone",
    modules: [
      "projects",
      "campaigns",
      "content_calendar",
      "crm",
      "invoices",
      "universal_workspace",
    ],
    workflowStages: ["Onboarding", "Strategy", "Execution", "Approval", "Reporting"],
    dashboardCards: ["Clients", "Projects", "Campaigns", "Calendar", "Approvals", "MRR"],
    assetCategories: ["Workstation", "Camera Kit", "Test Device"],
  },
  {
    key: "home_services",
    label: "Home & Field Services",
    group: "Field",
    icon: "Wrench",
    modules: ["appointments", "quotes", "invoices", "stock", "universal_workspace"],
    workflowStages: ["Booked", "Dispatched", "In Progress", "Completed", "Paid"],
    dashboardCards: ["Bookings", "Jobs", "Technicians", "Materials", "Invoices", "Warranty"],
    assetCategories: ["Power Drill", "Ladder", "Vacuum", "Manifold Gauge"],
  },
  {
    key: "construction",
    label: "Construction & Interior Design",
    group: "Property",
    icon: "HardHat",
    modules: [
      "projects",
      "purchase_orders",
      "suppliers",
      "stock",
      "invoices",
      "universal_workspace",
    ],
    workflowStages: ["Drawing", "BOQ", "In Progress", "Inspection", "Handover"],
    dashboardCards: ["Projects", "Sites", "Workers", "Materials", "Equipment", "Milestones"],
    assetCategories: ["Mixer", "Scaffolding", "Laser Level", "Generator"],
  },
  {
    key: "agriculture",
    label: "Agriculture & Farm Supply",
    group: "Industrial",
    icon: "Tractor",
    modules: [
      "products",
      "stock",
      "suppliers",
      "purchase_orders",
      "invoices",
      "universal_workspace",
    ],
    workflowStages: ["Stock In", "Order", "Dispatched", "Delivered", "Settled"],
    dashboardCards: ["Seeds", "Fertilizers", "Equipment", "Suppliers", "Orders", "Stock"],
    assetCategories: ["Tractor", "Sprayer", "Harvester", "Pump"],
  },
  {
    key: "logistics",
    label: "Logistics & Transport",
    group: "Industrial",
    icon: "Truck",
    modules: ["universal_workspace", "invoices", "customers", "attendance"],
    workflowStages: ["Booked", "Pickup", "In Transit", "Delivered", "POD Verified"],
    dashboardCards: ["Shipments", "Fleet", "Drivers", "Routes", "Fuel", "POD"],
    assetCategories: ["Truck", "Van", "Pallet Jack", "GPS Tracker"],
  },
  {
    key: "laundry",
    label: "Laundry & Dry Cleaning",
    group: "Local",
    icon: "Shirt",
    modules: ["universal_workspace", "pos_billing", "invoices", "loyalty"],
    workflowStages: ["Received", "Tagged", "Washing", "Ironing", "Ready", "Delivered"],
    dashboardCards: ["Orders", "Tagged Items", "Machines", "Pickups", "Ready", "Billing"],
    assetCategories: ["Washer", "Dryer", "Steam Press", "Van"],
  },
  {
    key: "pet_vet",
    label: "Pet Shops & Veterinary",
    group: "Healthcare",
    icon: "PawPrint",
    modules: ["appointments", "products", "stock", "invoices", "universal_workspace"],
    workflowStages: ["Scheduled", "Checked In", "Treated", "Billed", "Reminder"],
    dashboardCards: ["Pets", "Appointments", "Grooming", "Vaccines", "Stock", "Billing"],
    assetCategories: ["Grooming Table", "Cage", "Clipper"],
  },
  {
    key: "rental",
    label: "Rental Businesses",
    group: "Commerce",
    icon: "KeyRound",
    modules: ["universal_workspace", "quotes", "invoices", "customers"],
    workflowStages: ["Reserved", "Checked Out", "Returned", "Inspected", "Settled"],
    dashboardCards: ["Assets", "Reservations", "Checkouts", "Returns", "Deposits", "Income"],
    assetCategories: ["Rental Unit", "Accessory Kit", "Transport Case"],
  },
  {
    key: "manufacturing",
    label: "Manufacturing & Wholesale",
    group: "Industrial",
    icon: "Factory",
    modules: [
      "products",
      "stock",
      "warehouses",
      "suppliers",
      "purchase_orders",
      "universal_workspace",
    ],
    workflowStages: ["Raw Stock", "Production", "QC", "Finished Stock", "Dispatched"],
    dashboardCards: ["BOM", "Production", "Machines", "QC", "Warehouses", "Dispatch"],
    assetCategories: ["CNC Machine", "Press", "Mould", "Forklift"],
  },
  {
    key: "printing",
    label: "Printing & Custom Production",
    group: "Creative",
    icon: "Printer",
    modules: ["universal_workspace", "quotes", "invoices", "stock"],
    workflowStages: ["Order", "Artwork", "Approved", "Printing", "QC", "Delivered"],
    dashboardCards: ["Orders", "Proofs", "Machines", "Materials", "Reprints", "Delivery"],
    assetCategories: ["Offset Press", "Digital Printer", "Cutter", "Laminator"],
  },
  {
    key: "coworking",
    label: "Coworking & Memberships",
    group: "Property",
    icon: "Building",
    modules: ["appointments", "invoices", "loyalty", "universal_workspace"],
    workflowStages: ["Lead", "Tour", "Active Member", "Renewing", "Closed"],
    dashboardCards: ["Members", "Desks", "Meeting Rooms", "Plans", "Invoices", "Usage"],
    assetCategories: ["Dedicated Desk", "Cabin", "Conference Room", "Projector"],
  },
];

/** Merges modules, dashboard cards, and asset categories across MULTIPLE selected industries. */
export function mergeBlueprintsForCategories(keys: string[]): {
  modules: string[];
  dashboardCards: string[];
  assetCategories: string[];
} {
  const picked = INDUSTRY_BLUEPRINTS.filter((b) => keys.includes(b.key));
  const src = picked.length > 0 ? picked : [INDUSTRY_BLUEPRINTS[0]!];
  return {
    modules: [...new Set(src.flatMap((b) => b.modules))],
    dashboardCards: [...new Set(src.flatMap((b) => b.dashboardCards))],
    assetCategories: [...new Set(src.flatMap((b) => b.assetCategories))],
  };
}
