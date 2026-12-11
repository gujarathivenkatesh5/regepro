import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionCard } from "@/components/manage/shared";
import { formatInr } from "@/lib/billing-rules";
import { errorMessage } from "@/lib/db";
import { adminAffiliateLeads, couponReport, updateAffiliateLead } from "@/lib/affiliate-leads.functions";
import { LEAD_STATUSES, LEAD_STATUS_LABEL } from "@/lib/affiliate-rules";

const sel = "h-9 rounded-md border border-input bg-background px-2 text-sm";
type Status = (typeof LEAD_STATUSES)[number];

function csvCell(v: unknown) {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
function downloadCsv(name: string, rows: unknown[][]) {
  const blob = new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href);
}

export function AdminAffiliateLeads() {
  const qc = useQueryClient();
  const load = useServerFn(adminAffiliateLeads); const upd = useServerFn(updateAffiliateLead);
  const { data, isLoading, error } = useQuery({ queryKey: ["admin-affiliate-leads"], queryFn: () => load() });
  const [q, setQ] = useState(""); const [status, setStatus] = useState<"" | Status>("");
  const m = useMutation({
    mutationFn: (v: { id: string; status: string; adminNote: string }) => upd({ data: v }),
    onSuccess: () => { toast.success("Lead updated"); return qc.invalidateQueries({ queryKey: ["admin-affiliate-leads"] }); },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const rows = useMemo(() => (data ?? []).filter((l) => (!status || l.status === status)
    && (!q || `${l.business_name} ${l.contact_name} ${l.phone} ${l.city} ${l.affiliates?.name ?? ""}`.toLowerCase().includes(q.toLowerCase()))), [data, q, status]);
  if (isLoading) return <Loader2 className="animate-spin" aria-label="Loading" />;
  if (error) return <p className="text-destructive">{errorMessage(error)}</p>;
  return (
    <SectionCard title="Affiliate leads" description="Businesses submitted by affiliates. Only you can change their status."
      actions={<Button size="sm" variant="glass" onClick={() => downloadCsv("affiliate-leads.csv", [["Business", "Contact", "Mobile", "Email", "Category", "City", "State", "Affiliate", "Status", "Follow up", "Submitted"],
        ...rows.map((l) => [l.business_name, l.contact_name, l.phone, l.email, l.category, l.city, l.state, l.affiliates?.name ?? "", l.status, l.follow_up_on ?? "", l.created_at])])}><Download />Export</Button>}>
      <div className="mb-3 flex flex-wrap gap-2">
        <Input placeholder="Search business, mobile, city or affiliate" aria-label="Search leads" className="max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Filter by status" className={sel} value={status} onChange={(e) => setStatus(e.target.value as Status | "")}>
          <option value="">All statuses</option>{LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS_LABEL[s]}</option>)}</select>
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No leads match.</p> : <ul className="grid gap-2 text-sm">{rows.map((l) => (
        <li key={l.id} className="grid gap-2 border-t border-border pt-2 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0"><p className="font-medium">{l.business_name} <span className="font-normal text-muted-foreground">· {l.phone}{l.city ? ` · ${l.city}` : ""}</span></p>
            <p className="text-xs text-muted-foreground">By {l.affiliates?.name ?? "affiliate"} · {new Date(l.created_at).toLocaleDateString("en-IN")}{l.contact_name ? ` · ${l.contact_name}` : ""}{l.category ? ` · ${l.category}` : ""}{l.notes ? ` · ${l.notes}` : ""}</p></div>
          <select aria-label={`Status for ${l.business_name}`} className={sel} value={l.status} disabled={m.isPending}
            onChange={(e) => m.mutate({ id: l.id, status: e.target.value, adminNote: l.admin_note })}>
            {LEAD_STATUSES.map((s) => <option key={s} value={s}>{LEAD_STATUS_LABEL[s]}</option>)}</select>
        </li>))}</ul>}
    </SectionCard>
  );
}

export function CouponReport() {
  const load = useServerFn(couponReport);
  const { data, isLoading, error } = useQuery({ queryKey: ["admin-coupon-report"], queryFn: () => load() });
  const [q, setQ] = useState("");
  const rows = useMemo(() => (data ?? []).filter((c) => !q || c.code.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.revenuePaise - a.revenuePaise), [data, q]);
  if (isLoading) return <Loader2 className="animate-spin" aria-label="Loading" />;
  if (error) return <p className="text-destructive">{errorMessage(error)}</p>;
  return (
    <SectionCard title="Coupon & voucher performance" description="Revenue counts only paid plans, minus refunds. Reversed uses are shown separately."
      actions={<Button size="sm" variant="glass" onClick={() => downloadCsv("coupon-report.csv", [["Code", "Status", "Affiliate coupon", "Uses", "Reversed", "Discount (INR)", "Revenue (INR)"],
        ...rows.map((c) => [c.code, c.status, c.affiliate_id ? "yes" : "no", c.redemptions, c.reversed, c.discountPaise / 100, c.revenuePaise / 100])])}><Download />Export</Button>}>
      <Input placeholder="Search code" aria-label="Search coupons" className="mb-3 max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-muted-foreground"><th className="py-1">Code</th><th>Status</th><th>Uses</th><th>Reversed</th><th>Discount given</th><th>Revenue</th></tr></thead>
        <tbody>{rows.map((c) => <tr key={c.id} className="border-t border-border"><td className="py-1.5 font-mono">{c.code}{c.affiliate_id ? " · affiliate" : ""}</td><td>{c.status}</td>
          <td>{c.redemptions}{c.total_limit ? ` / ${c.total_limit}` : ""}</td><td>{c.reversed}</td><td>{formatInr(c.discountPaise)}</td><td>{formatInr(c.revenuePaise)}</td></tr>)}</tbody></table></div>
    </SectionCard>
  );
}
