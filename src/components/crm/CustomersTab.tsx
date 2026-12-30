import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, Loader2, Mail, MessageCircle, Phone, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { downloadCsv, SectionCard, SimpleSelect, Stat } from "@/components/manage/shared";
import { supabase } from "@/integrations/supabase/client";
import { computeLeadContentRevision, isDeletedLead, markLeadDncCustom, mergeLeadAiPrefs, readLeadDncFlag } from "@/lib/crm-lead-assistant";
import { checkDncMatches } from "@/lib/crm-leads.functions";
import { errorText } from "@/components/people/usePeopleRefs";
import { readAllPages } from "@/lib/complete-read";
import type { Json, Tables } from "@/integrations/supabase/types";
import { countryLocale, formatPhoneForWhatsApp } from "@/lib/world-locale";
import type { PermissionSet } from "@/lib/people-rules";
import {
  CRM_ENTITY_MODELS, CUSTOMER_STATUSES, ENTITY_TYPE_SELECT_OPTIONS, entityTypeShortLabel,
  findDuplicates, formatMoney, isConsumerEntityType, isOrgEntityType,
  LEAD_CONTACT_PERSON_MAX_LEN, LEAD_SOURCES, mergeLeadEntityCustom, phoneKey,
  readLeadEntityInfo, sourceLabel, stageLabel, type LeadEntityType,
} from "@/lib/crm-rules";
import { ActivityPanel, type TimelineExtra } from "./ActivityPanel";
import { AiPanel } from "./AiPanel";
import { CustomerDeleteDialog } from "./CustomerDeleteDialog";
import { LeadIntelSection } from "./LeadIntelSection";
import { crmAccess, teamName, useCrmRefs } from "./useCrmRefs";

type Customer = Tables<"customers">;
const NONE = "__none__";
const STATUS = Object.fromEntries(CUSTOMER_STATUSES.map((s) => [s.value, s.label])) as Record<string, string>;
const entityBadgeLabel = (t: LeadEntityType) => entityTypeShortLabel(t);

function dialDigits(phone: string | null | undefined, country?: string | null): string {
  const raw = (phone ?? "").trim();
  if (!raw) return "";
  const rawDigits = raw.replace(/\D/g, "");
  if (!rawDigits) return "";
  if (raw.startsWith("+")) {
    return rawDigits.length >= 7 && rawDigits.length <= 15 ? rawDigits : "";
  }
  if (rawDigits.startsWith("00")) {
    const intl = rawDigits.slice(2);
    return intl.length >= 7 && intl.length <= 15 ? intl : "";
  }
  const stripped = rawDigits.replace(/^0+/, "");
  if (stripped.length < 7 || stripped.length > 15) return "";
  const formatted = formatPhoneForWhatsApp(stripped, country).replace(/\D/g, "");
  return formatted.length >= 7 && formatted.length <= 15 ? formatted : "";
}

function yearMonthInZone(d: Date | string, timeZone?: string): string {
  const date = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(date.getTime())) return "";
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      ...(timeZone ? { timeZone } : {}),
      year: "numeric",
      month: "2-digit",
    });
    const parts = fmt.formatToParts(date);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    return y && m ? `${y}-${m}` : "";
  } catch {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  }
}

