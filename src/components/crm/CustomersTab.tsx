import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { readAllPages } from "@/lib/complete-read";
import type { Tables } from "@/integrations/supabase/types";
import { phoneDigits } from "@/lib/growth-rules";
import { formatPhoneForWhatsApp } from "@/lib/world-locale";
import type { PermissionSet } from "@/lib/people-rules";
import { CUSTOMER_STATUSES, findDuplicates, formatMoney, LEAD_SOURCES, phoneKey, sourceLabel, stageLabel } from "@/lib/crm-rules";
import { ActivityPanel, type TimelineExtra } from "./ActivityPanel";
import { AiPanel } from "./AiPanel";
import { CustomerDeleteDialog } from "./CustomerDeleteDialog";
import { crmAccess, teamName, useCrmRefs } from "./useCrmRefs";

type Customer = Tables<"customers">;
const NONE = "__none__";
const STATUS = Object.fromEntries(CUSTOMER_STATUSES.map((s) => [s.value, s.label])) as Record<string, string>;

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
  const [tag, setTag] = useState("all");
  const [visibleLimit, setVisibleLimit] = useState(200);
  const [open, setOpen] = useState<Customer | "new" | null>(null);
  const tags = useMemo(() => [...new Set(customers.flatMap((c) => c.tags))].sort(), [customers]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return customers.filter((c) => (status === "all" || c.status === status) && (tag === "all" || c.tags.includes(tag))
      && (!s || [c.name, c.phone, c.email, c.company, c.code, c.notes, ...c.tags].some((x) => x.toLowerCase().includes(s))));
  }, [customers, q, status, tag]);
  const team = refs.data?.team ?? [];

  if (error || refs.error) return (
    <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive space-y-2">
      <p>{(error ?? refs.error) instanceof Error ? (error ?? refs.error)!.message : "Couldn't load customers."}</p>
      <Button size="sm" variant="outline" onClick={() => { void refetch(); void refs.refetch(); }}>Retry</Button>
    </div>
  );
  if (isLoading || !refs.data) return <div className="glass h-48 animate-pulse rounded-2xl" />;
  return (
    <div className="grid min-w-0 gap-4 [&>*]:min-w-0">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Customers" value={customers.length} />
        <Stat label="VIP" value={customers.filter((c) => c.status === "vip").length} />
        <Stat label="WhatsApp consent" value={customers.filter((c) => c.consent_whatsapp).length} />
        <Stat label="New this month" value={customers.filter((c) => c.created_at.slice(0, 7) === new Date().toISOString().slice(0, 7)).length} />
      </div>
      <SectionCard
        title="Customers"
        description={acc.seeAll ? "Your customer database with full history." : "Customers assigned to you."}
        actions={<>
          <Button size="sm" variant="glass" disabled={!rows.length} onClick={() => downloadCsv(`customers_${businessId}.csv`,
            ["Code", "Name", "Phone", "Email", "Company", "Address", "Category", "Source", "Status", "Tags", "Assigned to", "WhatsApp consent", "Email consent", "SMS consent", "Added"],
            rows.map((c) => [c.code, c.name, c.phone, c.email, c.company, c.address, c.category, sourceLabel(c.source), STATUS[c.status], c.tags.join("; "), teamName(team, c.assigned_staff_id), c.consent_whatsapp ? "yes" : "no", c.consent_email ? "yes" : "no", c.consent_sms ? "yes" : "no", c.created_at.slice(0, 10)]))}><Download /> CSV</Button>
          {(acc.manage || acc.own) && <Button size="sm" variant="hero" onClick={() => setOpen("new")}><Plus /> Add customer</Button>}
        </>}
      >
        <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_180px_180px]">
          <div className="relative min-w-0 sm:col-span-2 lg:col-span-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="h-9 pl-9" placeholder="Search name, phone, code, tag" value={q} onChange={(e) => { setQ(e.target.value); setVisibleLimit(200); }} aria-label="Search customers" />
          </div>
          <SimpleSelect id="cu-status" value={status} onChange={(v) => { setStatus(v); setVisibleLimit(200); }} options={[{ value: "all", label: "Any status" }, ...CUSTOMER_STATUSES.map((s) => ({ value: s.value, label: s.label }))]} />
          <SimpleSelect id="cu-tag" value={tag} onChange={(v) => { setTag(v); setVisibleLimit(200); }} options={[{ value: "all", label: "Any tag" }, ...tags.map((t) => ({ value: t, label: t }))]} />
        </div>
        {rows.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">{customers.length ? "No customers match." : "No customers yet. Add one, or mark a lead as won."}</p> : (
          <div className="space-y-3">
            <ul className="grid min-w-0 grid-cols-1 gap-2 md:grid-cols-2">
              {rows.slice(0, visibleLimit).map((c) => (
                <li key={c.id} className="min-w-0">
                  <button type="button" onClick={() => setOpen(c)} className="block w-full min-w-0 overflow-hidden rounded-xl border border-border bg-secondary/30 p-3 text-left transition-colors hover:border-primary/50">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">{c.code}</span>
                      {c.status !== "active" && <Badge variant={c.status === "vip" ? "default" : "secondary"} className="shrink-0">{STATUS[c.status]}</Badge>}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">{[c.phone, c.email, c.company].filter(Boolean).join(" · ")}</p>
                    <p className="truncate text-xs text-muted-foreground">{teamName(team, c.assigned_staff_id)}{c.tags.length ? ` · ${c.tags.join(", ")}` : ""}</p>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex flex-col items-center justify-between gap-2 text-xs text-muted-foreground sm:flex-row">
              <span className="tabular-nums">Showing {Math.min(visibleLimit, rows.length)} of {rows.length} customers</span>
              {rows.length > visibleLimit && (
                <div className="flex flex-wrap items-center gap-2">
                  <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => setVisibleLimit((n) => n + 200)}>
                    Show {Math.min(200, rows.length - visibleLimit)} more
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setVisibleLimit(rows.length)}>
                    Show all ({rows.length})
                  </Button>
                </div>
              )}
            </div>
          </div>
        )}
      </SectionCard>
      {open && <CustomerDialog businessId={businessId} customer={open === "new" ? null : open} all={customers} acc={acc} isOwner={perms.all} onClose={() => setOpen(null)} onSaved={() => qc.invalidateQueries({ queryKey: key })} />}
    </div>
  );
}

