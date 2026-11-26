// Pure report maths for the report builder. Data is read with the user's own
// session (RLS decides what is visible); this module only groups and sums.
export type ReportMetric = { id: string; label: string; field?: string; money?: boolean };
export type ReportDataset = {
  id: string; label: string; table: string; select: string; date: string; dateIsTimestamp?: boolean;
  groups: { id: string; label: string }[]; metrics: ReportMetric[];
};
export type ReportConfig = { dataset: string; from: string; to: string; groupBy: string; metric: string };

const COUNT: ReportMetric = { id: "count", label: "Number of records" };
const MONTH = { id: "month", label: "Month" };
const DAY = { id: "day", label: "Day" };

export const REPORT_DATASETS: ReportDataset[] = [
  { id: "invoices", label: "Invoices", table: "invoices", select: "status, kind, customer_name, issue_date, total, amount_paid, balance, tax_total", date: "issue_date",
    groups: [{ id: "status", label: "Status" }, { id: "customer_name", label: "Customer" }, { id: "kind", label: "Type" }, MONTH, DAY],
    metrics: [COUNT, { id: "total", label: "Invoiced", field: "total", money: true }, { id: "amount_paid", label: "Collected", field: "amount_paid", money: true }, { id: "balance", label: "Still due", field: "balance", money: true }, { id: "tax_total", label: "GST", field: "tax_total", money: true }] },
  { id: "expenses", label: "Expenses", table: "expenses", select: "status, category, vendor, expense_date, amount", date: "expense_date",
    groups: [{ id: "category", label: "Category" }, { id: "status", label: "Status" }, { id: "vendor", label: "Vendor" }, MONTH, DAY],
    metrics: [COUNT, { id: "amount", label: "Amount", field: "amount", money: true }] },
  { id: "leads", label: "Leads", table: "leads", select: "status, source, created_at, value", date: "created_at", dateIsTimestamp: true,
    groups: [{ id: "status", label: "Stage" }, { id: "source", label: "Source" }, MONTH, DAY],
    metrics: [COUNT, { id: "value", label: "Deal value", field: "value", money: true }] },
  { id: "appointments", label: "Appointments", table: "appointments", select: "status, service_name, source, starts_at", date: "starts_at", dateIsTimestamp: true,
    groups: [{ id: "status", label: "Status" }, { id: "service_name", label: "Service" }, { id: "source", label: "Booked via" }, MONTH, DAY], metrics: [COUNT] },
  { id: "tickets", label: "Support tickets", table: "support_tickets", select: "status, priority, channel, created_at, csat", date: "created_at", dateIsTimestamp: true,
    groups: [{ id: "status", label: "Status" }, { id: "priority", label: "Priority" }, { id: "channel", label: "Channel" }, MONTH, DAY],
    metrics: [COUNT, { id: "csat", label: "Average rating (1–5)", field: "csat" }] },
  { id: "reviews", label: "Reviews", table: "review_inbox", select: "source, rating, reply_status, review_date", date: "review_date",
    groups: [{ id: "rating", label: "Stars" }, { id: "source", label: "Platform" }, { id: "reply_status", label: "Reply status" }, MONTH],
    metrics: [COUNT, { id: "rating", label: "Average stars", field: "rating" }] },
  { id: "orders", label: "Shop orders", table: "shop_orders", select: "status, fulfilment, payment_status, created_at, total", date: "created_at", dateIsTimestamp: true,
    groups: [{ id: "status", label: "Status" }, { id: "fulfilment", label: "Delivery / pickup" }, { id: "payment_status", label: "Payment" }, MONTH, DAY],
    metrics: [COUNT, { id: "total", label: "Order value", field: "total", money: true }] },
];

const AVERAGED = new Set(["csat", "rating"]);

function groupKey(row: Record<string, unknown>, groupBy: string, dateField: string): string {
  if (groupBy === "month" || groupBy === "day") {
    const d = String(row[dateField] ?? "");
    return d ? d.slice(0, groupBy === "month" ? 7 : 10) : "(no date)";
  }
  const v = row[groupBy];
  return v === null || v === undefined || v === "" ? "(blank)" : String(v);
}

export function runReport(rows: Record<string, unknown>[], cfg: ReportConfig): { rows: { key: string; value: number }[]; total: number; max: number } {
  const ds = REPORT_DATASETS.find((d) => d.id === cfg.dataset);
  if (!ds) return { rows: [], total: 0, max: 0 };
  const metric = ds.metrics.find((m) => m.id === cfg.metric) ?? COUNT;
  const avg = metric.field ? AVERAGED.has(metric.field) : false;
  const acc = new Map<string, { sum: number; n: number }>();
  let sum = 0; let n = 0;
  for (const r of rows) {
    const raw = metric.field ? r[metric.field] : 1;
    if (metric.field && (raw === null || raw === undefined || raw === "")) continue;
    const v = Number(raw);
    if (!Number.isFinite(v)) continue;
    const k = groupKey(r, cfg.groupBy, ds.date);
    const a = acc.get(k) ?? { sum: 0, n: 0 };
    a.sum += v; a.n += 1; acc.set(k, a); sum += v; n += 1;
  }
  const round = (x: number) => Math.round(x * 100) / 100;
  const out = [...acc.entries()].map(([key, a]) => ({ key, value: round(avg ? a.sum / a.n : a.sum) }));
  const dateGroup = cfg.groupBy === "month" || cfg.groupBy === "day";
  out.sort((a, b) => (dateGroup ? a.key.localeCompare(b.key) : b.value - a.value || a.key.localeCompare(b.key)));
  return { rows: out, total: round(avg ? (n ? sum / n : 0) : sum), max: out.reduce((m, r) => Math.max(m, r.value), 0) };
}
