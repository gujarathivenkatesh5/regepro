import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Ban,
  Calendar,
  CheckCheck,
  Copy,
  Download,
  Eye,
  FileMinus,
  IndianRupee,
  Loader2,
  MessageCircle,
  Paperclip,
  Percent,
  Plus,
  Printer,
  Search,
  Send,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { CopyOrderReviewLinkButton } from "@/components/ops/OrderReviewLinkButton";
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { LineItemsEditor, toItemRows, toLineItems, type ItemRow } from "./LineItems";
import { has, StatusBadge, useBusinessLocale, useCurrency, useProducts, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { readAllPages } from "@/lib/complete-read";
import { formatMoney } from "@/lib/crm-rules";
import { daysOverdue, invoiceTotals, lineTotals, roundMoney } from "@/lib/ops-rules";
import { localDateIn } from "@/lib/people-rules";
import { whatsappReminder } from "@/lib/operations";
import { GlobalTaxCalculatorPanel } from "./GlobalTaxCalculatorPanel";

export const EXPENSE_CATEGORIES = opts([
  ["rent", "Rent"],
  ["salaries", "Salaries & wages"],
  ["utilities", "Electricity & utilities"],
  ["travel", "Travel"],
  ["food", "Food & refreshments"],
  ["marketing", "Marketing & ads"],
  ["supplies", "Supplies & materials"],
  ["repairs", "Repairs & maintenance"],
  ["software", "Software & internet"],
  ["fuel", "Fuel"],
  ["professional", "Professional fees"],
  ["taxes", "Taxes & fees"],
  ["other", "Other"],
]);
const PAY_METHODS = opts([
  ["cash", "Cash"],
  ["upi", "UPI"],
  ["card", "Card"],
  ["bank", "Bank transfer"],
  ["cheque", "Cheque"],
  ["online", "Online"],
  ["other", "Other"],
]);

const APRIL_FY_COUNTRIES = new Set(["IN", "GB", "NZ", "JP", "ZA", "HK", "SG"]);

function todayInTz(tz?: string): string {
  const fallback = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const zone = (tz ?? "").trim() || fallback;
  try {
    return localDateIn(zone);
  } catch {
    return localDateIn("UTC");
  }
}

function addDaysYmd(ymd: string, days: number): string {
  const parts = ymd.split("-").map(Number);
  const y = parts[0] ?? 2026;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

type PeriodPreset = "this_month" | "last_month" | "this_quarter" | "fy_ytd";

function periodPresetRange(
  preset: PeriodPreset,
  todayStr: string,
  countryIso: string,
): { from: string; to: string } {
  const parts = todayStr.split("-").map(Number);
  const y = parts[0] ?? 2026;
  const m = parts[1] ?? 1;
  const pad = (n: number) => String(n).padStart(2, "0");

  switch (preset) {
    case "this_month":
      return { from: `${y}-${pad(m)}-01`, to: todayStr };
    case "last_month": {
      const end = new Date(Date.UTC(y, m - 1, 0));
      const ly = end.getUTCFullYear();
      const lm = pad(end.getUTCMonth() + 1);
      const ld = pad(end.getUTCDate());
      return { from: `${ly}-${lm}-01`, to: `${ly}-${lm}-${ld}` };
    }
    case "this_quarter": {
      const qStartMonth = Math.floor((m - 1) / 3) * 3 + 1;
      return { from: `${y}-${pad(qStartMonth)}-01`, to: todayStr };
    }
    case "fy_ytd": {
      if (APRIL_FY_COUNTRIES.has(countryIso)) {
        const fyYear = m >= 4 ? y : y - 1;
        return { from: `${fyYear}-04-01`, to: todayStr };
      }
      if (countryIso === "AU") {
        const fyYear = m >= 7 ? y : y - 1;
        return { from: `${fyYear}-07-01`, to: todayStr };
      }
      return { from: `${y}-01-01`, to: todayStr };
    }
  }
}

function isImageReceiptPath(path: string, mime?: string): boolean {
  if (mime && mime.startsWith("image/")) return true;
  return /\.(png|jpe?g|webp|gif|bmp|avif|svg)$/i.test(path);
}

type Invoice = Row & {
  number: string;
  kind: string;
  status: string;
  customer_id: string | null;
  customer_name: string;
  customer_gstin: string;
  billing_address: string;
  items: unknown;
  interstate: boolean;
  discount: number;
  subtotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  tax_total: number;
  total: number;
  amount_paid: number;
  balance: number;
  currency: string;
  issue_date: string;
  due_date: string | null;
  notes: string;
  terms: string;
  related_invoice_id: string | null;
  warehouse_id: string | null;
  branch_id: string | null;
  project_id: string | null;
};

type CustomerOpt = { id: string; name: string; code: string; address: string; phone?: string };

// ---------------- Finance dashboard ----------------
export function FinanceDashboard({
  businessId,
  perms,
  timezone,
  onNavigate,
}: ModuleProps & { onNavigate?: ((tab: string) => void) | undefined }) {
  const qc = useQueryClient();
  const locale = useBusinessLocale(businessId);
  const currency = locale.currency;
  const tz = timezone || locale.timezone;
  const todayStr = todayInTz(tz);
  const write = has(perms, "finance.manage");

  const [periodTouched, setPeriodTouched] = useState(false);
  const [from, setFrom] = useState(() => `${todayStr.slice(0, 7)}-01`);
  const [to, setTo] = useState(() => todayStr);

  useEffect(() => {
    if (!periodTouched) {
      setFrom(`${todayStr.slice(0, 7)}-01`);
      setTo(todayStr);
    }
  }, [todayStr, periodTouched]);

  const [openInv, setOpenInv] = useState<Invoice | null>(null);
  const [payInv, setPayInv] = useState<Invoice | null>(null);

  type Summary = {
    pl: { revenue: number; tax: number; expenses: number; profit: number };
    receivable: number;
    payable: number;
    draftCount: number;
    overdueCount: number;
    overdue: Invoice[];
    budgets: { category: string; budget: number; spent: number }[];
  };

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["finance-dash", businessId, from, to],
    queryFn: async (): Promise<Summary> => {
      const r = await db.rpc("finance_dashboard_summary", {
        _business_id: businessId,
        _from: from,
        _to: to,
      });
      if (r.error) throw new Error(r.error.message);
      if (!r.data) throw new Error("Financial totals unavailable");
      return r.data as Summary;
    },
  });

  const invoicesQ = useQuery({
    queryKey: ["invoices", businessId],
    queryFn: async () => {
      const [invoices, customers] = await Promise.all([
        readAllPages<Invoice>((start, end) =>
          db
            .from("invoices")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", { ascending: false })
            .order("id")
            .range(start, end),
        ),
        readAllPages<CustomerOpt>((start, end) =>
          db
            .from("customers")
            .select("id, name, code, address, phone")
            .eq("business_id", businessId)
            .order("name")
            .order("id")
            .range(start, end),
        ),
      ]);
      return { invoices, customers };
    },
  });

  const reloadAll = () => {
    void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
    void qc.invalidateQueries({ queryKey: ["invoices", businessId] });
    void qc.invalidateQueries({ queryKey: ["quotations", businessId] });
    void qc.invalidateQueries({ queryKey: ["stock", businessId] });
    void qc.invalidateQueries({ queryKey: ["records", "products", businessId] });
    void qc.invalidateQueries({ queryKey: ["product-options", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
  };

  const collectionRateHint = useMemo(() => {
    const allInv = (invoicesQ.data?.invoices ?? []).filter(
      (i) => i.kind === "invoice" && i.status !== "void" && i.status !== "draft",
    );
    const billed = allInv.reduce((a, i) => a + Number(i.total), 0);
    if (billed <= 0) return "No billed invoices yet";
    const collected = allInv.reduce((a, i) => a + Number(i.amount_paid), 0);
    return `Collection rate ${((collected / billed) * 100).toFixed(1)}%`;
  }, [invoicesQ.data?.invoices]);

  const invoiceByNumber = useMemo(() => {
    const m = new Map<string, Invoice>();
    for (const inv of invoicesQ.data?.invoices ?? []) m.set(inv.number, inv);
    return m;
  }, [invoicesQ.data?.invoices]);

  if (error)
    return (
      <div
        role="alert"
        className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm text-destructive"
      >
        <span>Financial totals could not be loaded.</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const { pl, receivable, payable, overdue, budgets } = data;
  const month = to.slice(0, 7);
  const netMarginHint =
    pl.revenue > 0
      ? `Net margin ${((pl.profit / pl.revenue) * 100).toFixed(1)}%`
      : "No revenue in period";

  const presets: { id: PeriodPreset; label: string }[] = [
    { id: "this_month", label: "This month" },
    { id: "last_month", label: "Last month" },
    { id: "this_quarter", label: "This quarter" },
    { id: "fy_ytd", label: "FY YTD" },
  ];

  function openOverdueInvoice(item: Invoice) {
    const full = item.id ? item : invoiceByNumber.get(item.number);
    if (full) {
      setOpenInv(full);
    } else if (onNavigate) {
      onNavigate("invoices");
    } else {
      toast.info("Open Invoices to manage this overdue invoice");
    }
  }

  return (
    <div className="grid gap-4">
      <SectionCard
        title="Profit & loss"
        description="From issued invoices (minus credit notes) and approved expenses. Payroll is counted once its expenses are recorded."
      >
        <div className="mb-3 flex flex-wrap items-center gap-1.5">
          {presets.map((p) => {
            const range = periodPresetRange(p.id, todayStr, locale.countryIso);
            const active = from === range.from && to === range.to;
            return (
              <Button
                key={p.id}
                type="button"
                size="sm"
                variant={active ? "default" : "outline"}
                onClick={() => {
                  setPeriodTouched(true);
                  setFrom(range.from);
                  setTo(range.to);
                }}
              >
                <Calendar className="size-3.5" />
                {p.label}
              </Button>
            );
          })}
        </div>
        <div className="mb-4 flex flex-wrap gap-2">
          <div className="grid gap-1">
            <Label htmlFor="pl-from">From</Label>
            <Input
              id="pl-from"
              type="date"
              value={from}
              onChange={(e) => {
                setPeriodTouched(true);
                setFrom(e.target.value);
              }}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="pl-to">To</Label>
            <Input
              id="pl-to"
              type="date"
              value={to}
              onChange={(e) => {
                setPeriodTouched(true);
                setTo(e.target.value);
              }}
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Revenue (before tax)" value={formatMoney(pl.revenue, currency)} />
          <Stat label="Tax collected" value={formatMoney(pl.tax, currency)} />
          <Stat label="Expenses" value={formatMoney(pl.expenses, currency)} />
          <Stat label="Profit" value={formatMoney(pl.profit, currency)} hint={netMarginHint} />
        </div>
      </SectionCard>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Money owed to you"
          value={formatMoney(receivable, currency)}
          hint={collectionRateHint}
        />
        <Stat label="Overdue invoices" value={data.overdueCount} />
        <Stat label="You owe suppliers" value={formatMoney(payable, currency)} />
        <Stat label="Draft invoices" value={data.draftCount} />
      </div>
      <SectionCard
        title={`Budget vs actual — ${month}`}
        description="Add monthly budgets in the Budgets section."
      >
        {budgets.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No budgets or approved expenses this month.
          </p>
        ) : (
          <ul className="grid gap-2">
            {budgets.map(({ category: c, budget, spent }) => {
              const pct = budget ? Math.min(100, Math.round((spent / budget) * 100)) : 100;
              return (
                <li key={c} className="text-sm">
                  <div className="flex justify-between">
                    <span>{EXPENSE_CATEGORIES.find((x) => x.value === c)?.label ?? c}</span>
                    <span>
                      {formatMoney(spent, currency)}
                      {budget ? ` of ${formatMoney(budget, currency)}` : " (no budget)"}
                    </span>
                  </div>
                  <div className="mt-1 h-2 rounded-full bg-secondary">
                    <div
                      className={`h-2 rounded-full ${budget && spent > budget ? "bg-destructive" : "bg-primary"}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      {overdue.length > 0 && (
        <SectionCard
          title="Overdue invoices"
          description="Click any invoice to inspect details or record a payment."
        >
          <ul className="divide-y divide-border text-sm">
            {overdue.slice(0, 20).map((i: Invoice) => {
              const full = i.id ? i : invoiceByNumber.get(i.number);
              return (
                <li key={i.number} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <button
                    type="button"
                    onClick={() => openOverdueInvoice(i)}
                    className="min-w-0 flex-1 rounded-lg px-2 py-1 text-left transition-colors hover:bg-surface-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="font-medium text-primary hover:underline">
                      {i.number} · {i.customer_name || "—"}
                    </span>
                    <span className="ml-2 text-xs text-muted-foreground">
                      {formatMoney(Number(i.balance), full?.currency ?? currency)} ·{" "}
                      {daysOverdue(i.due_date, i.status, todayStr)} days late
                    </span>
                  </button>
                  {write && full && full.kind !== "credit_note" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="glass"
                      onClick={() => setPayInv(full)}
                    >
                      <IndianRupee /> Payment
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}
      <GlobalTaxCalculatorPanel defaultCurrency={currency} />
      {openInv && (
        <InvoiceEditor
          businessId={businessId}
          invoice={openInv}
          customers={invoicesQ.data?.customers ?? []}
          currency={currency}
          timezone={tz}
          canWrite={write}
          onClose={() => setOpenInv(null)}
          onSaved={reloadAll}
          onNew={(inv) => setOpenInv(inv)}
          onRecordPayment={(inv) => {
            setOpenInv(null);
            setPayInv(inv);
          }}
        />
      )}
      {payInv && (
        <PaymentDialog
          invoice={payInv}
          timezone={tz}
          onClose={() => setPayInv(null)}
          onSaved={reloadAll}
        />
      )}
    </div>
  );
}

// ---------------- Invoices ----------------
export function InvoicesScreen({ businessId, perms, timezone }: ModuleProps) {
  const qc = useQueryClient();
  const locale = useBusinessLocale(businessId);
  const currency = locale.currency;
  const tz = timezone || locale.timezone;
  const todayStr = todayInTz(tz);
  const write = has(perms, "finance.manage");
  const key = ["invoices", businessId];
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const [invoices, customers] = await Promise.all([
        readAllPages<Invoice>((from, to) =>
          db
            .from("invoices")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to),
        ),
        readAllPages<CustomerOpt>((from, to) =>
          db
            .from("customers")
            .select("id, name, code, address, phone")
            .eq("business_id", businessId)
            .order("name")
            .order("id")
            .range(from, to),
        ),
      ]);
      return { invoices, customers };
    },
  });
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState<Invoice | "new" | null>(null);
  const [pay, setPay] = useState<Invoice | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);

  const reload = () => {
    void qc.invalidateQueries({ queryKey: key });
    void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
    void qc.invalidateQueries({ queryKey: ["quotations", businessId] });
    void qc.invalidateQueries({ queryKey: ["stock", businessId] });
    void qc.invalidateQueries({ queryKey: ["records", "products", businessId] });
    void qc.invalidateQueries({ queryKey: ["product-options", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["ops-suite", businessId] });
    void qc.invalidateQueries({ queryKey: ["staff-ops-pulse", businessId] });
  };

  const customerPhoneMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of data?.customers ?? []) {
      if (c.phone) m.set(c.id, c.phone);
    }
    return m;
  }, [data?.customers]);

  const counts = useMemo(() => {
    const all = data?.invoices ?? [];
    return {
      all: all.length,
      unpaid: all.filter(
        (i) =>
          i.kind !== "credit_note" &&
          ["issued", "partially_paid"].includes(i.status) &&
          Number(i.balance) > 0,
      ).length,
      overdue: all.filter((i) => daysOverdue(i.due_date, i.status, todayStr) > 0).length,
      draft: all.filter((i) => i.status === "draft").length,
    };
  }, [data?.invoices, todayStr]);

  const rows = useMemo(
    () =>
      (data?.invoices ?? []).filter((i) => {
        const matchesStatus =
          status === "all" ||
          i.status === status ||
          (status === "unpaid" &&
            i.kind !== "credit_note" &&
            ["issued", "partially_paid"].includes(i.status) &&
            Number(i.balance) > 0) ||
          (status === "overdue" && daysOverdue(i.due_date, i.status, todayStr) > 0);
        const matchesQuery =
          !q.trim() ||
          `${i.number} ${i.customer_name}`.toLowerCase().includes(q.trim().toLowerCase());
        return matchesStatus && matchesQuery;
      }),
    [data, q, status, todayStr],
  );

  async function duplicateInvoice(i: Invoice) {
    if (!write || duplicatingId) return;
    setDuplicatingId(i.id);
    try {
      const { data: copy, error: dupErr } = await db
        .from("invoices")
        .insert({
          business_id: businessId,
          kind: i.kind,
          status: "draft",
          customer_id: i.customer_id,
          customer_name: i.customer_name,
          customer_gstin: i.customer_gstin,
          billing_address: i.billing_address,
          branch_id: i.branch_id,
          warehouse_id: i.warehouse_id,
          project_id: i.project_id,
          interstate: i.interstate,
          discount: Number(i.discount) || 0,
          items: i.items,
          currency: i.currency || currency,
          issue_date: todayStr,
          due_date: addDaysYmd(todayStr, 15),
          notes: i.notes,
          terms: i.terms,
        })
        .select("*")
        .single();
      if (dupErr) {
        toast.error(errorMessage(dupErr));
        return;
      }
      toast.success(`Duplicated ${i.number} as a draft`);
      reload();
      setOpen(copy as Invoice);
    } finally {
      setDuplicatingId(null);
    }
  }

  if (error)
    return (
      <div
        role="alert"
        className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm text-destructive"
      >
        <span>{errorMessage(error)}</span>
        <Button type="button" size="sm" variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const inv = data.invoices.filter(
    (i) => i.kind === "invoice" && i.status !== "void" && i.status !== "draft",
  );
  const quickPills: { id: string; label: string; count: number }[] = [
    { id: "all", label: "All", count: counts.all },
    { id: "unpaid", label: "Unpaid", count: counts.unpaid },
    { id: "overdue", label: "Overdue", count: counts.overdue },
    { id: "draft", label: "Draft", count: counts.draft },
  ];

  return (
    <div className="grid min-w-0 gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat
          label="Invoiced"
          value={formatMoney(
            inv.reduce((a, i) => a + Number(i.total), 0),
            currency,
          )}
        />
        <Stat
          label="Received"
          value={formatMoney(
            inv.reduce((a, i) => a + Number(i.amount_paid), 0),
            currency,
          )}
        />
        <Stat
          label="Still owed"
          value={formatMoney(
            inv.reduce((a, i) => a + Number(i.balance), 0),
            currency,
          )}
        />
        <Stat
          label="Overdue"
          value={counts.overdue}
        />
      </div>
      <SectionCard
        title="Invoices & credit notes"
        description="GST is split automatically: CGST + SGST within your state, IGST for another state. Issued invoices are locked — void or raise a credit note to correct them."
        actions={
          <>
            <Button
              type="button"
              size="sm"
              variant="glass"
              disabled={!rows.length}
              onClick={() =>
                downloadCsv(
                  `invoices_${businessId}.csv`,
                  [
                    "Number",
                    "Type",
                    "Date",
                    "Customer",
                    "GSTIN",
                    "Taxable",
                    "CGST",
                    "SGST",
                    "IGST",
                    "Total",
                    "Paid",
                    "Balance",
                    "Status",
                  ],
                  rows.map((i) => [
                    i.number,
                    i.kind,
                    i.issue_date,
                    i.customer_name,
                    i.customer_gstin,
                    Number(i.subtotal) - Number(i.discount),
                    i.cgst,
                    i.sgst,
                    i.igst,
                    i.total,
                    i.amount_paid,
                    i.balance,
                    i.status,
                  ]),
                )
              }
            >
              CSV (GST)
            </Button>
            {write && (
              <Button type="button" size="sm" variant="hero" onClick={() => setOpen("new")}>
                <Plus /> New invoice
              </Button>
            )}
          </>
        }
      >
        <div className="mb-3 flex flex-wrap gap-1.5">
          {quickPills.map((p) => (
            <Button
              key={p.id}
              type="button"
              size="sm"
              variant={status === p.id ? "default" : "outline"}
              className="rounded-pill"
              onClick={() => setStatus(p.id)}
            >
              {p.label}
              <span className="ml-1 text-xs opacity-80">({p.count})</span>
            </Button>
          ))}
        </div>
        <div className="mb-4 grid gap-2 md:grid-cols-[1fr_200px]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search number or customer"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search invoices"
            />
          </div>
          <SimpleSelect
            id="inv-status"
            value={status}
            onChange={setStatus}
            options={opts([
              ["all", "Any status"],
              ["unpaid", "Unpaid"],
              ["draft", "Draft"],
              ["issued", "Issued"],
              ["partially_paid", "Partly paid"],
              ["paid", "Paid"],
              ["overdue", "Overdue"],
              ["void", "Void"],
            ])}
          />
        </div>
        {rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {data.invoices.length ? "No invoices match." : "No invoices yet."}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {rows.map((i) => {
              const late = daysOverdue(i.due_date, i.status, todayStr);
              const isUnpaid =
                i.kind !== "credit_note" &&
                ["issued", "partially_paid"].includes(i.status) &&
                Number(i.balance) > 0;
              const phone = customerPhoneMap.get(i.customer_id ?? "") ?? "";
              const waText = `Hi ${i.customer_name || "there"}, reminder for invoice ${i.number} (${formatMoney(Number(i.balance), i.currency)} due${i.due_date ? ` ${i.due_date}` : ""})${locale.businessName ? ` from ${locale.businessName}` : ""}. Thank you!`;
              const waUrl =
                isUnpaid && phone
                  ? whatsappReminder(phone, waText, locale.country || locale.countryIso)
                  : null;
              return (
                <li key={i.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setOpen(i)}
                  >
                    <p className="font-medium">
                      <span className="font-mono">{i.number}</span>
                      {i.kind === "credit_note" && " (credit note)"} ·{" "}
                      {i.customer_name || "Walk-in customer"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {i.issue_date}
                      {i.due_date ? ` · due ${i.due_date}` : ""}
                      {late ? ` · ${late} days late` : ""}
                    </p>
                  </button>
                  <span className="font-medium">{formatMoney(Number(i.total), i.currency)}</span>
                  {Number(i.balance) > 0 && i.status !== "draft" && (
                    <span className="text-xs text-muted-foreground">
                      owes {formatMoney(Number(i.balance), i.currency)}
                    </span>
                  )}
                  <StatusBadge
                    value={late ? "overdue" : i.status}
                    label={late ? "Overdue" : undefined}
                  />
                  {isUnpaid &&
                    (waUrl ? (
                      <Button asChild size="sm" variant="ghost">
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`WhatsApp payment reminder for ${i.number}`}
                        >
                          <MessageCircle /> Remind
                        </a>
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`WhatsApp payment reminder for ${i.number}`}
                        onClick={() =>
                          toast.error(
                            "Add a valid phone number on this customer to send a WhatsApp reminder",
                          )
                        }
                      >
                        <MessageCircle /> Remind
                      </Button>
                    ))}
                  {write && (
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={`Duplicate ${i.number}`}
                      title={`Duplicate ${i.number} as draft`}
                      disabled={duplicatingId === i.id}
                      onClick={() => void duplicateInvoice(i)}
                    >
                      {duplicatingId === i.id ? <Loader2 className="animate-spin" /> : <Copy />}
                    </Button>
                  )}
                  {write && isUnpaid && (
                    <Button type="button" size="sm" variant="glass" onClick={() => setPay(i)}>
                      <IndianRupee /> Payment
                    </Button>
                  )}
                  <Button asChild size="icon" variant="ghost" aria-label={`Print ${i.number}`}>
                    <Link to="/invoice/$invoiceId" params={{ invoiceId: i.id }} target="_blank">
                      <Printer />
                    </Link>
                  </Button>
                  {i.kind !== "credit_note" && i.status !== "draft" && i.status !== "voided" && (
                    <CopyOrderReviewLinkButton
                      businessId={businessId}
                      orderId={i.id}
                      source="invoices"
                      orderLabel={i.number}
                      className="h-8"
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      {open && (
        <InvoiceEditor
          businessId={businessId}
          invoice={open === "new" ? null : open}
          customers={data.customers}
          currency={currency}
          timezone={tz}
          canWrite={write}
          onClose={() => setOpen(null)}
          onSaved={reload}
          onNew={(i) => setOpen(i)}
          onRecordPayment={(inv) => {
            setOpen(null);
            setPay(inv);
          }}
        />
      )}
      {pay && (
        <PaymentDialog
          invoice={pay}
          timezone={tz}
          onClose={() => setPay(null)}
          onSaved={reload}
        />
      )}
    </div>
  );
}

function InvoiceEditor({
  businessId,
  invoice,
  customers,
  currency,
  timezone,
  canWrite,
  onClose,
  onSaved,
  onNew,
  onRecordPayment,
}: {
  businessId: string;
  invoice: Invoice | null;
  customers: CustomerOpt[];
  currency: string;
  timezone?: string | undefined;
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
  onNew: (i: Invoice) => void;
  onRecordPayment?: (i: Invoice) => void;
}) {
  const locale = useBusinessLocale(businessId);
  const products = useProducts(businessId);
  const todayStr = todayInTz(timezone || locale.timezone);
  const docCurrency = invoice?.currency || currency;
  const locked = !!invoice && invoice.status !== "draft";
  const [rows, setRows] = useState<ItemRow[]>(() => toItemRows(invoice?.items));
  const [discountMode, setDiscountMode] = useState<"amount" | "percent">("amount");
  const [f, setF] = useState(() => ({
    customer: invoice?.customer_id ?? "",
    customer_name: invoice?.customer_name ?? "",
    gstin: invoice?.customer_gstin ?? "",
    address: invoice?.billing_address ?? "",
    branch_id: invoice?.branch_id ?? "",
    warehouse_id: invoice?.warehouse_id ?? "",
    project_id: invoice?.project_id ?? "",
    interstate: invoice?.interstate ?? false,
    discount: invoice ? String(invoice.discount) : "0",
    issue_date: invoice?.issue_date ?? todayStr,
    due_date: invoice?.due_date ?? addDaysYmd(todayStr, 15),
    notes: invoice?.notes ?? "",
    terms: invoice?.terms ?? "Thank you for your business.",
  }));
  const [busy, setBusy] = useState(false);

  const refsQ = useQuery({
    queryKey: ["invoice-editor-refs", businessId],
    queryFn: async () => {
      const [br, wh, pr] = await Promise.all([
        db
          .from("branches")
          .select("id, name, display_name, deleted_at, archived_at")
          .eq("business_id", businessId)
          .order("name"),
        db
          .from("warehouses")
          .select("id, name, active")
          .eq("business_id", businessId)
          .order("name"),
        db
          .from("projects")
          .select("id, name, number, status")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false }),
      ]);
      if (br.error) throw br.error;
      if (wh.error) throw wh.error;
      if (pr.error) throw pr.error;
      return {
        branches: (br.data ?? []) as {
          id: string;
          name: string;
          display_name: string;
          deleted_at: string | null;
          archived_at: string | null;
        }[],
        warehouses: (wh.data ?? []) as { id: string; name: string; active: boolean }[],
        projects: (pr.data ?? []) as { id: string; name: string; number: string; status: string }[],
      };
    },
  });

  const items = toLineItems(rows);
  const { subtotal } = lineTotals(items);
  const rawDiscVal = Math.max(0, Number(f.discount) || 0);
  const percentTooHigh = discountMode === "percent" && rawDiscVal > 100;
  const computedDiscountAmount =
    discountMode === "percent" ? roundMoney((subtotal * rawDiscVal) / 100) : rawDiscVal;
  const t = invoiceTotals(items, computedDiscountAmount, f.interstate);

  function toggleDiscountMode(nextMode: "amount" | "percent") {
    if (nextMode === discountMode || ro) return;
    const currentNum = Number(f.discount) || 0;
    if (subtotal > 0 && currentNum > 0) {
      if (nextMode === "percent") {
        const pct = Math.min(100, roundMoney((currentNum / subtotal) * 100));
        setF({ ...f, discount: String(pct) });
      } else {
        const amt = roundMoney((subtotal * currentNum) / 100);
        setF({ ...f, discount: String(amt) });
      }
    }
    setDiscountMode(nextMode);
  }

  const payments = useQuery({
    queryKey: ["payments", invoice?.id],
    enabled: !!invoice && invoice.status !== "draft",
    queryFn: async () => {
      const { data: pRows, error } = await db
        .from("invoice_payments")
        .select("*")
        .eq("invoice_id", invoice!.id)
        .order("paid_on");
      if (error) throw error;
      return (pRows as Row[]) ?? [];
    },
  });

  async function save(issue: boolean) {
    if (!items.length) {
      toast.error("Add at least one item");
      return;
    }
    if (percentTooHigh) {
      toast.error("Percent discount cannot be more than 100%");
      return;
    }
    if (t.discountTooHigh) {
      toast.error("Discount cannot be more than the subtotal");
      return;
    }
    const values = {
      customer_id: f.customer || null,
      customer_name:
        f.customer_name.trim() || customers.find((c) => c.id === f.customer)?.name || "",
      customer_gstin: f.gstin.trim().toUpperCase(),
      billing_address: f.address.trim(),
      branch_id: f.branch_id || null,
      warehouse_id: f.warehouse_id || null,
      project_id: f.project_id || null,
      interstate: f.interstate,
      discount: computedDiscountAmount,
      issue_date: f.issue_date,
      due_date: f.due_date || null,
      notes: f.notes.trim(),
      terms: f.terms.trim(),
      items,
      currency: docCurrency,
      ...(issue ? { status: "issued" } : {}),
    };
    setBusy(true);
    try {
      const res = invoice
        ? await db
            .from("invoices")
            .update(values)
            .eq("id", invoice.id)
            .eq("business_id", businessId)
            .select("id")
        : await db
            .from("invoices")
            .insert({ ...values, business_id: businessId })
            .select("id");
      if (res.error) {
        toast.error(errorMessage(res.error));
        return;
      }
      if (!res.data || res.data.length === 0) {
        toast.error("This invoice no longer exists or you no longer have access to update it.");
        return;
      }
      toast.success(issue ? "Invoice issued" : "Saved as draft");
      onSaved();
      onClose();
    } finally {
      setBusy(false);
    }
  }
  async function setStatus(status: string) {
    if (!invoice) return;
    if (status === "void" && !confirm(`Void ${invoice.number}? Stock taken out by it is put back.`))
      return;
    const { data, error } = await db
      .from("invoices")
      .update({ status })
      .eq("id", invoice.id)
      .eq("business_id", businessId)
      .select("id");
    if (error) toast.error(errorMessage(error));
    else if (!data || data.length === 0) {
      toast.error("This invoice could not be updated.");
    } else {
      toast.success("Updated");
      onSaved();
      onClose();
    }
  }
  async function creditNote() {
    if (!invoice) return;
    const { data, error } = await db
      .from("invoices")
      .insert({
        business_id: businessId,
        kind: "credit_note",
        related_invoice_id: invoice.id,
        customer_id: invoice.customer_id,
        customer_name: invoice.customer_name,
        customer_gstin: invoice.customer_gstin,
        billing_address: invoice.billing_address,
        branch_id: invoice.branch_id,
        warehouse_id: invoice.warehouse_id,
        project_id: invoice.project_id,
        interstate: invoice.interstate,
        items: invoice.items,
        currency: invoice.currency,
        notes: `Credit note against ${invoice.number}`,
      })
      .select("*")
      .single();
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    toast.success("Credit note draft created — adjust the items, then issue it");
    onSaved();
    onNew(data as Invoice);
  }
  async function remove() {
    if (!invoice || !confirm(`Delete draft ${invoice.number}?`)) return;
    const { data, error } = await db
      .from("invoices")
      .delete()
      .eq("id", invoice.id)
      .eq("business_id", businessId)
      .select("id");
    if (error) toast.error(errorMessage(error));
    else if (!data || data.length === 0) {
      toast.error("This draft could not be deleted.");
    } else {
      onSaved();
      onClose();
    }
  }
  const ro = locked || !canWrite;
  const branchOpts = (refsQ.data?.branches ?? [])
    .filter((b) => (!b.deleted_at && !b.archived_at) || b.id === f.branch_id)
    .map((b) => ({ value: b.id, label: b.display_name || b.name }));
  const warehouseOpts = (refsQ.data?.warehouses ?? [])
    .filter((w) => w.active || w.id === f.warehouse_id)
    .map((w) => ({ value: w.id, label: w.name }));
  const projectOpts = (refsQ.data?.projects ?? []).map((p) => ({
    value: p.id,
    label: p.number ? `${p.number} · ${p.name}` : p.name,
  }));

  const isUnpaid =
    !!invoice &&
    invoice.kind !== "credit_note" &&
    ["issued", "partially_paid"].includes(invoice.status) &&
    Number(invoice.balance) > 0;
  const selectedCustPhone =
    customers.find((c) => c.id === (f.customer || invoice?.customer_id || ""))?.phone ?? "";
  const waUrl =
    isUnpaid && selectedCustPhone && invoice
      ? whatsappReminder(
          selectedCustPhone,
          `Hi ${invoice.customer_name || "there"}, reminder for invoice ${invoice.number} (${formatMoney(Number(invoice.balance), docCurrency)} due${invoice.due_date ? ` ${invoice.due_date}` : ""})${locale.businessName ? ` from ${locale.businessName}` : ""}. Thank you!`,
          locale.country || locale.countryIso,
        )
      : null;

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>
            {invoice
              ? `${invoice.kind === "credit_note" ? "Credit note" : "Invoice"} ${invoice.number}`
              : "New invoice"}{" "}
            {invoice && <StatusBadge value={invoice.status} />}
          </DialogTitle>
          <DialogDescription>
            {locked
              ? "Issued documents are locked. Record payments, void it, or raise a credit note."
              : "Preview totals; the saved amounts are calculated by the server."}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <SimpleSelect
            id="inv-cust"
            label="Customer"
            disabled={ro}
            value={f.customer || "__none__"}
            onChange={(v) => {
              const c = customers.find((x) => x.id === v);
              setF({
                ...f,
                customer: v === "__none__" ? "" : v,
                customer_name: c?.name ?? f.customer_name,
                address: c?.address || f.address,
              });
            }}
            options={[
              { value: "__none__", label: "Walk-in / type a name" },
              ...customers.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` })),
            ]}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="inv-name">Name on invoice</Label>
            <Input
              id="inv-name"
              readOnly={ro}
              maxLength={160}
              value={f.customer_name}
              onChange={(e) => setF({ ...f, customer_name: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="inv-gstin">Customer GSTIN</Label>
            <Input
              id="inv-gstin"
              readOnly={ro}
              maxLength={20}
              value={f.gstin}
              onChange={(e) => setF({ ...f, gstin: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="inv-addr">Billing address</Label>
            <Input
              id="inv-addr"
              readOnly={ro}
              maxLength={500}
              value={f.address}
              onChange={(e) => setF({ ...f, address: e.target.value })}
            />
          </div>
          <label
            htmlFor="inv-inter"
            className="flex items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm"
          >
            Customer in another state (IGST)
            <Switch
              id="inv-inter"
              disabled={ro}
              checked={f.interstate}
              onCheckedChange={(c) => setF({ ...f, interstate: c })}
            />
          </label>
          <SimpleSelect
            id="inv-branch"
            label="Branch"
            disabled={ro}
            value={f.branch_id || "__none__"}
            onChange={(v) => setF({ ...f, branch_id: v === "__none__" ? "" : v })}
            options={[{ value: "__none__", label: "No branch" }, ...branchOpts]}
          />
          <SimpleSelect
            id="inv-wh"
            label="Stock warehouse"
            disabled={ro}
            value={f.warehouse_id || "__none__"}
            onChange={(v) => setF({ ...f, warehouse_id: v === "__none__" ? "" : v })}
            options={[{ value: "__none__", label: "No warehouse" }, ...warehouseOpts]}
          />
          <SimpleSelect
            id="inv-proj"
            label="Project"
            disabled={ro}
            value={f.project_id || "__none__"}
            onChange={(v) => setF({ ...f, project_id: v === "__none__" ? "" : v })}
            options={[{ value: "__none__", label: "No project" }, ...projectOpts]}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="inv-date">Invoice date</Label>
            <Input
              id="inv-date"
              type="date"
              readOnly={ro}
              value={f.issue_date}
              onChange={(e) => setF({ ...f, issue_date: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="inv-due">Due date</Label>
            <Input
              id="inv-due"
              type="date"
              readOnly={ro}
              value={f.due_date}
              onChange={(e) => setF({ ...f, due_date: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="inv-disc">
                Discount ({discountMode === "percent" ? "%" : docCurrency})
              </Label>
              <div className="inline-flex rounded-lg border border-border bg-surface-alt p-0.5">
                <button
                  type="button"
                  disabled={ro}
                  onClick={() => toggleDiscountMode("amount")}
                  className={`rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                    discountMode === "amount"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {locale.symbol}
                </button>
                <button
                  type="button"
                  disabled={ro}
                  onClick={() => toggleDiscountMode("percent")}
                  className={`inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-xs font-medium transition-colors ${
                    discountMode === "percent"
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Percent className="size-3" />
                </button>
              </div>
            </div>
            <Input
              id="inv-disc"
              readOnly={ro}
              inputMode="decimal"
              value={f.discount}
              onChange={(e) => setF({ ...f, discount: e.target.value })}
            />
            {discountMode === "percent" && (
              <p className="text-[11px] text-muted-foreground">
                {percentTooHigh
                  ? "Cannot exceed 100%"
                  : `= ${formatMoney(computedDiscountAmount, docCurrency)}`}
              </p>
            )}
          </div>
        </div>
        <LineItemsEditor
          rows={rows}
          onChange={setRows}
          products={products.data ?? []}
          currency={docCurrency}
          readOnly={ro}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="inv-notes">Notes</Label>
              <Textarea
                id="inv-notes"
                readOnly={ro}
                rows={2}
                maxLength={2000}
                value={f.notes}
                onChange={(e) => setF({ ...f, notes: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="inv-terms">Terms</Label>
              <Textarea
                id="inv-terms"
                readOnly={ro}
                rows={2}
                maxLength={2000}
                value={f.terms}
                onChange={(e) => setF({ ...f, terms: e.target.value })}
              />
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-1 self-start rounded-xl bg-secondary/40 p-3 text-sm">
            <dt>Subtotal</dt>
            <dd className="text-right">{formatMoney(t.subtotal, docCurrency)}</dd>
            <dt>Discount</dt>
            <dd className={t.discountTooHigh || percentTooHigh ? "text-right text-destructive" : "text-right"}>
              − {formatMoney(t.discount, docCurrency)}
            </dd>
            {f.interstate ? (
              <>
                <dt>IGST</dt>
                <dd className="text-right">{formatMoney(t.igst, docCurrency)}</dd>
              </>
            ) : (
              <>
                <dt>CGST</dt>
                <dd className="text-right">{formatMoney(t.cgst, docCurrency)}</dd>
                <dt>SGST</dt>
                <dd className="text-right">{formatMoney(t.sgst, docCurrency)}</dd>
              </>
            )}
            <dt className="font-semibold">Total</dt>
            <dd className="text-right font-semibold">{formatMoney(t.total, docCurrency)}</dd>
            {invoice && invoice.status !== "draft" && (
              <>
                <dt>Paid</dt>
                <dd className="text-right">{formatMoney(Number(invoice.amount_paid), docCurrency)}</dd>
                <dt>Balance</dt>
                <dd className="text-right">{formatMoney(Number(invoice.balance), docCurrency)}</dd>
              </>
            )}
          </dl>
        </div>
        {(payments.data?.length ?? 0) > 0 && (
          <div className="rounded-xl border border-border p-3 text-sm">
            <p className="mb-1 font-medium">Payments</p>
            <ul className="grid gap-1">
              {payments.data!.map((p) => (
                <li key={p.id} className="flex justify-between">
                  <span>
                    {String(p["paid_on"])} · {String(p["method"])}
                    {p["reference"] ? ` · ${String(p["reference"])}` : ""}
                  </span>
                  <span>{formatMoney(Number(p["amount"]), docCurrency)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <DialogFooter className="flex-wrap gap-2">
          {invoice && canWrite && invoice.status === "draft" && (
            <Button type="button" variant="ghost" className="mr-auto text-destructive" onClick={remove}>
              Delete draft
            </Button>
          )}
          {invoice &&
            canWrite &&
            ["issued", "partially_paid", "paid"].includes(invoice.status) &&
            invoice.kind === "invoice" && (
              <Button type="button" variant="ghost" onClick={creditNote}>
                <FileMinus /> Credit note
              </Button>
            )}
          {invoice &&
            canWrite &&
            invoice.status === "issued" &&
            Number(invoice.amount_paid) === 0 && (
              <Button
                type="button"
                variant="ghost"
                className="text-destructive"
                onClick={() => setStatus("void")}
              >
                <Ban /> Void
              </Button>
            )}
          {isUnpaid && waUrl && (
            <Button asChild variant="glass">
              <a href={waUrl} target="_blank" rel="noreferrer">
                <MessageCircle /> WhatsApp reminder
              </a>
            </Button>
          )}
          {isUnpaid && canWrite && onRecordPayment && invoice && (
            <Button type="button" variant="hero" onClick={() => onRecordPayment(invoice)}>
              <IndianRupee /> Record payment
            </Button>
          )}
          {invoice && (
            <Button asChild variant="glass">
              <Link to="/invoice/$invoiceId" params={{ invoiceId: invoice.id }} target="_blank">
                <Printer /> Print / PDF
              </Link>
            </Button>
          )}
          {!ro && (
            <Button type="button" variant="glass" disabled={busy} onClick={() => save(false)}>
              Save draft
            </Button>
          )}
          {!ro && (
            <Button type="button" variant="hero" disabled={busy} onClick={() => save(true)}>
              {busy ? <Loader2 className="animate-spin" /> : <Send />} Issue
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PaymentDialog({
  invoice,
  timezone,
  onClose,
  onSaved,
}: {
  invoice: Invoice;
  timezone?: string | undefined;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({
    amount: String(invoice.balance),
    method: "upi",
    paid_on: todayInTz(timezone),
    reference: "",
  });
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    const amount = Number(f.amount);
    if (!(amount > 0)) {
      toast.error("Enter an amount");
      return;
    }
    setBusy(true);
    const { error } = await db.from("invoice_payments").insert({
      business_id: invoice["business_id"],
      invoice_id: invoice.id,
      amount,
      method: f.method,
      paid_on: f.paid_on,
      reference: f.reference.trim(),
    });
    setBusy(false);
    if (error) {
      toast.error(errorMessage(error));
      return;
    }
    toast.success("Payment recorded");
    onSaved();
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Record payment — {invoice.number}</DialogTitle>
          <DialogDescription>
            Still owed: {formatMoney(Number(invoice.balance), invoice.currency)}. This records money
            you received; it does not charge the customer.
          </DialogDescription>
        </DialogHeader>
        <form id="pay-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="pay-amt">Amount</Label>
            <Input
              id="pay-amt"
              inputMode="decimal"
              value={f.amount}
              onChange={(e) => setF({ ...f, amount: e.target.value })}
            />
          </div>
          <SimpleSelect
            id="pay-method"
            label="Method"
            value={f.method}
            onChange={(v) => setF({ ...f, method: v })}
            options={PAY_METHODS}
          />
          <div className="grid gap-1.5">
            <Label htmlFor="pay-date">Date</Label>
            <Input
              id="pay-date"
              type="date"
              value={f.paid_on}
              onChange={(e) => setF({ ...f, paid_on: e.target.value })}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="pay-ref">Reference (UTR, cheque no.)</Label>
            <Input
              id="pay-ref"
              maxLength={120}
              value={f.reference}
              onChange={(e) => setF({ ...f, reference: e.target.value })}
            />
          </div>
        </form>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="pay-form" variant="hero" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Save payment
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Expenses ----------------
export function ExpensesScreen({
  businessId,
  perms,
  timezone,
  myStaffId,
}: ModuleProps & { myStaffId?: string }) {
  const qc = useQueryClient();
  const locale = useBusinessLocale(businessId);
  const currency = locale.currency;
  const tz = timezone || locale.timezone;
  const todayStr = todayInTz(tz);
  const finance = has(perms, "finance.manage");
  const approver = has(perms, "finance.manage", "expenses.approve");
  const mine = !finance && !approver;
  const match = mine && myStaffId ? { staff_id: myStaffId } : undefined;
  const queryKey = ["records", "expenses", businessId, match ?? null];

  const [uploading, setUploading] = useState<string | null>(null);
  const [receiptBusy, setReceiptBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    url: string;
    fileName: string;
    vendor: string;
    amount: number;
    date: string;
  } | null>(null);
  const [summaryMonth, setSummaryMonth] = useState(() => todayStr.slice(0, 7));

  useEffect(() => {
    setSummaryMonth(todayStr.slice(0, 7));
  }, [todayStr]);

  useEffect(() => {
    const url = preview?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [preview?.url]);

  const summaryQ = useQuery({
    queryKey,
    queryFn: () =>
      readAllPages<Row>((from, to) => {
        let q = db.from("expenses").select("*").eq("business_id", businessId);
        if (match?.staff_id) q = q.eq("staff_id", match.staff_id);
        return q.order("expense_date", { ascending: false }).order("id").range(from, to);
      }),
  });

  const categorySummary = useMemo(() => {
    const rows = (summaryQ.data ?? []).filter((r) =>
      String(r["expense_date"] ?? "").startsWith(summaryMonth),
    );
    const byCat = new Map<string, { approved: number; pending: number; count: number }>();
    let approvedTotal = 0;
    let pendingTotal = 0;
    for (const r of rows) {
      const cat = String(r["category"] || "other");
      const amt = Number(r["amount"] ?? 0);
      const st = String(r["status"] ?? "");
      const cur = byCat.get(cat) ?? { approved: 0, pending: 0, count: 0 };
      cur.count += 1;
      if (st === "approved" || st === "reimbursed") {
        cur.approved += amt;
        approvedTotal += amt;
      } else if (st === "submitted") {
        cur.pending += amt;
        pendingTotal += amt;
      }
      byCat.set(cat, cur);
    }
    const items = [...byCat.entries()]
      .map(([category, vals]) => ({
        category,
        label: EXPENSE_CATEGORIES.find((c) => c.value === category)?.label ?? category,
        ...vals,
        total: vals.approved + vals.pending,
      }))
      .sort((a, b) => b.total - a.total);
    return { items, approvedTotal, pendingTotal, count: rows.length };
  }, [summaryQ.data, summaryMonth]);

  const onChanged = () => {
    void qc.invalidateQueries({ queryKey: ["approvals", businessId] });
    void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
    void qc.invalidateQueries({ queryKey });
  };

  async function attach(row: Row, reload: () => void) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*,application/pdf";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > 10 * 1024 * 1024) {
        toast.error("Receipts can be up to 10 MB");
        return;
      }
      setUploading(row.id);
      const path = `${businessId}/${crypto.randomUUID()}.${(file.name.split(".").pop() ?? "bin")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "")
        .slice(0, 5)}`;
      const up = await db.storage
        .from("finance-receipts")
        .upload(path, file, { contentType: file.type });
      if (up.error) {
        setUploading(null);
        toast.error(errorMessage(up.error));
        return;
      }
      const { error } = await db
        .from("expenses")
        .update({ receipt_path: path })
        .eq("id", row.id)
        .eq("business_id", businessId);
      setUploading(null);
      if (error) toast.error(errorMessage(error));
      else {
        toast.success("Receipt attached");
        reload();
      }
    };
    input.click();
  }

  async function viewReceipt(row: Row) {
    const path = String(row["receipt_path"] ?? "");
    if (!path) return;
    setReceiptBusy(row.id);
    try {
      const { data, error } = await db.storage.from("finance-receipts").download(path);
      if (error || !data) {
        toast.error(errorMessage(error));
        return;
      }
      const url = URL.createObjectURL(data);
      if (isImageReceiptPath(path, data.type)) {
        const ext = path.split(".").pop() ?? "png";
        setPreview({
          url,
          fileName: `receipt_${String(row["expense_date"] ?? todayStr)}.${ext}`,
          vendor: String(row["vendor"] || "Expense receipt"),
          amount: Number(row["amount"] ?? 0),
          date: String(row["expense_date"] ?? ""),
        });
      } else {
        window.open(url, "_blank", "noopener");
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } finally {
      setReceiptBusy(null);
    }
  }

  async function downloadReceipt(row: Row) {
    const path = String(row["receipt_path"] ?? "");
    if (!path) return;
    setReceiptBusy(row.id);
    try {
      const { data, error } = await db.storage.from("finance-receipts").download(path);
      if (error || !data) {
        toast.error(errorMessage(error));
        return;
      }
      const url = URL.createObjectURL(data);
      const ext = path.split(".").pop() ?? "bin";
      const a = document.createElement("a");
      a.href = url;
      a.download = `receipt_${String(row["expense_date"] ?? todayStr)}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } finally {
      setReceiptBusy(null);
    }
  }

  async function decide(row: Row, status: string, reload: () => void) {
    const { error } = await db
      .from("expenses")
      .update({ status })
      .eq("id", row.id)
      .eq("business_id", businessId);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success(`Marked ${status}`);
      reload();
    }
  }

  return (
    <div className="grid min-w-0 gap-4">
      <SectionCard
        title="Monthly category summary"
        description="Spend breakdown by category for the selected month."
        actions={
          <div className="flex items-center gap-2">
            <Label htmlFor="exp-sum-month" className="text-xs text-muted-foreground">
              Month
            </Label>
            <Input
              id="exp-sum-month"
              type="month"
              className="h-8 w-40 text-xs"
              value={summaryMonth}
              onChange={(e) => setSummaryMonth(e.target.value || todayStr.slice(0, 7))}
            />
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
          <Badge variant="success">
            Approved / reimbursed: {formatMoney(categorySummary.approvedTotal, currency)}
          </Badge>
          {categorySummary.pendingTotal > 0 && (
            <Badge variant="warning">
              Pending approval: {formatMoney(categorySummary.pendingTotal, currency)}
            </Badge>
          )}
          <span className="text-muted-foreground">
            {categorySummary.count} claim{categorySummary.count === 1 ? "" : "s"} in {summaryMonth}
          </span>
        </div>
        {categorySummary.items.length === 0 ? (
          <p className="text-sm text-muted-foreground">No expenses logged for {summaryMonth}.</p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {categorySummary.items.map((item) => {
              const grand = categorySummary.approvedTotal + categorySummary.pendingTotal;
              const pct = grand > 0 ? Math.round((item.total / grand) * 100) : 0;
              return (
                <div
                  key={item.category}
                  className="rounded-xl border border-border bg-surface-alt px-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-foreground">{item.label}</span>
                    <span className="shrink-0 font-semibold tabular-nums">
                      {formatMoney(item.total, currency)}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full rounded-full bg-secondary">
                    <div className="h-1.5 rounded-full bg-primary" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
                    <span>
                      {item.count} {item.count === 1 ? "entry" : "entries"}
                    </span>
                    <span>{pct}% of month</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>

      <RecordTable
        businessId={businessId}
        table="expenses"
        queryKey={queryKey}
        title={mine ? "My expense claims" : "Expenses & reimbursements"}
        currency={currency}
        description={
          mine
            ? "Claim money you spent for work. Your manager or finance team approves it."
            : "Company spending and staff claims. Claims above an approval rule go to the approvals inbox automatically."
        }
        canWrite={finance || !!myStaffId}
        canDelete={finance}
        onChanged={onChanged}
        match={match}
        defaults={
          mine && myStaffId ? { staff_id: myStaffId, paid_by: "employee" } : { paid_by: "company" }
        }
        allowEdit={(r) => finance || r["status"] === "submitted"}
        order={{ column: "expense_date" }}
        filters={[
          {
            key: "status",
            label: "Status",
            options: opts([
              ["submitted", "Submitted"],
              ["approved", "Approved"],
              ["rejected", "Rejected"],
              ["reimbursed", "Reimbursed"],
            ]),
          },
        ]}
        stats={(rows) => [
          {
            label: "This month (approved)",
            value: formatMoney(
              rows
                .filter(
                  (r) =>
                    ["approved", "reimbursed"].includes(String(r["status"])) &&
                    String(r["expense_date"]).startsWith(todayStr.slice(0, 7)),
                )
                .reduce((a, r) => a + Number(r["amount"]), 0),
              currency,
            ),
          },
          {
            label: "Waiting for approval",
            value: rows.filter((r) => r["status"] === "submitted").length,
          },
          {
            label: "To reimburse",
            value: formatMoney(
              rows
                .filter((r) => r["status"] === "approved" && r["paid_by"] === "employee")
                .reduce((a, r) => a + Number(r["amount"]), 0),
              currency,
            ),
          },
          { label: "Claims", value: rows.length },
        ]}
        fields={[
          {
            key: "expense_date",
            label: "Date",
            type: "date",
            required: true,
            list: true,
            default: todayStr,
          },
          {
            key: "category",
            label: "Category",
            type: "select",
            options: EXPENSE_CATEGORIES,
            required: true,
            list: true,
            default: "other",
          },
          { key: "amount", label: "Amount (incl. GST)", type: "money", required: true, list: true },
          { key: "tax_amount", label: "GST included", type: "money" },
          { key: "vendor", label: "Paid to", list: true },
          {
            key: "payment_method",
            label: "Paid by method",
            type: "select",
            options: PAY_METHODS,
            default: "cash",
          },
          ...(mine
            ? []
            : [
                {
                  key: "paid_by",
                  label: "Who paid",
                  type: "select" as const,
                  options: opts([
                    ["company", "Company"],
                    ["employee", "Employee (to reimburse)"],
                  ]),
                  required: true,
                },
                {
                  key: "staff_id",
                  label: "Employee",
                  type: "ref" as const,
                  ref: { table: "staff_members", label: "full_name" },
                  list: true,
                },
                {
                  key: "branch_id",
                  label: "Branch",
                  type: "ref" as const,
                  ref: { table: "branches", label: "name" },
                },
              ]),
          { key: "description", label: "What was it for?", type: "textarea", full: true },
          {
            key: "status",
            label: "Status",
            type: "select",
            options: opts([
              ["submitted", "Submitted"],
              ["approved", "Approved"],
              ["rejected", "Rejected"],
              ["reimbursed", "Reimbursed"],
            ]),
            list: true,
            form: false,
          },
        ]}
        rowActions={(r, reload) => {
          const path = typeof r["receipt_path"] === "string" ? r["receipt_path"] : "";
          const isImg = path ? isImageReceiptPath(path) : false;
          return (
            <>
              {path ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={receiptBusy === r.id}
                    onClick={() => void viewReceipt(r)}
                  >
                    {receiptBusy === r.id ? (
                      <Loader2 className="animate-spin" />
                    ) : isImg ? (
                      <Eye />
                    ) : (
                      <Paperclip />
                    )}{" "}
                    {isImg ? "Preview" : "Receipt"}
                  </Button>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label="Download receipt"
                    title="Download receipt"
                    disabled={receiptBusy === r.id}
                    onClick={() => void downloadReceipt(r)}
                  >
                    <Download />
                  </Button>
                </>
              ) : r["status"] === "submitted" || finance ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={uploading === r.id}
                  onClick={() => void attach(r, reload)}
                >
                  {uploading === r.id ? <Loader2 className="animate-spin" /> : <Paperclip />} Attach
                </Button>
              ) : null}
              {approver && r["status"] === "submitted" && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="glass"
                    onClick={() => void decide(r, "approved", reload)}
                  >
                    Approve
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void decide(r, "rejected", reload)}
                  >
                    Reject
                  </Button>
                </>
              )}
              {finance && r["status"] === "approved" && r["paid_by"] === "employee" && (
                <Button
                  type="button"
                  size="sm"
                  variant="glass"
                  onClick={() => void decide(r, "reimbursed", reload)}
                >
                  Mark reimbursed
                </Button>
              )}
            </>
          );
        }}
      />

      {preview && (
        <Dialog open onOpenChange={(o) => !o && setPreview(null)}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{preview.vendor}</DialogTitle>
              <DialogDescription>
                {preview.date ? `${preview.date} · ` : ""}
                {formatMoney(preview.amount, currency)}
              </DialogDescription>
            </DialogHeader>
            <div className="overflow-hidden rounded-xl border border-border bg-surface-alt p-2">
              <img
                src={preview.url}
                alt={`Receipt for ${preview.vendor}`}
                className="mx-auto max-h-[65vh] w-auto rounded-lg object-contain"
              />
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="ghost" onClick={() => setPreview(null)}>
                Close
              </Button>
              <Button asChild variant="glass">
                <a href={preview.url} target="_blank" rel="noreferrer">
                  Open full size
                </a>
              </Button>
              <Button asChild variant="hero">
                <a href={preview.url} download={preview.fileName}>
                  <Download /> Download
                </a>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export function BudgetsScreen({ businessId, perms, timezone }: ModuleProps) {
  const locale = useBusinessLocale(businessId);
  const currency = locale.currency;
  const todayStr = todayInTz(timezone || locale.timezone);
  return (
    <RecordTable
      businessId={businessId}
      table="budgets"
      title="Budgets"
      description="Monthly spending limits per category. The finance dashboard compares them with approved expenses."
      currency={currency}
      canWrite={has(perms, "finance.manage")}
      order={{ column: "month" }}
      fields={[
        {
          key: "month",
          label: "Month (YYYY-MM)",
          required: true,
          list: true,
          default: todayStr.slice(0, 7),
          placeholder: "2026-11",
        },
        {
          key: "category",
          label: "Category",
          type: "select",
          options: EXPENSE_CATEGORIES,
          required: true,
          list: true,
          default: "other",
        },
        { key: "amount", label: "Budget", type: "money", required: true, list: true },
        {
          key: "branch_id",
          label: "Branch (optional)",
          type: "ref",
          ref: { table: "branches", label: "name" },
          list: true,
        },
      ]}
      transform={(v) =>
        /^\d{4}-(0[1-9]|1[0-2])$/.test(String(v["month"])) ? v : "Month must look like 2026-11"
      }
    />
  );
}

export function AdvancesScreen({ businessId, perms, timezone }: ModuleProps) {
  const qc = useQueryClient();
  const locale = useBusinessLocale(businessId);
  const currency = locale.currency;
  const todayStr = todayInTz(timezone || locale.timezone);
  const write = has(perms, "payroll.manage");
  const [recoveringId, setRecoveringId] = useState<string | null>(null);

  async function recordMonthlyRecovery(row: Row, reload: () => void) {
    if (!write || recoveringId) return;
    const amount = Number(row["amount"] ?? 0);
    const recovered = Number(row["recovered"] ?? 0);
    const deduction = Number(row["monthly_deduction"] ?? 0);
    const remaining = Math.max(0, roundMoney(amount - recovered));

    if (deduction <= 0 && remaining > 0) {
      toast.error("Set a monthly deduction greater than 0 first");
      return;
    }

    const nextRecovered = Math.min(amount, roundMoney(recovered + deduction));
    const nextStatus = nextRecovered >= amount ? "closed" : "open";
    setRecoveringId(row.id);
    try {
      const { error } = await db
        .from("staff_advances")
        .update({ recovered: nextRecovered, status: nextStatus })
        .eq("id", row.id)
        .eq("business_id", businessId);
      if (error) {
        toast.error(errorMessage(error));
        return;
      }
      void qc.invalidateQueries({ queryKey: ["payroll-advances", businessId] });
      toast.success(
        nextStatus === "closed"
          ? "Recovery recorded — advance fully settled and closed"
          : `Recorded ${formatMoney(Math.max(0, roundMoney(nextRecovered - recovered)), currency)} recovery`,
      );
      reload();
    } finally {
      setRecoveringId(null);
    }
  }

  return (
    <RecordTable
      businessId={businessId}
      table="staff_advances"
      title="Salary advances & loans"
      currency={currency}
      description="Track money given to staff and how much has been recovered. Add the monthly deduction to the person's payroll deductions."
      canWrite={write}
      stats={(rows) => [
        {
          label: "Outstanding",
          value: formatMoney(
            rows
              .filter((r) => r["status"] === "open")
              .reduce((a, r) => a + Number(r["amount"]) - Number(r["recovered"]), 0),
            currency,
          ),
        },
        { label: "Open", value: rows.filter((r) => r["status"] === "open").length },
      ]}
      fields={[
        {
          key: "staff_id",
          label: "Employee",
          type: "ref",
          ref: { table: "staff_members", label: "full_name" },
          required: true,
          list: true,
        },
        {
          key: "kind",
          label: "Type",
          type: "select",
          options: opts([
            ["advance", "Advance"],
            ["loan", "Loan"],
          ]),
          required: true,
          list: true,
          default: "advance",
        },
        { key: "amount", label: "Amount", type: "money", required: true, list: true },
        {
          key: "given_on",
          label: "Given on",
          type: "date",
          required: true,
          list: true,
          default: todayStr,
        },
        { key: "monthly_deduction", label: "Monthly deduction", type: "money", list: true },
        { key: "recovered", label: "Recovered so far", type: "money", list: true, default: 0 },
        {
          key: "status",
          label: "Status",
          type: "select",
          options: opts([
            ["open", "Open"],
            ["closed", "Closed"],
          ]),
          required: true,
          list: true,
          default: "open",
        },
        { key: "note", label: "Note", type: "textarea" },
      ]}
      rowActions={(r, reload) =>
        write && r["status"] === "open" ? (
          <Button
            type="button"
            size="sm"
            variant="glass"
            disabled={recoveringId === r.id}
            onClick={() => void recordMonthlyRecovery(r, reload)}
          >
            {recoveringId === r.id ? <Loader2 className="animate-spin" /> : <CheckCheck />}
            Record monthly recovery
          </Button>
        ) : null
      }
      transform={(v) =>
        Number(v["recovered"] ?? 0) > Number(v["amount"])
          ? "Recovered cannot be more than the amount"
          : v
      }
    />
  );
}
