// Reusable SVG icons for business categories and default services (replaces emoji in the interface).
// Icons inherit the current text colour, so they follow light/dark themes and palettes.
import {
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

export function categoryIcon(id: string | null | undefined): LucideIcon {
  return (id && CATEGORY_ICONS[id]) || Store;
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
