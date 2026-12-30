import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Calendar, Copy, Download, FileText, Layers, Link2, Loader2, Lock, Plus, Printer, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmActionDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { chunkIds } from "@/lib/chunk";
import { supabase } from "@/integrations/supabase/client";
import { isDeletedLead } from "@/lib/crm-lead-assistant";
import { listCrmLeadsBoard } from "@/lib/crm-leads.functions";
import { readAllPages } from "@/lib/complete-read";
import type { Json, Tables } from "@/integrations/supabase/types";
import { can, type PermissionSet } from "@/lib/people-rules";
import { formatMoney, localDateYmd, parseStrictDecimal, quoteTotals, roundMoney, type QuoteItem } from "@/lib/crm-rules";
import { invoicePaymentStatus } from "@/lib/ops-rules";
import { crmAccess, useCrmRefs } from "./useCrmRefs";
import { calcQuoteDiscount, canConvertToInvoice, findPrice, quoteShareUrl, type PriceItem } from "@/lib/quote-rules";
import { MultiSessionQuoteBuilder } from "./MultiSessionQuoteBuilder";
import { PriceListPicker, useBusinessPriceList } from "./PriceListPicker";
import { CopyOrderReviewLinkButton } from "@/components/ops/OrderReviewLinkButton";
import {
  buildProjectScheduleFromQuote,
  createDraftDaysFromBlueprint,
  draftDaysFromSavedItems,
  flattenDraftDaysToSavedItems,
  groupQuoteItemsBySession,
  isMultiSessionQuote,
  validateMultiSessionDays,
  type CategoryTeamAssignment,
  type MultiSessionDraftDay,
  type MultiSessionQuoteItem,
} from "@/lib/multi-session-quote";
import { formatCategoryTeamNames } from "@/lib/calendar-tasks-rules";
import { syncQuoteToProjectSchedule } from "@/lib/customisation-engine.functions";
import { useBusinessCategoryMeta } from "@/components/ops/common";
import { getCategorySpecialisation } from "@/lib/business-category-specialisation";
import { emitLiveSync } from "@/lib/live-sync";
import { invitationOrigin } from "@/lib/public-origin";

type Quote = Tables<"quotations">;
type LinkedLead = { id: string; name: string; status: string };
type LinkedInvoice = { id: string; total: number; amount_paid: number; balance: number; status: string };
const NONE = "__none__";
const MAX_QTY = 100_000;
const MAX_PRICE = 1e10;

export const QUOTE_STATUSES = [
  { value: "draft", label: "Draft" },
  { value: "sent", label: "Sent" },
  { value: "accepted", label: "Accepted" },
  { value: "rejected", label: "Rejected" },
  { value: "expired", label: "Expired" },
];

const STATUS_LABEL_MAP = new Map(QUOTE_STATUSES.map((s) => [s.value, s.label]));

const EVENT_LABELS: Record<string, string> = {
  created: "Quotation created",
  updated: "Quotation updated",
  duplicated: "Duplicated",
  shared: "Customer link shared",
  viewed: "Viewed by customer",
  converted: "Converted to invoice",
};

function formatCurrencyTotals(entries: { currency: string; amount: number }[], fallbackCurrency: string): string {
  const byCur = new Map<string, number>();
  for (const e of entries) {
    const cur = (e.currency || fallbackCurrency).toUpperCase();
    byCur.set(cur, roundMoney((byCur.get(cur) ?? 0) + e.amount));
  }
  if (byCur.size === 0) return formatMoney(0, fallbackCurrency);
  return [...byCur.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([cur, amt]) => formatMoney(amt, cur))
    .join(" · ");
}

function defaultValidUntil(timeZone?: string): string {
  return localDateYmd(new Date(Date.now() + 15 * 86_400_000), timeZone);
}

