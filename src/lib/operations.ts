import { formatPhoneForWhatsApp } from "./world-locale";
import { normalizeServiceCategory } from "./review-rules";

// Pure rules for the industry tools: menu orders, bookings, rooms and photo shoots.
// The database re-checks prices, capacity and availability (customer_orders_guard, request_booking,
// room_reservations_guard). Covered by src/test/operations.test.ts.

// ---------- Which tools each business category gets ----------
export const MODULE_TOOLS = ["menu", "orders", "bookings", "rooms", "shoots"] as const;
export type ModuleTool = (typeof MODULE_TOOLS)[number];

type Module = "catalogue" | "bookings" | "rooms" | "studio";
const MODULE_OF: Record<ModuleTool, Module> = { menu: "catalogue", orders: "catalogue", bookings: "bookings", rooms: "rooms", shoots: "studio" };

/** Industry modules switched on by default per business category (owners can change this in "Choose your tools"). */
export const CATEGORY_MODULES: Record<string, Module[]> = {
  food_beverage: ["catalogue"],
  retail_ecommerce: ["catalogue", "bookings"],
  jewelry_accessories: ["catalogue", "bookings"],
  fashion_lifestyle: ["catalogue", "bookings"],
  building_materials_hardware: ["catalogue", "bookings"],
  publishing_stationery: ["catalogue", "bookings"],
  chemical_pharma_distribution: ["catalogue", "bookings"],
  manufacturing_industrial: ["catalogue", "bookings"],
  farming_rural_agritech: ["catalogue", "bookings"],
  pets_agriculture_nature: ["catalogue", "bookings"],
  healthcare_wellness: ["bookings"],
  beauty_personal_care: ["bookings", "catalogue"],
  education_coaching: ["bookings", "catalogue"],
  automotive: ["bookings", "catalogue"],
  home_services_repairs: ["bookings", "catalogue"],
  business_professional_services: ["bookings", "catalogue"],
  legal_notary_compliance: ["bookings", "catalogue"],
  finance_banking: ["bookings", "catalogue"],
  religious_astrological_spiritual: ["bookings", "catalogue"],
  technology_communication: ["bookings", "catalogue"],
  government_public_services: ["bookings"],
  real_estate_construction: ["bookings", "catalogue"],
  rentals_leasing: ["bookings", "catalogue"],
  media_printing_advertising: ["studio", "bookings", "catalogue"],
  travel_tourism: ["rooms", "bookings", "catalogue"],
  photography_videography: ["studio", "bookings", "catalogue"],
  events_entertainment: ["studio", "bookings", "catalogue"],
  custom: ["bookings", "catalogue"],
};

export function moduleToolDefault(businessType: string | null | undefined, tool: ModuleTool): boolean {
  return (CATEGORY_MODULES[businessType ?? ""] ?? []).includes(MODULE_OF[tool]);
}

/** Word used for the menu tool: restaurants have a menu, shops have a catalogue. */
export function catalogueWord(businessType: string | null | undefined): { one: string; many: string; title: string } {
  return businessType === "food_beverage" ? { one: "dish", many: "dishes", title: "Menu" } : { one: "item", many: "items", title: "Catalogue" };
}

// ---------- Orders ----------
export const ORDER_FLOW = ["placed", "accepted", "preparing", "ready", "served", "completed"] as const;
export type OrderStatus = (typeof ORDER_FLOW)[number] | "cancelled";
export const ORDER_LABELS: Record<OrderStatus, string> = {
  placed: "New", accepted: "Accepted", preparing: "Preparing", ready: "Ready", served: "Served", completed: "Completed", cancelled: "Cancelled",
};

const SERVICE_ORDER_TYPES = new Set([
  "beauty_personal_care",
  "healthcare_wellness",
  "automotive",
  "home_services_repairs",
  "business_professional_services",
  "legal_notary_compliance",
  "finance_banking",
  "education_coaching",
  "events_entertainment",
  "photography_videography",
  "travel_tourism",
  "pets_agriculture_nature",
]);

/** Industry-aware order status text so salons/clinics/shops never read "Preparing" or "Served". */
export function orderStatusLabel(
  status: string,
  ctx?: { businessType?: string | null | undefined; industryCategory?: string | null | undefined; isFood?: boolean | undefined },
): string {
  const s = status.trim().toLowerCase();
  const isFood =
    ctx?.isFood ??
    (!ctx?.businessType && !ctx?.industryCategory
      ? true
      : ctx?.businessType === "food_beverage" ||
        ctx?.industryCategory === "food_restaurants_beverages");
  if (isFood) return ORDER_LABELS[s as OrderStatus] ?? status;
  if (s === "preparing") {
    return ctx?.businessType && SERVICE_ORDER_TYPES.has(ctx.businessType)
      ? "In Progress"
      : "Packing";
  }
  if (s === "served") return "Handed Over";
  return ORDER_LABELS[s as OrderStatus] ?? status;
}
export const ORDER_MODES = { dine_in: "At the table", takeaway: "Takeaway", pickup: "Pickup", delivery: "Delivery" } as const;
export type OrderMode = keyof typeof ORDER_MODES;

