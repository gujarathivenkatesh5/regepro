import {
  Activity,
  Armchair,
  Atom,
  Award,
  Baby,
  BadgeCheck,
  Banknote,
  BarChart3,
  BatteryCharging,
  BedDouble,
  Bike,
  Blocks,
  BookOpen,
  Boxes,
  Briefcase,
  Brush,
  Bug,
  Building,
  Building2,
  CakeSlice,
  Calculator,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarHeart,
  CalendarOff,
  Camera,
  Candy,
  Car,
  ChefHat,
  CircleDot,
  ClipboardList,
  Clock,
  Code2,
  Coffee,
  Cog,
  Coins,
  Compass,
  ConciergeBell,
  CreditCard,
  Crown,
  CupSoda,
  Disc3,
  Droplet,
  Droplets,
  Dumbbell,
  Eye,
  Factory,
  FileSpreadsheet,
  Flame,
  FlaskConical,
  Flower,
  Flower2,
  Footprints,
  Gamepad2,
  Gavel,
  Gem,
  Gift,
  Glasses,
  Globe,
  GraduationCap,
  Hammer,
  HandHeart,
  Handshake,
  HardHat,
  Heart,
  HeartHandshake,
  HeartPulse,
  Home,
  Hospital,
  Hotel,
  IceCreamCone,
  Image,
  Kanban,
  KeyRound,
  Lamp,
  Landmark,
  Laptop,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Leaf,
  ListOrdered,
  type LucideIcon,
  Megaphone,
  MessageSquareReply,
  MessageSquareWarning,
  Microscope,
  Milk,
  Monitor,
  Music,
  Network,
  Nfc,
  Package,
  Paintbrush,
  Palette,
  Palmtree,
  PartyPopper,
  PawPrint,
  PencilRuler,
  PenTool,
  PieChart,
  Pill,
  Plane,
  Plug,
  Presentation,
  Printer,
  QrCode,
  Radio,
  Receipt,
  RefreshCw,
  Scale,
  School,
  Scissors,
  SearchCheck,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Smile,
  Sofa,
  Sparkles,
  Sprout,
  Star,
  Stethoscope,
  Store,
  Target,
  Ticket,
  Timer,
  Tractor,
  TrendingUp,
  Trophy,
  Truck,
  Tv,
  UserPlus,
  Users,
  UsersRound,
  UtensilsCrossed,
  Video,
  Wallet,
  Warehouse,
  Waves,
  Wind,
  Wine,
  Workflow,
  Wrench,
  Zap,
} from "lucide-react";
import { contrastRatio } from "@/lib/theme";
import type { BrandIconStyle, SocialBrandIconDef } from "@/lib/brand-icon-registry";

const ICON_MAP: Record<string, LucideIcon> = {
  Activity,
  Armchair,
  Atom,
  Award,
  Baby,
  BadgeCheck,
  Banknote,
  BarChart3,
  BatteryCharging,
  BedDouble,
  Bike,
  Blocks,
  BookOpen,
  Boxes,
  Briefcase,
  Brush,
  Bug,
  Building,
  Building2,
  CakeSlice,
  Calculator,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarHeart,
  CalendarOff,
  Camera,
  Candy,
  Car,
  ChefHat,
  CircleDot,
  ClipboardList,
  Clock,
  Code2,
  Coffee,
  Cog,
  Coins,
  Compass,
  ConciergeBell,
  CreditCard,
  Crown,
  CupSoda,
  Disc3,
  Droplet,
  Droplets,
  Dumbbell,
  Eye,
  Factory,
  FileSpreadsheet,
  Flame,
  FlaskConical,
  Flower,
  Flower2,
  Footprints,
  Gamepad2,
  Gavel,
  Gem,
  Gift,
  Glasses,
  Globe,
  GraduationCap,
  Hammer,
  HandHeart,
  Handshake,
  HardHat,
  Heart,
  HeartHandshake,
  HeartPulse,
  Home,
  Hospital,
  Hotel,
  IceCreamCone,
  Image,
  Kanban,
  KeyRound,
  Lamp,
  Landmark,
  Laptop,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Leaf,
  ListOrdered,
  Megaphone,
  MessageSquareReply,
  MessageSquareWarning,
  Microscope,
  Milk,
  Monitor,
  Music,
  Network,
  Nfc,
  Package,
  Paintbrush,
  Palette,
  Palmtree,
  PartyPopper,
  PawPrint,
  PencilRuler,
  PenTool,
  PieChart,
  Pill,
  Plane,
  Plug,
  Presentation,
  Printer,
  QrCode,
  Radio,
  Receipt,
  RefreshCw,
  Scale,
  School,
  Scissors,
  SearchCheck,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  ShoppingBasket,
  ShoppingCart,
  Smartphone,
  Smile,
  Sofa,
  Sparkles,
  Sprout,
  Star,
  Stethoscope,
  Store,
  Target,
  Ticket,
  Timer,
  Tractor,
  TrendingUp,
  Trophy,
  Truck,
  Tv,
  UserPlus,
  Users,
  UsersRound,
  UtensilsCrossed,
  Video,
  Wallet,
  Warehouse,
  Waves,
  Wind,
  Wine,
  Workflow,
  Wrench,
  Zap,
};

