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

export interface BlueprintAssetHints {
  assetCodeExample: string;
  assetNameExample: string;
  defaultCategory: string;
  kitNameExample: string;
  maintenanceExample: string;
  docTitleExample: string;
  itemLabelSingular: string;
  itemLabelPlural: string;
  showShootsLinker: boolean;
}

const BLUEPRINT_HINTS: Record<string, BlueprintAssetHints> = {
  photography: {
    assetCodeExample: "CAM-01",
    assetNameExample: "Sony FX3 Cinema Body",
    defaultCategory: "Camera",
    kitNameExample: "Wedding Cinema Kit",
    maintenanceExample: "Sensor cleaning & firmware update",
    docTitleExample: "Wedding Shoot & Album Agreement",
    itemLabelSingular: "Camera / Gear",
    itemLabelPlural: "Camera Equipment & Kits",
    showShootsLinker: true,
  },
  salon: {
    assetCodeExample: "CHR-01",
    assetNameExample: "Hydraulic Styling Chair",
    defaultCategory: "Salon Chair",
    kitNameExample: "Bridal Hair & Makeup Kit",
    maintenanceExample: "Steamer descaling & chair service",
    docTitleExample: "Bridal Package Booking Agreement",
    itemLabelSingular: "Equipment / Chair",
    itemLabelPlural: "Salon Equipment & Kits",
    showShootsLinker: false,
  },
  clinic: {
    assetCodeExample: "DEV-01",
    assetNameExample: "Digital Dental X-Ray Unit",
    defaultCategory: "Diagnostic Device",
    kitNameExample: "OPD Diagnostic Kit",
    maintenanceExample: "Annual calibration & sterile check",
    docTitleExample: "Patient Consent & Care Form",
    itemLabelSingular: "Device / Room",
    itemLabelPlural: "Clinical Equipment & Kits",
    showShootsLinker: false,
  },
  restaurant: {
    assetCodeExample: "KTC-01",
    assetNameExample: "Commercial Deck Oven",
    defaultCategory: "Kitchen Equipment",
    kitNameExample: "Outdoor Live Catering Rig",
    maintenanceExample: "Burner service & hood cleaning",
    docTitleExample: "Banquet Catering Contract",
    itemLabelSingular: "Kitchen Asset",
    itemLabelPlural: "Kitchen Equipment & Kits",
    showShootsLinker: false,
  },
  retail: {
    assetCodeExample: "POS-01",
    assetNameExample: "Counter Barcode Terminal",
    defaultCategory: "POS Terminal",
    kitNameExample: "Pop-Up Store Billing Kit",
    maintenanceExample: "Thermal head cleaning & calibration",
    docTitleExample: "Supplier / Wholesale Agreement",
    itemLabelSingular: "Store Asset",
    itemLabelPlural: "Store Equipment & Kits",
    showShootsLinker: false,
  },
  gym: {
    assetCodeExample: "FIT-01",
    assetNameExample: "Commercial Treadmill Pro",
    defaultCategory: "Treadmill",
    kitNameExample: "Outdoor Bootcamp Kit",
    maintenanceExample: "Belt tension & lubrication service",
    docTitleExample: "Member Liability Waiver",
    itemLabelSingular: "Gym Machine / Studio",
    itemLabelPlural: "Gym Equipment & Kits",
    showShootsLinker: false,
  },
  hotel: {
    assetCodeExample: "RM-101",
    assetNameExample: "Split Inverter AC Unit",
    defaultCategory: "Room Asset",
    kitNameExample: "Banquet Conference AV Kit",
    maintenanceExample: "Filter clean & room inspection",
    docTitleExample: "Corporate Group Stay Contract",
    itemLabelSingular: "Property Asset",
    itemLabelPlural: "Property Equipment & Kits",
    showShootsLinker: false,
  },
  education: {
    assetCodeExample: "LAB-01",
    assetNameExample: "Smart Interactive Board",
    defaultCategory: "Classroom",
    kitNameExample: "Science Workshop Lab Kit",
    maintenanceExample: "Projector lamp check & calibration",
    docTitleExample: "Student Enrollment & Fee Policy",
    itemLabelSingular: "Classroom / Lab Asset",
    itemLabelPlural: "Classroom Equipment & Kits",
    showShootsLinker: false,
  },
  automobile: {
    assetCodeExample: "BAY-01",
    assetNameExample: "2-Post Hydraulic Lift",
    defaultCategory: "Service Bay",
    kitNameExample: "Mobile Breakdown Tool Kit",
    maintenanceExample: "Hydraulic seal & pressure check",
    docTitleExample: "Vehicle Service Authorization",
    itemLabelSingular: "Bay / Tool",
    itemLabelPlural: "Workshop Equipment & Kits",
    showShootsLinker: false,
  },
  events: {
    assetCodeExample: "AV-01",
    assetNameExample: "Line Array Speaker Pair",
    defaultCategory: "Sound System",
    kitNameExample: "Sangeet Sound & Truss Kit",
    maintenanceExample: "Amp load check & truss inspection",
    docTitleExample: "Event Production & Venue Contract",
    itemLabelSingular: "Event Gear / Rig",
    itemLabelPlural: "Event Equipment & Kits",
    showShootsLinker: true,
  },
  real_estate: {
    assetCodeExample: "UNT-01",
    assetNameExample: "Model Flat Smart Lock Set",
    defaultCategory: "Property Unit",
    kitNameExample: "Site Open-House Kit",
    maintenanceExample: "Site signage & lock inspection",
    docTitleExample: "Property Brokerage Mandate",
    itemLabelSingular: "Site / Property Asset",
    itemLabelPlural: "Property Equipment & Kits",
    showShootsLinker: false,
  },
  construction: {
    assetCodeExample: "EQP-01",
    assetNameExample: "Bosch Rotary Laser Level",
    defaultCategory: "Laser Level",
    kitNameExample: "Site Survey & Framing Kit",
    maintenanceExample: "Generator oil & level calibration",
    docTitleExample: "Subcontractor BOQ & Work Agreement",
    itemLabelSingular: "Site Machinery / Tool",
    itemLabelPlural: "Site Equipment & Kits",
    showShootsLinker: false,
  },
  pet_vet: {
    assetCodeExample: "VET-01",
    assetNameExample: "Hydraulic Grooming Table",
    defaultCategory: "Grooming Table",
    kitNameExample: "Mobile Vaccination Kit",
    maintenanceExample: "Clipper blade sharpening & sanitize",
    docTitleExample: "Pet Boarding & Surgical Consent",
    itemLabelSingular: "Clinic / Grooming Asset",
    itemLabelPlural: "Vet Equipment & Kits",
    showShootsLinker: false,
  },
  printing: {
    assetCodeExample: "PRT-01",
    assetNameExample: "Ricoh Production Color Press",
    defaultCategory: "Digital Printer",
    kitNameExample: "Event Banner & Lamination Kit",
    maintenanceExample: "Drum replacement & color calibration",
    docTitleExample: "Print Proof Approval & Run Order",
    itemLabelSingular: "Press / Finishing Asset",
    itemLabelPlural: "Print Equipment & Kits",
    showShootsLinker: false,
  },
};

