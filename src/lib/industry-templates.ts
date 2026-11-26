// Ready-made set-ups per industry. Applying one only ADDS what is missing (matched by name/key);
// existing departments, services, fields and workflows are never changed or removed.
export type TemplateField = { entity: "customers" | "leads" | "products" | "appointments" | "support_tickets" | "projects" | "staff_members"; label: string; field_type: "text" | "number" | "date" | "select" | "checkbox"; options?: string[] };
export type IndustryTemplate = { id: string; label: string; departments: string[]; jobTitles: string[]; services: string[]; fields: TemplateField[]; workflows: { name: string; stages: string[] }[]; kpis: string[] };

const t = (id: string, label: string, departments: string[], jobTitles: string[], services: string[], fields: TemplateField[], workflows: { name: string; stages: string[] }[], kpis: string[]): IndustryTemplate => ({ id, label, departments, jobTitles, services, fields, workflows, kpis });
const f = (entity: TemplateField["entity"], label: string, field_type: TemplateField["field_type"] = "text", options?: string[]): TemplateField => (options ? { entity, label, field_type, options } : { entity, label, field_type });

export const INDUSTRY_TEMPLATES: IndustryTemplate[] = [
  t("restaurant", "Restaurant / café", ["Kitchen", "Service", "Billing", "Delivery"], ["Head Chef", "Cook", "Captain", "Waiter", "Cashier", "Delivery Rider"], ["Dine-in", "Takeaway", "Home delivery", "Party orders"],
    [f("customers", "Food preference", "select", ["Veg", "Non-veg", "Jain", "Vegan"]), f("customers", "Birthday", "date")], [{ name: "Party order", stages: ["Enquiry", "Menu fixed", "Advance paid", "Prepared", "Delivered"] }], ["Table turns per day", "Average bill", "Food cost %", "Review rating"]),
  t("hotel", "Hotel / homestay", ["Front office", "Housekeeping", "Food & beverage", "Maintenance"], ["Front Office Manager", "Receptionist", "Housekeeper", "Steward"], ["Room stay", "Banquet", "Restaurant", "Airport pickup"],
    [f("customers", "ID proof type", "select", ["Aadhaar", "Passport", "Driving licence", "Voter ID"]), f("appointments", "Room number")], [{ name: "Room turnaround", stages: ["Checked out", "Cleaning", "Inspection", "Ready"] }], ["Occupancy %", "Average room rate", "Guest rating"]),
  t("clinic", "Clinic / hospital", ["Reception", "Consultation", "Pharmacy", "Lab"], ["Doctor", "Nurse", "Receptionist", "Pharmacist", "Lab Technician"], ["Consultation", "Follow-up visit", "Lab tests", "Pharmacy"],
    [f("customers", "Blood group", "select", ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"]), f("appointments", "Visit reason")], [{ name: "Patient visit", stages: ["Registered", "Vitals", "Consultation", "Pharmacy / lab", "Done"] }], ["Patients per day", "Waiting time", "Follow-up rate"]),
  t("salon", "Salon / spa", ["Hair", "Skin", "Nails", "Reception"], ["Senior Stylist", "Stylist", "Beautician", "Receptionist"], ["Haircut", "Hair colour", "Facial", "Manicure & pedicure", "Bridal package"],
    [f("customers", "Hair type"), f("customers", "Skin allergies")], [{ name: "Bridal booking", stages: ["Enquiry", "Trial", "Advance paid", "Event day", "Done"] }], ["Bookings per stylist", "Repeat customers %", "Average ticket"]),
  t("retail", "Retail shop", ["Sales floor", "Billing", "Stores", "Purchase"], ["Store Manager", "Sales Associate", "Cashier", "Store Keeper"], ["In-store sales", "Home delivery", "Exchange & returns"],
    [f("products", "Brand"), f("products", "Size"), f("customers", "Membership no.")], [{ name: "Customer order", stages: ["Order taken", "Sourcing", "Ready", "Delivered"] }], ["Sales per day", "Stock turnover", "Basket size"]),
  t("jewellery", "Jewellery / gold", ["Showroom", "Workshop", "Gold loan", "Accounts"], ["Showroom Manager", "Sales Executive", "Goldsmith", "Valuer"], ["Gold jewellery", "Diamond jewellery", "Custom design", "Old gold exchange", "Gold loan release"],
    [f("products", "Purity", "select", ["24K", "22K", "18K", "14K"]), f("products", "Weight (g)", "number"), f("products", "HUID")], [{ name: "Custom order", stages: ["Design", "Advance", "Making", "Hallmarking", "Delivered"] }], ["Grams sold", "Making charge earned", "Custom orders"]),
  t("studio", "Photo / video studio", ["Shoots", "Editing", "Sales"], ["Photographer", "Videographer", "Editor", "Sales Executive"], ["Wedding shoot", "Pre-wedding", "Product shoot", "Album design"],
    [f("projects", "Event date", "date"), f("projects", "Venue")], [{ name: "Wedding project", stages: ["Booked", "Shoot", "Selection", "Editing", "Album", "Delivered"] }], ["Shoots per month", "Delivery time", "Album upsells"]),
  t("real_estate", "Real estate", ["Sales", "Site visits", "Documentation", "Accounts"], ["Sales Manager", "Site Executive", "Documentation Executive"], ["Flat sales", "Plot sales", "Rentals", "Resale"],
    [f("leads", "Budget"), f("leads", "Preferred location"), f("leads", "Property type", "select", ["Flat", "Villa", "Plot", "Commercial"])], [{ name: "Property deal", stages: ["Enquiry", "Site visit", "Negotiation", "Token", "Agreement", "Registration"] }], ["Site visits", "Bookings", "Lead to sale %"]),
  t("automobile", "Automobile service / showroom", ["Sales", "Service", "Spares", "Insurance"], ["Sales Consultant", "Service Advisor", "Mechanic", "Spares Executive"], ["Vehicle sales", "General service", "Repairs", "Insurance renewal"],
    [f("customers", "Vehicle number"), f("customers", "Vehicle model"), f("appointments", "Odometer (km)", "number")], [{ name: "Job card", stages: ["Received", "Inspection", "Estimate approved", "Repair", "Washing", "Delivered"] }], ["Vehicles serviced", "Average repair order", "Comeback rate"]),
  t("education", "School / coaching", ["Academics", "Admissions", "Accounts", "Transport"], ["Principal", "Teacher", "Counsellor", "Accountant"], ["Admissions", "Regular classes", "Crash course", "Online classes"],
    [f("customers", "Student class"), f("customers", "Parent name"), f("leads", "Course interested")], [{ name: "Admission", stages: ["Enquiry", "Counselling", "Test", "Fees paid", "Enrolled"] }], ["Admissions", "Attendance %", "Results"]),
  t("gym", "Gym / fitness", ["Floor", "Personal training", "Front desk"], ["Gym Manager", "Trainer", "Personal Trainer", "Front Desk"], ["Monthly membership", "Personal training", "Group classes", "Diet plan"],
    [f("customers", "Membership end", "date"), f("customers", "Goal", "select", ["Weight loss", "Muscle gain", "Fitness", "Rehab"])], [{ name: "New member", stages: ["Trial", "Joined", "Assessment", "Plan given"] }], ["Active members", "Renewal rate", "PT clients"]),
  t("travel", "Travel agency", ["Sales", "Operations", "Visa", "Accounts"], ["Travel Consultant", "Operations Executive", "Visa Executive"], ["Holiday packages", "Flight tickets", "Hotel booking", "Visa services"],
    [f("leads", "Destination"), f("leads", "Travel date", "date"), f("leads", "Travellers", "number")], [{ name: "Trip booking", stages: ["Enquiry", "Quote sent", "Advance", "Booked", "Travelled"] }], ["Bookings", "Margin per trip", "Repeat travellers"]),
  t("manufacturing", "Manufacturing", ["Production", "Quality", "Stores", "Dispatch", "Purchase"], ["Production Manager", "Supervisor", "Operator", "QC Inspector", "Store Keeper"], ["Manufacturing", "Job work", "Maintenance contract"],
    [f("products", "Batch no."), f("products", "HSN code")], [{ name: "Production order", stages: ["Planned", "Material issued", "In production", "QC", "Dispatched"] }], ["Output per shift", "Rejection %", "On-time dispatch"]),
  t("construction", "Construction / contractor", ["Projects", "Site", "Purchase", "Accounts"], ["Project Manager", "Site Engineer", "Supervisor", "Purchase Officer"], ["Building construction", "Interior works", "Renovation"],
    [f("projects", "Site address"), f("projects", "Built-up area (sq ft)", "number")], [{ name: "Site work", stages: ["Survey", "Estimate", "Approval", "Work", "Handover"] }], ["Projects on time", "Cost overrun %", "Safety incidents"]),
  t("consultancy", "Consultancy / CA / legal", ["Advisory", "Compliance", "Accounts"], ["Partner", "Consultant", "Associate", "Article Assistant"], ["Consultation", "Tax filing", "Audit", "Registration"],
    [f("customers", "PAN"), f("customers", "GSTIN")], [{ name: "Client assignment", stages: ["Received", "Documents", "In progress", "Review", "Filed / delivered"] }], ["Assignments closed", "Billable hours", "Due-date misses"]),
  t("agency", "Marketing / digital agency", ["Accounts", "Creative", "Performance", "Web"], ["Account Manager", "Designer", "Content Writer", "Ads Specialist", "Developer"], ["Social media management", "Google Ads", "SEO", "Website design"],
    [f("projects", "Client brand"), f("projects", "Monthly retainer", "number")], [{ name: "Creative approval", stages: ["Brief", "Draft", "Internal review", "Client approval", "Published"] }], ["Retainer revenue", "Client retention", "Deliverables on time"]),
  t("it", "IT / software", ["Development", "Support", "Sales", "QA"], ["Project Manager", "Developer", "QA Engineer", "Support Engineer"], ["Software development", "AMC / support", "Cloud services"],
    [f("support_tickets", "Product / module"), f("projects", "Tech stack")], [{ name: "Release", stages: ["Backlog", "In development", "Testing", "Client UAT", "Released"] }], ["Tickets resolved", "SLA met %", "Billable utilisation"]),
  t("ecommerce", "E-commerce", ["Catalogue", "Orders", "Warehouse", "Customer care"], ["Catalogue Executive", "Order Executive", "Packer", "Support Executive"], ["Online orders", "Returns & exchange", "Bulk orders"],
    [f("products", "SKU"), f("products", "Marketplace link")], [{ name: "Order fulfilment", stages: ["Placed", "Packed", "Shipped", "Delivered"] }], ["Orders per day", "Return rate", "Delivery time"]),
  t("pharmacy", "Pharmacy / distribution", ["Counter", "Stores", "Purchase", "Delivery"], ["Pharmacist", "Counter Assistant", "Store Keeper", "Delivery Boy"], ["Medicines", "Home delivery", "Health checks"],
    [f("products", "Batch no."), f("products", "Expiry date", "date"), f("products", "Schedule", "select", ["OTC", "H", "H1", "X"])], [{ name: "Distributor order", stages: ["Order", "Picked", "Invoiced", "Dispatched", "Delivered"] }], ["Daily sales", "Expiry loss", "Stock-outs"]),
  t("events", "Events / wedding planning", ["Planning", "Decor", "Vendors", "Accounts"], ["Event Manager", "Coordinator", "Decorator"], ["Wedding planning", "Corporate events", "Decor", "Catering"],
    [f("projects", "Event date", "date"), f("projects", "Guest count", "number")], [{ name: "Event", stages: ["Enquiry", "Proposal", "Advance", "Planning", "Event day", "Settled"] }], ["Events per month", "Average event value", "Vendor cost %"]),
  t("home_services", "Home services / repairs", ["Field service", "Dispatch", "Accounts"], ["Technician", "Dispatcher", "Supervisor"], ["Plumbing", "Electrical", "AC service", "Cleaning"],
    [f("support_tickets", "Address"), f("appointments", "Appliance")], [{ name: "Service job", stages: ["Booked", "Assigned", "On site", "Completed", "Paid"] }], ["Jobs per technician", "First-visit fix %", "Rating"]),
];

export type ExistingSetup = { departments: string[]; services: string[]; fields: { entity: string; key: string }[]; workflows: string[] };

/** Field key used for a custom field label (same rule as the custom fields screen). */
export function fieldKey(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").replace(/^([^a-z])/, "f_$1").slice(0, 40);
}

/** What applying a template would add. Matching is case-insensitive; nothing existing is touched. */
export function templateAdditions(tpl: IndustryTemplate, have: ExistingSetup) {
  const lc = (xs: string[]) => new Set(xs.map((x) => x.trim().toLowerCase()));
  const deps = lc(have.departments); const svcs = lc(have.services); const wfs = lc(have.workflows);
  const fk = new Set(have.fields.map((x) => `${x.entity}:${x.key}`));
  return {
    departments: tpl.departments.filter((d) => !deps.has(d.toLowerCase())),
    services: tpl.services.filter((s) => !svcs.has(s.toLowerCase())),
    fields: tpl.fields.filter((x) => !fk.has(`${x.entity}:${fieldKey(x.label)}`)),
    workflows: tpl.workflows.filter((w) => !wfs.has(w.name.toLowerCase())),
  };
}
