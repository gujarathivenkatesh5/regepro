// Business categories carried over from the original app: label, icon, suggested staff roles
// and the default services a new business of that type starts with.

export type DefaultService = { name: string; emoji: string };

export const BUSINESS_TYPE_IDS = [
  "photography_videography",
  "healthcare_wellness",
  "food_beverage",
  "retail_ecommerce",
  "business_professional_services",
  "education_coaching",
  "automotive",
  "jewelry_accessories",
  "real_estate_construction",
  "beauty_personal_care",
  "events_entertainment",
  "manufacturing_industrial",
  "travel_tourism",
  "finance_banking",
  "technology_communication",
  "media_printing_advertising",
  "building_materials_hardware",
  "publishing_stationery",
  "fashion_lifestyle",
  "pets_agriculture_nature",
  "rentals_leasing",
  "legal_notary_compliance",
  "home_services_repairs",
  "religious_astrological_spiritual",
  "government_public_services",
  "farming_rural_agritech",
  "chemical_pharma_distribution",
  "custom",
] as const;

export type BusinessTypeId = (typeof BUSINESS_TYPE_IDS)[number];

export type BusinessTypeInfo = {
  id: BusinessTypeId;
  label: string;
  icon: string;
  roles: string[];
  departments: string[];
  services: DefaultService[];
};

const s = (pairs: [string, string][]): DefaultService[] =>
  pairs.map(([name, emoji]) => ({ name, emoji }));