/** The next kitchen step for an order, or null when it is finished. Takeaway/pickup/delivery skip "served". */
export function nextOrderStatus(status: OrderStatus, mode: OrderMode): OrderStatus | null {
  if (status === "cancelled" || status === "completed") return null;
  if (status === "ready" && mode !== "dine_in") return "completed";
  const i = ORDER_FLOW.indexOf(status as (typeof ORDER_FLOW)[number]);
  return ORDER_FLOW[i + 1] ?? null;
}

export type CartLine = { id: string; qty: number };
export type MenuItem = { id: string; name: string; price: number; is_available: boolean };

/** Cart total from current menu prices (the database recomputes the same on save). */
export function cartTotal(cart: CartLine[], menu: MenuItem[]): number {
  let t = 0;
  for (const l of cart) {
    const m = menu.find((x) => x.id === l.id);
    if (m && l.qty > 0) t += m.price * l.qty;
  }
  return Math.round(t * 100) / 100;
}

/** Removes sold-out / unknown items and clamps quantities to 1–50, max 40 lines. */
export function cleanCart(cart: CartLine[], menu: MenuItem[]): CartLine[] {
  const out: CartLine[] = [];
  for (const l of cart) {
    const m = menu.find((x) => x.id === l.id);
    if (!m || !m.is_available) continue;
    const qty = Math.max(1, Math.min(50, Math.round(l.qty)));
    const existing = out.find((x) => x.id === l.id);
    if (existing) existing.qty = Math.min(50, existing.qty + qty);
    else out.push({ id: l.id, qty });
  }
  return out.slice(0, 40);
}

// ---------- Bookings ----------
export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type WeeklyHours = Partial<Record<Weekday, [string, string][]>>;
export const BOOKING_LABELS = { pending: "Waiting for confirmation", confirmed: "Confirmed", completed: "Completed", cancelled: "Cancelled", no_show: "No-show" } as const;
export type BookingStatus = keyof typeof BOOKING_LABELS;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export function cleanHours(raw: unknown): WeeklyHours {
  const out: WeeklyHours = {};
  if (!raw || typeof raw !== "object") return out;
  for (const d of WEEKDAYS) {
    const v = (raw as Record<string, unknown>)[d];
    if (!Array.isArray(v)) continue;
    out[d] = v
      .filter((w): w is [string, string] => Array.isArray(w) && TIME_RE.test(String(w[0])) && TIME_RE.test(String(w[1])) && String(w[0]) < String(w[1]))
      .slice(0, 4);
  }
  return out;
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Offset (minutes) of a time zone at a UTC instant, e.g. +330 for Asia/Kolkata. */
export function tzOffsetMinutes(tz: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at);
  const g = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"), g("second"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** UTC instant for a wall-clock date/time in a time zone. */
export function zonedToUtc(date: string, minutes: number, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const guess = new Date(Date.UTC(y, m - 1, d, 0, minutes));
  const off = tzOffsetMinutes(tz, guess);
  const first = new Date(guess.getTime() - off * 60000);
  const off2 = tzOffsetMinutes(tz, first);
  return off2 === off ? first : new Date(guess.getTime() - off2 * 60000);
}

/** Weekday key of a YYYY-MM-DD date. */
export function weekdayOf(date: string): Weekday {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return WEEKDAYS[(js + 6) % 7]!;
}

export type SlotInput = {
  date: string;
  hours: WeeklyHours;
  slotMinutes: number;
  durationMin: number;
  capacity: number;
  leadHours: number;
  maxDaysAhead: number;
  tz: string;
  busy: { start_at: string; end_at: string }[];
  now: Date;
};

/** Free start times (UTC ISO strings) for one day: every slot from opening time that fits, honours notice time and capacity. */
export function freeSlots(i: SlotInput): string[] {
  const out: string[] = [];
  const earliest = i.now.getTime() + i.leadHours * 3600000;
  const latest = i.now.getTime() + i.maxDaysAhead * 86400000;
  for (const [open, close] of i.hours[weekdayOf(i.date)] ?? []) {
    for (let m = toMin(open); m + i.durationMin <= toMin(close); m += i.slotMinutes) {
      const start = zonedToUtc(i.date, m, i.tz);
      const end = new Date(start.getTime() + i.durationMin * 60000);
      if (start.getTime() < earliest || start.getTime() > latest) continue;
      const overlapping = i.busy.filter((b) => new Date(b.start_at) < end && new Date(b.end_at) > start).length;
      if (overlapping < i.capacity) out.push(start.toISOString());
    }
  }
  return out;
}

/** Calendar file so a customer can add a confirmed booking to their phone calendar. */
export function bookingIcs(o: { uid: string; title: string; start: string; end: string; location: string }): string {
  const f = (iso: string) => iso.replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (v: string) => v.replace(/[\\,;]/g, (c) => `\\${c}`).replace(/\n/g, "\\n");
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ReviewGeniePro//Bookings//EN", "BEGIN:VEVENT", `UID:${o.uid}@reviewgeniepro`, `DTSTAMP:${f(new Date().toISOString())}`,
    `DTSTART:${f(o.start)}`, `DTEND:${f(o.end)}`, `SUMMARY:${esc(o.title)}`, `LOCATION:${esc(o.location)}`, "END:VEVENT", "END:VCALENDAR"].join("\r\n");
}