function CustomerDialog({ businessId, customer, all, acc, isOwner, onClose, onSaved }: {
  businessId: string; customer: Customer | null; all: Customer[]; acc: ReturnType<typeof crmAccess>; isOwner: boolean; onClose: () => void; onSaved: () => void;
}) {
  const refs = useCrmRefs(businessId);
  const team = refs.data?.team ?? [];
  const branches = refs.data?.branches ?? [];
  const currency = refs.data?.currency ?? "INR";
  const [f, setF] = useState(() => ({
    name: customer?.name ?? "", phone: customer?.phone ?? "", email: customer?.email ?? "", company: customer?.company ?? "", address: customer?.address ?? "",
    category: customer?.category ?? "", source: customer?.source ?? "manual", tags: customer?.tags.join(", ") ?? "", notes: customer?.notes ?? "",
    status: customer?.status ?? "active", wa: customer?.consent_whatsapp ?? false, em: customer?.consent_email ?? false, sms: customer?.consent_sms ?? false,
    assigned: customer?.assigned_staff_id ?? NONE, branch: customer?.branch_id ?? NONE,
  }));
  const [busy, setBusy] = useState(false);
  const canEdit = !customer || acc.manage || acc.own;
  const dups = findDuplicates({ phone: f.phone, email: f.email, ...(customer ? { id: customer.id } : {}) }, all);

  // Customer 360: leads, quotations and (for owners/managers) feedback and review invitations matching phone/email.
  const { data: related } = useQuery({
    queryKey: ["customer-360", customer?.id],
    enabled: !!customer,
    queryFn: async () => {
      const c = customer!;
      const pk = phoneKey(c.phone);
      const [leads, quotes, feedback, invites] = await Promise.all([
        supabase.from("leads").select("id, status, interest, value, created_at, won_at").eq("business_id", businessId).eq("customer_id", c.id),
        supabase.from("quotations").select("id, number, title, total, status, created_at").eq("business_id", businessId).eq("customer_id", c.id),
        isOwner && (pk.length >= 7 || c.email)
          ? supabase.from("feedback").select("id, rating, comments, kind, phone, email, created_at").eq("business_id", businessId).order("created_at", { ascending: false }).limit(500)
          : Promise.resolve({ data: [] as { id: string; rating: number; comments: string; kind: string; phone: string; email: string; created_at: string }[], error: null }),
        isOwner && (pk.length >= 7 || c.email)
          ? supabase.from("review_invitations").select("id, channel, recipient, created_at").eq("business_id", businessId).order("created_at", { ascending: false }).limit(500)
          : Promise.resolve({ data: [] as { id: string; channel: string; recipient: string; created_at: string }[], error: null }),
      ]);
      const match = (phone: string, email: string) => (pk.length >= 7 && phoneKey(phone) === pk) || (!!c.email && email.toLowerCase() === c.email.toLowerCase());
      const matchRecipient = (recip: string) => {
        const r = (recip ?? "").trim();
        if (!r) return false;
        if (r.includes("@")) return Boolean(c.email && r.toLowerCase() === c.email.toLowerCase());
        return pk.length >= 7 && phoneKey(r) === pk;
      };
      return {
        leads: (leads.data ?? []).map((l) => ({ ...l, value: Number(l.value) })),
        quotes: (quotes.data ?? []).map((x) => ({ ...x, total: Number(x.total) })),
        feedback: (feedback.data ?? []).filter((x) => match(x.phone, x.email)),
        invites: (invites.data ?? []).filter((x) => matchRecipient(x.recipient)),
      };
    },
  });
  const extras: TimelineExtra[] = related ? [
    ...related.leads.map((l) => ({ id: `l${l.id}`, at: l.created_at, label: "Enquiry", text: `${l.interest || "Lead"} — ${stageLabel(l.status)}${l.value ? `, ${formatMoney(l.value, currency)}` : ""}` })),
    ...related.quotes.map((x) => ({ id: `q${x.id}`, at: x.created_at, label: "Quotation", text: `${x.number} ${x.title} — ${formatMoney(x.total, currency)} (${x.status})` })),
    ...related.feedback.map((x) => ({ id: `f${x.id}`, at: x.created_at, label: x.kind === "private" ? "Feedback" : "Review", text: `${x.rating}/5 stars — ${x.comments.slice(0, 160)}` })),
    ...related.invites.map((x) => ({ id: `i${x.id}`, at: x.created_at, label: "Review invitation", text: `Sent by ${x.channel}` })),
  ] : [];
  const wonTotal = related?.leads.filter((l) => l.status === "won").reduce((a, l) => a + l.value, 0) ?? 0;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) { toast.error("Enter a name"); return; }
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email.trim())) { toast.error("Enter a valid email or leave it empty"); return; }
    const values = {
      name: f.name.trim(), phone: f.phone.trim(), email: f.email.trim().toLowerCase(), company: f.company.trim(), address: f.address.trim(),
      category: f.category.trim(), source: f.source, notes: f.notes.trim(), status: f.status,
      tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean).slice(0, 20),
      consent_whatsapp: f.wa, consent_email: f.em, consent_sms: f.sms,
      ...(acc.manage ? { assigned_staff_id: f.assigned === NONE ? null : f.assigned, branch_id: f.branch === NONE ? null : f.branch } : {}),
    };
    setBusy(true);
    const res = customer
      ? await supabase.from("customers").update(values).eq("id", customer.id).eq("business_id", businessId)
      : await supabase.from("customers").insert({ ...values, business_id: businessId });
    setBusy(false);
    if (res.error) { toast.error(res.error.message); return; }
    toast.success(customer ? "Saved" : "Customer added");
    onSaved();
    if (!customer) onClose();
  }
  const [deleting, setDeleting] = useState(false);

  const details = (
    <form id="cust-form" onSubmit={save} className="grid gap-3 sm:grid-cols-2">
      {([["name", "Name *", 120], ["phone", "Phone", 30], ["email", "Email", 255], ["company", "Company", 120], ["address", "Address", 300], ["category", "Category (e.g. Regular, Wholesale)", 60], ["tags", "Tags (comma separated)", 400]] as const).map(([k, label, max]) => (
        <div key={k} className="grid gap-1.5"><Label htmlFor={`cu-${k}`}>{label}</Label><Input id={`cu-${k}`} maxLength={max} disabled={!canEdit} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></div>
      ))}
      <SimpleSelect id="cu-source" label="Source" value={f.source} onChange={(v) => setF({ ...f, source: v })} options={[...new Set([f.source, ...LEAD_SOURCES])].map((s) => ({ value: s, label: sourceLabel(s) }))} />
      <SimpleSelect id="cu-st" label="Status" value={f.status} onChange={(v) => setF({ ...f, status: v })} options={CUSTOMER_STATUSES.map((s) => ({ value: s.value, label: s.label }))} />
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
    </form>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{customer ? `${customer.name} · ${customer.code}` : "Add customer"}</DialogTitle>
          <DialogDescription>{customer ? `Customer since ${new Date(customer.created_at).toLocaleDateString()} · ${teamName(team, customer.assigned_staff_id)} · won ${formatMoney(wonTotal, currency)}` : "Add someone who already buys from you."}</DialogDescription>
        </DialogHeader>
        {customer && (
          <div className="flex flex-wrap gap-2">
            {phoneDigits(customer.phone) && <Button asChild variant="glass" size="sm"><a href={`tel:+${phoneDigits(customer.phone)}`}><Phone /> Call</a></Button>}
            {phoneDigits(customer.phone) && customer.status !== "do_not_contact" && <Button asChild variant="glass" size="sm"><a href={`https://wa.me/${formatPhoneForWhatsApp(customer.phone, refs.data?.country)}`} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp</a></Button>}
            {customer.email && customer.status !== "do_not_contact" && <Button asChild variant="glass" size="sm"><a href={`mailto:${customer.email}`}><Mail /> Email</a></Button>}
          </div>
        )}
        {customer ? (
          <Tabs defaultValue="timeline">
            <TabsList className="max-w-full justify-start overflow-x-auto">
              <TabsTrigger value="timeline">Timeline</TabsTrigger>
              <TabsTrigger value="details">Details</TabsTrigger>
              <TabsTrigger value="ai">AI assistant</TabsTrigger>
            </TabsList>
            <TabsContent value="timeline" className="mt-3">
              <ActivityPanel businessId={businessId} customerId={customer.id} leadIds={related?.leads.map((l) => l.id) ?? []} team={team} canEdit={canEdit} extras={extras} />
            </TabsContent>
            <TabsContent value="details" forceMount className="mt-3 data-[state=inactive]:hidden">{details}</TabsContent>
            <TabsContent value="ai" forceMount className="mt-3 data-[state=inactive]:hidden">
              <AiPanel
                businessId={businessId}
                customerId={customer.id}
                scope="record"
                phone={customer.status === "do_not_contact" ? null : customer.phone}
                recipientEmail={customer.status === "do_not_contact" ? null : customer.email}
                recipientName={customer.name}
                canEdit={canEdit}
                hasConsent={
                  customer.status !== "do_not_contact" &&
                  Boolean(customer.consent_whatsapp || customer.consent_email || customer.consent_sms)
                }
              />
            </TabsContent>
          </Tabs>
        ) : details}
        <DialogFooter className="gap-2">
          {customer && acc.manage && <Button variant="ghost" className="mr-auto text-destructive" onClick={() => setDeleting(true)}><Trash2 /> Delete</Button>}
          <Button variant="ghost" onClick={onClose}>Close</Button>
          {canEdit && <Button type="submit" form="cust-form" variant="hero" disabled={busy}>{busy && <Loader2 className="animate-spin" />} {customer ? "Save details" : "Add customer"}</Button>}
        </DialogFooter>
        {deleting && customer && <CustomerDeleteDialog businessId={businessId} customer={customer} onClose={() => setDeleting(false)} onDeleted={() => { toast.success("Customer deleted"); setDeleting(false); onSaved(); onClose(); }} />}
      </DialogContent>
    </Dialog>
  );
}