/**
 * Reusable app-style icon tile supporting all 8 rendering styles,
 * light/dark theme contrast, tooltips, and accessible labels.
 */
export function BrandIcon({
  name,
  label,
  style = "rounded_square",
  accentFrom = "#26d9e8",
  accentTo = "#5574ff",
  size = "md",
  className = "",
}: {
  name: string;
  label: string;
  style?: BrandIconStyle;
  accentFrom?: string;
  accentTo?: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const Icon = ICON_MAP[name] ?? Store;
  const dim =
    size === "sm"
      ? "size-8"
      : size === "lg"
        ? "size-12"
        : style === "dashboard"
          ? "size-12"
          : style === "sidebar"
            ? "size-7"
            : "size-10";
  const iconDim =
    size === "sm"
      ? "size-4"
      : size === "lg" || style === "dashboard"
        ? "size-6"
        : style === "sidebar"
          ? "size-4"
          : "size-5";
  const shape =
    style === "circular" ? "rounded-full" : style === "sidebar" ? "rounded-lg" : "rounded-xl";

  const isGradient =
    style === "gradient" ||
    style === "rounded_square" ||
    style === "circular" ||
    style === "dashboard";
  const isMono = style === "monochrome";
  const isOutline = style === "outline";

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex shrink-0 items-center justify-center shadow-sm transition-transform ${dim} ${shape} ${
        isMono
          ? "bg-muted text-foreground border border-border"
          : isOutline
            ? "bg-transparent border-2 text-foreground"
            : ""
      } ${className}`}
      style={
        isGradient
          ? {
              backgroundImage: `linear-gradient(135deg, ${accentFrom}, ${accentTo})`,
              color:
                contrastRatio(accentFrom, "#ffffff") >= contrastRatio(accentFrom, "#111318")
                  ? "#ffffff"
                  : "#111318",
            }
          : style === "filled"
            ? {
                backgroundColor: accentFrom,
                color:
                  contrastRatio(accentFrom, "#ffffff") >= contrastRatio(accentFrom, "#111318")
                    ? "#ffffff"
                    : "#111318",
              }
            : isOutline
              ? { borderColor: accentFrom, color: accentFrom }
              : undefined
      }
    >
      <Icon className={iconDim} aria-hidden="true" />
    </span>
  );
}

/** Social-media-style branded app icon tile (original monogram framing; never fakes API connection). */
export function SocialBrandBadge({
  brand,
  style = "rounded_square",
  size = "md",
}: {
  brand: SocialBrandIconDef;
  style?: BrandIconStyle;
  size?: "sm" | "md" | "lg";
}) {
  const dim =
    size === "sm" ? "size-8 text-[10px]" : size === "lg" ? "size-12 text-sm" : "size-10 text-xs";
  const shape = style === "circular" ? "rounded-full" : "rounded-xl";
  return (
    <span
      role="img"
      aria-label={brand.label}
      title={`${brand.label} — ${brand.note}`}
      className={`inline-flex shrink-0 items-center justify-center font-bold tracking-tight shadow-sm ${dim} ${shape}`}
      style={{
        backgroundImage: `linear-gradient(135deg, ${brand.accentFrom}, ${brand.accentTo})`,
        color:
          contrastRatio(brand.accentFrom, "#ffffff") >= contrastRatio(brand.accentFrom, "#111318")
            ? "#ffffff"
            : "#111318",
      }}
    >
      {brand.monogram}
    </span>
  );
}
