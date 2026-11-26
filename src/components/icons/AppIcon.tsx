import {
  Archive, Briefcase, Building2, CakeSlice, CalendarCheck, Camera, Car, Coffee, Factory, Fish, Flame, Gem, Globe,
  GraduationCap, HeartPulse, Home, Landmark, Laptop, LayoutDashboard, Leaf, type LucideIcon, Mail, MapPin, Megaphone,
  MessageSquare, PartyPopper, Phone, Pizza, Plane, QrCode, RotateCcw, Sandwich, Scale, Share2, ShieldCheck, ShoppingBag,
  Soup, Sparkles, Store, Sun, Tractor, Trash2, Truck, Utensils, UtensilsCrossed, Wrench,
} from "lucide-react";
import { resolveIcon, type IconCategory, type IconSize } from "@/lib/icon-registry";

const LUCIDE_MAP: Record<string, LucideIcon> = {
  Archive, Briefcase, Building2, CakeSlice, CalendarCheck, Camera, Car, Coffee, Factory, Fish, Flame, Gem, Globe,
  GraduationCap, HeartPulse, Home, Landmark, Laptop, LayoutDashboard, Leaf, Mail, MapPin, Megaphone, MessageSquare,
  PartyPopper, Phone, Pizza, Plane, QrCode, RotateCcw, Sandwich, Scale, Share2, ShieldCheck, ShoppingBag, Soup,
  Sparkles, Store, Sun, Tractor, Trash2, Truck, Utensils, UtensilsCrossed, Wrench,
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