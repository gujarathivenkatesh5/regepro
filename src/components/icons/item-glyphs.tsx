// Glyphs for the item icon registry (src/lib/item-icons.ts): Lucide icons plus custom drawings that share
// Lucide's grid and stroke so every icon looks like part of one set and follows the text colour (light/dark).
import type { ReactNode, SVGProps } from "react";
import { ClipboardPlus, Focus, Waves, Soup, ScanFace, Accessibility, AirVent, Ambulance, Aperture, AppWindow, Apple, Armchair, Baby, BatteryCharging, Bike, Blocks, Bone, BookImage, BookOpen, Bot, Brain, BrainCircuit, BrickWall, Briefcase, Bug, Building, Building2, Bus, Cake, Calculator, CalendarHeart, Camera, Candy, Car, Carrot, Cat, Cctv, ChefHat, Church, CircleCheck, Citrus, Clapperboard, ClipboardCheck, Code, Coffee, Cog, Coins, Construction, CookingPot, Cpu, CreditCard, Croissant, Crown, CupSoda, DatabaseBackup, Diamond, Dog, DraftingCompass, Drama, Drone, Droplet, Droplets, Drumstick, Dumbbell, Egg, EvCharger, Eye, Factory, Fan, Feather, FerrisWheel, FileText, Film, FireExtinguisher, Fish, Flame, FlaskConical, Flower, Flower2, Footprints, Forklift, Gamepad2, Gauge, Gem, Gift, GlassWater, Glasses, Globe, GraduationCap, Grid2x2, Hamburger, Hammer, HandCoins, HandHelping, HandPlatter, Handbag, HardHat, Headphones, HeartHandshake, HeartPulse, Hexagon, Hospital, Hotel, House, IceCreamCone, Key, KeyRound, Lamp, LandPlot, Landmark, Languages, Laptop, LifeBuoy, MailOpen, Map, Megaphone, MessageCircle, Mic, Microscope, Microwave, Milk, Moon, Music, NotebookPen, Package, PackageSearch, PaintRoller, Paintbrush, Palette, PanelsTopLeft, PartyPopper, PawPrint, PenTool, PencilRuler, PersonStanding, Pickaxe, Pill, Pizza, Plane, Plug, Popcorn, Printer, Receipt, Recycle, Refrigerator, Rocket, Sailboat, Salad, Sandwich, SatelliteDish, Scale, ScanLine, School, Scissors, Server, ShieldCheck, Ship, Shirt, ShoppingBasket, ShoppingCart, Shrub, Smartphone, Sofa, SolarPanel, Sparkle, Sparkles, Speaker, Spool, SprayCan, Sprout, SquareUser, Stamp, Star, Stethoscope, Store, Swords, Syringe, Tent, TestTubes, ToyBrick, Tractor, TrainFront, TrendingUp, Trophy, Truck, Tv, Umbrella, University, UserSearch, Users, UsersRound, UtensilsCrossed, Video, Volleyball, Wand2, Warehouse, WashingMachine, Watch, WavesLadder, Wheat, Wifi, Wine, Wrench, Zap, type LucideIcon } from "lucide-react";

