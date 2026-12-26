import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/manage/shared";
import { formatInr } from "@/lib/billing-rules";
import { errorMessage } from "@/lib/db";
import { adminAffiliateLeads, attributionSettings, clearAttributionDecisions, couponReport, deleteAffiliateLead, deleteAttributionDecision, saveAttributionSettings, updateAffiliateLead } from "@/lib/affiliate-leads.functions";
import { deleteCoupons } from "@/lib/growth-admin.functions";
import { LEAD_STATUSES, LEAD_STATUS_LABEL } from "@/lib/affiliate-rules";

const sel = "h-9 rounded-md border border-input bg-background px-2 text-sm";
type Status = (typeof LEAD_STATUSES)[number];

function csvCell(v: unknown) {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
function downloadCsv(name: string, rows: unknown[][]) {
  const blob = new Blob([`\uFEFF${rows.map((r) => r.map(csvCell).join(",")).join("\r\n")}`], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); const url = URL.createObjectURL(blob); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function AdminAffiliateLeads() {
  const qc = useQueryClient();
  const load = useServerFn(adminAffiliateLeads); const upd = useServerFn(updateAffiliateLead); const delLead = useServerFn(deleteAffiliateLead);
  const { data, isLoading, error } = useQuery({ queryKey: ["admin-affiliate-leads"], queryFn: () => load() });
  const leadRows = useMemo(() => data?.rows ?? [], [data]);
  const isMasterAdmin = Boolean(data?.isMasterAdmin);
  const [q, setQ] = useState(""); const [status, setStatus] = useState<"" | Status>(""); const [aff, setAff] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [loc, setLoc] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [edit, setEdit] = useState({ status: "new" as Status, adminRemark: "", affiliateNote: "" });
  const m = useMutation({
    mutationFn: (v: { id: string; status: string; adminRemark: string; affiliateNote: string }) => upd({ data: v }),
    onSuccess: () => { toast.success("Lead updated"); setEdit({ ...edit, adminRemark: "", affiliateNote: "" }); return qc.invalidateQueries({ queryKey: ["admin-affiliate-leads"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: (id: string) => delLead({ data: { id } }),
    onSuccess: () => { toast.success("Lead deleted"); setOpen(null); return qc.invalidateQueries({ queryKey: ["admin-affiliate-leads"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const affiliates = useMemo(() => [...new Map(leadRows.map((l) => [l.affiliate_id, l.affiliates?.name ?? "Affiliate"])).entries()], [leadRows]);
  const rows = useMemo(() => leadRows.filter((l) => (!status || l.status === status) && (!aff || l.affiliate_id === aff)
    && (!from || l.created_at >= from) && (!to || l.created_at.slice(0, 10) <= to)
    && (!loc || `${l.category} ${l.city} ${l.state}`.toLowerCase().includes(loc.toLowerCase()))
    && (!q || `${l.business_name} ${l.contact_name} ${l.phone} ${l.whatsapp} ${l.email}`.toLowerCase().includes(q.toLowerCase()))), [leadRows, q, status, aff, from, to, loc]);
  if (isLoading) return <Loader2 className="animate-spin" aria-label="Loading" />;
  if (error) return <p className="text-destructive">{errorMessage(error)}</p>;
  return (
    <SectionCard title="Affiliate leads" description="Businesses submitted by affiliates. Internal remarks stay private; use 'Update for the affiliate' for messages they should see."
      actions={<Button size="sm" variant="glass" onClick={() => downloadCsv("affiliate-leads.csv", [["Business", "Contact", "Mobile", "WhatsApp", "Email", "Category", "City", "State", "Affiliate", "Status", "Admin remark", "Affiliate update", "Follow up", "Submitted"],
        ...rows.map((l) => [l.business_name, l.contact_name, l.phone, l.whatsapp, l.email, l.category, l.city, l.state, l.affiliates?.name ?? "", l.status, l.admin_note, l.affiliate_note, l.follow_up_on ?? "", l.created_at])])}><Download />Export</Button>}>
      <div className="mb-3 flex flex-wrap gap-2">
        <Input placeholder="Search business, contact, mobile, WhatsApp or email" aria-label="Search leads" className="max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Filter by status" className={sel} value={status} onChange={(e) => setStatus(e.target.value as Status | "")}>
          <option value="">All statuses</option>{LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS_LABEL[s]}</option>)}</select>
        <select aria-label="Filter by affiliate" className={sel} value={aff} onChange={(e) => setAff(e.target.value)}><option value="">All affiliates</option>{affiliates.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select>
        <Input aria-label="Category or location" placeholder="Category or location" className="w-48" value={loc} onChange={(e) => setLoc(e.target.value)} />
        <Input aria-label="From date" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Input aria-label="To date" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No leads match.</p> : <ul className="grid gap-2 text-sm">{rows.map((l) => (
        <li key={l.id} className="border-t border-border pt-2">
          <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0"><p className="font-medium">{l.business_name} <span className="font-normal text-muted-foreground">· {l.phone}{l.city ? ` · ${l.city}` : ""}</span></p>
              <p className="text-xs text-muted-foreground">By {l.affiliates?.name ?? "affiliate"} · {new Date(l.created_at).toLocaleDateString("en-IN")} · {LEAD_STATUS_LABEL[l.status as Status] ?? l.status}</p></div>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="ghost" onClick={() => { setOpen(open === l.id ? null : l.id); setEdit({ status: l.status as Status, adminRemark: "", affiliateNote: "" }); }}>{open === l.id ? "Close" : "Details"}</Button>
              {isMasterAdmin && <Button size="sm" variant="ghost" className="text-destructive" disabled={del.isPending} onClick={() => { if (window.confirm(`Permanently delete affiliate lead "${l.business_name}"?`)) del.mutate(l.id); }}><Trash2 className="size-3.5" />Delete</Button>}
            </div>
          </div>
          {open === l.id && <div className="mt-2 grid gap-2 rounded-md border border-border p-3">
            <p className="text-xs">Contact: {l.contact_name || "—"} · WhatsApp: {l.whatsapp || "—"} · Email: {l.email || "—"} · Category: {l.category || "—"} · {l.city} {l.state} · Website: {l.website || "—"}{l.follow_up_on ? ` · Follow up ${l.follow_up_on}` : ""}</p>
            {l.notes && <p className="text-xs">Affiliate notes: {l.notes}</p>}
            <form className="grid gap-2 md:grid-cols-3" onSubmit={(e) => { e.preventDefault(); m.mutate({ id: l.id, ...edit }); }}>
              <select aria-label={`Status for ${l.business_name}`} className={sel} value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value as Status })}>
                {LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS_LABEL[s]}</option>)}</select>
              <Input aria-label="Internal remark" placeholder="Internal remark (admins only)" maxLength={1000} value={edit.adminRemark} onChange={(e) => setEdit({ ...edit, adminRemark: e.target.value })} />
              <Input aria-label="Update for the affiliate" placeholder="Update for the affiliate (they will see this)" maxLength={1000} value={edit.affiliateNote} onChange={(e) => setEdit({ ...edit, affiliateNote: e.target.value })} />
              <Button type="submit" size="sm" variant="hero" className="w-fit" disabled={m.isPending}>Save</Button>
            </form>
            <ul className="grid gap-0.5 text-xs text-muted-foreground">{[...(l.affiliate_lead_history ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((h) => <li key={h.id}>
              {new Date(h.created_at).toLocaleString("en-IN")} · {h.old_status ? `${LEAD_STATUS_LABEL[h.old_status as Status] ?? h.old_status} → ` : ""}{LEAD_STATUS_LABEL[h.new_status as Status] ?? h.new_status}
              {h.admin_remark ? ` · internal: ${h.admin_remark}` : ""}{h.affiliate_note ? ` · to affiliate: ${h.affiliate_note}` : ""}</li>)}</ul>
          </div>}
        </li>))}</ul>}
    </SectionCard>
  );
}

const STRATEGIES = [
  { v: "link", l: "Referral link priority — the link's affiliate keeps the credit" },
  { v: "coupon", l: "Coupon priority — the coupon's affiliate gets the credit" },
  { v: "first", l: "First touch — whoever reached the customer first" },
  { v: "last", l: "Last touch — whoever reached the customer last (the coupon at checkout)" },
];
export function AttributionSettings() {
  const qc = useQueryClient();
  const load = useServerFn(attributionSettings); const save = useServerFn(saveAttributionSettings);
  const delOne = useServerFn(deleteAttributionDecision); const clearAll = useServerFn(clearAttributionDecisions);
  const { data, isLoading, error } = useQuery({ queryKey: ["attribution-settings"], queryFn: () => load() });
  const [f, setF] = useState<{ strategy: string; windowDays: string; reminders: string } | null>(null);
  const m = useMutation({
    mutationFn: (v: { strategy: string; windowDays: number; reminderDays: number[] }) => save({ data: v }),
    onSuccess: () => { toast.success("Attribution settings saved"); setF(null); return qc.invalidateQueries({ queryKey: ["attribution-settings"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const delMut = useMutation({
    mutationFn: (id: string) => delOne({ data: { id } }),
    onSuccess: () => { toast.success("Decision deleted"); return qc.invalidateQueries({ queryKey: ["attribution-settings"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const clrMut = useMutation({
    mutationFn: () => clearAll(),
    onSuccess: (r) => { toast.success(`Cleared ${r.deleted} decision(s)`); return qc.invalidateQueries({ queryKey: ["attribution-settings"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  if (isLoading) return <Loader2 className="animate-spin" aria-label="Loading" />;
  if (error || !data) return <p className="text-destructive">{errorMessage(error)}</p>;
  const v = f ?? { strategy: data.strategy, windowDays: String(data.windowDays), reminders: data.reminderDays.join(", ") };
  return <div className="grid gap-4">
    <SectionCard title="Attribution settings" description="Decides who gets credit when a customer's first payment uses one affiliate's coupon after arriving through another affiliate's link. Applies to future first payments only; past credit never changes. Same affiliate: always credited. Returning paying customers keep their existing credit.">
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); m.mutate({ strategy: v.strategy, windowDays: Number(v.windowDays) || 30, reminderDays: v.reminders.split(/[\s,]+/).map(Number).filter((n) => n > 0) }); }}>
        <fieldset className="grid gap-1.5"><legend className="mb-1 text-sm font-medium">Who gets credit</legend>
          {STRATEGIES.map((s) => <label key={s.v} className="flex items-center gap-2 text-sm"><input type="radio" name="attr" checked={v.strategy === s.v} onChange={() => setF({ ...v, strategy: s.v })} />{s.l}</label>)}</fieldset>
        <div className="flex flex-wrap gap-3">
          <label className="grid gap-1.5 text-sm">Referral link valid for (days)<Input type="number" min={1} max={365} className="w-32" value={v.windowDays} onChange={(e) => setF({ ...v, windowDays: e.target.value })} /></label>
          <label className="grid gap-1.5 text-sm">Coupon expiry reminders (days before)<Input className="w-40" value={v.reminders} onChange={(e) => setF({ ...v, reminders: e.target.value })} /></label>
        </div>
        <p className="text-xs text-muted-foreground">An expired referral link never wins against a valid coupon. Self-referrals are refused and logged for fraud review.</p>
        <Button type="submit" variant="hero" className="w-fit" disabled={m.isPending}>Save</Button>
      </form>
    </SectionCard>
    <SectionCard title="Recent credit decisions" description="Saved permanently for every first payment with an affiliate coupon."
      actions={data.isMasterAdmin && data.decisions.length > 0 ? <Button size="sm" variant="destructive" disabled={clrMut.isPending} onClick={() => { if (window.confirm("Permanently clear ALL attribution decision records?")) clrMut.mutate(); }}>Clear all</Button> : undefined}>
      {data.decisions.length === 0 ? <p className="text-sm text-muted-foreground">No decisions yet.</p> : <ul className="grid gap-1 text-sm">{data.decisions.map((d) => <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-1">
        <span>{new Date(d.created_at).toLocaleString("en-IN")} · {d.coupon_code ?? ""} · credited: {d.credited?.name ?? "—"} · {d.reason} <span className="text-muted-foreground">({d.strategy})</span></span>
        {data.isMasterAdmin && <Button size="sm" variant="ghost" className="text-destructive" disabled={delMut.isPending} onClick={() => { if (window.confirm("Delete this attribution decision?")) delMut.mutate(d.id); }}><Trash2 className="size-3.5" /></Button>}</li>)}</ul>}
    </SectionCard>
  </div>;
}

export function CouponReport() {
  const qc = useQueryClient();
  const load = useServerFn(couponReport);
  const del = useServerFn(deleteCoupons);
  const { data, isLoading, error } = useQuery({ queryKey: ["admin-coupon-report"], queryFn: () => load() });
  const [q, setQ] = useState("");
  const isMasterAdmin = Boolean(data?.isMasterAdmin);
  const rows = useMemo(() => (data?.rows ?? []).filter((c) => !q || c.code.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.revenuePaise - a.revenuePaise), [data, q]);
  if (isLoading) return <Loader2 className="animate-spin" aria-label="Loading" />;
  if (error) return <p className="text-destructive">{errorMessage(error)}</p>;
  return (
    <SectionCard title="Coupon & voucher performance" description="Revenue counts only paid plans, minus refunds. Reversed uses are shown separately."
      actions={<Button size="sm" variant="glass" onClick={() => downloadCsv("coupon-report.csv", [["Code", "Status", "Affiliate coupon", "Uses", "Reversed", "Discount (INR)", "Revenue (INR)"],
        ...rows.map((c) => [c.code, c.status, c.affiliate_id ? "yes" : "no", c.redemptions, c.reversed, c.discountPaise / 100, c.revenuePaise / 100])])}><Download />Export</Button>}>
      <Input placeholder="Search code" aria-label="Search coupons" className="mb-3 max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th className="py-1">Code</th><th>Status</th><th>Uses</th><th>Reversed</th><th>Discount given</th><th>Revenue</th>{isMasterAdmin && <th className="text-right">Action</th>}</tr></thead>
        <tbody>{rows.map((c) => <tr key={c.id} className="border-t border-border"><td className="py-1.5 font-mono">{c.code}{c.affiliate_id ? " · affiliate" : ""}</td><td>{c.status}</td>
          <td>{c.redemptions}{c.total_limit ? ` / ${c.total_limit}` : ""}</td><td>{c.reversed}</td><td>{formatInr(c.discountPaise)}</td><td>{formatInr(c.revenuePaise)}</td>
          {isMasterAdmin && <td className="text-right"><Button size="sm" variant="ghost" className="text-destructive" onClick={() => { if (!window.confirm(`Permanently delete ${c.code}${c.used_count > 0 ? " (including redeemed history)" : ""}?`)) return; void del({ data: { ids: [c.id], force: true } }).then(() => { toast.success(`Deleted ${c.code}`); void qc.invalidateQueries({ queryKey: ["admin-coupon-report"] }); void qc.invalidateQueries({ queryKey: ["growth-admin"] }); }).catch((e) => toast.error(errorMessage(e))); }}><Trash2 className="size-3.5" />{c.used_count > 0 ? "Force delete" : "Delete"}</Button></td>}</tr>)}</tbody></table></div>
    </SectionCard>
  );
}
