import {
  Archive, Banknote, BookOpen, BrickWall, Briefcase, Brush, Building2, CakeSlice, CalendarCheck, Camera, Car, Church, Coffee,
  Dumbbell, Factory, Fish, Flame, FlaskConical, Gem, Globe, GraduationCap, Hammer, HardHat, HeartPulse, Home, Hotel, KeyRound,
  Landmark, Laptop, LayoutDashboard, Leaf, type LucideIcon, Mail, MapPin, Megaphone, MessageSquare, PartyPopper, PawPrint, Phone,
  Pizza, Plane, Printer, QrCode, RotateCcw, Sandwich, Scale, Scissors, Share2, ShieldCheck, Shirt, ShoppingBag, Soup, Sparkles,
  Stethoscope, Store, Sun, Tractor, Trash2, Truck, Utensils, UtensilsCrossed, Wrench,
} from "lucide-react";
import { resolveIcon, type IconCategory, type IconSize } from "@/lib/icon-registry";

const LUCIDE_MAP: Record<string, LucideIcon> = {
  Archive, Banknote, BookOpen, BrickWall, Briefcase, Brush, Building2, CakeSlice, CalendarCheck, Camera, Car, Church, Coffee,
  Dumbbell, Factory, Fish, Flame, FlaskConical, Gem, Globe, GraduationCap, Hammer, HardHat, HeartPulse, Home, Hotel, KeyRound,
  Landmark, Laptop, LayoutDashboard, Leaf, Mail, MapPin, Megaphone, MessageSquare, PartyPopper, PawPrint, Phone, Pizza, Plane,
  Printer, QrCode, RotateCcw, Sandwich, Scale, Scissors, Share2, ShieldCheck, Shirt, ShoppingBag, Soup, Sparkles, Stethoscope,
  Store, Sun, Tractor, Trash2, Truck, Utensils, UtensilsCrossed, Wrench,
};

export function AppIcon({
  id, category, size = 20, className = "", label,
}: { id: string | null | undefined; category?: IconCategory; size?: IconSize; className?: string; label?: string }) {
  const entry = resolveIcon(id, category);
  const Icon = LUCIDE_MAP[entry.lucide] ?? Store;
  return (
    <Icon
      width={size}
      height={size}
      className={`shrink-0 ${className}`}
      aria-hidden={label ? undefined : true}
      aria-label={label}
      role={label ? "img" : undefined}
    />
  );
}