function humanEventLabel(event: string): string {
  if (event.startsWith("status.")) {
    const st = event.slice("status.".length);
    return `Status → ${STATUS_LABEL_MAP.get(st) ?? st}`;
  }
  return EVENT_LABELS[event] ?? event.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function formatQuoteDateRange(startDate: string | null, dueDate: string | null): string | null {
  if (!startDate) return null;
  return dueDate && dueDate !== startDate ? `${startDate} → ${dueDate}` : startDate;
}

function QuoteCategoryTeamBadges({
  categoryTeams,
  teamMap,
  className = "flex flex-wrap gap-1",
}: {
  categoryTeams: readonly CategoryTeamAssignment[];
  teamMap: ReadonlyMap<string, string>;
  className?: string;
}) {
  if (categoryTeams.length === 0) return null;
  return (
    <div className={className}>
      {categoryTeams.map((ct) => {
        const names = formatCategoryTeamNames(ct, teamMap);
        return (
          <Badge key={ct.category} variant="secondary" className="text-[10px]">
            {ct.category}: {names.length > 0 ? names.join(", ") : "Open"}
          </Badge>
        );
      })}
    </div>
  );
}

export function QuotationsTab({ businessId, perms }: { businessId: string; perms: PermissionSet }) {
  const qc = useQueryClient();
  const acc = crmAccess(perms);
  const canEdit = acc.manage || acc.own;
  const canConvert = can(perms, "finance.manage");
  const canViewInvoices = can(perms, "finance.view") || canConvert;
  const refs = useCrmRefs(businessId);
  const boardFn = useServerFn(listCrmLeadsBoard);
  const key = ["quotations", businessId];
  const { data, error, isLoading, refetch } = useQuery({
    queryKey: [...key, canEdit],
    queryFn: async () => {
      if (canEdit) {
        const { error: expErr } = await supabase.rpc("expire_quotations", { _business_id: businessId });
        if (expErr && acc.manage) throw expErr;
      }
      const [quotes, customers, boardRes] = await Promise.all([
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
        ).catch((err) => {
          if (!acc.seeAll && !acc.own) return [] as { id: string; name: string; code: string }[];
          throw err;
        }),
        boardFn({ data: { businessId } }).catch(() => null),
      ]);

      let leads: LinkedLead[] = [];
      if (boardRes) {
        const activeRows = boardRes.leads.filter((l) => !isDeletedLead(l));
        const openLeads = activeRows
          .filter((l) => !["won", "lost"].includes(l.status))
          .map(({ id, name, status }) => ({ id, name, status }));
        const openLeadIds = new Set(openLeads.map((l) => l.id));
        const quoteLeadIds = new Set(quotes.map((x) => x.lead_id).filter((id): id is string => !!id));
        const closedFromBoard = boardRes.leads
          .filter((l) => !openLeadIds.has(l.id) && quoteLeadIds.has(l.id))
          .map(({ id, name, status }) => ({ id, name, status }));
        leads = [...openLeads, ...closedFromBoard];
      } else {
        const openLeads = await readAllPages<LinkedLead & { custom?: Json }>((from, to) =>
          supabase
            .from("leads")
            .select("id, name, status, custom")
            .eq("business_id", businessId)
            .not("status", "in", "(won,lost)")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        )
          .then((rows) => rows.filter((l) => !isDeletedLead(l)).map(({ id, name, status }) => ({ id, name, status })))
          .catch(() => [] as LinkedLead[]);
        const openLeadIds = new Set(openLeads.map((l) => l.id));
        const missingLeadIds = [...new Set(quotes.map((x) => x.lead_id).filter((id): id is string => !!id && !openLeadIds.has(id)))];
        const leadChunks = chunkIds(missingLeadIds, 40);
        const closedLeadResults = await Promise.all(
          leadChunks.map((ids) =>
            supabase
              .from("leads")
              .select("id, name, status")
              .eq("business_id", businessId)
              .in("id", ids),
          ),
        );
        const closedLeads = closedLeadResults.flatMap((r) => (r.error ? [] : ((r.data ?? []) as LinkedLead[])));
        leads = [...openLeads, ...closedLeads];
      }

      const invIds = [...new Set(quotes.map((x) => x.invoice_id).filter((x): x is string => !!x))];
      const invChunks = chunkIds(invIds, 40);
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
      if (invErr && canViewInvoices) throw invErr;
      const invoices = invErr ? [] : invResults.flatMap((r) => (r.data ?? []) as LinkedInvoice[]);
      return { quotes, customers, leads, invoices };
    },
  });
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [openId, setOpenId] = useState<string | "new" | null>(null);
  useEffect(() => {
    setQ("");
    setStatus("all");
    setOpenId(null);
  }, [businessId]);

  const currency = refs.data?.currency ?? "INR";
  const timezone = refs.data?.timezone;
  const team = useMemo(() => refs.data?.team ?? [], [refs.data?.team]);
  const teamMap = useMemo(() => new Map(team.map((t) => [t.id, t.full_name])), [team]);
  const quotes = data?.quotes ?? [];
  const customerMap = useMemo(() => new Map((data?.customers ?? []).map((c) => [c.id, c])), [data?.customers]);
  const leadMap = useMemo(() => new Map((data?.leads ?? []).map((l) => [l.id, l])), [data?.leads]);
  const invoiceMap = useMemo(() => new Map((data?.invoices ?? []).map((i) => [i.id, i])), [data?.invoices]);
  const quoteMap = useMemo(() => new Map(quotes.map((x) => [x.id, x])), [quotes]);

  const who = (x: Quote) => (x.customer_id ? customerMap.get(x.customer_id)?.name : x.lead_id ? leadMap.get(x.lead_id)?.name : "") ?? "";
  const rows = useMemo(
    () =>
      quotes.filter(
        (x) =>
          (status === "all" || x.status === status) &&
          (!q.trim() || `${x.number} ${x.title} ${who(x)}`.toLowerCase().includes(q.trim().toLowerCase())),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quotes, q, status, customerMap, leadMap],
  );
  const openQuote = openId && openId !== "new" ? quoteMap.get(openId) ?? null : null;

  if (error || refs.error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load quotations."}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !data || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;

  const sumByStatus = (s: string) =>
    formatCurrencyTotals(
      quotes.filter((x) => x.status === s).map((x) => ({ currency: x.currency || currency, amount: Number(x.total) })),
      currency,
    );
  const acceptedCount = quotes.filter((x) => x.status === "accepted").length;
  const decidedCount = acceptedCount + quotes.filter((x) => x.status === "rejected").length;
  const acceptanceRate = decidedCount ? Math.round((acceptedCount / decidedCount) * 100) : 0;

  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Quotations" value={quotes.length} />
        <Stat label="Waiting (sent)" value={sumByStatus("sent")} />
        <Stat label="Accepted" value={sumByStatus("accepted")} />
        <Stat label="Acceptance rate" value={`${acceptanceRate}%`} />
      </div>
      <SectionCard
        title="Quotations"
        description="Numbered automatically. Totals are always calculated by the server; tax is charged after any discount."
        actions={<>
          <Button
            type="button"
            size="sm"
            variant="glass"
            disabled={!rows.length}
            onClick={() =>
              downloadCsv(
                `quotations_${businessId}.csv`,
                ["Number", "Date", "For", "Title", "Currency", "Subtotal", "Discount", "Tax", "Total", "Status", "Valid until", "Invoice ID"],
                rows.map((x) => [
                  x.number,
                  localDateYmd(new Date(x.created_at), timezone),
                  who(x),
                  x.title,
                  x.currency || currency,
                  x.subtotal,
                  x.discount,
                  x.tax_total,
                  x.total,
                  x.status,
                  x.valid_until ?? "",
                  x.invoice_id ?? "",
                ]),
              )
            }
          >
            <Download className="size-4" /> CSV
          </Button>
          {canEdit && <Button type="button" size="sm" variant="hero" onClick={() => setOpenId("new")}><Plus /> New quotation</Button>}
        </>}
      >
        <div className="mb-4 grid gap-2 md:grid-cols-[1fr_180px]">
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Search number, title, customer" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search quotations" /></div>
          <SimpleSelect id="qt-status" value={status} onChange={setStatus} options={[{ value: "all", label: "Any status" }, ...QUOTE_STATUSES]} />
        </div>
        {rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">{quotes.length ? "No quotations match." : "No quotations yet."}</p> : (
          <ul className="divide-y divide-border rounded-xl border border-border">
            {rows.map((x) => {
              const inv = x.invoice_id ? invoiceMap.get(x.invoice_id) : undefined;
              let invBadge: { variant: "default" | "outline" | "secondary"; label: string } | null = null;
              if (inv) {
                const invTotal = Number(inv.total);
                const invPaid = Number(inv.amount_paid);
                if (inv.status === "void") invBadge = { variant: "secondary", label: "Invoice void" };
                else if (inv.status === "draft") invBadge = { variant: "outline", label: "Invoice draft" };
                else if (invTotal === 0) invBadge = { variant: "default", label: inv.status === "paid" ? "Paid" : `Invoiced · ${formatMoney(0, x.currency)}` };
                else {
                  const payState = invoicePaymentStatus(inv.status, invTotal, invPaid);
                  if (payState === "paid") invBadge = { variant: "default", label: "Paid" };
                  else if (payState === "partially_paid") invBadge = { variant: "outline", label: `Part paid ${formatMoney(invPaid, x.currency)}` };
                  else invBadge = { variant: "outline", label: "Invoiced · unpaid" };
                }
              }
              const summary = groupQuoteItemsBySession(x.items);
              const schedule = summary.isMultiSession ? buildProjectScheduleFromQuote(x.items) : null;
              const dateRangeLabel = schedule
                ? formatQuoteDateRange(schedule.startDate, schedule.dueDate)
                : null;
              return (
                <li key={x.id} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpenId(x.id)}>
                    <p className="break-words font-medium"><span className="font-mono">{x.number}</span> · {who(x) || "No customer"}{x.title ? ` · ${x.title}` : ""}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(x.created_at).toLocaleDateString()}
                      {x.valid_until ? ` · valid until ${x.valid_until}` : ""}
                      {summary.isMultiSession
                        ? ` · ${dateRangeLabel ? `${dateRangeLabel} · ` : ""}${summary.totalDays} day(s), ${summary.totalSessions} session(s)`
                        : ""}
                    </p>
                    {schedule && (
                      <QuoteCategoryTeamBadges
                        categoryTeams={schedule.projectCategoryTeams}
                        teamMap={teamMap}
                        className="mt-1.5 flex flex-wrap gap-1"
                      />
                    )}
                  </button>
                  <span className="font-medium">{formatMoney(Number(x.total), x.currency)}</span>
                  {summary.isMultiSession && (
                    <Badge variant="outline">
                      {dateRangeLabel ? `${dateRangeLabel} · ` : ""}
                      {summary.totalDays}d / {summary.totalSessions}s
                    </Badge>
                  )}
                  {invBadge && <Badge variant={invBadge.variant}>{invBadge.label}</Badge>}
                  <Badge variant={x.status === "accepted" ? "default" : "secondary"}>{STATUS_LABEL_MAP.get(x.status) ?? x.status}</Badge>
                  {["sent", "accepted"].includes(x.status) && (
                    <CopyOrderReviewLinkButton
                      businessId={businessId}
                      orderId={x.id}
                      source="quotations"
                      orderLabel={x.number}
                      className="h-8"
                    />
                  )}
                  <Button asChild size="icon" variant="ghost" aria-label={`Print ${x.number}`}><Link to="/quote/$quoteId" params={{ quoteId: x.id }} target="_blank"><Printer /></Link></Button>
                </li>
              );
            })}
          </ul>
        )}
      </SectionCard>
      {openId && (openId === "new" || openQuote) && (
        <QuoteEditor
          key={openId === "new" ? "new" : openQuote!.id}
          businessId={businessId}
          quote={openId === "new" ? null : openQuote}
          customers={data.customers}
          leads={data.leads}
          team={team}
          currency={currency}
          timezone={refs.data.timezone}
          readOnly={!canEdit}
          canDelete={acc.manage}
          canConvert={canConvert}
          onClose={() => setOpenId(null)}
          onSaved={() => {
            void qc.invalidateQueries({ queryKey: key });
            void qc.invalidateQueries({ queryKey: ["quotations", businessId] });
            void qc.invalidateQueries({ queryKey: ["invoices", businessId] });
            void qc.invalidateQueries({ queryKey: ["finance-dash", businessId] });
            void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
            void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
            void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
            void qc.invalidateQueries({ queryKey: ["uni-projects", businessId] });
            void qc.invalidateQueries({ queryKey: ["uni-timeline", businessId] });
            void qc.invalidateQueries({ queryKey: ["staff-projects", businessId] });
            void qc.invalidateQueries({ queryKey: ["staff-assigned-work", businessId] });
            void qc.invalidateQueries({ queryKey: ["shoots-workspace", businessId] });
            void qc.invalidateQueries({ queryKey: ["ops", "shoots", businessId] });
            void qc.invalidateQueries({ queryKey: ["universal-ops", businessId] });
            void qc.invalidateQueries({ queryKey: ["leads", businessId] });
            void qc.invalidateQueries({ queryKey: ["customers", businessId] });
            void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
            void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
            void qc.invalidateQueries({ queryKey: ["work-assigned-leads-count", businessId] });
          }}
        />
      )}
    </div>
  );
}

