// Pure business rules for ReviewGeniePro's Complete Business Operations Suite.
// Covers: Table statuses & colors, GST tax math (inclusive/exclusive, intra/inter-state),
// KOT/BOT station routing, recipe cost & stock deduction math, split payments & cash drawer,
// queue wait-time estimation, and the 10-industry module directory.
import { usesFoodDietaryCategory } from "./feature-registry";

export type IndustryCopyContext = {
  businessType?: string | null | undefined;
  industryCategory?: string | null | undefined;
};

const LEGACY_FOOD_STATION_RE =
  /^(main kitchen|default kitchen|kitchen|kot|bar|main bar|default bar|beverage counter)$/i;

const SERVICE_PREP_TYPES = new Set([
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

/** Default fulfilment station name tailored to the business industry (avoids "Main Kitchen" on salons/shops). */
export function defaultStationLabel(
  ctx?: IndustryCopyContext & { kind?: "kot" | "bot" | undefined },
): string {
  const isFood =
    !ctx?.businessType && !ctx?.industryCategory ? true : usesFoodDietaryCategory(ctx);
  if (isFood) return ctx?.kind === "bot" ? "Bar" : "Main Kitchen";
  if (ctx?.kind === "bot") return "Service Counter";
  if (ctx?.industryCategory === "sports_fitness_wellness") return "Front Desk";
  switch (ctx?.businessType) {
    case "beauty_personal_care":
      return "Service Desk";
    case "healthcare_wellness":
      return "Care Desk";
    case "automotive":
    case "home_services_repairs":
      return "Service Bay";
    case "photography_videography":
    case "media_printing_advertising":
    case "events_entertainment":
      return "Production Desk";
    case "education_coaching":
      return "Academic Desk";
    case "travel_tourism":
      return "Concierge Desk";
    default:
      return "Order Desk";
  }
}

/**
 * Formats a ticket station name for display. For non-food businesses, legacy "Main Kitchen" / "Bar"
 * defaults saved on older tickets are normalized to the business's real industry desk name.
 */
export function displayStationLabel(
  stationName: string | null | undefined,
  ctx?: IndustryCopyContext & { kind?: "kot" | "bot" | undefined },
): string {
  const clean = (stationName ?? "").trim();
  const isFood =
    !ctx?.businessType && !ctx?.industryCategory ? true : usesFoodDietaryCategory(ctx);
  if (isFood) return clean || defaultStationLabel(ctx);
  if (!clean || LEGACY_FOOD_STATION_RE.test(clean)) {
    return defaultStationLabel(ctx);
  }
  return clean;
}

/** Translates internal ticket status ("new", "preparing", "served") into industry-appropriate labels. */
export function ticketStatusLabelForBusiness(
  status: TicketStatus | string,
  ctx?: IndustryCopyContext,
): string {
  const s = status.trim().toLowerCase();
  const isFood =
    !ctx?.businessType && !ctx?.industryCategory ? true : usesFoodDietaryCategory(ctx);
  if (isFood) {
    return TICKET_STATUS_META[s as TicketStatus]?.label ?? status;
  }
  if (s === "preparing") {
    return ctx?.businessType && SERVICE_PREP_TYPES.has(ctx.businessType)
      ? "In Progress"
      : "Packing";
  }
  if (s === "served") return "Handed Over";
  return TICKET_STATUS_META[s as TicketStatus]?.label ?? status;
}

export type TableStatus =
  | "available"
  | "reserved"
  | "occupied"
  | "order_placed"
  | "preparing"
  | "ready_to_serve"
  | "bill_requested"
  | "payment_pending"
  | "paid"
  | "cleaning"
  | "out_of_service";

export const TABLE_STATUS_META: Record<
  TableStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  available: {
    label: "Available",
    badgeClass: "bg-success/15 text-success border-success/40",
    dotClass: "bg-success",
  },
  reserved: {
    label: "Reserved",
    badgeClass: "bg-secondary/15 text-secondary border-secondary/40",
    dotClass: "bg-secondary",
  },
  occupied: {
    label: "Occupied",
    badgeClass: "bg-primary/15 text-primary border-primary/40",
    dotClass: "bg-primary",
  },
  order_placed: {
    label: "Order placed",
    badgeClass: "bg-primary/20 text-primary border-primary/50",
    dotClass: "bg-primary",
  },
  preparing: {
    label: "Preparing",
    badgeClass: "bg-warning/15 text-warning border-warning/40",
    dotClass: "bg-warning",
  },
  ready_to_serve: {
    label: "Ready to serve",
    badgeClass: "bg-success/20 text-success border-success/50",
    dotClass: "bg-success",
  },
  bill_requested: {
    label: "Bill requested",
    badgeClass: "bg-warning/20 text-warning border-warning/50",
    dotClass: "bg-warning",
  },
  payment_pending: {
    label: "Payment pending",
    badgeClass: "bg-destructive/15 text-destructive border-destructive/40",
    dotClass: "bg-destructive",
  },
  paid: {
    label: "Paid",
    badgeClass: "bg-success/15 text-success border-success/40",
    dotClass: "bg-success",
  },
  cleaning: {
    label: "Cleaning",
    badgeClass: "bg-muted text-muted-foreground border-border",
    dotClass: "bg-muted-foreground",
  },
  out_of_service: {
    label: "Out of service",
    badgeClass: "bg-destructive/10 text-destructive border-destructive/30",
    dotClass: "bg-destructive",
  },
};

export interface TaxConfigInput {
  defaultTaxRate: number;
  pricesIncludeTax: boolean;
  interstateMode: boolean;
  serviceChargeEnabled: boolean;
  serviceChargePct: number;
}

export interface BillLineInput {
  price: number;
  qty: number;
  taxRate?: number | null;
}

export interface BillBreakdown {
  subtotal: number;
  discount: number;
  taxableAmount: number;
  serviceCharge: number;
  cgst: number;
  sgst: number;
  igst: number;
  taxTotal: number;
  grandTotal: number;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Configurable GST & service charge calculator. Never uses hardcoded tax slabs. */
export function calculateGstBill(
  lines: BillLineInput[],
  discountInput: number,
  cfg: TaxConfigInput,
  tableServiceChargePct?: number,
): BillBreakdown {
  const gross = r2(
    lines.reduce((s, l) => s + Math.max(0, l.price) * Math.max(0, Number(l.qty) || 0), 0),
  );
  const discount = r2(Math.min(gross, Math.max(0, discountInput)));
  const netRatio = gross > 0 ? (gross - discount) / gross : 0;

  let taxableTotal = 0;
  let taxTotal = 0;

  for (const line of lines) {
    const qty = Math.max(0, Number(line.qty) || 0);
    const lineGross = Math.max(0, line.price) * qty * netRatio;
    const rate = Math.max(0, Math.min(40, line.taxRate ?? cfg.defaultTaxRate));
    if (cfg.pricesIncludeTax && rate > 0) {
      const base = lineGross / (1 + rate / 100);
      taxableTotal += base;
      taxTotal += lineGross - base;
    } else {
      taxableTotal += lineGross;
      taxTotal += (lineGross * rate) / 100;
    }
  }

  taxableTotal = r2(taxableTotal);
  taxTotal = r2(taxTotal);

  const scPct = cfg.serviceChargeEnabled
    ? Math.max(0, Math.min(25, tableServiceChargePct ?? cfg.serviceChargePct))
    : 0;
  const serviceCharge = r2((taxableTotal * scPct) / 100);

  const cgst = cfg.interstateMode ? 0 : r2(taxTotal / 2);
  const sgst = cfg.interstateMode ? 0 : r2(taxTotal - cgst);
  const igst = cfg.interstateMode ? taxTotal : 0;

  const grandTotal = r2(taxableTotal + taxTotal + serviceCharge);

  return {
    subtotal: gross,
    discount,
    taxableAmount: taxableTotal,
    serviceCharge,
    cgst,
    sgst,
    igst,
    taxTotal,
    grandTotal,
  };
}

export interface RoutableOrderItem {
  name: string;
  qty: number;
  customizations?: string;
  specialNote?: string;
  stationId: string | null;
  stationName: string;
  stationKind: "kot" | "bot";
  targetPrepMin?: number;
}

export interface StationTicketGroup {
  stationId: string | null;
  stationName: string;
  ticketKind: "kot" | "bot";
  targetPrepMin: number;
  items: RoutableOrderItem[];
}

/** Splits a single customer order into separate KOT & BOT tickets per station. */
export function splitItemsIntoStationTickets(
  items: RoutableOrderItem[],
  ctx?: IndustryCopyContext,
): StationTicketGroup[] {
  const map = new Map<string, StationTicketGroup>();
  for (const item of items) {
    if (item.qty <= 0) continue;
    const key = `${item.stationKind}:${item.stationId ?? "default"}:${item.stationName}`;
    const existing = map.get(key);
    if (existing) {
      existing.items.push(item);
      existing.targetPrepMin = Math.max(existing.targetPrepMin, item.targetPrepMin ?? 15);
    } else {
      map.set(key, {
        stationId: item.stationId,
        stationName:
          item.stationName ||
          defaultStationLabel({ ...ctx, kind: item.stationKind }),
        ticketKind: item.stationKind,
        targetPrepMin: item.targetPrepMin ?? 15,
        items: [item],
      });
    }
  }
  return [...map.values()];
}

export type TicketStatus = "new" | "accepted" | "preparing" | "ready" | "served" | "cancelled";

export const TICKET_NEXT_STATUS: Record<TicketStatus, TicketStatus | null> = {
  new: "accepted",
  accepted: "preparing",
  preparing: "ready",
  ready: "served",
  served: null,
  cancelled: null,
};

export const TICKET_STATUS_META: Record<
  TicketStatus,
  { label: string; badgeClass: string; order: number }
> = {
  new: {
    label: "New",
    badgeClass: "bg-primary/15 text-primary border-primary/40",
    order: 0,
  },
  accepted: {
    label: "Accepted",
    badgeClass: "bg-secondary/15 text-secondary border-secondary/40",
    order: 1,
  },
  preparing: {
    label: "Preparing",
    badgeClass: "bg-warning/15 text-warning border-warning/40",
    order: 2,
  },
  ready: {
    label: "Ready",
    badgeClass: "bg-success/20 text-success border-success/50",
    order: 3,
  },
  served: {
    label: "Served",
    badgeClass: "bg-muted text-muted-foreground border-border",
    order: 4,
  },
  cancelled: {
    label: "Cancelled",
    badgeClass: "bg-destructive/15 text-destructive border-destructive/40",
    order: 5,
  },
};

/**
 * Computes parent order & table status safely across ALL station tickets for one order.
 * Prevents a fast BAR/BOT ticket from prematurely marking a whole order "ready" while
 * the main kitchen KOT is still preparing.
 */
export function deriveOrderStatusFromTickets(
  tickets: { status: TicketStatus }[],
): { orderStatus: "placed" | "accepted" | "preparing" | "ready" | "served" | null; tableStatus: TableStatus | null } {
  const active = tickets.filter((t) => t.status !== "cancelled");
  if (active.length === 0) return { orderStatus: null, tableStatus: null };
  if (active.every((t) => t.status === "served")) {
    return { orderStatus: "served", tableStatus: "occupied" };
  }
  if (active.every((t) => t.status === "ready" || t.status === "served")) {
    return { orderStatus: "ready", tableStatus: "ready_to_serve" };
  }
  if (active.some((t) => t.status === "preparing" || t.status === "ready" || t.status === "served")) {
    return { orderStatus: "preparing", tableStatus: "preparing" };
  }
  if (active.some((t) => t.status === "accepted")) {
    return { orderStatus: "accepted", tableStatus: "order_placed" };
  }
  return { orderStatus: "placed", tableStatus: "order_placed" };
}

export function isTicketDelayed(
  createdAtIso: string,
  targetPrepMin: number,
  status: TicketStatus,
  nowMs = Date.now(),
): boolean {
  if (status === "served" || status === "cancelled" || status === "ready") return false;
  const elapsedMin = (nowMs - new Date(createdAtIso).getTime()) / 60_000;
  return elapsedMin > targetPrepMin;
}

export interface RecipeIngredientCalc {
  productId: string;
  qtyPerServing: number;
  costPerUnit: number;
}

/** Computes total ingredient cost & per-product stock deduction including wastage %. */
export function computeRecipeConsumption(
  ingredients: RecipeIngredientCalc[],
  servingsSold: number,
  wastagePct: number,
  yieldQty = 1,
): {
  estimatedCostPerServing: number;
  deductions: { productId: string; qtyToDeduct: number }[];
} {
  const safeYield = Math.max(0.01, yieldQty);
  const wasteFactor = 1 + Math.max(0, Math.min(50, wastagePct)) / 100;
  const factor = (Math.max(0, servingsSold) / safeYield) * wasteFactor;
  const estimatedCostPerServing = r2(
    ingredients.reduce(
      (s, i) => s + ((Math.max(0, i.qtyPerServing) * wasteFactor) / safeYield) * i.costPerUnit,
      0,
    ),
  );
  const deductions = ingredients
    .filter((i) => i.qtyPerServing > 0)
    .map((i) => ({
      productId: i.productId,
      qtyToDeduct: Math.round(i.qtyPerServing * factor * 1000) / 1000,
    }));
  return { estimatedCostPerServing, deductions };
}

export function reconcilePayments(
  grandTotal: number,
  payments: { amount: number; status: string }[],
): {
  paidTotal: number;
  refundedTotal: number;
  balance: number;
  paymentStatus: "unpaid" | "partial" | "paid" | "refunded";
} {
  const verifiedTotal = payments
    .filter((p) => p.status === "verified")
    .reduce((s, p) => s + Math.max(0, p.amount), 0);
  const refundedTotal = r2(
    payments.filter((p) => p.status === "refunded").reduce((s, p) => s + Math.max(0, p.amount), 0),
  );
  const paidTotal = r2(Math.max(0, verifiedTotal - refundedTotal));
  const balance = r2(Math.max(0, grandTotal - paidTotal));
  const paymentStatus =
    refundedTotal > 0 && paidTotal <= 0.01
      ? "refunded"
      : paidTotal <= 0
        ? "unpaid"
        : balance <= 0.01
          ? "paid"
          : "partial";
  return { paidTotal, refundedTotal, balance, paymentStatus };
}

export function computeDrawerVariance(
  openingCash: number,
  cashSales: number,
  cashRefunds: number,
  countedCash: number,
): { expectedCash: number; variance: number } {
  const expectedCash = r2(openingCash + cashSales - cashRefunds);
  const variance = r2(countedCash - expectedCash);
  return { expectedCash, variance };
}

export function estimateWaitMinutes(
  waitingPartiesAhead: number,
  partySize: number,
  avgTurnoverMin = 25,
): number {
  if (waitingPartiesAhead <= 0) return 5;
  const sizeFactor = partySize >= 6 ? 1.35 : partySize >= 4 ? 1.15 : 1;
  return Math.round(Math.max(5, waitingPartiesAhead * (avgTurnoverMin * 0.4) * sizeFactor));
}

export function isValidQrTokenFormat(token: string): boolean {
  return /^[a-zA-Z0-9_-]{8,40}$/.test(token.trim());
}

export type IndustryKey =
  | "retail"
  | "supermarket"
  | "salon"
  | "clinic"
  | "gym"
  | "hotel"
  | "education"
  | "jewellery"
  | "automobile"
  | "services";

export interface IndustryModuleDef {
  key: IndustryKey;
  title: string;
  subtitle: string;
  recordTypes: { key: string; label: string }[];
  existingLinks: { label: string; tab: string }[];
  privacyNote?: string;
}

export const INDUSTRY_MODULES: IndustryModuleDef[] = [
  {
    key: "retail",
    title: "Retail Shops",
    subtitle: "Multi-counter sales, returns, exchanges, customer credit & barcode SKUs.",
    recordTypes: [
      { key: "return_exchange", label: "Return / Exchange" },
      { key: "credit_sale", label: "Customer Credit Ledger" },
      { key: "counter_note", label: "Multi-Counter Handover" },
    ],
    existingLinks: [
      { label: "Products & barcodes", tab: "products" },
      { label: "Stock ledger", tab: "stock" },
      { label: "Invoices", tab: "invoices" },
    ],
  },
  {
    key: "supermarket",
    title: "Supermarkets & Grocery",
    subtitle: "Perishable stock, batch expiry alerts, bulk reconciliation & scale notes.",
    recordTypes: [
      { key: "expiry_audit", label: "Batch / Expiry Audit" },
      { key: "daily_reconcile", label: "Daily Stock Reconciliation" },
      { key: "bulk_pack", label: "Bulk / Weight Item" },
    ],
    existingLinks: [
      { label: "Stock & batches", tab: "stock" },
      { label: "Purchase orders", tab: "purchase_orders" },
      { label: "Suppliers", tab: "suppliers" },
    ],
  },
  {
    key: "salon",
    title: "Salons & Spas",
    subtitle: "Packages, staff commissions, no-show tracking & repeat care reminders.",
    recordTypes: [
      { key: "package_sale", label: "Service Package" },
      { key: "commission_entry", label: "Staff Commission" },
      { key: "no_show", label: "No-Show Follow-up" },
      { key: "bridal_booking", label: "Bridal / Event Slot" },
      { key: "stylist_session", label: "Stylist / Therapist Appointment" },
    ],
    existingLinks: [
      { label: "Appointments", tab: "appointments" },
      { label: "Service Catalogue", tab: "menu" },
      { label: "Loyalty", tab: "loyalty" },
    ],
  },
  {
    key: "clinic",
    title: "Clinics & Healthcare",
    subtitle: "Administrative visit intake, consultation billing & follow-up reminders.",
    recordTypes: [
      { key: "admin_intake", label: "Admin Visit Intake" },
      { key: "consultation_bill", label: "Consultation Receipt" },
      { key: "followup_reminder", label: "Follow-up Reminder" },
      { key: "surgery_schedule", label: "Surgery / Procedure Schedule" },
      { key: "doctor_round", label: "Doctor Round / Visit" },
      { key: "opd_visit", label: "OPD Appointment / Slot" },
      { key: "diagnostic_slot", label: "Lab / Scan / Diagnostic" },
    ],
    existingLinks: [
      { label: "Doctor schedules", tab: "appointments" },
      { label: "Queue tokens", tab: "queue" },
      { label: "Invoices", tab: "invoices" },
    ],
    privacyNote:
      "Administrative records only. Keep diagnoses, prescriptions, and clinical notes outside marketing CRM.",
  },
  {
    key: "gym",
    title: "Gyms & Fitness",
    subtitle: "Membership plans, renewals, trainer assignments & PT sessions.",
    recordTypes: [
      { key: "membership_plan", label: "Membership / Renewal" },
      { key: "pt_session", label: "Personal Training Session" },
      { key: "member_checkin", label: "Member Check-In" },
    ],
    existingLinks: [
      { label: "Attendance", tab: "attendance" },
      { label: "Loyalty & passes", tab: "loyalty" },
      { label: "Invoices", tab: "invoices" },
    ],
  },
  {
    key: "hotel",
    title: "Hotels & Accommodations",
    subtitle: "Housekeeping, room-service folio notes, check-in/out & occupancy ops.",
    recordTypes: [
      { key: "housekeeping", label: "Housekeeping Task" },
      { key: "room_folio", label: "Room Service Folio" },
      { key: "guest_checkin", label: "Check-In / Out Log" },
    ],
    existingLinks: [
      { label: "Room bookings", tab: "rooms" },
      { label: "POS & Orders", tab: "pos_floor" },
      { label: "Invoices", tab: "invoices" },
    ],
  },
  {
    key: "education",
    title: "Education & Coaching",
    subtitle: "Admissions, batches, fee installments & parent follow-ups.",
    recordTypes: [
      { key: "admission", label: "Student Admission" },
      { key: "batch_plan", label: "Course / Batch" },
      { key: "fee_installment", label: "Fee Installment" },
    ],
    existingLinks: [
      { label: "Customers / Students", tab: "customers" },
      { label: "Attendance", tab: "attendance" },
      { label: "Invoices", tab: "invoices" },
    ],
  },
  {
    key: "jewellery",
    title: "Jewellery & High-Value Retail",
    subtitle: "Weight & purity SKUs, approved rate sheets, custom orders & repairs.",
    recordTypes: [
      { key: "weight_sku", label: "Weight / Purity SKU" },
      { key: "rate_approval", label: "Approved Metal Rate" },
      { key: "repair_custom", label: "Repair / Custom Order" },
    ],
    existingLinks: [
      { label: "Products", tab: "products" },
      { label: "Stock audit", tab: "stock" },
      { label: "Invoices", tab: "invoices" },
    ],
    privacyNote: "Rates are manual/approved entries only — live bullion feeds are not invented.",
  },
  {
    key: "automobile",
    title: "Automobile Service Centres",
    subtitle: "Vehicle records, job cards, spare parts, labour charges & service reminders.",
    recordTypes: [
      { key: "job_card", label: "Service Job Card" },
      { key: "vehicle_record", label: "Vehicle Record" },
      { key: "labour_estimate", label: "Parts & Labour Estimate" },
      { key: "bay_inspection", label: "Bay Inspection / Test Drive" },
    ],
    existingLinks: [
      { label: "Appointments", tab: "appointments" },
      { label: "Spare parts stock", tab: "stock" },
      { label: "Invoices", tab: "invoices" },
    ],
  },
  {
    key: "services",
    title: "General Service Businesses",
    subtitle: "Work orders, technician assignment, customer approvals & payment tracking.",
    recordTypes: [
      { key: "work_order", label: "Work Order" },
      { key: "quotation_note", label: "Estimate / Approval" },
      { key: "followup", label: "Follow-up Task" },
      { key: "site_visit", label: "Client Site Visit / Inspection" },
      { key: "installation", label: "Installation / Setup" },
    ],
    existingLinks: [
      { label: "Projects", tab: "projects" },
      { label: "Quotations", tab: "quotes" },
      { label: "Invoices", tab: "invoices" },
    ],
  },
];

export interface IndustryExtraFieldDef {
  key: string;
  label: string;
  type: "text" | "number" | "date" | "select";
  placeholder?: string;
  options?: readonly string[];
}

export interface IndustryFieldCopy {
  staffLabel: string;
  customerLabel: string;
  titleFieldLabel: string;
  titlePlaceholder: string;
  dateFieldLabel: string;
  timeFieldLabel: string;
  locationPlaceholder: string;
  locationFieldLabel: string;
  extraTagLabel: string;
  extraTagPlaceholder: string;
  amountFieldLabel: string;
  amountPlaceholder: string;
  notesFieldLabel: string;
  notesPlaceholder: string;
  shortBoardTitle: string;
  boardSubtitle: string;
  extraFields: readonly IndustryExtraFieldDef[];
}

const INDUSTRY_FIELD_COPY: Record<IndustryKey, IndustryFieldCopy> = {
  retail: {
    staffLabel: "Sales executive",
    customerLabel: "Customer",
    titleFieldLabel: "Item / return / credit title",
    titlePlaceholder: "Return, exchange, alteration or credit entry",
    dateFieldLabel: "Follow-up / delivery date",
    timeFieldLabel: "Visit / pickup time",
    locationPlaceholder: "Counter / floor section",
    locationFieldLabel: "Counter / floor",
    extraTagLabel: "Bill ref / SKU",
    extraTagPlaceholder: "Bill no / SKU (e.g. INV-204 · Size L)",
    amountFieldLabel: "Bill / credit amount",
    amountPlaceholder: "Bill / credit value",
    notesFieldLabel: "Return / credit notes",
    notesPlaceholder: "Return condition, fitting or customer credit terms",
    shortBoardTitle: "Store Counter & Exchange",
    boardSubtitle: "Kanban workbench for store executives, exchanges, alterations, and counters.",
    extraFields: [
      {
        key: "resolution_type",
        label: "Resolution type",
        type: "select",
        options: ["Exchange", "Store Credit", "Refund", "Alteration", "Credit Settlement"],
      },
      { key: "item_qty", label: "Variant / qty", type: "text", placeholder: "Variant / size / qty (e.g. Black · 2 pcs)" },
    ],
  },
  supermarket: {
    staffLabel: "Floor supervisor",
    customerLabel: "Vendor / customer",
    titleFieldLabel: "Batch / audit / reconcile title",
    titlePlaceholder: "Batch / expiry audit or daily stock reconcile",
    dateFieldLabel: "Audit / check date",
    timeFieldLabel: "Shift / check time",
    locationPlaceholder: "Aisle / rack / chiller bay",
    locationFieldLabel: "Aisle / rack / chiller",
    extraTagLabel: "Batch / barcode",
    extraTagPlaceholder: "Batch code / barcode (e.g. B-42 · EAN)",
    amountFieldLabel: "Stock / variance value",
    amountPlaceholder: "Stock / variance value",
    notesFieldLabel: "Shelf & storage notes",
    notesPlaceholder: "Cold-chain notes, shelf count or vendor return details",
    shortBoardTitle: "Batch Audit & Shelf Ops",
    boardSubtitle: "Kanban workbench for floor supervisors, batch expiry audits, and stock bays.",
    extraFields: [
      { key: "expiry_date", label: "Batch expiry date", type: "date" },
      { key: "qty_units", label: "Pack qty & unit", type: "text", placeholder: "Weight / crates (e.g. 25 kg · 6 packs)" },
    ],
  },
  salon: {
    staffLabel: "Stylist / therapist",
    customerLabel: "Client",
    titleFieldLabel: "Treatment / package title",
    titlePlaceholder: "Service package, bridal slot or treatment",
    dateFieldLabel: "Appointment / follow-up date",
    timeFieldLabel: "Slot time",
    locationPlaceholder: "Chair / therapy suite / styling station",
    locationFieldLabel: "Chair / suite / station",
    extraTagLabel: "Shade / formula",
    extraTagPlaceholder: "Shade / formula (e.g. 6N + 20v)",
    amountFieldLabel: "Service / package price",
    amountPlaceholder: "Package / service price",
    notesFieldLabel: "Client & sensitivity notes",
    notesPlaceholder: "Client preferences, sensitivity notes or home-care advice",
    shortBoardTitle: "Stylist Job & Client Care",
    boardSubtitle: "Kanban workbench for stylists, therapists, bridal teams, and beauty chairs.",
    extraFields: [
      {
        key: "visit_mode",
        label: "Visit mode",
        type: "select",
        options: ["In-Salon", "Bridal Home / Venue", "Trial Session", "Package Follow-up"],
      },
      { key: "duration_min", label: "Duration (mins)", type: "number", placeholder: "Duration mins (e.g. 60)" },
      { key: "commission_pct", label: "Commission %", type: "number", placeholder: "Stylist commission % (e.g. 15)" },
    ],
  },
  clinic: {
    staffLabel: "Doctor / clinician",
    customerLabel: "Patient",
    titleFieldLabel: "Visit / procedure / OPD title",
    titlePlaceholder: "Admin intake, OPD slot or lab schedule",
    dateFieldLabel: "Visit / procedure date",
    timeFieldLabel: "Slot / check-in time",
    locationPlaceholder: "Consultation room / OT / diagnostic bay",
    locationFieldLabel: "Consultation room / OT",
    extraTagLabel: "OPD token / dept",
    extraTagPlaceholder: "Token / dept tag (e.g. Dental · OP-14)",
    amountFieldLabel: "Consultation / receipt fee",
    amountPlaceholder: "Consultation / receipt fee",
    notesFieldLabel: "Scheduling notes (non-clinical)",
    notesPlaceholder: "Scheduling notes only (keep clinical diagnoses outside CRM)",
    shortBoardTitle: "Care Tasks & OPD Flow",
    boardSubtitle: "Kanban workbench for doctors, surgeons, nurses, consultation rooms, and lab teams.",
    extraFields: [
      {
        key: "visit_kind",
        label: "Visit category",
        type: "select",
        options: ["New Consultation", "Follow-up Visit", "Diagnostics / Lab", "Procedure Slot"],
      },
      { key: "referral_dept", label: "Referring dept", type: "text", placeholder: "Referring unit / desk (admin only)" },
    ],
  },
  gym: {
    staffLabel: "Trainer / coach",
    customerLabel: "Member",
    titleFieldLabel: "Membership / PT plan title",
    titlePlaceholder: "Membership plan, renewal or PT session",
    dateFieldLabel: "Session / start date",
    timeFieldLabel: "Batch / PT time",
    locationPlaceholder: "Workout floor / studio / turf zone",
    locationFieldLabel: "Studio / zone / floor",
    extraTagLabel: "Plan tier / goal",
    extraTagPlaceholder: "Plan tier / goal (e.g. 6M Strength · PT)",
    amountFieldLabel: "Membership / PT fee",
    amountPlaceholder: "Membership / PT fee",
    notesFieldLabel: "Training & renewal notes",
    notesPlaceholder: "Batch timing, trainer goals or renewal notes",
    shortBoardTitle: "Trainer & Member Sessions",
    boardSubtitle: "Kanban workbench for trainers, coaches, PT sessions, and member check-ins.",
    extraFields: [
      {
        key: "batch_slot",
        label: "Training batch",
        type: "select",
        options: ["Morning Batch", "Mid-Day", "Evening Batch", "1-on-1 PT"],
      },
      { key: "renewal_date", label: "Renewal date", type: "date" },
    ],
  },
  hotel: {
    staffLabel: "Housekeeping / concierge",
    customerLabel: "Guest",
    titleFieldLabel: "Room / guest request title",
    titlePlaceholder: "Room folio, housekeeping or check-in task",
    dateFieldLabel: "Stay / task date",
    timeFieldLabel: "Check-in / task time",
    locationPlaceholder: "Room no / wing / floor",
    locationFieldLabel: "Room / wing / floor",
    extraTagLabel: "Booking / folio ID",
    extraTagPlaceholder: "Booking / folio ref (e.g. RES-308)",
    amountFieldLabel: "Folio / extra charge",
    amountPlaceholder: "Folio / extra charge",
    notesFieldLabel: "Guest preference & room notes",
    notesPlaceholder: "Guest preference, extra linen or check-out instructions",
    shortBoardTitle: "Front Desk & Guest Tasks",
    boardSubtitle: "Kanban workbench for front desk, housekeeping, concierge, and room-service teams.",
    extraFields: [
      {
        key: "housekeeping_state",
        label: "Room state",
        type: "select",
        options: ["Ready / Clean", "Turn-down", "Deep Clean", "Guest In-Room"],
      },
      { key: "pax_count", label: "Guest count", type: "text", placeholder: "Guests (e.g. 2 Adults · Extra bed)" },
    ],
  },
  education: {
    staffLabel: "Faculty / mentor",
    customerLabel: "Student",
    titleFieldLabel: "Admission / batch / fee title",
    titlePlaceholder: "Admission, batch enrollment or fee record",
    dateFieldLabel: "Batch / due date",
    timeFieldLabel: "Class / counseling time",
    locationPlaceholder: "Classroom / lab / campus hall",
    locationFieldLabel: "Classroom / batch room",
    extraTagLabel: "Roll no / student ID",
    extraTagPlaceholder: "Roll no / ID (e.g. BATCH-B2-019)",
    amountFieldLabel: "Tuition / installment fee",
    amountPlaceholder: "Tuition / installment fee",
    notesFieldLabel: "Student & timetable notes",
    notesPlaceholder: "Guardian contact, timetable or exam schedule notes",
    shortBoardTitle: "Admissions & Batch Desk",
    boardSubtitle: "Kanban workbench for faculty, mentors, admissions, and student batches.",
    extraFields: [
      {
        key: "fee_cycle",
        label: "Fee cycle",
        type: "select",
        options: ["Admission", "Monthly Installment", "Term Fee", "Exam / Material Fee"],
      },
      { key: "batch_name", label: "Course / batch", type: "text", placeholder: "Course / batch (e.g. Foundation Morning)" },
    ],
  },
  jewellery: {
    staffLabel: "Showroom exec / goldsmith",
    customerLabel: "Customer",
    titleFieldLabel: "Custom order / ornament title",
    titlePlaceholder: "Custom ornament, repair or weight SKU",
    dateFieldLabel: "Delivery / trial date",
    timeFieldLabel: "Showroom / pickup time",
    locationPlaceholder: "Showroom counter / artisan workshop",
    locationFieldLabel: "Counter / workshop",
    extraTagLabel: "HUID / hallmark tag",
    extraTagPlaceholder: "HUID / design tag (e.g. HUID-916-A12)",
    amountFieldLabel: "Metal + making value",
    amountPlaceholder: "Metal + making value",
    notesFieldLabel: "Design & setting instructions",
    notesPlaceholder: "Design engraving, stone setting or resizing instructions",
    shortBoardTitle: "Custom Orders & Workshop",
    boardSubtitle: "Kanban workbench for showroom executives, goldsmiths, custom orders, and appraisals.",
    extraFields: [
      {
        key: "metal_purity",
        label: "Metal & purity",
        type: "select",
        options: ["22K Gold (916)", "24K Gold", "18K Gold", "Diamond / Solitaire", "925 Silver", "Platinum"],
      },
      { key: "net_weight_g", label: "Weight (grams)", type: "text", placeholder: "Gross / net grams (e.g. 18.45 g)" },
    ],
  },
  automobile: {
    staffLabel: "Service advisor / mechanic",
    customerLabel: "Vehicle owner",
    titleFieldLabel: "Job card / repair title",
    titlePlaceholder: "Job card, periodic service or repair item",
    dateFieldLabel: "Promised delivery date",
    timeFieldLabel: "Drop-off / bay time",
    locationPlaceholder: "Service bay / lift / wash bay",
    locationFieldLabel: "Service bay / ramp",
    extraTagLabel: "Vehicle reg & model",
    extraTagPlaceholder: "Vehicle reg & model (e.g. Swift)",
    amountFieldLabel: "Parts + labour estimate",
    amountPlaceholder: "Parts + labour estimate",
    notesFieldLabel: "Customer complaints & spares",
    notesPlaceholder: "Customer complaints, spare parts needed or delivery notes",
    shortBoardTitle: "Workshop Job Card",
    boardSubtitle: "Kanban workbench for service advisors, mechanics, repair bays, and quality checks.",
    extraFields: [
      { key: "odometer_km", label: "Odometer (km)", type: "number", placeholder: "Odometer km (e.g. 42500)" },
      {
        key: "fuel_level",
        label: "Fuel level",
        type: "select",
        options: ["Reserve", "1/4 Tank", "1/2 Tank", "3/4 Tank", "Full"],
      },
      { key: "parts_status", label: "Parts / spares note", type: "text", placeholder: "Spares needed / oil grade" },
    ],
  },
  services: {
    staffLabel: "Technician / specialist",
    customerLabel: "Customer",
    titleFieldLabel: "Work order / task title",
    titlePlaceholder: "Work order, installation or inspection",
    dateFieldLabel: "Scheduled / due date",
    timeFieldLabel: "Visit / slot time",
    locationPlaceholder: "Client site / workshop / zone",
    locationFieldLabel: "Site / address / zone",
    extraTagLabel: "Reference / asset ID",
    extraTagPlaceholder: "Asset / reference ID (e.g. WO-104)",
    amountFieldLabel: "Quote / service fee",
    amountPlaceholder: "Quote / service charge",
    notesFieldLabel: "Scope & instructions",
    notesPlaceholder: "Scope of work, materials or customer instructions",
    shortBoardTitle: "Service Jobs & Work-Order",
    boardSubtitle: "Kanban workbench for field technicians, specialists, site visits, and service teams.",
    extraFields: [
      {
        key: "visit_mode",
        label: "Service mode",
        type: "select",
        options: ["On-Site Visit", "In-Shop Service", "Inspection / Audit", "Remote Support"],
      },
      { key: "deliverable_ref", label: "Deliverable / ref", type: "text", placeholder: "Checklist, phase or SLA note" },
    ],
  },
};

export function getIndustryFieldCopy(key: IndustryKey | string | null | undefined): IndustryFieldCopy {
  if (key && key in INDUSTRY_FIELD_COPY) {
    return INDUSTRY_FIELD_COPY[key as IndustryKey];
  }
  return INDUSTRY_FIELD_COPY.services;
}

export interface BusinessOpsProfile {
  profileKey: string;
  title: string;
  subtitle: string;
  privacyNote?: string;
  recordTypes: { key: string; label: string }[];
  existingLinks: { label: string; tab: string }[];
  fieldCopy: IndustryFieldCopy;
}

function makeProfile(
  profileKey: string,
  title: string,
  subtitle: string,
  recordTypes: { key: string; label: string }[],
  existingLinks: { label: string; tab: string }[],
  fieldCopy: IndustryFieldCopy,
  privacyNote?: string,
): BusinessOpsProfile {
  return {
    profileKey,
    title,
    subtitle,
    ...(privacyNote ? { privacyNote } : {}),
    recordTypes,
    existingLinks,
    fieldCopy,
  };
}

const SPECIALIZED_BUSINESS_PROFILES: Record<string, BusinessOpsProfile> = {
  photography_videography: makeProfile(
    "photography_videography",
    "Photography & Videography Studio",
    "Shoot assignments, camera crew call times, editing & album queues, and delivery milestones.",
    [
      { key: "shoot_assignment", label: "Shoot Assignment" },
      { key: "editing_retouch", label: "Editing & Retouching" },
      { key: "album_delivery", label: "Album / Print Delivery" },
      { key: "drone_coverage", label: "Drone / Aerial Coverage" },
      { key: "followup", label: "Client Selection / Review" },
    ],
    [
      { label: "Photo Shoots", tab: "shoots" },
      { label: "Multi-Day Schedules", tab: "projects" },
      { label: "Camera Gear & Kits", tab: "universal_workspace" },
    ],
    {
      staffLabel: "Photographer / crew",
      customerLabel: "Client / couple",
      titleFieldLabel: "Shoot / edit / album title",
      titlePlaceholder: "Pre-wedding shoot, highlight edit or album print",
      dateFieldLabel: "Shoot / delivery date",
      timeFieldLabel: "Call time",
      locationFieldLabel: "Shoot venue / studio bay",
      locationPlaceholder: "Outdoor location, banquet hall or studio floor",
      extraTagLabel: "Shoot code / album ref",
      extraTagPlaceholder: "Shoot ID / album ref (e.g. WED-204)",
      amountFieldLabel: "Shoot / package fee",
      amountPlaceholder: "Package or coverage fee",
      notesFieldLabel: "Call sheet & shot notes",
      notesPlaceholder: "Shot list, outfit cues, drone permissions or editing brief",
      shortBoardTitle: "Editing & Studio Crew",
      boardSubtitle: "Kanban workbench for photographers, cinematographers, drone pilots, and editors.",
      extraFields: [
        {
          key: "coverage_format",
          label: "Coverage / stage",
          type: "select",
          options: [
            "Candid + Traditional",
            "Cinematic Film",
            "Drone Aerial",
            "Portrait / Product Studio",
            "Color Grade & Retouch",
          ],
        },
        {
          key: "delivery_spec",
          label: "Delivery format",
          type: "text",
          placeholder: "e.g. 4K Film + Online Gallery + 40-sheet Album",
        },
      ],
    },
  ),

  events_entertainment: makeProfile(
    "events_entertainment",
    "Events & Wedding Production",
    "Event timelines, vendor & stage coordination, AV/decor setups, and entertainment schedules.",
    [
      { key: "event_stage", label: "Event / Stage Production" },
      { key: "site_visit", label: "Venue Recce / Walkthrough" },
      { key: "installation", label: "Decor / AV Rig Setup" },
      { key: "followup", label: "Artist / Vendor Coordination" },
    ],
    [
      { label: "Event Schedules", tab: "projects" },
      { label: "Quotations", tab: "quotes" },
      { label: "Equipment & Staging", tab: "universal_workspace" },
    ],
    {
      staffLabel: "Coordinator / crew",
      customerLabel: "Host / client",
      titleFieldLabel: "Event / setup / vendor title",
      titlePlaceholder: "Stage decor rig, sangeet AV or venue coordination",
      dateFieldLabel: "Event / setup date",
      timeFieldLabel: "Doors / setup time",
      locationFieldLabel: "Venue / hall / lawn",
      locationPlaceholder: "Convention hall, lawn or banquet wing",
      extraTagLabel: "Event code / pass ID",
      extraTagPlaceholder: "Event / hall ref (e.g. EVT-MAY-12)",
      amountFieldLabel: "Production / vendor fee",
      amountPlaceholder: "Event budget or vendor fee",
      notesFieldLabel: "Run-of-show & vendor notes",
      notesPlaceholder: "Stage dimensions, power load, guest count or sound cues",
      shortBoardTitle: "Event Production & Crew",
      boardSubtitle: "Kanban workbench for event planners, stage crews, decorators, DJs, and anchors.",
      extraFields: [
        {
          key: "event_phase",
          label: "Production phase",
          type: "select",
          options: ["Venue Recce", "Load-In & Decor", "Live Show Run", "Strike & Wrap"],
        },
        { key: "guest_count", label: "Expected guests / pax", type: "number", placeholder: "e.g. 350" },
      ],
    },
  ),

  real_estate_construction: makeProfile(
    "real_estate_construction",
    "Real Estate & Construction Ops",
    "Property viewings, buyer visits, construction phases, BOQ checks, and handover milestones.",
    [
      { key: "site_viewing", label: "Property Viewing / Tour" },
      { key: "boq_phase", label: "Site Work / BOQ Phase" },
      { key: "site_visit", label: "Site Inspection / Snag Check" },
      { key: "quotation_note", label: "Deal / Agreement Milestone" },
    ],
    [
      { label: "Site Schedules", tab: "projects" },
      { label: "Quotations", tab: "quotes" },
      { label: "Assets & Sites", tab: "universal_workspace" },
    ],
    {
      staffLabel: "Advisor / site engineer",
      customerLabel: "Buyer / owner",
      titleFieldLabel: "Property / site phase title",
      titlePlaceholder: "Villa walkthrough, slab inspection or interior handoff",
      dateFieldLabel: "Visit / milestone date",
      timeFieldLabel: "Visit / inspection time",
      locationFieldLabel: "Project / plot / unit no.",
      locationPlaceholder: "Tower B · Flat 402, plot no. or site address",
      extraTagLabel: "Unit / RERA / BOQ ref",
      extraTagPlaceholder: "Unit / BOQ code (e.g. TWR-B-402)",
      amountFieldLabel: "Deal / milestone value",
      amountPlaceholder: "Deal value or phase budget",
      notesFieldLabel: "Site / buyer / snag notes",
      notesPlaceholder: "Facing preference, structural notes, materials or registry status",
      shortBoardTitle: "Sites, Viewings & Handovers",
      boardSubtitle: "Kanban workbench for property advisors, civil engineers, supervisors, and interior teams.",
      extraFields: [
        {
          key: "property_stage",
          label: "Activity stage",
          type: "select",
          options: ["Site Viewing", "Negotiation", "Execution / Civil", "Finishing", "Handover"],
        },
        { key: "area_sqft", label: "Area / dimensions", type: "text", placeholder: "e.g. 1,850 sq.ft · 3 BHK" },
      ],
    },
  ),

  travel_tourism: makeProfile(
    "travel_tourism",
    "Travel, Tours & Hospitality",
    "Itinerary departures, sightseeing transfers, visa/ticketing tasks, and tour leader dispatch.",
    [
      { key: "itinerary_trip", label: "Tour / Package Departure" },
      { key: "ticket_visa", label: "Ticketing / Visa Filing" },
      { key: "transfer_dispatch", label: "Airport / Cab Transfer" },
      { key: "followup", label: "Guest Check-In / Concierge" },
    ],
    [
      { label: "Tour Schedules", tab: "projects" },
      { label: "Quotations", tab: "quotes" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Tour manager / driver",
      customerLabel: "Traveller / guest",
      titleFieldLabel: "Trip / booking / visa title",
      titlePlaceholder: "5N Bali itinerary, airport transfer or Schengen visa file",
      dateFieldLabel: "Departure / service date",
      timeFieldLabel: "Pickup / departure time",
      locationFieldLabel: "Destination / pickup point",
      locationPlaceholder: "Airport T2, hotel lobby or tour sector",
      extraTagLabel: "PNR / booking ref",
      extraTagPlaceholder: "PNR / Trip ID (e.g. TRP-409 · IND)",
      amountFieldLabel: "Package / fare amount",
      amountPlaceholder: "Package total or fare",
      notesFieldLabel: "Itinerary & passenger notes",
      notesPlaceholder: "Flight timings, hotel voucher ID, passport/visa checklist",
      shortBoardTitle: "Tour & Travel Dispatch",
      boardSubtitle: "Kanban workbench for tour consultants, guides, drivers, and travel desks.",
      extraFields: [
        {
          key: "trip_mode",
          label: "Service category",
          type: "select",
          options: ["Tour Package", "Flight / Rail Ticket", "Visa & Passport", "Hotel + Cab"],
        },
        { key: "pax_count", label: "Travellers (Pax)", type: "text", placeholder: "e.g. 4 Adults, 1 Child" },
      ],
    },
  ),

  media_printing_advertising: makeProfile(
    "media_printing_advertising",
    "Media, Printing & Agency Studio",
    "Ad campaigns, creative proofs, press print runs, signage fabrication, and dispatch tracking.",
    [
      { key: "print_job", label: "Print / Signage Job" },
      { key: "campaign_sprint", label: "Ad Campaign / Reel" },
      { key: "design_proof", label: "Client Artwork Proof" },
      { key: "followup", label: "Dispatch & Installation" },
    ],
    [
      { label: "Production Board", tab: "projects" },
      { label: "Media Library", tab: "media" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Designer / press operator",
      customerLabel: "Client / brand",
      titleFieldLabel: "Campaign / print job title",
      titlePlaceholder: "Flex hoarding print, Meta ad sprint or packaging run",
      dateFieldLabel: "Print / launch date",
      timeFieldLabel: "Proof / press slot",
      locationFieldLabel: "Press machine / ad channel",
      locationPlaceholder: "Offset press 2, CNC router or Meta / Google Ads",
      extraTagLabel: "Job ticket / size",
      extraTagPlaceholder: "Job no / size (e.g. PRT-118 · A4 300gsm)",
      amountFieldLabel: "Job / retainer value",
      amountPlaceholder: "Print run or campaign fee",
      notesFieldLabel: "Artwork, paper & bleed notes",
      notesPlaceholder: "CMYK proof status, lamination finish, media links or delivery address",
      shortBoardTitle: "Design, Print & Campaign",
      boardSubtitle: "Kanban workbench for graphic designers, press operators, media buyers, and accounts.",
      extraFields: [
        {
          key: "production_stage",
          label: "Production stage",
          type: "select",
          options: ["Brief / Artwork", "Client Proofing", "On Press / Live", "Lamination / Bind", "Dispatched"],
        },
        { key: "print_qty", label: "Copies / impressions", type: "text", placeholder: "e.g. 2,000 booklets · Matte UV" },
      ],
    },
  ),

  technology_communication: makeProfile(
    "technology_communication",
    "IT, Software & Tech Delivery",
    "Implementation sprints, website/app releases, server setups, and SLA support tickets.",
    [
      { key: "release_sprint", label: "Sprint / Feature Release" },
      { key: "it_ticket", label: "IT Support / Network Fix" },
      { key: "work_order", label: "Hardware / Server Setup" },
      { key: "followup", label: "UAT & Client Sign-off" },
    ],
    [
      { label: "Projects & Sprints", tab: "projects" },
      { label: "Support Tickets", tab: "tickets" },
      { label: "Assets & Kits", tab: "universal_workspace" },
    ],
    {
      staffLabel: "Engineer / developer",
      customerLabel: "Client / account",
      titleFieldLabel: "Sprint / ticket / release title",
      titlePlaceholder: "CRM API setup, firewall upgrade or v2.1 UAT rollout",
      dateFieldLabel: "Target release / SLA date",
      timeFieldLabel: "Deployment window",
      locationFieldLabel: "Environment / client site",
      locationPlaceholder: "Production VPS, HQ network rack or remote call",
      extraTagLabel: "Ticket / repo ID",
      extraTagPlaceholder: "Ticket / build ID (e.g. DEV-308)",
      amountFieldLabel: "Milestone / AMC value",
      amountPlaceholder: "Sprint or AMC fee",
      notesFieldLabel: "Technical scope & acceptance criteria",
      notesPlaceholder: "Repo PR links, credentials scope, downtime window or QA notes",
      shortBoardTitle: "Engineering & IT Ops",
      boardSubtitle: "Kanban workbench for developers, QA testers, network engineers, and IT support.",
      extraFields: [
        {
          key: "delivery_mode",
          label: "Work mode",
          type: "select",
          options: ["Remote Deployment", "On-Site Network", "Maintenance Window", "Security Audit"],
        },
        { key: "sla_tier", label: "Environment / SLA", type: "text", placeholder: "e.g. Production · 4h P1 SLA" },
      ],
    },
  ),

  business_professional_services: makeProfile(
    "business_professional_services",
    "Consulting, CA & Advisory Desk",
    "Client engagements, GST/tax filings, statutory audits, retainers, and advisory reviews.",
    [
      { key: "engagement_task", label: "Client Engagement / Retainer" },
      { key: "tax_filing", label: "GST / Tax / ROC Filing" },
      { key: "audit_review", label: "Audit / Compliance Review" },
      { key: "followup", label: "Partner / Client Consultation" },
    ],
    [
      { label: "Engagements", tab: "projects" },
      { label: "Quotations", tab: "quotes" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Consultant / CA / associate",
      customerLabel: "Client / company",
      titleFieldLabel: "Engagement / filing title",
      titlePlaceholder: "Q3 GST reconciliation, statutory audit or retainer brief",
      dateFieldLabel: "Filing / milestone deadline",
      timeFieldLabel: "Meeting time",
      locationFieldLabel: "Office cabin / client office",
      locationPlaceholder: "Boardroom A, Zoom call or client HQ",
      extraTagLabel: "GSTIN / file ref",
      extraTagPlaceholder: "File / entity ref (e.g. FY26-Q3-GST)",
      amountFieldLabel: "Professional fee",
      amountPlaceholder: "Retainer or filing fee",
      notesFieldLabel: "Documents required & compliance notes",
      notesPlaceholder: "Pending bank statements, DSC validity or signatory details",
      shortBoardTitle: "Advisory & Filing Desk",
      boardSubtitle: "Kanban workbench for chartered accountants, consultants, auditors, and analysts.",
      extraFields: [
        {
          key: "filing_period",
          label: "Period / engagement type",
          type: "select",
          options: ["Monthly Retainer", "Quarterly Filing", "Annual Audit", "Advisory Project"],
        },
        { key: "statutory_due", label: "Statutory period", type: "text", placeholder: "e.g. AY 2026-27 · GSTR-3B" },
      ],
    },
  ),

  finance_banking: makeProfile(
    "finance_banking",
    "Finance, Loan & Insurance Desk",
    "Loan applications, KYC verification, policy renewals, disbursement tracking, and wealth reviews.",
    [
      { key: "loan_file", label: "Loan / Credit File" },
      { key: "policy_renewal", label: "Insurance / Renewal" },
      { key: "kyc_verify", label: "KYC & Document Check" },
      { key: "followup", label: "Portfolio / Advisory Review" },
    ],
    [
      { label: "CRM Pipeline", tab: "leads" },
      { label: "Portal & Contracts", tab: "worldwide_hub" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Relationship / loan officer",
      customerLabel: "Applicant / client",
      titleFieldLabel: "Loan / policy / advisory title",
      titlePlaceholder: "Home loan sanction, term life renewal or PMS review",
      dateFieldLabel: "Sanction / renewal due date",
      timeFieldLabel: "Verification / call time",
      locationFieldLabel: "Branch desk / client visit",
      locationPlaceholder: "Credit desk 2 or applicant residence",
      extraTagLabel: "File / policy no.",
      extraTagPlaceholder: "Application / policy no. (e.g. LN-8842)",
      amountFieldLabel: "Sanction / premium amount",
      amountPlaceholder: "Principal or premium value",
      notesFieldLabel: "KYC, CIBIL & collateral notes",
      notesPlaceholder: "Pending IT returns, valuation report or nominee details",
      shortBoardTitle: "Loan & Policy Processing",
      boardSubtitle: "Kanban workbench for loan agents, relationship managers, and financial advisors.",
      extraFields: [
        {
          key: "product_line",
          label: "Financial product",
          type: "select",
          options: ["Home / Mortgage Loan", "Business / Working Capital", "Insurance Policy", "Wealth / Mutual Funds"],
        },
        { key: "kyc_status", label: "KYC / verification", type: "text", placeholder: "e.g. Docs collected · Valuation due" },
      ],
    },
  ),

  legal_notary_compliance: makeProfile(
    "legal_notary_compliance",
    "Legal, Notary & Compliance Practice",
    "Case hearings, agreement drafting, notarization slots, IP filings, and court deadlines.",
    [
      { key: "legal_filing", label: "Hearing / Court Date" },
      { key: "notary_deed", label: "Notary / Deed Drafting" },
      { key: "compliance_audit", label: "Regulatory Filing" },
      { key: "followup", label: "Client Legal Consultation" },
    ],
    [
      { label: "Matters & Phases", tab: "projects" },
      { label: "Documents & E-Sign", tab: "universal_workspace" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Advocate / notary",
      customerLabel: "Client / party",
      titleFieldLabel: "Matter / deed / filing title",
      titlePlaceholder: "Sale deed attestation, trademark reply or High Court hearing",
      dateFieldLabel: "Hearing / filing deadline",
      timeFieldLabel: "Court / chamber slot",
      locationFieldLabel: "Court hall / notary chamber",
      locationPlaceholder: "Civil Court Hall 4, Sub-Registrar or Chamber",
      extraTagLabel: "Case / deed ref",
      extraTagPlaceholder: "Case / CNR / stamp ID (e.g. WP-2026-41)",
      amountFieldLabel: "Counsel / notary fee",
      amountPlaceholder: "Retainer or appearance fee",
      notesFieldLabel: "Briefing & opposite party notes",
      notesPlaceholder: "Witness list, stamp duty value or submission checklist",
      shortBoardTitle: "Matters, Hearings & Deeds",
      boardSubtitle: "Kanban workbench for advocates, notaries, paralegals, and compliance officers.",
      extraFields: [
        {
          key: "matter_stage",
          label: "Matter stage",
          type: "select",
          options: ["Drafting", "Notarization / Stamp", "Filed", "Hearing Listed", "Disposed / Closed"],
        },
        { key: "jurisdiction", label: "Forum / registry", type: "text", placeholder: "e.g. District Court / ROC" },
      ],
    },
  ),

  pets_agriculture_nature: makeProfile(
    "pets_agriculture_nature",
    "Pet Care, Grooming & Veterinary",
    "Vet check-ups, vaccination reminders, grooming spa slots, boarding stays, and nursery orders.",
    [
      { key: "vet_checkup", label: "Vet Consultation / Vaccine" },
      { key: "pet_grooming", label: "Pet Grooming / Spa" },
      { key: "pet_boarding", label: "Pet Boarding / Training" },
      { key: "nursery_order", label: "Garden / Nursery Care" },
    ],
    [
      { label: "Appointments", tab: "appointments" },
      { label: "Products & Supplies", tab: "products" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Vet / groomer / trainer",
      customerLabel: "Pet parent",
      titleFieldLabel: "Pet / treatment / grooming title",
      titlePlaceholder: "Bruno (Golden Retriever) annual vaccine or full grooming",
      dateFieldLabel: "Visit / vaccine due date",
      timeFieldLabel: "Appointment time",
      locationFieldLabel: "Exam room / grooming table",
      locationPlaceholder: "Vet room 1, Grooming tub B or Kennel 4",
      extraTagLabel: "Pet name & breed",
      extraTagPlaceholder: "Pet & breed (e.g. Bruno · Labrador)",
      amountFieldLabel: "Consult / grooming fee",
      amountPlaceholder: "Visit or grooming charge",
      notesFieldLabel: "Vaccination, diet & care notes",
      notesPlaceholder: "Allergies, temperament notes, next booster dose or coat instructions",
      shortBoardTitle: "Vet & Grooming Desk",
      boardSubtitle: "Kanban workbench for veterinarians, pet groomers, trainers, and boarding staff.",
      extraFields: [
        {
          key: "care_type",
          label: "Care service",
          type: "select",
          options: ["Health Check / OPD", "Vaccination", "Full Bath & Trim", "Boarding Stay", "Training Session"],
        },
        { key: "pet_weight_age", label: "Weight / age", type: "text", placeholder: "e.g. 24 kg · 3 yrs" },
      ],
    },
  ),

  farming_rural_agritech: makeProfile(
    "farming_rural_agritech",
    "Farming, Agronomy & Agri-Tech",
    "Soil tests, crop advisory visits, drone spraying, tractor dispatch, and mandi/input supply.",
    [
      { key: "crop_visit", label: "Agronomy / Field Visit" },
      { key: "input_dispatch", label: "Seed / Fertilizer Supply" },
      { key: "agri_machinery", label: "Tractor / Drone Operation" },
      { key: "harvest_batch", label: "Harvest / Cold-Storage Lot" },
    ],
    [
      { label: "Stock & Batches", tab: "stock" },
      { label: "Equipment & Fleet", tab: "universal_workspace" },
      { label: "Purchase Orders", tab: "purchase_orders" },
    ],
    {
      staffLabel: "Agronomist / field officer",
      customerLabel: "Farmer / FPO",
      titleFieldLabel: "Field visit / supply / crop title",
      titlePlaceholder: "Paddy soil health check, drip irrigation install or seed lot",
      dateFieldLabel: "Field visit / dispatch date",
      timeFieldLabel: "Field slot time",
      locationFieldLabel: "Village / survey plot / godown",
      locationPlaceholder: "Survey no. 48, East block or Cold storage bay",
      extraTagLabel: "Crop & lot / survey ID",
      extraTagPlaceholder: "Crop / lot ref (e.g. Cotton · Plot-12)",
      amountFieldLabel: "Input / service value",
      amountPlaceholder: "Input supply or advisory fee",
      notesFieldLabel: "Crop, moisture & dosage notes",
      notesPlaceholder: "Acreage, soil pH notes, fertilizer dosage or subsidy eligibility",
      shortBoardTitle: "Agronomy & Farm Dispatch",
      boardSubtitle: "Kanban workbench for agronomists, farm engineers, tractor crews, and seed depots.",
      extraFields: [
        {
          key: "agri_activity",
          label: "Activity type",
          type: "select",
          options: ["Soil / Crop Inspection", "Seed / Input Supply", "Drone / Tractor Job", "Procurement Lot"],
        },
        { key: "acreage", label: "Acreage / quantity", type: "text", placeholder: "e.g. 12 acres · 40 bags" },
      ],
    },
  ),

  rentals_leasing: makeProfile(
    "rentals_leasing",
    "Rentals, Fleet & Equipment Leasing",
    "Rental check-outs, security deposits, return condition inspections, and overdue reminders.",
    [
      { key: "rental_issue", label: "Rental Checkout" },
      { key: "rental_return", label: "Return & QC Inspection" },
      { key: "lease_renewal", label: "Monthly Lease Renewal" },
      { key: "followup", label: "Damage / Deposit Settlement" },
    ],
    [
      { label: "Equipment & Fleet", tab: "universal_workspace" },
      { label: "Quotations", tab: "quotes" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Rental coordinator / inspector",
      customerLabel: "Renter / lessee",
      titleFieldLabel: "Rental unit / checkout title",
      titlePlaceholder: "7-day Toyota Innova lease or generator set rental checkout",
      dateFieldLabel: "Return / checkout date",
      timeFieldLabel: "Handover time",
      locationFieldLabel: "Pickup hub / delivery site",
      locationPlaceholder: "Main yard Bay 3 or client site",
      extraTagLabel: "Unit ID / reg no.",
      extraTagPlaceholder: "Unit / plate no. (e.g. RNT-DG62KVA)",
      amountFieldLabel: "Rental + deposit amount",
      amountPlaceholder: "Rental fee or security deposit",
      notesFieldLabel: "Accessories, meter & ID proof notes",
      notesPlaceholder: "Fuel/hour meter reading, KYC ID verified, pre-dispatch scratches",
      shortBoardTitle: "Rental Checkouts & Returns",
      boardSubtitle: "Kanban workbench for rental managers, yard staff, drivers, and return inspectors.",
      extraFields: [
        {
          key: "rental_term",
          label: "Rental period",
          type: "select",
          options: ["Hourly / Half-Day", "Daily", "Weekly", "Monthly Lease"],
        },
        { key: "deposit_held", label: "Deposit held", type: "text", placeholder: "e.g. ₹10,000 UPI deposit" },
      ],
    },
  ),

  manufacturing_industrial: makeProfile(
    "manufacturing_industrial",
    "Manufacturing & Plant Floor Ops",
    "Production batch runs, CNC/machine schedules, QC inspections, and factory dispatch.",
    [
      { key: "batch_run", label: "Production Batch Run" },
      { key: "qc_check", label: "QC & Testing Inspection" },
      { key: "maintenance_job", label: "Machine Preventive Maintenance" },
      { key: "dispatch_lot", label: "Wholesale / OEM Dispatch" },
    ],
    [
      { label: "Warehouses", tab: "warehouses" },
      { label: "Stock & Raw Material", tab: "stock" },
      { label: "Purchase Orders", tab: "purchase_orders" },
    ],
    {
      staffLabel: "Production / QA supervisor",
      customerLabel: "Buyer / OEM account",
      titleFieldLabel: "Batch / work order / QC title",
      titlePlaceholder: "SS-304 Flange batch #42 or CNC spindle calibration",
      dateFieldLabel: "Target completion / dispatch date",
      timeFieldLabel: "Shift / line start",
      locationFieldLabel: "Line / bay / machine",
      locationPlaceholder: "Assembly Line 2, CNC Bay 4 or Paint Booth",
      extraTagLabel: "Batch / heat / WO no.",
      extraTagPlaceholder: "Batch / WO no. (e.g. WO-2026-89)",
      amountFieldLabel: "Batch / order value",
      amountPlaceholder: "Production or batch value",
      notesFieldLabel: "BOM, tolerance & QC notes",
      notesPlaceholder: "Material grade, rejection count, calibration tolerance or packing specs",
      shortBoardTitle: "Plant Floor & QC",
      boardSubtitle: "Kanban workbench for plant supervisors, machine operators, QC inspectors, and dispatch.",
      extraFields: [
        {
          key: "shift_name",
          label: "Shift & QC stage",
          type: "select",
          options: ["Shift A (Day)", "Shift B (Swing)", "Shift C (Night)", "Final QC Hold"],
        },
        { key: "batch_units", label: "Output / target qty", type: "text", placeholder: "e.g. 500 units · Pass 496" },
      ],
    },
  ),

  home_services_repairs: makeProfile(
    "home_services_repairs",
    "Home Services & Field Repairs",
    "Doorstep technician dispatches, appliance/AC/electrical repairs, AMC visits, and parts billing.",
    [
      { key: "work_order", label: "Field Repair / Work Order" },
      { key: "installation", label: "New Installation" },
      { key: "site_visit", label: "Diagnostic Inspection" },
      { key: "amc_check", label: "AMC Preventive Visit" },
    ],
    [
      { label: "Quotations", tab: "quotes" },
      { label: "Spares Stock", tab: "stock" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Technician / electrician / plumber",
      customerLabel: "Homeowner / client",
      titleFieldLabel: "Repair / installation title",
      titlePlaceholder: "Split AC gas refill, RO filter change or DB rewiring",
      dateFieldLabel: "Visit date",
      timeFieldLabel: "Arrival window",
      locationFieldLabel: "Customer address / zone",
      locationPlaceholder: "Apartment, villa number or sector zone",
      extraTagLabel: "Appliance / asset ID",
      extraTagPlaceholder: "Model / AMC ID (e.g. AC-1.5T-LG)",
      amountFieldLabel: "Labour + parts estimate",
      amountPlaceholder: "Visit or repair charge",
      notesFieldLabel: "Problem & spare parts notes",
      notesPlaceholder: "Customer issue, spare parts carried, ladder required or warranty status",
      shortBoardTitle: "Field Technician Dispatch",
      boardSubtitle: "Kanban workbench for plumbers, electricians, AC technicians, and home-repair crews.",
      extraFields: [
        {
          key: "visit_mode",
          label: "Service mode",
          type: "select",
          options: ["Doorstep Visit", "Workshop Repair", "AMC Inspection", "Emergency Callout"],
        },
        { key: "warranty_note", label: "Warranty / AMC", type: "text", placeholder: "e.g. 90-day repair warranty" },
      ],
    },
  ),

  building_materials_hardware: makeProfile(
    "building_materials_hardware",
    "Hardware & Building Supply Yard",
    "Contractor credit challans, lorry/tipper dispatches, bulk cement/steel orders, and yard stock.",
    [
      { key: "site_dispatch", label: "Site Lorry / Material Dispatch" },
      { key: "credit_sale", label: "Contractor Credit Ledger" },
      { key: "bulk_quote", label: "Bulk BOQ / Trade Supply" },
      { key: "return_exchange", label: "Tile / Material Return" },
    ],
    [
      { label: "Products", tab: "products" },
      { label: "Stock Yard", tab: "stock" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Yard supervisor / driver",
      customerLabel: "Contractor / buyer",
      titleFieldLabel: "Material / challan title",
      titlePlaceholder: "200 bags OPC cement + 2T TMT steel site dispatch",
      dateFieldLabel: "Delivery / due date",
      timeFieldLabel: "Loading slot time",
      locationFieldLabel: "Site address / yard bay",
      locationPlaceholder: "Godown 2, Site plot no. or unloading gate",
      extraTagLabel: "Challan / vehicle no.",
      extraTagPlaceholder: "DC / vehicle no. (e.g. DC-914 · AP21)",
      amountFieldLabel: "Challan / credit amount",
      amountPlaceholder: "Material bill value",
      notesFieldLabel: "Weight, unloading & credit notes",
      notesPlaceholder: "Unloading crew needed, brand grade, hamali or credit due date",
      shortBoardTitle: "Yard & Contractor Supply",
      boardSubtitle: "Kanban workbench for yard supervisors, delivery drivers, and trade counters.",
      extraFields: [
        {
          key: "dispatch_mode",
          label: "Delivery mode",
          type: "select",
          options: ["Self Pickup / Tractor", "Mini Truck", "Heavy Tipper", "Counter Sale"],
        },
        { key: "load_weight", label: "Tonnage / bags", type: "text", placeholder: "e.g. 2.5 MT · 50 bags" },
      ],
    },
  ),

  publishing_stationery: makeProfile(
    "publishing_stationery",
    "Publishing, Books & Stationery Ops",
    "Manuscript proofing, ISBN print runs, school/office bulk supply orders, and distribution.",
    [
      { key: "editorial_proof", label: "Editorial / Layout Proof" },
      { key: "print_run", label: "Book / Stationery Print Run" },
      { key: "bulk_supply", label: "School / Office Bulk Order" },
      { key: "return_exchange", label: "Stock Return / Settlement" },
    ],
    [
      { label: "Catalogue", tab: "products" },
      { label: "Stock Ledger", tab: "stock" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Editor / store executive",
      customerLabel: "Author / institution",
      titleFieldLabel: "Publication / bulk order title",
      titlePlaceholder: "Grade 10 workbook reprint or corporate stationery kit",
      dateFieldLabel: "Release / dispatch date",
      timeFieldLabel: "Press / dispatch slot",
      locationFieldLabel: "Editorial desk / press / bay",
      locationPlaceholder: "Typesetting desk, Binding bay or Counter 1",
      extraTagLabel: "ISBN / SKU / ref",
      extraTagPlaceholder: "ISBN / SKU (e.g. ISBN-978-93)",
      amountFieldLabel: "Print / order value",
      amountPlaceholder: "Royalty, print or supply amount",
      notesFieldLabel: "Binding, GSM & distribution notes",
      notesPlaceholder: "Hardcover vs paperback, page count, ISBN registration or school delivery",
      shortBoardTitle: "Editorial & Distribution",
      boardSubtitle: "Kanban workbench for editors, designers, bindery operators, and store dispatch.",
      extraFields: [
        {
          key: "binding_spec",
          label: "Format / binding",
          type: "select",
          options: ["Paperback", "Hardcover", "Spiral / Lab Book", "Bulk Stationery Kit"],
        },
        { key: "copy_count", label: "Print run / units", type: "text", placeholder: "e.g. 1,000 copies" },
      ],
    },
  ),

  fashion_lifestyle: makeProfile(
    "fashion_lifestyle",
    "Boutique, Apparel & Tailoring",
    "Bespoke measurements, bridal lehenga/suit stitching, embroidery timelines, and trial fittings.",
    [
      { key: "custom_stitch", label: "Bespoke Stitching Order" },
      { key: "trial_fitting", label: "Trial / Fitting Session" },
      { key: "alteration", label: "Alteration & Finishing" },
      { key: "return_exchange", label: "Exchange / Credit Slip" },
    ],
    [
      { label: "Products & SKUs", tab: "products" },
      { label: "Appointments", tab: "appointments" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Master tailor / stylist",
      customerLabel: "Client",
      titleFieldLabel: "Garment / bespoke order title",
      titlePlaceholder: "Bridal blouse zardozi work, 3-pc tuxedo or alteration",
      dateFieldLabel: "Trial / delivery date",
      timeFieldLabel: "Trial slot time",
      locationFieldLabel: "Trial room / tailoring unit",
      locationPlaceholder: "Boutique Trial Room 2 or Embroidery Karigar desk",
      extraTagLabel: "Measurement / slip no.",
      extraTagPlaceholder: "Order / size ref (e.g. SLIP-312 · 36B)",
      amountFieldLabel: "Stitching + fabric price",
      amountPlaceholder: "Garment or stitching charge",
      notesFieldLabel: "Fabric, embroidery & fitting notes",
      notesPlaceholder: "Neckline depth, sleeve length, dye shade or trial feedback",
      shortBoardTitle: "Boutique & Tailoring",
      boardSubtitle: "Kanban workbench for fashion designers, master tailors, embroidery teams, and stylists.",
      extraFields: [
        {
          key: "garment_stage",
          label: "Tailoring stage",
          type: "select",
          options: ["Measurements Taken", "Cutting", "Embroidery / Karigar", "First Trial", "Ready for Pickup"],
        },
        { key: "fabric_ref", label: "Fabric / colour swatch", type: "text", placeholder: "e.g. Raw silk · Crimson" },
      ],
    },
  ),

  chemical_pharma_distribution: makeProfile(
    "chemical_pharma_distribution",
    "Pharma, Lab & Chemical Supply",
    "Batch expiry controls, cold-chain dispatch, Drug License/MSDS compliance, and stockists.",
    [
      { key: "cold_dispatch", label: "Cold-Chain / Order Dispatch" },
      { key: "expiry_audit", label: "Batch / Expiry Verification" },
      { key: "qa_compliance", label: "COA / MSDS Compliance" },
      { key: "credit_sale", label: "Stockist Credit Settlement" },
    ],
    [
      { label: "Stock & Batches", tab: "stock" },
      { label: "Purchase Orders", tab: "purchase_orders" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Pharmacist / QA officer",
      customerLabel: "Chemist / distributor",
      titleFieldLabel: "Batch / dispatch / QA title",
      titlePlaceholder: "2–8°C insulin cold-pack lot or COA batch release",
      dateFieldLabel: "Expiry / dispatch date",
      timeFieldLabel: "Dispatch cutoff time",
      locationFieldLabel: "Cold room / rack / bay",
      locationPlaceholder: "Chiller Zone B, Hazmat rack or Loading bay",
      extraTagLabel: "Batch no. / DL / CAS",
      extraTagPlaceholder: "Batch / DL ref (e.g. LOT-2604A)",
      amountFieldLabel: "Lot / invoice value",
      amountPlaceholder: "Wholesale lot value",
      notesFieldLabel: "Storage temp, MSDS & batch notes",
      notesPlaceholder: "Temperature band, Drug License check or batch recall status",
      shortBoardTitle: "Pharma Batch & Cold-Chain",
      boardSubtitle: "Kanban workbench for pharmacists, medical reps, QA officers, and warehouse dispatch.",
      extraFields: [
        {
          key: "storage_grade",
          label: "Storage / compliance",
          type: "select",
          options: ["Ambient (15–25°C)", "Cold Chain (2–8°C)", "Frozen (-20°C)", "Hazmat / MSDS Verified"],
        },
        { key: "batch_expiry", label: "Batch expiry date", type: "date" },
      ],
    },
  ),

  government_public_services: makeProfile(
    "government_public_services",
    "Citizen & Public Service Desk",
    "Permit applications, certificate verification, field inspections, and grievance redressal.",
    [
      { key: "permit_app", label: "Permit / Certificate Application" },
      { key: "field_verify", label: "Field Inspection / Verification" },
      { key: "public_grievance", label: "Citizen Grievance Ticket" },
      { key: "followup", label: "Hearing / Follow-up" },
    ],
    [
      { label: "Queue Tokens", tab: "queue" },
      { label: "Documents Vault", tab: "universal_workspace" },
      { label: "Reports", tab: "reports" },
    ],
    {
      staffLabel: "Desk officer / inspector",
      customerLabel: "Applicant / citizen",
      titleFieldLabel: "Application / permit title",
      titlePlaceholder: "Trade license renewal, birth certificate or ward inspection",
      dateFieldLabel: "Hearing / disposal due date",
      timeFieldLabel: "Counter / inspection slot",
      locationFieldLabel: "Counter / ward / office",
      locationPlaceholder: "Window 3, Ward 12 or Zone Office",
      extraTagLabel: "File / acknowledgement ID",
      extraTagPlaceholder: "File / ack no. (e.g. APP-2026-1042)",
      amountFieldLabel: "Statutory / challan fee",
      amountPlaceholder: "Application fee",
      notesFieldLabel: "Verification & enclosure notes",
      notesPlaceholder: "Submitted KYC proofs, officer remarks or statutory SLA",
      shortBoardTitle: "Applications & Field Desk",
      boardSubtitle: "Kanban workbench for desk officers, clerks, inspectors, and public help desks.",
      extraFields: [
        {
          key: "app_stage",
          label: "Verification stage",
          type: "select",
          options: ["Received / Scanned", "Field Verification", "Supervisor Review", "Certificate Issued"],
        },
        { key: "department_unit", label: "Wing / section", type: "text", placeholder: "e.g. Revenue / Licensing Wing" },
      ],
    },
  ),

  religious_astrological_spiritual: makeProfile(
    "religious_astrological_spiritual",
    "Temple, Astrology & Spiritual Seva Desk",
    "Pooja & archana bookings, horoscope/kundali readings, vastu visits, and hall bookings.",
    [
      { key: "puja_seva", label: "Pooja / Homam / Seva" },
      { key: "astro_consult", label: "Astrology / Kundali Consultation" },
      { key: "vastu_visit", label: "Vastu Site Consultation" },
      { key: "hall_booking", label: "Mandapam / Ceremony Slot" },
    ],
    [
      { label: "Appointments & Slots", tab: "appointments" },
      { label: "Hall & Stays", tab: "rooms" },
      { label: "Donations & Receipts", tab: "invoices" },
    ],
    {
      staffLabel: "Priest / astrologer / acharya",
      customerLabel: "Devotee / client",
      titleFieldLabel: "Seva / reading / ceremony title",
      titlePlaceholder: "Satyanarayana Pooja, Janam Kundali reading or Vastu check",
      dateFieldLabel: "Ceremony / consultation date",
      timeFieldLabel: "Muhurtham / slot time",
      locationFieldLabel: "Sanctum / mandapam / site",
      locationPlaceholder: "Main Mandapam, Chamber 2 or devotee residence",
      extraTagLabel: "Gotram / Nakshatra / Chart ref",
      extraTagPlaceholder: "Gotram / chart ref (e.g. Rohini · Mithun)",
      amountFieldLabel: "Dakshina / seva fee",
      amountPlaceholder: "Seva or consultation fee",
      notesFieldLabel: "Samagri, sankalpam & Muhurtham notes",
      notesPlaceholder: "Birth date/time/place, family names for sankalpam or puja samagri list",
      shortBoardTitle: "Seva, Pooja & Consultation",
      boardSubtitle: "Kanban workbench for priests, astrologers, vastu consultants, and temple desks.",
      extraFields: [
        {
          key: "seva_mode",
          label: "Mode",
          type: "select",
          options: ["In-Temple / Ashram", "Home / Event Ceremony", "Video / Phone Reading", "On-Site Vastu"],
        },
        { key: "nakshatra_note", label: "Tithi / Muhurtham note", type: "text", placeholder: "e.g. Shukla Paksha · 09:15 AM" },
      ],
    },
  ),

  food_beverage: makeProfile(
    "food_beverage",
    "Catering, Kitchen & Banquet Ops",
    "Bulk catering orders, outdoor live counters, cake customisations, and kitchen equipment logs.",
    [
      { key: "catering_event", label: "Catering / Bulk Order" },
      { key: "custom_cake", label: "Custom Cake / Pastry Order" },
      { key: "kitchen_prep", label: "Prep / Kitchen Handover" },
      { key: "followup", label: "Tasting / Event Inquiry" },
    ],
    [
      { label: "POS & Tables", tab: "pos_floor" },
      { label: "Kitchen Display (KOT)", tab: "kds_kot" },
      { label: "Orders Board", tab: "orders" },
    ],
    {
      staffLabel: "Head chef / captain",
      customerLabel: "Host / guest",
      titleFieldLabel: "Catering / custom order title",
      titlePlaceholder: "200-pax lunch buffet, 3-tier designer cake or corporate boxes",
      dateFieldLabel: "Event / delivery date",
      timeFieldLabel: "Serving / pickup time",
      locationFieldLabel: "Dining hall / venue / counter",
      locationPlaceholder: "Banquet Hall, Pastry Counter or Delivery venue",
      extraTagLabel: "Menu plan / box count",
      extraTagPlaceholder: "Pax / flavour ref (e.g. 150 Pax · Veg Jain)",
      amountFieldLabel: "Catering / order total",
      amountPlaceholder: "Order or per-plate total",
      notesFieldLabel: "Dietary, spice & allergen notes",
      notesPlaceholder: "No-onion/garlic items, chaffing dishes needed or delivery gate instructions",
      shortBoardTitle: "Catering & Custom Orders",
      boardSubtitle: "Kanban workbench for chefs, catering captains, pastry teams, and dispatch.",
      extraFields: [
        {
          key: "service_style",
          label: "Service format",
          type: "select",
          options: ["Live Buffet Catering", "Packed Meal Boxes", "Custom Bakery Pickup", "Private Dining Event"],
        },
        { key: "dietary_pax", label: "Pax / dietary count", type: "text", placeholder: "e.g. 120 Veg · 80 Non-Veg" },
      ],
    },
  ),

  // Directory 50-category specialized overrides
  transport_logistics_delivery: makeProfile(
    "transport_logistics_delivery",
    "Logistics, Fleet & Parcel Dispatch",
    "Waybills, consignment pickups, fleet routes, driver manifests, and POD verification.",
    [
      { key: "shipment_dispatch", label: "Consignment / Trip Dispatch" },
      { key: "fleet_service", label: "Vehicle Trip / Fuel Log" },
      { key: "pod_verify", label: "POD & Delivery Settlement" },
    ],
    [
      { label: "Fleet & Trips", tab: "universal_workspace" },
      { label: "Delivery Board", tab: "dispatch_board" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Driver / fleet lead",
      customerLabel: "Shipper / consignee",
      titleFieldLabel: "Shipment / route / trip title",
      titlePlaceholder: "Hyderabad–Bangalore LTL load or same-day city express run",
      dateFieldLabel: "Dispatch / ETA date",
      timeFieldLabel: "Loading / gate-in time",
      locationFieldLabel: "Origin → Destination route",
      locationPlaceholder: "Hub A → Consignee Dock 3",
      extraTagLabel: "LR / AWB / vehicle no.",
      extraTagPlaceholder: "AWB / Truck no. (e.g. LR-8821 · KA01)",
      amountFieldLabel: "Freight / COD amount",
      amountPlaceholder: "Freight or COD value",
      notesFieldLabel: "Weight, boxes & e-Way bill notes",
      notesPlaceholder: "Carton count, fragile/cold handling, e-Way bill no. or POD contact",
      shortBoardTitle: "Fleet & Waybill Dispatch",
      boardSubtitle: "Kanban workbench for dispatch managers, drivers, hub teams, and POD clerks.",
      extraFields: [
        {
          key: "load_type",
          label: "Transit mode",
          type: "select",
          options: ["FTL (Full Truck)", "PTL / Parcel", "Local Courier", "Cold-Chain Van"],
        },
        { key: "cargo_weight", label: "Weight / cartons", type: "text", placeholder: "e.g. 420 kg · 18 boxes" },
      ],
    },
  ),

  personal_local_services: makeProfile(
    "personal_local_services",
    "Laundry, Dry Clean & Local Care",
    "Garment tagging, stain care, steam press batches, doorstep pickup/drop, and express turnaround.",
    [
      { key: "garment_batch", label: "Laundry / Dry-Clean Order" },
      { key: "express_press", label: "Express Steam / Ironing" },
      { key: "stain_care", label: "Delicate / Silk / Carpet Care" },
    ],
    [
      { label: "POS & Billing", tab: "pos_billing" },
      { label: "Delivery & Pickup", tab: "dispatch_board" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Wash / press specialist",
      customerLabel: "Customer",
      titleFieldLabel: "Bundle / garment batch title",
      titlePlaceholder: "2 silk sarees dry clean + 12 shirt steam press",
      dateFieldLabel: "Promised ready / drop date",
      timeFieldLabel: "Pickup / drop slot",
      locationFieldLabel: "Rack / washer / route",
      locationPlaceholder: "Rack B4 or Doorstep evening route",
      extraTagLabel: "Tag / slip no.",
      extraTagPlaceholder: "Tag / slip no. (e.g. TAG-418)",
      amountFieldLabel: "Order charge",
      amountPlaceholder: "Laundry or dry-clean charge",
      notesFieldLabel: "Stain & fabric care notes",
      notesPlaceholder: "Collar starch level, oil stain spot treat or fold vs hanger",
      shortBoardTitle: "Garment Tag & Wash Queue",
      boardSubtitle: "Kanban workbench for taggers, dry cleaners, press operators, and delivery riders.",
      extraFields: [
        {
          key: "wash_cycle",
          label: "Process type",
          type: "select",
          options: ["Wash & Fold", "Steam Iron", "Dry Clean", "Shoe / Curtain Care"],
        },
        { key: "piece_count", label: "Pieces / weight", type: "text", placeholder: "e.g. 14 pcs · 4.5 kg" },
      ],
    },
  ),

  electronics_technology_retail: makeProfile(
    "electronics_technology_retail",
    "Electronics Retail & Repair Counter",
    "Device diagnosis, IMEI/serial warranty checks, screen/board repairs, and demo unit tracking.",
    [
      { key: "device_repair", label: "Device Repair Job Sheet" },
      { key: "warranty_claim", label: "Warranty / Swap Claim" },
      { key: "return_exchange", label: "Store Exchange / Trade-In" },
    ],
    [
      { label: "Products & Serials", tab: "products" },
      { label: "Parts Stock", tab: "stock" },
      { label: "Invoices", tab: "invoices" },
    ],
    {
      staffLabel: "Service technician / sales exec",
      customerLabel: "Customer",
      titleFieldLabel: "Device & issue / exchange title",
      titlePlaceholder: "MacBook Pro battery replacement or Phone display repair",
      dateFieldLabel: "Promised ready date",
      timeFieldLabel: "Pickup time",
      locationFieldLabel: "Bench / service counter",
      locationPlaceholder: "Micro-soldering Bench 1 or Counter A",
      extraTagLabel: "IMEI / serial no.",
      extraTagPlaceholder: "IMEI / S/N (e.g. SN-C02X94)",
      amountFieldLabel: "Repair / trade-in estimate",
      amountPlaceholder: "Parts + labour estimate",
      notesFieldLabel: "Diagnosis & accessory checklist",
      notesPlaceholder: "Charger received? Data backup advised, liquid damage indicator state",
      shortBoardTitle: "Device Repair & Counter",
      boardSubtitle: "Kanban workbench for gadget technicians, warranty desks, and showroom sales teams.",
      extraFields: [
        {
          key: "repair_grade",
          label: "Warranty / repair tier",
          type: "select",
          options: ["Out-of-Warranty Paid", "Brand Warranty", "Trade-In Inspection", "Express 2h Fix"],
        },
        { key: "passcode_backup", label: "Accessories / backup note", type: "text", placeholder: "e.g. Backed up · Tray removed" },
      ],
    },
  ),
};

function mergeCopyFromSpec(
  base: IndustryFieldCopy,
  title: string,
  subtitle: string,
  staffLabel: string,
  customerLabel: string,
  titleFieldLabel: string,
  titlePlaceholder: string,
  extraTagLabel: string,
  extraTagPlaceholder: string,
  locationFieldLabel: string,
  locationPlaceholder: string,
  notesPlaceholder: string,
  recordTypes: { key: string; label: string }[],
  existingLinks: { label: string; tab: string }[],
  profileKey: string,
): BusinessOpsProfile {
  return makeProfile(
    profileKey,
    title,
    subtitle,
    recordTypes,
    existingLinks,
    {
      ...base,
      staffLabel,
      customerLabel,
      titleFieldLabel,
      titlePlaceholder,
      extraTagLabel,
      extraTagPlaceholder,
      locationFieldLabel,
      locationPlaceholder,
      notesPlaceholder,
      shortBoardTitle: title,
      boardSubtitle: `Kanban workbench tailored for ${title.toLowerCase()}.`,
    },
  );
}

/**
 * Resolves the exact visible titles, input labels, placeholders, record types, and quick links
 * for the active module + business type/category combination while leaving Postgres `industry_key`
 * strictly within the 10 DB-enforced module buckets.
 */
export function resolveIndustryOpsProfile(opts: {
  selectedModuleKey: IndustryKey;
  defaultModuleKey: IndustryKey;
  businessType?: string | null;
  industryCategory?: string | null;
  customBusinessTypeName?: string | null;
}): BusinessOpsProfile {
  const baseDef =
    INDUSTRY_MODULES.find((m) => m.key === opts.selectedModuleKey) ?? INDUSTRY_MODULES[0]!;
  const baseCopy = getIndustryFieldCopy(opts.selectedModuleKey);

  // Only override copy when viewing this business's primary/home module tab so browsing
  // other module templates still displays those modules accurately.
  if (opts.selectedModuleKey !== opts.defaultModuleKey) {
    return makeProfile(
      opts.selectedModuleKey,
      baseDef.title,
      baseDef.subtitle,
      baseDef.recordTypes,
      baseDef.existingLinks,
      baseCopy,
      baseDef.privacyNote,
    );
  }

  const bt = (opts.businessType ?? "").trim().toLowerCase();
  const ic = (opts.industryCategory ?? "").trim().toLowerCase();

  // Check 50-category refinements first when specific
  if (ic && SPECIALIZED_BUSINESS_PROFILES[ic]) {
    return SPECIALIZED_BUSINESS_PROFILES[ic]!;
  }
  if (ic === "construction_building_infrastructure") {
    return SPECIALIZED_BUSINESS_PROFILES["real_estate_construction"]!;
  }
  if (ic === "wedding_special_occasion_businesses") {
    return SPECIALIZED_BUSINESS_PROFILES["events_entertainment"]!;
  }
  if (ic === "marine_shipping_aviation") {
    return SPECIALIZED_BUSINESS_PROFILES["transport_logistics_delivery"]!;
  }
  if (
    (ic === "laundry" || ic.includes("laundry") || ic.includes("dry_clean")) &&
    SPECIALIZED_BUSINESS_PROFILES["personal_local_services"]
  ) {
    return SPECIALIZED_BUSINESS_PROFILES["personal_local_services"]!;
  }

  // Exact match for any of the 28 BUSINESS_TYPE_IDS
  if (bt && SPECIALIZED_BUSINESS_PROFILES[bt]) {
    return SPECIALIZED_BUSINESS_PROFILES[bt]!;
  }

  // For custom business with customBusinessTypeName, display their custom title instead of generic "General Service Businesses"
  const customName = (opts.customBusinessTypeName ?? "").trim();
  if (bt === "custom" && customName) {
    return mergeCopyFromSpec(
      baseCopy,
      `${customName} Operations`,
      `Manage daily jobs, client assignments, schedules, and payments for ${customName}.`,
      "Assigned team member",
      "Client / customer",
      "Task / order / entry title",
      `Add ${customName.toLowerCase()} record, job or follow-up`,
      "Reference / tag ID",
      "Order / tag / ref ID",
      "Location / branch / bay",
      "Desk, bay, room or client site",
      "Requirements, instructions or follow-up notes",
      baseDef.recordTypes,
      baseDef.existingLinks,
      "custom",
    );
  }

  return makeProfile(
    opts.selectedModuleKey,
    baseDef.title,
    baseDef.subtitle,
    baseDef.recordTypes,
    baseDef.existingLinks,
    baseCopy,
    baseDef.privacyNote,
  );
}

const ALL_KNOWN_RECORD_TYPE_LABELS: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const mod of INDUSTRY_MODULES) {
    for (const rt of mod.recordTypes) m.set(rt.key, rt.label);
  }
  for (const prof of Object.values(SPECIALIZED_BUSINESS_PROFILES)) {
    for (const rt of prof.recordTypes) m.set(rt.key, rt.label);
  }
  return m;
})();

const ALL_KNOWN_CUSTOM_FIELD_LABELS: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const copy of Object.values(INDUSTRY_FIELD_COPY)) {
    for (const cf of copy.extraFields) m.set(cf.key, cf.label);
  }
  for (const prof of Object.values(SPECIALIZED_BUSINESS_PROFILES)) {
    for (const cf of prof.fieldCopy.extraFields) m.set(cf.key, cf.label);
  }
  return m;
})();

export function resolveRecordTypeLabel(
  industryKey: IndustryKey | string | null | undefined,
  recordType: string,
  extraRecordTypes?: readonly { key: string; label: string }[],
): string {
  const local = extraRecordTypes?.find((rt) => rt.key === recordType)?.label;
  if (local) return local;
  const mod = INDUSTRY_MODULES.find((m) => m.key === industryKey);
  const fromMod = mod?.recordTypes.find((rt) => rt.key === recordType)?.label;
  if (fromMod) return fromMod;
  return ALL_KNOWN_RECORD_TYPE_LABELS.get(recordType) ?? recordType.replace(/_/g, " ");
}

export function extractIndustryCustomFields(meta: Record<string, unknown> | null | undefined): Record<string, string> {
  if (!meta || typeof meta !== "object") return {};
  const raw = meta["custom_fields"];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string" && v.trim()) out[k] = v.trim();
  }
  return out;
}

export function formatIndustryCustomFieldBadges(
  key: IndustryKey | string | null | undefined,
  meta: Record<string, unknown> | null | undefined,
  fieldCopyOverride?: IndustryFieldCopy | null,
): { label: string; value: string }[] {
  const copy = fieldCopyOverride ?? getIndustryFieldCopy(key);
  const values = extractIndustryCustomFields(meta);
  const out: { label: string; value: string }[] = [];
  for (const def of copy.extraFields) {
    const val = values[def.key];
    if (val) out.push({ label: def.label, value: val });
  }
  for (const [k, val] of Object.entries(values)) {
    if (!copy.extraFields.some((f) => f.key === k) && val) {
      out.push({
        label: ALL_KNOWN_CUSTOM_FIELD_LABELS.get(k) ?? k.replace(/_/g, " "),
        value: val,
      });
    }
  }
  return out;
}

export const SHOOT_CATEGORIES = [
  "Wedding",
  "Pre-Wedding",
  "Engagement / Reception",
  "Newborn / Baby",
  "Maternity",
  "Portrait / Family",
  "Product / Commercial",
  "Brand Launch / Event",
  "Real Estate / Architecture",
  "Fashion / Editorial",
  "Custom",
] as const;

export const SHOOT_CREW_ROLES = [
  "Lead Photographer",
  "Second Photographer",
  "Candid Specialist",
  "Videographer / Cinematographer",
  "Drone Pilot",
  "Lighting / Assistant",
  "Photo Editor / Retoucher",
  "Video Editor / Colorist",
  "Makeup / Stylist",
  "Shoot Coordinator",
] as const;

export type ShootCrewMember = {
  id?: string;
  staffId: string;
  staffName?: string;
  roleCategory: string;
  shootCategory?: string;
};
