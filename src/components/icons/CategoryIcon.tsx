// Reusable SVG icons for business categories and default services (replaces emoji in the interface).
// Icons inherit the current text colour, so they follow light/dark themes and palettes.
import {
  Accessibility, Baby, Boxes, Building2, Cog, Cpu, Dumbbell, Globe, HandHelping, HardHat, HeartHandshake, KeyRound, Palette, Pickaxe,
  RadioTower, Recycle, Rocket, ShieldCheck, ShoppingCart, Ship, Sofa, Stethoscope, Truck, Users, Video, Warehouse, Zap,
  Banknote, BookOpen, BrickWall, Briefcase, Camera, Car, Church, CircleCheck, Factory, FlaskConical, Gem, GraduationCap, Hammer, HeartPulse,
  Home, Landmark, Laptop, type LucideIcon, Megaphone, PartyPopper, PawPrint, Plane, Scale, Scissors, Shirt, ShoppingBag, Sparkles, Store, Tractor, UtensilsCrossed, Wrench,
} from "lucide-react";

export const CATEGORY_ICONS: Record<string, LucideIcon> = {
  photography_videography: Camera, healthcare_wellness: HeartPulse, food_beverage: UtensilsCrossed, retail_ecommerce: ShoppingBag,
  business_professional_services: Briefcase, education_coaching: GraduationCap, automotive: Car, jewelry_accessories: Gem,
  real_estate_construction: Home, beauty_personal_care: Sparkles, events_entertainment: PartyPopper, manufacturing_industrial: Factory,
  travel_tourism: Plane, finance_banking: Landmark, technology_communication: Laptop, media_printing_advertising: Megaphone,
  building_materials_hardware: BrickWall, publishing_stationery: BookOpen, fashion_lifestyle: Shirt, pets_agriculture_nature: PawPrint,
  rentals_leasing: Wrench, legal_notary_compliance: Scale, home_services_repairs: Hammer, religious_astrological_spiritual: Church,
  government_public_services: Landmark, farming_rural_agritech: Tractor, chemical_pharma_distribution: FlaskConical, custom: Store,
};

/** One semantic icon per main industry category (the 50-category directory), keyed by stable category ID, never by name. */
export const INDUSTRY_ICONS: Record<string, LucideIcon> = {
  automotive_vehicles: Car, electronics_technology_retail: Cpu, retail_general_stores: Store, fashion_clothing_apparel: Shirt,
  jewellery_gold_precious_metals: Gem, food_restaurants_beverages: UtensilsCrossed, agriculture_farming_agribusiness: Tractor,
  healthcare_medical: Stethoscope, beauty_salon_personal_care: Scissors, real_estate_property: Building2, construction_building_infrastructure: HardHat,
  education_training: GraduationCap, travel_tourism_hospitality: Plane, transport_logistics_delivery: Truck, finance_banking_insurance: Landmark,
  professional_business_services: Briefcase, it_software_digital_technology: Laptop, digital_marketing_media_advertising: Megaphone,
  photography_videography_creative_production: Camera, entertainment_events_recreation: PartyPopper, sports_fitness_wellness: Dumbbell,
  home_services_repair: Hammer, personal_local_services: HandHelping, manufacturing_industrial_businesses: Factory,
  wholesale_distribution_supply: Warehouse, e_commerce_online_businesses: ShoppingCart, telecommunications_connectivity: RadioTower,
  energy_power_renewables: Zap, environment_waste_recycling: Recycle, pets_animal_services: PawPrint, religious_spiritual_cultural_services: Church,
  government_public_non_profit_organizations: Landmark, security_safety_services: ShieldCheck, legal_government_documentation_services: Scale,
  human_resources_employment: Users, science_engineering_technical_services: FlaskConical, mining_minerals_natural_resources: Pickaxe,
  marine_shipping_aviation: Ship, furniture_home_decor_lifestyle: Sofa, books_stationery_office_supplies: BookOpen, children_baby_family_services: Baby,
  senior_care_accessibility: Accessibility, wedding_special_occasion_businesses: HeartHandshake, rental_leasing_sharing_economy: KeyRound,
  import_export_international_trade: Globe, startups_innovation_emerging_businesses: Rocket, online_professionals_creator_economy: Video,
  art_crafts_handmade_businesses: Palette, industrial_commercial_specialized_services: Cog, other_custom_business_types: Boxes,
};

export function categoryIcon(id: string | null | undefined): LucideIcon {
  return (id && (INDUSTRY_ICONS[id] ?? CATEGORY_ICONS[id])) || Store;
}

export function CategoryIcon({ id, className = "size-5", label }: { id: string | null | undefined; className?: string; label?: string }) {
  const Icon = categoryIcon(id);
  return <Icon className={className} aria-hidden={label ? undefined : true} aria-label={label} role={label ? "img" : undefined} />;
}

const SERVICE_WORDS: [RegExp, LucideIcon][] = [
  [/photo|video|camera/i, Camera], [/edit|tailor|styl|hair/i, Scissors], [/food|dining|chef|delivery|takeout/i, UtensilsCrossed],
  [/medical|health|nurse|doctor|veterin|pet/i, HeartPulse], [/legal|notar|complian/i, Scale], [/loan|bank|financ|pric|value|invest/i, Banknote],
  [/teach|course|learn|tutor/i, GraduationCap], [/repair|mechanic|plumb|electric|carpent|hardware|equipment/i, Wrench], [/jewel|design/i, Gem],
  [/property|construct|leasing|facilit|venue/i, Home], [/travel|tour|hotel|flight/i, Plane], [/software|it support|network|tech/i, Laptop],
  [/market|advert|print/i, Megaphone], [/book|stationery|publish/i, BookOpen], [/apparel|fashion/i, Shirt], [/crop|farm|agri/i, Tractor],
  [/chemic|pharma/i, FlaskConical], [/event|entertain/i, PartyPopper], [/product|store|checkout|selection|sales/i, ShoppingBag], [/factory|manufactur|industrial/i, Factory],
];

/** Icon for a default service name; unknown names get a neutral check icon. */
export function serviceIcon(name: string): LucideIcon {
  return SERVICE_WORDS.find(([re]) => re.test(name))?.[1] ?? CircleCheck;
}

/** SVG icon for a service, picked from its name (stored emoji are kept in the data but never shown). */
export function ServiceIcon({ name, className = "size-4" }: { name: string; className?: string }) {
  const Icon = serviceIcon(name);
  return <Icon className={`inline-block shrink-0 align-[-0.125em] ${className}`} aria-hidden />;
}