// Custom drawings for items Lucide has no specific icon for. Same 24×24 grid, 2px round strokes, currentColor.
const C: Record<string, ReactNode> = {
  ring: <><circle cx="12" cy="15" r="6" /><path d="M9.5 5.5 12 3l2.5 2.5L12 8z" /></>,
  necklace: <><path d="M4 4c0 7 3.6 11 8 11s8-4 8-11" /><path d="m12 15-2 3 2 3 2-3z" /></>,
  mangalsutra: <><path d="M4 4c0 7 3.6 11 8 11s8-4 8-11" /><circle cx="9" cy="17.5" r="1.5" /><circle cx="15" cy="17.5" r="1.5" /><path d="M12 15v2" /></>,
  earrings: <><circle cx="7" cy="4" r="1.5" /><path d="M7 5.5V9" /><path d="m7 9-3 5a3 3 0 0 0 6 0z" /><circle cx="17" cy="4" r="1.5" /><path d="M17 5.5V9" /><path d="m17 9-3 5a3 3 0 0 0 6 0z" /></>,
  bangle: <><ellipse cx="12" cy="12" rx="9" ry="5" /><ellipse cx="12" cy="12" rx="5.5" ry="2.5" /></>,
  bracelet: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="4" r="1.5" /><circle cx="20" cy="12" r="1.5" /><circle cx="12" cy="20" r="1.5" /><circle cx="4" cy="12" r="1.5" /></>,
  wedding_camera: <><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" /><path d="M12 17s-3.5-2-3.5-4.2A1.8 1.8 0 0 1 12 12a1.8 1.8 0 0 1 3.5.8C15.5 15 12 17 12 17z" /></>,
  chain: <><rect x="2" y="9" width="7" height="6" rx="3" /><rect x="8.5" y="9" width="7" height="6" rx="3" /><rect x="15" y="9" width="7" height="6" rx="3" /></>,
  nose_ring: <><path d="M12 3c-1 4-4 7-4 11a4 4 0 0 0 8 0" /><circle cx="16.5" cy="16.5" r="3.5" /></>,
  anklet: <><path d="M9 3v10l-4 4v3h11l2-3-4-4V3" /><path d="M8 13c1.5 1 6.5 1 8 0" /><circle cx="10" cy="15" r=".5" /><circle cx="14" cy="15" r=".5" /></>,
  tooth: <path d="M7 3c-2.5 0-4 2-4 4.5 0 3 1.5 4.5 2 7.5.5 3 1 6 2.5 6s1.8-3 2.3-5c.3-1 .9-1.5 2.2-1.5s1.9.5 2.2 1.5c.5 2 .8 5 2.3 5s2-3 2.5-6c.5-3 2-4.5 2-7.5C21 5 19.5 3 17 3c-2 0-3 1-5 1S9 3 7 3z" />,
  lipstick: <><path d="M9 21h6V11H9z" /><path d="M10 11V6l4-3v8" /><path d="M9 15h6" /></>,
  nail_polish: <><path d="M10 2h4v6h-4z" /><path d="M8 11a2 2 0 0 1 2-3h4a2 2 0 0 1 2 3v8a3 3 0 0 1-3 3h-2a3 3 0 0 1-3-3z" /></>,
  facial: <><circle cx="12" cy="12" r="9" /><path d="M9 10h.01M15 10h.01" /><path d="M9.5 15a3.5 3.5 0 0 0 5 0" /><path d="M18 3l.7 1.3L20 5l-1.3.7L18 7l-.7-1.3L16 5l1.3-.7z" /></>,
  comb: <><path d="M3 9h18v4H3z" /><path d="M5 13v6M8 13v6M11 13v6M14 13v6M17 13v6M20 13v6" /></>,
  hair_dryer: <><path d="M14 4a6 6 0 1 0 0 12h7V4z" /><circle cx="14" cy="10" r="2" /><path d="M9 15.5 8 22h4l1-6" /></>,
  dress: <><path d="M9 2v3l-1 4h8l-1-4V2" /><path d="M8 9 4 21h16L16 9" /></>,
  saree: <><path d="M8 2h4l1 6-5 13H5l3-12z" /><path d="M12 2c3 2 6 6 7 10l-6 9" /><path d="M13 8c2 1 3.5 2.5 4.5 4" /></>,
  hanger: <><path d="M12 7a2 2 0 1 0-2-2" /><path d="M12 7v2L2.5 16A1.5 1.5 0 0 0 3.5 19h17a1.5 1.5 0 0 0 1-3L12 9" /></>,
  tyre: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="M12 3v5M12 16v5M3 12h5M16 12h5" /></>,
  noodles: <><path d="M3 12h18a9 9 0 0 1-18 0z" /><path d="M7 12c0-3 2-4 2-7M11 12c0-3 2-4 2-7" /><path d="m15 3 6 7M18 2l4 6" /></>,
  dosa: <><path d="M3 18 18 3c2 2 3 4 3 6.5A11.5 11.5 0 0 1 9.5 21C7 21 5 20 3 18z" /><path d="M7 14l3 3M11 10l3 3" /></>,
  idli: <><ellipse cx="7" cy="14" rx="4" ry="2.5" /><ellipse cx="17" cy="14" rx="4" ry="2.5" /><ellipse cx="12" cy="9" rx="4" ry="2.5" /><path d="M3 14v1.5C3 17 5 18 7 18s4-1 4-2.5V14M13 14v1.5c0 1.5 2 2.5 4 2.5s4-1 4-2.5V14" /></>,
  thali: <><circle cx="12" cy="12" r="10" /><circle cx="8" cy="9" r="2" /><circle cx="15.5" cy="8.5" r="2" /><circle cx="15" cy="15" r="2.5" /><path d="M6 14c1 2 3 3 5 3" /></>,
  tea: <><path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" /><path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16" /><path d="M8 2c0 2 2 2 2 4M12 3c0 1.5 1.5 1.5 1.5 3" /><path d="M3 22h14" /></>,
  maternity: <><circle cx="11" cy="4" r="2" /><path d="M10 7c-2 1-2 4-2 6l1 2v7M12 7c3 1 5 3 5 6s-2 4-5 4" /><path d="M12 17v5" /></>,
  mushroom: <><path d="M3 12a9 9 0 0 1 18 0z" /><path d="M9 12v6a3 3 0 0 0 6 0v-6" /></>,
  broom: <><path d="M19 3 11 11" /><path d="M11 11c-3-1-6 1-7 4l-2 6 6-2c3-1 5-4 4-7z" /><path d="M5 16l3 3" /></>,
  cricket: <><path d="m14 7 3 3-9 9H5v-3z" /><path d="m3 21 2-2" /><circle cx="18.5" cy="4.5" r="2.5" /></>,
  racket: <><ellipse cx="14.5" cy="9.5" rx="6" ry="6.5" transform="rotate(45 14.5 9.5)" /><path d="M10 14 3 21" /><path d="M11 8l5 5M14 6l4 4" /></>,
  yoga: <><circle cx="12" cy="4" r="2" /><path d="M12 7v6" /><path d="M5 9l7 2 7-2" /><path d="M6 20c2-3 4-4 6-4s4 1 6 4" /><path d="M4 20h16" /></>,
};

