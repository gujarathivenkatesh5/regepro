// Pure rules for finance, inventory, bookings, support, loyalty and automations. The database applies the same
// rules (calc_line_items, invoices_calc, book_appointment, support_tickets_sla, invoices_loyalty, voucher_discount,
// automation_condition_ok); these mirrors drive previews and are covered by src/test/ops-rules.test.ts.

export type LineItem = { product_id?: string; name: string; hsn?: string; qty: number; price: number; tax: number };

/** Decimal-safe currency rounding (2 decimal places, half-away-from-zero) without unscaled Number.EPSILON drift. */
export function roundMoney(n: number): number {
  if (!Number.isFinite(n) || n === 0) return 0;
  const sign = n < 0 ? -1 : 1;
  const abs = Math.abs(n);
  const str = String(abs);
  if (!str.includes("e") && !str.includes("E")) {
    const shifted = Number(`${str}e2`);
    if (Number.isFinite(shifted)) {
      return (sign * Math.floor(shifted + 0.5)) / 100 || 0;
    }
  }
  return (sign * Math.floor(abs * 100 + 0.5 + 1e-12)) / 100 || 0;
}

/** Calendar date ("YYYY-MM-DD") in the given time zone or the runtime's local time zone (not UTC). */
export function localDateYmd(d: Date = new Date(), timeZone?: string): string {
  if (timeZone) {
    try {
      const parts = Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
          timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        })
          .formatToParts(d)
          .map((p) => [p.type, p.value]),
      );
      if (parts["year"] && parts["month"] && parts["day"]) {
        return `${parts["year"]}-${parts["month"]}-${parts["day"]}`;
      }
    } catch {
      // fall through to runtime local date
    }
  }
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const r2 = roundMoney;

export function lineTotals(items: LineItem[]): { subtotal: number; tax: number } {
  let subtotal = 0;
  let tax = 0;
  for (const i of items) {
    const qty = Number.isFinite(i.qty) ? i.qty : 0;
    const price = Number.isFinite(i.price) ? i.price : 0;
    const rate = Number.isFinite(i.tax) ? i.tax : 0;
    const line = r2(qty * price);
    subtotal += line;
    tax += (line * rate) / 100;
  }
  return { subtotal: r2(subtotal), tax: r2(tax) };
}

export type InvoiceTotals = { subtotal: number; discount: number; taxable: number; tax: number; cgst: number; sgst: number; igst: number; total: number; discountTooHigh: boolean };

/** GST split: same state → CGST + SGST (half each, SGST takes the rounding), other state → IGST. Tax is charged after discount. */
export function invoiceTotals(items: LineItem[], discount: number, interstate: boolean): InvoiceTotals {
  const { subtotal, tax: rawTax } = lineTotals(items);
  const rawDiscount = Number.isFinite(discount) ? Math.max(0, discount) : 0;
  const d = Math.min(rawDiscount, subtotal);
  const taxable = r2(Math.max(0, subtotal - d));
  const tax = subtotal > 0 ? r2((rawTax * taxable) / subtotal) : 0;
  const cgst = interstate ? 0 : r2(tax / 2);
  return {
    subtotal, discount: d, taxable, tax, cgst, sgst: interstate ? 0 : r2(tax - cgst), igst: interstate ? tax : 0,
    total: r2(taxable + tax), discountTooHigh: rawDiscount > subtotal,
  };
}

export function invoicePaymentStatus(status: string, total: number, paid: number): string {
  if (status === "draft" || status === "void") return status;
  if (total > 0 && paid >= total - 0.005) return "paid";
  if (paid > 0) return "partially_paid";
  return "issued";
}