export function getBlueprintAssetHints(selectedIndustries: readonly string[]): BlueprintAssetHints {
  const primary = selectedIndustries[0] ?? "professional";
  if (BLUEPRINT_HINTS[primary]) return BLUEPRINT_HINTS[primary]!;
  const bp = INDUSTRY_BLUEPRINTS.find((b) => b.key === primary) ?? INDUSTRY_BLUEPRINTS[0]!;
  const firstCat = bp.assetCategories[0] ?? "Equipment";
  const prefix = bp.key.slice(0, 3).toUpperCase();
  return {
    assetCodeExample: `${prefix}-01`,
    assetNameExample: `${firstCat} Unit 1`,
    defaultCategory: firstCat,
    kitNameExample: `${bp.label.split("&")[0]?.trim() || "Standard"} Field Kit`,
    maintenanceExample: `Scheduled ${firstCat.toLowerCase()} inspection`,
    docTitleExample: `${bp.label.split("&")[0]?.trim() || "Client"} Service Agreement`,
    itemLabelSingular: "Equipment / Asset",
    itemLabelPlural: "Equipment & Kits",
    showShootsLinker: bp.modules.includes("shoots"),
  };
}

/** Merges modules, workflow stages, dashboard cards, and asset categories across MULTIPLE selected industries. */
export function mergeBlueprintsForCategories(keys: string[]): {
  modules: string[];
  workflowStages: string[];
  dashboardCards: string[];
  assetCategories: string[];
} {
  const picked = INDUSTRY_BLUEPRINTS.filter((b) => keys.includes(b.key));
  const src = picked.length > 0 ? picked : [INDUSTRY_BLUEPRINTS[0]!];
  return {
    modules: [...new Set(src.flatMap((b) => b.modules))],
    workflowStages: [...new Set(src.flatMap((b) => b.workflowStages))],
    dashboardCards: [...new Set(src.flatMap((b) => b.dashboardCards))],
    assetCategories: [...new Set(src.flatMap((b) => b.assetCategories))],
  };
}