type Row = { name: string; description: string; qty: string; price: string; tax: string; unit: string; product_id: string | null };
const blankRow: Row = { name: "", description: "", qty: "1", price: "", tax: "18", unit: "", product_id: null };
type SavedItem = MultiSessionQuoteItem;

function QuoteEditor({
  businessId,
  quote,
  customers,
  leads,
  team,
  currency,
  timezone,
  readOnly,
  canDelete,
  canConvert,
  onClose,
  onSaved,
}: {
  businessId: string;
  quote: Quote | null;
  customers: { id: string; name: string; code: string }[];
  leads: LinkedLead[];
  team: { id: string; full_name: string }[];
  currency: string;
  timezone?: string | undefined;
  readOnly: boolean;
  canDelete: boolean;
  canConvert: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const syncScheduleFn = useServerFn(syncQuoteToProjectSchedule);
  const docCurrency = quote?.currency || currency;
  const catMeta = useBusinessCategoryMeta(businessId);
  const spec = useMemo(
    () => getCategorySpecialisation(catMeta.businessType || null, catMeta.industryCategory),
    [catMeta.businessType, catMeta.industryCategory],
  );
  const titleExample =
    spec.multiDayBlueprintPresets[0]?.defaultTitle || `${spec.projectNoun} Proposal`;
  const teamMap = useMemo(() => new Map(team.map((t) => [t.id, t.full_name])), [team]);
  const [createdInvoiceId, setCreatedInvoiceId] = useState<string | null>(null);
  const activeInvoiceId = createdInvoiceId ?? quote?.invoice_id ?? null;
  // Only invoiced quotations are locked to preserve linked accounting/GST invoice totals.
  // Accepted, rejected, or expired quotes remain freely customizable before invoicing.
  const locked = !!quote && !!activeInvoiceId;
  const statusAdvisory =
    !!quote && !locked && ["accepted", "rejected", "expired"].includes(quote.status);
  const inputsDisabled = readOnly || locked;

  const initialIsMulti = isMultiSessionQuote(quote?.items);
  const [builderMode, setBuilderMode] = useState<"standard" | "multi">(
    initialIsMulti ? "multi" : "standard",
  );
  const [rows, setRows] = useState<Row[]>(() => {
    const items = (quote?.items as SavedItem[] | undefined) ?? [];
    return items.length ? items.map((i) => ({ name: i.name, description: i.description ?? "", qty: String(i.qty), price: String(i.price), tax: String(i.tax), unit: i.unit ?? "", product_id: i.product_id ?? null })) : [{ ...blankRow }];
  });
  const [sessionDays, setSessionDays] = useState<MultiSessionDraftDay[]>(() => {
    const items = (quote?.items as SavedItem[] | undefined) ?? [];
    if (isMultiSessionQuote(items)) return draftDaysFromSavedItems(items);
    if (items.length && items.some((x) => x.name?.trim())) return draftDaysFromSavedItems(items);
    return createDraftDaysFromBlueprint("custom_schedule");
  });
  const [f, setF] = useState(() => ({
    title: quote?.title ?? "",
    customer: quote?.customer_id ?? NONE,
    lead: quote?.lead_id ?? NONE,
    assignedStaff: quote?.assigned_staff_id ?? NONE,
    discount: quote ? String(quote.discount_type === "percent" ? quote.discount_value : quote.discount) : "0",
    discountType: (quote?.discount_type ?? "amount") as "amount" | "percent",
    status: quote?.status ?? "draft",
    valid_until: quote?.valid_until ?? defaultValidUntil(timezone),
    notes: quote?.notes ?? "",
    terms: quote?.terms ?? "Prices are valid until the date shown. Taxes as applicable.",
  }));
  const [busy, setBusy] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState<"share" | "convert" | "remove" | "events" | "sync" | null>(null);
  const anyBusy = busy || actionBusy !== null;

  const items: SavedItem[] =
    builderMode === "multi"
      ? flattenDraftDaysToSavedItems(sessionDays, { teamNameById: teamMap })
      : rows
          .filter((r) => r.name.trim())
          .map((r) => ({
            name: r.name.trim(),
            description: r.description.trim(),
            qty: parseStrictDecimal(r.qty) ?? 0,
            price: parseStrictDecimal(r.price) ?? 0,
            tax: parseStrictDecimal(r.tax) ?? 0,
            unit: r.unit.trim(),
            product_id: r.product_id,
          }));
  const sub0 = roundMoney(items.reduce((a, i) => a + roundMoney(i.qty * i.price), 0));
  const discParsed = f.discount.trim() === "" ? 0 : parseStrictDecimal(f.discount);
  const discInfo = calcQuoteDiscount(sub0, f.discountType, discParsed ?? 0);
  const t = quoteTotals(items, discInfo.amount);
  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  function switchBuilderMode(nextMode: "standard" | "multi") {
    if (nextMode === builderMode) return;
    if (nextMode === "multi") {
      const currentSaved: SavedItem[] = rows
        .filter((r) => r.name.trim())
        .map((r) => ({
          name: r.name.trim(),
          description: r.description.trim(),
          qty: parseStrictDecimal(r.qty) ?? 1,
          price: parseStrictDecimal(r.price) ?? 0,
          tax: parseStrictDecimal(r.tax) ?? 18,
          unit: r.unit.trim(),
          product_id: r.product_id,
        }));
      if (currentSaved.length > 0) setSessionDays(draftDaysFromSavedItems(currentSaved));
    } else {
      const flat = flattenDraftDaysToSavedItems(sessionDays, { teamNameById: teamMap });
      setRows(
        flat.length
          ? flat.map((i) => ({
              name: i.name,
              description: i.description ?? "",
              qty: String(i.qty),
              price: String(i.price),
              tax: String(i.tax),
              unit: i.unit ?? "",
              product_id: i.product_id ?? null,
            }))
          : [{ ...blankRow }],
      );
    }
    setBuilderMode(nextMode);
  }

  // The business's own prices (products, menu, booking services, setup services, packages) so they aren't typed again. No invented prices.
  const {
    data: priceList = [],
    error: priceListError,
    refetch: refetchPriceList,
  } = useBusinessPriceList(businessId, !inputsDisabled);

  const applyCatalogItemToRow = (i: number, hit: PriceItem, typedName?: string) => {
    const r = rows[i];
    if (!r) return;
    const nextName = typedName ?? hit.name;
    const switchedProduct =
      r.product_id !== hit.productId || r.name.trim().toLowerCase() !== hit.name.trim().toLowerCase();
    set(i, {
      name: nextName,
      price: hit.price > 0 || switchedProduct || !r.price ? String(hit.price) : r.price,
      description: switchedProduct || !r.description ? hit.description : r.description,
      unit: switchedProduct || !r.unit ? hit.unit : r.unit,
      tax: switchedProduct ? (hit.tax == null ? r.tax || "0" : String(hit.tax)) : hit.tax == null ? r.tax : String(hit.tax),
      product_id: hit.productId,
    });
  };

  const setName = (i: number, name: string) => {
    const hit = findPrice(priceList, name);
    if (hit) {
      applyCatalogItemToRow(i, hit, name);
    } else set(i, { name, product_id: null });
  };

  const [events, setEvents] = useState<{ id: string; event: string; actor: string; created_at: string }[] | null>(null);
  function formatActor(actor: string): string {
    if (!actor) return "";
    if (actor.startsWith("customer")) return actor;
    return teamMap.get(actor) ?? (actor === "system" ? "System" : actor);
  }
  async function loadEvents() {
    if (!quote || anyBusy) return;
    setActionBusy("events");
    try {
      const { data, error } = await supabase
        .from("quote_events")
        .select("id, event, actor, created_at")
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
    if (!quote?.share_token || readOnly || anyBusy) return;
    const today = localDateYmd(new Date(), timezone);
    const effectiveValidUntil = f.valid_until || quote.valid_until;
    if (quote.status === "draft" && effectiveValidUntil && effectiveValidUntil < today) {
      toast.error("This draft has passed its valid-until date. Extend the date and save before sharing.");
      return;
    }
    setActionBusy("share");
    try {
      const wasDraft = quote.status === "draft";
      if (wasDraft) {
        const { data: updated, error } = await supabase
          .from("quotations")
          .update({ status: "sent" })
          .eq("id", quote.id)
          .eq("business_id", businessId)
          .select("id");
        if (error) { toast.error(error.message); return; }
        if (!updated?.length) {
          toast.error("This quotation was removed or you no longer have access.");
          onSaved();
          onClose();
          return;
        }
        setF((prev) => ({ ...prev, status: "sent" }));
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
    if (!quote || !canConvert || anyBusy) return;
    setActionBusy("convert");
    try {
      const { data: invId, error } = await supabase.rpc("convert_quote_to_invoice", { _quote: quote.id });
      if (error) { toast.error(error.message); return; }
      const id = String(invId);
      setCreatedInvoiceId(id);
      onSaved();
      toast.success("Invoice created from this quote", {
        action: {
          label: "Open invoice",
          onClick: () => {
            void navigate({ to: "/invoice/$invoiceId", params: { invoiceId: id } });
          },
        },
      });
    } finally {
      setActionBusy(null);
    }
  }

  function validateRows(): SavedItem[] | null {
    if (builderMode === "multi") {
      const err = validateMultiSessionDays(sessionDays);
      if (err) {
        toast.error(err);
        return null;
      }
      return flattenDraftDaysToSavedItems(sessionDays, { teamNameById: teamMap });
    }
    const out: SavedItem[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!;
      const name = r.name.trim();
      if (!name) continue;
      const qty = parseStrictDecimal(r.qty);
      if (qty === null || qty <= 0 || qty > MAX_QTY) {
        toast.error(`Item ${i + 1}: enter a valid quantity between 0 and ${MAX_QTY.toLocaleString()}`);
        return null;
      }
      const price = parseStrictDecimal(r.price);
      if (price === null || price < 0 || price >= MAX_PRICE) {
        toast.error(`Item ${i + 1}: enter a valid non-negative price below 10 billion`);
        return null;
      }
      const tax = r.tax.trim() === "" ? 0 : parseStrictDecimal(r.tax);
      if (tax === null || tax < 0 || tax > 100) {
        toast.error(`Item ${i + 1}: tax % must be between 0 and 100`);
        return null;
      }
      out.push({
        name,
        description: r.description.trim(),
        qty,
        price,
        tax,
        unit: r.unit.trim(),
        product_id: r.product_id,
      });
    }
    if (!out.length) {
      toast.error("Add at least one item with a name");
      return null;
    }
    return out;
  }

  async function save(e: FormEvent, copy = false) {
    e.preventDefault();
    if (anyBusy || readOnly || (!copy && locked)) return;
    const validItems = validateRows();
    if (!validItems) return;
    if (discParsed === null || discParsed < 0) {
      toast.error("Enter a valid non-negative discount");
      return;
    }
    if (discInfo.discountPercentTooHigh) {
      toast.error("Percent discount cannot be more than 100%");
      return;
    }
    const sub = roundMoney(validItems.reduce((a, i) => a + roundMoney(i.qty * i.price), 0));
    const checkTotals = quoteTotals(validItems, calcQuoteDiscount(sub, f.discountType, discParsed).amount);
    if (checkTotals.discountTooHigh) {
      toast.error("Discount cannot be more than the subtotal");
      return;
    }
    const values = {
      title: f.title.trim(),
      customer_id: f.customer === NONE ? null : f.customer,
      lead_id: f.lead === NONE ? null : f.lead,
      assigned_staff_id: f.assignedStaff === NONE ? null : f.assignedStaff,
      items: validItems,
      discount: f.discountType === "amount" ? discParsed : 0,
      discount_type: f.discountType,
      discount_value: discParsed,
      status: copy ? "draft" : f.status,
      valid_until: copy ? defaultValidUntil(timezone) : f.valid_until || null,
      notes: f.notes.trim(),
      terms: f.terms.trim(),
      currency: docCurrency,
    };
    setBusy(true);
    try {
      const res = quote && !copy
        ? await supabase.from("quotations").update(values).eq("id", quote.id).eq("business_id", businessId).select("id")
        : await supabase.from("quotations").insert({ ...values, business_id: businessId }).select("id");
      if (res.error) { toast.error(res.error.message); return; }
      if (!res.data?.length) {
        toast.error(quote && !copy ? "This quotation was removed or you no longer have access." : "Couldn't create quotation.");
        onSaved();
        onClose();
        return;
      }
      emitLiveSync({ businessId, domains: ["crm", "calendar", "shoots", "ops", "notifications"] });
      toast.success(copy ? "Copy created as a new draft" : quote ? "Saved" : "Quotation created");
      onSaved();
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function syncToSchedule() {
    if (!quote || readOnly || anyBusy) return;
    if (!isMultiSessionQuote(quote.items) && builderMode !== "multi") {
      toast.error("Switch to Multi-day / Multi-session builder and save before syncing to the calendar.");
      return;
    }
    setActionBusy("sync");
    try {
      const res = await syncScheduleFn({ data: { businessId, quotationId: quote.id } });
      emitLiveSync({ businessId, domains: ["crm", "calendar", "shoots", "ops", "notifications"] });
      void qc.invalidateQueries({ queryKey: ["uni-projects", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-projects", businessId] });
      void qc.invalidateQueries({ queryKey: ["staff-assigned-work", businessId] });
      void qc.invalidateQueries({ queryKey: ["shoots-workspace", businessId] });
      void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
      void qc.invalidateQueries({ queryKey: ["quotations", businessId] });
      onSaved();
      if (res.conflictsCount > 0) {
        toast.warning(
          `Synced ${res.dayCount} day(s) & ${res.sessionCount} session(s) to Projects & Calendar — ${res.conflictsCount} staff/resource scheduling overlap(s) detected.`,
        );
      } else {
        toast.success(
          `Synced ${res.dayCount} day(s) & ${res.sessionCount} session(s) to Projects & Role Calendar.`,
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not sync quotation to schedule.");
    } finally {
      setActionBusy(null);
    }
  }

  async function confirmRemove() {
    if (!quote || !canDelete || anyBusy) return;
    setActionBusy("remove");
    try {
      const { data: deleted, error } = await supabase
        .from("quotations")
        .delete()
        .eq("id", quote.id)
        .eq("business_id", businessId)
        .select("id");
      if (error) {
        toast.error(error.message);
        return;
      }
      if (!deleted?.length) {
        toast.error("This quotation was already deleted or you no longer have access.");
      } else {
        toast.success(`Deleted ${quote.number}`);
      }
      setConfirmDeleteOpen(false);
      onSaved();
      onClose();
    } finally {
      setActionBusy(null);
    }
  }

  const fieldDisabled = inputsDisabled || anyBusy;

  return (
    <>
      <Dialog open onOpenChange={(o) => { if (!o && !anyBusy) onClose(); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl">
          <DialogHeader>
            <DialogTitle className="break-words">{quote ? `Quotation ${quote.number}` : "New quotation"}</DialogTitle>
            <DialogDescription>Totals shown here are a preview; the saved amounts are calculated by the server. Currency: {docCurrency}.</DialogDescription>
          </DialogHeader>
          {readOnly && (
            <div role="note" className="flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
              <Lock className="size-3.5 shrink-0" />
              <span>View-only access. You can review details, print, or view history.</span>
            </div>
          )}
          {!readOnly && locked && (
            <div role="note" className="flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
              <Lock className="size-3.5 shrink-0" />
              <span>
                This quotation is linked to an invoice and stays read-only for billing integrity. Use <strong>Duplicate</strong> to create a new draft revision.
              </span>
            </div>
          )}
          {!readOnly && statusAdvisory && (
            <div role="note" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground">
              <span>
                Status is <strong>{STATUS_LABEL_MAP.get(quote?.status ?? "") ?? quote?.status}</strong>. Dates, sessions, days, products, services, and status remain editable before converting to an invoice.
              </span>
              {quote?.status !== "draft" && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="min-h-7 px-2 text-xs"
                  onClick={() => setF((prev) => ({ ...prev, status: "draft" }))}
                >
                  Reopen as Draft
                </Button>
              )}
            </div>
          )}
          <form id="quote-form" onSubmit={(e) => void save(e)} className="grid min-w-0 grid-cols-1 gap-3">
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="grid min-w-0 gap-1.5 sm:col-span-4">
                <Label htmlFor="qt-title">Title</Label>
                <Input id="qt-title" maxLength={160} disabled={fieldDisabled} placeholder={`e.g. ${titleExample}`} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
              </div>
              <SimpleSelect id="qt-cust" label="Customer" disabled={fieldDisabled} value={f.customer} onChange={(v) => setF({ ...f, customer: v })} options={[{ value: NONE, label: "None" }, ...customers.map((c) => ({ value: c.id, label: `${c.name} (${c.code})` }))]} />
              <SimpleSelect
                id="qt-lead"
                label="Or lead"
                disabled={fieldDisabled}
                value={f.lead}
                onChange={(v) => setF({ ...f, lead: v })}
                options={[
                  { value: NONE, label: "None" },
                  ...leads.map((l) => ({
                    value: l.id,
                    label: l.status === "won" || l.status === "lost" ? `${l.name} (${l.status})` : l.name,
                  })),
                ]}
              />
              <SimpleSelect id="qt-st" label="Status" disabled={fieldDisabled} value={f.status} onChange={(v) => setF({ ...f, status: v })} options={QUOTE_STATUSES} />
              <SimpleSelect
                id="qt-owner"
                label="Owner / Coordinator"
                disabled={fieldDisabled}
                value={f.assignedStaff}
                onChange={(v) => setF({ ...f, assignedStaff: v })}
                options={[{ value: NONE, label: "Unassigned" }, ...team.map((m) => ({ value: m.id, label: m.full_name }))]}
              />
              {f.customer !== NONE && f.lead !== NONE && (
                <p className="text-xs text-muted-foreground sm:col-span-4">
                  Optional: link both only when this customer converted from that lead.
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-secondary/20 p-2">
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Layers className="size-3.5 text-primary" />
                <span>Builder mode:</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={builderMode === "standard" ? "hero" : "outline"}
                  className="min-h-7 px-2.5 text-xs"
                  onClick={() => switchBuilderMode("standard")}
                >
                  Standard items
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={builderMode === "multi" ? "hero" : "outline"}
                  className="min-h-7 px-2.5 text-xs"
                  onClick={() => switchBuilderMode("multi")}
                >
                  <Calendar className="size-3" /> Multi-day &amp; Multi-session estimator
                </Button>
              </div>
            </div>
            {builderMode === "multi" ? (
              <>
                {(() => {
                  const liveSchedule = buildProjectScheduleFromQuote(items);
                  const liveRange =
                    formatQuoteDateRange(liveSchedule.startDate, liveSchedule.dueDate) ??
                    "Dates not set";
                  return (
                    <div className="space-y-1.5 rounded-xl border border-border bg-secondary/20 px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 font-medium text-foreground">
                          <Calendar className="size-3.5 text-primary" />
                          {liveRange}
                        </span>
                        <span className="text-muted-foreground">
                          · {liveSchedule.days.length} day(s) · {liveSchedule.sessions.length} session(s)
                        </span>
                      </div>
                      <QuoteCategoryTeamBadges
                        categoryTeams={liveSchedule.projectCategoryTeams}
                        teamMap={teamMap}
                      />
                    </div>
                  );
                })()}
                <datalist id="qt-price-list">{priceList.map((p) => <option key={p.name} value={p.name}>{formatMoney(p.price, docCurrency)}{p.unit ? ` / ${p.unit}` : ""}</option>)}</datalist>
                <MultiSessionQuoteBuilder
                  days={sessionDays}
                  onChange={setSessionDays}
                  team={team}
                  priceList={priceList}
                  currency={docCurrency}
                  disabled={fieldDisabled}
                  onApplyDefaultTitle={(tTitle) => setF((prev) => ({ ...prev, title: prev.title.trim() || tTitle }))}
                />
              </>
            ) : (
              <>
                <div className="min-w-0 max-w-full overflow-x-auto overscroll-x-contain rounded-xl border border-border">
                  <table className="w-full min-w-[640px] text-sm tabular-nums">
                    <thead className="text-left text-xs text-muted-foreground"><tr><th className="p-2">Item</th><th className="p-2">Description</th><th className="w-20 p-2">Qty</th><th className="w-20 p-2">Unit</th><th className="w-28 p-2">Price</th><th className="w-20 p-2">Tax %</th><th className="w-28 p-2 text-right">Amount</th><th className="w-10" /></tr></thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={i} className="border-t border-border">
                          <td className="p-1">
                            <div className="flex items-center gap-1">
                              <Input aria-label={`Item ${i + 1} name`} className="min-w-0 flex-1" maxLength={160} disabled={fieldDisabled} list="qt-price-list" placeholder="Product or service name *" value={r.name} onChange={(e) => setName(i, e.target.value)} />
                              {!inputsDisabled && priceList.length > 0 && (
                                <PriceListPicker
                                  items={priceList}
                                  currency={docCurrency}
                                  selectedName={r.name}
                                  buttonLabel=""
                                  onSelect={(hit) => applyCatalogItemToRow(i, hit)}
                                />
                              )}
                            </div>
                          </td>
                          <td className="p-1"><Input aria-label={`Item ${i + 1} description`} maxLength={300} disabled={fieldDisabled} value={r.description} onChange={(e) => set(i, { description: e.target.value })} /></td>
                          <td className="p-1"><Input aria-label={`Item ${i + 1} quantity`} inputMode="decimal" disabled={fieldDisabled} value={r.qty} onChange={(e) => set(i, { qty: e.target.value })} /></td>
                          <td className="p-1"><Input aria-label={`Item ${i + 1} unit`} maxLength={20} disabled={fieldDisabled} placeholder="pcs" value={r.unit} onChange={(e) => set(i, { unit: e.target.value })} /></td>
                          <td className="p-1"><Input aria-label={`Item ${i + 1} price`} inputMode="decimal" disabled={fieldDisabled} value={r.price} onChange={(e) => set(i, { price: e.target.value })} /></td>
                          <td className="p-1"><Input aria-label={`Item ${i + 1} tax`} inputMode="decimal" disabled={fieldDisabled} value={r.tax} onChange={(e) => set(i, { tax: e.target.value })} /></td>
                          <td className="p-2 text-right">{formatMoney(roundMoney((parseStrictDecimal(r.qty) ?? 0) * (parseStrictDecimal(r.price) ?? 0)), docCurrency)}</td>
                          <td className="p-1"><Button type="button" size="icon" variant="ghost" aria-label={`Remove item ${i + 1}`} disabled={fieldDisabled || rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}><X /></Button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!inputsDisabled && (
                  <>
                    <datalist id="qt-price-list">{priceList.map((p) => <option key={p.name} value={p.name}>{formatMoney(p.price, docCurrency)}{p.unit ? ` / ${p.unit}` : ""}</option>)}</datalist>
                    {priceListError && (
                      <div
                        role="alert"
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/45 bg-warning-container/60 px-3 py-2 text-xs text-foreground"
                      >
                        <span>
                          Couldn&apos;t load saved price list: {priceListError instanceof Error ? priceListError.message : "Database error"}. You can still enter items manually.
                        </span>
                        <Button type="button" size="sm" variant="outline" className="min-h-7 text-xs" onClick={() => void refetchPriceList()}>
                          Retry
                        </Button>
                      </div>
                    )}
                    {priceList.length > 0 && <p className="text-xs text-muted-foreground">Type any custom product/service name or click the Catalog icon on a line to pick from your saved items ({priceList.length} loaded).</p>}
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" size="sm" variant="glass" disabled={anyBusy || rows.length >= 100} onClick={() => setRows([...rows, { ...blankRow }])}><Plus /> Add custom product / service</Button>
                      <Button type="button" size="sm" variant="outline" disabled={anyBusy} onClick={() => switchBuilderMode("multi")}><Calendar className="size-3.5" /> Add custom days &amp; sessions</Button>
                    </div>
                  </>
                )}
              </>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-3">
                <div className="grid grid-cols-[1fr_8rem] gap-2">
                  <div className="grid gap-1.5">
                    <Label htmlFor="qt-disc">Discount</Label>
                    <Input id="qt-disc" inputMode="decimal" disabled={fieldDisabled} value={f.discount} onChange={(e) => setF({ ...f, discount: e.target.value })} />
                    {discInfo.discountPercentTooHigh && (
                      <p role="alert" className="text-xs text-destructive">Percent discount cannot exceed 100%.</p>
                    )}
                  </div>
                  <SimpleSelect id="qt-dtype" label="Type" disabled={fieldDisabled} value={f.discountType} onChange={(v) => setF({ ...f, discountType: v as "amount" | "percent" })} options={[{ value: "amount", label: "Amount" }, { value: "percent", label: "Percent %" }]} />
                </div>
                <div className="grid gap-1.5"><Label htmlFor="qt-valid">Valid until</Label><Input id="qt-valid" type="date" disabled={fieldDisabled} value={f.valid_until} onChange={(e) => setF({ ...f, valid_until: e.target.value })} /></div>
              </div>
              <dl className="grid grid-cols-2 gap-1 self-end rounded-xl bg-secondary/40 p-3 text-sm tabular-nums">
                <dt>Subtotal</dt><dd className="text-right">{formatMoney(t.subtotal, docCurrency)}</dd>
                <dt>Discount</dt><dd className={t.discountTooHigh || discInfo.discountPercentTooHigh ? "text-right text-destructive" : "text-right"}>− {formatMoney(t.discount, docCurrency)}</dd>
                <dt>Tax</dt><dd className="text-right">{formatMoney(t.tax, docCurrency)}</dd>
                <dt className="font-semibold">Total</dt><dd className="text-right font-semibold">{formatMoney(t.total, docCurrency)}</dd>
              </dl>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5"><Label htmlFor="qt-notes">Notes for the customer</Label><Textarea id="qt-notes" rows={3} maxLength={2000} disabled={fieldDisabled} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
              <div className="grid gap-1.5"><Label htmlFor="qt-terms">Terms</Label><Textarea id="qt-terms" rows={3} maxLength={2000} disabled={fieldDisabled} value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} /></div>
            </div>
            {events && (
              <div className="rounded-xl border border-border p-3 text-sm">
                <p className="mb-1 font-semibold">History</p>
                {events.length ? (
                  <ul className="grid gap-1">
                    {events.map((ev) => {
                      const actorText = formatActor(ev.actor);
                      return (
                        <li key={ev.id} className="flex flex-wrap justify-between gap-2">
                          <span>{humanEventLabel(ev.event)}{actorText ? ` (${actorText})` : ""}</span>
                          <span className="text-muted-foreground">{new Date(ev.created_at).toLocaleString()}</span>
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="text-muted-foreground">No history yet.</p>}
                {quote?.decided_comment && <p className="mt-2 text-muted-foreground">Customer comment: {quote.decided_comment}</p>}
              </div>
            )}
          </form>
          <DialogFooter className="flex-wrap gap-2">
            {quote && canDelete && !readOnly && (
              <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={anyBusy} onClick={() => setConfirmDeleteOpen(true)}>
                {actionBusy === "remove" ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete
              </Button>
            )}
            {quote && !readOnly && (
              <Button type="button" variant="ghost" disabled={anyBusy} onClick={(e) => void save(e as unknown as FormEvent, true)}>
                <Copy /> Duplicate
              </Button>
            )}
            {quote && (
              <Button type="button" variant="ghost" disabled={anyBusy} onClick={() => void loadEvents()}>
                {actionBusy === "events" && <Loader2 className="animate-spin" />} History
              </Button>
            )}
            {quote && !readOnly && ["draft", "sent"].includes(quote.status) && (
              <Button type="button" variant="glass" disabled={anyBusy} onClick={() => void share()}>
                {actionBusy === "share" ? <Loader2 className="animate-spin" /> : <Link2 />} Copy customer link
              </Button>
            )}
            {quote && canConvert && canConvertToInvoice({ status: quote.status, invoice_id: activeInvoiceId }) && (
              <Button type="button" variant="glass" disabled={anyBusy} onClick={() => void convert()}>
                {actionBusy === "convert" ? <Loader2 className="animate-spin" /> : <FileText />} Convert to invoice
              </Button>
            )}
            {quote && !readOnly && isMultiSessionQuote(quote.items) && (
              <Button type="button" variant="glass" disabled={anyBusy} onClick={() => void syncToSchedule()}>
                {actionBusy === "sync" ? <Loader2 className="animate-spin" /> : <Calendar />} Sync schedule &amp; crew
              </Button>
            )}
            {quote && ["sent", "accepted"].includes(quote.status) && (
              <CopyOrderReviewLinkButton
                businessId={businessId}
                orderId={quote.id}
                source="quotations"
                orderLabel={quote.number}
                compact
              />
            )}
            {activeInvoiceId && (
              <Button asChild variant="ghost">
                <Link to="/invoice/$invoiceId" params={{ invoiceId: activeInvoiceId }} target="_blank">
                  <FileText /> Invoice
                </Link>
              </Button>
            )}
            {quote && (
              <Button asChild variant="glass">
                <Link to="/quote/$quoteId" params={{ quoteId: quote.id }} target="_blank">
                  <Printer /> Print / PDF
                </Link>
              </Button>
            )}
            {!inputsDisabled && (
              <Button type="submit" form="quote-form" variant="hero" disabled={anyBusy}>
                {busy && <Loader2 className="animate-spin" />} Save
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmActionDialog
        open={confirmDeleteOpen}
        onOpenChange={setConfirmDeleteOpen}
        title={quote ? `Delete ${quote.number}?` : "Delete quotation?"}
        description={
          activeInvoiceId
            ? "This quotation is linked to an invoice. Deleting it removes only the quotation record and leaves the invoice intact."
            : "This action cannot be undone."
        }
        confirmLabel="Delete"
        destructive
        busy={actionBusy === "remove"}
        onConfirm={() => confirmRemove()}
      />
    </>
  );
}
