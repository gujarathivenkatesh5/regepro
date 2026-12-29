import { useMemo, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Ban,
  FileMinus,
  IndianRupee,
  Loader2,
  Paperclip,
  Plus,
  Printer,
  Search,
  Send,
} from "lucide-react";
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
import { RecordTable, opts, type Row } from "@/components/module/RecordTable";
import { LineItemsEditor, toItemRows, toLineItems, type ItemRow } from "./LineItems";
import { has, StatusBadge, useCurrency, useProducts, type ModuleProps } from "./common";
import { db, errorMessage } from "@/lib/db";
import { readAllPages } from "@/lib/complete-read";
import { formatMoney } from "@/lib/crm-rules";
import { daysOverdue, invoiceTotals, profitAndLoss } from "@/lib/ops-rules";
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
const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 7)}-01`;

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
};

// ---------------- Finance dashboard ----------------
export function FinanceDashboard({ businessId }: ModuleProps) {
  const currency = useCurrency(businessId);
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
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
  if (error)
    return (
      <div role="alert" className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm text-destructive">
        <span>Financial totals could not be loaded.</span>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>
          Retry
        </Button>
      </div>
    );
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const { pl, receivable, payable, overdue, budgets } = data;
  const month = to.slice(0, 7);
  return (
    <div className="grid gap-4">
      <SectionCard
        title="Profit & loss"
        description="From issued invoices (minus credit notes) and approved expenses. Payroll is counted once its expenses are recorded."
      >
        <div className="mb-4 flex flex-wrap gap-2">
          <div className="grid gap-1">
            <Label htmlFor="pl-from">From</Label>
            <Input
              id="pl-from"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="grid gap-1">
            <Label htmlFor="pl-to">To</Label>
            <Input id="pl-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Revenue (before tax)" value={formatMoney(pl.revenue, currency)} />
          <Stat label="Tax collected" value={formatMoney(pl.tax, currency)} />
          <Stat label="Expenses" value={formatMoney(pl.expenses, currency)} />
          <Stat label="Profit" value={formatMoney(pl.profit, currency)} />
        </div>
      </SectionCard>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Money owed to you" value={formatMoney(receivable, currency)} />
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
        <SectionCard title="Overdue invoices">
          <ul className="divide-y divide-border text-sm">
            {overdue.slice(0, 20).map((i: Invoice) => (
              <li key={i.number} className="flex justify-between py-2">
                <span>
                  {i.number} · {i.customer_name || "—"}
                </span>
                <span>
                  {formatMoney(Number(i.balance), currency)} ·{" "}
                  {daysOverdue(i.due_date, i.status, today())} days late
                </span>
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
      <GlobalTaxCalculatorPanel defaultCurrency={currency} />
    </div>
  );
}

// ---------------- Invoices ----------------
export function InvoicesScreen({ businessId, perms }: ModuleProps) {
  const qc = useQueryClient();
  const write = has(perms, "finance.manage");
  const currency = useCurrency(businessId);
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
        readAllPages<{ id: string; name: string; code: string; address: string }>((from, to) =>
          db
            .from("customers")
            .select("id, name, code, address")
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
  const rows = useMemo(
    () =>
      (data?.invoices ?? []).filter(
        (i) =>
          (status === "all" ||
            i.status === status ||
            (status === "overdue" && daysOverdue(i.due_date, i.status, today()) > 0)) &&
          (!q.trim() ||
            `${i.number} ${i.customer_name}`.toLowerCase().includes(q.trim().toLowerCase())),
      ),
    [data, q, status],
  );
  if (error) return <div role="alert" className="glass flex flex-wrap items-center justify-between gap-2 rounded-2xl p-4 text-sm text-destructive"><span>{errorMessage(error)}</span><Button size="sm" variant="outline" onClick={() => void refetch()}>Retry</Button></div>;
  if (isLoading || !data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const inv = data.invoices.filter(
    (i) => i.kind === "invoice" && i.status !== "void" && i.status !== "draft",
  );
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
          value={data.invoices.filter((i) => daysOverdue(i.due_date, i.status, today()) > 0).length}
        />
      </div>
      <SectionCard
        title="Invoices & credit notes"
        description="GST is split automatically: CGST + SGST within your state, IGST for another state. Issued invoices are locked — void or raise a credit note to correct them."
        actions={
          <>
            <Button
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
              <Button size="sm" variant="hero" onClick={() => setOpen("new")}>
                <Plus /> New invoice
              </Button>
            )}
          </>
        }
      >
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
              const late = daysOverdue(i.due_date, i.status, today());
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
                  {write && i.kind !== "credit_note" && ["issued", "partially_paid"].includes(i.status) && (
                    <Button size="sm" variant="glass" onClick={() => setPay(i)}>
                      <IndianRupee /> Payment
                    </Button>
                  )}
                  <Button asChild size="icon" variant="ghost" aria-label={`Print ${i.number}`}>
                    <Link to="/invoice/$invoiceId" params={{ invoiceId: i.id }} target="_blank">
                      <Printer />
                    </Link>
                  </Button>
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
          canWrite={write}
          onClose={() => setOpen(null)}
          onSaved={reload}
          onNew={(i) => setOpen(i)}
        />
      )}
      {pay && <PaymentDialog invoice={pay} onClose={() => setPay(null)} onSaved={reload} />}
    </div>
  );
}

function InvoiceEditor({
  businessId,
  invoice,
  customers,
  currency,
  canWrite,
  onClose,
  onSaved,
  onNew,
}: {
  businessId: string;
  invoice: Invoice | null;
  customers: { id: string; name: string; code: string; address: string }[];
  currency: string;
  canWrite: boolean;
  onClose: () => void;
  onSaved: () => void;
  onNew: (i: Invoice) => void;
}) {
  const products = useProducts(businessId);
  const docCurrency = invoice?.currency || currency;
  const locked = !!invoice && invoice.status !== "draft";
  const [rows, setRows] = useState<ItemRow[]>(() => toItemRows(invoice?.items));
  const [f, setF] = useState(() => ({
    customer: invoice?.customer_id ?? "",
    customer_name: invoice?.customer_name ?? "",
    gstin: invoice?.customer_gstin ?? "",
    address: invoice?.billing_address ?? "",
    interstate: invoice?.interstate ?? false,
    discount: invoice ? String(invoice.discount) : "0",
    issue_date: invoice?.issue_date ?? today(),
    due_date:
      invoice?.due_date ?? new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10),
    notes: invoice?.notes ?? "",
    terms: invoice?.terms ?? "Thank you for your business.",
  }));
  const [busy, setBusy] = useState(false);
  const items = toLineItems(rows);
  const t = invoiceTotals(items, Number(f.discount) || 0, f.interstate);
  const payments = useQuery({
    queryKey: ["payments", invoice?.id],
    enabled: !!invoice && invoice.status !== "draft",
    queryFn: async () => {
      const { data: rows, error } = await db
        .from("invoice_payments")
        .select("*")
        .eq("invoice_id", invoice!.id)
        .order("paid_on");
      if (error) throw error;
      return (rows as Row[]) ?? [];
    },
  });

  async function save(issue: boolean) {
    if (!items.length) {
      toast.error("Add at least one item");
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
      interstate: f.interstate,
      discount: Number(f.discount) || 0,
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
            <Label htmlFor="inv-disc">Discount (amount)</Label>
            <Input
              id="inv-disc"
              readOnly={ro}
              inputMode="decimal"
              value={f.discount}
              onChange={(e) => setF({ ...f, discount: e.target.value })}
            />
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
            <dd className={t.discountTooHigh ? "text-right text-destructive" : "text-right"}>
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
            <Button variant="ghost" className="mr-auto text-destructive" onClick={remove}>
              Delete draft
            </Button>
          )}
          {invoice &&
            canWrite &&
            ["issued", "partially_paid", "paid"].includes(invoice.status) &&
            invoice.kind === "invoice" && (
              <Button variant="ghost" onClick={creditNote}>
                <FileMinus /> Credit note
              </Button>
            )}
          {invoice &&
            canWrite &&
            invoice.status === "issued" &&
            Number(invoice.amount_paid) === 0 && (
              <Button
                variant="ghost"
                className="text-destructive"
                onClick={() => setStatus("void")}
              >
                <Ban /> Void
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
            <Button variant="glass" disabled={busy} onClick={() => save(false)}>
              Save draft
            </Button>
          )}
          {!ro && (
            <Button variant="hero" disabled={busy} onClick={() => save(true)}>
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
  onClose,
  onSaved,
}: {
  invoice: Invoice;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({
    amount: String(invoice.balance),
    method: "upi",
    paid_on: today(),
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
          <Button variant="ghost" onClick={onClose}>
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
  myStaffId,
}: ModuleProps & { myStaffId?: string }) {
  const qc = useQueryClient();
  const finance = has(perms, "finance.manage");
  const approver = has(perms, "finance.manage", "expenses.approve");
  const currency = useCurrency(businessId);
  const [uploading, setUploading] = useState<string | null>(null);
  const onChanged = () => {
    void qc.invalidateQueries({ queryKey: ["approvals", businessId] });
    void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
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
      const { error } = await db.from("expenses").update({ receipt_path: path }).eq("id", row.id).eq("business_id", businessId);
      setUploading(null);
      if (error) toast.error(errorMessage(error));
      else {
        toast.success("Receipt attached");
        reload();
      }
    };
    input.click();
  }
  async function viewReceipt(path: string) {
    // Download through the signed-in session so no reusable link is ever handed out.
    const { data, error } = await db.storage.from("finance-receipts").download(path);
    if (error || !data) {
      toast.error(errorMessage(error));
      return;
    }
    const url = URL.createObjectURL(data);
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  async function decide(row: Row, status: string, reload: () => void) {
    const { error } = await db.from("expenses").update({ status }).eq("id", row.id).eq("business_id", businessId);
    if (error) toast.error(errorMessage(error));
    else {
      toast.success(`Marked ${status}`);
      reload();
    }
  }
  const mine = !finance && !approver;
  return (
    <RecordTable
      businessId={businessId}
      table="expenses"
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
      match={mine && myStaffId ? { staff_id: myStaffId } : undefined}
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
                  String(r["expense_date"]).startsWith(today().slice(0, 7)),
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
          default: today(),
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
      rowActions={(r, reload) => (
        <>
          {r["receipt_path"] ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => viewReceipt(String(r["receipt_path"]))}
            >
              <Paperclip /> Receipt
            </Button>
          ) : r["status"] === "submitted" || finance ? (
            <Button
              size="sm"
              variant="ghost"
              disabled={uploading === r.id}
              onClick={() => attach(r, reload)}
            >
              {uploading === r.id ? <Loader2 className="animate-spin" /> : <Paperclip />} Attach
            </Button>
          ) : null}
          {approver && r["status"] === "submitted" && (
            <>
              <Button size="sm" variant="glass" onClick={() => decide(r, "approved", reload)}>
                Approve
              </Button>
              <Button size="sm" variant="ghost" onClick={() => decide(r, "rejected", reload)}>
                Reject
              </Button>
            </>
          )}
          {finance && r["status"] === "approved" && r["paid_by"] === "employee" && (
            <Button size="sm" variant="glass" onClick={() => decide(r, "reimbursed", reload)}>
              Mark reimbursed
            </Button>
          )}
        </>
      )}
    />
  );
}

export function BudgetsScreen({ businessId, perms }: ModuleProps) {
  const currency = useCurrency(businessId);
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
          default: today().slice(0, 7),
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

export function AdvancesScreen({ businessId, perms }: ModuleProps) {
  const currency = useCurrency(businessId);
  return (
    <RecordTable
      businessId={businessId}
      table="staff_advances"
      title="Salary advances & loans"
      currency={currency}
      description="Track money given to staff and how much has been recovered. Add the monthly deduction to the person's payroll deductions."
      canWrite={has(perms, "payroll.manage")}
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
          default: today(),
        },
        { key: "monthly_deduction", label: "Monthly deduction", type: "money" },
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
      transform={(v) =>
        Number(v["recovered"] ?? 0) > Number(v["amount"])
          ? "Recovered cannot be more than the amount"
          : v
      }
    />
  );
}