export function CustomersTab({ businessId, perms }: { businessId: string; perms: PermissionSet }) {
  const qc = useQueryClient();
  const acc = crmAccess(perms);
  const refs = useCrmRefs(businessId);
  const key = ["customers", businessId];
  const { data: customers = [], isLoading, error, refetch } = useQuery({
    queryKey: key,
    queryFn: async () =>
      readAllPages<Customer>((from, to) =>
        supabase
          .from("customers")
          .select("*")
          .eq("business_id", businessId)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to),
      ),
  });
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [entityFilter, setEntityFilter] = useState("all");
  const [tag, setTag] = useState("all");
  const [visibleLimit, setVisibleLimit] = useState(200);
  const [openId, setOpenId] = useState<string | "new" | null>(null);

  useEffect(() => {
    setQ("");
    setStatus("all");
    setEntityFilter("all");
    setTag("all");
    setVisibleLimit(200);
    setOpenId(null);
  }, [businessId]);

  const openCustomer = useMemo(
    () => (openId && openId !== "new" ? customers.find((c) => c.id === openId) ?? null : null),
    [openId, customers],
  );

  useEffect(() => {
    if (!isLoading && openId && openId !== "new" && !openCustomer) {
      setOpenId(null);
    }
  }, [isLoading, openId, openCustomer]);

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ["customers", businessId] });
    void qc.invalidateQueries({ queryKey: ["leads", businessId] });
    void qc.invalidateQueries({ queryKey: ["ready-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-dup-customers", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-activities", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-followups", businessId] });
    void qc.invalidateQueries({ queryKey: ["sales-report", businessId] });
    void qc.invalidateQueries({ queryKey: ["customer-360", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-ai-diag", businessId] });
    void qc.invalidateQueries({ queryKey: ["crm-lead-drafts", businessId] });
    void qc.invalidateQueries({ queryKey: ["role-calendar", businessId] });
    void qc.invalidateQueries({ queryKey: ["quotations", businessId] });
    void qc.invalidateQueries({ queryKey: ["invoices", businessId] });
    void qc.invalidateQueries({ queryKey: ["work-assigned-leads-count", businessId] });
  };

  const tags = useMemo(() => [...new Set(customers.flatMap((c) => c.tags))].sort(), [customers]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return customers.filter((c) => {
      const ent = readLeadEntityInfo(c.custom);
      const matchesEntity =
        entityFilter === "all" ||
        (entityFilter === NONE ? !ent.entityType : ent.entityType === entityFilter);
      return (status === "all" || c.status === status) && matchesEntity && (tag === "all" || c.tags.includes(tag))
        && (!s || [c.name, c.phone, c.email, c.company, c.category, ent.contactPerson, ent.entityType, entityTypeShortLabel(ent.entityType), c.code, c.notes, ...c.tags].some((x) => x.toLowerCase().includes(s)));
    });
  }, [customers, q, status, entityFilter, tag]);
  const team = refs.data?.team ?? [];
  const branches = refs.data?.branches ?? [];
  const branchName = (id: string | null) => (id ? branches.find((b) => b.id === id)?.name ?? "" : "");
  const businessTimeZone = refs.data?.country ? countryLocale(refs.data.country).timezone : undefined;
  const currentMonth = yearMonthInZone(new Date(), businessTimeZone);

  if (error || refs.error) return (
    <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-sm">
      <span>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load customers."}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Customers" value={customers.length} />
        <Stat label="VIP" value={customers.filter((c) => c.status === "vip").length} />
        <Stat label="WhatsApp consent" value={customers.filter((c) => c.consent_whatsapp).length} />
        <Stat label="New this month" value={customers.filter((c) => yearMonthInZone(c.created_at, businessTimeZone) === currentMonth).length} />
      </div>
      <SectionCard
        title="Customers"
        description={acc.seeAll ? "Your customer database with full history." : "Customers assigned to you."}
        actions={<>
          <Button type="button" size="sm" variant="glass" disabled={!rows.length} onClick={() => downloadCsv(`customers_${businessId}.csv`,
            ["Code", "Name", "Type", "Business / Entity", "Contact Person", "Phone", "Email", "Address", "Category", "Source", "Status", "Tags", "Assigned to", "Branch", "WhatsApp consent", "Email consent", "SMS consent", "Notes", "Added"],
            rows.map((c) => {
              const ent = readLeadEntityInfo(c.custom);
              return [c.code, c.name, entityTypeShortLabel(ent.entityType) || ent.entityType || "auto", c.company, ent.contactPerson, c.phone, c.email, c.address, c.category, sourceLabel(c.source), STATUS[c.status] ?? c.status, c.tags.join("; "), teamName(team, c.assigned_staff_id), branchName(c.branch_id), c.consent_whatsapp ? "yes" : "no", c.consent_email ? "yes" : "no", c.consent_sms ? "yes" : "no", c.notes, c.created_at.slice(0, 10)];
            }))}><Download /> CSV</Button>
          {(acc.manage || acc.own) && <Button type="button" size="sm" variant="hero" onClick={() => setOpenId("new")}><Plus /> Add customer</Button>}
        </>}
      >
        <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_160px_160px_160px]">
          <div className="relative min-w-0 sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="h-9 pl-9" placeholder="Search name, phone, code, tag" value={q} onChange={(e) => { setQ(e.target.value); setVisibleLimit(200); }} aria-label="Search customers" />
          </div>
          <SimpleSelect
            id="cu-entity-filter"
            value={entityFilter}
            onChange={(v) => { setEntityFilter(v); setVisibleLimit(200); }}
            options={[
              { value: "all", label: "All types" },
              { value: NONE, label: "Auto / unconfirmed" },
              ...CRM_ENTITY_MODELS.map((m) => ({ value: m.id, label: m.shortLabel })),
            ]}
          />
          <SimpleSelect id="cu-status" value={status} onChange={(v) => { setStatus(v); setVisibleLimit(200); }} options={[{ value: "all", label: "Any status" }, ...CUSTOMER_STATUSES.map((s) => ({ value: s.value, label: s.label }))]} />
          <SimpleSelect id="cu-tag" value={tag} onChange={(v) => { setTag(v); setVisibleLimit(200); }} options={[{ value: "all", label: "Any tag" }, ...tags.map((t) => ({ value: t, label: t }))]} />
        </div>
        {rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">{customers.length ? "No customers match." : "No customers yet. Add one, or mark a lead as won."}</p> : (
          <div className="space-y-3">
            <ul className="grid min-w-0 grid-cols-1 gap-2 md:grid-cols-2">
              {rows.slice(0, visibleLimit).map((c) => (
                <li key={c.id} className="min-w-0">
                  <button type="button" onClick={() => setOpenId(c.id)} className="block w-full min-w-0 overflow-hidden rounded-xl border border-border bg-secondary/30 p-3 text-left transition-colors hover:border-primary/50">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="min-w-[140px] flex-1 truncate font-medium">{c.name}</span>
                      {entityBadgeLabel(readLeadEntityInfo(c.custom).entityType) && (
                        <Badge variant="outline" className="shrink-0 px-1.5 py-0 text-[10px]">
                          {entityBadgeLabel(readLeadEntityInfo(c.custom).entityType)}
                        </Badge>
                      )}
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">{c.code}</span>
                      {c.status !== "active" && <Badge variant={c.status === "vip" ? "default" : "secondary"} className="shrink-0">{STATUS[c.status] ?? c.status}</Badge>}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">{[c.phone, c.email, readLeadEntityInfo(c.custom).contactPerson, c.company && c.company.toLowerCase() !== c.name.toLowerCase() ? c.company : "", c.category].filter(Boolean).join(" · ")}</p>
                    <p className="truncate text-xs text-muted-foreground">{teamName(team, c.assigned_staff_id)}{c.tags.length ? ` · ${c.tags.join(", ")}` : ""}</p>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-col items-center justify-between gap-2 text-xs text-muted-foreground sm:flex-row">
              <span className="tabular-nums">Showing {Math.min(visibleLimit, rows.length)} of {rows.length} customers</span>
              {rows.length > visibleLimit && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" variant="outline" className="min-h-8 text-xs" onClick={() => setVisibleLimit((n) => n + 200)}>
                    Show {Math.min(200, rows.length - visibleLimit)} more
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="min-h-8 text-xs" onClick={() => setVisibleLimit(rows.length)}>
                    Show all ({rows.length})
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </SectionCard>
      {(openId === "new" || openCustomer) && (
        <CustomerDialog
          key={openId === "new" ? `new-${businessId}` : `${businessId}-${openCustomer!.id}`}
          businessId={businessId}
          customer={openId === "new" ? null : openCustomer}
          all={customers}
          acc={acc}
          isOwner={perms.all}
          onClose={() => setOpenId(null)}
          onSaved={refreshAll}
        />
      )}
    </div>
  );
}

type RelatedLeadRow = { id: string; status: string; interest: string; value: number; created_at: string; won_at: string | null; custom?: unknown };
type RelatedQuoteRow = { id: string; number: string; title: string; total: number; status: string; created_at: string };
type RelatedFeedbackRow = { id: string; rating: number; comments: string; kind: string; phone: string; email: string; created_at: string };
type RelatedInviteRow = { id: string; channel: string; recipient: string; created_at: string };

function CustomerDialog({ businessId, customer, all, acc, isOwner, onClose, onSaved }: {
  businessId: string; customer: Customer | null; all: Customer[]; acc: ReturnType<typeof crmAccess>; isOwner: boolean; onClose: () => void; onSaved: () => void;
}) {
  const checkDncFn = useServerFn(checkDncMatches);
  const refs = useCrmRefs(businessId);
  const team = refs.data?.team ?? [];
  const branches = refs.data?.branches ?? [];
  const currency = refs.data?.currency ?? "";
  const [f, setF] = useState(() => {
    const ent = readLeadEntityInfo(customer?.custom);
    return {
      entity_type: ent.entityType || NONE,
      contact_person: ent.contactPerson,
      name: customer?.name ?? "", phone: customer?.phone ?? "", email: customer?.email ?? "", company: customer?.company ?? "", address: customer?.address ?? "",
      category: customer?.category ?? "", source: customer?.source ?? "manual", tags: customer?.tags.join(", ") ?? "", notes: customer?.notes ?? "",
      status: customer?.status ?? "active", wa: customer?.consent_whatsapp ?? false, em: customer?.consent_email ?? false, sms: customer?.consent_sms ?? false,
      assigned: customer?.assigned_staff_id ?? NONE, branch: customer?.branch_id ?? NONE,
    };
  });
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const canEdit = !customer || acc.manage || acc.own;
  const dups = findDuplicates({ phone: f.phone, email: f.email.trim(), ...(customer ? { id: customer.id } : {}) }, all);
  const parsedRawTags = f.tags.split(",").map((t) => t.trim()).filter(Boolean);
  const tooManyTags = parsedRawTags.length > 20;
  const hasLongTag = parsedRawTags.some((t) => t.length > 30);

  // Customer 360: leads, quotations and (for owners/managers) feedback and review invitations matching phone/email.
  const c360 = useQuery({
    queryKey: ["customer-360", businessId, customer?.id ?? null],
    enabled: !!customer,
    queryFn: async () => {
      const c = customer!;
      const pk = phoneKey(c.phone);
      const canMatchFeedback = isOwner && (pk.length >= 7 || Boolean(c.email));
      const [leadsRows, quotesRows, feedbackRows, invitesRows] = await Promise.all([
        readAllPages<RelatedLeadRow>((from, to) =>
          supabase
            .from("leads")
            .select("id, status, interest, value, created_at, won_at, custom")
            .eq("business_id", businessId)
            .eq("customer_id", c.id)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        ).then((rows) => rows.filter((l) => !isDeletedLead(l))),
        readAllPages<RelatedQuoteRow>((from, to) =>
          supabase
            .from("quotations")
            .select("id, number, title, total, status, created_at")
            .eq("business_id", businessId)
            .eq("customer_id", c.id)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        ),
        canMatchFeedback
          ? readAllPages<RelatedFeedbackRow>((from, to) =>
              supabase
                .from("feedback")
                .select("id, rating, comments, kind, phone, email, created_at")
                .eq("business_id", businessId)
                .is("deleted_at", null)
                .order("created_at", { ascending: false })
                .order("id", { ascending: false })
                .range(from, to),
            )
          : Promise.resolve([] as RelatedFeedbackRow[]),
        canMatchFeedback
          ? readAllPages<RelatedInviteRow>((from, to) =>
              supabase
                .from("review_invitations")
                .select("id, channel, recipient, created_at")
                .eq("business_id", businessId)
                .order("created_at", { ascending: false })
                .order("id", { ascending: false })
                .range(from, to),
            )
          : Promise.resolve([] as RelatedInviteRow[]),
      ]);
      const match = (phone: string, email: string) =>
        (pk.length >= 7 && phoneKey(phone) === pk) ||
        (Boolean(c.email) && email.trim().toLowerCase() === c.email.trim().toLowerCase());
      const matchRecipient = (recip: string) => {
        const r = (recip ?? "").trim();
        if (!r) return false;
        if (r.includes("@")) return Boolean(c.email && r.toLowerCase() === c.email.trim().toLowerCase());
        return pk.length >= 7 && phoneKey(r) === pk;
      };
      return {
        leads: leadsRows.map((l) => ({ ...l, value: Number(l.value) })),
        quotes: quotesRows.map((x) => ({ ...x, total: Number(x.total) })),
        feedback: feedbackRows.filter((x) => match(x.phone, x.email)),
        invites: invitesRows.filter((x) => matchRecipient(x.recipient)),
      };
    },
  });
  const related = c360.data;
  const formatAmount = (n: number) => (currency ? formatMoney(n, currency) : n.toFixed(2));
  const extras: TimelineExtra[] = related ? [
    ...related.leads.map((l) => ({ id: `l${l.id}`, at: l.created_at, label: "Enquiry", text: `${l.interest || "Lead"} — ${stageLabel(l.status)}${l.value ? `, ${formatAmount(l.value)}` : ""}` })),
    ...related.quotes.map((x) => ({ id: `q${x.id}`, at: x.created_at, label: "Quotation", text: `${x.number} ${x.title} — ${formatAmount(x.total)} (${x.status})` })),
    ...related.feedback.map((x) => ({ id: `f${x.id}`, at: x.created_at, label: x.kind === "private" ? "Feedback" : "Review", text: `${x.rating}/5 stars — ${x.comments.slice(0, 160)}` })),
    ...related.invites.map((x) => ({ id: `i${x.id}`, at: x.created_at, label: "Review invitation", text: `Sent by ${x.channel}` })),
  ] : [];
  const wonTotal = related?.leads.filter((l) => l.status === "won").reduce((a, l) => a + l.value, 0) ?? 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy || deleting) return;
    if (!f.name.trim()) { toast.error("Enter a name"); return; }
    const trimmedEmail = f.email.trim();
    if (trimmedEmail && !/^\S+@\S+\.\S+$/.test(trimmedEmail)) { toast.error("Enter a valid email or leave it empty"); return; }
    const cleanedTags = parsedRawTags.slice(0, 20).map((t) => t.slice(0, 30));
    if (tooManyTags || hasLongTag) {
      toast.warning("Tags are limited to 20 items of up to 30 characters each; extras were trimmed.");
    }
    const prevEntityType = readLeadEntityInfo(customer?.custom).entityType;
    const nextEntityType = f.entity_type === NONE ? "" : (f.entity_type as LeadEntityType);
    let mergedCustom: Record<string, unknown> = mergeLeadEntityCustom(customer?.custom, {
      entityType: nextEntityType,
      contactPerson: f.contact_person,
    });
    if (customer && nextEntityType !== prevEntityType) {
      mergedCustom = mergeLeadAiPrefs(mergedCustom, { leadTypeOverride: "auto" });
    }
    const values = {
      name: f.name.trim(), phone: f.phone.trim(), email: trimmedEmail.toLowerCase(), company: f.company.trim(), address: f.address.trim(),
      category: f.category.trim(), source: f.source, notes: f.notes.trim(), status: f.status,
      tags: cleanedTags,
      custom: mergedCustom as NonNullable<Json>,
      consent_whatsapp: f.wa, consent_email: f.em, consent_sms: f.sms,
      ...(acc.manage ? { assigned_staff_id: f.assigned === NONE ? null : f.assigned, branch_id: f.branch === NONE ? null : f.branch } : {}),
    };
    setBusy(true);
    try {
      let nextValues = values;
      if (!customer) {
        try {
          const dncRes = await checkDncFn({
            data: { businessId, contacts: [{ phone: values.phone, email: values.email }] },
          });
          if (dncRes.blockedIndices.length > 0) {
            nextValues = {
              ...values,
              status: "do_not_contact",
              consent_whatsapp: false,
              consent_email: false,
              consent_sms: false,
              custom: markLeadDncCustom(
                values.custom,
                "Do Not Contact preserved from previous record",
              ) as NonNullable<Json>,
            };
            toast.warning("This contact was previously marked Do Not Contact — the hold has been kept active.");
          }
        } catch (err) {
          toast.error(`Couldn't check Do Not Contact history: ${errorText(err)}`);
          return;
        }
      }
      const res = customer
        ? await supabase.from("customers").update(nextValues).eq("id", customer.id).eq("business_id", businessId)
        : await supabase.from("customers").insert({ ...nextValues, business_id: businessId });
      if (res.error) { toast.error(res.error.message); return; }
      toast.success(customer ? "Saved" : "Customer added");
      onSaved();
      if (!customer) onClose();
    } finally {
      setBusy(false);
    }
  }

  const dial = customer ? dialDigits(customer.phone, refs.data?.country) : "";
  const isDnc = customer?.status === "do_not_contact" || readLeadDncFlag(customer?.custom).active;

  const isBusinessType = isOrgEntityType(f.entity_type === NONE ? "" : f.entity_type);
  const isIndividualType = isConsumerEntityType(f.entity_type === NONE ? "" : f.entity_type);
  const hasDistinctCompany =
    Boolean(f.company.trim()) && f.company.trim().toLowerCase() !== f.name.trim().toLowerCase();

  const details = (
    <form id="cust-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      <div className="grid gap-1.5">
        <Label htmlFor="cu-name">
          {isBusinessType ? "Business / entity name *" : isIndividualType ? "Customer name *" : "Name (person or business) *"}
        </Label>
        <Input id="cu-name" maxLength={120} disabled={!canEdit} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      </div>
      <SimpleSelect
        id="cu-entity-type"
        label="Customer type (optional)"
        disabled={!canEdit}
        value={f.entity_type}
        onChange={(v) => setF({ ...f, entity_type: v })}
        options={[...ENTITY_TYPE_SELECT_OPTIONS]}
      />
      <div className="grid gap-1.5">
        <Label htmlFor="cu-category">
          {isBusinessType ? "Business category / type (optional)" : isIndividualType ? "Customer segment / note (optional)" : "Category / business type (optional)"}
        </Label>
        <Input
          id="cu-category"
          maxLength={60}
          disabled={!canEdit}
          placeholder={isBusinessType ? "e.g. Clinic, Salon, Retail, Wholesale" : "e.g. Regular, VIP, Wholesale"}
          value={f.category}
          onChange={(e) => setF({ ...f, category: e.target.value })}
        />
      </div>
      {isBusinessType ? (
        <div className="grid gap-1.5">
          <Label htmlFor="cu-contact-person">Contact person (optional)</Label>
          <Input
            id="cu-contact-person"
            maxLength={LEAD_CONTACT_PERSON_MAX_LEN}
            disabled={!canEdit}
            placeholder="e.g. Priya / Owner name"
            value={f.contact_person}
            onChange={(e) => setF({ ...f, contact_person: e.target.value })}
          />
        </div>
      ) : (
        <div className="grid gap-1.5">
          <Label htmlFor="cu-phone">Phone</Label>
          <Input id="cu-phone" maxLength={30} disabled={!canEdit} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </div>
      )}
      {isBusinessType && (
        <div className="grid gap-1.5">
          <Label htmlFor="cu-phone">Phone</Label>
          <Input id="cu-phone" maxLength={30} disabled={!canEdit} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </div>
      )}
      {hasDistinctCompany && (
        <div className="grid gap-1.5">
          <Label htmlFor="cu-company">Separate company / entity name (optional)</Label>
          <Input id="cu-company" maxLength={120} disabled={!canEdit} value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} />
        </div>
      )}
      {([["email", "Email", 255], ["address", "Address", 300], ["tags", "Tags (comma separated)", 400]] as const).map(([k, label, max]) => (
        <div key={k} className="grid gap-1.5">
          <Label htmlFor={`cu-${k}`}>{label}</Label>
          <Input id={`cu-${k}`} maxLength={max} disabled={!canEdit} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          {k === "tags" && (tooManyTags || hasLongTag) && (
            <p className="text-xs text-warning">
              {tooManyTags ? `Only the first 20 tags will be saved (${parsedRawTags.length} entered).` : ""}
              {tooManyTags && hasLongTag ? " " : ""}
              {hasLongTag ? "Each tag will be trimmed to 30 characters." : ""}
            </p>
          )}
        </div>
      ))}
      <SimpleSelect id="cu-source" label="Source" disabled={!canEdit} value={f.source} onChange={(v) => setF({ ...f, source: v })} options={[...new Set([f.source, ...LEAD_SOURCES])].map((s) => ({ value: s, label: sourceLabel(s) }))} />
      <SimpleSelect id="cu-st" label="Status" disabled={!canEdit} value={f.status} onChange={(v) => setF({ ...f, status: v })} options={CUSTOMER_STATUSES.map((s) => ({ value: s.value, label: s.label }))} />
      {acc.manage && <SimpleSelect id="cu-assign" label="Assigned to" value={f.assigned} onChange={(v) => setF({ ...f, assigned: v })} options={[{ value: NONE, label: "Nobody" }, ...team.map((t) => ({ value: t.id, label: t.full_name }))]} />}
      {acc.manage && branches.length > 0 && <SimpleSelect id="cu-branch" label="Branch" value={f.branch} onChange={(v) => setF({ ...f, branch: v })} options={[{ value: NONE, label: "Any branch" }, ...branches.map((b) => ({ value: b.id, label: b.name }))]} />}
      <fieldset className="grid gap-1 rounded-lg border border-border p-3 text-sm sm:col-span-2">
        <legend className="px-1 font-medium">Marketing consent (only message people who agreed)</legend>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2"><Checkbox checked={f.wa} disabled={!canEdit} onCheckedChange={(c) => setF({ ...f, wa: !!c })} /> WhatsApp</label>
          <label className="flex items-center gap-2"><Checkbox checked={f.em} disabled={!canEdit} onCheckedChange={(c) => setF({ ...f, em: !!c })} /> Email</label>
          <label className="flex items-center gap-2"><Checkbox checked={f.sms} disabled={!canEdit} onCheckedChange={(c) => setF({ ...f, sms: !!c })} /> SMS</label>
        </div>
      </fieldset>
      <div className="grid gap-1.5 sm:col-span-2"><Label htmlFor="cu-notes">Notes</Label><Textarea id="cu-notes" rows={3} maxLength={4000} disabled={!canEdit} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
      {dups.length > 0 && <p className="rounded-lg bg-warning/15 p-2 text-sm sm:col-span-2">Possible duplicate of {dups.slice(0, 3).map((d) => `“${d.name}” (${d.code})`).join(", ")} — same phone or email.</p>}
      {customer && (
        <LeadIntelSection
          custom={customer.custom}
          country={refs.data?.country}
          dnc={isDnc}
        />
      )}
    </form>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && !deleting && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="break-words">{customer ? `${customer.name} · ${customer.code}` : "Add customer"}</DialogTitle>
          <DialogDescription>{customer ? `Customer since ${new Date(customer.created_at).toLocaleDateString()} · ${teamName(team, customer.assigned_staff_id)} · won ${formatAmount(wonTotal)}` : "Add someone who already buys from you."}</DialogDescription>
        </DialogHeader>
        {customer && !isDnc && (dial || customer.email) && (
          <div className="flex flex-wrap gap-2">
            {dial && <Button asChild variant="glass" size="sm"><a href={`tel:+${dial}`}><Phone /> Call</a></Button>}
            {dial && <Button asChild variant="glass" size="sm"><a href={`https://wa.me/${dial}`} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp</a></Button>}
            {customer.email && <Button asChild variant="glass" size="sm"><a href={`mailto:${customer.email}`}><Mail /> Email</a></Button>}
          </div>
        )}
        {customer ? (
          <Tabs defaultValue="timeline">
            <TabsList className="max-w-full justify-start overflow-x-auto">
              <TabsTrigger value="timeline">Timeline</TabsTrigger>
              <TabsTrigger value="details">Details</TabsTrigger>
              <TabsTrigger value="ai">AI assistant</TabsTrigger>
            </TabsList>
            <TabsContent value="timeline" className="mt-3 space-y-3">
              {c360.isError && (
                <div role="alert" className="alert-clear-error border flex flex-wrap items-center justify-between gap-2 rounded-lg p-3 text-xs">
                  <span>Couldn&apos;t load linked enquiries, quotes, or feedback: {c360.error instanceof Error ? c360.error.message : "Unknown error"}</span>
                  <Button type="button" size="sm" variant="outline" className="min-h-7 text-xs" onClick={() => void c360.refetch()}>
                    Retry
                  </Button>
                </div>
              )}
              {c360.isLoading ? (
                <div className="h-24 animate-pulse rounded-lg bg-muted/40" />
              ) : (
                <ActivityPanel
                  businessId={businessId}
                  customerId={customer.id}
                  {...(c360.isSuccess ? { leadIds: c360.data.leads.map((l) => l.id) } : {})}
                  team={team}
                  canEdit={canEdit}
                  extras={extras}
                />
              )}
            </TabsContent>
            <TabsContent value="details" forceMount className="mt-3 data-[state=inactive]:hidden">{details}</TabsContent>
            <TabsContent value="ai" forceMount className="mt-3 data-[state=inactive]:hidden">
              <AiPanel
                businessId={businessId}
                customerId={customer.id}
                scope="record"
                phone={isDnc ? null : customer.phone}
                recipientEmail={isDnc ? null : customer.email}
                recipientName={customer.name}
                canEdit={canEdit}
                canManage={acc.manage}
                linkedCustomerDnc={isDnc}
                recordUpdatedAt={computeLeadContentRevision({
                  name: customer.name,
                  phone: customer.phone,
                  email: customer.email,
                  status: customer.status,
                  notes: customer.notes,
                  source: customer.source,
                  assigned_staff_id: customer.assigned_staff_id,
                  branch_id: customer.branch_id,
                  custom: customer.custom,
                })}
                hasConsent={
                  !isDnc &&
                  Boolean(customer.consent_whatsapp || customer.consent_email || customer.consent_sms)
                }
              />
            </TabsContent>
          </Tabs>
        ) : details}
        <DialogFooter className="gap-2">
          {customer && acc.manage && <Button type="button" variant="ghost" className="text-destructive sm:mr-auto" disabled={busy || deleting} onClick={() => setDeleting(true)}><Trash2 /> Delete</Button>}
          <Button type="button" variant="ghost" disabled={busy || deleting} onClick={onClose}>Close</Button>
          {canEdit && <Button type="submit" form="cust-form" variant="hero" disabled={busy || deleting}>{busy && <Loader2 className="animate-spin" />} {customer ? "Save details" : "Add customer"}</Button>}
        </DialogFooter>
        {deleting && customer && <CustomerDeleteDialog businessId={businessId} customer={customer} onClose={() => setDeleting(false)} onDeleted={() => { toast.success("Customer deleted"); setDeleting(false); onSaved(); onClose(); }} />}
      </DialogContent>
    </Dialog>
  );
}