export const BUSINESS_TYPES: BusinessTypeInfo[] = [
  { id: "photography_videography", label: "Photography & Videography", icon: "📸", roles: ["Photographer", "Videographer", "Editor", "Senior Photographer", "Wedding Photographer", "Portrait Photographer", "Fashion Photographer", "Product Photographer", "Event Photographer", "Drone Operator", "Photo Editor", "Video Editor", "Album Designer", "Cinematographer", "Lighting Technician", "Assistant Photographer", "Studio Manager", "Client Coordinator"], departments: ["Photography", "Videography", "Editing & Post-Production", "Album Design", "Studio & Lighting", "Client Booking", "Delivery", "Management"], services: s([["Photography Sessions", "📸"], ["Videography Services", "🎥"], ["Editing & Post-Production", "✂️"]]) },
  { id: "healthcare_wellness", label: "Healthcare & Wellness", icon: "🏥", roles: ["Dr.", "Doctor", "Dental Doctor", "Dentist", "BDS", "MDS", "Surgeon", "Nurse", "Therapist", "Physiotherapist", "General Physician", "Pediatrician", "Gynecologist", "Dermatologist", "Orthopedic", "Cardiologist", "ENT Specialist", "Eye Specialist", "Ayurvedic Doctor", "Homeopathy Doctor", "Dietitian", "Yoga Instructor", "Lab Technician", "Radiologist", "Pharmacist", "Receptionist", "Ward Boy", "Hospital Manager"], departments: ["Consultation", "Nursing", "Diagnostics & Lab", "Pharmacy", "Physiotherapy", "Reception", "Billing", "Management"], services: s([["Medical Care", "🏥"], ["Staff Friendliness", "👩‍⚕️"], ["Wait Time", "⏱️"], ["Facility Cleanliness", "🧼"], ["Appointment Scheduling", "📅"]]) },
  { id: "food_beverage", label: "Food & Beverage", icon: "🍽️", roles: ["Chef", "Manager", "Waiter", "Barista", "Head Chef", "Sous Chef", "Cook", "Tandoor Chef", "Pastry Chef", "Kitchen Helper", "Captain", "Steward", "Server", "Bartender", "Cashier", "Host", "Delivery Executive", "Restaurant Manager", "Supervisor", "Cleaner"], departments: ["Dining & Service", "Kitchen", "Delivery & Takeout", "Beverages & Bar", "Billing", "Management"], services: s([["Dining Experience", "🍽️"], ["Food Quality", "🍕"], ["Service", "👨‍🍳"], ["Atmosphere", "🏠"], ["Delivery/Takeout", "🛵"]]) },
  { id: "retail_ecommerce", label: "Retail & E-Commerce", icon: "🛍️", roles: ["Store Manager", "Sales Associate", "Cashier", "Floor Manager", "Billing Executive", "Store Keeper", "Visual Merchandiser", "Customer Care Executive", "Delivery Executive", "Packer", "Supervisor"], departments: ["Sales Floor", "Billing & Checkout", "Customer Support", "Inventory & Store", "Delivery", "Management"], services: s([["Product Quality", "📦"], ["Customer Service", "🛎️"], ["Store Experience", "🏬"], ["Checkout Process", "💳"], ["Product Selection", "🛍️"]]) },
  { id: "business_professional_services", label: "Business & Professional Services", icon: "🧾", roles: ["Consultant", "CA", "Chartered Accountant", "Accountant", "Architect", "CS", "Company Secretary", "Tax Consultant", "Auditor", "Lawyer", "Business Analyst", "HR Consultant", "Office Manager", "Executive", "Receptionist"], departments: ["Consulting", "Tax & Accounting", "Legal & Compliance", "Client Advisory", "Reception", "Billing", "Management"], services: s([["Consulting", "🤝"], ["Financial Advisory", "💰"], ["Legal Services", "⚖️"]]) },
  { id: "education_coaching", label: "Education & Coaching", icon: "🧑‍🏫", roles: ["Teacher", "Tutor", "Professor", "Coach", "Principal", "Lecturer", "Faculty", "Mentor", "Counselor", "Lab Assistant", "Trainer", "Admin Staff", "Receptionist"], departments: ["Teaching & Faculty", "Admissions & Counseling", "Student Support", "Labs & Library", "Administration", "Management"], services: s([["Teaching Quality", "👨‍🏫"], ["Course Content", "📚"], ["Facilities", "🏫"], ["Support Staff", "🤝"], ["Learning Experience", "🎓"]]) },
  { id: "automotive", label: "Automotive", icon: "🚗", roles: ["Mechanic", "Salesperson", "Service Advisor", "Senior Mechanic", "Technician", "Electrician", "Painter", "Denter", "Washer", "Spare Parts Manager", "Sales Executive", "Workshop Manager", "Driver"], departments: ["Workshop & Repairs", "Service Desk", "Body & Paint", "Spare Parts", "Sales", "Washing & Detailing", "Billing"], services: s([["Service Quality", "🔧"], ["Mechanic Expertise", "👨‍🔧"], ["Pricing", "💰"], ["Timeliness", "⏰"], ["Customer Service", "🤝"]]) },
  { id: "jewelry_accessories", label: "Jewelry & Accessories", icon: "💍", roles: ["Jeweler", "Goldsmith", "Salesperson", "Designer", "Sales Executive", "Store Manager", "Cashier", "Polisher", "Appraiser"], departments: ["Showroom Sales", "Custom Design", "Repair & Polishing", "Appraisal", "Billing", "Management"], services: s([["Jewelry Sales", "💍"], ["Custom Design", "💎"], ["Repair & Cleaning", "✨"]]) },
  { id: "real_estate_construction", label: "Real Estate & Construction", icon: "🏠", roles: ["Real Estate Agent", "Builder", "Civil Engineer", "Site Engineer", "Project Manager", "Supervisor", "Sales Executive", "Interior Designer", "Surveyor", "Contractor", "Mason", "Customer Relationship Manager"], departments: ["Sales & Site Visits", "Engineering & Site", "Design & Interiors", "Customer Relations", "Documentation", "Management"], services: s([["Property Sales", "🏠"], ["Construction Services", "🏗️"], ["Property Management", "🏢"]]) },
  { id: "beauty_personal_care", label: "Beauty & Personal Care", icon: "💄", roles: ["Hair Stylist", "Beautician", "Makeup Artist", "Barber", "Senior Stylist", "Nail Technician", "Spa Therapist", "Skin Specialist", "Mehendi Artist", "Bridal Makeup Artist", "Receptionist", "Salon Manager"], departments: ["Hair & Styling", "Skin & Beauty", "Makeup & Bridal", "Spa & Wellness", "Nails", "Reception", "Management"], services: s([["Service Quality", "💄"], ["Stylist/Therapist", "👩‍🎨"], ["Ambiance", "🕯️"], ["Cleanliness", "✨"], ["Appointment Experience", "📱"]]) },
  { id: "events_entertainment", label: "Events & Entertainment", icon: "🎉", roles: ["Event Manager", "Wedding Planner", "DJ", "Decorator", "Caterer", "Anchor", "Photographer", "Sound Engineer", "Lighting Technician", "Coordinator", "Choreographer", "Performer"], departments: ["Event Planning", "Decor & Staging", "Sound & Lighting", "Entertainment", "Hospitality", "Client Coordination"], services: s([["Event Planning", "🎉"], ["Live Entertainment", "🎤"], ["Venue Rental", "🎪"]]) },
  { id: "manufacturing_industrial", label: "Manufacturing & Industrial", icon: "🏭", roles: ["Production Manager", "Engineer", "Operator", "Plant Manager", "Supervisor", "Quality Inspector", "Technician", "Machine Operator", "Maintenance Engineer", "Store Keeper", "Sales Executive", "Helper"], departments: ["Production", "Quality Control", "Maintenance", "Dispatch & Logistics", "Sales", "Management"], services: s([["Product Manufacturing", "🏭"], ["Industrial Services", "⚙️"], ["Quality Control", "✅"]]) },
  { id: "travel_tourism", label: "Travel & Tourism", icon: "🧳", roles: ["Travel Agent", "Tour Guide", "Hotel Manager", "Travel Consultant", "Ticketing Executive", "Visa Executive", "Driver", "Front Office Executive", "Receptionist", "Housekeeping", "Concierge", "Chef", "Waiter"], departments: ["Tour Planning", "Ticketing & Visa", "Front Office", "Housekeeping", "Transport", "Customer Support"], services: s([["Tour Packages", "🧳"], ["Hotel Bookings", "🏨"], ["Flight Bookings", "✈️"]]) },
  { id: "finance_banking", label: "Finance & Banking", icon: "🏦", roles: ["Bank Teller", "Financial Advisor", "Loan Agent", "CA", "Chartered Accountant", "Branch Manager", "Relationship Manager", "Cashier", "Insurance Agent", "Investment Advisor", "Accountant", "Customer Service Executive", "Field Executive"], departments: ["Advisory", "Loans & Credit", "Customer Service", "Operations", "Billing & Accounts", "Management"], services: s([["Banking Services", "🏦"], ["Loan Services", "💰"], ["Investment Advice", "📈"]]) },
  { id: "technology_communication", label: "Technology & Communication", icon: "💻", roles: ["Web Developer", "IT Support", "Software Engineer", "Project Manager", "UI/UX Designer", "Mobile App Developer", "QA Tester", "Network Engineer", "Technician", "Sales Executive", "Customer Support Executive"], departments: ["Engineering", "Design", "IT & Technical Support", "Project Delivery", "Sales", "Customer Success"], services: s([["Software Development", "💻"], ["IT Support", "💡"], ["Network Services", "📡"]]) },
  { id: "media_printing_advertising", label: "Media, Printing & Advertising", icon: "📡", roles: ["Digital Marketer", "Graphic Designer", "Content Creator", "Video Editor", "Copywriter", "Social Media Manager", "SEO Specialist", "Printing Operator", "Account Manager", "Photographer", "Editor"], departments: ["Creative & Design", "Digital Marketing", "Printing & Production", "Video & Media", "Client Servicing", "Delivery"], services: s([["Digital Marketing", "📈"], ["Graphic Design", "🎨"], ["Printing Services", "🖨️"]]) },
  { id: "building_materials_hardware", label: "Building Materials & Hardware", icon: "🧱", roles: ["Sales Manager", "Store Keeper", "Technical Expert", "Sales Executive", "Cashier", "Delivery Driver", "Helper", "Store Manager"], departments: ["Counter Sales", "Store & Inventory", "Delivery & Dispatch", "Billing", "Technical Advice", "Management"], services: s([["Material Sales", "🧱"], ["Hardware Supplies", "🧰"], ["Delivery Services", "🚚"]]) },
  { id: "publishing_stationery", label: "Publishing & Stationery", icon: "📚", roles: ["Editor", "Publisher", "Store Manager", "Author", "Proofreader", "Designer", "Sales Executive", "Cashier"], departments: ["Editorial", "Design & Layout", "Printing", "Store Sales", "Billing", "Distribution"], services: s([["Book Publishing", "📚"], ["Stationery Sales", "🖊️"], ["Printing Services", "🖨️"]]) },
  { id: "fashion_lifestyle", label: "Fashion & Lifestyle", icon: "👗", roles: ["Fashion Designer", "Stylist", "Tailor", "Boutique Manager", "Sales Associate", "Embroidery Artist", "Cutting Master", "Alteration Specialist", "Cashier"], departments: ["Design & Styling", "Tailoring & Alterations", "Showroom Sales", "Billing", "Customer Care", "Management"], services: s([["Apparel Sales", "👗"], ["Styling Services", "👠"], ["Custom Tailoring", "🧵"]]) },
  { id: "pets_agriculture_nature", label: "Pets, Agriculture & Nature", icon: "🐾", roles: ["Veterinarian", "Pet Groomer", "Farmer", "Vet Assistant", "Pet Trainer", "Gardener", "Nursery Manager", "Sales Executive"], departments: ["Veterinary Care", "Pet Grooming", "Nursery & Supplies", "Reception", "Billing", "Management"], services: s([["Pet Care", "🐾"], ["Veterinary Services", "🐕"], ["Agricultural Supplies", "🌾"]]) },
  { id: "rentals_leasing", label: "Rentals & Leasing", icon: "🧰", roles: ["Rental Manager", "Maintenance Staff", "Customer Service", "Rental Executive", "Driver", "Delivery Executive", "Accountant", "Field Executive"], departments: ["Bookings & Leasing", "Fleet & Equipment", "Delivery & Pickup", "Maintenance", "Billing", "Customer Support"], services: s([["Equipment Rental", "🧰"], ["Property Leasing", "🏢"], ["Vehicle Rental", "🚗"]]) },
  { id: "legal_notary_compliance", label: "Legal, Notary & Compliance", icon: "⚖️", roles: ["Adv.", "Advocate", "Lawyer", "Notary", "Paralegal", "Junior Advocate", "Legal Assistant", "Compliance Officer", "Clerk", "Typist"], departments: ["Legal Consultation", "Notary & Documentation", "Compliance", "Client Desk", "Billing", "Management"], services: s([["Legal Consultation", "⚖️"], ["Document Notarization", "✒️"], ["Compliance Services", "✅"]]) },
  { id: "home_services_repairs", label: "Home Services & Repairs", icon: "🧹", roles: ["Plumber", "Electrician", "Carpenter", "Handyman", "AC Technician", "Painter", "Cleaner", "Pest Control Technician", "Appliance Technician", "Supervisor", "Customer Care Executive"], departments: ["Plumbing", "Electrical", "AC & Appliances", "Cleaning & Pest Control", "Dispatch & Support", "Billing"], services: s([["Plumbing", "💧"], ["Electrical Repairs", "⚡"], ["Carpentry", "🔨"]]) },
  { id: "religious_astrological_spiritual", label: "Religious, Astrological & Spiritual", icon: "⛪", roles: ["Priest", "Astrologer", "Spiritual Guru", "Pandit", "Purohit", "Vastu Consultant", "Numerologist", "Tarot Reader", "Temple Staff", "Volunteer"], departments: ["Consultation", "Ceremonies & Pooja", "Vastu & Guidance", "Reception", "Administration"], services: s([["Spiritual Guidance", "🧘"], ["Astrology Readings", "✨"], ["Religious Ceremonies", "⛪"]]) },
  { id: "government_public_services", label: "Government & Public Services", icon: "🏛️", roles: ["Officer", "Clerk", "Administrator", "Assistant", "Section Officer", "Data Entry Operator", "Help Desk Staff", "Field Officer"], departments: ["Help Desk", "Applications & Permits", "Records", "Field Services", "Administration"], services: s([["Permit Applications", "📑"], ["Public Information", "🗣️"], ["Community Programs", "🤝"]]) },
  { id: "farming_rural_agritech", label: "Farming, Rural & Agri-Tech", icon: "🌾", roles: ["Farmer", "Agricultural Engineer", "Agro Consultant", "Field Officer", "Agronomist", "Dairy Manager", "Tractor Operator", "Farm Worker", "Sales Executive"], departments: ["Agronomy & Advisory", "Equipment & Supplies", "Field Operations", "Sales", "Support"], services: s([["Crop Consulting", "🌾"], ["Farm Equipment", "🚜"], ["Agri-Tech Solutions", "💻"]]) },
  { id: "chemical_pharma_distribution", label: "Chemical & Pharma Distribution", icon: "🧴", roles: ["Pharmacist", "Distributor", "Chemist", "Medical Representative", "Sales Executive", "Warehouse Manager", "Delivery Executive", "Billing Executive", "Quality Control Officer"], departments: ["Sales & Orders", "Warehouse & Stock", "Quality Control", "Dispatch & Delivery", "Billing", "Management"], services: s([["Chemical Supply", "🧪"], ["Pharmaceutical Distribution", "💊"], ["Safety Consulting", "⚠️"]]) },
  { id: "custom", label: "Custom Business", icon: "🏪", roles: ["Staff", "Manager", "Specialist", "Owner", "Supervisor", "Executive", "Assistant", "Receptionist", "Cashier", "Sales Executive", "Technician", "Helper"], departments: ["Customer Service", "Sales", "Operations", "Reception", "Billing", "Support", "Management"], services: s([["Overall Service", "⭐"], ["Customer Service", "🛎️"], ["Quality", "✅"], ["Value", "💰"]]) },
];

const CUSTOM = BUSINESS_TYPES[BUSINESS_TYPES.length - 1]!;

export function getBusinessType(id: string | null | undefined): BusinessTypeInfo {
  return BUSINESS_TYPES.find((t) => t.id === id) ?? CUSTOM;
}

/** Unknown types fall back to the Custom Business services, as in the original app. */
export function getDefaultServices(id: string | null | undefined): DefaultService[] {
  return getBusinessType(id).services.map((x) => ({ ...x }));
}

export function getDefaultDepartments(id: string | null | undefined): string[] {
  return [...getBusinessType(id).departments];
}

export const GENDERS = ["Male", "Female", "Non-binary"] as const;
