import { useMemo, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Download, FileText, Link2, Loader2, Plus, Printer, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { readAllPages } from "@/lib/complete-read";
import type { Tables } from "@/integrations/supabase/types";
import type { PermissionSet } from "@/lib/people-rules";
import { formatMoney, quoteTotals, type QuoteItem } from "@/lib/crm-rules";
import { crmAccess, useCrmRefs } from "./useCrmRefs";
import { buildPriceList, canConvertToInvoice, discountAmount, findPrice, quoteShareUrl, type PriceItem } from "@/lib/quote-rules";
import { invitationOrigin } from "@/lib/public-origin";

type Quote = Tables<"quotations">;
const NONE = "__none__";
export const QUOTE_STATUSES = [
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "accepted", label: "Accepted" },
  { value: "rejected", label: "Rejected" },
  { value: "expired", label: "Expired" },
];

export function QuotationsTab({ businessId, perms }: { businessId: string; perms: PermissionSet }) {
  const qc = useQueryClient();
  const acc = crmAccess(perms);
  const refs = useCrmRefs(businessId);
  const key = ["quotations", businessId];
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: async () => {
      await supabase.rpc("expire_quotations", { _business_id: businessId });
      const [quotes, customers, leads] = await Promise.all([
        readAllPages<Quote>((from, to) =>
          supabase
            .from("quotations")
            .select("*")
            .eq("business_id", businessId)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        ),
        readAllPages<{ id: string; name: string; code: string }>((from, to) =>
          supabase
            .from("customers")
            .select("id, name, code")
            .eq("business_id", businessId)
            .order("name")
            .order("id")
            .range(from, to),
        ),
        readAllPages<{ id: string; name: string; status: string }>((from, to) =>
          supabase
            .from("leads")
            .select("id, name, status")
            .eq("business_id", businessId)
            .not("status", "in", "(won,lost)")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        ),
      ]);
      const invIds = [...new Set(quotes.map((x) => x.invoice_id).filter((x): x is string => !!x))];
      const invChunks: string[][] = [];
      for (let i = 0; i < invIds.length; i += 200) {
        invChunks.push(invIds.slice(i, i + 200));
      }
      const invResults = await Promise.all(
        invChunks.map((ids) =>
          supabase
            .from("invoices")
            .select("id, total, amount_paid, balance, status")
            .eq("business_id", businessId)
            .in("id", ids),
        ),
      );
      const invErr = invResults.find((r) => r.error)?.error;
      if (invErr) throw invErr;
      const invoices = invResults.flatMap(
        (r) =>
          (r.data ?? []) as { id: string; total: number; amount_paid: number; balance: number; status: string }[],
      );
      return { quotes, customers, leads, invoices };
    },
  });
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [open, setOpen] = useState<Quote | "new" | null>(null);
  const currency = refs.data?.currency ?? "INR";
  const quotes = data?.quotes ?? [];
  const who = (x: Quote) => (x.customer_id ? data?.customers.find((c) => c.id === x.customer_id)?.name : x.lead_id ? data?.leads.find((l) => l.id === x.lead_id)?.name : "") ?? "";
  const rows = useMemo(() => quotes.filter((x) => (status === "all" || x.status === status) && (!q.trim() || `${x.number} ${x.title} ${who(x)}`.toLowerCase().includes(q.trim().toLowerCase()))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quotes, q, status, data]);

  if (error || refs.error) return (
    <div role="alert" className="alert-clear-destructive flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load quotations."}</span>
      <Button size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !data || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  const sum = (s: string) => quotes.filter((x) => x.status === s).reduce((a, x) => a + Number(x.total), 0);
  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Quotations" value={quotes.length} />
        <Stat label="Waiting (sent)" value={formatMoney(sum("sent"), currency)} />
        <Stat label="Accepted" value={formatMoney(sum("accepted"), currency)} />
        <Stat label="Acceptance rate" value={`${(() => { const a = quotes.filter((x) => x.status === "accepted").length; const d = a + quotes.filter((x) => x.status === "rejected").length; return d ? Math.round((a / d) * 100) : 0; })()}%`} />
      </div>
      <SectionCard
        title="Quotations"
        description="Numbered automatically. Totals are always calculated by the server; tax is charged after any discount."
        actions={<>
          <Button size="sm" variant="glass" disabled={!rows.length} onClick={() => downloadCsv(`quotations_${businessId}.csv`, ["Number", "Date", "For", "Title", "Subtotal", "Discount", "Tax", "Total", "Status", "Valid until"],
            rows.map((x) => [x.number, x.created_at.slice(0, 10), who(x), x.title, x.subtotal, x.discount, x.tax_total, x.total, x.status, x.valid_until ?? ""]))}><Download className="size-4" /> CSV</Button>
          {(acc.manage || acc.own) && <Button size="sm" variant="hero" onClick={() => setOpen("new")}><Plus /> New quotation</Button>}
        </>}
      >
        <div className="mb-4 grid gap-2 md:grid-cols-[1fr_180px]">
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Search number, title, customer" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search quotations" /></div>
          <SimpleSelect id="qt-status" value={status} onChange={setStatus} options={[{ value: "all", label: "Any status" }, ...QUOTE_STATUSES]} />
        </div>
        {rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">{quotes.length ? "No quotations match." : "No quotations yet."}</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {rows.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(x)}>
                  <p className="font-medium"><span className="font-mono">{x.number}</span> · {who(x) || "No customer"}{x.title ? ` · ${x.title}` : ""}</p>
                  <p className="text-xs text-muted-foreground">{new Date(x.created_at).toLocaleDateString()}{x.valid_until ? ` · valid until ${x.valid_until}` : ""}</p>
                </button>
                <span className="font-medium">{formatMoney(Number(x.total), x.currency)}</span>
                {(() => { const inv = x.invoice_id ? data.invoices.find((i) => i.id === x.invoice_id) : null; if (!inv) return null;
                  const paid = Number(inv.amount_paid) >= Number(inv.total) && Number(inv.total) > 0; const part = Number(inv.amount_paid) > 0 && !paid;
                  return <Badge variant={paid ? "default" : "outline"}>{paid ? "Paid" : part ? `Part paid ${formatMoney(Number(inv.amount_paid), x.currency)}` : "Invoiced · unpaid"}</Badge>; })()}
                <Badge variant={x.status === "accepted" ? "default" : "secondary"}>{QUOTE_STATUSES.find((s) => s.value === x.status)?.label}</Badge>
                <Button asChild size="icon" variant="ghost" aria-label={`Print ${x.number}`}><Link to="/quote/$quoteId" params={{ quoteId: x.id }} target="_blank"><Printer /></Link></Button>
              </li>
            ))}
          </ul>
        )}
      </SectionCard>
      {open && <QuoteEditor businessId={businessId} quote={open === "new" ? null : open} customers={data.customers} leads={data.leads} currency={currency} canDelete={acc.manage}
        onClose={() => setOpen(null)} onSaved={() => {
          void qc.invalidateQueries({ queryKey: key });
          void qc.invalidateQueries({ queryKey: ["invoices", businessId] });
          void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
          void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
        }} />}
    </div>
  );
}