const LUCIDE: Record<string, LucideIcon> = { ClipboardPlus, Focus, Waves, Soup, ScanFace, Accessibility, AirVent, Ambulance, Aperture, AppWindow, Apple, Armchair, Baby, BatteryCharging, Bike, Blocks, Bone, BookImage, BookOpen, Bot, Brain, BrainCircuit, BrickWall, Briefcase, Bug, Building, Building2, Bus, Cake, Calculator, CalendarHeart, Camera, Candy, Car, Carrot, Cat, Cctv, ChefHat, Church, CircleCheck, Citrus, Clapperboard, ClipboardCheck, Code, Coffee, Cog, Coins, Construction, CookingPot, Cpu, CreditCard, Croissant, Crown, CupSoda, DatabaseBackup, Diamond, Dog, DraftingCompass, Drama, Drone, Droplet, Droplets, Drumstick, Dumbbell, Egg, EvCharger, Eye, Factory, Fan, Feather, FerrisWheel, FileText, Film, FireExtinguisher, Fish, Flame, FlaskConical, Flower, Flower2, Footprints, Forklift, Gamepad2, Gauge, Gem, Gift, GlassWater, Glasses, Globe, GraduationCap, Grid2x2, Hamburger, Hammer, HandCoins, HandHelping, HandPlatter, Handbag, HardHat, Headphones, HeartHandshake, HeartPulse, Hexagon, Hospital, Hotel, House, IceCreamCone, Key, KeyRound, Lamp, LandPlot, Landmark, Languages, Laptop, LifeBuoy, MailOpen, Map, Megaphone, MessageCircle, Mic, Microscope, Microwave, Milk, Moon, Music, NotebookPen, Package, PackageSearch, PaintRoller, Paintbrush, Palette, PanelsTopLeft, PartyPopper, PawPrint, PenTool, PencilRuler, PersonStanding, Pickaxe, Pill, Pizza, Plane, Plug, Popcorn, Printer, Receipt, Recycle, Refrigerator, Rocket, Sailboat, Salad, Sandwich, SatelliteDish, Scale, ScanLine, School, Scissors, Server, ShieldCheck, Ship, Shirt, ShoppingBasket, ShoppingCart, Shrub, Smartphone, Sofa, SolarPanel, Sparkle, Sparkles, Speaker, Spool, SprayCan, Sprout, SquareUser, Stamp, Star, Stethoscope, Store, Swords, Syringe, Tent, TestTubes, ToyBrick, Tractor, TrainFront, TrendingUp, Trophy, Truck, Tv, Umbrella, University, UserSearch, Users, UsersRound, UtensilsCrossed, Video, Volleyball, Wand2, Warehouse, WashingMachine, Watch, WavesLadder, Wheat, Wifi, Wine, Wrench, Zap };

type GlyphProps = SVGProps<SVGSVGElement> & { className?: string };

function customGlyph(key: string) {
  const body = C[key];
  if (!body) return null;
  return function CustomGlyph(props: GlyphProps) {
    return (
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width={24} height={24} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" {...props}>
        {body}
      </svg>
    );
  };
}

const CUSTOM_CACHE = new globalThis.Map<string, ((p: GlyphProps) => ReactNode) | null>();

/** Component for a glyph key ("Pizza" or "custom.ring"); null when the key is unknown. */
export function glyphComponent(key: string | null | undefined): ((p: GlyphProps) => ReactNode) | null {
  if (!key) return null;
  if (key.startsWith("custom.")) {
    const k = key.slice(7);
    if (!CUSTOM_CACHE.has(k)) CUSTOM_CACHE.set(k, customGlyph(k));
    return CUSTOM_CACHE.get(k) ?? null;
  }
  return LUCIDE[key] ?? null;
}

/** Every glyph key this file can draw (Lucide names and custom.* keys). */
export const ALL_GLYPH_KEYS: string[] = [...Object.keys(LUCIDE), ...Object.keys(C).map((k) => `custom.${k}`)];
