// Pure business rules for ReviewGeniePro's Complete Business Operations Suite.
// Covers: Table statuses & colors, GST tax math (inclusive/exclusive, intra/inter-state),
// KOT/BOT station routing, recipe cost & stock deduction math, split payments & cash drawer,
// queue wait-time estimation, and the 10-industry module directory.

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
export function splitItemsIntoStationTickets(items: RoutableOrderItem[]): StationTicketGroup[] {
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
        stationName: item.stationName || (item.stationKind === "bot" ? "Bar" : "Main Kitchen"),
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
      { label: "Staff calendars", tab: "calendars" },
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