export function daysOverdue(dueDate: string | null, status: string, today: string): number {
  if (!dueDate || !["issued", "partially_paid"].includes(status) || dueDate >= today) return 0;
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${dueDate}T00:00:00Z`)) / 86_400_000);
}

/** Profit & loss for a period from issued invoices (minus credit notes) and approved/reimbursed expenses. */
export function profitAndLoss(
  invoices: { kind: string; status: string; subtotal: number; discount: number; tax_total: number; issue_date: string }[],
  expenses: { status: string; amount: number; expense_date: string }[],
  from: string,
  to: string,
): { revenue: number; tax: number; expenses: number; profit: number } {
  let revenue = 0;
  let tax = 0;
  for (const i of invoices) {
    if (i.status === "draft" || i.status === "void" || i.issue_date < from || i.issue_date > to) continue;
    const sign = i.kind === "credit_note" ? -1 : 1;
    revenue += sign * (i.subtotal - i.discount);
    tax += sign * i.tax_total;
  }
  const spent = expenses.filter((e) => ["approved", "reimbursed"].includes(e.status) && e.expense_date >= from && e.expense_date <= to).reduce((a, e) => a + e.amount, 0);
  return { revenue: r2(revenue), tax: r2(tax), expenses: r2(spent), profit: r2(revenue - spent) };
}

// ---------- Inventory ----------
export function isLowStock(p: { track_stock: boolean; stock_qty: number; reorder_level: number }): boolean {
  return p.track_stock && p.reorder_level > 0 && p.stock_qty < p.reorder_level;
}
export function stockValue(products: { track_stock: boolean; stock_qty: number; cost: number }[]): number {
  return r2(products.filter((p) => p.track_stock && p.stock_qty > 0).reduce((a, p) => a + p.stock_qty * p.cost, 0));
}

// ---------- Bookings ----------
export function timeToMin(t: string): number {
  const [h, m] = t.split(":");
  return Number(h) * 60 + Number(m);
}
/** Start times ("HH:MM") for a day given open hours and slot length; a slot must end by closing time. */
export function daySlots(hours: [string, string] | null | undefined, slotMinutes: number, durationMinutes = slotMinutes): string[] {
  if (!hours || slotMinutes <= 0) return [];
  const out: string[] = [];
  const close = timeToMin(hours[1]);
  for (let t = timeToMin(hours[0]); t + durationMinutes <= close; t += slotMinutes) {
    out.push(`${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`);
  }
  return out;
}
export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

// ---------- Support ----------
export type SlaSettings = { sla_urgent_hours: number; sla_high_hours: number; sla_normal_hours: number; sla_low_hours: number };
export const DEFAULT_SLA: SlaSettings = { sla_urgent_hours: 4, sla_high_hours: 8, sla_normal_hours: 24, sla_low_hours: 72 };
export function slaHours(priority: string, s: SlaSettings = DEFAULT_SLA): number {
  return priority === "urgent" ? s.sla_urgent_hours : priority === "high" ? s.sla_high_hours : priority === "low" ? s.sla_low_hours : s.sla_normal_hours;
}
export function ticketOverdue(t: { status: string; due_at: string | null }, now = Date.now()): boolean {
  return ["open", "pending"].includes(t.status) && !!t.due_at && Date.parse(t.due_at) < now;
}

// ---------- Loyalty ----------
export function pointsForInvoice(total: number, pointsPer100: number): number {
  return Math.max(0, Math.floor((total / 100) * pointsPer100));
}
export function tierFor(lifetime: number, tiers: { name: string; min: number }[]): string {
  return [...tiers].sort((a, b) => b.min - a.min).find((t) => lifetime >= t.min)?.name ?? "";
}
export function voucherDiscount(type: "percent" | "amount", value: number, order: number, minOrder = 0): number {
  if (order < minOrder) throw new Error(`Minimum order is ${minOrder}`);
  return Math.min(order, r2(type === "percent" ? (order * value) / 100 : value));
}

// ---------- Automations ----------
export type Condition = { field: string; op: "eq" | "neq" | "contains" | "gt" | "lt" | "gte" | "lte" | "empty" | "not_empty"; value?: string };
export function conditionOk(c: Condition, payload: Record<string, unknown>): boolean {
  const raw = payload[c.field];
  const v = raw === null || raw === undefined ? "" : String(raw);
  const want = c.value ?? "";
  switch (c.op) {
    case "eq": return v.toLowerCase() === want.toLowerCase();
    case "neq": return v.toLowerCase() !== want.toLowerCase();
    case "contains": return v.toLowerCase().includes(want.toLowerCase());
    case "empty": return v === "";
    case "not_empty": return v !== "";
    default: {
      const a = Number(v);
      const b = Number(want);
      if (v === "" || Number.isNaN(a) || Number.isNaN(b)) return false;
      return c.op === "gt" ? a > b : c.op === "lt" ? a < b : c.op === "gte" ? a >= b : a <= b;
    }
  }
}

// ---------- Projects ----------
export function canStartItem(item: { depends_on: string | null }, items: { id: string; status: string }[]): boolean {
  if (!item.depends_on) return true;
  return items.find((i) => i.id === item.depends_on)?.status === "done";
}
export function projectProgress(items: { status: string; progress: number }[]): number {
  if (!items.length) return 0;
  return Math.round(items.reduce((a, i) => a + (i.status === "done" ? 100 : i.progress), 0) / items.length);
}

/** Minutes the time zone is ahead of UTC at the given instant (e.g. Asia/Kolkata → 330). */
export function tzOffsetMinutes(utcMs: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(Number(parts["year"]), Number(parts["month"]) - 1, Number(parts["day"]), Number(parts["hour"]) % 24, Number(parts["minute"]), Number(parts["second"]));
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

/** A wall-clock date + time in the business time zone, as a UTC ISO string. */
export function zonedToUtcIso(date: string, time: string, timeZone: string): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const [h, mi] = time.split(":").map(Number) as [number, number];
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let ms = guess - tzOffsetMinutes(guess, timeZone) * 60000;
  const again = tzOffsetMinutes(ms, timeZone);
  ms = guess - again * 60000;
  return new Date(ms).toISOString();
}

/** Day of week (0 = Sunday) of a YYYY-MM-DD date. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDay();
}