/** WhatsApp link with a reminder the owner sends themselves (nothing is sent automatically). */
export function whatsappReminder(phone: string, text: string, country?: string | null): string | null {
  const digits = formatPhoneForWhatsApp(phone, country);
  if (digits.length < 7 || digits.length > 15) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

// ---------- Rooms ----------
export const STAY_LABELS = { enquiry: "Enquiry", confirmed: "Confirmed", checked_in: "Checked in", checked_out: "Checked out", cancelled: "Cancelled" } as const;
export type StayStatus = keyof typeof STAY_LABELS;

export function nights(checkIn: string, checkOut: string): number {
  const a = Date.parse(`${checkIn}T00:00:00Z`);
  const b = Date.parse(`${checkOut}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.max(0, Math.round((b - a) / 86400000)) : 0;
}

export function stayTotal(rate: number, rooms: number, checkIn: string, checkOut: string): number {
  return Math.round(rate * rooms * nights(checkIn, checkOut) * 100) / 100;
}

/** Rooms still free per day for one room type (same rule as the database's rooms_free). */
export function freeByNight(roomsCount: number, from: string, days: number, reservations: { check_in: string; check_out: string; rooms: number; status: string }[]): number[] {
  const out: number[] = [];
  const start = Date.parse(`${from}T00:00:00Z`);
  for (let i = 0; i < days; i++) {
    const day = new Date(start + i * 86400000).toISOString().slice(0, 10);
    const taken = reservations
      .filter((r) => (r.status === "confirmed" || r.status === "checked_in") && r.check_in <= day && r.check_out > day)
      .reduce((a, r) => a + r.rooms, 0);
    out.push(roomsCount - taken);
  }
  return out;
}

// ---------- Studio ----------
export const SHOOT_FLOW = ["enquiry", "booked", "shot", "editing", "delivered"] as const;
export type ShootStatus = (typeof SHOOT_FLOW)[number] | "cancelled";
export const SHOOT_LABELS: Record<ShootStatus, string> = { enquiry: "Enquiry", booked: "Booked", shot: "Shot", editing: "Editing", delivered: "Delivered", cancelled: "Cancelled" };

export function amountDue(total: number, payments: { amount: number }[]): number {
  const paid = payments.reduce((a, p) => a + Number(p.amount), 0);
  return Math.round((total - paid) * 100) / 100;
}

// ---------- Menu import from Business setup ----------
export type SetupServiceForMenuImport = {
  name?: string | null;
  description?: string | null;
  service_category?: string | null;
  sub_services?: readonly (string | null)[] | null;
};

export type MenuImportCatalogRow = {
  business_id: string;
  name: string;
  category: string;
  description: string;
  diet: string;
  price: number;
  is_available: boolean;
  position: number;
};

function menuDietFromSetupCategory(rawCategory: unknown): "" | "veg" | "non_veg" {
  const cat = normalizeServiceCategory(rawCategory);
  if (cat === "Veg") return "veg";
  if (cat === "Non-Veg") return "non_veg";
  return "";
}

/**
 * Expands `business_services` (including every item in `sub_services`) into `catalog_items` rows.
 * When a setup service lists `sub_services`, each dish/item is imported as its own row with
 * `category` set to the parent service's name rather than importing only the category heading.
 */
export function buildMenuImportRowsFromSetup(input: {
  businessId: string;
  setupServices: readonly SetupServiceForMenuImport[];
  existingNames: readonly string[];
  startPosition?: number;
}): MenuImportCatalogRow[] {
  const seen = new Set(
    input.existingNames.map((n) => n.trim().toLowerCase()).filter(Boolean),
  );
  const rows: MenuImportCatalogRow[] = [];
  let pos = Math.max(0, input.startPosition ?? 0);

  const pushRow = (name: string, category: string, description: string, diet: string) => {
    const cleanName = name.trim().slice(0, 120);
    if (!cleanName) return;
    const key = cleanName.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({
      business_id: input.businessId,
      name: cleanName,
      category: category.trim().slice(0, 80),
      description: description.trim().slice(0, 400),
      diet,
      price: 0,
      is_available: false,
      position: pos++,
    });
  };

  for (const svc of input.setupServices) {
    const parentName = String(svc.name ?? "").trim();
    const diet = menuDietFromSetupCategory(svc.service_category);
    const subs = Array.isArray(svc.sub_services)
      ? svc.sub_services.map((x) => String(x ?? "").trim()).filter(Boolean)
      : [];
    if (subs.length > 0) {
      for (const dish of subs) {
        pushRow(dish, parentName, "", diet);
      }
      continue;
    }
    if (parentName) {
      pushRow(parentName, "", String(svc.description ?? ""), diet);
    }
  }
  return rows;
}