type Row = { name: string; description: string; qty: string; price: string; tax: string; unit: string; product_id: string | null };
const blankRow: Row = { name: "", description: "", qty: "1", price: "", tax: "18", unit: "", product_id: null };
type SavedItem = QuoteItem & { unit?: string; product_id?: string | null };

function QuoteEditor({ businessId, quote, customers, leads, currency, canDelete, onClose, onSaved }: {
  businessId: string; quote: Quote | null; customers: { id: string; name: string; code: string }[]; leads: { id: string; name: string }[]; currency: string; canDelete: boolean; onClose: () => void; onSaved: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(() => {
    const items = (quote?.items as SavedItem[] | undefined) ?? [];
    return items.length ? items.map((i) => ({ name: i.name, description: i.description ?? "", qty: String(i.qty), price: String(i.price), tax: String(i.tax), unit: i.unit ?? "", product_id: i.product_id ?? null })) : [{ ...blankRow }];
  });
  const [f, setF] = useState(() => ({
    title: quote?.title ?? "", customer: quote?.customer_id ?? NONE, lead: quote?.lead_id ?? NONE, discount: quote ? String(quote.discount_type === "percent" ? quote.discount_value : quote.discount) : "0",
    discountType: (quote?.discount_type ?? "amount") as "amount" | "percent",
    status: quote?.status ?? "draft", valid_until: quote?.valid_until ?? new Date(Date.now() + 15 * 86_400_000).toISOString().slice(0, 10),
    notes: quote?.notes ?? "", terms: quote?.terms ?? "Prices are valid until the date shown. Taxes as applicable.",
  }));
  const [busy, setBusy] = useState(false);
  const [actionBusy, setActionBusy] = useState<"share" | "convert" | "remove" | "events" | null>(null);
  const anyBusy = busy || actionBusy !== null;
  const items: SavedItem[] = rows.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), description: r.description.trim(), qty: Number(r.qty) || 0, price: Number(r.price) || 0, tax: Number(r.tax) || 0, unit: r.unit.trim(), product_id: r.product_id }));
  const sub0 = items.reduce((a, i) => a + Math.round(i.qty * i.price * 100) / 100, 0);
  const t = quoteTotals(items, discountAmount(sub0, f.discountType, Number(f.discount) || 0));
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // The business's own prices (products, menu, booking services, studio packages) so they aren't typed again. No invented prices.
  const {
    data: priceList = [],
    error: priceListError,
    refetch: refetchPriceList,
  } = useQuery({
    queryKey: ["crm", "price-list", businessId],
    queryFn: async () => {
      const [p, m, s, k] = await Promise.all([
        supabase.from("products").select("id, name, description, unit, price, tax_rate").eq("business_id", businessId).eq("active", true).limit(1000),
        supabase.from("catalog_items").select("name, description, price").eq("business_id", businessId).limit(500),
        supabase.from("booking_settings").select("services").eq("business_id", businessId).maybeSingle(),
        supabase.from("studio_packages").select("name, deliverables, price").eq("business_id", businessId).eq("is_active", true).limit(500),
      ]);
      const firstErr = p.error ?? m.error ?? s.error ?? k.error;
      if (firstErr) throw firstErr;
      const svc = ((s.data?.services ?? []) as { name?: string; price?: number }[]).filter((x) => x.name && Number(x.price) > 0);
      return buildPriceList([
        (p.data ?? []).map((x): PriceItem => ({ name: x.name, description: x.description ?? "", price: Number(x.price), unit: x.unit ?? "", tax: x.tax_rate == null ? null : Number(x.tax_rate), productId: x.id, source: "product" })),
        (m.data ?? []).map((x): PriceItem => ({ name: x.name, description: x.description ?? "", price: Number(x.price), unit: "", tax: null, productId: null, source: "menu" })),
        svc.map((x): PriceItem => ({ name: String(x.name), description: "", price: Number(x.price), unit: "", tax: null, productId: null, source: "service" })),
        (k.data ?? []).map((x): PriceItem => ({ name: x.name, description: x.deliverables ?? "", price: Number(x.price), unit: "package", tax: null, productId: null, source: "package" })),
      ]);
    },
  });
  const setName = (i: number, name: string) => {
    const hit = findPrice(priceList, name);
    const r = rows[i];
    if (hit && r) {
      const switchedProduct = r.product_id !== hit.productId || r.name.trim().toLowerCase() !== hit.name.trim().toLowerCase();
      set(i, {
        name,
        price: switchedProduct || !r.price ? String(hit.price) : r.price,
        description: switchedProduct || !r.description ? hit.description : r.description,
        unit: switchedProduct || !r.unit ? hit.unit : r.unit,
        tax: hit.tax == null ? r.tax : String(hit.tax),
        product_id: hit.productId,
      });
    } else set(i, { name, product_id: null });
  };
  const [events, setEvents] = useState<{ event: string; actor: string; created_at: string }[] | null>(null);
  async function loadEvents() {
    if (!quote || anyBusy) return;
    setActionBusy("events");
    try {
      const { data, error } = await supabase
        .from("quote_events")
        .select("event, actor, created_at")
        .eq("business_id", businessId)
        .eq("quotation_id", quote.id)
        .order("created_at");
      if (error) { toast.error(error.message); return; }
      setEvents(data ?? []);
    } finally {
      setActionBusy(null);
    }
  }
  async function share() {
    if (!quote?.share_token || anyBusy) return;
    setActionBusy("share");
    try {
      const wasDraft = quote.status === "draft";
      if (wasDraft) {
        const { error } = await supabase
          .from("quotations")
          .update({ status: "sent" })
          .eq("id", quote.id)
          .eq("business_id", businessId);
        if (error) { toast.error(error.message); return; }
        onSaved();
      }
      const url = quoteShareUrl(invitationOrigin(), quote.share_token);
      try {
        await navigator.clipboard.writeText(url);
        toast.success(
          wasDraft
            ? "Customer link copied. The quote is marked as sent."
            : "Customer link copied.",
        );
      } catch {
        toast.message(url);
      }
    } finally {
      setActionBusy(null);
    }
  }
  async function convert() {
    if (!quote || anyBusy) return;
    setActionBusy("convert");
    try {
      const { data, error } = await supabase.rpc("convert_quote_to_invoice", { _quote: quote.id });
      if (error) { toast.error(error.message); return; }
      toast.success("Invoice created from this quote");
      onSaved();
      window.open(`/invoice/${data}`, "_blank", "noopener,noreferrer");
    } finally {
      setActionBusy(null);
    }
  }

  async function save(e: FormEvent, copy = false) {
    e.preventDefault();
    if (anyBusy) return;
    if (!items.length) { toast.error("Add at least one item with a name"); return; }
    if (items.some((i) => i.qty <= 0)) { toast.error("Quantities must be more than 0"); return; }
    if (t.discountTooHigh) { toast.error("Discount cannot be more than the subtotal"); return; }
    const values = {
      title: f.title.trim(), customer_id: f.customer === NONE ? null : f.customer, lead_id: f.lead === NONE ? null : f.lead, items,
      discount: f.discountType === "amount" ? Number(f.discount) || 0 : 0, discount_type: f.discountType, discount_value: Number(f.discount) || 0, status: copy ? "draft" : f.status, valid_until: f.valid_until || null, notes: f.notes.trim(), terms: f.terms.trim(), currency,
    };
    setBusy(true);
    try {
      const res = quote && !copy
        ? await supabase.from("quotations").update(values).eq("id", quote.id).eq("business_id", businessId)
        : await supabase.from("quotations").insert({ ...values, business_id: businessId });
      if (res.error) { toast.error(res.error.message); return; }
      toast.success(copy ? "Copy created as a new draft" : quote ? "Saved" : "Quotation created");
      onSaved();
      onClose();
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    if (!quote || anyBusy || !confirm(`Delete ${quote.number}?`)) return;
    setActionBusy("remove");
    try {
      const { error } = await supabase
        .from("quotations")
        .delete()
        .eq("id", quote.id)
        .eq("business_id", businessId);
      if (error) toast.error(error.message); else { onSaved(); onClose(); }
    } finally {
      setActionBusy(null);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader><DialogTitle>{quote ? `Quotation ${quote.number}` : "New quotation"}</DialogTitle><DialogDescription>Totals shown here are a preview; the saved amounts are calculated by the server.</DialogDescription></DialogHeader>
        <form id="quote-form" onSubmit={(e) => save(e)} className="grid min-w-0 grid-cols-1 gap-3">
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="grid min-w-0 gap-1.5 sm:col-span-3"><Label htmlFor="qt-title">Title</Label><Input id="qt-title" maxLength={160} placeholder="e.g. Bridal makeup package" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></div>
            <SimpleSelect id="qt-cust" label="Customer" value={f.customer} onChange={(v) => setF({ ...f, customer: v })} options={[{ value: NONE, label: "None" }, ...customers.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` }))]} />
            <SimpleSelect id="qt-lead" label="Or open lead" value={f.lead} onChange={(v) => setF({ ...f, lead: v })} options={[{ value: NONE, label: "None" }, ...leads.map((l) => ({ value: l.id, label: l.name }))]} />
            <SimpleSelect id="qt-st" label="Status" value={f.status} onChange={(v) => setF({ ...f, status: v })} options={QUOTE_STATUSES} />
            {f.customer !== NONE && f.lead !== NONE && (
              <p className="text-xs text-muted-foreground sm:col-span-3">
                Optional: link both only when this customer converted from that lead.
              </p>
            )}
          </div>
          <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-border">
            <table className="w-full min-w-[640px] text-sm tabular-nums">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="p-2">Item</th><th className="p-2">Description</th><th className="w-20 p-2">Qty</th><th className="w-20 p-2">Unit</th><th className="w-28 p-2">Price</th><th className="w-20 p-2">Tax %</th><th className="w-28 p-2 text-right">Amount</th><th className="w-10" /></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t border-border">
                    <td className="p-1"><Input aria-label={`Item ${i + 1} name`} maxLength={160} list="qt-price-list" value={r.name} onChange={(e) => setName(i, e.target.value)} /></td>
                    <td className="p-1"><Input aria-label={`Item ${i + 1} description`} maxLength={300} value={r.description} onChange={(e) => set(i, { description: e.target.value })} /></td>
                    <td className="p-1"><Input aria-label={`Item ${i + 1} quantity`} inputMode="decimal" value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} /></td>
                    <td className="p-1"><Input aria-label={`Item ${i + 1} unit`} maxLength={20} placeholder="pcs" value={r.unit} onChange={(e) => set(i, { unit: e.target.value })} /></td>
                    <td className="p-1"><Input aria-label={`Item ${i + 1} price`} inputMode="decimal" value={r.price} onChange={(e) => set(i, { price: e.target.value })} /></td>
                    <td className="p-1"><Input aria-label={`Item ${i + 1} tax`} inputMode="decimal" value={r.tax} onChange={(e) => set(i, { tax: e.target.value })} /></td>
                    <td className="p-2 text-right">{formatMoney(Math.round((Number(r.qty) || 0) * (Number(r.price) || 0) * 100) / 100, currency)}</td>
                    <td className="p-1"><Button type="button" size="icon" variant="ghost" aria-label={`Remove item ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}><X /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <datalist id="qt-price-list">{priceList.map((p) => <option key={p.name} value={p.name}>{formatMoney(p.price, currency)}{p.unit ? ` / ${p.unit}` : ""}</option>)}</datalist>
          {priceListError && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/45 bg-warning-container/60 px-3 py-2 text-xs text-foreground"
            >
              <span>
                Couldn&apos;t load saved price list: {priceListError instanceof Error ? priceListError.message : "Database error"}. You can still enter items manually.
              </span>
              <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void refetchPriceList()}>
                Retry
              </Button>
            </div>
          )}
          {priceList.length > 0 && <p className="text-xs text-muted-foreground">Start typing an item name to use a price from your products, menu, services or packages ({priceList.length} items).</p>}
          <Button type="button" size="sm" variant="glass" className="justify-self-start" disabled={rows.length >= 100} onClick={() => setRows([...rows, { ...blankRow }])}><Plus /> Add item</Button>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-3">
              <div className="grid grid-cols-[1fr_8rem] gap-2"><div className="grid gap-1.5"><Label htmlFor="qt-disc">Discount</Label><Input id="qt-disc" inputMode="decimal" value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} /></div>
                <SimpleSelect id="qt-dtype" label="Type" value={f.discountType} onChange={(v) => setF({ ...f, discountType: v as "amount" | "percent" })} options={[{ value: "amount", label: "Amount" }, { value: "percent", label: "Percent %" }]} /></div>
              <div className="grid gap-1.5"><Label htmlFor="qt-valid">Valid until</Label><Input id="qt-valid" type="date" value={f.valid_until} onChange={(e) => setF({ ...f, valid_until: e.target.value })} /></div>
            </div>
            <dl className="grid grid-cols-2 gap-1 self-end rounded-xl bg-secondary/40 p-3 text-sm">
              <dt>Subtotal</dt><dd className="text-right">{formatMoney(t.subtotal, currency)}</dd>
              <dt>Discount</dt><dd className={t.discountTooHigh ? "text-right text-destructive" : "text-right"}>− {formatMoney(t.discount, currency)}</dd>
              <dt>Tax</dt><dd className="text-right">{formatMoney(t.tax, currency)}</dd>
              <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{formatMoney(t.total, currency)}</dd>
            </dl>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5"><Label htmlFor="qt-notes">Notes for the customer</Label><Textarea id="qt-notes" rows={3} maxLength={2000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
            <div className="grid gap-1.5"><Label htmlFor="qt-terms">Terms</Label><Textarea id="qt-terms" rows={3} maxLength={2000} value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} /></div>
          </div>
          {events && (
            <div className="rounded-xl border border-border p-3 text-sm">
              <p className="mb-1 font-semibold">History</p>
              {events.length ? <ul className="grid gap-1">{events.map((e, i) => <li key={i} className="flex justify-between gap-2"><span>{e.event.replace("status.", "Status → ")}{e.actor.startsWith("customer") ? ` (${e.actor})` : ""}</span><span className="text-muted-foreground">{new Date(e.created_at).toLocaleString()}</span></li>)}</ul> : <p className="text-muted-foreground">No history yet.</p>}
              {quote?.decided_comment && <p className="mt-2 text-muted-foreground">Customer comment: {quote.decided_comment}</p>}
            </div>
          )}
        </form>
        <DialogFooter className="flex-wrap gap-2">
          {quote && canDelete && <Button variant="ghost" className="mr-auto text-destructive" disabled={anyBusy} onClick={() => void remove()}>{actionBusy === "remove" ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete</Button>}
          {quote && <Button variant="ghost" disabled={anyBusy} onClick={(e) => void save(e as unknown as FormEvent, true)}><Copy /> Duplicate</Button>}
          {quote && <Button type="button" variant="ghost" disabled={anyBusy} onClick={() => void loadEvents()}>{actionBusy === "events" && <Loader2 className="animate-spin" />} History</Button>}
          {quote && ["draft", "sent"].includes(quote.status) && <Button type="button" variant="glass" disabled={anyBusy} onClick={() => void share()}>{actionBusy === "share" ? <Loader2 className="animate-spin" /> : <Link2 />} Copy customer link</Button>}
          {quote && canConvertToInvoice({ status: quote.status, invoice_id: quote.invoice_id }) && <Button type="button" variant="glass" disabled={anyBusy} onClick={() => void convert()}>{actionBusy === "convert" ? <Loader2 className="animate-spin" /> : <FileText />} Convert to invoice</Button>}
          {quote?.invoice_id && <Button asChild variant="ghost"><a href={`/invoice/${quote.invoice_id}`} target="_blank" rel="noreferrer"><FileText /> Invoice</a></Button>}
          {quote && <Button asChild variant="glass"><Link to="/quote/$quoteId" params={{ quoteId: quote.id }} target="_blank"><Printer /> Print / PDF</Link></Button>}
          <Button type="submit" form="quote-form" variant="hero" disabled={anyBusy}>{busy && <Loader2 className="animate-spin" />} Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
